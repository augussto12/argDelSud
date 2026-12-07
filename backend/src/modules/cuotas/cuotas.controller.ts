import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { periodoActual } from "../../shared/utils/fechas";
import { queryInt, queryString } from "../../shared/utils/parseQuery";
import { revertirIngresoDeCuota } from "../tesoreria/tesoreria.service";
import { anularRecibo, cobrar } from "../cobros/cobros.service";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

const ESTADOS = ["pendiente", "pagada", "anulada"];
const CONCEPTOS = ["social", "actividad", "combi", "otro"];

/**
 * Regla del sistema: nada se borra físicamente. Un pago mal cargado se ANULA
 * (`anulado = true`) y deja de contar en saldos, deudas y métricas, pero el registro queda.
 */
const PAGO_VIGENTE = { anulado: false } as const;

/** Suma solo los pagos vigentes (ignora los anulados aunque vengan en la lista). */
const sumarPagos = (pagos: { monto_abonado: Decimal; anulado?: boolean }[]): Decimal =>
    pagos.reduce((sum, p) => (p.anulado ? sum : sum.plus(p.monto_abonado)), new Decimal(0));

/** Cómo se muestra una cuota: su descripción guardada o, en las más viejas, el nombre del grupo. */
const titulo = (c: { concepto: string; descripcion: string | null; inscripcion?: { taller: { nombre: string } } | null }): string =>
    c.descripcion ?? c.inscripcion?.taller.nombre ?? (c.concepto === "social" ? "Cuota social" : "Cuota");

const SELECT_ALUMNO = { id: true, nombre: true, apellido: true, dni: true } as const;
const SELECT_GRUPO = { taller: { select: { id: true, nombre: true } } } as const;

// ─── Listar cuotas con filtros ─────────────────────────────

export const getCuotas = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = queryInt(req.query.taller_id, "taller_id");
        const alumno_id = queryInt(req.query.alumno_id, "alumno_id");
        const familia_id = queryInt(req.query.familia_id, "familia_id");
        const mes = queryInt(req.query.mes, "mes");
        const anio = queryInt(req.query.anio, "anio");
        const estado = queryString(req.query.estado);
        const concepto = queryString(req.query.concepto);

        if (estado && !ESTADOS.includes(estado)) throw new HttpError(400, 'Parámetro "estado" inválido.');
        if (concepto && !CONCEPTOS.includes(concepto)) throw new HttpError(400, 'Parámetro "concepto" inválido.');

        const where: Prisma.CuotaWhereInput = {};
        if (taller_id !== undefined) where.inscripcion = { taller_id };
        if (alumno_id !== undefined) where.alumno_id = alumno_id;
        if (familia_id !== undefined) where.alumno = { familia_id };
        if (mes !== undefined) where.mes = mes;
        if (anio !== undefined) where.anio = anio;
        if (estado) where.estado = estado;
        if (concepto) where.concepto = concepto;

        const cuotas = await prisma.cuota.findMany({
            where,
            orderBy: [
                { anio: "desc" }, { mes: "desc" },
                { alumno: { apellido: "asc" } }, { alumno: { nombre: "asc" } },
                // Dentro del mismo socio, primero la social
                { concepto: "desc" }, { id: "asc" },
            ],
            include: {
                alumno: { select: { ...SELECT_ALUMNO, familia_id: true } },
                inscripcion: { select: SELECT_GRUPO },
                pagos: {
                    select: { id: true, monto_abonado: true, metodo_pago: true, observaciones: true, creado_at: true, anulado: true, anulado_at: true },
                    orderBy: { creado_at: "desc" },
                },
            },
        });

        res.json({ ok: true, data: cuotas.map((c) => ({ ...c, descripcion: titulo(c) })) });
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
                alumno: { select: { ...SELECT_ALUMNO, familia_id: true } },
                inscripcion: { select: SELECT_GRUPO },
                tipoDescuento: { select: { id: true, nombre: true } },
                pagos: {
                    include: {
                        registrado_por: { select: { id: true, nombre: true } },
                        anulado_por: { select: { id: true, nombre: true } },
                        recibo: { select: { id: true, numero: true } },
                    },
                    orderBy: { creado_at: "desc" },
                },
            },
        });

        if (!cuota) {
            res.status(404).json({ ok: false, message: "Cuota no encontrada." });
            return;
        }

        res.json({ ok: true, data: { ...cuota, descripcion: titulo(cuota) } });
    } catch (err) {
        handleError(res, err, "Error obteniendo cuota");
    }
};

