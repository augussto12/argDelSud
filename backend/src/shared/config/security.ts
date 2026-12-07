import { Express } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { config } from "./app.config";

export function configureSecurity(app: Express) {
    // Helmet: headers de seguridad
    app.use(helmet());

    // Rate limiting global (por IP real del cliente; ver "trust proxy" en index.ts)
    const limiter = rateLimit({
        windowMs: config.rateLimit.global.windowMs,
        max: config.rateLimit.global.max,
        standardHeaders: true,
        legacyHeaders: false,
        message: { ok: false, message: "Demasiadas peticiones. Esperá unos minutos e intentá de nuevo." },
    });
    app.use(limiter);

    // Rate limiting estricto SOLO para intentos de login fallidos.
    // No se aplica a /auth/me (se llama en cada recarga de página) ni cuenta los logins correctos.
    const loginLimiter = rateLimit({
        windowMs: config.rateLimit.auth.windowMs,
        max: config.rateLimit.auth.max,
        standardHeaders: true,
        legacyHeaders: false,
        skipSuccessfulRequests: true,
        message: { ok: false, message: "Demasiados intentos de inicio de sesión. Esperá unos minutos." },
    });
    app.use("/api/auth/login", loginLimiter);
    // El segundo paso (código de la app) tiene el mismo límite: tampoco se puede probar sin fin
    app.use("/api/auth/2fa/verificar", loginLimiter);
    // Y los pedidos que vuelven a pedir la contraseña con la sesión abierta
    app.use("/api/auth/cambiar-password", loginLimiter);
    app.use("/api/auth/2fa/desactivar", loginLimiter);
    app.use("/api/auth/2fa/codigos", loginLimiter);

    // NOTA: XSS sanitizer custom removido.
    // Razón: Zod valida inputs en el backend, React escapa outputs en el frontend.
    // Un sanitizer regex es fácilmente bypasseable y puede corromper datos legítimos.
}
