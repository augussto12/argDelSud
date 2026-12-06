/**
 * Reglas de los compromisos a pagar y de la proyección, sin base de datos
 * (se prueban en compromisos.test.ts). Las fechas son columnas DATE: medianoche UTC.
 */

const DIA_MS = 24 * 60 * 60 * 1000;

export const sumarDias = (fecha: Date, dias: number): Date => new Date(fecha.getTime() + dias * DIA_MS);

/** El día `dia` del mes indicado; si el mes es más corto, su último día (un 31 en febrero es el 28 o el 29). */
function diaDelMes(anio: number, mesDesdeCero: number, dia: number): Date {
    const ultimo = new Date(Date.UTC(anio, mesDesdeCero + 1, 0)).getUTCDate();
    return new Date(Date.UTC(anio, mesDesdeCero, Math.min(dia, ultimo)));
}

/** El vencimiento del mes siguiente de un compromiso mensual, el mismo día. */
export function vencimientoSiguiente(actual: Date, dia: number): Date {
    return diaDelMes(actual.getUTCFullYear(), actual.getUTCMonth() + 1, dia);
}

/** El del mes anterior: es a donde vuelve un compromiso mensual si se anula su último pago. */
export function vencimientoAnterior(actual: Date, dia: number): Date {
    return diaDelMes(actual.getUTCFullYear(), actual.getUTCMonth() - 1, dia);
}

export type Tramo = "vencido" | "semana" | "mes" | "despues";

/** Cuándo cae un vencimiento respecto de hoy: ya venció, en los próximos 7 días, en los próximos 30 o más adelante. */
export function tramoDe(vencimiento: Date, hoy: Date): Tramo {
    if (vencimiento.getTime() < hoy.getTime()) return "vencido";
    if (vencimiento.getTime() <= sumarDias(hoy, 7).getTime()) return "semana";
    if (vencimiento.getTime() <= sumarDias(hoy, 30).getTime()) return "mes";
    return "despues";
}

const redondear = (n: number): number => Math.round(n * 100) / 100;

export interface DatosDeProyeccion {
    /** La plata que hay hoy, sumando todas las cajas */
    saldo: number;
    /** Lo que falta cobrar de las cuotas que vencen de acá a 30 días (y de las ya vencidas) */
    porCobrar: number;
    /** Lo que entró por cuotas en cada uno de los últimos meses completos (el más reciente al final) */
    cobradoPorMes: number[];
    /** Los compromisos que vencen de acá a 30 días (y los ya vencidos) */
    aPagar: number;
}

/**
 * Cuánta plata va a haber dentro de 30 días, de dos maneras:
 *  - «si cobran todos»: entra todo lo que falta cobrar.
 *  - «al ritmo de los últimos meses»: entra lo que vino entrando por mes, en promedio.
 * En las dos se paga todo lo comprometido.
 */
export function proyectar(d: DatosDeProyeccion): { ritmoMensual: number; siCobranTodos: number; alRitmo: number } {
    const ritmoMensual = d.cobradoPorMes.length > 0
        ? redondear(d.cobradoPorMes.reduce((s, m) => s + m, 0) / d.cobradoPorMes.length)
        : 0;
    return {
        ritmoMensual,
        siCobranTodos: redondear(d.saldo + d.porCobrar - d.aPagar),
        alRitmo: redondear(d.saldo + ritmoMensual - d.aPagar),
    };
}
