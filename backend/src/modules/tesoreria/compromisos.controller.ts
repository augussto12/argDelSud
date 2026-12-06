import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { fechaAISO, hoyFecha, hoyISO, inicioDeMes, parseFecha, periodoActual } from "../../shared/utils/fechas";
import { saldosDeCajas } from "./tesoreria.service";
import { exigirMesAbierto } from "./cierres.service";
import { orden, periodoDe } from "./periodos";
import { proyectar, sumarDias, tramoDe, vencimientoSiguiente } from "./compromisos.reglas";

/**
 * Compromisos a pagar (database/19_compromisos.sql) y proyección a 30 días.
 *
 * Un compromiso es algo que el club sabe que tiene que pagar. Pagarlo carga el egreso en
 * tesorería; uno mensual pasa solo al mes siguiente. No se borran: se dan de baja.
 */

const Decimal = Prisma.Decimal;
const MESES = ["", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const SELECT_COMPROMISO = {
    id: true, concepto: true, proveedor: true, monto: true, vencimiento: true, repeticion: true, dia: true,
    estado: true, observaciones: true, activo: true, creado_at: true,
    cuenta: { select: { id: true, nombre: true } },
    centro: { select: { id: true, nombre: true } },
} as const;

type CompromisoLeido = Prisma.CompromisoGetPayload<{ select: typeof SELECT_COMPROMISO }>;

const presentar = (c: CompromisoLeido, hoy: Date) => ({ ...c, tramo: tramoDe(c.vencimiento, hoy) });

/** La cuenta de un compromiso tiene que ser de egreso y estar activa. */
async function exigirCuentaDeEgreso(cuentaId: number): Promise<void> {
    const cuenta = await prisma.cuenta.findUnique({ where: { id: cuentaId }, select: { activo: true, tipo: true } });
    if (!cuenta || !cuenta.activo) throw new HttpError(400, "La cuenta elegida no existe o está dada de baja.");
    if (cuenta.tipo !== "egreso") throw new HttpError(400, "Un compromiso a pagar va a una cuenta de egreso.");
}

async function exigirCentro(centroId: number | null | undefined): Promise<void> {
    if (!centroId) return;
    const centro = await prisma.centro.findUnique({ where: { id: centroId }, select: { activo: true } });
    if (!centro || !centro.activo) throw new HttpError(400, "El centro elegido no existe o está dado de baja.");
}

export const getCompromisos = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const hoy = hoyFecha();
        const [pendientes, pagos] = await Promise.all([
            prisma.compromiso.findMany({
                where: { activo: true, estado: "pendiente" },
                orderBy: [{ vencimiento: "asc" }, { id: "asc" }],
                select: SELECT_COMPROMISO,
            }),
            // Los últimos pagos, para ver qué se pagó y poder anular uno mal cargado desde Movimientos
            prisma.movimiento.findMany({
                where: { compromiso_id: { not: null }, origen: "manual" },
                orderBy: { id: "desc" },
                take: 12,
                select: {
                    id: true, fecha: true, monto: true,
                    caja: { select: { id: true, nombre: true } },
                    compromiso: { select: { id: true, concepto: true, proveedor: true } },
                    revertidoPor: { select: { id: true } },
                },
            }),
        ]);

        const lista = pendientes.map((c) => presentar(c, hoy));
        const suma = (tramos: string[]) => lista.filter((c) => tramos.includes(c.tramo)).reduce((s, c) => s.plus(c.monto), new Decimal(0)).toString();

        res.json({
            ok: true,
            data: {
                hoy: hoyISO(),
                pendientes: lista,
                totales: {
                    vencido: suma(["vencido"]),
                    // "Esta semana" incluye lo que ya venció: también hay que pagarlo
                    semana: suma(["vencido", "semana"]),
                    mes: suma(["vencido", "semana", "mes"]),
                },
                pagos: pagos.map((p) => ({ id: p.id, fecha: p.fecha, monto: p.monto, caja: p.caja, compromiso: p.compromiso, anulado: Boolean(p.revertidoPor) })),
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo los compromisos");
    }
};

export const crearCompromiso = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { concepto, proveedor, cuenta_id, centro_id, monto, vencimiento, repeticion, observaciones } = req.body as {
            concepto: string; proveedor?: string | null; cuenta_id: number; centro_id?: number | null; monto: number;
            vencimiento: string; repeticion?: "ninguna" | "mensual"; observaciones?: string | null;
        };
        await exigirCuentaDeEgreso(cuenta_id);
        await exigirCentro(centro_id);

        const fecha = parseFecha(vencimiento)!;
        const mensual = repeticion === "mensual";
        const compromiso = await prisma.compromiso.create({
            data: {
                concepto, proveedor: proveedor ?? null, cuenta_id, centro_id: centro_id ?? null,
                monto: new Decimal(monto), vencimiento: fecha,
                repeticion: mensual ? "mensual" : "ninguna",
                // Uno mensual vence todos los meses el día de su primer vencimiento
                dia: mensual ? fecha.getUTCDate() : null,
                observaciones: observaciones ?? null, creado_por_id: req.user!.id,
            },
            select: SELECT_COMPROMISO,
        });
        await auditLog({
            req, accion: "crear", entidad: "compromiso", entidad_id: compromiso.id,
            detalle: { concepto, monto, vencimiento, repeticion: compromiso.repeticion, cuenta: compromiso.cuenta.nombre },
        });
        res.status(201).json({ ok: true, data: presentar(compromiso, hoyFecha()) });
    } catch (err) {
        handleError(res, err, "Error creando el compromiso");
    }
};

