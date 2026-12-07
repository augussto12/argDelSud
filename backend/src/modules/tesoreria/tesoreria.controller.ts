import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { fechaAISO, finDeMes, hoyFecha, hoyISO, inicioDeMes, parseFecha, periodoActual } from "../../shared/utils/fechas";
import { queryBool, queryInt, queryIntEnRango, queryString } from "../../shared/utils/parseQuery";
import { crearContramovimiento, saldosDeCajas, totalesEntre } from "./tesoreria.service";
import { exigirMesAbierto, ultimoMesCerrado } from "./cierres.service";
import { resumenDeVerificaciones } from "./verificaciones.controller";
import { vencimientoAnterior } from "./compromisos.reglas";

/**
 * Tesorería: plan de cuentas, cajas, movimientos, flujo y reportes.
 *
 * Es un registro de lo que entra y lo que sale (percibido), no contabilidad de partida
 * doble. Las cuotas pendientes no figuran acá: entran recién cuando se cobran.
 */

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
const CERO = new Decimal(0);

const TIPOS = ["ingreso", "egreso", "transferencia"];

const SELECT_MOVIMIENTO = {
    id: true, fecha: true, tipo: true, monto: true, descripcion: true, origen: true,
    comprobante_tipo: true, comprobante_numero: true, motivo: true, creado_at: true,
    pago_id: true, revierte_id: true,
    cuenta: { select: { id: true, nombre: true } },
    caja: { select: { id: true, nombre: true } },
    cajaDestino: { select: { id: true, nombre: true } },
    centro: { select: { id: true, nombre: true } },
    registrado_por: { select: { id: true, nombre: true } },
    revertidoPor: { select: { id: true, fecha: true, motivo: true } },
} as const;

type MovimientoLeido = Prisma.MovimientoGetPayload<{ select: typeof SELECT_MOVIMIENTO }>;

/** `anulado` = tiene un contramovimiento que lo revierte. */
const presentar = (m: MovimientoLeido) => ({ ...m, anulado: Boolean(m.revertidoPor) });

function fechaDeQuery(raw: unknown, etiqueta: string): Date | undefined {
    const valor = queryString(raw as never);
    if (!valor) return undefined;
    const fecha = parseFecha(valor);
    if (!fecha) throw new HttpError(400, `Parámetro "${etiqueta}" inválido (se espera AAAA-MM-DD).`);
    return fecha;
}

function periodoDeQuery(req: AuthRequest): { mes: number; anio: number } {
    const actual = periodoActual();
    return {
        mes: queryIntEnRango(req.query.mes as never, actual.mes, 1, 12),
        anio: queryIntEnRango(req.query.anio as never, actual.anio, 2020, 2100),
    };
}

// ─── Resumen: cuánta plata hay y qué pasó hoy y este mes ────

