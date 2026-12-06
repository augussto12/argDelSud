import { Request, Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { parseFecha } from "../../shared/utils/fechas";
import { queryInt, queryString } from "../../shared/utils/parseQuery";
import {
    METODO_SALDO_A_FAVOR, anularRecibo, aplicarSaldoAFavor, cobrar, creditosDeFamilia, deudoresPorFamilia,
    leerRecibo, listarRecibos, pendientesDeFamilia,
} from "./cobros.service";

// Cobrar a una familia: se busca, se confirma lo que debe y sale el recibo.
// El cálculo y las reglas están en cobros.service.ts e imputacion.ts.

const redondo = (n: number) => Math.round(n * 100) / 100;

// ─── Lo que hace falta para cobrarle a una familia ───────────

export const getParaCobrar = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const familia = await prisma.familia.findUnique({
            where: { id },
            select: {
                id: true, nombre: true, activo: true,
                responsables: { where: { activo: true }, orderBy: [{ es_titular: "desc" }, { id: "asc" }], select: { nombre: true, telefono: true, es_titular: true } },
                alumnos: { where: { activo: true }, orderBy: [{ fecha_nacimiento: "asc" }, { id: "asc" }], select: { id: true, nombre: true, apellido: true } },
            },
        });
        if (!familia) throw new HttpError(404, "Familia no encontrada.");

        const [pendientes, creditos, medios, ultimo] = await Promise.all([
            pendientesDeFamilia(prisma, id),
            creditosDeFamilia(prisma, id),
            prisma.medioPago.findMany({ orderBy: { clave: "asc" }, select: { clave: true, nombre: true, requiere_verificacion: true } }),
            // El medio con el que pagó la última vez: es el que se propone
            prisma.reciboMedio.findFirst({ where: { recibo: { familia_id: id, anulado: false } }, orderBy: { id: "desc" }, select: { medio: true } }),
        ]);

        res.json({
            ok: true,
            data: {
                familia: { id: familia.id, nombre: familia.nombre, activo: familia.activo },
                responsable: familia.responsables[0] ?? null,
                socios: familia.alumnos,
                pendientes,
                deuda: redondo(pendientes.reduce((s, p) => s + p.saldo, 0)),
                saldo_a_favor: redondo(creditos.reduce((s, c) => s + c.disponible, 0)),
                medios,
                ultimo_medio: ultimo?.medio ?? null,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo los datos para cobrar");
    }
};

// ─── Cobrar ──────────────────────────────────────────────────

export const crearCobro = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { familia_id, cuota_ids, medios, idempotencia, observaciones, confirmar_operacion_repetida } = req.body as {
            familia_id: number; cuota_ids?: number[]; idempotencia?: string; observaciones?: string | null;
            medios: { medio: string; monto: number; numero_operacion?: string | null }[];
            confirmar_operacion_repetida?: boolean;
        };

        const { recibo_id, repetido } = await cobrar({
            familiaId: familia_id, cuotaIds: cuota_ids, medios, idempotencia, observaciones, usuarioId: req.user!.id,
            confirmarOperacionRepetida: confirmar_operacion_repetida === true,
        });
        const recibo = await leerRecibo({ id: recibo_id });

        if (!repetido) {
            await auditLog({
                req, accion: "cobrar", entidad: "recibo", entidad_id: recibo_id,
                detalle: { numero: recibo?.numero, familia_id, total: recibo?.total, cuotas: recibo?.items.length, a_cuenta: recibo?.a_cuenta, medios: medios.map((m) => m.medio) },
            });
        }

        // Si era un pedido repetido (doble clic) se devuelve el recibo que ya existía, sin cargar otro
        res.status(repetido ? 200 : 201).json({ ok: true, data: recibo, repetido });
    } catch (err) {
        handleError(res, err, "Error registrando el cobro");
    }
};

