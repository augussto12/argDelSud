import { z } from "zod";
import { emailRequerido, textoRequerido } from "../../shared/utils/zodHelpers";
import { passwordNueva } from "../../shared/seguridad/password";

// La contraseña que carga un administrador es provisoria: el usuario la cambia en su primer ingreso
const password = passwordNueva;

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
    // Saca el bloqueo por intentos fallidos
    desbloquear: z.boolean().optional(),
    // Le quita la verificación en dos pasos (perdió el teléfono): la vuelve a configurar al entrar
    reiniciar_2fa: z.boolean().optional(),
});
