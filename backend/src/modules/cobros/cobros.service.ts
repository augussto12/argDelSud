import crypto from "crypto";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { HttpError } from "../../shared/utils/httpError";
import { hoyFecha } from "../../shared/utils/fechas";
import logger from "../../shared/utils/logger";
import {
    CUENTA_PAGOS_A_CUENTA, cajaDeMedio, crearContramovimiento, cuentaDelSistema, registrarIngresoDeCuota,
} from "../tesoreria/tesoreria.service";
import { imputar, ordenarParaImputar, repartirEnMedios, type CuotaPendiente } from "./imputacion";

/**
 * Cobros: todo lo que entra de una familia sale con un recibo (ver database/15_recibos.sql).
 *
 *  · Un recibo es de una familia y junta los pagos de varias cuotas. Su total es la suma de
 *    los medios con que se pagó (puede ser más de uno).
 *  · La plata se imputa de la cuota más vieja a la más nueva (ver imputacion.ts).
 *  · Si sobra, el sobrante es SALDO A FAVOR de la familia: entra a la cuenta «Pagos a cuenta»
 *    y se aplica solo a sus próximas cuotas. Al aplicarse pasa a la cuenta que corresponde
 *    sin mover la caja (dos movimientos que se compensan).
 *  · Nada se borra: un recibo se anula, con motivo, y sus pagos y movimientos se revierten.
 *  · Cada cobro viaja con un identificador único: un doble clic no lo carga dos veces.
 */

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

/** Método de un pago hecho con lo que sobraba de un recibo anterior. */
export const METODO_SALDO_A_FAVOR = "saldo_a_favor";

const centavos = (valor: Prisma.Decimal | number): number => Math.round(Number(valor) * 100);
const pesos = (c: number): number => c / 100;

const bloquearFamilia = (tx: Tx, familiaId: number) =>
    tx.$queryRaw`SELECT id FROM argentinos_del_sud.familias WHERE id = ${familiaId} FOR UPDATE`;

// ─── Lo que debe una familia ─────────────────────────────────

export interface Pendiente extends CuotaPendiente {
    alumno: { id: number; nombre: string; apellido: string };
    descripcion: string;
    vencimiento: Date;
    monto_final: number;
    abonado: number;
}

/** Las cuotas pendientes de una familia, con su saldo, en el orden en que se pagan. */
export async function pendientesDeFamilia(db: Db, familiaId: number, cuotaIds?: number[]): Promise<Pendiente[]> {
    const cuotas = await db.cuota.findMany({
        where: { estado: "pendiente", alumno: { familia_id: familiaId }, ...(cuotaIds ? { id: { in: cuotaIds } } : {}) },
        select: {
            id: true, anio: true, mes: true, concepto: true, descripcion: true, vencimiento: true, monto_final: true,
            alumno: { select: { id: true, nombre: true, apellido: true } },
            inscripcion: { select: { taller: { select: { nombre: true } } } },
            pagos: { where: { anulado: false }, select: { monto_abonado: true } },
        },
    });

    return ordenarParaImputar(cuotas.map((c) => {
        const abonado = c.pagos.reduce((s, p) => s + centavos(p.monto_abonado), 0);
        return {
            id: c.id, anio: c.anio, mes: c.mes, concepto: c.concepto,
            alumno: c.alumno,
            descripcion: c.descripcion ?? c.inscripcion?.taller.nombre ?? "Cuota",
            vencimiento: c.vencimiento,
            monto_final: Number(c.monto_final),
            abonado: pesos(abonado),
            saldo: pesos(centavos(c.monto_final) - abonado),
        };
    }).filter((c) => c.saldo > 0));
}

// ─── Saldo a favor ───────────────────────────────────────────

export interface Credito {
    recibo_id: number;
    numero: number;
    /** La caja donde está esa plata */
    caja_id: number;
    disponible: number;
    registrado_por_id: number | null;
}

/**
 * Lo que a una familia le sobró de recibos anteriores y todavía no se usó, del más viejo al
 * más nuevo. Sale de sumar los movimientos de la cuenta «Pagos a cuenta» de cada recibo.
 */