// ─── Anular cuota ───────────────────────────────────────────

export const anularCuota = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        const { cuota, updated } = await prisma.$transaction(async (tx) => {
            // El mismo candado que toma un cobro: si alguien la está cobrando en este momento, se espera
            // a que termine y recién ahí se mira si todavía se puede anular
            const dueno = await tx.cuota.findUnique({ where: { id }, select: { alumno: { select: { familia_id: true } } } });
            if (!dueno) throw new HttpError(404, "Cuota no encontrada.");
            if (dueno.alumno.familia_id !== null) {
                await tx.$queryRaw`SELECT id FROM argentinos_del_sud.familias WHERE id = ${dueno.alumno.familia_id} FOR UPDATE`;
            }

            const cuota = await tx.cuota.findUnique({ where: { id }, include: { _count: { select: { pagos: { where: PAGO_VIGENTE } } } } });
            if (!cuota) throw new HttpError(404, "Cuota no encontrada.");
            if (cuota.estado === "anulada") throw new HttpError(400, "La cuota ya está anulada.");
            if (cuota.estado === "pagada") throw new HttpError(400, "No se puede anular una cuota ya pagada.");
            if (cuota._count.pagos > 0) {
                // Si no, quedaría plata cobrada colgando de una cuota anulada y los totales no cerrarían
                throw new HttpError(400, "La cuota tiene pagos registrados. Anulá los pagos antes de anular la cuota.");
            }
            const updated = await tx.cuota.update({ where: { id }, data: { estado: "anulada" } });
            return { cuota, updated };
        });

        await auditLog({ req, accion: 'anular_cuota', entidad: 'cuota', entidad_id: id, detalle: { estado_anterior: cuota.estado } });

        res.json({ ok: true, data: updated });
    } catch (err) {
        handleError(res, err, "Error anulando cuota");
    }
};

// ─── Registrar pago ─────────────────────────────────────────
// Cobrar una cuota suelta también sale con recibo: es un cobro a la familia con esa sola cuota.
// (El cobro de varias cuotas juntas, con saldo a favor, está en /api/cobros.)

