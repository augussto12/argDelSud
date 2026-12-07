import { env } from "./env";

export const config = {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    isProduction: env.NODE_ENV === "production",

    jwt: {
        secret: env.JWT_SECRET,
        expiresIn: "4h" as const,
        algorithm: "HS256" as const,
    },

    bcrypt: {
        saltRounds: 12,
    },

    rateLimit: {
        // Límite general por IP. Una oficina entera suele salir por la misma IP y cada
        // pantalla hace varias peticiones, así que tiene que ser holgado (antes eran 200
        // y se agotaba en minutos de uso normal).
        global: {
            windowMs: 15 * 60 * 1000, // 15 minutos
            max: 3000,
        },
        // Intentos de login FALLIDOS por IP (los correctos no cuentan). Aparte, cada cuenta
        // se bloquea sola a los cinco intentos (ver modules/auth/cuenta.service.ts).
        auth: {
            windowMs: 15 * 60 * 1000,
            max: env.LOGIN_INTENTOS_POR_IP,
        },
    },

    cors: {
        // En producción la pantalla y la API salen por la misma dirección: localhost solo para desarrollo
        origins: [
            ...(env.NODE_ENV === "production" ? [] : ["http://localhost:5173", "http://localhost:5174"]),
            env.FRONTEND_URL,
        ].filter(Boolean) as string[],
    },

    bodyParser: {
        limit: "1mb",
    },
} as const;
