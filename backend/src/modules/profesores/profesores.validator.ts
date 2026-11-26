import { z } from "zod";
import { dni, emailOpcional, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

export const createProfesorSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    apellido: textoRequerido(2, 100, "El apellido es requerido"),
    dni,
    especialidad: textoOpcional(100),
    telefono: textoOpcional(20),
    email: emailOpcional,
});

export const updateProfesorSchema = createProfesorSchema.partial().extend({
    activo: z.boolean().optional(),
});
