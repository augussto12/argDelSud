import { z } from "zod";
import { emailRequerido, textoRequerido } from "../../shared/utils/zodHelpers";

const password = z.string().min(6, "La contraseña debe tener al menos 6 caracteres").max(100);

export const createUsuarioSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    email: emailRequerido,
    password,
    rol_id: z.number().int().positive("Rol requerido"),
});

export const updateUsuarioSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido").optional(),
    email: emailRequerido.optional(),
    password: password.optional(),
    rol_id: z.number().int().positive("Rol requerido").optional(),
    activo: z.boolean().optional(),
});