export const editarCompromiso = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { concepto, proveedor, cuenta_id, centro_id, monto, vencimiento, repeticion, observaciones, activo } = req.body as {
            concepto?: string; proveedor?: string | null; cuenta_id?: number; centro_id?: number | null; monto?: number;
            vencimiento?: string; repeticion?: "ninguna" | "mensual"; observaciones?: string | null; activo?: boolean;
        };

        const actual = await prisma.compromiso.findUnique({ where: { id } });
        if (!actual) throw new HttpError(404, "Compromiso no encontrado.");
        if (actual.estado === "pagado" && activo === undefined) throw new HttpError(400, "Ese compromiso ya está pagado: no se modifica.");
        if (cuenta_id !== undefined && cuenta_id !== actual.cuenta_id) await exigirCuentaDeEgreso(cuenta_id);
        if (centro_id !== undefined && centro_id !== actual.centro_id) await exigirCentro(centro_id);

        const fecha = vencimiento !== undefined ? parseFecha(vencimiento)! : actual.vencimiento;
        const mensual = (repeticion ?? actual.repeticion) === "mensual";
        const compromiso = await prisma.compromiso.update({
            where: { id },
            data: {
                ...(concepto !== undefined ? { concepto } : {}),
                ...(proveedor !== undefined ? { proveedor } : {}),
                ...(cuenta_id !== undefined ? { cuenta_id } : {}),
                ...(centro_id !== undefined ? { centro_id } : {}),
                ...(monto !== undefined ? { monto: new Decimal(monto) } : {}),
                ...(observaciones !== undefined ? { observaciones } : {}),
                ...(activo !== undefined ? { activo } : {}),
                ...(vencimiento !== undefined || repeticion !== undefined
                    ? { vencimiento: fecha, repeticion: mensual ? "mensual" : "ninguna", dia: mensual ? fecha.getUTCDate() : null }
                    : {}),
            },
            select: SELECT_COMPROMISO,
        });
        await auditLog({
            req, accion: activo === false ? "desactivar" : activo === true && !actual.activo ? "reactivar" : "editar",
            entidad: "compromiso", entidad_id: id, detalle: { concepto: compromiso.concepto, ...req.body },
        });
        res.json({ ok: true, data: presentar(compromiso, hoyFecha()) });
    } catch (err) {
        handleError(res, err, "Error editando el compromiso");
    }
};

