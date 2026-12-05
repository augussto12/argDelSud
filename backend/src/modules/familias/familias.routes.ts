import { Router } from "express";
import {
    getFamilias, getSugerencias, getFamiliaById, crearFamilia, editarFamilia,
    agregarResponsable, editarResponsable,
} from "./familias.controller";
import { validate } from "../../shared/middlewares/validate";
import { crearFamiliaSchema, editarFamiliaSchema, responsableSchema, editarResponsableSchema } from "./familias.validator";
import { authenticateToken, requiereAlcanceTodo, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Las familias tienen teléfonos, domicilios y deuda: no son para quien ve solo sus grupos.
router.use(requiereAlcanceTodo);

router.get("/", requierePermiso("socios.ver"), getFamilias);
router.get("/sugerir", requierePermiso("socios.ver"), getSugerencias);
router.get("/:id", requierePermiso("socios.ver"), getFamiliaById);

// No hay DELETE: una familia o un responsable se dan de baja con activo = false.
router.post("/", requierePermiso("socios.gestionar"), validate(crearFamiliaSchema), crearFamilia);
router.put("/:id", requierePermiso("socios.gestionar"), validate(editarFamiliaSchema), editarFamilia);
router.post("/:id/responsables", requierePermiso("socios.gestionar"), validate(responsableSchema), agregarResponsable);
router.put("/:id/responsables/:responsableId", requierePermiso("socios.gestionar"), validate(editarResponsableSchema), editarResponsable);

export default router;
