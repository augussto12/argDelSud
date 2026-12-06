import { Response } from "express";
import logger from "./logger";

/**
 * Error de negocio con código HTTP. Se puede lanzar desde cualquier lado
 * (incluso dentro de una transacción) y `handleError` lo traduce a la respuesta.
 */
export class HttpError extends Error {
    statusCode: number;
    /** Clave del motivo, para que la pantalla pueda reaccionar (por ejemplo, pedir una confirmación). */
    codigo?: string;

    constructor(statusCode: number, message: string, codigo?: string) {
        super(message);
        this.statusCode = statusCode;
        this.codigo = codigo;
        this.name = "HttpError";
    }
}

interface HandleErrorOptions {
    /** Mensaje para registros inexistentes (Prisma P2025). */
    notFound?: string;
    /** Mensaje para violaciones de unicidad (Prisma P2002). */
    conflict?: string;
    /** Mensaje para referencias a registros inexistentes (Prisma P2003). */
    invalidReference?: string;
}

/**
 * Traduce cualquier error de un controller a una respuesta HTTP coherente.
 * Evita que errores esperables (ID inválido, duplicados, referencias rotas)
 * terminen como un 500 genérico.
 */
export function handleError(res: Response, err: unknown, logMessage: string, options: HandleErrorOptions = {}): void {
    const e = err as { statusCode?: number; message?: string; code?: string; codigo?: string };

    if (e?.statusCode && e.statusCode < 500) {
        res.status(e.statusCode).json({ ok: false, message: e.message, ...(e.codigo ? { codigo: e.codigo } : {}) });
        return;
    }

    switch (e?.code) {
        case "P2025":
            res.status(404).json({ ok: false, message: options.notFound ?? "Registro no encontrado." });
            return;
        case "P2002":
            res.status(409).json({ ok: false, message: options.conflict ?? "Ya existe un registro con esos datos." });
            return;
        case "P2003":
            res.status(400).json({ ok: false, message: options.invalidReference ?? "Alguno de los datos relacionados no existe." });
            return;
        case "P2021": // la tabla no existe
        case "P2022": // la columna no existe
            logger.error({ err }, `${logMessage} — falta correr un script de database/`);
            res.status(503).json({ ok: false, message: "La base de datos no está actualizada: falta correr los scripts de la carpeta database/." });
            return;
    }

    logger.error({ err }, logMessage);
    res.status(500).json({ ok: false, message: "Error interno del servidor." });
}
