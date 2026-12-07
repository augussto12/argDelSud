import { z } from "zod";
import logger from "../utils/logger";

const envSchema = z.object({
    DATABASE_URL: z.string().min(1, "DATABASE_URL es requerido"),
    JWT_SECRET: z.string().min(32, "JWT_SECRET debe tener al menos 32 caracteres")
        // Los textos de los .env.example tienen más de 32 caracteres: no pueden quedar como clave
        .refine((v) => !/^(CAMBIAR_|GENERA_)/i.test(v), "JWT_SECRET sigue con el texto de ejemplo: generá una clave al azar"),
    PORT: z.coerce.number().default(3000),
    NODE_ENV: z.enum(["development", "production"]).default("development"),
    FRONTEND_URL: z.string().default(""),
    // Intentos de ingreso fallidos que se le aceptan a una misma dirección cada 15 minutos.
    // Solo conviene subirlo para correr las pruebas automáticas, que fallan a propósito muchas veces.
    LOGIN_INTENTOS_POR_IP: z.coerce.number().int().min(1).default(20),
});

function validateEnv() {
    const result = envSchema.safeParse(process.env);

    if (!result.success) {
        logger.fatal({ errors: result.error.format() }, "❌ Variables de entorno inválidas");
        console.error("❌ Variables de entorno inválidas:");
        for (const issue of result.error.issues) {
            console.error(`   - ${issue.path.join(".")}: ${issue.message}`);
        }
        process.exit(1);
    }

    return result.data;
}

export const env = validateEnv();
