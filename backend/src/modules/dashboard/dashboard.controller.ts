import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { handleError } from "../../shared/utils/httpError";
import { dateAHora, hoyFecha, periodoActual, ultimosPeriodos } from "../../shared/utils/fechas";
import { queryIntEnRango } from "../../shared/utils/parseQuery";
import { INSCRIPCION_VIGENTE } from "../talleres/talleres.controller";

const MESES_NOMBRE = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const redondear = (n: number) => Math.round(n * 100) / 100;

// ─── Stats generales del dashboard ──────────────────────────

export const getStats = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        // "Hoy" en hora de Argentina (el servidor corre en UTC)
        const hoy = hoyFecha();

        const [alumnosActivos, profesores, talleresActivos, asistenciaHoy] = await Promise.all([
            prisma.alumno.count({ where: { activo: true } }),
            prisma.profesor.count({ where: { activo: true } }),
            prisma.taller.count({ where: { activo: true } }),
            prisma.asistencia.count({ where: { fecha: hoy, presente: true } }),
        ]);

        res.json({
            ok: true,
            data: {
                alumnos_activos: alumnosActivos,
                profesores,
                talleres_activos: talleresActivos,
                asistencia_hoy: asistenciaHoy,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo stats del dashboard");
    }
};

// ─── Recaudación mensual ────────────────────────────────────
// Lo cobrado por período de cuota, para los últimos N meses, con desglose por taller.

export const getRecaudacion = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const meses = queryIntEnRango(req.query.meses, 6, 1, 24);
        const periodos = ultimosPeriodos(meses);

        const [talleres, pagos] = await Promise.all([
            prisma.taller.findMany({
                where: { activo: true },
                select: { id: true, nombre: true },
                orderBy: { nombre: "asc" },
            }),
            prisma.pago.findMany({
                where: { anulado: false, cuota: { estado: { not: "anulada" }, OR: periodos } },
                select: {
                    monto_abonado: true,
                    cuota: { select: { mes: true, anio: true, inscripcion: { select: { taller_id: true } } } },
                },
            }),
        ]);

        const nombrePorTaller = new Map(talleres.map((t) => [t.id, t.nombre]));

        const resultado = periodos.map((p) => {
            const entry: Record<string, string | number> = {
                periodo: `${MESES_NOMBRE[p.mes]} ${p.anio}`,
                mes: p.mes,
                anio: p.anio,
                total: 0,
            };
            for (const taller of talleres) entry[taller.nombre] = 0;
            return entry;
        });
        const entryPorPeriodo = new Map(resultado.map((r) => [`${r.mes}-${r.anio}`, r]));

        for (const pago of pagos) {
            const entry = entryPorPeriodo.get(`${pago.cuota.mes}-${pago.cuota.anio}`);
            if (!entry) continue;

            const monto = Number(pago.monto_abonado);
            // El total incluye lo cobrado por talleres hoy desactivados; el desglose solo los activos
            entry.total = redondear((entry.total as number) + monto);

            // La cuota social no es de ningún grupo: entra en el total y no en el desglose
            const tallerId = pago.cuota.inscripcion?.taller_id;
            const nombre = tallerId !== undefined ? nombrePorTaller.get(tallerId) : undefined;
            if (nombre) entry[nombre] = redondear((entry[nombre] as number) + monto);
        }

        // Cobrabilidad del mes en curso
        const { mes: mesActual, anio: anioActual } = periodoActual();

        const [cuotasMesActual, cuotasPagadasMesActual] = await Promise.all([
            prisma.cuota.count({ where: { mes: mesActual, anio: anioActual, estado: { not: "anulada" } } }),
            prisma.cuota.count({ where: { mes: mesActual, anio: anioActual, estado: "pagada" } }),
        ]);

        const cobrabilidad = cuotasMesActual > 0
            ? Math.round((cuotasPagadasMesActual / cuotasMesActual) * 100)
            : 0;

        res.json({
            ok: true,
            data: {
                recaudacion: resultado,
                talleres: talleres.map((t) => t.nombre),
                cobrabilidad,
                cuotas_total: cuotasMesActual,
                cuotas_pagadas: cuotasPagadasMesActual,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo recaudación");
    }
};

// ─── Calendario semanal ─────────────────────────────────────
// Talleres activos organizados por día de la semana con su horario.

export const getCalendario = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const tallerDias = await prisma.tallerDia.findMany({
            where: { activo: true, taller: { activo: true } },
            include: {
                taller: {
                    select: {
                        id: true,
                        nombre: true,
                        categoria: true,
                        disciplina: { select: { nombre: true } },
                        cupo_maximo: true,
                        profesor: { select: { nombre: true, apellido: true } },
                        _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } },
                    },
                },
                dia: { select: { id: true, nombre: true } },
            },
            orderBy: [{ dia_id: "asc" }, { hora_inicio: "asc" }],
        });

        const diasOrden = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
        const calendario: Record<string, unknown[]> = {};
        for (const dia of diasOrden) calendario[dia] = [];

        for (const td of tallerDias) {
            calendario[td.dia.nombre]?.push({
                taller_id: td.taller.id,
                nombre: td.taller.nombre,
                categoria: td.taller.disciplina?.nombre ?? td.taller.categoria,
                profesor: `${td.taller.profesor.nombre} ${td.taller.profesor.apellido}`,
                hora_inicio: dateAHora(td.hora_inicio),
                hora_fin: dateAHora(td.hora_fin),
                inscriptos: td.taller._count.inscripciones,
                cupo_maximo: td.taller.cupo_maximo,
            });
        }

        res.json({ ok: true, data: calendario });
    } catch (err) {
        handleError(res, err, "Error obteniendo calendario");
    }
};
