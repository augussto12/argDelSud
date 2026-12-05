import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { periodoActual } from "../../shared/utils/fechas";
import { queryInt } from "../../shared/utils/parseQuery";
import { configuracionPublica, leerConfiguracion } from "./configuracion.service";
import {
    aplicarRecalculo, cargarContexto, generarMes, mensajeDeResumen, verRecalculo,
    type ResumenGeneracion, type Suposicion,
} from "./generacion.service";

// El mes: qué se generó, cuánto se espera cobrar y cuánto entró. Y las opciones del club.
// No hay un paso de "generar cuotas": se generan solas (ver generacion.service.ts).

/** Mes y año pedidos, o el mes en curso. No se trabaja más allá del mes que viene. */
function periodoPedido(mes: number | undefined, anio: number | undefined): { mes: number; anio: number } {
    const actual = periodoActual();
    if (mes === undefined && anio === undefined) return actual;
    if (mes === undefined || anio === undefined) throw new HttpError(400, "Indicá el mes y el año, o ninguno de los dos.");
    if (mes < 1 || mes > 12 || anio < 2020 || anio > 2100) throw new HttpError(400, "Período inválido.");
    const adelanto = (anio - actual.anio) * 12 + (mes - actual.mes);
    if (adelanto > 1) throw new HttpError(400, "Las cuotas se generan hasta el mes que viene, no más adelante.");
    return { mes, anio };
}

const periodoDeQuery = (req: AuthRequest) => periodoPedido(queryInt(req.query.mes, "mes"), queryInt(req.query.anio, "anio"));

// ─── Panel del mes ───────────────────────────────────────────

export const getMes = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { mes, anio } = periodoDeQuery(req);

        const [cuotas, config] = await Promise.all([
            prisma.cuota.findMany({
                where: { mes, anio, estado: { not: "anulada" } },
                select: {
                    concepto: true, estado: true, monto_final: true, descuento_aplicado: true,
                    alumno: { select: { familia_id: true } },
                    pagos: { where: { anulado: false }, select: { monto_abonado: true } },
                },
            }),
            leerConfiguracion(),
        ]);

        const redondo = (n: number) => Math.round(n * 100) / 100;
        const porConcepto = new Map<string, { concepto: string; cuotas: number; esperado: number; cobrado: number }>();
        const saldoPorFamilia = new Map<number, number>();
        let esperado = 0, cobrado = 0, descuentos = 0, pagadas = 0;

        for (const c of cuotas) {
            const final = Number(c.monto_final);
            const abonado = c.pagos.reduce((s, p) => s + Number(p.monto_abonado), 0);
            const saldo = c.estado === "pendiente" ? Math.max(0, final - abonado) : 0;

            esperado += final;
            cobrado += abonado;
            descuentos += Number(c.descuento_aplicado);
            if (c.estado === "pagada") pagadas++;

            const fila = porConcepto.get(c.concepto) ?? { concepto: c.concepto, cuotas: 0, esperado: 0, cobrado: 0 };
            fila.cuotas++;
            fila.esperado += final;
            fila.cobrado += abonado;
            porConcepto.set(c.concepto, fila);

            if (c.alumno.familia_id !== null) {
                saldoPorFamilia.set(c.alumno.familia_id, (saldoPorFamilia.get(c.alumno.familia_id) ?? 0) + saldo);
            }
        }

        // El resumen guardado es de la última generación completa: sirve si fue de este mismo mes
        const ultima = config.ultima_generacion_resumen as unknown as ResumenGeneracion | null;
        const paraRevisar = ultima && ultima.mes === mes && ultima.anio === anio ? ultima.para_revisar : [];

        res.json({
            ok: true,
            data: {
                mes, anio,
                cuotas: cuotas.length,
                pagadas,
                esperado: redondo(esperado),
                cobrado: redondo(cobrado),
                pendiente: redondo(esperado - cobrado),
                descuentos: redondo(descuentos),
                familias: saldoPorFamilia.size,
                familias_sin_pagar: [...saldoPorFamilia.values()].filter((s) => s > 0.004).length,
                por_concepto: ["social", "actividad", "combi", "otro"]
                    .map((c) => porConcepto.get(c))
                    .filter((f): f is NonNullable<typeof f> => Boolean(f))
                    .map((f) => ({ ...f, esperado: redondo(f.esperado), cobrado: redondo(f.cobrado) })),
                generacion_automatica: config.generacion_automatica,
                ultima_generacion: config.ultima_generacion,
                para_revisar: paraRevisar,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo el mes");
    }
};

// ─── Actualizar: genera lo que falte ─────────────────────────

export const actualizarMes = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { mes, anio } = periodoPedido(req.body.mes, req.body.anio);
        const resumen = await generarMes(mes, anio);

        await auditLog({
            req, accion: "generar_cuotas", entidad: "cuota",
            detalle: { mes, anio, generadas: resumen.generadas, familias: resumen.familias, para_revisar: resumen.para_revisar.length },
        });

        res.status(201).json({ ok: true, data: resumen, message: mensajeDeResumen(resumen) });
    } catch (err) {
        handleError(res, err, "Error generando las cuotas del mes");
    }
};

