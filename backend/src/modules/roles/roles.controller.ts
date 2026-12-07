import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest, ROL_SUPERADMIN } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { Permiso, TODOS_LOS_PERMISOS, catalogoParaPanel, esPermiso, normalizarPermisos } from "../../shared/permisos/catalogo";
import { asegurarPerfilDeProfesor } from "../usuarios/perfilProfesor";

/**
 * Roles y permisos configurables.
 *
 * Reglas:
 *  - Los roles de tipo "sistema" (superadmin, socio) no se modifican.
 *  - Los de tipo "base" (admin, profesor) vienen con el sistema: se les cambian los
 *    permisos, pero no el nombre ni el alcance, y no se dan de baja.
 *  - Los de tipo "propio" los crea el club y son suyos por completo.
 *  - Baja lógica: un rol se desactiva y un permiso quitado queda con activo = false.
 *  - Sin escalada: quien no es superadmin no puede dar un permiso que no tiene, ni
 *    quitarle a su propio rol la gestión de roles (se quedaría afuera).
 */

const ERRORES = {
    notFound: "Rol no encontrado.",
    conflict: "Ya existe un rol con ese nombre.",
};

const SELECT_ROL = {
    id: true,
    nombre: true,
    descripcion: true,
    alcance: true,
    tipo: true,
    activo: true,
    exige_2fa: true,
    permisos: { where: { activo: true }, select: { permiso: true } },
    _count: { select: { usuarios: { where: { activo: true } } } },
} as const;

type RolLeido = Prisma.RolGetPayload<{ select: typeof SELECT_ROL }>;

/** Forma en que el panel recibe un rol. */
function presentar(rol: RolLeido) {
    const permisos: Permiso[] =
        rol.nombre === ROL_SUPERADMIN
            ? [...TODOS_LOS_PERMISOS]
            : TODOS_LOS_PERMISOS.filter((p) => rol.permisos.some((x) => x.permiso === p));
    return {
        id: rol.id,
        nombre: rol.nombre,
        descripcion: rol.descripcion,
        alcance: rol.alcance,
        tipo: rol.tipo,
        activo: rol.activo,
        exige_2fa: rol.exige_2fa,
        permisos,
        usuarios: rol._count.usuarios,
    };
}

/**
 * Lo único que el servidor sabe acotar a «solo sus grupos»: ver a sus alumnos y sus actividades y
 * tomar asistencia. Con cualquier otro permiso, ese rol vería o tocaría datos de todo el club.
 */
const PERMISOS_ACOTABLES: readonly string[] = ["socios.ver", "actividades.ver", "asistencia.ver", "asistencia.tomar"];

function exigirPermisosAcotables(alcance: string, permisos: readonly string[]): void {
    if (alcance !== "asignados") return;
    if (permisos.some((p) => !PERMISOS_ACOTABLES.includes(p))) {
        throw new HttpError(400, "Un rol que ve solo sus grupos puede tener únicamente ver alumnos, ver actividades y asistencia. Para darle otros permisos tiene que ver todo el club.");
    }
}

/** Valida la lista que llega del panel y la deja lista para guardar. */
function prepararPermisos(req: AuthRequest, lista: string[]): Permiso[] {
    const desconocido = lista.find((p) => !esPermiso(p));
    if (desconocido) throw new HttpError(400, `Permiso desconocido: "${desconocido}".`);

    const permisos = normalizarPermisos(lista);

    // Sin escalada: nadie reparte un permiso que no tiene
    if (req.user?.rol !== ROL_SUPERADMIN) {
        const ajeno = permisos.find((p) => !req.user?.permisos.has(p));
        if (ajeno) throw new HttpError(403, "No podés dar un permiso que vos no tenés.");
    }
    return permisos;
}

async function verificarNombreLibre(nombre: string, exceptoId?: number): Promise<void> {
    const existente = await prisma.rol.findFirst({
        where: { nombre: { equals: nombre, mode: "insensitive" }, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
        select: { id: true },
    });
    if (existente) throw new HttpError(409, ERRORES.conflict);
}

/** Deja al rol exactamente con estos permisos, sin borrar filas (las que sobran se desactivan). */
async function guardarPermisos(tx: Prisma.TransactionClient, rolId: number, permisos: Permiso[]): Promise<void> {
    await tx.rolPermiso.updateMany({
        where: { rol_id: rolId, activo: true, permiso: { notIn: permisos } },
        data: { activo: false },
    });
    for (const permiso of permisos) {
        await tx.rolPermiso.upsert({
            where: { rol_id_permiso: { rol_id: rolId, permiso } },
            create: { rol_id: rolId, permiso },
            update: { activo: true },
        });
    }
}

// ─── Catálogo de permisos (lo que se puede tildar) ──────────

export const getCatalogo = async (_req: AuthRequest, res: Response): Promise<void> => {
    res.json({ ok: true, data: catalogoParaPanel() });
};

// ─── Listar roles ───────────────────────────────────────────

export const getRoles = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const roles = await prisma.rol.findMany({ orderBy: [{ activo: "desc" }, { id: "asc" }], select: SELECT_ROL });
        res.json({ ok: true, data: roles.map(presentar) });
    } catch (err) {
        handleError(res, err, "Error obteniendo roles");
    }
};

// ─── Crear rol ──────────────────────────────────────────────

