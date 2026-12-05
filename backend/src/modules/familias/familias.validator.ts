import { z } from "zod";
import { emailOpcional, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

/** Teléfono opcional: se guardan solo los dígitos ("223 600-1234" → "2236001234"; "" → null). */
const telefonoOpcional = z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\D/g, "") || null : v),
    z.string().min(6, "El teléfono es demasiado corto").max(20, "El teléfono es demasiado largo").nullable().optional()
);

/** DNI opcional: 7 a 9 dígitos, sin puntos ("" → null). */
const dniOpcional = z.preprocess(
    (v) => (typeof v === "string" ? v.trim() || null : v),
    z.string().regex(/^\d{7,9}$/, "El DNI debe tener entre 7 y 9 dígitos, sin puntos").nullable().optional()
);

export const responsableSchema = z.object({
    nombre: textoRequerido(2, 200, "El nombre del responsable es requerido"),
    dni: dniOpcional,
    telefono: telefonoOpcional,
    email: emailOpcional,
    parentesco: textoOpcional(40),
    es_titular: z.boolean().optional(),
});

export const editarResponsableSchema = responsableSchema.partial().extend({
    activo: z.boolean().optional(),
});

export const crearFamiliaSchema = z.object({
    nombre: textoRequerido(2, 120, "El nombre de la familia es requerido"),
    direccion: textoOpcional(300),
    notas: textoOpcional(2000),
    responsables: z.array(responsableSchema).max(6, "Demasiados responsables").optional(),
});

export const editarFamiliaSchema = z.object({
    nombre: textoRequerido(2, 120, "El nombre de la familia es requerido").optional(),
    direccion: textoOpcional(300),
    notas: textoOpcional(2000),
    activo: z.boolean().optional(),
});

/** Familia que se arma en el mismo formulario del alta de un socio. */
export const familiaNuevaSchema = z.object({
    nombre: textoOpcional(120),
    direccion: textoOpcional(300),
    responsable: responsableSchema.optional(),
});
