import { Router } from "express";
import { getAlumnos, getAlumnoById, createAlumno, updateAlumno, deleteAlumno } from "./alumnos.controller";
import { validate } from "../../shared/middlewares/validate";
import { createAlumnoSchema, updateAlumnoSchema } from "./alumnos.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Quien ve solo sus grupos (alcance "asignados") recibe únicamente a sus alumnos: lo acota el controlador.

router.get("/", requierePermiso("socios.ver"), getAlumnos);
router.get("/:id", requierePermiso("socios.ver"), getAlumnoById);
router.post("/", requierePermiso("socios.gestionar"), validate(createAlumnoSchema), createAlumno);
router.put("/:id", requierePermiso("socios.gestionar"), validate(updateAlumnoSchema), updateAlumno);
router.delete("/:id", requierePermiso("socios.gestionar"), deleteAlumno);

export default router;
