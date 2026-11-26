import { Response } from "express";
import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { queryString } from "../../shared/utils/parseQuery";
import { config } from "../../shared/config/app.config";

// Administración del portal: quién puede entrar (accesos) y qué se publica (novedades).

const SELECT_ACCESO = {
    id: true,
    nombre: true,
    email: true,
    activo: true,
    creado_at: true,
    alumnosPortal: {
        where: { activo: true },
        select: { alumno: { select: { id: true, nombre: true, apellido: true, dni: true, activo: true } } },
        orderBy: { alumno: { apellido: "asc" } },
    },
} satisfies Prisma.UsuarioSelect;

type AccesoRow = Prisma.UsuarioGetPayload<{ select: typeof SELECT_ACCESO }>;

const aAcceso = (u: AccesoRow) => ({
    id: u.id,
    nombre: u.nombre,
    email: u.email,
    activo: u.activo,
    creado_at: u.creado_at,
    alumnos: u.alumnosPortal.map((v) => v.alumno),
});

async function idDelRolSocio(): Promise<number> {
    const rol = await prisma.rol.findUnique({ where: { nombre: "socio" }, select: { id: true } });
    if (!rol) throw new HttpError(503, "Falta el rol \"socio\": corré database/07_portal_socio.sql.");
    return rol.id;
}

async function verificarEmailLibre(email: string, exceptoId?: number): Promise<void> {
    const existente = await prisma.usuario.findFirst({
        where: { email: { equals: email, mode: "insensitive" }, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
        select: { id: true },
    });
    if (existente) throw new HttpError(409, "Ya existe un usuario con ese email.");
}

async function verificarAlumnos(ids: number[]): Promise<void> {
    const encontrados = await prisma.alumno.count({ where: { id: { in: ids } } });
    if (encontrados !== ids.length) throw new HttpError(400, "Alguno de los alumnos seleccionados no existe.");
}

/** Deja vinculados exactamente `ids`. Baja lógica: los que salen se desactivan, no se borran. */
async function sincronizarAlumnos(tx: Prisma.TransactionClient, usuarioId: number, ids: number[]): Promise<void> {
    await tx.usuarioAlumno.updateMany({
        where: { usuario_id: usuarioId, activo: true, alumno_id: { notIn: ids } },
        data: { activo: false },
    });
    for (const alumno_id of ids) {
        await tx.usuarioAlumno.upsert({
            where: { usuario_id_alumno_id: { usuario_id: usuarioId, alumno_id } },
            update: { activo: true },
            create: { usuario_id: usuarioId, alumno_id },
        });
    }
}

// ─── Accesos ─────────────────────────────────────────────────

export const getAccesos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);

        const where: Prisma.UsuarioWhereInput = { rol: { nombre: "socio" } };
        if (search) {
            where.OR = [
                { nombre: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
                { alumnosPortal: { some: { activo: true, alumno: { OR: [
                    { nombre: { contains: search, mode: "insensitive" } },
                    { apellido: { contains: search, mode: "insensitive" } },
                    { dni: { contains: search } },
                ] } } } },
            ];
        }

        const usuarios = await prisma.usuario.findMany({
            where,
            orderBy: [{ activo: "desc" }, { nombre: "asc" }],
            select: SELECT_ACCESO,
        });

        res.json({ ok: true, data: usuarios.map(aAcceso) });
    } catch (err) {
        handleError(res, err, "Error obteniendo accesos del portal");
    }
};

export const crearAcceso = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { nombre, email, password, alumno_ids } = req.body as { nombre: string; email: string; password: string; alumno_ids: number[] };

        const rol_id = await idDelRolSocio();
        await verificarEmailLibre(email);
        await verificarAlumnos(alumno_ids);

        const hash = await bcrypt.hash(password, config.bcrypt.saltRounds);

        const usuario = await prisma.$transaction(async (tx) => {
            const creado = await tx.usuario.create({ data: { nombre, email, password: hash, rol_id } });
            await sincronizarAlumnos(tx, creado.id, alumno_ids);
            return tx.usuario.findUniqueOrThrow({ where: { id: creado.id }, select: SELECT_ACCESO });
        });

        await auditLog({ req, accion: 'crear', entidad: 'acceso_portal', entidad_id: usuario.id, detalle: { nombre, email, alumnos: alumno_ids.length } });

        res.status(201).json({ ok: true, data: aAcceso(usuario) });
    } catch (err) {
        handleError(res, err, "Error creando acceso al portal", { conflict: "Ya existe un usuario con ese email." });
    }
};

