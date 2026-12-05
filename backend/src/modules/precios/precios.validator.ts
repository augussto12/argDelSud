import { z } from "zod";

const monto = z.number().min(0, "El precio no puede ser negativo").max(99_999_999, "Importe demasiado grande")
    .transform((v) => Math.round(v * 100) / 100);

/** "2027-03" o "2027-03-01": un precio rige desde el día 1 de ese mes. */
const mesDeVigencia = z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Indicá desde qué mes rige");

const id = z.number().int().positive();

export const crearPrecioSchema = z
    .object({
        concepto: z.enum(["social", "actividad"], { error: "Concepto inválido" }),
        disciplina_id: id.optional(),
        nivel_id: id.optional(),
        taller_id: id.optional(),
        monto,
        vigente_desde: mesDeVigencia,
        // Solo al cambiar la cuota social: lo que sube la social baja en cada actividad
        mantener_precio_publico: z.boolean().optional(),
    })
    .refine((p) => {
        const destinos = [p.disciplina_id, p.nivel_id, p.taller_id].filter((v) => v !== undefined).length;
        return p.concepto === "social" ? destinos === 0 : destinos === 1;
    }, { message: "Un precio de actividad es de una disciplina, de un nivel o de un grupo (uno solo)" });

export const aumentoSchema = z.object({
    porcentaje: z.number().min(-90, "El porcentaje va de -90 a 500").max(500, "El porcentaje va de -90 a 500")
        .refine((v) => v !== 0, { message: "Indicá el porcentaje de aumento" }),
    vigente_desde: mesDeVigencia,
    redondeo: z.union([z.literal(1), z.literal(10), z.literal(50), z.literal(100), z.literal(500), z.literal(1000)], { error: "Redondeo inválido" }).optional(),
    incluir_social: z.boolean().default(true),
    // Opcional: aumentar solo los precios de una disciplina
    disciplina_id: id.optional(),
    // false = solo muestra el antes y el después; true = los carga
    aplicar: z.boolean().default(false),
});
