import { z } from "zod";
import { emailRequerido, textoRequerido } from "../../shared/utils/zodHelpers";

const password = z.string().min(6, "La contraseña debe tener al menos 6 caracteres").max(100);

const alumnoIds = z
    .array(z.number().int().positive())
    .min(1, "Vinculá al menos un alumno")
    .max(20, "Demasiados alumnos para un mismo acceso")
    .refine((ids) => new Set(ids).size === ids.length, { message: "Hay alumnos repetidos" });

export const crearAccesoSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    email: emailRequerido,
    password,
    alumno_ids: alumnoIds,
});

export const editarAccesoSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido").optional(),
    email: emailRequerido.optional(),
    password: password.optional(),
    alumno_ids: alumnoIds.optional(),
    activo: z.boolean().optional(),
});

export const crearNovedadSchema = z.object({
    titulo: textoRequerido(3, 150, "El título es requerido"),
    contenido: textoRequerido(3, 5000, "El contenido es requerido"),
});

export const editarNovedadSchema = z.object({
    titulo: textoRequerido(3, 150, "El título es requerido").optional(),
    contenido: textoRequerido(3, 5000, "El contenido es requerido").optional(),
    activo: z.boolean().optional(),
});
