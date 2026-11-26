import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { queryBool, queryString } from "../../shared/utils/parseQuery";

const ERRORES = {
    notFound: "Profesor no encontrado.",
    conflict: "Ya existe un profesor con ese DNI.",
};

export const getProfesores = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);

        const where: any = {};
        if (activo !== undefined) where.activo = activo;
        if (search) {
            where.OR = [
                { nombre: { contains: search, mode: "insensitive" } },
                { apellido: { contains: search, mode: "insensitive" } },
                { dni: { contains: search } },
            ];
        }

        const profesores = await prisma.profesor.findMany({
            where,
            orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
            include: {
                talleres: { where: { activo: true }, select: { id: true, nombre: true } },
                // Su usuario del sistema, si tiene (rol profesor)
                usuario: { select: { id: true, email: true, activo: true } },
            },
        });

        res.json({ ok: true, data: profesores });
    } catch (err) {
        handleError(res, err, "Error obteniendo profesores");
    }
};

export const getProfesorById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const profesor = await prisma.profesor.findUnique({
            where: { id },
            include: { talleres: true },
        });
        if (!profesor) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        res.json({ ok: true, data: profesor });
    } catch (err) {
        handleError(res, err, "Error obteniendo profesor", ERRORES);
    }
};

export const createProfesor = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const existing = await prisma.profesor.findUnique({ where: { dni: req.body.dni } });
        if (existing) {
            res.status(409).json({
                ok: false,
                message: existing.activo
                    ? ERRORES.conflict
                    : "Ya existe un profesor con ese DNI, pero está desactivado. Buscalo en \"Inactivos\" y reactivalo.",
            });
            return;
        }
        const profesor = await prisma.profesor.create({ data: req.body });
        await auditLog({ req, accion: 'crear', entidad: 'profesor', entidad_id: profesor.id, detalle: { nombre: profesor.nombre, apellido: profesor.apellido, dni: profesor.dni } });
        res.status(201).json({ ok: true, data: profesor });
    } catch (err) {
        handleError(res, err, "Error creando profesor", ERRORES);
    }
};

/** Un profesor con talleres activos a cargo no se puede desactivar: quedarían talleres sin responsable. */
async function verificarSinTalleresActivos(id: number): Promise<void> {
    const talleres = await prisma.taller.findMany({
        where: { profesor_id: id, activo: true },
        select: { nombre: true },
    });
    if (talleres.length > 0) {
        const nombres = talleres.map((t) => t.nombre).join(", ");
        throw new HttpError(409, `No se puede desactivar: tiene ${talleres.length === 1 ? "un taller activo" : `${talleres.length} talleres activos`} a cargo (${nombres}). Asignales otro profesor primero.`);
    }
}

export const updateProfesor = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        if (req.body.activo === false) await verificarSinTalleresActivos(id);

        const profesor = await prisma.profesor.update({ where: { id }, data: req.body });
        const accion = req.body.activo === true ? 'reactivar' : 'editar';
        await auditLog({ req, accion, entidad: 'profesor', entidad_id: id, detalle: req.body });
        res.json({ ok: true, data: profesor });
    } catch (err) {
        handleError(res, err, "Error actualizando profesor", ERRORES);
    }
};

export const deleteProfesor = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        await verificarSinTalleresActivos(id);

        await prisma.profesor.update({ where: { id }, data: { activo: false } });
        await auditLog({ req, accion: 'desactivar', entidad: 'profesor', entidad_id: id });
        res.json({ ok: true, message: "Profesor desactivado." });
    } catch (err) {
        handleError(res, err, "Error desactivando profesor", ERRORES);
    }
};
