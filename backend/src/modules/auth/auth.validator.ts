import { z } from "zod";

export const loginSchema = z.object({
    email: z.preprocess(
        (v) => (typeof v === "string" ? v.trim() : v),
        z.string().email("Email inválido")
    ),
    password: z.string().min(1, "La contraseña es requerida").max(200),
});
