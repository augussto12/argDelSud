import { z } from "zod";
import { passwordNueva } from "../../shared/seguridad/password";

export const loginSchema = z.object({
    email: z.preprocess(
        (v) => (typeof v === "string" ? v.trim() : v),
        z.string().email("Email inválido")
    ),
    password: z.string().min(1, "La contraseña es requerida").max(200),
});

/** El código de la app (seis dígitos) o uno de recuperación ("K7QF-2MXA-5D"). */
const codigo = z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.string().min(6, "Ingresá el código").max(20, "Código inválido")
);

export const verificar2faSchema = z.object({
    desafio: z.string().min(10).max(1000),
    codigo,
});

export const cambiarPasswordSchema = z.object({
    actual: z.string().min(1, "Ingresá tu contraseña actual").max(200),
    nueva: passwordNueva,
});

export const activar2faSchema = z.object({ codigo });

/** Las acciones delicadas de "Mi cuenta" piden la contraseña de nuevo. */
export const conPasswordSchema = z.object({
    password: z.string().min(1, "Ingresá tu contraseña").max(200),
});
