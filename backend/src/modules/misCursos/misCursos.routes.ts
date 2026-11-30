import { Router } from "express";
import { getMisCursos } from "./misCursos.controller";
import { authenticateToken, requierePermiso, requiereAlcanceAsignado } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
// Vista de quien trabaja con sus grupos (profesores). Quien ve todo el club usa Talleres y Asistencia.
router.use(requierePermiso("actividades.ver"), requiereAlcanceAsignado);

router.get("/", getMisCursos);

export default router;
