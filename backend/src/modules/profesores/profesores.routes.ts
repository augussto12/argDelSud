import { Router } from "express";
import { getProfesores, getProfesorById, createProfesor, updateProfesor, deleteProfesor } from "./profesores.controller";
import { validate } from "../../shared/middlewares/validate";
import { createProfesorSchema, updateProfesorSchema } from "./profesores.validator";
import { authenticateToken, authorizeRole, ROLES_ADMIN } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
// Solo administración: un profesor trabaja con sus cursos (/api/mis-cursos), no necesita
// el legajo de sus colegas. Los socios del portal tampoco entran acá.
router.use(authorizeRole(ROLES_ADMIN));

router.get("/", getProfesores);
router.get("/:id", getProfesorById);
router.post("/", validate(createProfesorSchema), createProfesor);
router.put("/:id", validate(updateProfesorSchema), updateProfesor);
router.delete("/:id", deleteProfesor);

export default router;