export async function creditosDeFamilia(db: Db, familiaId: number): Promise<Credito[]> {
    const filas = await db.$queryRaw<{ recibo_id: number; numero: number; caja_id: number; disponible: Prisma.Decimal; registrado_por_id: number | null }[]>`
        SELECT r.id AS recibo_id, r.numero, m.caja_id, SUM(m.monto) AS disponible, r.registrado_por_id
          FROM argentinos_del_sud.movimientos m
          JOIN argentinos_del_sud.recibos r ON r.id = m.recibo_id
          JOIN argentinos_del_sud.cuentas c ON c.id = m.cuenta_id
         WHERE r.familia_id = ${familiaId} AND NOT r.anulado AND c.clave = ${CUENTA_PAGOS_A_CUENTA}
         GROUP BY r.id, r.numero, m.caja_id, r.registrado_por_id
        HAVING SUM(m.monto) > 0
         ORDER BY r.id, m.caja_id`;
    return filas.map((f) => ({ ...f, disponible: Number(f.disponible) }));
}

/** Saldo a favor de varias familias a la vez (o de todas). Solo las que tienen alguno. */
export async function saldosAFavor(familiaIds?: number[]): Promise<Map<number, number>> {
    if (familiaIds && familiaIds.length === 0) return new Map();
    const filtro = familiaIds ? Prisma.sql`AND r.familia_id IN (${Prisma.join(familiaIds)})` : Prisma.empty;
    const filas = await prisma.$queryRaw<{ familia_id: number; saldo: Prisma.Decimal }[]>`
        SELECT r.familia_id, SUM(m.monto) AS saldo
          FROM argentinos_del_sud.movimientos m
          JOIN argentinos_del_sud.recibos r ON r.id = m.recibo_id
          JOIN argentinos_del_sud.cuentas c ON c.id = m.cuenta_id
         WHERE NOT r.anulado AND c.clave = ${CUENTA_PAGOS_A_CUENTA} ${filtro}
         GROUP BY r.familia_id
        HAVING SUM(m.monto) > 0`;
    return new Map(filas.map((f) => [f.familia_id, Number(f.saldo)]));
}

/**
 * Usa el saldo a favor de una familia para pagar sus cuotas pendientes (las indicadas, o
 * todas), de la más vieja a la más nueva. En tesorería no se mueve la caja: lo aplicado
 * sale de «Pagos a cuenta» y entra a la cuenta de cada cuota.
 */
export async function aplicarSaldoAFavor(tx: Tx, familiaId: number, usuarioId: number | null, cuotaIds?: number[]): Promise<{ aplicado: number; pagos: number }> {
    const creditos = await creditosDeFamilia(tx, familiaId);
    if (creditos.length === 0) return { aplicado: 0, pagos: 0 };
    const pendientes = await pendientesDeFamilia(tx, familiaId, cuotaIds);
    if (pendientes.length === 0) return { aplicado: 0, pagos: 0 };

    const cuentaACuenta = await cuentaDelSistema(tx, CUENTA_PAGOS_A_CUENTA, "15_recibos.sql");
    const saldos = new Map(pendientes.map((p) => [p.id, centavos(p.saldo)]));
    let aplicado = 0;
    let pagos = 0;

    for (const credito of creditos) {
        let disponible = centavos(credito.disponible);
        const quien = usuarioId ?? credito.registrado_por_id;
        if (quien === null) continue; // un pago necesita a alguien que lo registre

        for (const cuota of pendientes) {
            if (disponible <= 0) break;
            const saldo = saldos.get(cuota.id) ?? 0;
            if (saldo <= 0) continue;
            const monto = Math.min(disponible, saldo);

            const pago = await tx.pago.create({
                data: {
                    cuota_id: cuota.id,
                    monto_abonado: pesos(monto),
                    metodo_pago: METODO_SALDO_A_FAVOR,
                    observaciones: `Saldo a favor del recibo N.º ${credito.numero}`,
                    registrado_por_id: quien,
                    recibo_id: credito.recibo_id,
                },
            });
            await tx.movimiento.create({
                data: {
                    fecha: hoyFecha(),
                    tipo: "ingreso",
                    cuenta_id: cuentaACuenta.id,
                    caja_id: credito.caja_id,
                    monto: -pesos(monto),
                    descripcion: `Saldo a favor aplicado · recibo N.º ${credito.numero} · ${cuota.alumno.apellido}, ${cuota.alumno.nombre} · ${cuota.descripcion}`,
                    origen: "reclasificacion",
                    pago_id: pago.id,
                    recibo_id: credito.recibo_id,
                    registrado_por_id: usuarioId,
                },
            });
            await registrarIngresoDeCuota(tx, pago, usuarioId, credito.caja_id);

            if (monto === saldo) await tx.cuota.update({ where: { id: cuota.id }, data: { estado: "pagada" } });
            saldos.set(cuota.id, saldo - monto);
            disponible -= monto;
            aplicado += monto;
            pagos++;
        }
    }

    return { aplicado: pesos(aplicado), pagos };
}

