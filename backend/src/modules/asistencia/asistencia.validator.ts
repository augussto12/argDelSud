import { z } from "zod";
import { fechaISO } from "../../shared/utils/zodHelpers";
import { hoyISO } from "../../shared/utils/fechas";

const asistenciaEntrySchema = z.object({
    alumno_id: z.number().int().positive(),
    presente: z.boolean(),
});

export const registrarAsistenciaSchema = z.object({
    taller_id: z.number().int().positive("Taller requerido"),
    fecha: fechaISO("Fecha inválida").refine(
        (v) => v.substring(0, 10) <= hoyISO(),
        "No se puede registrar asistencia de una fecha futura"
    ),
    asistencias: z
        .array(asistenciaEntrySchema)
        .min(1, "Debe tener al menos un registro")
        .max(1000)
        .refine((lista) => new Set(lista.map((a) => a.alumno_id)).size === lista.length, {
            message: "Hay alumnos repetidos en la lista",
        }),
});
