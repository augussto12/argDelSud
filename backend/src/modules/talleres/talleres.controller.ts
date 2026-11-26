import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { horaADate, parseFecha } from "../../shared/utils/fechas";
import { queryBool, queryString } from "../../shared/utils/parseQuery";
import { filtroTalleres } from "../../shared/utils/alcanceProfesor";

const ERRORES = { notFound: "Taller no encontrado." };

/**
 * Inscripción que cuenta para cupo, asistencia y cuotas: activa y de un alumno activo.
 * (El filtro por alumno cubre datos viejos donde se desactivó al alumno sin darlo de baja del taller.)
 */
export const INSCRIPCION_VIGENTE = { activa: true, alumno: { activo: true } } as const;

/** Horarios vigentes de un taller (los días quitados quedan en la base con activo = false). */
const DIAS_VIGENTES = { where: { activo: true }, include: { dia: true }, orderBy: { dia_id: "asc" } } as const;

type DiaInput = { dia_id: number; hora_inicio: string; hora_fin: string };

const mapDias = (dias: DiaInput[]) =>
    dias.map((d) => ({
        dia_id: d.dia_id,
        hora_inicio: horaADate(d.hora_inicio),
        hora_fin: horaADate(d.hora_fin),
    }));

async function verificarProfesorActivo(profesorId: number): Promise<void> {
    const profesor = await prisma.profesor.findUnique({ where: { id: profesorId }, select: { activo: true } });
    if (!profesor) throw new HttpError(400, "El profesor seleccionado no existe.");
    if (!profesor.activo) throw new HttpError(400, "El profesor seleccionado está desactivado.");
}

export const getTalleres = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);

        // Un profesor solo ve los talleres que dicta
        const where: any = { ...filtroTalleres(req) };
        if (activo !== undefined) where.activo = activo;
        if (search) where.nombre = { contains: search, mode: "insensitive" };

        const talleres = await prisma.taller.findMany({
            where,
            orderBy: { nombre: "asc" },
            include: {
                profesor: { select: { id: true, nombre: true, apellido: true } },
                tallerDias: DIAS_VIGENTES,
                _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } },
            },
        });

        res.json({ ok: true, data: talleres });
    } catch (err) {
        handleError(res, err, "Error obteniendo talleres");
    }
};

export const getTallerById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const taller = await prisma.taller.findFirst({
            where: { id, ...filtroTalleres(req) },
            include: {
                profesor: true,
                tallerDias: DIAS_VIGENTES,
                inscripciones: {
                    where: INSCRIPCION_VIGENTE,
                    include: { alumno: { select: { id: true, nombre: true, apellido: true, dni: true } } },
                    orderBy: [{ alumno: { apellido: "asc" } }, { alumno: { nombre: "asc" } }],
                },
            },
        });
        if (!taller) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        res.json({ ok: true, data: taller });
    } catch (err) {
        handleError(res, err, "Error obteniendo taller", ERRORES);
    }
};

export const createTaller = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { dias, ...tallerData } = req.body;
        tallerData.fecha_inicio = parseFecha(tallerData.fecha_inicio);
        tallerData.fecha_fin = parseFecha(tallerData.fecha_fin);

        await verificarProfesorActivo(tallerData.profesor_id);

        const taller = await prisma.taller.create({
            data: {
                ...tallerData,
                tallerDias: { create: mapDias(dias) },
            },
            include: {
                profesor: { select: { id: true, nombre: true, apellido: true } },
                tallerDias: DIAS_VIGENTES,
            },
        });

        await auditLog({ req, accion: 'crear', entidad: 'taller', entidad_id: taller.id, detalle: { nombre: tallerData.nombre } });

        res.status(201).json({ ok: true, data: taller });
    } catch (err) {
        handleError(res, err, "Error creando taller", { invalidReference: "El día o el profesor seleccionado no existe." });
    }
};

