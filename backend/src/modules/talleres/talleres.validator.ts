import { z } from "zod";
import { fechaISO, importe, textoRequerido } from "../../shared/utils/zodHelpers";

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const tallerDiaSchema = z
    .object({
        dia_id: z.number().int().positive(),
        hora_inicio: z.string().regex(HORA, "Hora de inicio inválida (formato HH:MM)"),
        hora_fin: z.string().regex(HORA, "Hora de fin inválida (formato HH:MM)"),
    })
    .refine((d) => d.hora_fin > d.hora_inicio, {
        message: "La hora de fin debe ser posterior a la de inicio",
        path: ["hora_fin"],
    });

const diasSchema = z
    .array(tallerDiaSchema)
    .min(1, "El taller debe tener al menos un día")
    .refine((dias) => new Set(dias.map((d) => d.dia_id)).size === dias.length, {
        message: "No se puede repetir el mismo día de la semana",
    });

const camposTaller = {
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    categoria: textoRequerido(2, 50, "La categoría es requerida"),
    precio_mensual: importe("El precio debe ser mayor a 0"),
    cupo_maximo: z.number().int("El cupo debe ser un número entero").positive("El cupo debe ser mayor a 0").max(10000),
    profesor_id: z.number().int().positive("Seleccioná un profesor"),
    fecha_inicio: fechaISO("Fecha de inicio inválida"),
    fecha_fin: fechaISO("Fecha de fin inválida"),
};

export const createTallerSchema = z
    .object({
        ...camposTaller,
        cupo_maximo: camposTaller.cupo_maximo.default(30),
        dias: diasSchema,
    })
    .refine((t) => t.fecha_fin.substring(0, 10) >= t.fecha_inicio.substring(0, 10), {
        message: "La fecha de fin no puede ser anterior a la de inicio",
        path: ["fecha_fin"],
    });

// En la edición todo es opcional; la coherencia entre fechas se valida en el controller
// contra los valores ya guardados (puede venir solo una de las dos).
export const updateTallerSchema = z.object({
    nombre: camposTaller.nombre.optional(),
    categoria: camposTaller.categoria.optional(),
    precio_mensual: camposTaller.precio_mensual.optional(),
    cupo_maximo: camposTaller.cupo_maximo.optional(),
    profesor_id: camposTaller.profesor_id.optional(),
    fecha_inicio: camposTaller.fecha_inicio.optional(),
    fecha_fin: camposTaller.fecha_fin.optional(),
    activo: z.boolean().optional(),
    dias: diasSchema.optional(),
});

export const inscribirAlumnoSchema = z.object({
    alumno_id: z.number().int().positive("Alumno requerido"),
});
