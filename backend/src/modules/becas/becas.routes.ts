import { Router } from "express";
import { getBecas, createBeca, updateBeca, desactivarBeca, getInscripcionesActivas } from "./becas.controller";
import { validate } from "../../shared/middlewares/validate";
import { createBecaSchema, updateBecaSchema } from "./becas.validator";
import { authenticateToken, authorizeRole, ROLES_ADMIN } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Las becas son información económica de las familias: solo administración
router.use(authenticateToken);
router.use(authorizeRole(ROLES_ADMIN));

// Helper: inscripciones activas para el form
router.get("/inscripciones", getInscripcionesActivas);

router.get("/", getBecas);
router.post("/", validate(createBecaSchema), createBeca);
router.patch("/:id/desactivar", desactivarBeca);
router.patch("/:id", validate(updateBecaSchema), updateBeca);

export default router;
