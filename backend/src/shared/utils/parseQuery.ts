import { HttpError } from "./httpError";

type QueryValue = unknown;

/**
 * Lee un query param entero opcional. Devuelve undefined si no vino.
 * Lanza 400 si vino pero no es un entero válido (antes terminaba en un 500 de Prisma).
 */
export function queryInt(raw: QueryValue, label: string): number | undefined {
    if (raw === undefined || raw === null || raw === "") return undefined;
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== "string" || !/^-?\d+$/.test(value.trim())) {
        throw new HttpError(400, `Parámetro "${label}" inválido.`);
    }
    return parseInt(value, 10);
}

/** Entero acotado a un rango, con valor por defecto si no vino o es inválido. */
export function queryIntEnRango(raw: QueryValue, porDefecto: number, min: number, max: number): number {
    const value = Array.isArray(raw) ? raw[0] : raw;
    const parsed = typeof value === "string" ? parseInt(value, 10) : NaN;
    if (isNaN(parsed)) return porDefecto;
    return Math.min(max, Math.max(min, parsed));
}

/** Query param de texto opcional (string no vacío). */
export function queryString(raw: QueryValue): string | undefined {
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
}

/** Query param booleano opcional ("true"/"false"). */
export function queryBool(raw: QueryValue): boolean | undefined {
    const value = queryString(raw);
    if (value === undefined) return undefined;
    return value === "true";
}
