import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError } from "../../shared/utils/httpError";
import { parseFecha } from "../../shared/utils/fechas";
import { queryBool, queryString } from "../../shared/utils/parseQuery";
import { esProfesor, filtroAlumnos, filtroInscripciones } from "../../shared/utils/alcanceProfesor";

const ERRORES = {
    notFound: "Alumno no encontrado.",
    conflict: "Ya existe un alumno con ese DNI.",
};

export const getAlumnos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);

        // Un profesor solo ve a los alumnos inscriptos en sus talleres (y solo esas inscripciones)
        const where: any = { ...filtroAlumnos(req) };
        if (activo !== undefined) where.activo = activo;
        if (search) {
            where.OR = [
                { nombre: { contains: search, mode: "insensitive" as const } },
                { apellido: { contains: search, mode: "insensitive" as const } },
                { dni: { contains: search } },
            ];
        }

        const alumnos = await prisma.alumno.findMany({
            where,
            orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
            include: {
                inscripciones: {
                    where: { activa: true, ...filtroInscripciones(req) },
                    include: { taller: { select: { id: true, nombre: true } } },
                },
            },
        });

        res.json({ ok: true, data: alumnos });
    } catch (err) {
        handleError(res, err, "Error obteniendo alumnos");
    }
};

export const getAlumnoById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const alumno = await prisma.alumno.findFirst({
            where: { id, ...filtroAlumnos(req) },
            include: {
                inscripciones: esProfesor(req)
                    // Un profesor no ve cuotas ni becas: solo en qué talleres suyos está el alumno
                    ? { where: filtroInscripciones(req), include: { taller: true } }
                    : {
                        include: {
                            taller: true,
                            cuotas: { orderBy: [{ anio: "desc" }, { mes: "desc" }], take: 12 },
                            becas: { where: { activa: true } },
                        },
                    },
            },
        });

        if (!alumno) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        res.json({ ok: true, data: alumno });
    } catch (err) {
        handleError(res, err, "Error obteniendo alumno", ERRORES);
    }
};

export const createAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const data = { ...req.body, fecha_nacimiento: parseFecha(req.body.fecha_nacimiento)! };

        const existing = await prisma.alumno.findUnique({ where: { dni: data.dni } });
        if (existing) {
            res.status(409).json({
                ok: false,
                message: existing.activo
                    ? ERRORES.conflict
                    : "Ya existe un alumno con ese DNI, pero está desactivado. Buscalo en \"Inactivos\" y reactivalo.",
            });
            return;
        }

        const alumno = await prisma.alumno.create({ data });
        await auditLog({ req, accion: 'crear', entidad: 'alumno', entidad_id: alumno.id, detalle: { nombre: alumno.nombre, apellido: alumno.apellido, dni: alumno.dni } });
        res.status(201).json({ ok: true, data: alumno });
    } catch (err) {
        handleError(res, err, "Error creando alumno", ERRORES);
    }
};

export const updateAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const data = { ...req.body };
        if (data.fecha_nacimiento) data.fecha_nacimiento = parseFecha(data.fecha_nacimiento);

        const alumno = await prisma.alumno.update({ where: { id }, data });
        // Si la edición lo desactiva, aplica la misma baja de inscripciones que el DELETE
        if (req.body.activo === false) await darDeBajaInscripciones(id);

        const accion = req.body.activo === true ? 'reactivar' : req.body.activo === false ? 'desactivar' : 'editar';
        await auditLog({ req, accion, entidad: 'alumno', entidad_id: id, detalle: req.body });
        res.json({ ok: true, data: alumno });
    } catch (err) {
        handleError(res, err, "Error actualizando alumno", ERRORES);
    }
};

async function darDeBajaInscripciones(alumnoId: number): Promise<number> {
    const { count } = await prisma.inscripcion.updateMany({
        where: { alumno_id: alumnoId, activa: true },
        data: { activa: false },
    });
    return count;
}

/**
 * Baja lógica del alumno. También da de baja sus inscripciones activas: así libera
 * cupo, deja de aparecer en las listas de asistencia y no se le generan cuotas nuevas.
 * Las cuotas ya generadas (y su deuda) se conservan.
 */
export const deleteAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        await prisma.alumno.update({ where: { id }, data: { activo: false } });
        const inscripcionesBaja = await darDeBajaInscripciones(id);

        await auditLog({ req, accion: 'desactivar', entidad: 'alumno', entidad_id: id, detalle: { inscripciones_dadas_de_baja: inscripcionesBaja } });
        res.json({ ok: true, message: "Alumno desactivado.", data: { inscripcionesBaja } });
    } catch (err) {
        handleError(res, err, "Error desactivando alumno", ERRORES);
    }
};