// ─── Cobrar ──────────────────────────────────────────────────

/** Estados de un medio de pago de un recibo (database/18_verificacion.sql). */
export const ESTADO_ACREDITADO = "acreditado";
export const ESTADO_A_VERIFICAR = "a_verificar";

export interface MedioDelCobro {
    medio: string;
    monto: number;
    numero_operacion?: string | null;
}

export interface DatosDeCobro {
    familiaId: number;
    /** Las cuotas a pagar. Sin indicar: todas las pendientes de la familia */
    cuotaIds?: number[];
    medios: MedioDelCobro[];
    idempotencia?: string | null;
    observaciones?: string | null;
    usuarioId: number;
    /** false = no usa el saldo a favor que la familia ya tenga (por defecto se usa primero) */
    usarSaldoAFavor?: boolean;
    /** false = rechaza el cobro si la plata supera lo que debe (por defecto el sobrante queda a favor) */
    permitirSobrante?: boolean;
    /** true = cobra aunque el número de operación ya figure en otro recibo (quien cobra ya lo confirmó) */
    confirmarOperacionRepetida?: boolean;
}

async function siguienteNumeroDeRecibo(tx: Tx): Promise<number> {
    // La fila queda bloqueada hasta el final de la transacción: si el cobro falla, el número no se pierde
    const filas = await tx.$queryRaw<{ valor: number }[]>`
        UPDATE argentinos_del_sud.contadores SET valor = valor + 1 WHERE clave = 'recibo' RETURNING valor`;
    if (filas.length === 0) throw new HttpError(503, "Falta el contador de recibos: corré database/15_recibos.sql.");
    return filas[0].valor;
}

/**
 * Cobra a una familia y emite el recibo. Devuelve el id del recibo; si ese mismo cobro ya
 * había llegado (mismo identificador), devuelve el que ya existía sin cargar nada.
 */
