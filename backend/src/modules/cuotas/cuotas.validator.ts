import { z } from "zod";
import { importe, textoOpcional } from "../../shared/utils/zodHelpers";

const mes = z.number().int().min(1, "Mes inválido").max(12, "Mes inválido");
const anio = z.number().int().min(2020, "Año inválido").max(2100, "Año inválido");

/** Mes y año son opcionales: sin ellos se trabaja sobre el mes en curso. Van los dos o ninguno. */
export const periodoOpcionalSchema = z
    .object({ mes: mes.optional(), anio: anio.optional() })
    .refine((p) => (p.mes === undefined) === (p.anio === undefined), { message: "Indicá el mes y el año, o ninguno de los dos" });

export const registrarPagoSchema = z.object({
    cuota_id: z.number().int().positive("Cuota requerida"),
    monto_abonado: importe("El monto debe ser mayor a 0"),
    metodo_pago: z.enum(["efectivo", "transferencia", "debito"], {
        error: "Método de pago inválido",
    }),
    observaciones: textoOpcional(500),
});

export const configuracionSchema = z
    .object({
        dia_vencimiento: z.number().int().min(1, "El día de vencimiento va del 1 al 28").max(28, "El día de vencimiento va del 1 al 28"),
        combinacion: z.enum(["mayor", "encadenar", "sumar"], { error: "Opción inválida" }),
        redondeo: z.union([z.literal(1), z.literal(10), z.literal(50), z.literal(100), z.literal(500), z.literal(1000)], { error: "Redondeo inválido" }),
        hermano_paga_completo: z.enum(["mayor_cuota", "mas_antiguo", "mayor_edad"], { error: "Opción inválida" }),
        social_por: z.enum(["socio", "familia"], { error: "Opción inválida" }),
        mostrar_social_familias: z.boolean(),
        alta_dia_corte: z.number().int().min(1, "El día va del 1 al 31").max(31, "El día va del 1 al 31").nullable(),
        alta_porcentaje: z.number().min(0, "El porcentaje va de 0 a 100").max(100, "El porcentaje va de 0 a 100"),
        generacion_automatica: z.boolean(),
        // El texto del aviso de deuda por WhatsApp. Admite {responsable}, {socios} y {monto}.
        mensaje_deuda: z.string().trim().min(10, "El mensaje es muy corto").max(600, "Máximo 600 caracteres"),
    })
    .partial()
    .refine((c) => Object.keys(c).length > 0, { message: "No hay nada para cambiar" });
