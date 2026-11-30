import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import logger from "../../shared/utils/logger";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { finDeMes, inicioDeMes, periodoActual } from "../../shared/utils/fechas";
import { queryInt, queryString } from "../../shared/utils/parseQuery";
import { INSCRIPCION_VIGENTE } from "../talleres/talleres.controller";
import { registrarIngresoDeCuota, revertirIngresoDeCuota } from "../tesoreria/tesoreria.service";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

const ESTADOS = ["pendiente", "pagada", "anulada"];
const MESES = ["", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/**
 * Regla del sistema: nada se borra físicamente. Un pago mal cargado se ANULA
 * (`anulado = true`) y deja de contar en saldos, deudas y métricas, pero el registro queda.
 */
const PAGO_VIGENTE = { anulado: false } as const;

/** Suma solo los pagos vigentes (ignora los anulados aunque vengan en la lista). */
const sumarPagos = (pagos: { monto_abonado: Decimal; anulado?: boolean }[]): Decimal =>
    pagos.reduce((sum, p) => (p.anulado ? sum : sum.plus(p.monto_abonado)), new Decimal(0));

// ─── Listar cuotas con filtros ─────────────────────────────

export const getCuotas = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = queryInt(req.query.taller_id, "taller_id");
        const alumno_id = queryInt(req.query.alumno_id, "alumno_id");
        const mes = queryInt(req.query.mes, "mes");
        const anio = queryInt(req.query.anio, "anio");
        const estado = queryString(req.query.estado);

        if (estado && !ESTADOS.includes(estado)) {
            throw new HttpError(400, 'Parámetro "estado" inválido.');
        }

        const where: Prisma.CuotaWhereInput = {};
        if (taller_id !== undefined || alumno_id !== undefined) {
            where.inscripcion = {
                ...(taller_id !== undefined ? { taller_id } : {}),
                ...(alumno_id !== undefined ? { alumno_id } : {}),
            };
        }
        if (mes !== undefined) where.mes = mes;
        if (anio !== undefined) where.anio = anio;
        if (estado) where.estado = estado;

        const cuotas = await prisma.cuota.findMany({
            where,
            orderBy: [
                { anio: "desc" }, { mes: "desc" },
                { inscripcion: { alumno: { apellido: "asc" } } },
                { inscripcion: { alumno: { nombre: "asc" } } },
            ],
            include: {
                inscripcion: {
                    include: {
                        alumno: { select: { id: true, nombre: true, apellido: true, dni: true } },
                        taller: { select: { id: true, nombre: true } },
                    },
                },
                pagos: {
                    select: { id: true, monto_abonado: true, metodo_pago: true, observaciones: true, creado_at: true, anulado: true, anulado_at: true },
                    orderBy: { creado_at: "desc" },
                },
            },
        });

        res.json({ ok: true, data: cuotas });
    } catch (err) {
        handleError(res, err, "Error obteniendo cuotas");
    }
};

// ─── Detalle de una cuota ───────────────────────────────────

export const getCuotaById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const cuota = await prisma.cuota.findUnique({
            where: { id },
            include: {
                inscripcion: {
                    include: {
                        alumno: true,
                        taller: true,
                        becas: { where: { activa: true } },
                    },
                },
                pagos: {
                    include: {
                        registrado_por: { select: { id: true, nombre: true } },
                        anulado_por: { select: { id: true, nombre: true } },
                    },
                    orderBy: { creado_at: "desc" },
                },
            },
        });

        if (!cuota) {
            res.status(404).json({ ok: false, message: "Cuota no encontrada." });
            return;
        }

        res.json({ ok: true, data: cuota });
    } catch (err) {
        handleError(res, err, "Error obteniendo cuota");
    }
};

// ─── Generación de cuotas ───────────────────────────────────
// Congela el precio del taller y aplica la mejor beca vigente en ese mes.

