import { z } from "zod";
import { passwordNueva } from "../../shared/seguridad/password";
import { emailRequerido, textoRequerido } from "../../shared/utils/zodHelpers";

// La contraseña que carga la administración es provisoria: la familia la cambia en su primer ingreso
const password = passwordNueva;

// El acceso es por familia: quien entra ve a todos los socios de esa familia
const familiaId = z.number({ message: "Elegí la familia" }).int().positive("Elegí la familia");

export const crearAccesoSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido"),
    email: emailRequerido,
    password,
    familia_id: familiaId,
});

export const editarAccesoSchema = z.object({
    nombre: textoRequerido(2, 100, "El nombre es requerido").optional(),
    email: emailRequerido.optional(),
    password: password.optional(),
    familia_id: familiaId.optional(),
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
