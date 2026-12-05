import { z } from "zod";
import { textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

const idOpcional = z.preprocess(
    (v) => (v === "" ? null : v),
    z.number().int().positive().nullable().optional()
);

const nombreDisciplina = textoRequerido(2, 80, "El nombre es requerido");
const nombreNivel = textoRequerido(1, 60, "El nombre es requerido");

export const crearDisciplinaSchema = z.object({
    nombre: nombreDisciplina,
    cuenta_id: idOpcional,
    centro_id: idOpcional,
    // Niveles para crear en el mismo paso, en el orden en que se quieren ver
    niveles: z.array(nombreNivel).max(20, "Demasiados niveles")
        .refine((lista) => new Set(lista.map((n) => n.toLowerCase())).size === lista.length, { message: "Hay niveles repetidos" })
        .optional(),
});

export const editarDisciplinaSchema = z.object({
    nombre: nombreDisciplina.optional(),
    cuenta_id: idOpcional,
    centro_id: idOpcional,
    activo: z.boolean().optional(),
});

export const crearNivelSchema = z.object({
    nombre: nombreNivel,
    orden: z.number().int().min(0).max(999).optional(),
});

export const editarNivelSchema = z.object({
    nombre: nombreNivel.optional(),
    orden: z.number().int().min(0).max(999).optional(),
    activo: z.boolean().optional(),
});

export const crearSedeSchema = z.object({
    nombre: textoRequerido(2, 80, "El nombre es requerido"),
    direccion: textoOpcional(200),
});

export const editarSedeSchema = z.object({
    nombre: textoRequerido(2, 80, "El nombre es requerido").optional(),
    direccion: textoOpcional(200),
    activo: z.boolean().optional(),
});
