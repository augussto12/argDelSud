import { Router } from "express";
import {
    getCuotas, getCuotaById, generarCuotas, anularCuota,
    registrarPago, getPagos, anularPago,
    generarCuotasMasivo, getDeudores, getCuentaAlumno
} from "./cuotas.controller";
import { validate } from "../../shared/middlewares/validate";
import { generarCuotasSchema, registrarPagoSchema, generarMasivoSchema } from "./cuotas.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Toda la tesorería, lectura incluida, exige permisos propios: quien no los tiene
// (un profesor, por ejemplo) no puede ver cuotas, pagos ni deudas por la API.
router.use(authenticateToken);

// ─── Pagos ───────────────────────────────────────────
// IMPORTANTE: estas rutas van ANTES de "/:id"; si no, "/pagos" se interpreta como un ID.
router.get("/pagos", requierePermiso("cuotas.ver"), getPagos);
router.post("/pagos", requierePermiso("cuotas.cobrar"), validate(registrarPagoSchema), registrarPago);
// Baja lógica: el pago se anula, nunca se borra. DELETE queda como alias de la misma anulación.
router.patch("/pagos/:id/anular", requierePermiso("cuotas.anular_cobro"), anularPago);
router.delete("/pagos/:id", requierePermiso("cuotas.anular_cobro"), anularPago);

// ─── Cuotas ──────────────────────────────────────────
router.get("/", requierePermiso("cuotas.ver"), getCuotas);
router.get("/deudores", requierePermiso("cuotas.ver"), getDeudores);
router.get("/cuenta/:alumno_id", requierePermiso("cuotas.ver"), getCuentaAlumno);
router.post("/generar", requierePermiso("cuotas.ajustar"), validate(generarCuotasSchema), generarCuotas);
router.post("/generar-masivo", requierePermiso("cuotas.ajustar"), validate(generarMasivoSchema), generarCuotasMasivo);
router.get("/:id", requierePermiso("cuotas.ver"), getCuotaById);
router.patch("/:id/anular", requierePermiso("cuotas.ajustar"), anularCuota);

export default router;
