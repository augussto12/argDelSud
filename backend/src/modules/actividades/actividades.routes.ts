import { Router } from "express";
import {
    getEstructura, crearDisciplina, editarDisciplina, crearNivel, editarNivel, crearSede, editarSede,
} from "./actividades.controller";
import { validate } from "../../shared/middlewares/validate";
import {
    crearDisciplinaSchema, editarDisciplinaSchema, crearNivelSchema, editarNivelSchema, crearSedeSchema, editarSedeSchema,
} from "./actividades.validator";
import { authenticateToken, requierePermiso } from "../../shared/middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

// Disciplinas, niveles y sedes: lo que ordena a los grupos. Los grupos van por /api/talleres.
router.get("/estructura", requierePermiso("actividades.ver"), getEstructura);

router.post("/disciplinas", requierePermiso("actividades.gestionar"), validate(crearDisciplinaSchema), crearDisciplina);
router.put("/disciplinas/:id", requierePermiso("actividades.gestionar"), validate(editarDisciplinaSchema), editarDisciplina);
router.post("/disciplinas/:id/niveles", requierePermiso("actividades.gestionar"), validate(crearNivelSchema), crearNivel);
router.put("/niveles/:id", requierePermiso("actividades.gestionar"), validate(editarNivelSchema), editarNivel);

router.post("/sedes", requierePermiso("actividades.gestionar"), validate(crearSedeSchema), crearSede);
router.put("/sedes/:id", requierePermiso("actividades.gestionar"), validate(editarSedeSchema), editarSede);

export default router;