export const updateTaller = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { dias, ...tallerData } = req.body;

        const actual = await prisma.taller.findUnique({
            where: { id },
            include: { _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } } },
        });
        if (!actual) throw new HttpError(404, ERRORES.notFound);

        if (tallerData.fecha_inicio) tallerData.fecha_inicio = parseFecha(tallerData.fecha_inicio);
        if (tallerData.fecha_fin) tallerData.fecha_fin = parseFecha(tallerData.fecha_fin);

        const fechaInicio: Date = tallerData.fecha_inicio ?? actual.fecha_inicio;
        const fechaFin: Date = tallerData.fecha_fin ?? actual.fecha_fin;
        if (fechaFin < fechaInicio) {
            throw new HttpError(400, "La fecha de fin no puede ser anterior a la de inicio.");
        }

        if (tallerData.cupo_maximo !== undefined && tallerData.cupo_maximo < actual._count.inscripciones) {
            throw new HttpError(400, `El cupo no puede ser menor a los ${actual._count.inscripciones} alumnos ya inscriptos.`);
        }

        if (tallerData.profesor_id !== undefined && tallerData.profesor_id !== actual.profesor_id) {
            await verificarProfesorActivo(tallerData.profesor_id);
        }

        // Transacción para mantener consistencia entre días y taller
        const taller = await prisma.$transaction(async (tx) => {
            if (dias) {
                // Baja lógica: los días que ya no están se desactivan (no se borran);
                // los que siguen o vuelven se actualizan y quedan activos.
                const nuevos = mapDias(dias);
                await tx.tallerDia.updateMany({
                    where: { taller_id: id, activo: true, dia_id: { notIn: nuevos.map((d) => d.dia_id) } },
                    data: { activo: false },
                });
                for (const d of nuevos) {
                    await tx.tallerDia.upsert({
                        where: { taller_id_dia_id: { taller_id: id, dia_id: d.dia_id } },
                        update: { hora_inicio: d.hora_inicio, hora_fin: d.hora_fin, activo: true },
                        create: { ...d, taller_id: id },
                    });
                }
            }

            return tx.taller.update({
                where: { id },
                data: tallerData,
                include: {
                    profesor: { select: { id: true, nombre: true, apellido: true } },
                    tallerDias: DIAS_VIGENTES,
                },
            });
        });

        const accion = req.body.activo === true ? 'reactivar' : req.body.activo === false ? 'desactivar' : 'editar';
        await auditLog({ req, accion, entidad: 'taller', entidad_id: id, detalle: req.body });

        res.json({ ok: true, data: taller });
    } catch (err) {
        handleError(res, err, "Error actualizando taller", { ...ERRORES, invalidReference: "El día o el profesor seleccionado no existe." });
    }
};

export const deleteTaller = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        await prisma.taller.update({ where: { id }, data: { activo: false } });
        await auditLog({ req, accion: 'desactivar', entidad: 'taller', entidad_id: id });
        res.json({ ok: true, message: "Taller desactivado." });
    } catch (err) {
        handleError(res, err, "Error desactivando taller", ERRORES);
    }
};

// ─── Inscripciones ───────────────────────────────────────

export const inscribirAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = parseId(req.params.id, "taller_id");
        const { alumno_id } = req.body;

        const inscripcion = await prisma.$transaction(async (tx) => {
            // Bloquea la fila del taller: dos inscripciones simultáneas no pueden pasarse del cupo
            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.talleres WHERE id = ${taller_id} FOR UPDATE`;

            const taller = await tx.taller.findUnique({
                where: { id: taller_id },
                include: { _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } } },
            });
            if (!taller) throw new HttpError(404, ERRORES.notFound);
            if (!taller.activo) throw new HttpError(400, "El taller está desactivado.");

            const alumno = await tx.alumno.findUnique({ where: { id: alumno_id }, select: { activo: true } });
            if (!alumno) throw new HttpError(404, "Alumno no encontrado.");
            if (!alumno.activo) throw new HttpError(400, "El alumno está desactivado. Reactivalo antes de inscribirlo.");

            const existente = await tx.inscripcion.findUnique({
                where: { alumno_id_taller_id: { alumno_id, taller_id } },
            });
            if (existente?.activa) throw new HttpError(409, "El alumno ya está inscripto en este taller.");

            if (taller._count.inscripciones >= taller.cupo_maximo) {
                throw new HttpError(409, `El taller está lleno (${taller.cupo_maximo}/${taller.cupo_maximo}).`);
            }

            // Si ya estuvo inscripto antes, se reactiva la misma inscripción (conserva su historial)
            return tx.inscripcion.upsert({
                where: { alumno_id_taller_id: { alumno_id, taller_id } },
                update: { activa: true },
                create: { alumno_id, taller_id },
            });
        });

        await auditLog({ req, accion: 'inscribir_alumno', entidad: 'inscripcion', entidad_id: inscripcion.id, detalle: { alumno_id, taller_id } });

        res.status(201).json({ ok: true, data: inscripcion });
    } catch (err) {
        handleError(res, err, "Error inscribiendo alumno");
    }
};

export const desinscribirAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = parseId(req.params.id, "taller_id");
        const alumno_id = parseId(req.params.alumno_id, "alumno_id");

        const inscripcion = await prisma.inscripcion.update({
            where: { alumno_id_taller_id: { alumno_id, taller_id } },
            data: { activa: false },
        });

        await auditLog({ req, accion: 'desinscribir_alumno', entidad: 'inscripcion', entidad_id: inscripcion.id, detalle: { alumno_id, taller_id } });

        res.json({ ok: true, message: "Alumno desinscripto." });
    } catch (err) {
        handleError(res, err, "Error desinscribiendo alumno", { notFound: "Inscripción no encontrada." });
    }
};

// ─── Días disponibles ────────────────────────────────────

export const getDias = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const dias = await prisma.dia.findMany({ orderBy: { id: "asc" } });
        res.json({ ok: true, data: dias });
    } catch (err) {
        handleError(res, err, "Error obteniendo días");
    }
};
