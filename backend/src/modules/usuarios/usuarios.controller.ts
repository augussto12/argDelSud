import { Response } from "express";
import bcrypt from "bcrypt";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { queryBool, queryString } from "../../shared/utils/parseQuery";
import { config } from "../../shared/config/app.config";
import { ROL_PROFESOR } from "../../shared/middlewares/authMiddleware";
import { asegurarPerfilDeProfesor, ResultadoPerfil } from "./perfilProfesor";

const ERRORES = {
    notFound: "Usuario no encontrado.",
    conflict: "Ya existe un usuario con ese email.",
    invalidReference: "El rol seleccionado no existe.",
};

const SELECT_USUARIO = {
    id: true,
    nombre: true,
    email: true,
    activo: true,
    creado_at: true,
    rol: { select: { id: true, nombre: true } },
    // Solo los usuarios con rol profesor: su ficha y cuántos talleres activos dicta
    profesor: {
        select: {
            id: true, nombre: true, apellido: true,
            _count: { select: { talleres: { where: { activo: true } } } },
        },
    },
} as const;

async function verificarEmailLibre(email: string, exceptoId?: number): Promise<void> {
    const existente = await prisma.usuario.findFirst({
        where: { email: { equals: email, mode: "insensitive" }, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
        select: { id: true },
    });
    if (existente) throw new HttpError(409, ERRORES.conflict);
}

async function verificarRol(rolId: number): Promise<void> {
    const rol = await prisma.rol.findUnique({ where: { id: rolId }, select: { id: true, nombre: true } });
    if (!rol) throw new HttpError(400, ERRORES.invalidReference);
    if (rol.nombre === "socio") {
        throw new HttpError(400, "Los accesos de socios se crean desde \"Portal del Socio\", vinculados a sus alumnos.");
    }
}

/** El sistema nunca puede quedarse sin un superadmin activo (nadie podría administrar usuarios). */
async function verificarQuedaOtroSuperadmin(usuarioId: number): Promise<void> {
    const usuario = await prisma.usuario.findUnique({
        where: { id: usuarioId },
        select: { activo: true, rol: { select: { nombre: true } } },
    });
    if (!usuario || usuario.rol.nombre !== "superadmin" || !usuario.activo) return;

    const otros = await prisma.usuario.count({
        where: { id: { not: usuarioId }, activo: true, rol: { nombre: "superadmin" } },
    });
    if (otros === 0) {
        throw new HttpError(400, "Es el único superadmin activo. Asigná otro superadmin antes de cambiarlo.");
    }
}

// ─── Listar usuarios ────────────────────────────────────────

export const getUsuarios = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);

        // Los usuarios del portal (rol socio) se administran en "Portal del Socio", no acá
        const where: any = { rol: { nombre: { not: "socio" } } };
        if (activo !== undefined) where.activo = activo;
        if (search) {
            where.OR = [
                { nombre: { contains: search, mode: "insensitive" as const } },
                { email: { contains: search, mode: "insensitive" as const } },
            ];
        }

        const usuarios = await prisma.usuario.findMany({
            where,
            orderBy: [{ activo: "desc" }, { nombre: "asc" }],
            select: SELECT_USUARIO,
        });

        res.json({ ok: true, data: usuarios });
    } catch (err) {
        handleError(res, err, "Error obteniendo usuarios");
    }
};

// ─── Obtener usuario por ID ─────────────────────────────────

export const getUsuarioById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const usuario = await prisma.usuario.findUnique({ where: { id }, select: SELECT_USUARIO });

        if (!usuario) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        res.json({ ok: true, data: usuario });
    } catch (err) {
        handleError(res, err, "Error obteniendo usuario", ERRORES);
    }
};

// ─── Crear usuario ──────────────────────────────────────────

