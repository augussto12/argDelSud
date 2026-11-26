import { Request, Response, NextFunction } from "express";
import logger from "../utils/logger";

/** Rutas /api inexistentes: responder JSON (no el HTML por defecto de Express). */
export const notFoundHandler = (req: Request, res: Response): void => {
    res.status(404).json({ ok: false, message: `Ruta no encontrada: ${req.method} ${req.originalUrl.split("?")[0]}` });
};

export const globalErrorHandler = (err: Error, _req: Request, res: Response, _next: NextFunction): void => {
    const e = err as Error & { statusCode?: number; status?: number; type?: string };

    // Errores del body-parser: son culpa del request, no del servidor
    if (e.type === "entity.parse.failed") {
        res.status(400).json({ ok: false, message: "El cuerpo de la petición no es un JSON válido." });
        return;
    }
    if (e.type === "entity.too.large") {
        res.status(413).json({ ok: false, message: "La petición es demasiado grande." });
        return;
    }

    const statusCode = e.statusCode || e.status || 500;

    // Errores de cliente (4xx): el mensaje es seguro y útil para el usuario
    if (statusCode < 500) {
        res.status(statusCode).json({ ok: false, message: e.message });
        return;
    }

    logger.error({ err: e.message, stack: e.stack }, "Error no manejado");
    res.status(statusCode).json({
        ok: false,
        message: process.env.NODE_ENV === "production" ? "Error interno del servidor." : e.message,
    });
};