export const registrarPago = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { cuota_id, monto_abonado, metodo_pago, observaciones } = req.body;

        const cuota = await prisma.cuota.findUnique({ where: { id: cuota_id }, select: { estado: true, alumno: { select: { familia_id: true } } } });
        if (!cuota) throw new HttpError(404, "Cuota no encontrada.");
        if (cuota.estado === "anulada") throw new HttpError(400, "No se puede pagar una cuota anulada.");
        if (cuota.estado === "pagada") throw new HttpError(400, "Esta cuota ya está pagada.");
        if (cuota.alumno.familia_id === null) throw new HttpError(409, "El socio todavía no tiene familia asignada. Reiniciá el backend para que se complete y volvé a intentar.");

        // Acá no se usa el saldo a favor ni se acepta pagar de más: eso se hace desde Cobrar
        const { recibo_id } = await cobrar({
            familiaId: cuota.alumno.familia_id,
            cuotaIds: [cuota_id],
            medios: [{ medio: metodo_pago, monto: monto_abonado }],
            observaciones: observaciones ?? null,
            usuarioId: req.user!.id,
            usarSaldoAFavor: false,
            permitirSobrante: false,
        });

        const [pago, actual, recibo] = await Promise.all([
            prisma.pago.findFirst({ where: { recibo_id, cuota_id }, orderBy: { id: "asc" } }),
            prisma.cuota.findUnique({ where: { id: cuota_id }, select: { estado: true, monto_final: true, pagos: { where: PAGO_VIGENTE, select: { monto_abonado: true } } } }),
            prisma.recibo.findUnique({ where: { id: recibo_id }, select: { id: true, numero: true } }),
        ]);

        await auditLog({ req, accion: 'registrar_pago', entidad: 'pago', entidad_id: pago?.id, detalle: { cuota_id, monto_abonado, metodo_pago, recibo: recibo?.numero } });

        res.status(201).json({
            ok: true,
            data: pago,
            cuotaPagada: actual?.estado === "pagada",
            saldoRestante: actual ? actual.monto_final.minus(sumarPagos(actual.pagos)) : null,
            recibo,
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
                        alumno: { select: { id: true, nombre: true, apellido: true } },
                        inscripcion: { select: SELECT_GRUPO },
                    },
                },
                registrado_por: { select: { id: true, nombre: true } },
                anulado_por: { select: { id: true, nombre: true } },
                recibo: { select: { id: true, numero: true } },
            },
        });

        res.json({ ok: true, data: pagos.map((p) => ({ ...p, cuota: { ...p.cuota, descripcion: titulo(p.cuota) } })) });
    } catch (err) {
        handleError(res, err, "Error obteniendo pagos");
    }
};

// ─── Anular pago (baja lógica) y recalcular estado de la cuota ──
// El pago NO se borra: queda marcado como anulado, con quién y cuándo lo anuló.

export const anularPago = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        const pago = await prisma.pago.findUnique({ where: { id }, select: { id: true, anulado: true, recibo_id: true, recibo: { select: { numero: true } } } });
        if (!pago) throw new HttpError(404, "Pago no encontrado.");
        if (pago.anulado) throw new HttpError(400, "El pago ya está anulado.");

        if (pago.recibo_id !== null) {
            // Un pago es parte de un recibo: lo que se anula es el recibo. Desde acá se puede
            // solo si el recibo era de esa única cuota; si cubre más, se anula entero desde la familia.
            const otros = await prisma.pago.count({ where: { recibo_id: pago.recibo_id, anulado: false, id: { not: id } } });
            if (otros > 0) {
                throw new HttpError(400, `Este pago es parte del recibo N.º ${pago.recibo?.numero}, que cubre más cuotas. Anulá el recibo completo desde la ficha de la familia.`);
            }
            await anularRecibo(pago.recibo_id, "Pago anulado desde el detalle de la cuota", req.user!.id);
        } else {
            // Un pago anterior a los recibos que todavía no recibió el suyo: se anula como antes
            await prisma.$transaction(async (tx) => {
                const actual = await tx.pago.findUnique({ where: { id } });
                if (!actual || actual.anulado) throw new HttpError(400, "El pago ya está anulado.");
                await tx.$queryRaw`SELECT id FROM argentinos_del_sud.cuotas WHERE id = ${actual.cuota_id} FOR UPDATE`;
                await tx.pago.update({ where: { id }, data: { anulado: true, anulado_at: new Date(), anulado_por_id: req.user!.id } });
                await revertirIngresoDeCuota(tx, id, req.user!.id);
                const cuota = await tx.cuota.findUnique({ where: { id: actual.cuota_id }, include: { pagos: { where: PAGO_VIGENTE } } });
                if (cuota && cuota.estado !== "anulada") {
                    const nuevoEstado = sumarPagos(cuota.pagos).greaterThanOrEqualTo(cuota.monto_final) ? "pagada" : "pendiente";
                    if (nuevoEstado !== cuota.estado) await tx.cuota.update({ where: { id: cuota.id }, data: { estado: nuevoEstado } });
                }
            });
        }

        const pagoAnulado = await prisma.pago.findUniqueOrThrow({ where: { id } });

        await auditLog({
            req, accion: 'anular_pago', entidad: 'pago', entidad_id: id,
            detalle: { cuota_id: pagoAnulado.cuota_id, monto_abonado: pagoAnulado.monto_abonado.toString(), metodo_pago: pagoAnulado.metodo_pago, recibo: pago.recibo?.numero },
        });

        res.json({ ok: true, data: pagoAnulado, message: "Pago anulado." });
    } catch (err) {
        handleError(res, err, "Error anulando pago");
    }
};

