import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { limitesDelDia } from "../../shared/utils/fechas";
import { queryInt, queryIntEnRango, queryString } from "../../shared/utils/parseQuery";

// ─── Listar logs de auditoría ───────────────────────────────

export const getAuditLogs = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const usuario_id = queryInt(req.query.usuario_id, "usuario_id");
        const entidad = queryString(req.query.entidad);
        const accion = queryString(req.query.accion);
        const desde = queryString(req.query.desde);
        const hasta = queryString(req.query.hasta);
        const page = queryIntEnRango(req.query.page, 1, 1, 100000);
        const limit = queryIntEnRango(req.query.limit, 50, 1, 200);

        const where: Prisma.AuditLogWhereInput = {};

        if (usuario_id !== undefined) where.usuario_id = usuario_id;
        if (entidad) where.entidad = entidad;
        // Una acción puede agrupar variantes: "generar_cuotas" incluye "generar_cuotas_masivo"
        if (accion) where.accion = { startsWith: accion };

        if (desde || hasta) {
            // Los filtros son días calendario de Argentina
            const rango: Prisma.DateTimeFilter = {};
            if (desde) {
                const limites = limitesDelDia(desde);
                if (!limites) throw new HttpError(400, 'Parámetro "desde" inválido.');
                rango.gte = limites.desde;
            }
            if (hasta) {
                const limites = limitesDelDia(hasta);
                if (!limites) throw new HttpError(400, 'Parámetro "hasta" inválido.');
                rango.lte = limites.hasta;
            }
            where.creado_at = rango;
        }

        const [logs, total] = await Promise.all([
            prisma.auditLog.findMany({
                where,
                orderBy: [{ creado_at: "desc" }, { id: "desc" }],
                skip: (page - 1) * limit,
                take: limit,
                include: {
                    usuario: { select: { id: true, nombre: true, email: true } },
                },
            }),
            prisma.auditLog.count({ where }),
        ]);

        res.json({
            ok: true,
            data: logs,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo logs de auditoría");
    }
};
