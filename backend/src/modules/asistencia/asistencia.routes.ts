import { Router } from "express";
import { registrarAsistencia, getAsistenciaPorTallerFecha, getAsistenciaAlumno } from "./asistencia.controller";
import { validate } from "../../shared/middlewares/validate";
import { registrarAsistenciaSchema } from "./asistencia.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Un socio ve la asistencia de sus hijos por /api/portal, no por acá.

router.post("/", requierePermiso("asistencia.tomar"), validate(registrarAsistenciaSchema), registrarAsistencia);
router.get("/taller/:taller_id", requierePermiso("asistencia.ver"), getAsistenciaPorTallerFecha);
router.get("/alumno/:alumno_id", requierePermiso("asistencia.ver"), getAsistenciaAlumno);

export default router;
