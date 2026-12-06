import { Router } from "express";
import { z } from "zod";
import { getPlantilla, postAplicar, postRevisar } from "./importacion.controller";
import { MAXIMO_DE_FILAS } from "./importacion.service";
import { validate } from "../../shared/middlewares/validate";
import { authenticateToken, requiereAlcanceTodo, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Cada celda llega como texto, número o vacía: lo que significa lo decide la lectura de la fila
const celda = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
const planillaSchema = z.object({
    filas: z.array(z.record(z.string().max(40), celda))
        .min(1, "La planilla no tiene filas")
        .max(MAXIMO_DE_FILAS, `La planilla tiene más de ${MAXIMO_DE_FILAS} filas: partila en dos`),
});

router.use(authenticateToken);
// La importación arma familias: no es para quien ve solo sus grupos
router.use(requiereAlcanceTodo);

router.get("/socios/plantilla", requierePermiso("socios.importar"), getPlantilla);
router.post("/socios/revisar", requierePermiso("socios.importar"), validate(planillaSchema), postRevisar);
router.post("/socios/aplicar", requierePermiso("socios.importar"), validate(planillaSchema), postAplicar);

export default router;
