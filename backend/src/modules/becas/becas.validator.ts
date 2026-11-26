import { z } from "zod";
import { fechaISO, textoOpcional } from "../../shared/utils/zodHelpers";

const porcentaje = z.number().min(1, "El descuento mínimo es 1%").max(100, "El descuento máximo es 100%");

export const createBecaSchema = z
    .object({
        inscripcion_id: z.number().int().positive("Inscripción requerida"),
        porcentaje_descuento: porcentaje,
        motivo: textoOpcional(500),
        fecha_inicio: fechaISO("Fecha de inicio inválida"),
        fecha_fin: fechaISO("Fecha de fin inválida"),
        // Sin este campo declarado, Zod lo descartaba y la opción "aplicar a la cuota actual" nunca llegaba al controller
        aplicar_cuota_actual: z.boolean().optional(),
    })
    .refine((b) => b.fecha_fin.substring(0, 10) >= b.fecha_inicio.substring(0, 10), {
        message: "La fecha de fin no puede ser anterior a la de inicio",
        path: ["fecha_fin"],
    });

// En la edición las fechas pueden venir de a una; la coherencia se valida en el controller
export const updateBecaSchema = z.object({
    porcentaje_descuento: porcentaje.optional(),
    motivo: textoOpcional(500),
    fecha_inicio: fechaISO("Fecha de inicio inválida").optional(),
    fecha_fin: fechaISO("Fecha de fin inválida").optional(),
    aplicar_cuota_actual: z.boolean().optional(),
});
