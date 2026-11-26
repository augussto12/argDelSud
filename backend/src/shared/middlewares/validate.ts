import { Request, Response, NextFunction } from "express";
import { z, ZodSchema } from "zod";

// Mensajes de validación por defecto en español (los ve el usuario en los formularios)
z.config(z.locales.es());

export const validate = (schema: ZodSchema) => {
    return (req: Request, res: Response, next: NextFunction): void => {
        const result = schema.safeParse(req.body ?? {});
        if (!result.success) {
            const errors = result.error.issues.map((e) => ({
                campo: e.path.join("."),
                mensaje: e.message,
            }));
            res.status(400).json({
                ok: false,
                // El primer error va también en `message` para los clientes que solo muestran eso
                message: errors[0]?.mensaje ?? "Datos inválidos",
                errors,
            });
            return;
        }
        req.body = result.data;
        next();
    };
};
