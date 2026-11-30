import { Router } from "express";
import { getBecas, createBeca, updateBeca, desactivarBeca, getInscripcionesActivas } from "./becas.controller";
import { validate } from "../../shared/middlewares/validate";
import { createBecaSchema, updateBecaSchema } from "./becas.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Las becas son información económica de las familias: tienen permisos propios
router.use(authenticateToken);

// Helper: inscripciones activas para el form
router.get("/inscripciones", requierePermiso("descuentos.ver"), getInscripcionesActivas);

router.get("/", requierePermiso("descuentos.ver"), getBecas);
router.post("/", requierePermiso("descuentos.asignar"), validate(createBecaSchema), createBeca);
router.patch("/:id/desactivar", requierePermiso("descuentos.asignar"), desactivarBeca);
router.patch("/:id", requierePermiso("descuentos.asignar"), validate(updateBecaSchema), updateBeca);

export default router;
