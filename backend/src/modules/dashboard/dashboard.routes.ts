import { Router } from "express";
import { getStats, getRecaudacion, getCalendario } from "./dashboard.controller";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
router.use(requierePermiso("tablero.ver"));

router.get("/stats", getStats);
router.get("/recaudacion", getRecaudacion);
router.get("/calendario", getCalendario);

export default router;