/** Usa el saldo a favor de la familia para pagar lo que debe, sin que entre plata nueva. */
export const aplicarSaldo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const familia = await prisma.familia.findUnique({ where: { id }, select: { id: true } });
        if (!familia) throw new HttpError(404, "Familia no encontrada.");

        const resultado = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.familias WHERE id = ${id} FOR UPDATE`;
            return aplicarSaldoAFavor(tx, id, req.user!.id);
        });

        if (resultado.pagos > 0) {
            await auditLog({ req, accion: "aplicar_saldo", entidad: "familia", entidad_id: id, detalle: resultado });
        }
        res.json({
            ok: true, data: resultado,
            message: resultado.pagos > 0 ? "Saldo a favor aplicado." : "No había saldo a favor o no había cuotas pendientes donde aplicarlo.",
        });
    } catch (err) {
        handleError(res, err, "Error aplicando el saldo a favor");
    }
};

// ─── Recibos ─────────────────────────────────────────────────

export const getRecibos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const familiaId = queryInt(req.query.familia_id, "familia_id");
        const desdeTxt = queryString(req.query.desde);
        const hastaTxt = queryString(req.query.hasta);
        const desde = desdeTxt ? parseFecha(desdeTxt) : null;
        const hasta = hastaTxt ? parseFecha(hastaTxt) : null;
        if ((desdeTxt && !desde) || (hastaTxt && !hasta)) throw new HttpError(400, "Fecha inválida.");

        const recibos = await listarRecibos({ familiaId, desde: desde ?? undefined, hasta: hasta ?? undefined, limite: familiaId !== undefined ? 60 : 200 });
        res.json({ ok: true, data: recibos });
    } catch (err) {
        handleError(res, err, "Error obteniendo los recibos");
    }
};

export const getRecibo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const recibo = await leerRecibo({ id: parseId(req.params.id) });
        if (!recibo) throw new HttpError(404, "Recibo no encontrado.");
        res.json({ ok: true, data: recibo });
    } catch (err) {
        handleError(res, err, "Error obteniendo el recibo");
    }
};

export const anular = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { motivo } = req.body as { motivo: string };

        const resultado = await anularRecibo(id, motivo, req.user!.id);
        const recibo = await leerRecibo({ id });

        await auditLog({ req, accion: "anular_recibo", entidad: "recibo", entidad_id: id, detalle: { numero: recibo?.numero, total: recibo?.total, motivo, ...resultado } });

        const n = resultado.cuotas_reabiertas;
        res.json({
            ok: true, data: recibo,
            message: `Recibo anulado.${n > 0 ? ` ${n === 1 ? "1 cuota volvió" : `${n} cuotas volvieron`} a quedar pendiente${n === 1 ? "" : "s"}.` : ""}`,
        });
    } catch (err) {
        handleError(res, err, "Error anulando el recibo");
    }
};

// ─── Deudores ────────────────────────────────────────────────

export const getDeudoresPorFamilia = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const [deudores, config] = await Promise.all([
            deudoresPorFamilia(),
            prisma.configuracion.findUnique({ where: { id: 1 }, select: { mensaje_deuda: true } }),
        ]);
        res.json({ ok: true, data: deudores, mensaje: config?.mensaje_deuda ?? "" });
    } catch (err) {
        handleError(res, err, "Error obteniendo los deudores");
    }
};

// ─── Verificación pública (el QR del recibo) ─────────────────

/**
 * Lo abre quien escanea el QR de un recibo, sin entrar al sistema: confirma que el recibo
 * existe, de cuánto es y si sigue vigente. Muestra lo mínimo: nombres de pila, sin documentos
 * ni teléfonos. El código es largo y al azar: no se puede adivinar el de otra familia.
 */
export const verificarRecibo = async (req: Request, res: Response): Promise<void> => {
    try {
        const raw = req.params.codigo;
        const codigo = (Array.isArray(raw) ? raw[0] : raw) ?? "";
        const recibo = /^[a-f0-9]{16,40}$/.test(codigo) ? await leerRecibo({ codigo }) : null;
        if (!recibo) {
            res.status(404).json({ ok: false, message: "Recibo inválido." });
            return;
        }

        // Salvo que el club decida mostrarla aparte, la familia ve un solo importe por mes: la cuota
        // social va sumada a la actividad del mismo socio y del mismo mes (igual que en el portal).
        const config = await prisma.configuracion.findUnique({ where: { id: 1 }, select: { mostrar_social_familias: true } });
        const items = recibo.items.map((i) => ({ alumno: i.alumno.split(" ")[0], descripcion: i.descripcion, mes: i.mes, anio: i.anio, monto: i.monto, concepto: i.concepto, cuota_id: i.cuota_id }));
        const cuotaDe = new Map(recibo.items.map((i) => [i.cuota_id, i.alumno]));
        const visibles = config?.mostrar_social_familias ? items : items.filter((item) => {
            if (item.concepto !== "social") return true;
            const actividad = items.find((otra) => otra.concepto === "actividad" && otra.mes === item.mes && otra.anio === item.anio
                && cuotaDe.get(otra.cuota_id) === cuotaDe.get(item.cuota_id));
            if (!actividad) return true;
            actividad.monto = redondo(actividad.monto + item.monto);
            return false;
        }).map((item) => (item.concepto === "social" ? { ...item, descripcion: "Cuota del club" } : item));

        res.json({
            ok: true,
            data: {
                numero: recibo.numero,
                fecha: recibo.fecha,
                total: recibo.total,
                familia: recibo.familia.nombre,
                anulado: recibo.anulado,
                items: visibles.map(({ alumno, descripcion, mes, anio, monto }) => ({ alumno, descripcion, mes, anio, monto })),
                medios: recibo.medios.filter((m) => m.medio !== METODO_SALDO_A_FAVOR).map((m) => ({ nombre: m.nombre, monto: m.monto })),
                // Hay una transferencia que el club todavía no confirmó contra el banco
                a_verificar: recibo.medios.some((m) => m.a_verificar),
                a_cuenta: recibo.a_cuenta,
                verificadoAt: new Date().toISOString(),
            },
        });
    } catch (err) {
        handleError(res, err, "Error verificando el recibo");
    }
};
