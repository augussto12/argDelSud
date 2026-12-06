import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { handleError } from "../../shared/utils/httpError";
import { periodoActual } from "../../shared/utils/fechas";
import { queryIntEnRango } from "../../shared/utils/parseQuery";

/**
 * Reportes de cuotas para la comisión:
 *  - Cobranza del mes: cuánto se esperaba cobrar, cuánto se cobró y qué porcentaje, por actividad.
 *  - Deuda por antigüedad: cuánto se debe de este mes, de hace uno, dos y tres o más meses.
 *  - Costo de los descuentos: cuánta plata resigna el club por hermanos, becas y demás.
 * Son solo de lectura: salen de las cuotas y de sus pagos vigentes.
 */

const redondear = (n: number): number => Math.round(n * 100) / 100;
const porcentaje = (parte: number, total: number): number => (total > 0 ? Math.round((parte / total) * 1000) / 10 : 0);

// Lo pagado de cada cuota, sin los pagos anulados
const PAGADO = `(SELECT cuota_id, SUM(monto_abonado) AS pagado FROM argentinos_del_sud.pagos WHERE NOT anulado GROUP BY cuota_id)`;

export const getCobranza = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const actual = periodoActual();
        const mes = queryIntEnRango(req.query.mes as never, actual.mes, 1, 12);
        const anio = queryIntEnRango(req.query.anio as never, actual.anio, 2020, 2100);
        const ordenActual = actual.anio * 12 + (actual.mes - 1);

        const [actividades, antiguedad, descuentos] = await Promise.all([
            prisma.$queryRawUnsafe<{ clave: string; nombre: string; cuotas: number; esperado: string; cobrado: string }[]>(`
                SELECT CASE WHEN c.concepto = 'social' THEN 'social' ELSE COALESCE(d.id::text, 'otras') END AS clave,
                       CASE WHEN c.concepto = 'social' THEN 'Cuota social' ELSE COALESCE(d.nombre, 'Otros conceptos') END AS nombre,
                       COUNT(*)::int AS cuotas,
                       COALESCE(SUM(c.monto_final), 0)::text AS esperado,
                       COALESCE(SUM(LEAST(COALESCE(p.pagado, 0), c.monto_final)), 0)::text AS cobrado
                  FROM argentinos_del_sud.cuotas c
                  LEFT JOIN argentinos_del_sud.inscripciones i ON i.id = c.inscripcion_id
                  LEFT JOIN argentinos_del_sud.talleres t ON t.id = i.taller_id
                  LEFT JOIN argentinos_del_sud.disciplinas d ON d.id = t.disciplina_id
                  LEFT JOIN ${PAGADO} p ON p.cuota_id = c.id
                 WHERE c.mes = $1 AND c.anio = $2 AND c.estado <> 'anulada'
                 GROUP BY 1, 2`, mes, anio),
            // La deuda de hoy, según de qué mes es la cuota: 0 = este mes, 1 y 2 = meses anteriores, 3 = tres o más
            prisma.$queryRawUnsafe<{ meses: number; cuotas: number; familias: number; deuda: string }[]>(`
                SELECT LEAST(GREATEST($1::int - (c.anio * 12 + c.mes - 1), 0), 3)::int AS meses,
                       COUNT(*)::int AS cuotas,
                       COUNT(DISTINCT a.familia_id)::int AS familias,
                       COALESCE(SUM(c.monto_final - COALESCE(p.pagado, 0)), 0)::text AS deuda
                  FROM argentinos_del_sud.cuotas c
                  JOIN argentinos_del_sud.alumnos a ON a.id = c.alumno_id
                  LEFT JOIN ${PAGADO} p ON p.cuota_id = c.id
                 WHERE c.estado = 'pendiente'
                 GROUP BY 1
                 ORDER BY 1`, ordenActual),
            prisma.$queryRawUnsafe<{ nombre: string; cuotas: number; socios: number; monto: string }[]>(`
                SELECT COALESCE(td.nombre, 'Otro descuento') AS nombre,
                       COUNT(*)::int AS cuotas,
                       COUNT(DISTINCT c.alumno_id)::int AS socios,
                       SUM(c.monto_original - c.monto_final)::text AS monto
                  FROM argentinos_del_sud.cuotas c
                  LEFT JOIN argentinos_del_sud.tipos_descuento td ON td.id = c.tipo_descuento_id
                 WHERE c.mes = $1 AND c.anio = $2 AND c.estado <> 'anulada' AND c.monto_original > c.monto_final
                 GROUP BY 1
                 ORDER BY SUM(c.monto_original - c.monto_final) DESC`, mes, anio),
        ]);

        // La cuota social primero; después las actividades por nombre
        actividades.sort((a, b) => Number(b.clave === "social") - Number(a.clave === "social") || a.nombre.localeCompare(b.nombre, "es"));
        const filas = actividades.map((a) => {
            const esperado = Number(a.esperado);
            const cobrado = Number(a.cobrado);
            return { clave: a.clave, nombre: a.nombre, cuotas: a.cuotas, esperado, cobrado, pendiente: redondear(esperado - cobrado), porcentaje: porcentaje(cobrado, esperado) };
        });
        const esperado = redondear(filas.reduce((s, f) => s + f.esperado, 0));
        const cobrado = redondear(filas.reduce((s, f) => s + f.cobrado, 0));
        const totalDescuentos = redondear(descuentos.reduce((s, d) => s + Number(d.monto), 0));

        res.json({
            ok: true,
            data: {
                mes, anio,
                actividades: filas,
                totales: { esperado, cobrado, pendiente: redondear(esperado - cobrado), porcentaje: porcentaje(cobrado, esperado) },
                // Siempre los cuatro tramos, aunque alguno esté en cero
                antiguedad: [0, 1, 2, 3].map((meses) => {
                    const fila = antiguedad.find((a) => a.meses === meses);
                    return { meses, cuotas: fila?.cuotas ?? 0, familias: fila?.familias ?? 0, deuda: Number(fila?.deuda ?? 0) };
                }),
                descuentos: descuentos.map((d) => ({ nombre: d.nombre, cuotas: d.cuotas, socios: d.socios, monto: Number(d.monto) })),
                // Qué parte de lo que se habría cobrado sin descuentos se resigna
                totalDescuentos,
                porcentajeDescuentos: porcentaje(totalDescuentos, esperado + totalDescuentos),
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo el reporte de cobranza");
    }
};