type TallerParaCuotas = { id: number; nombre: string; precio_mensual: Decimal; fecha_inicio: Date; fecha_fin: Date };

/** ¿El taller se dicta (aunque sea un día) durante ese mes? */
function tallerVigenteEnPeriodo(taller: TallerParaCuotas, mes: number, anio: number): boolean {
    return taller.fecha_inicio <= finDeMes(anio, mes) && taller.fecha_fin >= inicioDeMes(anio, mes);
}

/**
 * Genera las cuotas faltantes de un taller para un mes. Idempotente: las que ya existen no se tocan.
 * Solo incluye alumnos activos que ya estaban inscriptos al cierre de ese mes.
 */
async function generarCuotasDeTaller(tx: Prisma.TransactionClient, taller: TallerParaCuotas, mes: number, anio: number) {
    const primerDia = inicioDeMes(anio, mes);
    const ultimoDia = finDeMes(anio, mes);

    const inscripciones = await tx.inscripcion.findMany({
        where: {
            taller_id: taller.id,
            ...INSCRIPCION_VIGENTE,
            fecha_inscripcion: { lte: ultimoDia },
        },
        include: {
            becas: {
                // Beca vigente = activa y con algún día dentro del mes
                where: { activa: true, fecha_inicio: { lte: ultimoDia }, fecha_fin: { gte: primerDia } },
            },
        },
    });

    if (inscripciones.length === 0) return { generadas: 0, existentes: 0, inscriptos: 0 };

    const yaGeneradas = await tx.cuota.findMany({
        where: { mes, anio, inscripcion_id: { in: inscripciones.map((i) => i.id) } },
        select: { inscripcion_id: true },
    });
    const conCuota = new Set(yaGeneradas.map((c) => c.inscripcion_id));

    const nuevas = inscripciones
        .filter((insc) => !conCuota.has(insc.id))
        .map((insc) => {
            const montoOriginal = taller.precio_mensual;
            const mejorPorcentaje = insc.becas.reduce(
                (max, b) => (b.porcentaje_descuento.greaterThan(max) ? b.porcentaje_descuento : max),
                new Decimal(0)
            );
            const descuento = montoOriginal.mul(mejorPorcentaje).div(100).toDecimalPlaces(2);
            const montoFinal = montoOriginal.minus(descuento);
            return {
                inscripcion_id: insc.id,
                mes,
                anio,
                monto_original: montoOriginal,
                descuento_aplicado: descuento,
                monto_final: montoFinal,
                // Una beca del 100% deja la cuota en $0: no hay nada que cobrar
                estado: montoFinal.lessThanOrEqualTo(0) ? "pagada" : "pendiente",
            };
        });

    if (nuevas.length > 0) {
        await tx.cuota.createMany({ data: nuevas, skipDuplicates: true });
    }

    return { generadas: nuevas.length, existentes: conCuota.size, inscriptos: inscripciones.length };
}

// ─── Generar cuotas para un taller+mes+año ──────────────────

export const generarCuotas = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { taller_id, mes, anio } = req.body;

        const resultado = await prisma.$transaction(async (tx) => {
            const taller = await tx.taller.findUnique({ where: { id: taller_id } });
            if (!taller) throw new HttpError(404, "Taller no encontrado.");
            if (!tallerVigenteEnPeriodo(taller, mes, anio)) {
                throw new HttpError(400, `El taller no se dicta en ${MESES[mes]} de ${anio} (revisá sus fechas de inicio y fin).`);
            }

            const r = await generarCuotasDeTaller(tx, taller, mes, anio);
            if (r.inscriptos === 0) {
                throw new HttpError(400, "No hay alumnos inscriptos activos en este taller para ese período.");
            }
            return { generadas: r.generadas, ya_existentes: r.existentes, total_inscriptos: r.inscriptos };
        });

        await auditLog({ req, accion: 'generar_cuotas', entidad: 'cuota', detalle: { taller_id, mes, anio, ...resultado } });

        res.status(201).json({ ok: true, data: resultado });
    } catch (err) {
        handleError(res, err, "Error generando cuotas");
    }
};

