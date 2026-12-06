import { Response } from "express";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { handleError } from "../../shared/utils/httpError";
import { actividadesValidas, aplicar, MAXIMO_DE_FILAS, revisar } from "./importacion.service";
import type { FilaCruda } from "./filas";

/**
 * Importación de socios desde la planilla del club. La planilla se lee en el navegador
 * (así el archivo no viaja ni se guarda): acá llegan las filas ya como datos.
 */

/** Las columnas de la planilla, en orden. `clave` es el nombre con el que viaja cada celda. */
export const COLUMNAS = [
    { clave: "apellido", titulo: "Apellido", obligatoria: true, ejemplo: "Gómez" },
    { clave: "nombre", titulo: "Nombre", obligatoria: true, ejemplo: "Santino" },
    { clave: "documento", titulo: "Documento", obligatoria: false, ejemplo: "50123456" },
    { clave: "nacimiento", titulo: "Fecha de nacimiento", obligatoria: true, ejemplo: "15/03/2014" },
    { clave: "actividad", titulo: "Actividad", obligatoria: false, ejemplo: "" },
    { clave: "responsable", titulo: "Responsable", obligatoria: false, ejemplo: "Laura Gómez" },
    { clave: "documento_responsable", titulo: "Documento del responsable", obligatoria: false, ejemplo: "28111222" },
    { clave: "telefono_responsable", titulo: "Teléfono del responsable", obligatoria: false, ejemplo: "2236001234" },
    { clave: "mail_responsable", titulo: "Mail del responsable", obligatoria: false, ejemplo: "laura@mail.com" },
    { clave: "domicilio", titulo: "Domicilio", obligatoria: false, ejemplo: "Av. Juan José Paso 1234" },
    { clave: "saldo_anterior", titulo: "Saldo anterior", obligatoria: false, ejemplo: "24000" },
] as const;

/** Lo que hace falta para armar la planilla modelo: las columnas y los nombres de actividad que valen. */
export const getPlantilla = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        res.json({ ok: true, data: { columnas: COLUMNAS, actividades: await actividadesValidas(), maximoDeFilas: MAXIMO_DE_FILAS } });
    } catch (err) {
        handleError(res, err, "Error armando la planilla modelo");
    }
};

/** Vista previa: qué pasaría si se importa. No toca nada. */
export const postRevisar = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { filas } = req.body as { filas: FilaCruda[] };
        res.json({ ok: true, data: await revisar(filas) });
    } catch (err) {
        handleError(res, err, "Error revisando la planilla");
    }
};

/** Importa las filas sin errores. */
export const postAplicar = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { filas } = req.body as { filas: FilaCruda[] };
        const resultado = await aplicar(filas);
        await auditLog({
            req, accion: "importar", entidad: "alumno",
            detalle: { ...resultado.resumen, fallidas: resultado.fallidas, cuotas_generadas: resultado.cuotasGeneradas },
        });
        res.json({ ok: true, data: resultado });
    } catch (err) {
        handleError(res, err, "Error importando la planilla");
    }
};
