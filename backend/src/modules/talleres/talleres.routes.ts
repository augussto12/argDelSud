import { Router } from "express";
import {
    getTalleres, getTallerById, createTaller, updateTaller, deleteTaller,
    inscribirAlumno, desinscribirAlumno, getDias
} from "./talleres.controller";
import { validate } from "../../shared/middlewares/validate";
import { createTallerSchema, updateTallerSchema, inscribirAlumnoSchema } from "./talleres.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Quien ve solo sus grupos (alcance "asignados") recibe únicamente sus talleres: lo acota el controlador.

// Días (catálogo)
router.get("/dias", requierePermiso("actividades.ver"), getDias);

// Talleres CRUD
router.get("/", requierePermiso("actividades.ver"), getTalleres);
router.get("/:id", requierePermiso("actividades.ver"), getTallerById);
router.post("/", requierePermiso("actividades.gestionar"), validate(createTallerSchema), createTaller);
router.put("/:id", requierePermiso("actividades.gestionar"), validate(updateTallerSchema), updateTaller);
router.delete("/:id", requierePermiso("actividades.gestionar"), deleteTaller);

// Inscripciones
router.post("/:id/inscribir", requierePermiso("actividades.inscribir"), validate(inscribirAlumnoSchema), inscribirAlumno);
router.delete("/:id/desinscribir/:alumno_id", requierePermiso("actividades.inscribir"), desinscribirAlumno);

export default router;
