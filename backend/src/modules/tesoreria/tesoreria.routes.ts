import { Router } from "express";
import {
    getResumen, getMovimientos, crearMovimiento, anularMovimiento, getFlujo, getReporte, exportarMovimientos,
    getConfig, crearCuenta, editarCuenta, crearCaja, editarCaja, crearCentro, editarCentro, editarMedio,
} from "./tesoreria.controller";
import { validate } from "../../shared/middlewares/validate";
import {
    crearMovimientoSchema, anularMovimientoSchema,
    crearCuentaSchema, editarCuentaSchema, crearCajaSchema, editarCajaSchema,
    crearCentroSchema, editarCentroSchema, editarMedioSchema,
} from "./tesoreria.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// ─── Consulta ────────────────────────────────────────
router.get("/resumen", requierePermiso("tesoreria.ver"), getResumen);
router.get("/movimientos", requierePermiso("tesoreria.ver"), getMovimientos);
router.get("/flujo", requierePermiso("tesoreria.ver"), getFlujo);
router.get("/reporte", requierePermiso("tesoreria.ver"), getReporte);
// Cuentas, cajas y centros: hacen falta para cargar y para filtrar
router.get("/config", requierePermiso("tesoreria.ver"), getConfig);
router.get("/exportar", requierePermiso("tesoreria.exportar"), exportarMovimientos);

// ─── Movimientos ─────────────────────────────────────
// No hay PUT ni DELETE: un movimiento no se modifica ni se borra, se anula.
router.post("/movimientos", requierePermiso("tesoreria.cargar"), validate(crearMovimientoSchema), crearMovimiento);
router.post("/movimientos/:id/anular", requierePermiso("tesoreria.anular"), validate(anularMovimientoSchema), anularMovimiento);

// ─── Configuración ───────────────────────────────────
// Tampoco hay DELETE: una cuenta, una caja o un centro se dan de baja con { activo: false }.
router.post("/cuentas", requierePermiso("tesoreria.cuentas"), validate(crearCuentaSchema), crearCuenta);
router.put("/cuentas/:id", requierePermiso("tesoreria.cuentas"), validate(editarCuentaSchema), editarCuenta);
router.post("/cajas", requierePermiso("tesoreria.cuentas"), validate(crearCajaSchema), crearCaja);
router.put("/cajas/:id", requierePermiso("tesoreria.cuentas"), validate(editarCajaSchema), editarCaja);
router.post("/centros", requierePermiso("tesoreria.cuentas"), validate(crearCentroSchema), crearCentro);
router.put("/centros/:id", requierePermiso("tesoreria.cuentas"), validate(editarCentroSchema), editarCentro);
router.put("/medios/:clave", requierePermiso("tesoreria.cuentas"), validate(editarMedioSchema), editarMedio);

export default router;
