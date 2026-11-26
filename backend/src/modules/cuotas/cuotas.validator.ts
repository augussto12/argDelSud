import { z } from "zod";
import { importe, textoOpcional } from "../../shared/utils/zodHelpers";

const mes = z.number().int().min(1, "Mes inválido").max(12, "Mes inválido");
const anio = z.number().int().min(2020, "Año inválido").max(2100, "Año inválido");

export const generarCuotasSchema = z.object({
    taller_id: z.number().int().positive("Taller requerido"),
    mes,
    anio,
});

export const generarMasivoSchema = z.object({ mes, anio });

export const registrarPagoSchema = z.object({
    cuota_id: z.number().int().positive("Cuota requerida"),
    monto_abonado: importe("El monto debe ser mayor a 0"),
    metodo_pago: z.enum(["efectivo", "transferencia", "debito"], {
        error: "Método de pago inválido",
    }),
    observaciones: textoOpcional(500),
});