export const getResumen = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const hoy = hoyFecha();
        const { mes, anio } = periodoActual();

        const [cajas, deHoy, delMes, pendientes, ultimos, aVerificar] = await Promise.all([
            saldosDeCajas(),
            totalesEntre(hoy, hoy),
            totalesEntre(inicioDeMes(anio, mes), finDeMes(anio, mes)),
            // Lo que falta cobrar de las cuotas del mes: es informativo, no es plata que haya entrado
            prisma.cuota.findMany({
                where: { estado: "pendiente", mes, anio },
                select: { monto_final: true, pagos: { where: { anulado: false }, select: { monto_abonado: true } } },
            }),
            prisma.movimiento.findMany({
                where: { origen: { not: "contramovimiento" } },
                orderBy: [{ fecha: "desc" }, { id: "desc" }],
                take: 8,
                select: SELECT_MOVIMIENTO,
            }),
            // Transferencias anotadas que tesorería todavía no vio en el banco
            resumenDeVerificaciones(),
        ]);

        const activas = cajas.filter((c) => c.activo);
        const total = activas.reduce((s, c) => s.plus(c.saldo), CERO);
        const porCobrarMes = pendientes.reduce(
            (s, c) => s.plus(c.monto_final).minus(c.pagos.reduce((p, x) => p.plus(x.monto_abonado), CERO)),
            CERO
        );

        res.json({
            ok: true,
            data: {
                cajas: activas,
                total,
                hoy: { ...deHoy, fecha: hoyISO() },
                mes: { ...delMes, resultado: delMes.ingresos.minus(delMes.egresos), mes, anio },
                porCobrarMes,
                aVerificar,
                ultimos: ultimos.map(presentar),
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo el resumen de tesorería");
    }
};

// ─── Movimientos ────────────────────────────────────────────

/** Arma el filtro de movimientos a partir de la query. Por defecto, el mes en curso. */
function filtroDeMovimientos(req: AuthRequest): { where: Prisma.MovimientoWhereInput; desde: Date; hasta: Date } {
    const { mes, anio } = periodoActual();
    const desde = fechaDeQuery(req.query.desde, "desde") ?? inicioDeMes(anio, mes);
    const hasta = fechaDeQuery(req.query.hasta, "hasta") ?? finDeMes(anio, mes);
    if (desde > hasta) throw new HttpError(400, "La fecha \"desde\" no puede ser posterior a \"hasta\".");

    const tipo = queryString(req.query.tipo as never);
    if (tipo && !TIPOS.includes(tipo)) throw new HttpError(400, 'Parámetro "tipo" inválido.');
    const cuenta_id = queryInt(req.query.cuenta_id as never, "cuenta_id");
    const caja_id = queryInt(req.query.caja_id as never, "caja_id");
    const centro_id = queryInt(req.query.centro_id as never, "centro_id");

    const where: Prisma.MovimientoWhereInput = { fecha: { gte: desde, lte: hasta } };
    if (tipo) where.tipo = tipo;
    if (cuenta_id !== undefined) where.cuenta_id = cuenta_id;
    if (centro_id !== undefined) where.centro_id = centro_id;
    // Una transferencia toca dos cajas: aparece al filtrar por cualquiera de las dos
    if (caja_id !== undefined) where.OR = [{ caja_id }, { caja_destino_id: caja_id }];
    return { where, desde, hasta };
}

export const getMovimientos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { where } = filtroDeMovimientos(req);
        // Las anulaciones son filas aparte; por defecto se ve el movimiento original marcado como anulado
        const verAnulaciones = queryBool(req.query.incluir_anulaciones as never) === true;

        const [movimientos, sumas] = await Promise.all([
            prisma.movimiento.findMany({
                where: { ...where, ...(verAnulaciones ? {} : { origen: { not: "contramovimiento" } }) },
                orderBy: [{ fecha: "desc" }, { id: "desc" }],
                take: 500,
                select: SELECT_MOVIMIENTO,
            }),
            // Los totales sí cuentan las anulaciones del período: son los números reales
            prisma.movimiento.groupBy({ by: ["tipo"], where: { ...where, tipo: { in: ["ingreso", "egreso"] } }, _sum: { monto: true } }),
        ]);

        const de = (tipo: string) => sumas.find((s) => s.tipo === tipo)?._sum.monto ?? CERO;
        const ingresos = where.tipo && where.tipo !== "ingreso" ? CERO : de("ingreso");
        const egresos = where.tipo && where.tipo !== "egreso" ? CERO : de("egreso");

        res.json({ ok: true, data: movimientos.map(presentar), totales: { ingresos, egresos, resultado: ingresos.minus(egresos) } });
    } catch (err) {
        handleError(res, err, "Error obteniendo movimientos");
    }
};

