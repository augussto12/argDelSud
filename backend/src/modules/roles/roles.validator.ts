import { z } from "zod";
import { textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

const alcance = z.enum(["todo", "asignados"], { message: "Alcance inválido" });
const permisos = z.array(z.string().max(60)).max(200);

export const crearRolSchema = z.object({
    nombre: textoRequerido(2, 50, "El nombre es requerido"),
    descripcion: textoOpcional(300),
    alcance,
    permisos,
    exige_2fa: z.boolean().optional(),
});

export const editarRolSchema = z.object({
    nombre: textoRequerido(2, 50, "El nombre es requerido").optional(),
    descripcion: textoOpcional(300),
    alcance: alcance.optional(),
    permisos: permisos.optional(),
    activo: z.boolean().optional(),
    // Quien tiene este rol debe usar la verificación en dos pasos
    exige_2fa: z.boolean().optional(),
});