// ─── Generar cuotas MASIVO (todos los talleres activos) ─────
// Un solo click genera las cuotas de todos los inscriptos activos.
// Transacción: o se generan todas o ninguna.

export const generarCuotasMasivo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { mes, anio } = req.body;

        const resultado = await prisma.$transaction(async (tx) => {
            const talleres = await tx.taller.findMany({
                where: { activo: true },
                select: { id: true, nombre: true, precio_mensual: true, fecha_inicio: true, fecha_fin: true },
                orderBy: { nombre: "asc" },
            });

            if (talleres.length === 0) {
                throw new HttpError(400, "No hay talleres activos.");
            }

            let totalGeneradas = 0;
            let totalExistentes = 0;
            const resumenPorTaller: { taller: string; generadas: number; existentes: number; inscriptos: number }[] = [];
            const fueraDePeriodo: string[] = [];

            for (const taller of talleres) {
                if (!tallerVigenteEnPeriodo(taller, mes, anio)) {
                    fueraDePeriodo.push(taller.nombre);
                    continue;
                }

                const r = await generarCuotasDeTaller(tx, taller, mes, anio);
                totalGeneradas += r.generadas;
                totalExistentes += r.existentes;

                if (r.generadas > 0 || r.existentes > 0) {
                    resumenPorTaller.push({ taller: taller.nombre, ...r });
                }
            }

            return { totalGeneradas, totalExistentes, talleres: resumenPorTaller, fueraDePeriodo };
        }, { timeout: 30_000 });

        logger.info({ mes, anio, totalGeneradas: resultado.totalGeneradas, totalExistentes: resultado.totalExistentes }, "Cuotas masivas generadas");
        await auditLog({
            req, accion: 'generar_cuotas_masivo', entidad: 'cuota',
            detalle: { mes, anio, generadas: resultado.totalGeneradas, ya_existian: resultado.totalExistentes, talleres_fuera_de_periodo: resultado.fueraDePeriodo.length },
        });

        // Mensaje pensado para mostrarse tal cual al tesorero
        const periodo = `${MESES[mes]} de ${anio}`;
        const partes: string[] = [];
        if (resultado.totalGeneradas > 0) {
            partes.push(`${resultado.totalGeneradas} ${resultado.totalGeneradas === 1 ? "cuota generada" : "cuotas generadas"} para ${periodo}.`);
        } else if (resultado.totalExistentes > 0) {
            partes.push(`Las cuotas de ${periodo} ya estaban generadas.`);
        } else {
            partes.push(`No había cuotas para generar en ${periodo}.`);
        }
        if (resultado.totalGeneradas > 0 && resultado.totalExistentes > 0) {
            partes.push(`${resultado.totalExistentes} ya existían.`);
        }
        if (resultado.fueraDePeriodo.length > 0) {
            partes.push(`${resultado.fueraDePeriodo.length === 1 ? "1 taller no se dicta" : `${resultado.fueraDePeriodo.length} talleres no se dictan`} en ese mes (${resultado.fueraDePeriodo.join(", ")}).`);
        }

        res.status(201).json({ ok: true, data: resultado, message: partes.join(" ") });
    } catch (err) {
        handleError(res, err, "Error generando cuotas masivas");
    }
};

// ─── Anular cuota ───────────────────────────────────────────

