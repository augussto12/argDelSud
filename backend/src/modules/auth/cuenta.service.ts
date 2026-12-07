import jwt from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest, SELECT_ACCESO_ROL, accesoDeRol } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { config } from "../../shared/config/app.config";
import { LARGO_MINIMO } from "../../shared/seguridad/password";
import { cifrar, descifrar } from "../../shared/seguridad/cifrado";
import {
    generarCodigoDeRecuperacion, generarSecreto, huellaDeCodigo, normalizarCodigoDeRecuperacion, urlParaLaApp, verificarCodigo,
} from "../../shared/seguridad/totp";

/**
 * La cuenta de quien entra al sistema: sesión, bloqueo por intentos y verificación en dos
 * pasos (ver database/16_seguridad_cuentas.sql).
 *
 *  · Bloqueo por cuenta: cinco intentos fallidos seguidos la bloquean quince minutos, venga
 *    de la dirección que venga (el límite por IP no ve un ataque repartido). Un ingreso
 *    correcto pone el contador en cero. Los intentos quedan en la auditoría.
 *  · Dos pasos: después de la contraseña se pide el código de la app. Mientras tanto no hay
 *    sesión: se entrega un "desafío" que solo sirve para ese segundo paso y vence a los 5 minutos.
 */

export const MAX_INTENTOS = 5;
export const MINUTOS_DE_BLOQUEO = 15;
const CODIGOS_DE_RECUPERACION = 8;
const EMISOR = "Argentinos del Sud";

export const SELECT_CUENTA = {
    id: true, nombre: true, email: true, password: true, activo: true, profesor_id: true,
    debe_cambiar_password: true, intentos_fallidos: true, bloqueado_hasta: true,
    totp_secreto: true, totp_activo: true, totp_ultimo_paso: true,
    rol: { select: { ...SELECT_ACCESO_ROL, exige_2fa: true } },
} as const;

export type Cuenta = Prisma.UsuarioGetPayload<{ select: typeof SELECT_CUENTA }>;

export const buscarCuentaPorEmail = (email: string) =>
    // Búsqueda sin distinguir mayúsculas: "Admin@club.com" y "admin@club.com" son el mismo usuario
    prisma.usuario.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: SELECT_CUENTA });

export const buscarCuentaPorId = (id: number) => prisma.usuario.findUnique({ where: { id }, select: SELECT_CUENTA });

// ─── Bloqueo ─────────────────────────────────────────────────

/** Cuántos minutos le faltan a una cuenta bloqueada (0 = no está bloqueada). */
export function minutosDeBloqueo(cuenta: { bloqueado_hasta: Date | null }): number {
    if (!cuenta.bloqueado_hasta) return 0;
    const faltan = cuenta.bloqueado_hasta.getTime() - Date.now();
    return faltan > 0 ? Math.ceil(faltan / 60_000) : 0;
}

export const mensajeDeBloqueo = (minutos: number): string =>
    `La cuenta está bloqueada por demasiados intentos fallidos. Probá de nuevo en ${minutos === 1 ? "1 minuto" : `${minutos} minutos`}, o pedile a un administrador que la desbloquee.`;

/**
 * Anota un intento fallido (contraseña o código incorrecto) y bloquea la cuenta si llegó
 * al máximo. Devuelve los minutos de bloqueo (0 si todavía no se bloqueó).
 */
