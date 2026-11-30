import { Router } from "express";
import { getCatalogo, getRoles, crearRol, editarRol } from "./roles.controller";
import { validate } from "../../shared/middlewares/validate";
import { crearRolSchema, editarRolSchema } from "./roles.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Pantalla "Roles y permisos". Por defecto solo la usa superadmin.
router.use(authenticateToken);
router.use(requierePermiso("roles.gestionar"));

router.get("/catalogo", getCatalogo);
router.get("/", getRoles);
router.post("/", validate(crearRolSchema), crearRol);
// No hay DELETE: un rol se da de baja con { activo: false } y se reactiva con { activo: true }
router.put("/:id", validate(editarRolSchema), editarRol);

export default router;
