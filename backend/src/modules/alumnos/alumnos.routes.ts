import { Router } from "express";
import { getAlumnos, getAlumnoById, createAlumno, updateAlumno, deleteAlumno } from "./alumnos.controller";
import { validate } from "../../shared/middlewares/validate";
import { createAlumnoSchema, updateAlumnoSchema } from "./alumnos.validator";
import { authenticateToken, authorizeRole, ROLES_STAFF } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
// Solo personal del club: los usuarios del portal (rol socio) no pueden listar alumnos
router.use(authorizeRole(ROLES_STAFF));

router.get("/", getAlumnos);
router.get("/:id", getAlumnoById);
router.post("/", authorizeRole(["superadmin", "admin"]), validate(createAlumnoSchema), createAlumno);
router.put("/:id", authorizeRole(["superadmin", "admin"]), validate(updateAlumnoSchema), updateAlumno);
router.delete("/:id", authorizeRole(["superadmin", "admin"]), deleteAlumno);

export default router;
