import { Prisma, Configuracion } from "@prisma/client";
import prisma from "../../prismaClient";
import type { ConfigCalculo } from "./calculo";

/**
 * Opciones del club para las cuotas: una sola fila en `configuracion`
 * (ver database/13_cuotas_conceptos.sql). Si faltara, se crea con los valores por defecto.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export async function leerConfiguracion(db: Db = prisma): Promise<Configuracion> {
    const actual = await db.configuracion.findUnique({ where: { id: 1 } });
    return actual ?? db.configuracion.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
}

/** La parte de la configuración que usa la función de cálculo. */
export const paraCalculo = (c: Configuracion): ConfigCalculo => ({
    combinacion: c.combinacion as ConfigCalculo["combinacion"],
    redondeo: c.redondeo,
    hermanoPagaCompleto: c.hermano_paga_completo as ConfigCalculo["hermanoPagaCompleto"],
    socialPor: c.social_por as ConfigCalculo["socialPor"],
    altaDiaCorte: c.alta_dia_corte,
    altaPorcentaje: Number(c.alta_porcentaje),
});

/** Lo que se muestra y se edita en la pantalla (sin los datos internos de la última generación). */
export const configuracionPublica = (c: Configuracion) => ({
    dia_vencimiento: c.dia_vencimiento,
    combinacion: c.combinacion,
    redondeo: c.redondeo,
    hermano_paga_completo: c.hermano_paga_completo,
    social_por: c.social_por,
    mostrar_social_familias: c.mostrar_social_familias,
    alta_dia_corte: c.alta_dia_corte,
    alta_porcentaje: Number(c.alta_porcentaje),
    generacion_automatica: c.generacion_automatica,
    mensaje_deuda: c.mensaje_deuda,
});
