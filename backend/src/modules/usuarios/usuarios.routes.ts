import { Router } from "express";
import { getUsuarios, getUsuarioById, createUsuario, updateUsuario, deleteUsuario, getRoles } from "./usuarios.controller";
import { validate } from "../../shared/middlewares/validate";
import { createUsuarioSchema, updateUsuarioSchema } from "./usuarios.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Roles
router.get("/roles", requierePermiso("usuarios.ver"), getRoles);

// Usuarios CRUD
router.get("/", requierePermiso("usuarios.ver"), getUsuarios);
router.get("/:id", requierePermiso("usuarios.ver"), getUsuarioById);
router.post("/", requierePermiso("usuarios.gestionar"), validate(createUsuarioSchema), createUsuario);
router.put("/:id", requierePermiso("usuarios.gestionar"), validate(updateUsuarioSchema), updateUsuario);
router.delete("/:id", requierePermiso("usuarios.gestionar"), deleteUsuario);

export default router;
