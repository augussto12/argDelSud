import { z } from "zod";
import { parseFecha } from "./fechas";

/**
 * Texto opcional: recorta espacios y convierte "" en null.
 * Los formularios mandan "" cuando un campo opcional queda vacío; sin esto se
 * guardaban strings vacíos (o fallaba la validación de email).
 */
export const textoOpcional = (max: number) =>
    z.preprocess(
        (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v),
        z.string().max(max, `Máximo ${max} caracteres`).nullable().optional()
    );

/** Email opcional ("" → null), normalizado a minúsculas. */
export const emailOpcional = z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim().toLowerCase()) : v),
    z.string().email("Email inválido").max(100).nullable().optional()
);

/** Email obligatorio, normalizado a minúsculas. */
export const emailRequerido = z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
    z.string().email("Email inválido").max(100)
);

/** Texto obligatorio recortado. */
export const textoRequerido = (min: number, max: number, mensaje: string) =>
    z.preprocess(
        (v) => (typeof v === "string" ? v.trim() : v),
        z.string().min(min, mensaje).max(max, `Máximo ${max} caracteres`)
    );

/** Fecha "YYYY-MM-DD" real (rechaza 2026-02-31 y strings que Date.parse acepta por accidente). */
export const fechaISO = (mensaje = "Fecha inválida") =>
    z.string().refine((v) => parseFecha(v) !== null, mensaje);

/** DNI: solo dígitos, 7 a 9. */
export const dni = z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.string().regex(/^\d{7,9}$/, "El DNI debe tener entre 7 y 9 dígitos, sin puntos")
);

/** Importe en pesos con hasta 2 decimales. */
export const importe = (mensaje = "El importe debe ser mayor a 0") =>
    z.number().positive(mensaje).max(99_999_999, "Importe demasiado grande")
        .transform((v) => Math.round(v * 100) / 100);