export const anularCuota = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        const cuota = await prisma.cuota.findUnique({ where: { id }, include: { _count: { select: { pagos: { where: PAGO_VIGENTE } } } } });
        if (!cuota) throw new HttpError(404, "Cuota no encontrada.");
        if (cuota.estado === "anulada") throw new HttpError(400, "La cuota ya está anulada.");
        if (cuota.estado === "pagada") throw new HttpError(400, "No se puede anular una cuota ya pagada.");
        if (cuota._count.pagos > 0) {
            // Si no, quedaría plata cobrada colgando de una cuota anulada y los totales no cerrarían
            throw new HttpError(400, "La cuota tiene pagos registrados. Anulá los pagos antes de anular la cuota.");
        }

        const updated = await prisma.cuota.update({
            where: { id },
            data: { estado: "anulada" },
        });

        await auditLog({ req, accion: 'anular_cuota', entidad: 'cuota', entidad_id: id, detalle: { estado_anterior: cuota.estado } });

        res.json({ ok: true, data: updated });
    } catch (err) {
        handleError(res, err, "Error anulando cuota");
    }
};

// ─── Registrar pago ─────────────────────────────────────────

export const registrarPago = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { cuota_id, monto_abonado, metodo_pago, observaciones } = req.body;
        const monto = new Decimal(monto_abonado);

        const resultado = await prisma.$transaction(async (tx) => {
            // Bloquea la cuota: dos cajas cobrando la misma cuota a la vez no pueden duplicar el pago
            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.cuotas WHERE id = ${cuota_id} FOR UPDATE`;

            const cuota = await tx.cuota.findUnique({
                where: { id: cuota_id },
                include: { pagos: { where: PAGO_VIGENTE } },
            });

            if (!cuota) throw new HttpError(404, "Cuota no encontrada.");
            if (cuota.estado === "anulada") throw new HttpError(400, "No se puede pagar una cuota anulada.");
            if (cuota.estado === "pagada") throw new HttpError(400, "Esta cuota ya está pagada.");

            const saldo = cuota.monto_final.minus(sumarPagos(cuota.pagos));
            if (monto.greaterThan(saldo)) {
                throw new HttpError(400, `El monto supera el saldo pendiente de la cuota ($${saldo.toFixed(2)}).`);
            }

            const pago = await tx.pago.create({
                data: {
                    cuota_id,
                    monto_abonado: monto,
                    metodo_pago,
                    observaciones: observaciones ?? null,
                    registrado_por_id: req.user!.id,
                },
            });

            // El cobro entra a tesorería en el mismo momento (misma transacción): no se carga dos veces
            await registrarIngresoDeCuota(tx, pago, req.user!.id);

            const cancelada = monto.equals(saldo);
            if (cancelada) {
                await tx.cuota.update({ where: { id: cuota_id }, data: { estado: "pagada" } });
            }

            return { pago, cancelada, saldoRestante: saldo.minus(monto) };
        });

        await auditLog({ req, accion: 'registrar_pago', entidad: 'pago', entidad_id: resultado.pago.id, detalle: { cuota_id, monto_abonado, metodo_pago } });

        res.status(201).json({
            ok: true,
            data: resultado.pago,
            cuotaPagada: resultado.cancelada,
            saldoRestante: resultado.saldoRestante,
        });
    } catch (err) {
        handleError(res, err, "Error registrando pago");
    }
};

// ─── Listar pagos ───────────────────────────────────────────

export const getPagos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const cuota_id = queryInt(req.query.cuota_id, "cuota_id");
        // Por defecto solo los vigentes; ?incluir_anulados=true trae también los anulados
        const incluirAnulados = queryString(req.query.incluir_anulados) === "true";

        const pagos = await prisma.pago.findMany({
            where: {
                ...(cuota_id !== undefined ? { cuota_id } : {}),
                ...(incluirAnulados ? {} : PAGO_VIGENTE),
            },
            orderBy: { creado_at: "desc" },
            take: 500,
            include: {
                cuota: {
                    include: {
                        inscripcion: {
                            include: {
                                alumno: { select: { id: true, nombre: true, apellido: true } },
                                taller: { select: { id: true, nombre: true } },
                            },
                        },
                    },
                },
                registrado_por: { select: { id: true, nombre: true } },
                anulado_por: { select: { id: true, nombre: true } },
            },
        });

        res.json({ ok: true, data: pagos });
    } catch (err) {
        handleError(res, err, "Error obteniendo pagos");
    }
};

// ─── Anular pago (baja lógica) y recalcular estado de la cuota ──
// El pago NO se borra: queda marcado como anulado, con quién y cuándo lo anuló.

export const anularPago = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        const pagoAnulado = await prisma.$transaction(async (tx) => {
            const pago = await tx.pago.findUnique({ where: { id } });
            if (!pago) throw new HttpError(404, "Pago no encontrado.");
            if (pago.anulado) throw new HttpError(400, "El pago ya está anulado.");

            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.cuotas WHERE id = ${pago.cuota_id} FOR UPDATE`;

            const anulado = await tx.pago.update({
                where: { id },
                data: { anulado: true, anulado_at: new Date(), anulado_por_id: req.user!.id },
            });

            // Se revierte el ingreso que el pago había generado en tesorería
            await revertirIngresoDeCuota(tx, id, req.user!.id);

            const cuota = await tx.cuota.findUnique({ where: { id: pago.cuota_id }, include: { pagos: { where: PAGO_VIGENTE } } });
            if (cuota && cuota.estado !== "anulada") {
                const totalAbonado = sumarPagos(cuota.pagos);
                const nuevoEstado = totalAbonado.greaterThanOrEqualTo(cuota.monto_final) ? "pagada" : "pendiente";
                if (nuevoEstado !== cuota.estado) {
                    await tx.cuota.update({ where: { id: cuota.id }, data: { estado: nuevoEstado } });
                }
            }

            return anulado;
        });

        await auditLog({
            req, accion: 'anular_pago', entidad: 'pago', entidad_id: id,
            detalle: { cuota_id: pagoAnulado.cuota_id, monto_abonado: pagoAnulado.monto_abonado.toString(), metodo_pago: pagoAnulado.metodo_pago },
        });

        res.json({ ok: true, data: pagoAnulado, message: "Pago anulado." });
    } catch (err) {
        handleError(res, err, "Error anulando pago");
    }
};