/** Pagar un compromiso: carga el egreso en tesorería y, si es mensual, lo pasa al mes siguiente. */
export const pagarCompromiso = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { caja_id, monto, fecha } = req.body as { caja_id: number; monto?: number; fecha?: string };

        const dia = fecha ? parseFecha(fecha)! : hoyFecha();
        if (dia > hoyFecha()) throw new HttpError(400, "La fecha del pago no puede ser futura.");
        await exigirMesAbierto(dia);

        const resultado = await prisma.$transaction(async (tx) => {
            // Bloquea el compromiso: dos personas no lo pagan a la vez
            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.compromisos WHERE id = ${id} FOR UPDATE`;
            const compromiso = await tx.compromiso.findUnique({ where: { id } });
            if (!compromiso || !compromiso.activo) throw new HttpError(404, "Compromiso no encontrado.");
            if (compromiso.estado !== "pendiente") throw new HttpError(400, "Ese compromiso ya está pagado.");

            const caja = await tx.caja.findUnique({ where: { id: caja_id }, select: { activo: true, nombre: true } });
            if (!caja || !caja.activo) throw new HttpError(400, "La caja elegida no existe o está dada de baja.");

            const mensual = compromiso.repeticion === "mensual";
            const periodo = mensual ? ` · ${MESES[compromiso.vencimiento.getUTCMonth() + 1]} ${compromiso.vencimiento.getUTCFullYear()}` : "";
            const movimiento = await tx.movimiento.create({
                data: {
                    fecha: dia,
                    tipo: "egreso",
                    cuenta_id: compromiso.cuenta_id,
                    caja_id,
                    monto: monto !== undefined ? new Decimal(monto) : compromiso.monto,
                    centro_id: compromiso.centro_id,
                    descripcion: `${compromiso.concepto}${compromiso.proveedor ? ` · ${compromiso.proveedor}` : ""}${periodo}`,
                    origen: "manual",
                    compromiso_id: compromiso.id,
                    registrado_por_id: req.user!.id,
                },
                select: { id: true, monto: true },
            });

            const actualizado = await tx.compromiso.update({
                where: { id },
                data: mensual
                    ? { vencimiento: vencimientoSiguiente(compromiso.vencimiento, compromiso.dia ?? compromiso.vencimiento.getUTCDate()) }
                    : { estado: "pagado" },
                select: SELECT_COMPROMISO,
            });
            return { movimiento, compromiso: actualizado, caja: caja.nombre, pagado: compromiso.vencimiento };
        });

        await auditLog({
            req, accion: "pagar", entidad: "compromiso", entidad_id: id,
            detalle: {
                concepto: resultado.compromiso.concepto, monto: resultado.movimiento.monto.toString(), caja: resultado.caja,
                vencimiento: fechaAISO(resultado.pagado), movimiento_id: resultado.movimiento.id,
            },
        });
        res.status(201).json({ ok: true, data: { compromiso: presentar(resultado.compromiso, hoyFecha()), movimiento_id: resultado.movimiento.id } });
    } catch (err) {
        handleError(res, err, "Error pagando el compromiso");
    }
};

// ─── Proyección a 30 días ────────────────────────────────────

// Cuántos meses completos se miran para el «ritmo» de cobro
const MESES_DEL_RITMO = 3;

export const getProyeccion = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const hoy = hoyFecha();
        const hasta = sumarDias(hoy, 30);
        const actual = periodoActual();
        const desdeRitmo = periodoDe(orden(actual) - MESES_DEL_RITMO);

        const [cajas, porCobrar, cobrado, primero, compromisos] = await Promise.all([
            saldosDeCajas(),
            // Lo que falta cobrar de las cuotas que vencen de acá a 30 días, y de las ya vencidas
            prisma.$queryRaw<{ total: string }[]>`
                SELECT COALESCE(SUM(c.monto_final - COALESCE(p.pagado, 0)), 0)::text AS total
                  FROM argentinos_del_sud.cuotas c
                  LEFT JOIN (SELECT cuota_id, SUM(monto_abonado) AS pagado
                               FROM argentinos_del_sud.pagos WHERE NOT anulado GROUP BY cuota_id) p ON p.cuota_id = c.id
                 WHERE c.estado = 'pendiente' AND c.vencimiento <= ${hasta}::date`,
            // Lo que entró por cuotas en cada mes completo anterior (las anulaciones restan)
            prisma.$queryRaw<{ anio: number; mes: number; total: string }[]>`
                SELECT EXTRACT(YEAR FROM fecha)::int AS anio, EXTRACT(MONTH FROM fecha)::int AS mes, SUM(monto)::text AS total
                  FROM argentinos_del_sud.movimientos
                 WHERE pago_id IS NOT NULL AND tipo = 'ingreso'
                   AND fecha >= ${inicioDeMes(desdeRitmo.anio, desdeRitmo.mes)}::date
                   AND fecha < ${inicioDeMes(actual.anio, actual.mes)}::date
                 GROUP BY 1, 2`,
            prisma.movimiento.findFirst({ orderBy: { fecha: "asc" }, select: { fecha: true } }),
            prisma.compromiso.findMany({
                where: { activo: true, estado: "pendiente", vencimiento: { lte: hasta } },
                orderBy: [{ vencimiento: "asc" }, { id: "asc" }],
                select: SELECT_COMPROMISO,
            }),
        ]);

        // Solo cuentan los meses en los que el sistema ya estaba en uso
        const primerMes = primero ? orden({ anio: primero.fecha.getUTCFullYear(), mes: primero.fecha.getUTCMonth() + 1 }) : null;
        const cobradoPorMes: number[] = [];
        for (let n = orden(desdeRitmo); n < orden(actual); n++) {
            if (primerMes === null || n < primerMes) continue;
            const p = periodoDe(n);
            cobradoPorMes.push(Number(cobrado.find((f) => f.anio === p.anio && f.mes === p.mes)?.total ?? 0));
        }

        const saldo = cajas.filter((c) => c.activo).reduce((s, c) => s.plus(c.saldo), new Decimal(0));
        const aPagar = compromisos.reduce((s, c) => s.plus(c.monto), new Decimal(0));
        const proyeccion = proyectar({ saldo: saldo.toNumber(), porCobrar: Number(porCobrar[0]?.total ?? 0), cobradoPorMes, aPagar: aPagar.toNumber() });

        res.json({
            ok: true,
            data: {
                hoy: hoyISO(),
                hasta: fechaAISO(hasta),
                saldo: saldo.toString(),
                porCobrar: porCobrar[0]?.total ?? "0",
                aPagar: aPagar.toString(),
                ritmoMensual: proyeccion.ritmoMensual,
                // Con cuántos meses se calculó el ritmo (0 = todavía no hay un mes completo de uso)
                mesesDelRitmo: cobradoPorMes.length,
                siCobranTodos: proyeccion.siCobranTodos,
                alRitmo: proyeccion.alRitmo,
                compromisos: compromisos.map((c) => presentar(c, hoy)),
            },
        });
    } catch (err) {
        handleError(res, err, "Error calculando la proyección");
    }
};
