import { z } from "zod";

/**
 * Política de contraseñas. Lo que importa es el largo: no se piden símbolos ni mayúsculas
 * (eso lleva a "Club2026!" y a anotarla en un papel). Se rechazan las que son obvias.
 */

export const LARGO_MINIMO = 10;
export const LARGO_MAXIMO = 100;

const OBVIAS = ["1234567890", "0123456789", "0987654321", "9876543210", "contraseña", "contrasena", "password", "qwertyuiop", "argentinos", "argdelsud"];

/** Devuelve por qué una contraseña nueva no sirve, o null si está bien. */
export function problemaDePassword(password: string, datos: { email?: string | null } = {}): string | null {
    if (password.length < LARGO_MINIMO) return `La contraseña tiene que tener al menos ${LARGO_MINIMO} caracteres.`;
    if (password.length > LARGO_MAXIMO) return `La contraseña no puede tener más de ${LARGO_MAXIMO} caracteres.`;
    if (new Set(password).size < 4) return "Esa contraseña es demasiado fácil de adivinar: usá más variedad de letras o números.";

    const minusculas = password.toLowerCase();
    if (OBVIAS.some((obvia) => minusculas === obvia || minusculas === `${obvia}1` || minusculas.startsWith(obvia) && minusculas.length <= obvia.length + 2)) {
        return "Esa contraseña es de las más usadas: elegí otra.";
    }
    const usuario = datos.email?.split("@")[0]?.toLowerCase() ?? "";
    if (usuario.length >= 4 && minusculas.includes(usuario)) return "La contraseña no puede contener tu email.";
    return null;
}

/** Contraseña nueva en un formulario: valida el largo; el resto lo revisa `problemaDePassword`. */
export const passwordNueva = z.string()
    .min(LARGO_MINIMO, `La contraseña debe tener al menos ${LARGO_MINIMO} caracteres`)
    .max(LARGO_MAXIMO, `Máximo ${LARGO_MAXIMO} caracteres`);
