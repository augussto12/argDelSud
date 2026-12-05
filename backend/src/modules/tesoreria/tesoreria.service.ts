import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { HttpError } from "../../shared/utils/httpError";
import { hoyFecha } from "../../shared/utils/fechas";

/**
 * Tesorería: lo que comparten el módulo de tesorería y el de cuotas.
 *
 * Reglas:
 *  - Un movimiento no se modifica ni se borra (además lo impide un trigger en la base).
 *    Uno mal cargado se anula con un CONTRAMOVIMIENTO: otra fila igual con el monto en
 *    negativo y fecha de hoy. Así lo ya informado de días anteriores no cambia.
 *  - El cobro de una cuota genera su ingreso solo, en la misma transacción del pago.
 */

type Tx = Prisma.TransactionClient;
type Decimal = Prisma.Decimal;

/** Clave de la cuenta de ingreso a la que van los cobros de cuotas. */
export const CUENTA_CUOTAS = "cuotas";
/** Clave de la cuenta de ingreso de la cuota social (el estatuto pide llevarla aparte). */
export const CUENTA_CUOTA_SOCIAL = "cuota_social";

const MESES = ["", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Clave de la cuenta donde queda lo que una familia pagó de más, hasta que se aplica a una cuota. */
export const CUENTA_PAGOS_A_CUENTA = "pagos_a_cuenta";

/** La cuenta que el sistema usa por su cuenta para algo (cuotas, cuota social, pagos a cuenta). */
export async function cuentaDelSistema(tx: Tx, clave: string, script: string): Promise<{ id: number }> {
    const cuenta = await tx.cuenta.findUnique({ where: { clave }, select: { id: true } });
    if (!cuenta) throw new HttpError(503, `Falta una cuenta de tesorería: corré database/${script}.`);
    return cuenta;
}

/**
 * Ingreso en tesorería por el cobro de una cuota. Se llama dentro de la transacción del pago.
 * `cajaId` indica a qué caja entra; sin él, a la caja del medio de pago.
 */
export async function registrarIngresoDeCuota(
    tx: Tx,
    pago: { id: number; cuota_id: number; monto_abonado: Decimal; metodo_pago: string },
    usuarioId: number | null,
    cajaId?: number
): Promise<void> {
    const general = await tx.cuenta.findUnique({ where: { clave: CUENTA_CUOTAS }, select: { id: true } });
    if (!general) throw new HttpError(503, "Falta la cuenta de cuotas en tesorería: corré database/10_tesoreria.sql.");

    // Cada medio de cobro va a su caja (efectivo → Efectivo, transferencia → Banco…)
    const cajaDelCobro = cajaId ?? await cajaDeMedio(tx, pago.metodo_pago);

    const cuota = await tx.cuota.findUnique({
        where: { id: pago.cuota_id },
        select: {
            mes: true, anio: true, concepto: true, descripcion: true,
            alumno: { select: { nombre: true, apellido: true } },
            inscripcion: { select: { taller: { select: {
                nombre: true,
                disciplina: { select: {
                    cuenta: { select: { id: true, activo: true, tipo: true } },
                    centro: { select: { id: true, activo: true } },
                } },
            } } } },
        },
    });

    // A qué cuenta entra: la cuota social a "Cuotas sociales"; la de una actividad, a la cuenta
    // de su disciplina si tiene una. Lo demás, a la cuenta general de cuotas.
    const disciplina = cuota?.inscripcion?.taller.disciplina ?? null;
    let cuentaId = general.id;
    if (cuota?.concepto === "social") {
        const social = await tx.cuenta.findUnique({ where: { clave: CUENTA_CUOTA_SOCIAL }, select: { id: true } });
        if (social) cuentaId = social.id;
    } else if (disciplina?.cuenta?.activo && disciplina.cuenta.tipo === "ingreso") {
        cuentaId = disciplina.cuenta.id;
    }
    const centroId = disciplina?.centro?.activo ? disciplina.centro.id : null;

    const detalle = cuota ? (cuota.descripcion ?? cuota.inscripcion?.taller.nombre ?? "Cuota") : null;
    const descripcion = cuota
        ? `Cuota de ${MESES[cuota.mes]} ${cuota.anio} · ${cuota.alumno.apellido}, ${cuota.alumno.nombre} · ${detalle}`
        : "Cobro de cuota";

    await tx.movimiento.create({
        data: {
            fecha: hoyFecha(),
            tipo: "ingreso",
            cuenta_id: cuentaId,
            caja_id: cajaDelCobro,
            monto: pago.monto_abonado,
            descripcion,
            centro_id: centroId,
            origen: "cuota",
            pago_id: pago.id,
            registrado_por_id: usuarioId,
        },
    });
}

/** La caja a la que entra un medio de cobro; si el medio no tiene una, la primera caja activa. */
export async function cajaDeMedio(tx: Tx, medio: string): Promise<number> {
    const fila = await tx.medioPago.findUnique({ where: { clave: medio }, select: { caja_id: true } });
    const cajaId = fila?.caja_id
        ?? (await tx.caja.findFirst({ where: { activo: true }, orderBy: { id: "asc" }, select: { id: true } }))?.id;
    if (!cajaId) throw new HttpError(503, "No hay ninguna caja activa en tesorería para recibir el cobro.");
    return cajaId;
}

type MovimientoBase = {
    id: number; tipo: string; cuenta_id: number | null; caja_id: number; caja_destino_id: number | null;
    monto: Decimal; descripcion: string | null; centro_id: number | null; pago_id: number | null;
    recibo_id?: number | null;
};

/** Anula un movimiento con otro igual y de signo contrario, con fecha de hoy. */
export async function crearContramovimiento(tx: Tx, original: MovimientoBase, usuarioId: number | null, motivo: string) {
    return tx.movimiento.create({
        data: {
            fecha: hoyFecha(),
            tipo: original.tipo,
            cuenta_id: original.cuenta_id,
            caja_id: original.caja_id,
            caja_destino_id: original.caja_destino_id,
            monto: original.monto.negated(),
            descripcion: `Anulación: ${original.descripcion ?? "movimiento"}`,
            centro_id: original.centro_id,
            origen: "contramovimiento",
            revierte_id: original.id,
            pago_id: original.pago_id,
            // El saldo a favor de un recibo se calcula sumando sus movimientos: la anulación tiene que contar
            recibo_id: original.recibo_id ?? null,
            motivo,
            registrado_por_id: usuarioId,
        },
    });
}

/** Al anular el pago de una cuota: se revierte el ingreso que había generado. */
export async function revertirIngresoDeCuota(tx: Tx, pagoId: number, usuarioId: number): Promise<void> {
    const original = await tx.movimiento.findFirst({
        where: { pago_id: pagoId, origen: "cuota" },
        include: { revertidoPor: { select: { id: true } } },
    });
    // Sin movimiento (pago anterior a tesorería) o ya revertido: no hay nada que hacer
    if (!original || original.revertidoPor) return;
    await crearContramovimiento(tx, original, usuarioId, "Se anuló el pago de la cuota");
}

export interface SaldoCaja {
    id: number;
    nombre: string;
    tipo: string;
    saldo_inicial: Decimal;
    fecha_saldo_inicial: Date;
    activo: boolean;
    saldo: Decimal;
}

/**
 * Saldo de cada caja = saldo inicial + lo que entró − lo que salió, contando los
 * movimientos desde la fecha del saldo inicial. Se calcula, no se guarda.
 */
export async function saldosDeCajas(): Promise<SaldoCaja[]> {
    return prisma.$queryRaw<SaldoCaja[]>`
        SELECT c.id, c.nombre, c.tipo, c.saldo_inicial, c.fecha_saldo_inicial, c.activo,
               c.saldo_inicial
               + COALESCE((SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto ELSE -m.monto END)
                             FROM argentinos_del_sud.movimientos m
                            WHERE m.caja_id = c.id AND m.fecha >= c.fecha_saldo_inicial), 0)
               + COALESCE((SELECT SUM(m.monto)
                             FROM argentinos_del_sud.movimientos m
                            WHERE m.caja_destino_id = c.id AND m.fecha >= c.fecha_saldo_inicial), 0) AS saldo
          FROM argentinos_del_sud.cajas c
         ORDER BY c.activo DESC, c.id`;
}

/** Ingresos y egresos (sin transferencias) entre dos fechas, inclusive. */
export async function totalesEntre(desde: Date, hasta: Date): Promise<{ ingresos: Decimal; egresos: Decimal }> {
    const filas = await prisma.movimiento.groupBy({
        by: ["tipo"],
        where: { fecha: { gte: desde, lte: hasta }, tipo: { in: ["ingreso", "egreso"] } },
        _sum: { monto: true },
    });
    const de = (tipo: string) => filas.find((f) => f.tipo === tipo)?._sum.monto ?? new Prisma.Decimal(0);
    return { ingresos: de("ingreso"), egresos: de("egreso") };
}
