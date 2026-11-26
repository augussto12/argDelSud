import { Router } from "express";
import { getMisCursos } from "./misCursos.controller";
import { authenticateToken, authorizeRole, ROL_PROFESOR } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
// Vista del profesor. Administración ve lo mismo (y más) desde Talleres y Asistencia.
router.use(authorizeRole([ROL_PROFESOR]));

router.get("/", getMisCursos);

export default router;
