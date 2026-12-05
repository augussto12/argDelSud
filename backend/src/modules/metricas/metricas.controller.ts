import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { handleError } from "../../shared/utils/httpError";
import { hoyFecha, ultimosPeriodos } from "../../shared/utils/fechas";
import { queryIntEnRango } from "../../shared/utils/parseQuery";
import { INSCRIPCION_VIGENTE } from "../talleres/talleres.controller";
import { cargarPrecios, precioDeGrupoEn } from "../cuotas/precios.service";

const MESES_NOMBRE = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const redondear = (n: number) => Math.round(n * 100) / 100;

// ─── Métricas financieras completas (Cash Flow) ─────────────
// Las cuotas anuladas y los pagos anulados quedan fuera de todos los totales.

export const getMetricas = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const meses = queryIntEnRango(req.query.meses, 12, 1, 36);
        const periodos = ultimosPeriodos(meses); // termina en el mes actual (hora de Argentina)
        const noAnulada = { estado: { not: "anulada" } };
        const hoy = hoyFecha();
        const precios = await cargarPrecios();

        const [
            talleres,
            facturadoPorPeriodo,
            pagadasPorPeriodo,
            pagosDelRango,
            recaudadoPorCuota,
            inscriptosPorTaller,
            pendientesPorInscripcion,
            cuotasPendientes,
            totalBecas,
            alumnosActivos,
            inscripcionesActivas,
        ] = await Promise.all([
            prisma.taller.findMany({
                where: { activo: true },
                select: { id: true, nombre: true, disciplina_id: true, nivel_id: true },
                orderBy: { nombre: "asc" },
            }),
            // Facturado y cantidad de cuotas por mes/año
            prisma.cuota.groupBy({
                by: ["mes", "anio"],
                _sum: { monto_final: true },
                _count: true,
                where: { ...noAnulada, OR: periodos },
            }),
            prisma.cuota.groupBy({
                by: ["mes", "anio"],
                _count: true,
                where: { estado: "pagada", OR: periodos },
            }),
            // Cobrado por mes/año (según el período de la cuota)
            prisma.pago.findMany({
                where: { anulado: false, cuota: { ...noAnulada, OR: periodos } },
                select: { monto_abonado: true, cuota: { select: { mes: true, anio: true } } },
            }),
            // Recaudado histórico, para el ranking por taller
            prisma.pago.findMany({
                where: { anulado: false, cuota: noAnulada },
                select: { monto_abonado: true, cuota: { select: { inscripcion: { select: { taller_id: true } } } } },
            }),
            prisma.inscripcion.groupBy({
                by: ["taller_id"],
                _count: true,
                where: INSCRIPCION_VIGENTE,
            }),
            prisma.cuota.findMany({
                where: { estado: "pendiente", inscripcion_id: { not: null } },
                select: { inscripcion: { select: { taller_id: true } } },
            }),
            // Deuda total = saldo de todas las cuotas pendientes
            prisma.cuota.findMany({
                where: { estado: "pendiente" },
                select: { monto_final: true, pagos: { where: { anulado: false }, select: { monto_abonado: true } } },
            }),
            prisma.cuota.aggregate({ _sum: { descuento_aplicado: true }, where: noAnulada }),
            prisma.alumno.count({ where: { activo: true } }),
            prisma.inscripcion.count({ where: INSCRIPCION_VIGENTE }),
        ]);

        // ─── Cash flow mensual ───
        const key = (p: { mes: number; anio: number }) => `${p.mes}-${p.anio}`;

        const cobradoMap = new Map<string, number>();
        for (const pago of pagosDelRango) {
            const k = key(pago.cuota);
            cobradoMap.set(k, (cobradoMap.get(k) || 0) + Number(pago.monto_abonado));
        }
        const facturadoMap = new Map(facturadoPorPeriodo.map((f) => [key(f), { monto: Number(f._sum.monto_final || 0), cuotas: f._count }]));
        const pagadasMap = new Map(pagadasPorPeriodo.map((c) => [key(c), c._count]));

        const cashFlow = periodos.map((p) => {
            const facturado = facturadoMap.get(key(p))?.monto || 0;
            const cuotasTotal = facturadoMap.get(key(p))?.cuotas || 0;
            const cobrado = redondear(cobradoMap.get(key(p)) || 0);
            const cuotasPagadas = pagadasMap.get(key(p)) || 0;

            return {
                periodo: `${MESES_NOMBRE[p.mes]} ${p.anio}`,
                mes: p.mes,
                anio: p.anio,
                facturado: redondear(facturado),
                cobrado,
                pendiente: redondear(Math.max(0, facturado - cobrado)),
                cobrabilidad: cuotasTotal > 0 ? Math.round((cuotasPagadas / cuotasTotal) * 100) : 0,
                cuotasTotal,
                cuotasPagadas,
            };
        });

        // ─── Ranking de talleres ───
        const recaudadoPorTaller = new Map<number, number>();
        for (const pago of recaudadoPorCuota) {
            // La cuota social no es de ningún grupo: no entra en el ranking
            const tallerId = pago.cuota.inscripcion?.taller_id;
            if (tallerId === undefined) continue;
            recaudadoPorTaller.set(tallerId, (recaudadoPorTaller.get(tallerId) || 0) + Number(pago.monto_abonado));
        }
        const inscriptosMap = new Map(inscriptosPorTaller.map((i) => [i.taller_id, i._count]));
        const pendientesPorTaller = new Map<number, number>();
        for (const c of pendientesPorInscripcion) {
            const tallerId = c.inscripcion?.taller_id;
            if (tallerId === undefined) continue;
            pendientesPorTaller.set(tallerId, (pendientesPorTaller.get(tallerId) || 0) + 1);
        }

        const rankingTalleres = talleres
            .map((taller) => {
                const inscriptos = inscriptosMap.get(taller.id) || 0;
                const precio = precioDeGrupoEn(precios, taller, hoy)?.monto ?? 0;
                return {
                    id: taller.id,
                    nombre: taller.nombre,
                    precio_mensual: precio,
                    recaudado: redondear(recaudadoPorTaller.get(taller.id) || 0),
                    inscriptos,
                    cuotasPendientes: pendientesPorTaller.get(taller.id) || 0,
                    proyeccion_mensual: redondear(inscriptos * precio),
                };
            })
            .sort((a, b) => b.recaudado - a.recaudado || a.nombre.localeCompare(b.nombre, "es"));

        // ─── Resumen ───
        const mesActualData = cashFlow[cashFlow.length - 1];

        const deudaTotal = cuotasPendientes.reduce((total, cuota) => {
            const abonado = cuota.pagos.reduce((s, p) => s + Number(p.monto_abonado), 0);
            return total + Math.max(0, Number(cuota.monto_final) - abonado);
        }, 0);

        res.json({
            ok: true,
            data: {
                resumen: {
                    recaudadoMesActual: mesActualData?.cobrado || 0,
                    facturadoMesActual: mesActualData?.facturado || 0,
                    cobrabilidadMesActual: mesActualData?.cobrabilidad || 0,
                    proyeccionMensual: redondear(rankingTalleres.reduce((s, t) => s + t.proyeccion_mensual, 0)),
                    deudaTotal: redondear(deudaTotal),
                    totalBecasDescuento: Number(totalBecas._sum.descuento_aplicado || 0),
                    alumnosActivos,
                    inscripcionesActivas,
                },
                cashFlow,
                rankingTalleres,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo métricas");
    }
};
