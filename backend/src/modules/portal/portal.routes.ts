import { Router } from "express";
import { getResumen, getCuotasDeAlumno, getAsistenciaDeAlumno, getNovedades, verificarCarnet } from "./portal.controller";
import { authenticateToken, authorizeRole, ROL_SOCIO } from "../../shared/middlewares/authMiddleware";

const router = Router();

// Pública: la abre quien escanea el QR del carnet (un comercio adherido, la portería)
router.get("/verificar/:token", verificarCarnet);

// Todo lo demás es solo para usuarios del portal, y cada uno ve únicamente a sus alumnos
router.use(authenticateToken);
router.use(authorizeRole([ROL_SOCIO]));

router.get("/resumen", getResumen);
router.get("/novedades", getNovedades);
router.get("/alumnos/:id/cuotas", getCuotasDeAlumno);
router.get("/alumnos/:id/asistencia", getAsistenciaDeAlumno);

export default router;
