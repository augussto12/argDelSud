/**
 * Reglas del cierre de mes, sin base de datos (se prueban en cierres.test.ts).
 * Un período es un mes de un año.
 */

export interface Periodo { anio: number; mes: number }

const MESES = ["", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const nombreDeMes = (p: Periodo): string => `${MESES[p.mes]} de ${p.anio}`;

/** Un período como número, para comparar y sumar meses. */
export const orden = (p: Periodo): number => p.anio * 12 + (p.mes - 1);
export const periodoDe = (n: number): Periodo => ({ anio: Math.floor(n / 12), mes: (n % 12) + 1 });
export const periodoDeFecha = (fecha: Date): Periodo => ({ anio: fecha.getUTCFullYear(), mes: fecha.getUTCMonth() + 1 });

/**
 * Por qué no se puede cerrar un mes, o null si se puede. Función pura.
 *  - Solo se cierra un mes que ya terminó.
 *  - Los meses se cierran en orden: el siguiente al último cerrado. Si nunca se cerró
 *    ninguno, se puede empezar por cualquier mes terminado (los anteriores quedan cerrados con él).
 */
export function motivoParaNoCerrar(pedido: Periodo, ultimoCerrado: Periodo | null, actual: Periodo): string | null {
    if (orden(pedido) >= orden(actual)) return `${capital(nombreDeMes(pedido))} todavía no terminó: se puede cerrar desde el día 1 del mes siguiente.`;
    if (!ultimoCerrado) return null;
    if (orden(pedido) <= orden(ultimoCerrado)) return `${capital(nombreDeMes(pedido))} ya está cerrado.`;
    const siguiente = periodoDe(orden(ultimoCerrado) + 1);
    if (orden(pedido) !== orden(siguiente)) return `Los meses se cierran en orden: primero hay que cerrar ${nombreDeMes(siguiente)}.`;
    return null;
}

/** El mes que corresponde cerrar ahora (null si no hay ninguno terminado sin cerrar). */
export function proximoACerrar(ultimoCerrado: Periodo | null, actual: Periodo, primerMesConMovimientos: Periodo | null): Periodo | null {
    const candidato = ultimoCerrado ? periodoDe(orden(ultimoCerrado) + 1) : primerMesConMovimientos;
    if (!candidato || orden(candidato) >= orden(actual)) return null;
    return candidato;
}

const capital = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);