export async function registrarFallo(req: AuthRequest, cuenta: Cuenta, motivo: string): Promise<number> {
    // Si el bloqueo anterior ya venció, la cuenta arranca de cero
    const vencido = Boolean(cuenta.bloqueado_hasta && cuenta.bloqueado_hasta.getTime() <= Date.now());
    // La cuenta la lleva la base (increment): varios intentos a la vez no pisan uno al otro
    const { intentos_fallidos: intentos } = await prisma.usuario.update({
        where: { id: cuenta.id },
        data: vencido ? { intentos_fallidos: 1, bloqueado_hasta: null } : { intentos_fallidos: { increment: 1 } },
        select: { intentos_fallidos: true },
    });
    const bloquea = intentos >= MAX_INTENTOS;
    if (bloquea) {
        await prisma.usuario.update({ where: { id: cuenta.id }, data: { bloqueado_hasta: new Date(Date.now() + MINUTOS_DE_BLOQUEO * 60_000) } });
    }
    await auditLog({ req, accion: "login_fallido", entidad: "usuario", entidad_id: cuenta.id, detalle: { email: cuenta.email, motivo, intento: intentos } });
    if (bloquea) {
        await auditLog({ req, accion: "cuenta_bloqueada", entidad: "usuario", entidad_id: cuenta.id, detalle: { email: cuenta.email, minutos: MINUTOS_DE_BLOQUEO } });
    }
    return bloquea ? MINUTOS_DE_BLOQUEO : 0;
}

// ─── Sesión ──────────────────────────────────────────────────

export function emitirSesion(cuenta: Pick<Cuenta, "id" | "email" | "rol">): string {
    return jwt.sign({ id: cuenta.id, email: cuenta.email, rol: cuenta.rol.nombre }, config.jwt.secret, {
        expiresIn: config.jwt.expiresIn, algorithm: config.jwt.algorithm,
    });
}

const PROPOSITO_2FA = "2fa";

/** Lo que se entrega entre la contraseña y el código: no es una sesión y vence a los 5 minutos. */
export function emitirDesafio(cuenta: Pick<Cuenta, "id">, passwordCorta: boolean): string {
    return jwt.sign({ id: cuenta.id, proposito: PROPOSITO_2FA, corta: passwordCorta }, config.jwt.secret, {
        expiresIn: "5m", algorithm: config.jwt.algorithm,
    });
}

export function leerDesafio(desafio: string): { id: number; corta: boolean } | null {
    try {
        const datos = jwt.verify(desafio, config.jwt.secret, { algorithms: [config.jwt.algorithm] }) as { id: number; proposito?: string; corta?: boolean };
        return datos.proposito === PROPOSITO_2FA ? { id: datos.id, corta: Boolean(datos.corta) } : null;
    } catch {
        return null;
    }
}

/** Lo que una cuenta tiene pendiente antes de poder usar el sistema. */
export function pendienteDe(cuenta: { debe_cambiar_password: boolean; totp_activo: boolean; rol: { exige_2fa: boolean } }) {
    return {
        debeCambiarPassword: cuenta.debe_cambiar_password,
        debeActivar2fa: cuenta.rol.exige_2fa && !cuenta.totp_activo,
        dosPasos: cuenta.totp_activo,
    };
}

/** Los datos del usuario que recibe el frontend al entrar y en cada recarga. */
export function usuarioParaElFrontend(cuenta: Cuenta) {
    const acceso = accesoDeRol(cuenta.rol);
    return {
        id: cuenta.id,
        nombre: cuenta.nombre,
        email: cuenta.email,
        rol: cuenta.rol.nombre,
        // El frontend los usa para armar el menú; quien decide siempre es el servidor
        permisos: [...acceso.permisos],
        alcance: acceso.alcance,
        ...pendienteDe(cuenta),
    };
}

/**
 * Cierra un ingreso correcto: pone en cero los intentos, anota la fecha y, si entró con una
 * contraseña más corta que el mínimo de hoy, le deja pendiente cambiarla. Devuelve la
 * sesión y los datos del usuario.
 */
export async function completarIngreso(req: AuthRequest, cuenta: Cuenta, passwordCorta: boolean, conDosPasos: boolean) {
    const debeCambiar = cuenta.debe_cambiar_password || passwordCorta;
    await prisma.usuario.update({
        where: { id: cuenta.id },
        data: { intentos_fallidos: 0, bloqueado_hasta: null, ultimo_ingreso_at: new Date(), debe_cambiar_password: debeCambiar },
    });

    const actualizada: Cuenta = { ...cuenta, debe_cambiar_password: debeCambiar, intentos_fallidos: 0, bloqueado_hasta: null };
    const acceso = accesoDeRol(cuenta.rol);
    // Simular user en req para el auditLog
    req.user = { id: cuenta.id, email: cuenta.email, rol: cuenta.rol.nombre, profesorId: cuenta.profesor_id, ...acceso };
    await auditLog({ req, accion: "login", entidad: "usuario", entidad_id: cuenta.id, detalle: { email: cuenta.email, ...(conDosPasos ? { dos_pasos: true } : {}) } });

    return { token: emitirSesion(cuenta), user: usuarioParaElFrontend(actualizada) };
}

