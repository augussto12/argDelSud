import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { parseFecha } from "../../shared/utils/fechas";
import { queryInt, queryString } from "../../shared/utils/parseQuery";
import { INSCRIPCION_VIGENTE } from "../talleres/talleres.controller";
import { esProfesor, exigirAlumnoPropio, exigirTallerPropio, filtroTalleres } from "../../shared/utils/alcanceProfesor";

type AlumnoLista = { id: number; nombre: string; apellido: string; dni: string | null };

// Pasar lista masivo (un taller, una fecha, todos los alumnos)
export const registrarAsistencia = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { taller_id, fecha, asistencias } = req.body as {
            taller_id: number;
            fecha: string;
            asistencias: { alumno_id: number; presente: boolean }[];
        };
        const fechaDate = parseFecha(fecha)!;
        const userId = req.user?.id ?? null;

        // Un profesor solo puede pasar lista en los talleres que dicta
        const taller = await prisma.taller.findFirst({ where: { id: taller_id, ...filtroTalleres(req) }, select: { id: true } });
        if (!taller) throw new HttpError(404, "Taller no encontrado.");

        // Solo se puede marcar a quien está inscripto hoy, o a quien ya tenía registro ese día
        // (permite corregir una lista vieja aunque el alumno después se haya dado de baja).
        const [inscriptos, yaRegistrados] = await Promise.all([
            prisma.inscripcion.findMany({ where: { taller_id, ...INSCRIPCION_VIGENTE }, select: { alumno_id: true } }),
            prisma.asistencia.findMany({ where: { taller_id, fecha: fechaDate }, select: { alumno_id: true } }),
        ]);
        const permitidos = new Set([...inscriptos.map((i) => i.alumno_id), ...yaRegistrados.map((a) => a.alumno_id)]);
        const ajenos = asistencias.filter((a) => !permitidos.has(a.alumno_id));
        if (ajenos.length > 0) {
            throw new HttpError(400, `Hay ${ajenos.length === 1 ? "un alumno que no está inscripto" : `${ajenos.length} alumnos que no están inscriptos`} en este taller. Recargá la lista.`);
        }

        // Transacción: se guarda la lista completa o nada
        const results = await prisma.$transaction(
            asistencias.map((a) =>
                prisma.asistencia.upsert({
                    where: {
                        alumno_id_taller_id_fecha: { alumno_id: a.alumno_id, taller_id, fecha: fechaDate },
                    },
                    update: { presente: a.presente, marcada_por_id: userId },
                    create: { alumno_id: a.alumno_id, taller_id, fecha: fechaDate, presente: a.presente, marcada_por_id: userId },
                })
            )
        );

        const presentes = asistencias.filter((a) => a.presente).length;
        await auditLog({
            req, accion: 'registrar_asistencia', entidad: 'asistencia',
            detalle: { taller_id, fecha: fecha.substring(0, 10), presentes, ausentes: asistencias.length - presentes },
        });

        res.json({ ok: true, data: results, message: `${results.length} registros guardados.` });
    } catch (err) {
        handleError(res, err, "Error registrando asistencia");
    }
};

// Obtener la lista de un taller en una fecha
export const getAsistenciaPorTallerFecha = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = parseId(req.params.taller_id, "taller_id");
        const fechaParam = queryString(req.query.fecha);

        if (!fechaParam) throw new HttpError(400, "La fecha es requerida (query param: fecha).");
        const fecha = parseFecha(fechaParam);
        if (!fecha) throw new HttpError(400, "Fecha inválida.");

        await exigirTallerPropio(req, taller_id);

        const [inscripciones, asistencias] = await Promise.all([
            prisma.inscripcion.findMany({
                where: { taller_id, ...INSCRIPCION_VIGENTE },
                include: { alumno: { select: { id: true, nombre: true, apellido: true, dni: true } } },
            }),
            prisma.asistencia.findMany({
                where: { taller_id, fecha },
                include: { alumno: { select: { id: true, nombre: true, apellido: true, dni: true } } },
            }),
        ]);

        const presentePorAlumno = new Map(asistencias.map((a) => [a.alumno_id, a.presente]));

        // Inscriptos actuales + quienes tienen registro ese día aunque ya no estén inscriptos
        const alumnos = new Map<number, AlumnoLista>();
        for (const i of inscripciones) alumnos.set(i.alumno_id, i.alumno);
        for (const a of asistencias) if (!alumnos.has(a.alumno_id)) alumnos.set(a.alumno_id, a.alumno);

        const lista = Array.from(alumnos.values())
            .sort((a, b) => a.apellido.localeCompare(b.apellido, "es") || a.nombre.localeCompare(b.nombre, "es"))
            .map((alumno) => ({
                alumno,
                presente: presentePorAlumno.get(alumno.id) ?? null, // null = no marcado aún
            }));

        res.json({ ok: true, data: lista, yaRegistrada: asistencias.length > 0 });
    } catch (err) {
        handleError(res, err, "Error obteniendo asistencia");
    }
};

// Historial de asistencia de un alumno
export const getAsistenciaAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const alumno_id = parseId(req.params.alumno_id, "alumno_id");
        const taller_id = queryInt(req.query.taller_id, "taller_id");
        const desde = queryString(req.query.desde);
        const hasta = queryString(req.query.hasta);

        // Un profesor ve el historial de sus alumnos, y solo lo que pasó en sus talleres
        await exigirAlumnoPropio(req, alumno_id);

        const where: any = { alumno_id };
        if (esProfesor(req)) where.taller = filtroTalleres(req);
        if (taller_id !== undefined) where.taller_id = taller_id;
        if (desde || hasta) {
            where.fecha = {};
            if (desde) {
                const d = parseFecha(desde);
                if (!d) throw new HttpError(400, 'Parámetro "desde" inválido.');
                where.fecha.gte = d;
            }
            if (hasta) {
                const h = parseFecha(hasta);
                if (!h) throw new HttpError(400, 'Parámetro "hasta" inválido.');
                where.fecha.lte = h;
            }
        }

        const asistencias = await prisma.asistencia.findMany({
            where,
            include: { taller: { select: { id: true, nombre: true } } },
            orderBy: { fecha: "desc" },
        });

        const total = asistencias.length;
        const presentes = asistencias.filter((a) => a.presente).length;

        res.json({
            ok: true,
            data: asistencias,
            resumen: {
                total,
                presentes,
                ausentes: total - presentes,
                porcentaje: total > 0 ? Math.round((presentes / total) * 100) : 0,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo asistencia de alumno");
    }
};
