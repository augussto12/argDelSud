import { Router } from "express";
import { getProfesores, getProfesorById, createProfesor, updateProfesor, deleteProfesor } from "./profesores.controller";
import { validate } from "../../shared/middlewares/validate";
import { createProfesorSchema, updateProfesorSchema } from "./profesores.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Un profesor trabaja con sus cursos (/api/mis-cursos): no necesita el legajo de sus colegas.

router.get("/", requierePermiso("personal.ver"), getProfesores);
router.get("/:id", requierePermiso("personal.ver"), getProfesorById);
router.post("/", requierePermiso("personal.gestionar"), validate(createProfesorSchema), createProfesor);
router.put("/:id", requierePermiso("personal.gestionar"), validate(updateProfesorSchema), updateProfesor);
router.delete("/:id", requierePermiso("personal.gestionar"), deleteProfesor);

export default router;
