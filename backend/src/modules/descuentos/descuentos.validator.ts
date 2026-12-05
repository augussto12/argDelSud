import { z } from "zod";
import { fechaISO, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

const porcentaje = z.number().min(0, "El porcentaje va de 0 a 100").max(100, "El porcentaje va de 0 a 100");
const porcentajeDeBeca = z.number().min(1, "El descuento mínimo es 1 %").max(100, "El descuento máximo es 100 %");
const montoFijo = z.number().min(0, "El monto no puede ser negativo").max(99_999_999, "Importe demasiado grande")
    .transform((v) => Math.round(v * 100) / 100);
const id = z.number().int().positive();

// ─── Tipos ───────────────────────────────────────────────────

export const crearTipoSchema = z.object({
    nombre: textoRequerido(2, 80, "El nombre es requerido"),
    // Las dos reglas automáticas ya vienen con el sistema: acá se crean condiciones y becas
    clase: z.enum(["condicion", "beca"], { error: "Clase inválida" }),
    porcentaje: porcentaje.nullable().optional(),
    alcanza_social: z.boolean().optional(),
});

export const editarTipoSchema = z.object({
    nombre: textoRequerido(2, 80, "El nombre es requerido").optional(),
    porcentaje: porcentaje.nullable().optional(),
    alcanza_social: z.boolean().optional(),
    activo: z.boolean().optional(),
    // Solo en las reglas: otro porcentaje desde cierta posición (tercer hermano en adelante)
    escalas: z
        .array(z.object({
            posicion_desde: z.number().int().min(3, "Las escalas arrancan en el tercero").max(20),
            porcentaje,
        }))
        .max(10)
        .refine((lista) => new Set(lista.map((e) => e.posicion_desde)).size === lista.length, { message: "Hay posiciones repetidas" })
        .optional(),
});

// ─── Asignados ───────────────────────────────────────────────

export const asignarSchema = z
    .object({
        tipo_descuento_id: id,
        familia_id: id.optional(),
        alumno_id: id.optional(),
        inscripcion_id: id.optional(),
        porcentaje: porcentajeDeBeca.nullable().optional(),
        monto_fijo: montoFijo.nullable().optional(),
        motivo: textoOpcional(500),
        fecha_inicio: fechaISO("Fecha de inicio inválida"),
        // Obligatoria: sin fecha de fin un descuento queda para siempre
        fecha_fin: fechaISO("Indicá hasta cuándo rige"),
        aplicar_cuota_actual: z.boolean().optional(),
    })
    .refine((d) => [d.familia_id, d.alumno_id, d.inscripcion_id].filter((v) => v !== undefined).length === 1, {
        message: "Elegí a quién se le asigna: una familia, un socio o una actividad (uno solo)",
    })
    .refine((d) => d.fecha_fin.substring(0, 10) >= d.fecha_inicio.substring(0, 10), {
        message: "La fecha de fin no puede ser anterior a la de inicio",
        path: ["fecha_fin"],
    });

// En la edición las fechas pueden venir de a una; la coherencia se valida en el controller
export const editarAsignadoSchema = z.object({
    porcentaje: porcentajeDeBeca.nullable().optional(),
    monto_fijo: montoFijo.nullable().optional(),
    motivo: textoOpcional(500),
    fecha_inicio: fechaISO("Fecha de inicio inválida").optional(),
    fecha_fin: fechaISO("Fecha de fin inválida").optional(),
    aplicar_cuota_actual: z.boolean().optional(),
});

export const desactivarSchema = z.object({
    aplicar_cuota_actual: z.boolean().optional(),
});