export const esPasswordCorta = (password: string): boolean => password.length < LARGO_MINIMO;

// ─── Dos pasos ───────────────────────────────────────────────

/** El secreto de la app de códigos de una cuenta, ya descifrado (null si no tiene o no se puede leer). */
export const secretoDe = (cuenta: { totp_secreto: string | null }): string | null =>
    cuenta.totp_secreto ? descifrar(cuenta.totp_secreto) : null;

/** Genera un secreto nuevo y lo deja guardado sin activar: se activa al confirmar el primer código. */
export async function iniciarDosPasos(cuenta: Pick<Cuenta, "id" | "email">): Promise<{ secreto: string; url: string }> {
    const secreto = generarSecreto();
    await prisma.usuario.update({ where: { id: cuenta.id }, data: { totp_secreto: cifrar(secreto), totp_activo: false, totp_ultimo_paso: null } });
    return { secreto, url: urlParaLaApp(secreto, cuenta.email, EMISOR) };
}

/**
 * Valida el segundo paso: el código de seis dígitos de la app o un código de recuperación
 * (que queda usado). Devuelve cómo se validó, o null si no sirvió.
 */
export async function validarSegundoPaso(cuenta: Cuenta, codigo: string): Promise<"app" | "recuperacion" | null> {
    const secreto = secretoDe(cuenta);
    if (secreto) {
        const ultimo = cuenta.totp_ultimo_paso !== null ? Number(cuenta.totp_ultimo_paso) : null;
        const paso = verificarCodigo(secreto, codigo, Date.now(), ultimo);
        if (paso !== null) {
            // Ese código ya no sirve otra vez
            await prisma.usuario.update({ where: { id: cuenta.id }, data: { totp_ultimo_paso: BigInt(paso) } });
            return "app";
        }
    }

    if (normalizarCodigoDeRecuperacion(codigo).length === 10) {
        const usado = await prisma.codigoRecuperacion.updateMany({
            where: { usuario_id: cuenta.id, huella: huellaDeCodigo(codigo), activo: true, usado_at: null },
            data: { usado_at: new Date() },
        });
        if (usado.count > 0) return "recuperacion";
    }
    return null;
}

/** Genera los códigos de recuperación de una cuenta. Los anteriores dejan de valer (baja lógica). */
export async function generarCodigosDeRecuperacion(usuarioId: number): Promise<string[]> {
    const codigos = Array.from({ length: CODIGOS_DE_RECUPERACION }, generarCodigoDeRecuperacion);
    await prisma.$transaction([
        prisma.codigoRecuperacion.updateMany({ where: { usuario_id: usuarioId, activo: true }, data: { activo: false } }),
        prisma.codigoRecuperacion.createMany({ data: codigos.map((c) => ({ usuario_id: usuarioId, huella: huellaDeCodigo(c) })) }),
    ]);
    return codigos;
}

/** Saca los dos pasos de una cuenta: sin secreto y con los códigos de recuperación dados de baja. */
export async function quitarDosPasos(usuarioId: number): Promise<void> {
    await prisma.$transaction([
        prisma.usuario.update({ where: { id: usuarioId }, data: { totp_secreto: null, totp_activo: false, totp_ultimo_paso: null } }),
        prisma.codigoRecuperacion.updateMany({ where: { usuario_id: usuarioId, activo: true }, data: { activo: false } }),
    ]);
}

export const codigosDisponibles = (usuarioId: number): Promise<number> =>
    prisma.codigoRecuperacion.count({ where: { usuario_id: usuarioId, activo: true, usado_at: null } });
