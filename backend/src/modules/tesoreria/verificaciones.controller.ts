import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";

/**
 * Transferencias a verificar (database/18_verificacion.sql).
 *
 * Un cobro con un medio que «requiere verificación» emite su recibo y deja la cuota pagada,
 * pero queda en esta lista hasta que tesorería confirma contra el banco que la plata llegó.
 * Si no llegó, no se «rechaza» acá: se anula el recibo, como cualquier cobro mal cargado.
 */

const ESTADO_A_VERIFICAR = "a_verificar";

/** Total y cantidad de lo que falta verificar (recibos vigentes). */
export async function resumenDeVerificaciones(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<{ cantidad: number; total: string }> {
    const suma = await db.reciboMedio.aggregate({
        where: { estado: ESTADO_A_VERIFICAR, recibo: { anulado: false } },
        _count: { _all: true },
        _sum: { monto: true },
    });
    return { cantidad: suma._count._all, total: (suma._sum.monto ?? new Prisma.Decimal(0)).toString() };
}

export const getVerificaciones = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const [pendientes, medios, repetidas] = await Promise.all([
            prisma.reciboMedio.findMany({
                where: { estado: ESTADO_A_VERIFICAR, recibo: { anulado: false } },
                orderBy: { id: "asc" },
                select: {
                    id: true, medio: true, monto: true, numero_operacion: true,
                    caja: { select: { id: true, nombre: true } },
                    recibo: {
                        select: {
                            id: true, numero: true, fecha: true, creado_at: true,
                            familia: { select: { id: true, nombre: true } },
                            registrado_por: { select: { id: true, nombre: true } },
                        },
                    },
                },
            }),
            prisma.medioPago.findMany({ select: { clave: true, nombre: true } }),
            // Números de operación que figuran en más de un recibo vigente: puede ser el mismo comprobante presentado dos veces
            prisma.$queryRaw<{ operacion: string }[]>`
                SELECT LOWER(rm.numero_operacion) AS operacion
                  FROM argentinos_del_sud.recibo_medios rm
                  JOIN argentinos_del_sud.recibos r ON r.id = rm.recibo_id
                 WHERE rm.numero_operacion IS NOT NULL AND NOT r.anulado
                 GROUP BY rm.medio, LOWER(rm.numero_operacion)
                HAVING COUNT(*) > 1`,
        ]);

        const nombre = new Map(medios.map((m) => [m.clave, m.nombre]));
        const duplicadas = new Set(repetidas.map((r) => r.operacion));
        const total = pendientes.reduce((s, p) => s.plus(p.monto), new Prisma.Decimal(0));

        res.json({
            ok: true,
            data: {
                cantidad: pendientes.length,
                total: total.toString(),
                pendientes: pendientes.map((p) => ({
                    id: p.id,
                    medio: p.medio,
                    nombre: nombre.get(p.medio) ?? p.medio,
                    monto: p.monto,
                    numero_operacion: p.numero_operacion,
                    // El mismo número figura en otro recibo: conviene mirarlo antes de acreditar
                    operacion_repetida: p.numero_operacion ? duplicadas.has(p.numero_operacion.toLowerCase()) : false,
                    caja: p.caja,
                    recibo: p.recibo,
                })),
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo las transferencias a verificar");
    }
};

/** Tesorería confirma que la plata llegó. */
export const postAcreditar = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const medio = await prisma.$transaction(async (tx) => {
            // Bloquea la fila: dos personas no acreditan lo mismo a la vez
            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.recibo_medios WHERE id = ${id} FOR UPDATE`;
            const actual = await tx.reciboMedio.findUnique({
                where: { id },
                select: { estado: true, monto: true, medio: true, numero_operacion: true, recibo: { select: { numero: true, anulado: true, familia: { select: { nombre: true } } } } },
            });
            if (!actual) throw new HttpError(404, "Cobro no encontrado.");
            if (actual.recibo.anulado) throw new HttpError(400, "Ese recibo está anulado: no hay nada que acreditar.");
            if (actual.estado !== ESTADO_A_VERIFICAR) throw new HttpError(400, "Ese cobro ya estaba acreditado.");
            await tx.reciboMedio.update({ where: { id }, data: { estado: "acreditado", verificado_por_id: req.user!.id, verificado_at: new Date() } });
            return actual;
        });

        await auditLog({
            req, accion: "acreditar", entidad: "recibo_medio", entidad_id: id,
            detalle: { recibo: medio.recibo.numero, familia: medio.recibo.familia.nombre, monto: medio.monto.toString(), medio: medio.medio, operacion: medio.numero_operacion },
        });
        res.json({ ok: true, message: "Cobro acreditado." });
    } catch (err) {
        handleError(res, err, "Error acreditando el cobro");
    }
};
