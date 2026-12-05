import { Router } from "express";
import { getPrecios, crearPrecio, aumentarPrecios, getHistorial, anularPrecio } from "./precios.controller";
import { validate } from "../../shared/middlewares/validate";
import { crearPrecioSchema, aumentoSchema } from "./precios.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Ver la tabla de precios es parte de ver cuotas; cambiarla es un permiso aparte.
router.get("/", requierePermiso("cuotas.ver"), getPrecios);
router.get("/historial", requierePermiso("cuotas.ver"), getHistorial);
router.post("/", requierePermiso("cuotas.configurar"), validate(crearPrecioSchema), crearPrecio);
router.post("/aumento", requierePermiso("cuotas.configurar"), validate(aumentoSchema), aumentarPrecios);
router.patch("/:id/anular", requierePermiso("cuotas.configurar"), anularPrecio);

export default router;
