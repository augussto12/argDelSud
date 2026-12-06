import { Router } from "express";
import {
    getCuotas, getCuotaById, anularCuota,
    registrarPago, getPagos, anularPago,
    getDeudores, getCuentaAlumno,
} from "./cuotas.controller";
import {
    getMes, actualizarMes, getCalculoDeFamilia, recalcularFamilia, getConfiguracion, putConfiguracion,
} from "./cuotasMes.controller";
import { validate } from "../../shared/middlewares/validate";
import { registrarPagoSchema, periodoOpcionalSchema, configuracionSchema } from "./cuotas.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

import { getCobranza } from "./reportes.controller";

const router = Router();

// Todo lo de cuotas, lectura incluida, exige permisos propios: quien no los tiene
// (un profesor, por ejemplo) no puede ver cuotas, pagos ni deudas por la API.
router.use(authenticateToken);

// IMPORTANTE: las rutas con nombre van ANTES de "/:id"; si no, "/pagos" se interpreta como un ID.

// ─── Pagos ───────────────────────────────────────────
router.get("/pagos", requierePermiso("cuotas.ver"), getPagos);
router.post("/pagos", requierePermiso("cuotas.cobrar"), validate(registrarPagoSchema), registrarPago);
// Baja lógica: el pago se anula, nunca se borra. DELETE queda como alias de la misma anulación.
router.patch("/pagos/:id/anular", requierePermiso("cuotas.anular_cobro"), anularPago);
router.delete("/pagos/:id", requierePermiso("cuotas.anular_cobro"), anularPago);

// ─── El mes ──────────────────────────────────────────
// Las cuotas se generan solas; "actualizar" genera lo que falte en el momento.
// Reportes para la comisión: cobranza del mes, deuda por antigüedad y costo de los descuentos
router.get("/reportes/cobranza", requierePermiso("cuotas.ver"), getCobranza);

router.get("/mes", requierePermiso("cuotas.ver"), getMes);
router.post("/mes/actualizar", requierePermiso("cuotas.ajustar"), validate(periodoOpcionalSchema), actualizarMes);

// ─── Por familia: qué le corresponde y recalcular ────
router.get("/familia/:id/calculo", requierePermiso("cuotas.ver"), getCalculoDeFamilia);
router.post("/familia/:id/recalcular", requierePermiso("cuotas.ajustar"), validate(periodoOpcionalSchema), recalcularFamilia);

// ─── Configuración ───────────────────────────────────
router.get("/configuracion", requierePermiso("cuotas.ver"), getConfiguracion);
router.put("/configuracion", requierePermiso("cuotas.configurar"), validate(configuracionSchema), putConfiguracion);

// ─── Cuotas ──────────────────────────────────────────
router.get("/", requierePermiso("cuotas.ver"), getCuotas);
router.get("/deudores", requierePermiso("cuotas.ver"), getDeudores);
router.get("/cuenta/:alumno_id", requierePermiso("cuotas.ver"), getCuentaAlumno);
router.get("/:id", requierePermiso("cuotas.ver"), getCuotaById);
router.patch("/:id/anular", requierePermiso("cuotas.ajustar"), anularCuota);

export default router;
