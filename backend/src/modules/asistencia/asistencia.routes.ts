import { Router } from "express";
import { registrarAsistencia, getAsistenciaPorTallerFecha, getAsistenciaAlumno } from "./asistencia.controller";
import { validate } from "../../shared/middlewares/validate";
import { registrarAsistenciaSchema } from "./asistencia.validator";
import { authenticateToken, authorizeRole, ROLES_STAFF } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
// Solo personal del club: un socio ve la asistencia de sus alumnos por /api/portal
router.use(authorizeRole(ROLES_STAFF));

router.post("/", authorizeRole(["superadmin", "admin", "profesor"]), validate(registrarAsistenciaSchema), registrarAsistencia);
router.get("/taller/:taller_id", getAsistenciaPorTallerFecha);
router.get("/alumno/:alumno_id", getAsistenciaAlumno);

export default router;
