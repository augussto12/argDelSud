import { Router } from "express";
import {
    login, verificarDosPasos, me, getMiCuenta, cambiarPassword, iniciar2fa, activar2fa, desactivar2fa, regenerarCodigos, cerrarSesion,
} from "./auth.controller";
import { validate } from "../../shared/middlewares/validate";
import { loginSchema, verificar2faSchema, cambiarPasswordSchema, activar2faSchema, conPasswordSchema } from "./auth.validator";
import { authenticateToken } from "../../shared/middlewares/authMiddleware";

const router = Router();

// ─── Ingreso (sin sesión) ────────────────────────────
router.post("/login", validate(loginSchema), login);
// Segundo paso: el código de la app, para quien tiene la verificación en dos pasos
router.post("/2fa/verificar", validate(verificar2faSchema), verificarDosPasos);

// ─── Mi cuenta (con sesión) ──────────────────────────
// Estas rutas funcionan aunque la cuenta tenga pendiente cambiar la contraseña o activar
// los dos pasos: son justamente las que permiten resolverlo.
router.get("/me", authenticateToken, me);
router.post("/logout", authenticateToken, cerrarSesion);
router.get("/cuenta", authenticateToken, getMiCuenta);
router.post("/cambiar-password", authenticateToken, validate(cambiarPasswordSchema), cambiarPassword);
router.post("/2fa/iniciar", authenticateToken, iniciar2fa);
router.post("/2fa/activar", authenticateToken, validate(activar2faSchema), activar2fa);
router.post("/2fa/desactivar", authenticateToken, validate(conPasswordSchema), desactivar2fa);
router.post("/2fa/codigos", authenticateToken, validate(conPasswordSchema), regenerarCodigos);

export default router;