export const crearRol = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { nombre, descripcion, alcance } = req.body;
        const permisos = prepararPermisos(req, req.body.permisos);
        exigirPermisosAcotables(alcance, permisos);
        await verificarNombreLibre(nombre);

        const rol = await prisma.$transaction(async (tx) => {
            const creado = await tx.rol.create({
                data: { nombre, descripcion: descripcion ?? null, alcance, tipo: "propio", exige_2fa: Boolean(req.body.exige_2fa) },
                select: { id: true },
            });
            await guardarPermisos(tx, creado.id, permisos);
            return tx.rol.findUniqueOrThrow({ where: { id: creado.id }, select: SELECT_ROL });
        });

        await auditLog({ req, accion: "crear", entidad: "rol", entidad_id: rol.id, detalle: { nombre, alcance, permisos } });
        res.status(201).json({ ok: true, data: presentar(rol) });
    } catch (err) {
        handleError(res, err, "Error creando rol", ERRORES);
    }
};

// ─── Editar rol (datos, permisos, baja y reactivación) ──────

export const editarRol = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { nombre, descripcion, alcance, activo } = req.body;
        const exige2fa: boolean | undefined = req.body.exige_2fa;

        const actual = await prisma.rol.findUnique({ where: { id }, select: SELECT_ROL });
        if (!actual) throw new HttpError(404, ERRORES.notFound);
        if (actual.tipo === "sistema") {
            // De un rol del sistema lo único que se decide es si exige los dos pasos (pensado para superadmin)
            const soloDosPasos = exige2fa !== undefined && Object.keys(req.body).every((k) => k === "exige_2fa" || req.body[k] === undefined);
            if (!soloDosPasos) throw new HttpError(400, "Este rol es del sistema y no se modifica.");
            if (req.user?.rol !== ROL_SUPERADMIN) throw new HttpError(403, "Solo la administración general decide si un rol del sistema exige los dos pasos.");
            const rol = await prisma.rol.update({ where: { id }, data: { exige_2fa: exige2fa }, select: SELECT_ROL });
            await auditLog({ req, accion: "editar", entidad: "rol", entidad_id: id, detalle: { nombre: rol.nombre, exige_2fa: exige2fa } });
            res.json({ ok: true, data: presentar(rol) });
            return;
        }

        const cambiaNombre = nombre !== undefined && nombre !== actual.nombre;
        const cambiaAlcance = alcance !== undefined && alcance !== actual.alcance;
        const seDaDeBaja = activo === false && actual.activo;

        if (actual.tipo === "base") {
            if (cambiaNombre) throw new HttpError(400, "A este rol se le pueden cambiar los permisos, pero no el nombre.");
            if (cambiaAlcance) throw new HttpError(400, "A este rol no se le puede cambiar qué datos ve.");
            if (seDaDeBaja) throw new HttpError(400, "Este rol viene con el sistema y no se da de baja.");
        }
        if (cambiaNombre) await verificarNombreLibre(nombre, id);

        if (seDaDeBaja && actual._count.usuarios > 0) {
            const n = actual._count.usuarios;
            throw new HttpError(400, `${n === 1 ? "Hay 1 usuario activo" : `Hay ${n} usuarios activos`} con este rol. Asignales otro rol antes de darlo de baja.`);
        }

        const permisos = req.body.permisos !== undefined ? prepararPermisos(req, req.body.permisos) : undefined;
        exigirPermisosAcotables(cambiaAlcance ? alcance : actual.alcance, permisos ?? actual.permisos.map((p) => p.permiso));

        // Nadie se deja a sí mismo sin poder volver a esta pantalla
        const esMiRol = req.user?.rol === actual.nombre;
        if (esMiRol && (seDaDeBaja || (permisos && !permisos.includes("roles.gestionar")))) {
            throw new HttpError(400, "No podés quitarle a tu propio rol la gestión de roles: te quedarías sin acceso a esta pantalla.");
        }

        const rol = await prisma.$transaction(async (tx) => {
            await tx.rol.update({
                where: { id },
                data: {
                    ...(cambiaNombre ? { nombre } : {}),
                    ...(descripcion !== undefined ? { descripcion } : {}),
                    ...(cambiaAlcance ? { alcance } : {}),
                    ...(activo !== undefined ? { activo } : {}),
                    ...(exige2fa !== undefined ? { exige_2fa: exige2fa } : {}),
                },
            });
            if (permisos) await guardarPermisos(tx, id, permisos);
            return tx.rol.findUniqueOrThrow({ where: { id }, select: SELECT_ROL });
        });

        // Si el rol pasó a ver "solo sus grupos", sus usuarios necesitan ficha para que se les asignen talleres
        if (cambiaAlcance && alcance === "asignados") {
            const usuarios = await prisma.usuario.findMany({ where: { rol_id: id, profesor_id: null }, select: { id: true } });
            for (const u of usuarios) await asegurarPerfilDeProfesor(u.id);
        }

        const antes = presentar(actual);
        const despues = presentar(rol);
        const accion = seDaDeBaja ? "desactivar" : activo === true && !actual.activo ? "reactivar" : "editar";
        await auditLog({
            req, accion, entidad: "rol", entidad_id: id,
            detalle: {
                nombre: despues.nombre,
                usuarios_afectados: despues.usuarios,
                ...(permisos
                    ? {
                          permisos_agregados: despues.permisos.filter((p) => !antes.permisos.includes(p)),
                          permisos_quitados: antes.permisos.filter((p) => !despues.permisos.includes(p)),
                      }
                    : {}),
                ...(cambiaAlcance ? { alcance_anterior: actual.alcance, alcance: despues.alcance } : {}),
                ...(cambiaNombre ? { nombre_anterior: actual.nombre } : {}),
            },
        });

        res.json({ ok: true, data: despues });
    } catch (err) {
        handleError(res, err, "Error editando rol", ERRORES);
    }
};
