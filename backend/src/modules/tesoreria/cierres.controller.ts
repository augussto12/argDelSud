import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError } from "../../shared/utils/httpError";
import { inicioDeMes, periodoActual } from "../../shared/utils/fechas";
import { saldosDeCajas } from "./tesoreria.service";
import {
    anularArqueo, arquearCaja, cerrarMes, nombreDeMes, orden, periodoDe, proximoACerrar, reabrirMes, type Periodo,
} from "./cierres.service";

// Cuántos meses hacia atrás muestra la pantalla
const MESES_A_LA_VISTA = 12;

const SELECT_ARQUEO = {
    id: true, fecha: true, saldo_sistema: true, saldo_contado: true, diferencia: true, movimiento_id: true,
    observaciones: true, creado_at: true, activo: true, anulado_at: true, motivo_anulacion: true,
    caja: { select: { id: true, nombre: true } },
    cerrado_por: { select: { id: true, nombre: true } },
    anulado_por: { select: { id: true, nombre: true } },
} as const;

/** Los meses de tesorería con su estado, las cajas con su último arqueo y los arqueos recientes. */
export const getCierres = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const actual = periodoActual();
        const desde = periodoDe(orden(actual) - (MESES_A_LA_VISTA - 1));

        const [cierres, porMes, primero, cajas, arqueos] = await Promise.all([
            prisma.cierreMes.findMany({
                orderBy: [{ anio: "desc" }, { mes: "desc" }, { id: "desc" }],
                include: { cerrado_por: { select: { nombre: true } }, reabierto_por: { select: { nombre: true } } },
            }),
            prisma.$queryRaw<{ anio: number; mes: number; tipo: string; total: string }[]>`
                SELECT EXTRACT(YEAR FROM fecha)::int AS anio, EXTRACT(MONTH FROM fecha)::int AS mes, tipo, SUM(monto)::text AS total
                  FROM argentinos_del_sud.movimientos
                 WHERE fecha >= ${inicioDeMes(desde.anio, desde.mes)}::date AND tipo IN ('ingreso', 'egreso')
                 GROUP BY 1, 2, 3`,
            prisma.movimiento.findFirst({ orderBy: { fecha: "asc" }, select: { fecha: true } }),
            saldosDeCajas(),
            prisma.cierreCaja.findMany({ orderBy: { id: "desc" }, take: 40, select: SELECT_ARQUEO }),
        ]);

        const vigentes = cierres.filter((c) => c.activo);
        const ultimo: Periodo | null = vigentes[0] ? { anio: vigentes[0].anio, mes: vigentes[0].mes } : null;
        // Desde dónde hay algo para cerrar: el primer movimiento, o un mes que ya se cerró alguna vez
        // (y se reabrió), lo que venga antes
        const conMovimientos: Periodo | null = primero ? { anio: primero.fecha.getUTCFullYear(), mes: primero.fecha.getUTCMonth() + 1 } : null;
        const primerCierre = cierres.reduce<Periodo | null>((min, c) => (!min || orden(c) < orden(min) ? { anio: c.anio, mes: c.mes } : min), null);
        const primerMes: Periodo | null = conMovimientos && primerCierre
            ? (orden(primerCierre) < orden(conMovimientos) ? primerCierre : conMovimientos)
            : conMovimientos ?? primerCierre;
        const proximo = proximoACerrar(ultimo, actual, primerMes);

        const total = (p: Periodo, tipo: string) => porMes.find((f) => f.anio === p.anio && f.mes === p.mes && f.tipo === tipo)?.total ?? "0";

        const meses = [];
        for (let n = orden(actual); n >= orden(desde); n--) {
            const p = periodoDe(n);
            // Antes del primer movimiento (o del primer cierre) no hay nada que mostrar
            if (n !== orden(actual) && (!primerMes || n < orden(primerMes))) continue;
            const cierre = vigentes.find((c) => c.anio === p.anio && c.mes === p.mes) ?? null;
            const cerrado = Boolean(ultimo && n <= orden(ultimo));
            // Si se reabrió, se muestra quién y por qué
            const reapertura = cerrado ? null : cierres.find((c) => !c.activo && c.anio === p.anio && c.mes === p.mes) ?? null;
            meses.push({
                anio: p.anio, mes: p.mes,
                estado: n === orden(actual) ? "en_curso" : cerrado ? "cerrado" : "abierto",
                // De un mes cerrado vale la foto del cierre; de uno abierto, lo que hay cargado hoy
                ingresos: cierre ? cierre.ingresos.toString() : total(p, "ingreso"),
                egresos: cierre ? cierre.egresos.toString() : total(p, "egreso"),
                cierre: cierre && {
                    id: cierre.id, cerrado_at: cierre.cerrado_at, cerrado_por: cierre.cerrado_por?.nombre ?? null,
                    observaciones: cierre.observaciones, saldos: cierre.saldos, totales: cierre.totales,
                    // Solo el último mes cerrado se puede reabrir
                    sePuedeReabrir: vigentes[0]?.id === cierre.id,
                },
                reapertura: reapertura && {
                    reabierto_at: reapertura.reabierto_at, reabierto_por: reapertura.reabierto_por?.nombre ?? null, motivo: reapertura.motivo_reapertura,
                },
            });
        }

        res.json({
            ok: true,
            data: {
                actual, ultimoCerrado: ultimo, proximo,
                meses,
                cajas: cajas.filter((c) => c.activo).map((c) => ({
                    id: c.id, nombre: c.nombre, tipo: c.tipo, saldo: c.saldo,
                    ultimoArqueo: arqueos.find((a) => a.activo && a.caja.id === c.id) ?? null,
                })),
                arqueos,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo los cierres");
    }
};

export const postCerrarMes = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { anio, mes, observaciones } = req.body as { anio: number; mes: number; observaciones?: string | null };
        const cierre = await cerrarMes({ anio, mes }, observaciones ?? null, req.user!.id);
        await auditLog({
            req, accion: "cerrar_mes", entidad: "cierre_mes", entidad_id: cierre.id,
            detalle: { mes: nombreDeMes({ anio, mes }), ingresos: cierre.ingresos.toString(), egresos: cierre.egresos.toString() },
        });
        res.status(201).json({ ok: true, data: cierre, message: `Quedó cerrado ${nombreDeMes({ anio, mes })}.` });
    } catch (err) {
        handleError(res, err, "Error cerrando el mes");
    }
};

