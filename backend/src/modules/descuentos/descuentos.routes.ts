import { Router } from "express";
import {
    getTipos, crearTipo, editarTipo,
    getDescuentos, asignarDescuento, editarDescuento, desactivarDescuento, buscarSocios,
} from "./descuentos.controller";
import { validate } from "../../shared/middlewares/validate";
import { crearTipoSchema, editarTipoSchema, asignarSchema, editarAsignadoSchema, desactivarSchema } from "./descuentos.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Los descuentos son información económica de las familias: tienen permisos propios.
// Asignar un descuento es un permiso aparte del de cobrar: quien solo cobra no decide cuánto se cobra.
router.use(authenticateToken);

// IMPORTANTE: las rutas con nombre van antes de "/:id"

// ─── Tipos y reglas (el catálogo) ────────────────────
router.get("/tipos", requierePermiso("descuentos.ver"), getTipos);
router.post("/tipos", requierePermiso("cuotas.configurar"), validate(crearTipoSchema), crearTipo);
router.put("/tipos/:id", requierePermiso("cuotas.configurar"), validate(editarTipoSchema), editarTipo);

// ─── Para el formulario: a quién se le asigna ────────
router.get("/socios", requierePermiso("descuentos.ver"), buscarSocios);

// ─── Descuentos asignados ────────────────────────────
router.get("/", requierePermiso("descuentos.ver"), getDescuentos);
router.post("/", requierePermiso("descuentos.asignar"), validate(asignarSchema), asignarDescuento);
router.patch("/:id/desactivar", requierePermiso("descuentos.asignar"), validate(desactivarSchema), desactivarDescuento);
router.patch("/:id", requierePermiso("descuentos.asignar"), validate(editarAsignadoSchema), editarDescuento);

export default router;
