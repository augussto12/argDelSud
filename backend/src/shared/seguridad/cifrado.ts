import crypto from "crypto";
import { config } from "../config/app.config";

/**
 * Cifrado de datos que no pueden quedar legibles en la base (hoy: el secreto de la app de
 * códigos). AES-256-GCM, con una clave derivada de JWT_SECRET: quien se lleve una copia de
 * la base no puede generar códigos sin esa clave, que vive solo en el servidor.
 *
 * Si se cambia JWT_SECRET lo cifrado deja de poder leerse: los usuarios con dos pasos
 * tienen que volver a configurarlos (un administrador se los reinicia desde Usuarios).
 */

const clave = crypto.hkdfSync("sha256", config.jwt.secret, "argdelsud", "cifrado-de-secretos-v1", 32);
const CLAVE = Buffer.from(clave);

/** Devuelve "iv.etiqueta.cifrado" en base64url. */
export function cifrar(texto: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", CLAVE, iv);
    const cifrado = Buffer.concat([cipher.update(texto, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), cifrado].map((b) => b.toString("base64url")).join(".");
}

/** Devuelve el texto original, o null si no se pudo descifrar (clave cambiada o dato alterado). */
export function descifrar(valor: string): string | null {
    try {
        const [iv, etiqueta, cifrado] = valor.split(".").map((p) => Buffer.from(p, "base64url"));
        const decipher = crypto.createDecipheriv("aes-256-gcm", CLAVE, iv);
        decipher.setAuthTag(etiqueta);
        return Buffer.concat([decipher.update(cifrado), decipher.final()]).toString("utf8");
    } catch {
        return null;
    }
}
