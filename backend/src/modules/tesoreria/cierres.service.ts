import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { HttpError } from "../../shared/utils/httpError";
import { finDeMes, hoyFecha, inicioDeMes, periodoActual } from "../../shared/utils/fechas";
import { crearContramovimiento } from "./tesoreria.service";
import { motivoParaNoCerrar, nombreDeMes, orden, periodoDeFecha, type Periodo } from "./periodos";

/**
 * Cierre de mes y arqueo de caja (database/17_cierres.sql).
 *
 *  · Cierre de mes: desde que se cierra, ese mes y los anteriores no admiten movimientos
 *    nuevos (además lo impide un trigger). Los meses se cierran en orden, de a uno. Solo se
 *    reabre el último, con motivo. El cierre guarda la foto del mes.
 *  · Arqueo de caja: se cuenta la plata y se compara con lo que dice el sistema. La
 *    diferencia se puede registrar como sobrante o faltante, y entonces el saldo del sistema
 *    queda igual a lo contado. Un arqueo no se borra: se anula.
 */

type Tx = Prisma.TransactionClient;
type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

export { motivoParaNoCerrar, nombreDeMes, orden, periodoDe, periodoDeFecha, proximoACerrar, type Periodo } from "./periodos";

export const CUENTA_SOBRANTE = "sobrante_caja";
export const CUENTA_FALTANTE = "faltante_caja";

/** El último mes cerrado (null si nunca se cerró ninguno). */
export async function ultimoMesCerrado(db: Tx | typeof prisma = prisma) {
    return db.cierreMes.findFirst({
        where: { activo: true },
        orderBy: [{ anio: "desc" }, { mes: "desc" }],
        select: { id: true, anio: true, mes: true },
    });
}

/** Rechaza una fecha que cae en un mes cerrado, con un mensaje que dice qué hacer. */
export async function exigirMesAbierto(fecha: Date, db: Tx | typeof prisma = prisma): Promise<void> {
    const ultimo = await ultimoMesCerrado(db);
    if (!ultimo || orden(periodoDeFecha(fecha)) > orden(ultimo)) return;
    throw new HttpError(400, `Tesorería está cerrada hasta ${nombreDeMes(ultimo)}: no se cargan movimientos con esa fecha. Cargalo con fecha de este mes y aclará en la descripción a qué corresponde.`);
}

// ─── Cierre de mes ───────────────────────────────────────────

export interface SaldoDeCaja { caja_id: number; nombre: string; saldo: string }
export interface TotalDeCuenta { cuenta_id: number | null; nombre: string; tipo: string; total: string }

/** Saldo de cada caja al final de un día (inclusive). */
async function saldosAl(db: Tx | typeof prisma, hasta: Date): Promise<{ id: number; nombre: string; activo: boolean; saldo: Decimal }[]> {
    return db.$queryRaw`
        SELECT c.id, c.nombre, c.activo,
               CASE WHEN c.fecha_saldo_inicial <= ${hasta}::date THEN c.saldo_inicial ELSE 0 END
               + COALESCE((SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto ELSE -m.monto END)
                             FROM argentinos_del_sud.movimientos m
                            WHERE m.caja_id = c.id AND m.fecha >= c.fecha_saldo_inicial AND m.fecha <= ${hasta}::date), 0)
               + COALESCE((SELECT SUM(m.monto)
                             FROM argentinos_del_sud.movimientos m
                            WHERE m.caja_destino_id = c.id AND m.fecha >= c.fecha_saldo_inicial AND m.fecha <= ${hasta}::date), 0) AS saldo
          FROM argentinos_del_sud.cajas c
         ORDER BY c.id`;
}

