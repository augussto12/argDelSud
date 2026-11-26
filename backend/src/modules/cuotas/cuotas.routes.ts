import { Router } from "express";
import {
    getCuotas, getCuotaById, generarCuotas, anularCuota,
    registrarPago, getPagos, anularPago,
    generarCuotasMasivo, getDeudores, getCuentaAlumno
} from "./cuotas.controller";
import { validate } from "../../shared/middlewares/validate";
import { generarCuotasSchema, registrarPagoSchema, generarMasivoSchema } from "./cuotas.validator";
import { authenticateToken, authorizeRole, ROLES_ADMIN } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Toda la tesorería (lectura incluida) es solo para administración:
// un usuario "profesor" no debe poder ver cuotas, pagos ni deudas por la API.
router.use(authenticateToken);
router.use(authorizeRole(ROLES_ADMIN));

// ─── Pagos ───────────────────────────────────────────
// IMPORTANTE: estas rutas van ANTES de "/:id"; si no, "/pagos" se interpreta como un ID.
router.get("/pagos", getPagos);
router.post("/pagos", validate(registrarPagoSchema), registrarPago);
// Baja lógica: el pago se anula, nunca se borra. DELETE queda como alias de la misma anulación.
router.patch("/pagos/:id/anular", anularPago);
router.delete("/pagos/:id", anularPago);

// ─── Cuotas ──────────────────────────────────────────
router.get("/", getCuotas);
router.get("/deudores", getDeudores);
router.get("/cuenta/:alumno_id", getCuentaAlumno);
router.post("/generar", validate(generarCuotasSchema), generarCuotas);
router.post("/generar-masivo", validate(generarMasivoSchema), generarCuotasMasivo);
router.get("/:id", getCuotaById);
router.patch("/:id/anular", anularCuota);

export default router;