export const postReabrirMes = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { motivo } = req.body as { motivo: string };
        const cierre = await reabrirMes(id, motivo, req.user!.id);
        await auditLog({
            req, accion: "reabrir_mes", entidad: "cierre_mes", entidad_id: cierre.id,
            detalle: { mes: nombreDeMes(cierre), motivo },
        });
        res.json({ ok: true, data: cierre, message: `Se reabrió ${nombreDeMes(cierre)}.` });
    } catch (err) {
        handleError(res, err, "Error reabriendo el mes");
    }
};

export const postArqueo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { caja_id, saldo_contado, registrar_diferencia, observaciones } = req.body as {
            caja_id: number; saldo_contado: number; registrar_diferencia?: boolean; observaciones?: string | null;
        };
        const { arqueo, caja } = await arquearCaja({
            cajaId: caja_id, contado: saldo_contado, registrarDiferencia: registrar_diferencia ?? true,
            observaciones: observaciones ?? null, usuarioId: req.user!.id,
        });
        await auditLog({
            req, accion: "arqueo", entidad: "cierre_caja", entidad_id: arqueo.id,
            detalle: {
                caja: caja.nombre, sistema: arqueo.saldo_sistema.toString(), contado: arqueo.saldo_contado.toString(),
                diferencia: arqueo.diferencia.toString(), registrada: arqueo.movimiento_id !== null,
            },
        });
        res.status(201).json({ ok: true, data: arqueo });
    } catch (err) {
        handleError(res, err, "Error registrando el arqueo");
    }
};

export const postAnularArqueo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { motivo } = req.body as { motivo: string };
        const { arqueo, caja } = await anularArqueo(id, motivo, req.user!.id);
        await auditLog({
            req, accion: "anular", entidad: "cierre_caja", entidad_id: arqueo.id,
            detalle: { caja: caja.nombre, diferencia: arqueo.diferencia.toString(), motivo },
        });
        res.json({ ok: true, data: arqueo });
    } catch (err) {
        handleError(res, err, "Error anulando el arqueo");
    }
};
