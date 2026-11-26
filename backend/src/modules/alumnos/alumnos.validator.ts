import { z } from "zod";
import { dni, fechaISO, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";
import { hoyISO } from "../../shared/utils/fechas";

const fechaNacimiento = fechaISO("Fecha de nacimiento inválida")
    .refine((v) => v.substring(0, 10) <= hoyISO(), "La fecha de nacimiento no puede ser futura")
    .refine((v) => v.substring(0, 4) >= "1900", "Fecha de nacimiento inválida");

export const createAlumnoSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    apellido: textoRequerido(2, 100, "El apellido es requerido"),
    dni,
    fecha_nacimiento: fechaNacimiento,
    telefono: textoOpcional(20),
    telefono_tutor: textoOpcional(20),
    nombre_tutor: textoOpcional(200),
    direccion: textoOpcional(300),
    notas: textoOpcional(2000),
});

export const updateAlumnoSchema = createAlumnoSchema.partial().extend({
    activo: z.boolean().optional(),
});