export async function cobrar(datos: DatosDeCobro): Promise<{ recibo_id: number; repetido: boolean }> {
    const { familiaId, cuotaIds, medios, usuarioId } = datos;
    const idempotencia = datos.idempotencia?.trim() || null;

    const yaCargado = async () => (idempotencia
        ? (await prisma.recibo.findUnique({ where: { idempotencia }, select: { id: true } }))?.id ?? null
        : null);

    const previo = await yaCargado();
    if (previo !== null) return { recibo_id: previo, repetido: true };

    const total = medios.reduce((s, m) => s + centavos(m.monto), 0);
    if (total <= 0) throw new HttpError(400, "Indicá cuánto paga.");

    try {
        const recibo_id = await prisma.$transaction(async (tx) => {
            // Se bloquea la familia: dos cajas no cobran lo mismo a la vez, y no se pisa con la generación de cuotas
            await bloquearFamilia(tx, familiaId);

            const familia = await tx.familia.findUnique({ where: { id: familiaId }, select: { id: true, nombre: true } });
            if (!familia) throw new HttpError(404, "Familia no encontrada.");

            if (cuotaIds) {
                const elegidas = await pendientesDeFamilia(tx, familiaId, cuotaIds);
                if (elegidas.length !== new Set(cuotaIds).size) {
                    throw new HttpError(409, "Alguna de las cuotas elegidas ya no está pendiente o no es de esta familia. Actualizá la pantalla y volvé a intentar.");
                }
            }

            // Primero se usa lo que la familia ya tenía a favor; después, la plata de este cobro
            if (datos.usarSaldoAFavor !== false) await aplicarSaldoAFavor(tx, familiaId, usuarioId, cuotaIds);

            const pendientes = await pendientesDeFamilia(tx, familiaId, cuotaIds);
            const { imputaciones, sobrante } = imputar(pendientes, pesos(total));
            if (sobrante > 0 && datos.permitirSobrante === false) {
                const debe = pendientes.reduce((s, p) => s + centavos(p.saldo), 0);
                throw new HttpError(400, `El monto supera el saldo pendiente ($${pesos(debe).toFixed(2)}).`);
            }

            const cajas: number[] = [];
            // Los medios que tesorería verifica contra el banco (la transferencia) quedan «a verificar»
            const estados: string[] = [];
            for (const m of medios) {
                const medio = await tx.medioPago.findUnique({ where: { clave: m.medio }, select: { clave: true, requiere_verificacion: true } });
                if (!medio) throw new HttpError(400, `Medio de pago inválido: ${m.medio}.`);
                cajas.push(await cajaDeMedio(tx, m.medio));
                estados.push(medio.requiere_verificacion ? ESTADO_A_VERIFICAR : ESTADO_ACREDITADO);
            }

            // Un mismo comprobante presentado dos veces: se avisa antes de cobrar
            if (!datos.confirmarOperacionRepetida) {
                for (const m of medios) {
                    const operacion = m.numero_operacion?.trim();
                    if (!operacion) continue;
                    const previo = await tx.reciboMedio.findFirst({
                        where: { medio: m.medio, numero_operacion: { equals: operacion, mode: "insensitive" }, recibo: { anulado: false } },
                        select: { recibo: { select: { numero: true, fecha: true, familia: { select: { nombre: true } } } } },
                    });
                    if (previo) {
                        const fecha = previo.recibo.fecha.toISOString().substring(0, 10).split("-").reverse().join("/");
                        throw new HttpError(409, `El número de operación ${operacion} ya figura en el recibo N.º ${previo.recibo.numero} (familia ${previo.recibo.familia.nombre}, ${fecha}). Si es otro pago, confirmalo para cobrar igual.`, "operacion_repetida");
                    }
                }
            }

            const numero = await siguienteNumeroDeRecibo(tx);
            const recibo = await tx.recibo.create({
                data: {
                    numero,
                    familia_id: familiaId,
                    fecha: hoyFecha(),
                    total: pesos(total),
                    idempotencia,
                    codigo: crypto.randomBytes(16).toString("hex"),
                    observaciones: datos.observaciones ?? null,
                    registrado_por_id: usuarioId,
                    medios: {
                        create: medios.map((m, i) => ({ medio: m.medio, monto: m.monto, caja_id: cajas[i], numero_operacion: m.numero_operacion?.trim() || null, estado: estados[i] })),
                    },
                },
                select: { id: true },
            });

            // Un pago por cuota y por medio; cada uno entra a tesorería en la caja de su medio
            const { partes, sobrantes } = repartirEnMedios(imputaciones, medios);
            for (const parte of partes) {
                const pago = await tx.pago.create({
                    data: {
                        cuota_id: parte.cuotaId,
                        monto_abonado: parte.monto,
                        metodo_pago: medios[parte.medio].medio,
                        registrado_por_id: usuarioId,
                        recibo_id: recibo.id,
                    },
                });
                await registrarIngresoDeCuota(tx, pago, usuarioId, cajas[parte.medio]);
            }

            const canceladas = imputaciones.filter((i) => i.cancela).map((i) => i.cuotaId);
            if (canceladas.length > 0) await tx.cuota.updateMany({ where: { id: { in: canceladas } }, data: { estado: "pagada" } });

            // Lo que sobra queda a favor de la familia
            if (sobrantes.length > 0) {
                const cuentaACuenta = await cuentaDelSistema(tx, CUENTA_PAGOS_A_CUENTA, "15_recibos.sql");
                for (const s of sobrantes) {
                    await tx.movimiento.create({
                        data: {
                            fecha: hoyFecha(),
                            tipo: "ingreso",
                            cuenta_id: cuentaACuenta.id,
                            caja_id: cajas[s.medio],
                            monto: s.monto,
                            descripcion: `Pago a cuenta · Familia ${familia.nombre} · recibo N.º ${numero}`,
                            origen: "saldo_a_favor",
                            recibo_id: recibo.id,
                            registrado_por_id: usuarioId,
                        },
                    });
                }
            }

            return recibo.id;
        }, { timeout: 20_000 });

        return { recibo_id, repetido: false };
    } catch (err) {
        // Dos pedidos iguales al mismo tiempo: el segundo choca con el identificador único y devuelve el primero
        if ((err as { code?: string })?.code === "P2002") {
            const cargado = await yaCargado();
            if (cargado !== null) return { recibo_id: cargado, repetido: true };
        }
        throw err;
    }
}