// ─── Deudores: alumnos con cuotas pendientes ────────────────

export const getDeudores = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = queryInt(req.query.taller_id, "taller_id");

        const cuotasPendientes = await prisma.cuota.findMany({
            where: {
                estado: "pendiente",
                ...(taller_id !== undefined ? { inscripcion: { taller_id } } : {}),
            },
            orderBy: [{ anio: "asc" }, { mes: "asc" }],
            include: {
                inscripcion: {
                    include: {
                        alumno: { select: { id: true, nombre: true, apellido: true, dni: true, activo: true } },
                        taller: { select: { id: true, nombre: true } },
                    },
                },
                pagos: { where: PAGO_VIGENTE, select: { monto_abonado: true, creado_at: true } },
            },
        });

        type DeudorAcumulado = {
            alumno: { id: number; nombre: string; apellido: string; dni: string; activo: boolean };
            talleres: Set<string>;
            cuotas: { id: number; mes: number; anio: number; monto_final: Decimal; abonado: Decimal; saldo: Decimal; taller: string }[];
            deudaTotal: Decimal;
            ultimoPago: Date | null;
        };

        const deudoresMap = new Map<number, DeudorAcumulado>();
        const { mes: mesActual, anio: anioActual } = periodoActual();

        for (const cuota of cuotasPendientes) {
            const alumno = cuota.inscripcion.alumno;

            let deudor = deudoresMap.get(alumno.id);
            if (!deudor) {
                deudor = { alumno, talleres: new Set(), cuotas: [], deudaTotal: new Decimal(0), ultimoPago: null };
                deudoresMap.set(alumno.id, deudor);
            }

            const abonado = sumarPagos(cuota.pagos);
            const saldo = cuota.monto_final.minus(abonado);

            deudor.talleres.add(cuota.inscripcion.taller.nombre);
            deudor.cuotas.push({
                id: cuota.id,
                mes: cuota.mes,
                anio: cuota.anio,
                monto_final: cuota.monto_final,
                abonado,
                saldo,
                taller: cuota.inscripcion.taller.nombre,
            });
            deudor.deudaTotal = deudor.deudaTotal.plus(saldo);

            for (const pago of cuota.pagos) {
                if (!deudor.ultimoPago || pago.creado_at > deudor.ultimoPago) {
                    deudor.ultimoPago = pago.creado_at;
                }
            }
        }

        const deudores = Array.from(deudoresMap.values()).map((d) => {
            // Las cuotas vienen ordenadas de la más vieja a la más nueva.
            // 0 = solo debe el mes en curso (o uno adelantado); nunca negativo.
            const masVieja = d.cuotas[0];
            const mesesAtraso = masVieja
                ? Math.max(0, (anioActual - masVieja.anio) * 12 + (mesActual - masVieja.mes))
                : 0;

            return {
                alumno: d.alumno,
                talleres: Array.from(d.talleres),
                mesesAtraso,
                deudaTotal: d.deudaTotal,
                cuotasPendientes: d.cuotas.length,
                ultimoPago: d.ultimoPago,
                cuotas: d.cuotas,
            };
        });

        deudores.sort((a, b) => b.mesesAtraso - a.mesesAtraso || b.deudaTotal.comparedTo(a.deudaTotal));

        res.json({ ok: true, data: deudores });
    } catch (err) {
        handleError(res, err, "Error obteniendo deudores");
    }
};

