import crypto from "crypto";

/**
 * Códigos de un solo uso por tiempo (TOTP, RFC 6238): los seis dígitos que muestra una app
 * como Google Authenticator o Authy y que cambian cada 30 segundos.
 *
 * Es el estándar, sin dependencias: HMAC-SHA1 sobre el número de intervalo de 30 segundos.
 * Estas funciones no tocan la base ni el reloj: reciben la hora, así se prueban solas.
 */

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIODO_SEGUNDOS = 30;
const DIGITOS = 6;

/** Bytes → base32 (RFC 4648, sin relleno): el formato en que las apps reciben el secreto. */
export function aBase32(bytes: Buffer): string {
    let bits = 0;
    let valor = 0;
    let salida = "";
    for (const byte of bytes) {
        valor = (valor << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            salida += ALFABETO[(valor >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) salida += ALFABETO[(valor << (5 - bits)) & 31];
    return salida;
}

/** Base32 → bytes. Ignora espacios, guiones y minúsculas (así lo tipea una persona). */
export function deBase32(texto: string): Buffer {
    const limpio = texto.toUpperCase().replace(/[^A-Z2-7]/g, "");
    let bits = 0;
    let valor = 0;
    const bytes: number[] = [];
    for (const letra of limpio) {
        valor = (valor << 5) | ALFABETO.indexOf(letra);
        bits += 5;
        if (bits >= 8) {
            bytes.push((valor >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(bytes);
}

/** Un secreto nuevo, de 160 bits, en base32. */
export const generarSecreto = (): string => aBase32(crypto.randomBytes(20));

/** En qué intervalo de 30 segundos cae un instante. */
export const pasoDe = (ahoraMs: number): number => Math.floor(ahoraMs / 1000 / PERIODO_SEGUNDOS);

/** El código de seis dígitos de un intervalo. */
export function codigoDelPaso(secretoBase32: string, paso: number): string {
    const contador = Buffer.alloc(8);
    contador.writeBigUInt64BE(BigInt(paso));
    const hmac = crypto.createHmac("sha1", deBase32(secretoBase32)).update(contador).digest();
    const desde = hmac[hmac.length - 1] & 15;
    const numero = ((hmac[desde] & 127) << 24) | (hmac[desde + 1] << 16) | (hmac[desde + 2] << 8) | hmac[desde + 3];
    return String(numero % 10 ** DIGITOS).padStart(DIGITOS, "0");
}

/**
 * ¿El código es válido ahora? Acepta también el intervalo anterior y el siguiente (el reloj
 * del teléfono puede estar corrido unos segundos). Devuelve el intervalo que coincidió, o
 * null. `despuesDe` es el último intervalo ya usado: un código no sirve dos veces.
 */
export function verificarCodigo(secretoBase32: string, codigo: string, ahoraMs: number, despuesDe: number | null = null): number | null {
    const limpio = codigo.replace(/\s/g, "");
    if (!/^\d{6}$/.test(limpio)) return null;
    const actual = pasoDe(ahoraMs);
    for (const paso of [actual, actual - 1, actual + 1]) {
        if (despuesDe !== null && paso <= despuesDe) continue;
        const esperado = codigoDelPaso(secretoBase32, paso);
        if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(limpio))) return paso;
    }
    return null;
}

/** Lo que codifica el QR que se escanea con la app. */
export function urlParaLaApp(secretoBase32: string, cuenta: string, emisor: string): string {
    const etiqueta = encodeURIComponent(`${emisor}:${cuenta}`);
    return `otpauth://totp/${etiqueta}?secret=${secretoBase32}&issuer=${encodeURIComponent(emisor)}&algorithm=SHA1&digits=${DIGITOS}&period=${PERIODO_SEGUNDOS}`;
}

// ─── Códigos de recuperación ─────────────────────────────────

/** Un código para entrar si se pierde el teléfono: "K7QF-2MXA-5D". */
export function generarCodigoDeRecuperacion(): string {
    const crudo = aBase32(crypto.randomBytes(7)).slice(0, 10);
    return `${crudo.slice(0, 4)}-${crudo.slice(4, 8)}-${crudo.slice(8)}`;
}

/** Deja el código como se guarda y se compara: sin guiones ni espacios, en mayúsculas. */
export const normalizarCodigoDeRecuperacion = (codigo: string): string => codigo.toUpperCase().replace(/[^A-Z2-7]/g, "");

/** La huella que se guarda en la base (nunca el código). */
export const huellaDeCodigo = (codigo: string): string =>
    crypto.createHash("sha256").update(normalizarCodigoDeRecuperacion(codigo)).digest("hex");