/** La foto de un mes: saldos de las cajas al último día, ingresos, egresos y totales por cuenta. */
export async function fotoDelMes(db: Tx | typeof prisma, periodo: Periodo) {
    const desde = inicioDeMes(periodo.anio, periodo.mes);
    const hasta = finDeMes(periodo.anio, periodo.mes);

    const [cajas, porCuenta] = await Promise.all([
        saldosAl(db, hasta),
        db.movimiento.groupBy({
            by: ["cuenta_id", "tipo"],
            where: { fecha: { gte: desde, lte: hasta }, tipo: { in: ["ingreso", "egreso"] } },
            _sum: { monto: true },
        }),
    ]);
    const ids = porCuenta.map((f) => f.cuenta_id).filter((id): id is number => id !== null);
    const cuentas = ids.length ? await db.cuenta.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } }) : [];
    const nombre = new Map(cuentas.map((c) => [c.id, c.nombre]));

    const cero = new Decimal(0);
    const suma = (tipo: string) => porCuenta.filter((f) => f.tipo === tipo).reduce((total, f) => total.plus(f._sum.monto ?? cero), cero);

    const saldos: SaldoDeCaja[] = cajas
        // Una caja dada de baja y en cero no aporta nada a la foto
        .filter((c) => c.activo || !new Decimal(c.saldo).isZero())
        .map((c) => ({ caja_id: c.id, nombre: c.nombre, saldo: new Decimal(c.saldo).toFixed(2) }));
    const totales: TotalDeCuenta[] = porCuenta
        .map((f) => ({
            cuenta_id: f.cuenta_id,
            nombre: f.cuenta_id !== null ? nombre.get(f.cuenta_id) ?? "Cuenta" : "Sin cuenta",
            tipo: f.tipo,
            total: (f._sum.monto ?? cero).toFixed(2),
        }))
        .sort((a, b) => a.tipo.localeCompare(b.tipo) * -1 || Number(b.total) - Number(a.total));

    return { ingresos: suma("ingreso"), egresos: suma("egreso"), saldos, totales };
}