// ─── Anular un recibo ────────────────────────────────────────

/**
 * Anula un recibo: sus pagos dejan de contar (también los que se hicieron después con su
 * saldo a favor), las cuotas vuelven a pendiente y sus movimientos de tesorería se revierten
 * con contramovimientos. El recibo no se borra y su número no se vuelve a usar.
 */
export async function anularRecibo(reciboId: number, motivo: string, usuarioId: number): Promise<{ cuotas_reabiertas: number }> {
    return prisma.$transaction(async (tx) => {
        const recibo = await tx.recibo.findUnique({ where: { id: reciboId }, select: { id: true, familia_id: true, anulado: true, numero: true } });
        if (!recibo) throw new HttpError(404, "Recibo no encontrado.");
        await bloquearFamilia(tx, recibo.familia_id);

        const actual = await tx.recibo.findUnique({ where: { id: reciboId }, select: { anulado: true } });
        if (actual?.anulado) throw new HttpError(400, "Ese recibo ya está anulado.");

        const pagos = await tx.pago.findMany({ where: { recibo_id: reciboId, anulado: false }, select: { id: true, cuota_id: true } });
        const ahora = new Date();
        if (pagos.length > 0) {
            await tx.pago.updateMany({ where: { id: { in: pagos.map((p) => p.id) } }, data: { anulado: true, anulado_at: ahora, anulado_por_id: usuarioId } });
        }

        // Se revierte todo lo que el recibo movió en tesorería y todavía no estaba revertido
        const movimientos = await tx.movimiento.findMany({
            where: {
                origen: { not: "contramovimiento" },
                revertidoPor: null,
                OR: [{ recibo_id: reciboId }, { pago_id: { in: pagos.map((p) => p.id) } }],
            },
            orderBy: { id: "asc" },
        });
        for (const m of movimientos) {
            await crearContramovimiento(tx, m, usuarioId, `Se anuló el recibo N.º ${recibo.numero}: ${motivo}`);
        }

        // Las cuotas que ya no quedan cubiertas vuelven a pendiente
        let reabiertas = 0;
        const cuotas = await tx.cuota.findMany({
            where: { id: { in: [...new Set(pagos.map((p) => p.cuota_id))] } },
            select: { id: true, estado: true, monto_final: true, pagos: { where: { anulado: false }, select: { monto_abonado: true } } },
        });
        for (const c of cuotas) {
            if (c.estado === "anulada") continue;
            const abonado = c.pagos.reduce((s, p) => s + centavos(p.monto_abonado), 0);
            const estado = abonado >= centavos(c.monto_final) ? "pagada" : "pendiente";
            if (estado !== c.estado) {
                await tx.cuota.update({ where: { id: c.id }, data: { estado } });
                if (estado === "pendiente") reabiertas++;
            }
        }

        await tx.recibo.update({
            where: { id: reciboId },
            data: { anulado: true, anulado_at: ahora, anulado_por_id: usuarioId, motivo_anulacion: motivo },
        });

        return { cuotas_reabiertas: reabiertas };
    }, { timeout: 20_000 });
}

// ─── Leer un recibo ──────────────────────────────────────────