// ─── Deudores: socios con cuotas pendientes ─────────────────

export const getDeudores = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = queryInt(req.query.taller_id, "taller_id");

        const cuotasPendientes = await prisma.cuota.findMany({
            where: {
                estado: "pendiente",
                ...(taller_id !== undefined ? { inscripcion: { taller_id } } : {}),
            },
            orderBy: [{ anio: "asc" }, { mes: "asc" }, { concepto: "desc" }, { id: "asc" }],
            include: {
                alumno: { select: { ...SELECT_ALUMNO, activo: true, familia: { select: { id: true, nombre: true } } } },
                inscripcion: { select: SELECT_GRUPO },
                pagos: { where: PAGO_VIGENTE, select: { monto_abonado: true, creado_at: true } },
            },
        });

        type DeudorAcumulado = {
            alumno: { id: number; nombre: string; apellido: string; dni: string | null; activo: boolean; familia: { id: number; nombre: string } | null };
            talleres: Set<string>;
            cuotas: { id: number; mes: number; anio: number; concepto: string; monto_final: Decimal; abonado: Decimal; saldo: Decimal; taller: string }[];
            deudaTotal: Decimal;
            ultimoPago: Date | null;
        };

        const deudoresMap = new Map<number, DeudorAcumulado>();
        const { mes: mesActual, anio: anioActual } = periodoActual();

        for (const cuota of cuotasPendientes) {
            const alumno = cuota.alumno;

            let deudor = deudoresMap.get(alumno.id);
            if (!deudor) {
                deudor = { alumno, talleres: new Set(), cuotas: [], deudaTotal: new Decimal(0), ultimoPago: null };
                deudoresMap.set(alumno.id, deudor);
            }

            const abonado = sumarPagos(cuota.pagos);
            const saldo = cuota.monto_final.minus(abonado);
            const nombre = titulo(cuota);

            deudor.talleres.add(nombre);
            deudor.cuotas.push({
                id: cuota.id,
                mes: cuota.mes,
                anio: cuota.anio,
                concepto: cuota.concepto,
                monto_final: cuota.monto_final,
                abonado,
                saldo,
                taller: nombre,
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

// ─── Cuenta corriente de un socio ───────────────────────────

export const getCuentaAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const alumno_id = parseId(req.params.alumno_id, "alumno_id");

        const alumno = await prisma.alumno.findUnique({
            where: { id: alumno_id },
            select: { ...SELECT_ALUMNO, activo: true, familia: { select: { id: true, nombre: true } } },
        });

        if (!alumno) {
            res.status(404).json({ ok: false, message: "Alumno no encontrado." });
            return;
        }

        const cuotas = await prisma.cuota.findMany({
            where: { alumno_id },
            orderBy: [{ anio: "desc" }, { mes: "desc" }, { concepto: "desc" }, { id: "asc" }],
            include: {
                inscripcion: { select: SELECT_GRUPO },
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
                concepto: c.concepto,
                descripcion: titulo(c),
                vencimiento: c.vencimiento,
                // Se mantiene para las pantallas que muestran "taller": en la social es su descripción
                taller: c.inscripcion?.taller ?? { id: 0, nombre: titulo(c) },
                monto_original: c.monto_original,
                descuento_aplicado: c.descuento_aplicado,
                descuento_detalle: c.descuento_detalle,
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