// ─── Una familia: qué le corresponde y qué cambiaría ─────────

async function familiaExistente(id: number): Promise<{ id: number; nombre: string }> {
    const familia = await prisma.familia.findUnique({ where: { id }, select: { id: true, nombre: true } });
    if (!familia) throw new HttpError(404, "Familia no encontrada.");
    return familia;
}

/**
 * Lo que le corresponde pagar a una familia en un mes con las reglas y los precios de hoy,
 * comparado con lo que ya tiene generado. No modifica nada.
 * Con `alumno_id` y `taller_id` responde "¿y si además se inscribe en este grupo?".
 */
export const getCalculoDeFamilia = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const familia = await familiaExistente(parseId(req.params.id));
        const { mes, anio } = periodoDeQuery(req);
        const alumnoId = queryInt(req.query.alumno_id, "alumno_id");
        const tallerId = queryInt(req.query.taller_id, "taller_id");
        const suponer: Suposicion | undefined = alumnoId !== undefined && tallerId !== undefined ? { alumnoId, tallerId } : undefined;

        const ctx = await cargarContexto(mes, anio);
        const r = await verRecalculo(familia.id, ctx, suponer);
        const nombreDe = new Map(r.socios.map((s) => [s.id, s.nombre]));
        const conNombre = <T extends { alumnoId: number }>(c: T) => ({ ...c, alumno: nombreDe.get(c.alumnoId) ?? "" });

        res.json({
            ok: true,
            data: {
                familia, mes, anio,
                total: Math.round(r.calculo.reduce((s, c) => s + c.montoFinal, 0) * 100) / 100,
                cuotas: r.calculo.map(conNombre),
                cambios: r.cambios.map((c) => ({ ...c, alumno: nombreDe.get(c.alumno_id) ?? "" })),
                faltan: r.faltan.map(conNombre),
                avisos: r.avisos,
            },
        });
    } catch (err) {
        handleError(res, err, "Error calculando las cuotas de la familia");
    }
};

/** Recalcula las cuotas pendientes del mes de una familia y genera las que le falten. */
export const recalcularFamilia = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const familia = await familiaExistente(parseId(req.params.id));
        const { mes, anio } = periodoPedido(req.body.mes, req.body.anio);

        const resultado = await aplicarRecalculo(familia.id, await cargarContexto(mes, anio));

        await auditLog({ req, accion: "recalcular_cuotas", entidad: "familia", entidad_id: familia.id, detalle: { mes, anio, ...resultado } });

        const partes: string[] = [];
        if (resultado.actualizadas > 0) partes.push(resultado.actualizadas === 1 ? "Se recalculó 1 cuota." : `Se recalcularon ${resultado.actualizadas} cuotas.`);
        if (resultado.generadas > 0) partes.push(resultado.generadas === 1 ? "Se generó 1 cuota que faltaba." : `Se generaron ${resultado.generadas} cuotas que faltaban.`);
        if (resultado.sin_cambiar > 0) partes.push(`${resultado.sin_cambiar === 1 ? "1 cuota no se cambió porque ya tiene" : `${resultado.sin_cambiar} cuotas no se cambiaron porque ya tienen`} pagos por más que el importe nuevo.`);
        if (partes.length === 0) partes.push("No había nada para cambiar: las cuotas ya estaban bien.");

        res.json({ ok: true, data: resultado, message: partes.join(" ") });
    } catch (err) {
        handleError(res, err, "Error recalculando las cuotas de la familia");
    }
};

// ─── Configuración ───────────────────────────────────────────

export const getConfiguracion = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        res.json({ ok: true, data: configuracionPublica(await leerConfiguracion()) });
    } catch (err) {
        handleError(res, err, "Error obteniendo la configuración");
    }
};

export const putConfiguracion = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        await leerConfiguracion();
        const actualizada = await prisma.configuracion.update({
            where: { id: 1 },
            data: { ...req.body, actualizado_at: new Date(), actualizado_por_id: req.user!.id },
        });

        await auditLog({ req, accion: "editar", entidad: "configuracion", detalle: req.body });

        res.json({ ok: true, data: configuracionPublica(actualizada) });
    } catch (err) {
        handleError(res, err, "Error guardando la configuración");
    }
};