// Un solo cierre o reapertura a la vez (el número es arbitrario: identifica este candado)
const candadoDeCierres = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(1700017)`;

export async function cerrarMes(periodo: Periodo, observaciones: string | null, usuarioId: number) {
    return prisma.$transaction(async (tx) => {
        await candadoDeCierres(tx);
        const ultimo = await ultimoMesCerrado(tx);
        const motivo = motivoParaNoCerrar(periodo, ultimo, periodoActual());
        if (motivo) throw new HttpError(400, motivo);

        const foto = await fotoDelMes(tx, periodo);
        return tx.cierreMes.create({
            data: {
                anio: periodo.anio, mes: periodo.mes,
                ingresos: foto.ingresos, egresos: foto.egresos,
                saldos: foto.saldos as unknown as Prisma.InputJsonValue,
                totales: foto.totales as unknown as Prisma.InputJsonValue,
                observaciones, cerrado_por_id: usuarioId,
            },
        });
    });
}

/** Reabre el último mes cerrado. El cierre no se borra: queda como historial, con el motivo. */
export async function reabrirMes(cierreId: number, motivo: string, usuarioId: number) {
    return prisma.$transaction(async (tx) => {
        await candadoDeCierres(tx);
        const cierre = await tx.cierreMes.findUnique({ where: { id: cierreId } });
        if (!cierre) throw new HttpError(404, "Cierre no encontrado.");
        if (!cierre.activo) throw new HttpError(400, "Ese mes ya está abierto.");
        const ultimo = await ultimoMesCerrado(tx);
        if (!ultimo || ultimo.id !== cierre.id) {
            throw new HttpError(400, `Solo se puede reabrir el último mes cerrado${ultimo ? ` (${nombreDeMes(ultimo)})` : ""}.`);
        }
        return tx.cierreMes.update({
            where: { id: cierreId },
            data: { activo: false, reabierto_por_id: usuarioId, reabierto_at: new Date(), motivo_reapertura: motivo },
        });
    });
}

// ─── Arqueo de caja ──────────────────────────────────────────

/** Saldo actual de una caja según los movimientos. */
async function saldoDeCaja(tx: Tx, cajaId: number): Promise<Decimal> {
    const filas = await saldosAl(tx, hoyFecha());
    return new Decimal(filas.find((c) => c.id === cajaId)?.saldo ?? 0);
}

export interface DatosDeArqueo {
    cajaId: number;
    contado: number;
    registrarDiferencia: boolean;
    observaciones: string | null;
    usuarioId: number;
}

export async function arquearCaja(datos: DatosDeArqueo) {
    return prisma.$transaction(async (tx) => {
        // Bloquea la caja: el saldo no puede cambiar entre que se lee y que se guarda el arqueo
        await tx.$queryRaw`SELECT id FROM argentinos_del_sud.cajas WHERE id = ${datos.cajaId} FOR UPDATE`;
        const caja = await tx.caja.findUnique({ where: { id: datos.cajaId }, select: { id: true, nombre: true, tipo: true, activo: true } });
        if (!caja || !caja.activo) throw new HttpError(400, "La caja elegida no existe o está dada de baja.");
        if (caja.tipo === "efectivo" && datos.contado < 0) throw new HttpError(400, "En una caja de efectivo no puede haber menos de cero.");

        const sistema = await saldoDeCaja(tx, caja.id);
        const contado = new Decimal(datos.contado).toDecimalPlaces(2);
        const diferencia = contado.minus(sistema);

        let movimientoId: number | null = null;
        if (!diferencia.isZero() && datos.registrarDiferencia) {
            const sobra = diferencia.isPositive();
            const cuenta = await tx.cuenta.findUnique({ where: { clave: sobra ? CUENTA_SOBRANTE : CUENTA_FALTANTE }, select: { id: true } });
            if (!cuenta) throw new HttpError(503, "Faltan las cuentas de diferencias de caja: corré database/17_cierres.sql.");
            const movimiento = await tx.movimiento.create({
                data: {
                    fecha: hoyFecha(),
                    tipo: sobra ? "ingreso" : "egreso",
                    cuenta_id: cuenta.id,
                    caja_id: caja.id,
                    monto: diferencia.abs(),
                    descripcion: `Arqueo de ${caja.nombre}: ${sobra ? "sobrante" : "faltante"}`,
                    origen: "arqueo",
                    registrado_por_id: datos.usuarioId,
                },
                select: { id: true },
            });
            movimientoId = movimiento.id;
        }

        const arqueo = await tx.cierreCaja.create({
            data: {
                caja_id: caja.id,
                fecha: hoyFecha(),
                saldo_sistema: sistema,
                saldo_contado: contado,
                diferencia,
                movimiento_id: movimientoId,
                observaciones: datos.observaciones,
                cerrado_por_id: datos.usuarioId,
            },
        });
        return { arqueo, caja };
    });
}

/** Anula un arqueo mal cargado. Si había registrado una diferencia, la revierte. */
export async function anularArqueo(arqueoId: number, motivo: string, usuarioId: number) {
    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM argentinos_del_sud.cierres_caja WHERE id = ${arqueoId} FOR UPDATE`;
        const arqueo = await tx.cierreCaja.findUnique({
            where: { id: arqueoId },
            include: { caja: { select: { nombre: true } }, movimiento: { include: { revertidoPor: { select: { id: true } } } } },
        });
        if (!arqueo) throw new HttpError(404, "Arqueo no encontrado.");
        if (!arqueo.activo) throw new HttpError(400, "Ese arqueo ya está anulado.");

        if (arqueo.movimiento && !arqueo.movimiento.revertidoPor) {
            await crearContramovimiento(tx, arqueo.movimiento, usuarioId, `Se anuló el arqueo: ${motivo}`);
        }
        const anulado = await tx.cierreCaja.update({
            where: { id: arqueoId },
            data: { activo: false, anulado_por_id: usuarioId, anulado_at: new Date(), motivo_anulacion: motivo },
        });
        return { arqueo: anulado, caja: arqueo.caja };
    });
}
