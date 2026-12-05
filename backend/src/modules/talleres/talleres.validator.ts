import { z } from "zod";
import { fechaISO, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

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
    .min(1, "El grupo debe tener al menos un día")
    .refine((dias) => new Set(dias.map((d) => d.dia_id)).size === dias.length, {
        message: "No se puede repetir el mismo día de la semana",
    });

/** Un id opcional: los formularios mandan "" o null cuando no se eligió nada. */
const idOpcional = z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.number().int().positive().nullable()
);

const anioDeNacimiento = z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.number().int().min(1930, "Año de nacimiento inválido").max(2100, "Año de nacimiento inválido").nullable()
);

/** Fecha opcional: "" o null = sin fecha de fin (el grupo sigue año tras año). */
const fechaOpcional = z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    fechaISO("Fecha de fin inválida").nullable()
);

/** Precio propio del grupo. null = no tiene: usa el de su nivel o el de su disciplina. */
const precio = z.number().min(0, "El precio no puede ser negativo").max(99_999_999, "Importe demasiado grande")
    .transform((v) => Math.round(v * 100) / 100).nullable();

const camposTaller = {
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    cupo_maximo: z.number().int("El cupo debe ser un número entero").positive("El cupo debe ser mayor a 0").max(10000),
    profesor_id: z.number().int().positive("Seleccioná un profesor"),
    fecha_inicio: fechaISO("Fecha de inicio inválida"),
    fecha_fin: fechaOpcional,
    disciplina_id: idOpcional,
    nivel_id: idOpcional,
    anio_desde: anioDeNacimiento,
    anio_hasta: anioDeNacimiento,
    sufijo: textoOpcional(30),
    sede_id: idOpcional,
    complementario: z.boolean(),
    precio,
    // Nombres anteriores: se siguen aceptando. "precio_mensual" equivale a "precio";
    // "categoria" era un texto libre que ya no se usa.
    precio_mensual: precio,
    categoria: z.string().max(50),
};

const categoriaCoherente = (t: { anio_desde?: number | null; anio_hasta?: number | null }) =>
    t.anio_desde == null || t.anio_hasta == null || t.anio_hasta >= t.anio_desde;

export const createTallerSchema = z
    .object({
        nombre: camposTaller.nombre,
        cupo_maximo: camposTaller.cupo_maximo.default(30),
        profesor_id: camposTaller.profesor_id,
        fecha_inicio: camposTaller.fecha_inicio,
        fecha_fin: camposTaller.fecha_fin.optional(),
        disciplina_id: camposTaller.disciplina_id.optional(),
        nivel_id: camposTaller.nivel_id.optional(),
        anio_desde: camposTaller.anio_desde.optional(),
        anio_hasta: camposTaller.anio_hasta.optional(),
        sufijo: camposTaller.sufijo,
        sede_id: camposTaller.sede_id.optional(),
        complementario: camposTaller.complementario.optional(),
        precio: camposTaller.precio.optional(),
        precio_mensual: camposTaller.precio_mensual.optional(),
        categoria: camposTaller.categoria.optional(),
        dias: diasSchema,
    })
    .refine((t) => !t.fecha_fin || t.fecha_fin.substring(0, 10) >= t.fecha_inicio.substring(0, 10), {
        message: "La fecha de fin no puede ser anterior a la de inicio",
        path: ["fecha_fin"],
    })
    .refine(categoriaCoherente, { message: "El año «hasta» no puede ser anterior al año «desde»", path: ["anio_hasta"] });

// En la edición todo es opcional; la coherencia entre fechas se valida en el controller
// contra los valores ya guardados (puede venir solo una de las dos).
export const updateTallerSchema = z
    .object({
        nombre: camposTaller.nombre.optional(),
        cupo_maximo: camposTaller.cupo_maximo.optional(),
        profesor_id: camposTaller.profesor_id.optional(),
        fecha_inicio: camposTaller.fecha_inicio.optional(),
        fecha_fin: camposTaller.fecha_fin.optional(),
        disciplina_id: camposTaller.disciplina_id.optional(),
        nivel_id: camposTaller.nivel_id.optional(),
        anio_desde: camposTaller.anio_desde.optional(),
        anio_hasta: camposTaller.anio_hasta.optional(),
        sufijo: camposTaller.sufijo,
        sede_id: camposTaller.sede_id.optional(),
        complementario: camposTaller.complementario.optional(),
        precio: camposTaller.precio.optional(),
        precio_mensual: camposTaller.precio_mensual.optional(),
        categoria: camposTaller.categoria.optional(),
        activo: z.boolean().optional(),
        dias: diasSchema.optional(),
    })
    .refine(categoriaCoherente, { message: "El año «hasta» no puede ser anterior al año «desde»", path: ["anio_hasta"] });

export const inscribirAlumnoSchema = z.object({
    alumno_id: z.number().int().positive("Alumno requerido"),
});