export const crearMovimiento = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { tipo, monto, cuenta_id, caja_id, caja_destino_id, centro_id, descripcion, comprobante_tipo, comprobante_numero } = req.body;

        const fecha = req.body.fecha ? parseFecha(req.body.fecha)! : hoyFecha();
        if (fecha > hoyFecha()) throw new HttpError(400, "La fecha no puede ser futura.");
        // Un mes cerrado no admite movimientos nuevos (además lo impide la base)
        await exigirMesAbierto(fecha);

        const esTransferencia = tipo === "transferencia";

        const caja = await prisma.caja.findUnique({ where: { id: caja_id }, select: { activo: true } });
        if (!caja || !caja.activo) throw new HttpError(400, "La caja elegida no existe o está dada de baja.");

        if (esTransferencia) {
            const destino = await prisma.caja.findUnique({ where: { id: caja_destino_id }, select: { activo: true } });
            if (!destino || !destino.activo) throw new HttpError(400, "La caja de destino no existe o está dada de baja.");
        } else {
            const cuenta = await prisma.cuenta.findUnique({ where: { id: cuenta_id }, select: { activo: true, tipo: true } });
            if (!cuenta || !cuenta.activo) throw new HttpError(400, "La cuenta elegida no existe o está dada de baja.");
            if (cuenta.tipo !== tipo) throw new HttpError(400, `Esa cuenta es de ${cuenta.tipo}: no sirve para un ${tipo}.`);
        }

        if (centro_id) {
            const centro = await prisma.centro.findUnique({ where: { id: centro_id }, select: { activo: true } });
            if (!centro || !centro.activo) throw new HttpError(400, "El centro elegido no existe o está dado de baja.");
        }

        const movimiento = await prisma.movimiento.create({
            data: {
                fecha,
                tipo,
                monto: new Decimal(monto),
                cuenta_id: esTransferencia ? null : cuenta_id,
                caja_id,
                caja_destino_id: esTransferencia ? caja_destino_id : null,
                centro_id: centro_id ?? null,
                descripcion: descripcion ?? null,
                comprobante_tipo: esTransferencia ? null : comprobante_tipo ?? null,
                comprobante_numero: esTransferencia ? null : comprobante_numero ?? null,
                origen: "manual",
                registrado_por_id: req.user!.id,
            },
            select: SELECT_MOVIMIENTO,
        });

        await auditLog({
            req, accion: "crear", entidad: "movimiento", entidad_id: movimiento.id,
            detalle: { tipo, monto, fecha: req.body.fecha ?? hoyISO(), cuenta: movimiento.cuenta?.nombre, caja: movimiento.caja.nombre, caja_destino: movimiento.cajaDestino?.nombre },
        });

        res.status(201).json({ ok: true, data: presentar(movimiento) });
    } catch (err) {
        handleError(res, err, "Error registrando movimiento");
    }
};

