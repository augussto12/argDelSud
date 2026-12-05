/**
 * Imputación de un cobro: cómo se reparte la plata entre las cuotas de una familia.
 *
 * Sin acceso a la base: recibe las cuotas pendientes con su saldo y devuelve cuánto va a
 * cada una. La usan la vista previa de la pantalla Cobrar y el cobro en sí, así lo que se
 * muestra antes de confirmar es exactamente lo que se registra.
 *
 * Reglas:
 *  · Se paga de la más vieja a la más nueva. Dentro del mismo mes, primero la cuota social.
 *  · Si la plata no alcanza, la última cuota queda con un pago parcial.
 *  · Si sobra, el sobrante es saldo a favor de la familia.
 *
 * Los importes entran y salen en pesos; adentro se trabaja en centavos enteros.
 */

export interface CuotaPendiente {
    id: number;
    anio: number;
    mes: number;
    concepto: string;
    /** Lo que le falta pagar */
    saldo: number;
}

export interface Imputacion {
    cuotaId: number;
    monto: number;
    /** true = con este pago la cuota queda cancelada */
    cancela: boolean;
}

const aCentavos = (pesos: number): number => Math.round(pesos * 100);
const aPesos = (centavos: number): number => centavos / 100;

/** El orden en que se pagan: la más vieja primero; dentro del mes, primero la social. */
export function ordenarParaImputar<T extends CuotaPendiente>(cuotas: T[]): T[] {
    const prioridad = (concepto: string) => (concepto === "social" ? 0 : 1);
    return [...cuotas].sort((a, b) =>
        a.anio - b.anio || a.mes - b.mes || prioridad(a.concepto) - prioridad(b.concepto) || a.id - b.id);
}

/** Reparte `disponible` entre las cuotas, en orden. Devuelve cuánto va a cada una y cuánto sobra. */
export function imputar(cuotas: CuotaPendiente[], disponible: number): { imputaciones: Imputacion[]; sobrante: number } {
    let resto = Math.max(0, aCentavos(disponible));
    const imputaciones: Imputacion[] = [];

    for (const cuota of ordenarParaImputar(cuotas)) {
        if (resto <= 0) break;
        const saldo = aCentavos(cuota.saldo);
        if (saldo <= 0) continue;
        const monto = Math.min(resto, saldo);
        imputaciones.push({ cuotaId: cuota.id, monto: aPesos(monto), cancela: monto === saldo });
        resto -= monto;
    }

    return { imputaciones, sobrante: aPesos(resto) };
}

export interface MedioDeCobro {
    medio: string;
    monto: number;
}

export interface ParteDePago {
    cuotaId: number;
    /** Índice del medio en la lista recibida */
    medio: number;
    monto: number;
}

/**
 * Cruza las imputaciones con los medios de pago: cada pago es de una cuota y de un medio.
 * Si una cuota se paga con dos medios (parte en efectivo y parte por transferencia), sale
 * en dos partes. Lo que no se imputó a ninguna cuota queda como sobrante de los últimos medios.
 */
export function repartirEnMedios(imputaciones: Imputacion[], medios: MedioDeCobro[]): { partes: ParteDePago[]; sobrantes: { medio: number; monto: number }[] } {
    const restante = medios.map((m) => aCentavos(m.monto));
    const partes: ParteDePago[] = [];
    let i = 0;

    for (const imputacion of imputaciones) {
        let falta = aCentavos(imputacion.monto);
        while (falta > 0 && i < restante.length) {
            if (restante[i] <= 0) { i++; continue; }
            const monto = Math.min(falta, restante[i]);
            partes.push({ cuotaId: imputacion.cuotaId, medio: i, monto: aPesos(monto) });
            restante[i] -= monto;
            falta -= monto;
        }
    }

    const sobrantes = restante
        .map((monto, medio) => ({ medio, monto: aPesos(monto) }))
        .filter((s) => s.monto > 0);
    return { partes, sobrantes };
}