const SELECT_RECIBO = {
    id: true, numero: true, fecha: true, total: true, codigo: true, observaciones: true, creado_at: true,
    anulado: true, anulado_at: true, motivo_anulacion: true,
    familia: {
        select: {
            id: true, nombre: true,
            responsables: { where: { activo: true, es_titular: true }, select: { nombre: true, telefono: true, email: true } },
        },
    },
    registrado_por: { select: { id: true, nombre: true } },
    anulado_por: { select: { id: true, nombre: true } },
    medios: { orderBy: { id: "asc" }, select: { medio: true, monto: true, numero_operacion: true, estado: true } },
    pagos: {
        orderBy: { id: "asc" },
        select: {
            id: true, monto_abonado: true, metodo_pago: true, anulado: true, creado_at: true,
            cuota: {
                select: {
                    id: true, mes: true, anio: true, concepto: true, descripcion: true,
                    alumno: { select: { id: true, nombre: true, apellido: true } },
                    inscripcion: { select: { taller: { select: { nombre: true } } } },
                },
            },
        },
    },
} as const;

type ReciboLeido = Prisma.ReciboGetPayload<{ select: typeof SELECT_RECIBO }>;

function presentarRecibo(r: ReciboLeido, nombresDeMedios: Map<string, string>) {
    // En un recibo anulado sus pagos están todos anulados: se muestran igual, para que se lea qué era
    const pagos = r.pagos.filter((p) => r.anulado || !p.anulado);

    type Item = { cuota_id: number; alumno: string; descripcion: string; mes: number; anio: number; concepto: string; monto: number };
    const agrupar = (lista: typeof pagos): Item[] => {
        const porCuota = new Map<number, Item>();
        for (const p of lista) {
            const c = p.cuota;
            const item = porCuota.get(c.id) ?? {
                cuota_id: c.id,
                alumno: `${c.alumno.nombre} ${c.alumno.apellido}`,
                descripcion: c.descripcion ?? c.inscripcion?.taller.nombre ?? "Cuota",
                mes: c.mes, anio: c.anio, concepto: c.concepto, monto: 0,
            };
            item.monto = pesos(centavos(item.monto) + centavos(p.monto_abonado));
            porCuota.set(c.id, item);
        }
        return [...porCuota.values()].sort((a, b) => a.anio - b.anio || a.mes - b.mes || a.alumno.localeCompare(b.alumno, "es") || (a.concepto === "social" ? -1 : 1));
    };

    // Lo que se pagó con la plata de este recibo, y lo que después se pagó con lo que le había sobrado
    const items = agrupar(pagos.filter((p) => p.metodo_pago !== METODO_SALDO_A_FAVOR));
    const aplicaciones = agrupar(pagos.filter((p) => p.metodo_pago === METODO_SALDO_A_FAVOR));
    const total = centavos(r.total);
    const imputado = items.reduce((s, i) => s + centavos(i.monto), 0);
    const aplicado = aplicaciones.reduce((s, i) => s + centavos(i.monto), 0);
    const titular = r.familia.responsables[0] ?? null;

    return {
        id: r.id,
        numero: r.numero,
        fecha: r.fecha,
        total: pesos(total),
        codigo: r.codigo,
        observaciones: r.observaciones,
        creado_at: r.creado_at,
        anulado: r.anulado,
        anulado_at: r.anulado_at,
        motivo_anulacion: r.motivo_anulacion,
        familia: { id: r.familia.id, nombre: r.familia.nombre },
        responsable: titular,
        registrado_por: r.registrado_por,
        anulado_por: r.anulado_por,
        medios: r.medios.map((m) => ({
            medio: m.medio, nombre: nombresDeMedios.get(m.medio) ?? m.medio, monto: Number(m.monto), numero_operacion: m.numero_operacion,
            // Tesorería todavía no confirmó que la transferencia llegó
            a_verificar: m.estado === ESTADO_A_VERIFICAR,
        })),
        items,
        /** Lo que quedó a cuenta al emitirlo (pagó de más) */
        a_cuenta: pesos(total - imputado),
        /** De eso, lo que ya se usó en cuotas posteriores */
        aplicaciones,
        /** Lo que todavía tiene a favor de este recibo */
        saldo_disponible: r.anulado ? 0 : pesos(total - imputado - aplicado),
    };
}

export type ReciboDetalle = ReturnType<typeof presentarRecibo>;

