import { Router } from "express";
import {
    getAccesos, crearAcceso, editarAcceso,
    getNovedadesAdmin, crearNovedad, editarNovedad,
} from "./portalAdmin.controller";
import { validate } from "../../shared/middlewares/validate";
import { crearAccesoSchema, editarAccesoSchema, crearNovedadSchema, editarNovedadSchema } from "./portalAdmin.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Accesos de familias al portal. No hay DELETE: un acceso se desactiva (activo = false).
router.get("/accesos", requierePermiso("portal.accesos"), getAccesos);
router.post("/accesos", requierePermiso("portal.accesos"), validate(crearAccesoSchema), crearAcceso);
router.put("/accesos/:id", requierePermiso("portal.accesos"), validate(editarAccesoSchema), editarAcceso);

// Novedades. No hay DELETE: una novedad se despublica (activo = false).
router.get("/novedades", requierePermiso("novedades.publicar"), getNovedadesAdmin);
router.post("/novedades", requierePermiso("novedades.publicar"), validate(crearNovedadSchema), crearNovedad);
router.put("/novedades/:id", requierePermiso("novedades.publicar"), validate(editarNovedadSchema), editarNovedad);

export default router;
