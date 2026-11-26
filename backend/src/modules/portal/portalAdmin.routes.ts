import { Router } from "express";
import {
    getAccesos, crearAcceso, editarAcceso,
    getNovedadesAdmin, crearNovedad, editarNovedad,
} from "./portalAdmin.controller";
import { validate } from "../../shared/middlewares/validate";
import { crearAccesoSchema, editarAccesoSchema, crearNovedadSchema, editarNovedadSchema } from "./portalAdmin.validator";
import { authenticateToken, authorizeRole, ROLES_ADMIN } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
router.use(authorizeRole(ROLES_ADMIN));

// Accesos de familias al portal. No hay DELETE: un acceso se desactiva (activo = false).
router.get("/accesos", getAccesos);
router.post("/accesos", validate(crearAccesoSchema), crearAcceso);
router.put("/accesos/:id", validate(editarAccesoSchema), editarAcceso);

// Novedades. No hay DELETE: una novedad se despublica (activo = false).
router.get("/novedades", getNovedadesAdmin);
router.post("/novedades", validate(crearNovedadSchema), crearNovedad);
router.put("/novedades/:id", validate(editarNovedadSchema), editarNovedad);

export default router;
