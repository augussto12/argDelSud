import { Response, Router } from "express";
import { exportarTodo } from "./datos.service";
import { AuthRequest, authenticateToken, requiereAlcanceTodo, requierePermiso } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { handleError } from "../../shared/utils/httpError";

const router = Router();

router.use(authenticateToken);
// Es el padrón entero y toda la plata: no es para quien ve solo sus grupos
router.use(requiereAlcanceTodo);

/** Todos los datos del club, para bajarlos en una planilla. Cada descarga queda en la auditoría. */
router.get("/exportar", requierePermiso("datos.exportar"), async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const datos = await exportarTodo();
        await auditLog({
            req, accion: "exportar", entidad: "datos",
            detalle: { hojas: Object.fromEntries(datos.hojas.map((h) => [h.nombre, h.filas.length])) },
        });
        res.json({ ok: true, data: datos });
    } catch (err) {
        handleError(res, err, "No se pudieron preparar los datos");
    }
});

export default router;