async function nombresDeMedios(): Promise<Map<string, string>> {
    const medios = await prisma.medioPago.findMany({ select: { clave: true, nombre: true } });
    return new Map([...medios.map((m) => [m.clave, m.nombre] as [string, string]), [METODO_SALDO_A_FAVOR, "Saldo a favor"]]);
}

export async function leerRecibo(donde: { id: number } | { codigo: string }): Promise<ReciboDetalle | null> {
    const recibo = await prisma.recibo.findUnique({ where: donde, select: SELECT_RECIBO });
    return recibo ? presentarRecibo(recibo, await nombresDeMedios()) : null;
}

export async function listarRecibos(filtro: { familiaId?: number; desde?: Date; hasta?: Date; limite?: number }): Promise<ReciboDetalle[]> {
    const recibos = await prisma.recibo.findMany({
        where: {
            ...(filtro.familiaId !== undefined ? { familia_id: filtro.familiaId } : {}),
            ...(filtro.desde || filtro.hasta ? { fecha: { ...(filtro.desde ? { gte: filtro.desde } : {}), ...(filtro.hasta ? { lte: filtro.hasta } : {}) } } : {}),
        },
        orderBy: { numero: "desc" },
        take: filtro.limite ?? 100,
        select: SELECT_RECIBO,
    });
    const nombres = await nombresDeMedios();
    return recibos.map((r) => presentarRecibo(r, nombres));
}

// ─── Deudores, por familia ───────────────────────────────────

/** Las familias que deben, de la más atrasada a la menos, con a quién llamar. */
export async function deudoresPorFamilia() {
    const hoy = hoyFecha();
    const cuotas = await prisma.cuota.findMany({
        where: { estado: "pendiente", alumno: { familia_id: { not: null } } },
        select: {
            id: true, mes: true, anio: true, vencimiento: true, monto_final: true,
            alumno: { select: { id: true, nombre: true, familia_id: true } },
            pagos: { where: { anulado: false }, select: { monto_abonado: true, creado_at: true } },
        },
    });

    type Fila = { deuda: number; cuotas: number; vencidas: number; masVieja: Date | null; socios: Map<number, string>; ultimoPago: Date | null };
    const porFamilia = new Map<number, Fila>();
    for (const c of cuotas) {
        const familiaId = c.alumno.familia_id as number;
        const saldo = centavos(c.monto_final) - c.pagos.reduce((s, p) => s + centavos(p.monto_abonado), 0);
        if (saldo <= 0) continue;
        const fila = porFamilia.get(familiaId) ?? { deuda: 0, cuotas: 0, vencidas: 0, masVieja: null, socios: new Map(), ultimoPago: null };
        fila.deuda += saldo;
        fila.cuotas++;
        fila.socios.set(c.alumno.id, c.alumno.nombre);
        if (c.vencimiento < hoy) {
            fila.vencidas++;
            if (!fila.masVieja || c.vencimiento < fila.masVieja) fila.masVieja = c.vencimiento;
        }
        for (const p of c.pagos) if (!fila.ultimoPago || p.creado_at > fila.ultimoPago) fila.ultimoPago = p.creado_at;
        porFamilia.set(familiaId, fila);
    }

    const ids = [...porFamilia.keys()];
    const [familias, saldos] = await Promise.all([
        prisma.familia.findMany({
            where: { id: { in: ids } },
            select: {
                id: true, nombre: true, activo: true,
                responsables: { where: { activo: true }, orderBy: [{ es_titular: "desc" }, { id: "asc" }], take: 1, select: { nombre: true, telefono: true } },
            },
        }),
        saldosAFavor(ids),
    ]);

    return familias
        .map((f) => {
            const fila = porFamilia.get(f.id)!;
            // Meses completos desde el vencimiento más viejo: 0 = venció hace menos de un mes
            const mesesAtraso = fila.masVieja
                ? Math.max(0, (hoy.getUTCFullYear() - fila.masVieja.getUTCFullYear()) * 12 + (hoy.getUTCMonth() - fila.masVieja.getUTCMonth()) - (hoy.getUTCDate() < fila.masVieja.getUTCDate() ? 1 : 0))
                : 0;
            return {
                familia: { id: f.id, nombre: f.nombre, activo: f.activo },
                responsable: f.responsables[0] ?? null,
                socios: [...fila.socios.values()],
                deuda: pesos(fila.deuda),
                cuotasPendientes: fila.cuotas,
                cuotasVencidas: fila.vencidas,
                venceDesde: fila.masVieja,
                mesesAtraso,
                saldoAFavor: saldos.get(f.id) ?? 0,
                ultimoPago: fila.ultimoPago,
            };
        })
        // Primero las que tienen algo vencido, de la más atrasada a la menos; a igual atraso, la que más debe
        .sort((a, b) => Number(b.cuotasVencidas > 0) - Number(a.cuotasVencidas > 0)
            || b.mesesAtraso - a.mesesAtraso || b.deuda - a.deuda || a.familia.nombre.localeCompare(b.familia.nombre, "es"));
}

