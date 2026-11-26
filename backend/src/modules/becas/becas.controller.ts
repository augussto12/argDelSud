import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { finDeMes, inicioDeMes, parseFecha, periodoActual } from "../../shared/utils/fechas";
import { queryBool, queryInt, queryString } from "../../shared/utils/parseQuery";

const Decimal = Prisma.Decimal;

const INCLUDE_BECA = {
    inscripcion: {
        include: {
            alumno: { select: { id: true, nombre: true, apellido: true, dni: true } },
            taller: { select: { id: true, nombre: true } },
        },
    },
} as const;

// ─── Helper: aplicar la beca a la cuota pendiente del mes en curso ──────────
// Devuelve true si recalculó una cuota. No toca cuotas pagadas ni anuladas,
// ni aplica si la beca no está vigente este mes.

async function aplicarBecaACuotaActual(
    inscripcion_id: number,
    porcentaje_descuento: Prisma.Decimal | number,
    vigencia: { fecha_inicio: Date; fecha_fin: Date }
): Promise<boolean> {
    const { mes, anio } = periodoActual();

    if (vigencia.fecha_inicio > finDeMes(anio, mes) || vigencia.fecha_fin < inicioDeMes(anio, mes)) {
        return false;
    }

    return prisma.$transaction(async (tx) => {
        const cuota = await tx.cuota.findUnique({
            where: { inscripcion_id_mes_anio: { inscripcion_id, mes, anio } },
            include: { pagos: { where: { anulado: false } } },
        });

        if (!cuota || cuota.estado !== "pendiente") return false;

        const porcentaje = new Decimal(porcentaje_descuento.toString());
        const nuevoDescuento = cuota.monto_original.mul(porcentaje).div(100).toDecimalPlaces(2);
        const nuevoMontoFinal = cuota.monto_original.minus(nuevoDescuento);

        const totalAbonado = cuota.pagos.reduce((sum, p) => sum.plus(p.monto_abonado), new Decimal(0));

        await tx.cuota.update({
            where: { id: cuota.id },
            data: {
                descuento_aplicado: nuevoDescuento,
                monto_final: nuevoMontoFinal,
                // Si con el nuevo descuento lo ya abonado alcanza, la cuota queda paga
                estado: totalAbonado.greaterThanOrEqualTo(nuevoMontoFinal) ? "pagada" : "pendiente",
            },
        });

        return true;
    });
}

// ─── Listar becas con filtros ───────────────────────────────

export const getBecas = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const alumno_id = queryInt(req.query.alumno_id, "alumno_id");
        const taller_id = queryInt(req.query.taller_id, "taller_id");
        const activa = queryBool(req.query.activa);

        const where: Prisma.BecaWhereInput = {};
        if (activa !== undefined) where.activa = activa;
        if (alumno_id !== undefined || taller_id !== undefined) {
            where.inscripcion = {
                ...(alumno_id !== undefined ? { alumno_id } : {}),
                ...(taller_id !== undefined ? { taller_id } : {}),
            };
        }

        const becas = await prisma.beca.findMany({
            where,
            orderBy: { creado_at: "desc" },
            include: INCLUDE_BECA,
        });

        res.json({ ok: true, data: becas });
    } catch (err) {
        handleError(res, err, "Error obteniendo becas");
    }
};

// ─── Crear beca ─────────────────────────────────────────────

export const createBeca = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { aplicar_cuota_actual, ...body } = req.body;
        const data = {
            ...body,
            fecha_inicio: parseFecha(body.fecha_inicio)!,
            fecha_fin: parseFecha(body.fecha_fin)!,
        };

        const inscripcion = await prisma.inscripcion.findUnique({
            where: { id: data.inscripcion_id },
        });

        if (!inscripcion) throw new HttpError(404, "Inscripción no encontrada.");
        if (!inscripcion.activa) throw new HttpError(400, "La inscripción no está activa.");

        const beca = await prisma.beca.create({ data, include: INCLUDE_BECA });

        const cuotaActualizada = aplicar_cuota_actual
            ? await aplicarBecaACuotaActual(beca.inscripcion_id, beca.porcentaje_descuento, beca)
            : false;

        await auditLog({ req, accion: 'crear', entidad: 'beca', entidad_id: beca.id, detalle: { inscripcion_id: data.inscripcion_id, porcentaje: body.porcentaje_descuento, cuota_actual_recalculada: cuotaActualizada } });

        res.status(201).json({ ok: true, data: beca, cuotaActualizada });
    } catch (err) {
        handleError(res, err, "Error creando beca");
    }
};

// ─── Actualizar beca ────────────────────────────────────────

export const updateBeca = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { aplicar_cuota_actual, ...body } = req.body;

        const actual = await prisma.beca.findUnique({ where: { id } });
        if (!actual) throw new HttpError(404, "Beca no encontrada.");

        const data = { ...body };
        if (data.fecha_inicio) data.fecha_inicio = parseFecha(data.fecha_inicio);
        if (data.fecha_fin) data.fecha_fin = parseFecha(data.fecha_fin);

        const fechaInicio: Date = data.fecha_inicio ?? actual.fecha_inicio;
        const fechaFin: Date = data.fecha_fin ?? actual.fecha_fin;
        if (fechaFin < fechaInicio) {
            throw new HttpError(400, "La fecha de fin no puede ser anterior a la de inicio.");
        }

        const beca = await prisma.beca.update({ where: { id }, data, include: INCLUDE_BECA });

        const cuotaActualizada = aplicar_cuota_actual && beca.activa
            ? await aplicarBecaACuotaActual(beca.inscripcion_id, beca.porcentaje_descuento, beca)
            : false;

        await auditLog({ req, accion: 'editar', entidad: 'beca', entidad_id: id, detalle: { ...body, cuota_actual_recalculada: cuotaActualizada } });

        res.json({ ok: true, data: beca, cuotaActualizada });
    } catch (err) {
        handleError(res, err, "Error actualizando beca", { notFound: "Beca no encontrada." });
    }
};

// ─── Desactivar beca ────────────────────────────────────────

export const desactivarBeca = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        const beca = await prisma.beca.update({
            where: { id },
            data: { activa: false },
        });

        await auditLog({ req, accion: 'desactivar', entidad: 'beca', entidad_id: id });

        res.json({ ok: true, data: beca, message: "Beca desactivada." });
    } catch (err) {
        handleError(res, err, "Error desactivando beca", { notFound: "Beca no encontrada." });
    }
};

// ─── Inscripciones activas (para elegir en el formulario) ───

export const getInscripcionesActivas = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);

        const where: Prisma.InscripcionWhereInput = { activa: true, alumno: { activo: true } };
        if (search) {
            where.alumno = {
                activo: true,
                OR: [
                    { nombre: { contains: search, mode: "insensitive" as const } },
                    { apellido: { contains: search, mode: "insensitive" as const } },
                    { dni: { contains: search } },
                ],
            };
        }

        const inscripciones = await prisma.inscripcion.findMany({
            where,
            include: {
                alumno: { select: { id: true, nombre: true, apellido: true, dni: true } },
                taller: { select: { id: true, nombre: true } },
            },
            orderBy: [{ alumno: { apellido: "asc" } }, { alumno: { nombre: "asc" } }],
        });

        res.json({ ok: true, data: inscripciones });
    } catch (err) {
        handleError(res, err, "Error obteniendo inscripciones");
    }
};