export const editarAcceso = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { alumno_ids, password, ...resto } = req.body as { nombre?: string; email?: string; password?: string; alumno_ids?: number[]; activo?: boolean };

        // Este endpoint solo toca usuarios del portal: nunca un usuario interno
        const actual = await prisma.usuario.findFirst({ where: { id, rol: { nombre: "socio" } }, select: { id: true, activo: true } });
        if (!actual) throw new HttpError(404, "Acceso no encontrado.");

        if (resto.email) await verificarEmailLibre(resto.email, id);
        if (alumno_ids) await verificarAlumnos(alumno_ids);

        const data: Prisma.UsuarioUpdateInput = { ...resto };
        if (password) data.password = await bcrypt.hash(password, config.bcrypt.saltRounds);

        const usuario = await prisma.$transaction(async (tx) => {
            await tx.usuario.update({ where: { id }, data });
            if (alumno_ids) await sincronizarAlumnos(tx, id, alumno_ids);
            return tx.usuario.findUniqueOrThrow({ where: { id }, select: SELECT_ACCESO });
        });

        const accion = resto.activo === true && !actual.activo ? 'reactivar' : resto.activo === false && actual.activo ? 'desactivar' : 'editar';
        await auditLog({
            req, accion, entidad: 'acceso_portal', entidad_id: id,
            detalle: { nombre: usuario.nombre, email: usuario.email, alumnos: usuario.alumnosPortal.length, ...(password ? { cambio_password: true } : {}) },
        });

        res.json({ ok: true, data: aAcceso(usuario) });
    } catch (err) {
        handleError(res, err, "Error editando acceso al portal", { conflict: "Ya existe un usuario con ese email." });
    }
};

// ─── Novedades ───────────────────────────────────────────────

const SELECT_NOVEDAD = {
    id: true, titulo: true, contenido: true, activo: true, creado_at: true,
    creado_por: { select: { id: true, nombre: true } },
} satisfies Prisma.NovedadSelect;

export const getNovedadesAdmin = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const novedades = await prisma.novedad.findMany({
            orderBy: [{ activo: "desc" }, { creado_at: "desc" }],
            select: SELECT_NOVEDAD,
        });
        res.json({ ok: true, data: novedades });
    } catch (err) {
        handleError(res, err, "Error obteniendo novedades");
    }
};

export const crearNovedad = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { titulo, contenido } = req.body as { titulo: string; contenido: string };
        const novedad = await prisma.novedad.create({
            data: { titulo, contenido, creado_por_id: req.user!.id },
            select: SELECT_NOVEDAD,
        });
        await auditLog({ req, accion: 'crear', entidad: 'novedad', entidad_id: novedad.id, detalle: { titulo } });
        res.status(201).json({ ok: true, data: novedad });
    } catch (err) {
        handleError(res, err, "Error creando novedad");
    }
};

export const editarNovedad = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const actual = await prisma.novedad.findUnique({ where: { id }, select: { activo: true } });
        if (!actual) throw new HttpError(404, "Novedad no encontrada.");

        const novedad = await prisma.novedad.update({ where: { id }, data: req.body, select: SELECT_NOVEDAD });

        // Baja lógica: "despublicar" es activo = false; la novedad nunca se borra
        const accion = req.body.activo === true && !actual.activo ? 'reactivar' : req.body.activo === false && actual.activo ? 'desactivar' : 'editar';
        await auditLog({ req, accion, entidad: 'novedad', entidad_id: id, detalle: { titulo: novedad.titulo } });
        res.json({ ok: true, data: novedad });
    } catch (err) {
        handleError(res, err, "Error editando novedad", { notFound: "Novedad no encontrada." });
    }
};
