import { z } from "zod";
import { importe, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

const id = z.number().int().positive();

export const cobrarSchema = z.object({
    familia_id: id,
    // Sin indicar: todas las cuotas pendientes de la familia
    cuota_ids: z.array(id).min(1, "Elegí al menos una cuota").max(300)
        .refine((ids) => new Set(ids).size === ids.length, { message: "Hay cuotas repetidas" })
        .optional(),
    // Cómo paga: puede ser parte en efectivo y parte por transferencia
    medios: z.array(z.object({
        medio: z.string().min(1, "Elegí el medio de pago").max(30),
        monto: importe("El monto debe ser mayor a 0"),
        numero_operacion: textoOpcional(60),
    })).min(1, "Indicá cómo paga").max(4, "Hasta cuatro medios de pago por recibo"),
    // Quien cobra ya vio el aviso de que ese número de operación figura en otro recibo
    confirmar_operacion_repetida: z.boolean().optional(),
    // Identificador único que arma la pantalla al abrir el cobro: si llega dos veces, se carga una sola
    idempotencia: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Identificador de cobro inválido").optional(),
    observaciones: textoOpcional(500),
});

export const anularReciboSchema = z.object({
    // Toda anulación lleva su motivo
    motivo: textoRequerido(5, 300, "Contá por qué se anula (mínimo 5 letras)"),
});
