import { Router } from "express";
import {
    getResumen, getMovimientos, crearMovimiento, anularMovimiento, getFlujo, getReporte, exportarMovimientos, getCobrosPorCobrador,
    getConfig, crearCuenta, editarCuenta, crearCaja, editarCaja, crearCentro, editarCentro, editarMedio,
} from "./tesoreria.controller";
import { getCierres, postCerrarMes, postReabrirMes, postArqueo, postAnularArqueo } from "./cierres.controller";
import { getVerificaciones, postAcreditar } from "./verificaciones.controller";
import { getCompromisos, crearCompromiso, editarCompromiso, pagarCompromiso, getProyeccion } from "./compromisos.controller";
import { validate } from "../../shared/middlewares/validate";
import {
    crearMovimientoSchema, anularMovimientoSchema,
    crearCuentaSchema, editarCuentaSchema, crearCajaSchema, editarCajaSchema,
    crearCentroSchema, editarCentroSchema, editarMedioSchema,
    cerrarMesSchema, reabrirMesSchema, arqueoSchema, anularArqueoSchema,
    crearCompromisoSchema, editarCompromisoSchema, pagarCompromisoSchema,
} from "./tesoreria.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// ─── Consulta ────────────────────────────────────────
router.get("/resumen", requierePermiso("tesoreria.ver"), getResumen);
router.get("/movimientos", requierePermiso("tesoreria.ver"), getMovimientos);
router.get("/flujo", requierePermiso("tesoreria.ver"), getFlujo);
router.get("/reporte", requierePermiso("tesoreria.ver"), getReporte);
router.get("/cobros-por-cobrador", requierePermiso("tesoreria.ver"), getCobrosPorCobrador);
// Cuentas, cajas y centros: hacen falta para cargar y para filtrar
router.get("/config", requierePermiso("tesoreria.ver"), getConfig);
router.get("/exportar", requierePermiso("tesoreria.exportar"), exportarMovimientos);

// ─── Movimientos ─────────────────────────────────────
// No hay PUT ni DELETE: un movimiento no se modifica ni se borra, se anula.
router.post("/movimientos", requierePermiso("tesoreria.cargar"), validate(crearMovimientoSchema), crearMovimiento);
router.post("/movimientos/:id/anular", requierePermiso("tesoreria.anular"), validate(anularMovimientoSchema), anularMovimiento);

// ─── Configuración ───────────────────────────────────
// Tampoco hay DELETE: una cuenta, una caja o un centro se dan de baja con { activo: false }.
// ─── Compromisos a pagar y proyección ────────────────
router.get("/compromisos", requierePermiso("tesoreria.ver"), getCompromisos);
router.get("/proyeccion", requierePermiso("tesoreria.ver"), getProyeccion);
router.post("/compromisos", requierePermiso("tesoreria.cargar"), validate(crearCompromisoSchema), crearCompromiso);
router.put("/compromisos/:id", requierePermiso("tesoreria.cargar"), validate(editarCompromisoSchema), editarCompromiso);
router.post("/compromisos/:id/pagar", requierePermiso("tesoreria.cargar"), validate(pagarCompromisoSchema), pagarCompromiso);

// ─── Transferencias a verificar ──────────────────────
router.get("/verificaciones", requierePermiso("tesoreria.ver"), getVerificaciones);
router.post("/verificaciones/:id/acreditar", requierePermiso("tesoreria.verificar"), postAcreditar);

// ─── Cierre de mes y arqueo de caja ──────────────────
router.get("/cierres", requierePermiso("tesoreria.ver"), getCierres);
// El arqueo lo hace quien maneja la caja; cerrar o reabrir un mes y anular un arqueo, tesorería
router.post("/arqueos", requierePermiso("tesoreria.cargar"), validate(arqueoSchema), postArqueo);
router.post("/arqueos/:id/anular", requierePermiso("tesoreria.cierres"), validate(anularArqueoSchema), postAnularArqueo);
router.post("/cierres/mes", requierePermiso("tesoreria.cierres"), validate(cerrarMesSchema), postCerrarMes);
router.post("/cierres/mes/:id/reabrir", requierePermiso("tesoreria.cierres"), validate(reabrirMesSchema), postReabrirMes);

router.post("/cuentas", requierePermiso("tesoreria.cuentas"), validate(crearCuentaSchema), crearCuenta);
router.put("/cuentas/:id", requierePermiso("tesoreria.cuentas"), validate(editarCuentaSchema), editarCuenta);
router.post("/cajas", requierePermiso("tesoreria.cuentas"), validate(crearCajaSchema), crearCaja);
router.put("/cajas/:id", requierePermiso("tesoreria.cuentas"), validate(editarCajaSchema), editarCaja);
router.post("/centros", requierePermiso("tesoreria.cuentas"), validate(crearCentroSchema), crearCentro);
router.put("/centros/:id", requierePermiso("tesoreria.cuentas"), validate(editarCentroSchema), editarCentro);
router.put("/medios/:clave", requierePermiso("tesoreria.cuentas"), validate(editarMedioSchema), editarMedio);

export default router;
