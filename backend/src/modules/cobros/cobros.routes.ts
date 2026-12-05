import { Router } from "express";
import {
    getParaCobrar, crearCobro, aplicarSaldo, getRecibos, getRecibo, anular, getDeudoresPorFamilia, verificarRecibo,
} from "./cobros.controller";
import { validate } from "../../shared/middlewares/validate";
import { cobrarSchema, anularReciboSchema } from "./cobros.validator";
import { authenticateToken, requiereAlcanceTodo, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Pública: la abre quien escanea el QR de un recibo. Va antes de exigir sesión.
router.get("/verificar/:codigo", verificarRecibo);

router.use(authenticateToken);
// Cobros y recibos son por familia: no es para quien ve solo sus grupos
router.use(requiereAlcanceTodo);

router.get("/deudores", requierePermiso("cuotas.ver"), getDeudoresPorFamilia);

router.get("/familia/:id", requierePermiso("cuotas.ver"), getParaCobrar);
router.post("/familia/:id/aplicar-saldo", requierePermiso("cuotas.cobrar"), aplicarSaldo);

router.get("/recibos", requierePermiso("cuotas.ver"), getRecibos);
router.get("/recibos/:id", requierePermiso("cuotas.ver"), getRecibo);
// Anular un recibo es un permiso aparte del de cobrar, y pide motivo
router.post("/recibos/:id/anular", requierePermiso("cuotas.anular_cobro"), validate(anularReciboSchema), anular);

router.post("/", requierePermiso("cuotas.cobrar"), validate(cobrarSchema), crearCobro);

export default router;
