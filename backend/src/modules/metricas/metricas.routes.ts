import { Router } from "express";
import { getMetricas } from "./metricas.controller";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
router.use(requierePermiso("metricas.ver"));

router.get("/", getMetricas);

export default router;