// Un movimiento no se edita ni se borra: se anula con un contramovimiento.
export const anularMovimiento = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { motivo } = req.body;

        const contra = await prisma.$transaction(async (tx) => {
            // Bloquea la fila: dos anulaciones a la vez no pueden generar dos contramovimientos
            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.movimientos WHERE id = ${id} FOR UPDATE`;

            const original = await tx.movimiento.findUnique({ where: { id }, include: { revertidoPor: { select: { id: true } } } });
            if (!original) throw new HttpError(404, "Movimiento no encontrado.");
            if (original.origen === "contramovimiento") throw new HttpError(400, "Una anulación no se puede anular. Cargá el movimiento de nuevo.");
            if (original.origen === "cuota") throw new HttpError(400, "Este ingreso viene del cobro de una cuota: se anula anulando el pago, desde Cuotas.");
            if (original.origen === "saldo_a_favor" || original.origen === "reclasificacion") {
                throw new HttpError(400, "Este movimiento es el saldo a favor de un recibo: se anula anulando el recibo, desde la ficha de la familia.");
            }
            if (original.origen === "arqueo") throw new HttpError(400, "Este movimiento es la diferencia de un arqueo de caja: se anula anulando el arqueo, desde Cierres.");
            if (original.revertidoPor) throw new HttpError(400, "El movimiento ya está anulado.");

            const contramovimiento = await crearContramovimiento(tx, original, req.user!.id, motivo);

            // Era el pago de un compromiso: el compromiso vuelve a deberse
            if (original.compromiso_id) {
                const compromiso = await tx.compromiso.findUnique({ where: { id: original.compromiso_id } });
                if (compromiso?.repeticion === "ninguna") {
                    await tx.compromiso.update({ where: { id: compromiso.id }, data: { estado: "pendiente" } });
                } else if (compromiso) {
                    // Uno mensual retrocede un mes solo si este era su último pago vigente
                    const posterior = await tx.movimiento.findFirst({
                        where: { compromiso_id: compromiso.id, origen: "manual", id: { gt: original.id }, revertidoPor: null },
                        select: { id: true },
                    });
                    if (!posterior) {
                        await tx.compromiso.update({
                            where: { id: compromiso.id },
                            data: { vencimiento: vencimientoAnterior(compromiso.vencimiento, compromiso.dia ?? compromiso.vencimiento.getUTCDate()) },
                        });
                    }
                }
            }
            return contramovimiento;
        });

        await auditLog({ req, accion: "anular", entidad: "movimiento", entidad_id: id, detalle: { motivo, contramovimiento_id: contra.id, monto: contra.monto.negated().toString() } });

        const anulado = await prisma.movimiento.findUniqueOrThrow({ where: { id }, select: SELECT_MOVIMIENTO });
        res.json({ ok: true, data: presentar(anulado), message: "Movimiento anulado." });
    } catch (err) {
        handleError(res, err, "Error anulando movimiento");
    }
};

// ─── Flujo de fondos ────────────────────────────────────────
// Con ?mes: día por día de ese mes. Sin ?mes: mes por mes del año.

export const getFlujo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const actual = periodoActual();
        const anio = queryIntEnRango(req.query.anio as never, actual.anio, 2020, 2100);
        const mes = queryInt(req.query.mes as never, "mes");
        if (mes !== undefined && (mes < 1 || mes > 12)) throw new HttpError(400, 'Parámetro "mes" inválido.');

        type Fila = { clave: string; ingresos: Decimal; egresos: Decimal };
        const desde = mes ? inicioDeMes(anio, mes) : inicioDeMes(anio, 1);
        const hasta = mes ? finDeMes(anio, mes) : finDeMes(anio, 12);

        const filas = mes
            ? await prisma.$queryRaw<Fila[]>`
                SELECT to_char(fecha, 'YYYY-MM-DD') AS clave,
                       COALESCE(SUM(monto) FILTER (WHERE tipo = 'ingreso'), 0) AS ingresos,
                       COALESCE(SUM(monto) FILTER (WHERE tipo = 'egreso'), 0)  AS egresos
                  FROM argentinos_del_sud.movimientos
                 WHERE fecha >= ${desde}::date AND fecha <= ${hasta}::date AND tipo <> 'transferencia'
                 GROUP BY fecha ORDER BY fecha`
            : await prisma.$queryRaw<Fila[]>`
                SELECT to_char(fecha, 'YYYY-MM') AS clave,
                       COALESCE(SUM(monto) FILTER (WHERE tipo = 'ingreso'), 0) AS ingresos,
                       COALESCE(SUM(monto) FILTER (WHERE tipo = 'egreso'), 0)  AS egresos
                  FROM argentinos_del_sud.movimientos
                 WHERE fecha >= ${desde}::date AND fecha <= ${hasta}::date AND tipo <> 'transferencia'
                 GROUP BY 1 ORDER BY 1`;

        let acumulado = CERO;
        let ingresos = CERO;
        let egresos = CERO;
        const detalle = filas.map((f) => {
            const neto = f.ingresos.minus(f.egresos);
            acumulado = acumulado.plus(neto);
            ingresos = ingresos.plus(f.ingresos);
            egresos = egresos.plus(f.egresos);
            return { periodo: f.clave, ingresos: f.ingresos, egresos: f.egresos, neto, acumulado };
        });

        res.json({ ok: true, data: { anio, mes: mes ?? null, detalle, totales: { ingresos, egresos, resultado: ingresos.minus(egresos) } } });
    } catch (err) {
        handleError(res, err, "Error obteniendo el flujo de fondos");
    }
};

// ─── Reporte mensual por cuenta y por centro ────────────────

export const getReporte = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { mes, anio } = periodoDeQuery(req);
        const inicio = inicioDeMes(anio, mes);
        const fin = finDeMes(anio, mes);
        const inicioAnterior = mes === 1 ? inicioDeMes(anio - 1, 12) : inicioDeMes(anio, mes - 1);

        type PorCuenta = { id: number; nombre: string; tipo: string; total: Decimal; anterior: Decimal };
        type PorCentro = { id: number | null; nombre: string; ingresos: Decimal; egresos: Decimal };

        const [cuentas, centros] = await Promise.all([
            prisma.$queryRaw<PorCuenta[]>`
                SELECT cu.id, cu.nombre, cu.tipo,
                       COALESCE(SUM(m.monto) FILTER (WHERE m.fecha >= ${inicio}::date), 0) AS total,
                       COALESCE(SUM(m.monto) FILTER (WHERE m.fecha <  ${inicio}::date), 0) AS anterior
                  FROM argentinos_del_sud.movimientos m
                  JOIN argentinos_del_sud.cuentas cu ON cu.id = m.cuenta_id
                 WHERE m.fecha >= ${inicioAnterior}::date AND m.fecha <= ${fin}::date AND m.tipo <> 'transferencia'
                 GROUP BY cu.id, cu.nombre, cu.tipo
                 ORDER BY cu.tipo DESC, 4 DESC, cu.nombre`,
            prisma.$queryRaw<PorCentro[]>`
                SELECT ce.id, COALESCE(ce.nombre, 'Sin centro') AS nombre,
                       COALESCE(SUM(m.monto) FILTER (WHERE m.tipo = 'ingreso'), 0) AS ingresos,
                       COALESCE(SUM(m.monto) FILTER (WHERE m.tipo = 'egreso'), 0)  AS egresos
                  FROM argentinos_del_sud.movimientos m
                  LEFT JOIN argentinos_del_sud.centros ce ON ce.id = m.centro_id
                 WHERE m.fecha >= ${inicio}::date AND m.fecha <= ${fin}::date AND m.tipo <> 'transferencia'
                 GROUP BY ce.id, ce.nombre
                 ORDER BY 2`,
        ]);

        const suma = (tipo: string) => cuentas.filter((c) => c.tipo === tipo).reduce((s, c) => s.plus(c.total), CERO);
        const ingresos = suma("ingreso");
        const egresos = suma("egreso");

        res.json({
            ok: true,
            data: {
                mes, anio,
                cuentas,
                centros: centros.map((c) => ({ ...c, resultado: c.ingresos.minus(c.egresos) })),
                totales: { ingresos, egresos, resultado: ingresos.minus(egresos) },
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo el reporte de tesorería");
    }
};

// ─── Cobros por cobrador y por medio ────────────────────────
// Para el cierre de caja: cuánto cobró cada persona en un día (o entre dos fechas) y con qué medio.

export const getCobrosPorCobrador = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const desde = fechaDeQuery(req.query.desde, "desde") ?? hoyFecha();
        const hasta = fechaDeQuery(req.query.hasta, "hasta") ?? desde;
        if (hasta < desde) throw new HttpError(400, 'La fecha "hasta" no puede ser anterior a "desde".');

        const [porMedio, porPersona, medios] = await Promise.all([
            prisma.$queryRaw<{ usuario_id: number | null; nombre: string; medio: string; total: Decimal }[]>`
                SELECT u.id AS usuario_id, COALESCE(u.nombre, 'Sin usuario') AS nombre, rm.medio, SUM(rm.monto) AS total
                  FROM argentinos_del_sud.recibo_medios rm
                  JOIN argentinos_del_sud.recibos r ON r.id = rm.recibo_id
                  LEFT JOIN argentinos_del_sud.usuarios u ON u.id = r.registrado_por_id
                 WHERE NOT r.anulado AND r.fecha >= ${desde}::date AND r.fecha <= ${hasta}::date
                 GROUP BY u.id, u.nombre, rm.medio`,
            prisma.$queryRaw<{ usuario_id: number | null; recibos: number }[]>`
                SELECT r.registrado_por_id AS usuario_id, COUNT(*)::int AS recibos
                  FROM argentinos_del_sud.recibos r
                 WHERE NOT r.anulado AND r.fecha >= ${desde}::date AND r.fecha <= ${hasta}::date
                   AND EXISTS (SELECT 1 FROM argentinos_del_sud.recibo_medios rm WHERE rm.recibo_id = r.id)
                 GROUP BY r.registrado_por_id`,
            prisma.medioPago.findMany({ orderBy: { nombre: "asc" }, select: { clave: true, nombre: true } }),
        ]);

        // Una fila por persona, con una columna por medio
        const personas = new Map<string, { usuario_id: number | null; nombre: string; recibos: number; medios: Record<string, Decimal>; total: Decimal }>();
        for (const fila of porMedio) {
            const clave = String(fila.usuario_id);
            const persona = personas.get(clave) ?? {
                usuario_id: fila.usuario_id, nombre: fila.nombre, medios: {}, total: CERO,
                recibos: porPersona.find((p) => p.usuario_id === fila.usuario_id)?.recibos ?? 0,
            };
            persona.medios[fila.medio] = (persona.medios[fila.medio] ?? CERO).plus(fila.total);
            persona.total = persona.total.plus(fila.total);
            personas.set(clave, persona);
        }
        const cobradores = [...personas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
        const usados = medios.filter((m) => cobradores.some((c) => c.medios[m.clave]));
        const totales: Record<string, Decimal> = {};
        for (const m of usados) totales[m.clave] = cobradores.reduce((s, c) => s.plus(c.medios[m.clave] ?? CERO), CERO);

        res.json({
            ok: true,
            data: {
                desde: fechaAISO(desde), hasta: fechaAISO(hasta),
                // Solo los medios con los que se cobró algo en esas fechas
                medios: usados,
                cobradores,
                totales,
                total: cobradores.reduce((s, c) => s.plus(c.total), CERO),
                recibos: cobradores.reduce((s, c) => s + c.recibos, 0),
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo los cobros por cobrador");
    }
};

// ─── Descarga para Excel (CSV con separador ";") ────────────

export const exportarMovimientos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { where, desde, hasta } = filtroDeMovimientos(req);
        const movimientos = await prisma.movimiento.findMany({
            where,
            orderBy: [{ fecha: "asc" }, { id: "asc" }],
            take: 20000,
            select: SELECT_MOVIMIENTO,
        });

        const celda = (v: unknown) => {
            const s = v === null || v === undefined ? "" : String(v);
            return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        // Un texto que empieza con = + - @ lo toma Excel como fórmula: se le antepone un apóstrofo
        const texto = (v: string | null | undefined) => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
        const dia = (d: Date) => d.toISOString().substring(0, 10).split("-").reverse().join("/");
        // Coma decimal: así Excel en español lo toma como número
        const plata = (d: Decimal) => d.toFixed(2).replace(".", ",");

        const filas = [
            ["Fecha", "Tipo", "Cuenta", "Caja", "Caja destino", "Centro", "Monto", "Descripción", "Comprobante", "Número", "Origen", "Estado", "Cargado por"],
            ...movimientos.map((m) => [
                dia(m.fecha), m.tipo, texto(m.cuenta?.nombre), texto(m.caja.nombre), texto(m.cajaDestino?.nombre), texto(m.centro?.nombre), plata(m.monto),
                texto(m.descripcion), m.comprobante_tipo?.replace("_", " "), texto(m.comprobante_numero),
                m.origen === "cuota" ? "cobro de cuota" : m.origen === "contramovimiento" ? "anulación"
                    : m.origen === "saldo_a_favor" ? "pago a cuenta" : m.origen === "reclasificacion" ? "saldo a favor aplicado" : "manual",
                m.revertidoPor ? "anulado" : "", texto(m.registrado_por?.nombre),
            ]),
        ];
        const csv = "﻿" + filas.map((f) => f.map(celda).join(";")).join("\r\n");

        await auditLog({ req, accion: "exportar", entidad: "movimiento", detalle: { desde: dia(desde), hasta: dia(hasta), filas: movimientos.length } });

        const nombre = `movimientos_${desde.toISOString().substring(0, 10)}_${hasta.toISOString().substring(0, 10)}.csv`;
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
        res.send(csv);
    } catch (err) {
        handleError(res, err, "Error exportando movimientos");
    }
};

// ─── Configuración: cuentas, cajas, centros y medios de cobro ──

export const getConfig = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const [cuentas, cajas, centros, medios, cerrado] = await Promise.all([
            prisma.cuenta.findMany({
                orderBy: [{ tipo: "desc" }, { nombre: "asc" }],
                select: { id: true, nombre: true, tipo: true, padre_id: true, clave: true, activo: true },
            }),
            saldosDeCajas(),
            prisma.centro.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true, activo: true } }),
            prisma.medioPago.findMany({ orderBy: { nombre: "asc" }, select: { clave: true, nombre: true, caja_id: true, requiere_verificacion: true } }),
            ultimoMesCerrado(),
        ]);
        // cerradoHasta: el último mes cerrado. Los movimientos nuevos llevan fecha posterior.
        res.json({ ok: true, data: { cuentas, cajas, centros, medios, cerradoHasta: cerrado ? { anio: cerrado.anio, mes: cerrado.mes } : null } });
    } catch (err) {
        handleError(res, err, "Error obteniendo la configuración de tesorería");
    }
};

const CONFLICTO_CUENTA = { conflict: "Ya existe una cuenta de ese tipo con ese nombre.", notFound: "Cuenta no encontrada." };

/** Una cuenta puede colgar de otra del mismo tipo que no cuelgue de nadie (dos niveles). */
async function verificarPadre(padreId: number, tipo: string, propiaId?: number): Promise<void> {
    if (padreId === propiaId) throw new HttpError(400, "Una cuenta no puede colgar de sí misma.");
    const padre = await prisma.cuenta.findUnique({ where: { id: padreId }, select: { tipo: true, padre_id: true, activo: true } });
    if (!padre || !padre.activo) throw new HttpError(400, "La cuenta madre no existe o está dada de baja.");
    if (padre.tipo !== tipo) throw new HttpError(400, "La cuenta madre tiene que ser del mismo tipo.");
    if (padre.padre_id) throw new HttpError(400, "El plan de cuentas tiene dos niveles: esa cuenta ya cuelga de otra.");
}

export const crearCuenta = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { nombre, tipo, padre_id } = req.body;
        if (padre_id) await verificarPadre(padre_id, tipo);
        const cuenta = await prisma.cuenta.create({ data: { nombre, tipo, padre_id: padre_id ?? null } });
        await auditLog({ req, accion: "crear", entidad: "cuenta", entidad_id: cuenta.id, detalle: { nombre, tipo } });
        res.status(201).json({ ok: true, data: cuenta });
    } catch (err) {
        handleError(res, err, "Error creando cuenta", CONFLICTO_CUENTA);
    }
};

export const editarCuenta = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { nombre, padre_id, activo } = req.body;

        const actual = await prisma.cuenta.findUnique({ where: { id }, include: { _count: { select: { hijas: true } } } });
        if (!actual) throw new HttpError(404, CONFLICTO_CUENTA.notFound);
        if (activo === false && actual.clave) throw new HttpError(400, "Esta cuenta la usa el sistema para los cobros de cuotas: no se da de baja.");
        if (padre_id) {
            if (actual._count.hijas > 0) throw new HttpError(400, "Esta cuenta tiene subcuentas: no puede colgar de otra.");
            await verificarPadre(padre_id, actual.tipo, id);
        }

        const cuenta = await prisma.cuenta.update({
            where: { id },
            data: {
                ...(nombre !== undefined ? { nombre } : {}),
                ...(padre_id !== undefined ? { padre_id } : {}),
                ...(activo !== undefined ? { activo } : {}),
            },
        });
        await auditLog({ req, accion: activo === false ? "desactivar" : "editar", entidad: "cuenta", entidad_id: id, detalle: req.body });
        res.json({ ok: true, data: cuenta });
    } catch (err) {
        handleError(res, err, "Error editando cuenta", CONFLICTO_CUENTA);
    }
};

const CONFLICTO_CAJA = { conflict: "Ya existe una caja con ese nombre.", notFound: "Caja no encontrada." };

export const crearCaja = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { nombre, tipo, saldo_inicial, fecha_saldo_inicial } = req.body;
        const caja = await prisma.caja.create({
            data: {
                nombre, tipo,
                saldo_inicial: new Decimal(saldo_inicial ?? 0),
                fecha_saldo_inicial: fecha_saldo_inicial ? parseFecha(fecha_saldo_inicial)! : hoyFecha(),
            },
        });
        await auditLog({ req, accion: "crear", entidad: "caja", entidad_id: caja.id, detalle: { nombre, tipo, saldo_inicial: saldo_inicial ?? 0 } });
        res.status(201).json({ ok: true, data: caja });
    } catch (err) {
        handleError(res, err, "Error creando caja", CONFLICTO_CAJA);
    }
};

export const editarCaja = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { nombre, tipo, saldo_inicial, fecha_saldo_inicial, activo } = req.body;

        const actual = await prisma.caja.findUnique({ where: { id }, include: { _count: { select: { medios: true } } } });
        if (!actual) throw new HttpError(404, CONFLICTO_CAJA.notFound);

        // Con meses cerrados, cambiar el saldo inicial cambiaría saldos ya informados
        const cambiaSaldoInicial = (saldo_inicial !== undefined && !new Decimal(saldo_inicial).equals(actual.saldo_inicial))
            || (fecha_saldo_inicial !== undefined && parseFecha(fecha_saldo_inicial)!.getTime() !== actual.fecha_saldo_inicial.getTime());
        if (cambiaSaldoInicial && await ultimoMesCerrado()) {
            throw new HttpError(400, "Ya hay meses cerrados: el saldo inicial de una caja no se cambia. Si hay una diferencia, registrala con un arqueo.");
        }

        if (activo === false && actual.activo) {
            if (actual._count.medios > 0) throw new HttpError(400, "A esta caja van cobros de cuotas. Cambiá primero a qué caja va cada medio de cobro.");
            const otras = await prisma.caja.count({ where: { activo: true, id: { not: id } } });
            if (otras === 0) throw new HttpError(400, "Es la única caja activa: tiene que quedar al menos una.");
        }

        const caja = await prisma.caja.update({
            where: { id },
            data: {
                ...(nombre !== undefined ? { nombre } : {}),
                ...(tipo !== undefined ? { tipo } : {}),
                ...(saldo_inicial !== undefined ? { saldo_inicial: new Decimal(saldo_inicial) } : {}),
                ...(fecha_saldo_inicial !== undefined ? { fecha_saldo_inicial: parseFecha(fecha_saldo_inicial)! } : {}),
                ...(activo !== undefined ? { activo } : {}),
            },
        });
        await auditLog({
            req, accion: activo === false ? "desactivar" : "editar", entidad: "caja", entidad_id: id,
            detalle: { ...req.body, ...(saldo_inicial !== undefined ? { saldo_inicial_anterior: actual.saldo_inicial.toString() } : {}) },
        });
        res.json({ ok: true, data: caja });
    } catch (err) {
        handleError(res, err, "Error editando caja", CONFLICTO_CAJA);
    }
};

const CONFLICTO_CENTRO = { conflict: "Ya existe un centro con ese nombre.", notFound: "Centro no encontrado." };

export const crearCentro = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const centro = await prisma.centro.create({ data: { nombre: req.body.nombre } });
        await auditLog({ req, accion: "crear", entidad: "centro", entidad_id: centro.id, detalle: { nombre: centro.nombre } });
        res.status(201).json({ ok: true, data: centro });
    } catch (err) {
        handleError(res, err, "Error creando centro", CONFLICTO_CENTRO);
    }
};

export const editarCentro = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { nombre, activo } = req.body;
        const centro = await prisma.centro.update({
            where: { id },
            data: { ...(nombre !== undefined ? { nombre } : {}), ...(activo !== undefined ? { activo } : {}) },
        });
        await auditLog({ req, accion: activo === false ? "desactivar" : "editar", entidad: "centro", entidad_id: id, detalle: req.body });
        res.json({ ok: true, data: centro });
    } catch (err) {
        handleError(res, err, "Error editando centro", CONFLICTO_CENTRO);
    }
};

/** A qué caja va lo que se cobra con cada medio (efectivo, transferencia, débito). */
export const editarMedio = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const clave = String(req.params.clave);
        const { caja_id, requiere_verificacion } = req.body as { caja_id?: number; requiere_verificacion?: boolean };
        let cajaNombre: string | undefined;
        if (caja_id !== undefined) {
            const caja = await prisma.caja.findUnique({ where: { id: caja_id }, select: { activo: true, nombre: true } });
            if (!caja || !caja.activo) throw new HttpError(400, "La caja elegida no existe o está dada de baja.");
            cajaNombre = caja.nombre;
        }

        const medio = await prisma.medioPago.update({
            where: { clave },
            data: { ...(caja_id !== undefined ? { caja_id } : {}), ...(requiere_verificacion !== undefined ? { requiere_verificacion } : {}) },
        });
        await auditLog({
            req, accion: "editar", entidad: "medio_pago",
            detalle: { medio: clave, ...(cajaNombre ? { caja: cajaNombre } : {}), ...(requiere_verificacion !== undefined ? { requiere_verificacion } : {}) },
        });
        res.json({ ok: true, data: medio });
    } catch (err) {
        handleError(res, err, "Error editando el medio de cobro", { notFound: "Medio de cobro no encontrado." });
    }
};