// ─── Cuenta corriente de un alumno ──────────────────────────

export const getCuentaAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const alumno_id = parseId(req.params.alumno_id, "alumno_id");

        const alumno = await prisma.alumno.findUnique({
            where: { id: alumno_id },
            select: { id: true, nombre: true, apellido: true, dni: true, activo: true },
        });

        if (!alumno) {
            res.status(404).json({ ok: false, message: "Alumno no encontrado." });
            return;
        }

        const cuotas = await prisma.cuota.findMany({
            where: { inscripcion: { alumno_id } },
            orderBy: [{ anio: "desc" }, { mes: "desc" }],
            include: {
                inscripcion: {
                    include: { taller: { select: { id: true, nombre: true } } },
                },
                pagos: {
                    select: { id: true, monto_abonado: true, metodo_pago: true, observaciones: true, creado_at: true, anulado: true, anulado_at: true },
                    orderBy: { creado_at: "desc" },
                },
            },
        });

        let totalAdeudado = new Decimal(0);
        let totalPagado = new Decimal(0);
        let cuotasPendientes = 0;
        let cuotasPagadas = 0;

        const cuotasConSaldo = cuotas.map((c) => {
            const abonado = sumarPagos(c.pagos);
            const saldo = c.estado === "pendiente" ? c.monto_final.minus(abonado) : new Decimal(0);

            if (c.estado === "pendiente") {
                totalAdeudado = totalAdeudado.plus(saldo);
                cuotasPendientes++;
            }
            if (c.estado === "pagada") cuotasPagadas++;
            totalPagado = totalPagado.plus(abonado);

            return {
                id: c.id,
                mes: c.mes,
                anio: c.anio,
                taller: c.inscripcion.taller,
                monto_original: c.monto_original,
                descuento_aplicado: c.descuento_aplicado,
                monto_final: c.monto_final,
                abonado,
                saldo,
                estado: c.estado,
                pagos: c.pagos,
            };
        });

        res.json({
            ok: true,
            data: {
                alumno,
                resumen: {
                    totalAdeudado,
                    totalPagado,
                    cuotasPendientes,
                    cuotasPagadas,
                    totalCuotas: cuotas.length,
                },
                cuotas: cuotasConSaldo,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo cuenta del alumno");
    }
};
