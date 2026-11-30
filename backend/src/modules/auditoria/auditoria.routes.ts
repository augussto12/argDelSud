import { Router } from "express";
import { getAuditLogs } from "./auditoria.controller";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

router.get("/", requierePermiso("auditoria.ver"), getAuditLogs);

export default router;
