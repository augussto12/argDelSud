import { Router } from "express";
import {
    getTalleres, getTallerById, createTaller, updateTaller, deleteTaller,
    inscribirAlumno, desinscribirAlumno, getDias
} from "./talleres.controller";
import { validate } from "../../shared/middlewares/validate";
import { createTallerSchema, updateTallerSchema, inscribirAlumnoSchema } from "./talleres.validator";
import { authenticateToken, authorizeRole, ROLES_STAFF } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
// Solo personal del club: los usuarios del portal (rol socio) no pueden listar talleres
router.use(authorizeRole(ROLES_STAFF));

// Días (catálogo)
router.get("/dias", getDias);

// Talleres CRUD
router.get("/", getTalleres);
router.get("/:id", getTallerById);
router.post("/", authorizeRole(["superadmin", "admin"]), validate(createTallerSchema), createTaller);
router.put("/:id", authorizeRole(["superadmin", "admin"]), validate(updateTallerSchema), updateTaller);
router.delete("/:id", authorizeRole(["superadmin", "admin"]), deleteTaller);

// Inscripciones
router.post("/:id/inscribir", authorizeRole(["superadmin", "admin"]), validate(inscribirAlumnoSchema), inscribirAlumno);
router.delete("/:id/desinscribir/:alumno_id", authorizeRole(["superadmin", "admin"]), desinscribirAlumno);

export default router;
