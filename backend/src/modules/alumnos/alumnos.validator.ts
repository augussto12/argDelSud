import { z } from "zod";
import { dni, fechaISO, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";
import { hoyISO } from "../../shared/utils/fechas";
import { familiaNuevaSchema } from "../familias/familias.validator";

const fechaNacimiento = fechaISO("Fecha de nacimiento inválida")
    .refine((v) => v.substring(0, 10) <= hoyISO(), "La fecha de nacimiento no puede ser futura")
    .refine((v) => v.substring(0, 4) >= "1900", "Fecha de nacimiento inválida");

const familiaId = z.number().int().positive("Familia inválida");

const datosAlumno = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    apellido: textoRequerido(2, 100, "El apellido es requerido"),
    dni,
    fecha_nacimiento: fechaNacimiento,
    telefono: textoOpcional(20),
    // Dato viejo: el contacto del adulto ahora vive en la familia (se siguen aceptando)
    telefono_tutor: textoOpcional(20),
    nombre_tutor: textoOpcional(200),
    direccion: textoOpcional(300),
    notas: textoOpcional(2000),
});

/**
 * Al cargar un socio se le elige la familia (`familia_id`) o se arma una en el mismo
 * formulario (`familia_nueva`). Si no viene ninguna de las dos, el sistema le crea la suya.
 */
export const createAlumnoSchema = datosAlumno
    .extend({
        familia_id: familiaId.optional(),
        familia_nueva: familiaNuevaSchema.optional(),
    })
    .refine((v) => !(v.familia_id && v.familia_nueva), {
        message: "Elegí una familia existente o cargá una nueva, no las dos.",
        path: ["familia_id"],
    });

export const updateAlumnoSchema = datosAlumno.partial().extend({
    activo: z.boolean().optional(),
    // Cambiar de familia: sus cuotas y sus pagos quedan con el socio
    familia_id: familiaId.optional(),
});