// ─── Completar datos al arrancar ─────────────────────────────

/**
 * Los pagos anteriores a los recibos reciben el suyo: un recibo por pago, numerados por
 * fecha. Corre al arrancar el backend (después de completar las familias, porque un recibo
 * es de una familia) y es repetible: solo actúa sobre los pagos que todavía no tienen recibo.
 */
export async function completarRecibos(): Promise<void> {
    const sinRecibo = await prisma.pago.count({ where: { recibo_id: null } });
    if (sinRecibo === 0) return;

    const creados = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT valor FROM argentinos_del_sud.contadores WHERE clave = 'recibo' FOR UPDATE`;

        const n = await tx.$executeRaw`
            WITH nuevos AS (
                SELECT p.id AS pago_id, a.familia_id, p.monto_abonado, p.metodo_pago, p.registrado_por_id, p.creado_at,
                       p.anulado, p.anulado_at, p.anulado_por_id,
                       (p.creado_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date AS fecha,
                       (SELECT valor FROM argentinos_del_sud.contadores WHERE clave = 'recibo')
                           + ROW_NUMBER() OVER (ORDER BY p.creado_at, p.id) AS numero
                  FROM argentinos_del_sud.pagos p
                  JOIN argentinos_del_sud.cuotas c ON c.id = p.cuota_id
                  JOIN argentinos_del_sud.alumnos a ON a.id = c.alumno_id
                 WHERE p.recibo_id IS NULL AND a.familia_id IS NOT NULL AND p.monto_abonado > 0
            ), creados AS (
                INSERT INTO argentinos_del_sud.recibos
                       (numero, familia_id, fecha, total, idempotencia, codigo, registrado_por_id, creado_at,
                        anulado, anulado_at, anulado_por_id, motivo_anulacion)
                SELECT numero, familia_id, fecha, monto_abonado, 'pago-' || pago_id, replace(gen_random_uuid()::text, '-', ''),
                       registrado_por_id, creado_at, anulado, anulado_at, anulado_por_id,
                       CASE WHEN anulado THEN 'Pago anulado antes de que existieran los recibos' END
                  FROM nuevos
                RETURNING id, idempotencia
            )
            INSERT INTO argentinos_del_sud.recibo_medios (recibo_id, medio, monto, caja_id)
            SELECT cr.id, n.metodo_pago, n.monto_abonado,
                   COALESCE((SELECT caja_id FROM argentinos_del_sud.medios_pago WHERE clave = n.metodo_pago),
                            (SELECT MIN(id) FROM argentinos_del_sud.cajas))
              FROM creados cr
              JOIN nuevos n ON cr.idempotencia = 'pago-' || n.pago_id`;

        await tx.$executeRaw`
            UPDATE argentinos_del_sud.pagos p SET recibo_id = r.id
              FROM argentinos_del_sud.recibos r
             WHERE p.recibo_id IS NULL AND r.idempotencia = 'pago-' || p.id`;
        await tx.$executeRaw`
            UPDATE argentinos_del_sud.contadores
               SET valor = GREATEST(valor, (SELECT COALESCE(MAX(numero), 0) FROM argentinos_del_sud.recibos))
             WHERE clave = 'recibo'`;
        return n;
    }, { timeout: 120_000 });

    logger.info({ recibos: creados }, "Recibos completados para los pagos que no tenían");
}
