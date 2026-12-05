/**
 * Utilidades de fecha.
 *
 * Regla del proyecto: las columnas DATE y TIME se guardan y leen SIEMPRE en UTC
 * (medianoche UTC para fechas, 1970-01-01THH:MM:00Z para horas), así el valor no
 * depende de la zona horaria del servidor. "Hoy" y "el mes actual" se calculan en
 * hora de Argentina, porque el servidor corre en UTC y a partir de las 21:00 (ART)
 * ya estaría en el día siguiente.
 */

const ZONA_CLUB = "America/Argentina/Buenos_Aires";

const formatoISO = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_CLUB,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

/** Fecha de hoy en Argentina como "YYYY-MM-DD". */
export function hoyISO(): string {
    return formatoISO.format(new Date());
}

/** El día calendario de Argentina en que ocurrió un instante, como "YYYY-MM-DD". */
export function fechaISOEnArgentina(instante: Date): string {
    return formatoISO.format(instante);
}

/** Columna DATE (medianoche UTC) → "YYYY-MM-DD". */
export function fechaAISO(fecha: Date): string {
    return fecha.toISOString().substring(0, 10);
}

/** Fecha de hoy en Argentina como Date (medianoche UTC), lista para comparar con columnas DATE. */
export function hoyFecha(): Date {
    return new Date(`${hoyISO()}T00:00:00.000Z`);
}

/** Mes (1-12) y año actuales en Argentina. */
export function periodoActual(): { mes: number; anio: number } {
    const [anio, mes] = hoyISO().split("-").map(Number);
    return { mes, anio };
}

/** Últimos `cantidad` períodos (mes/año) terminando en el actual, del más viejo al más nuevo. */
export function ultimosPeriodos(cantidad: number): { mes: number; anio: number }[] {
    const { mes, anio } = periodoActual();
    const periodos: { mes: number; anio: number }[] = [];
    for (let i = cantidad - 1; i >= 0; i--) {
        const fecha = new Date(Date.UTC(anio, mes - 1 - i, 1));
        periodos.push({ mes: fecha.getUTCMonth() + 1, anio: fecha.getUTCFullYear() });
    }
    return periodos;
}

/** Primer día del mes (medianoche UTC). */
export function inicioDeMes(anio: number, mes: number): Date {
    return new Date(Date.UTC(anio, mes - 1, 1));
}

/** Último día del mes (medianoche UTC). */
export function finDeMes(anio: number, mes: number): Date {
    return new Date(Date.UTC(anio, mes, 0));
}

/** "YYYY-MM-DD" (o un ISO completo) → Date a medianoche UTC. Devuelve null si no es una fecha real. */
export function parseFecha(valor: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
    if (!match) return null;
    const [, a, m, d] = match;
    const fecha = new Date(Date.UTC(Number(a), Number(m) - 1, Number(d)));
    // Rechaza fechas imposibles como 2026-02-31 (Date las "corrige" al mes siguiente)
    if (fecha.getUTCFullYear() !== Number(a) || fecha.getUTCMonth() !== Number(m) - 1 || fecha.getUTCDate() !== Number(d)) {
        return null;
    }
    return fecha;
}

/** "HH:MM" → Date para una columna TIME, sin corrimiento por zona horaria. */
export function horaADate(hora: string): Date {
    return new Date(`1970-01-01T${hora}:00.000Z`);
}

/** Date de una columna TIME → "HH:MM". */
export function dateAHora(fecha: Date): string {
    return fecha.toISOString().substring(11, 16);
}

/** Límites [desde, hasta] de un día calendario de Argentina, expresados en UTC. */
export function limitesDelDia(fechaISO: string): { desde: Date; hasta: Date } | null {
    if (!parseFecha(fechaISO)) return null;
    const dia = fechaISO.substring(0, 10);
    return {
        desde: new Date(`${dia}T00:00:00.000-03:00`),
        hasta: new Date(`${dia}T23:59:59.999-03:00`),
    };
}