export const createUsuario = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { nombre, email, password, rol_id } = req.body;

        await verificarEmailLibre(email);
        await verificarRol(rol_id);

        const hashedPassword = await bcrypt.hash(password, config.bcrypt.saltRounds);

        const creado = await prisma.usuario.create({
            data: { nombre, email, password: hashedPassword, rol_id },
            select: { id: true, rol: { select: { nombre: true } } },
        });

        // Un usuario con rol profesor ES un profesor: se le asocia o se le crea la ficha
        let perfilProfesor: ResultadoPerfil | undefined;
        if (creado.rol.nombre === ROL_PROFESOR) perfilProfesor = await asegurarPerfilDeProfesor(creado.id);

        const usuario = await prisma.usuario.findUniqueOrThrow({ where: { id: creado.id }, select: SELECT_USUARIO });

        await auditLog({
            req, accion: 'crear', entidad: 'usuario', entidad_id: usuario.id,
            detalle: { nombre, email, rol: usuario.rol.nombre, ...(perfilProfesor ? { ficha_profesor: perfilProfesor.origen } : {}) },
        });

        res.status(201).json({ ok: true, data: usuario, perfilProfesor });
    } catch (err) {
        handleError(res, err, "Error creando usuario", ERRORES);
    }
};

// ─── Actualizar usuario ─────────────────────────────────────

export const updateUsuario = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const data: any = { ...req.body };

        const actual = await prisma.usuario.findUnique({ where: { id }, select: { id: true, rol_id: true, activo: true } });
        if (!actual) throw new HttpError(404, ERRORES.notFound);

        const cambiaRol = data.rol_id !== undefined && data.rol_id !== actual.rol_id;
        const seDesactiva = data.activo === false && actual.activo;
        const esUnoMismo = req.user?.id === id;

        if (esUnoMismo && seDesactiva) throw new HttpError(400, "No podés desactivar tu propio usuario.");
        if (esUnoMismo && cambiaRol) throw new HttpError(400, "No podés cambiar tu propio rol. Pedile a otro superadmin que lo haga.");

        if (data.email) await verificarEmailLibre(data.email, id);
        if (cambiaRol) await verificarRol(data.rol_id);
        if (cambiaRol || seDesactiva) await verificarQuedaOtroSuperadmin(id);

        const cambioPassword = Boolean(data.password);
        if (data.password) {
            data.password = await bcrypt.hash(data.password, config.bcrypt.saltRounds);
        }

        const actualizado = await prisma.usuario.update({ where: { id }, data, select: { id: true, rol: { select: { nombre: true } } } });

        // Si quedó con rol profesor y todavía no tenía ficha, se le asocia o se le crea
        let perfilProfesor: ResultadoPerfil | undefined;
        if (actualizado.rol.nombre === ROL_PROFESOR) {
            const perfil = await asegurarPerfilDeProfesor(id);
            if (perfil.origen !== "existente") perfilProfesor = perfil;
        }

        const usuario = await prisma.usuario.findUniqueOrThrow({ where: { id }, select: SELECT_USUARIO });

        const accion = data.activo === true && !actual.activo ? 'reactivar' : seDesactiva ? 'desactivar' : 'editar';
        await auditLog({
            req, accion, entidad: 'usuario', entidad_id: id,
            // Nunca se guarda la contraseña en la auditoría, solo que cambió
            detalle: {
                nombre: usuario.nombre, email: usuario.email, rol: usuario.rol.nombre,
                ...(cambioPassword ? { cambio_password: true } : {}),
                ...(perfilProfesor ? { ficha_profesor: perfilProfesor.origen } : {}),
            },
        });

        res.json({ ok: true, data: usuario, perfilProfesor });
    } catch (err) {
        handleError(res, err, "Error actualizando usuario", ERRORES);
    }
};

// ─── Desactivar usuario ─────────────────────────────────────

export const deleteUsuario = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        if (req.user?.id === id) throw new HttpError(400, "No podés desactivar tu propio usuario.");
        await verificarQuedaOtroSuperadmin(id);

        await prisma.usuario.update({ where: { id }, data: { activo: false } });
        await auditLog({ req, accion: 'desactivar', entidad: 'usuario', entidad_id: id });
        res.json({ ok: true, message: "Usuario desactivado." });
    } catch (err) {
        handleError(res, err, "Error desactivando usuario", ERRORES);
    }
};

// ─── Obtener roles disponibles ──────────────────────────────

export const getRoles = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const roles = await prisma.rol.findMany({ where: { nombre: { not: "socio" } }, orderBy: { id: "asc" } });
        res.json({ ok: true, data: roles });
    } catch (err) {
        handleError(res, err, "Error obteniendo roles");
    }
};
