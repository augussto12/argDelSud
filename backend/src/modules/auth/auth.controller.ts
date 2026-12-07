import { Response } from "express";
import bcrypt from "bcrypt";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { config } from "../../shared/config/app.config";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { problemaDePassword } from "../../shared/seguridad/password";
import { verificarCodigo } from "../../shared/seguridad/totp";
import {
    buscarCuentaPorEmail, buscarCuentaPorId, codigosDisponibles, completarIngreso, emitirDesafio, emitirSesion,
    esPasswordCorta, generarCodigosDeRecuperacion, iniciarDosPasos, leerDesafio, mensajeDeBloqueo, minutosDeBloqueo,
    quitarDosPasos, registrarFallo, secretoDe, usuarioParaElFrontend, validarSegundoPaso, type Cuenta,
} from "./cuenta.service";

const CREDENCIALES_INCORRECTAS = "Email o contraseña incorrectos.";
// Con un email que no existe se compara igual contra esto: así no se nota en el tiempo de respuesta
const HASH_DE_RELLENO = bcrypt.hashSync("no-es-la-clave-de-nadie", config.bcrypt.saltRounds);

/**
 * Responde a un intento fallido: el mensaje de siempre o, si con ese intento se bloqueó, el de bloqueo.
 * En el ingreso el error es 401. Dentro de "Mi cuenta" es 400: ahí hay una sesión válida, y un 401
 * le diría a la pantalla que la sesión venció.
 */
async function responderFallo(req: AuthRequest, res: Response, cuenta: Cuenta, motivo: string, mensaje: string, estado: 400 | 401 = 401): Promise<void> {
    const minutos = await registrarFallo(req, cuenta, motivo);
    if (minutos > 0) res.status(429).json({ ok: false, codigo: "cuenta_bloqueada", message: mensajeDeBloqueo(minutos) });
    else res.status(estado).json({ ok: false, message: mensaje });
}

// ─── Ingreso ─────────────────────────────────────────────────

export const login = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { email, password } = req.body;

        const cuenta = await buscarCuentaPorEmail(email);
        if (!cuenta || !cuenta.activo) {
            await bcrypt.compare(String(password), HASH_DE_RELLENO);
            // No se dice si el email existe. El intento queda anotado igual.
            await auditLog({ req, accion: "login_fallido", entidad: "usuario", detalle: { email, motivo: cuenta ? "usuario desactivado" : "email desconocido" } });
            res.status(401).json({ ok: false, message: CREDENCIALES_INCORRECTAS });
            return;
        }

        const bloqueo = minutosDeBloqueo(cuenta);
        if (bloqueo > 0) {
            res.status(429).json({ ok: false, codigo: "cuenta_bloqueada", message: mensajeDeBloqueo(bloqueo) });
            return;
        }

        if (!(await bcrypt.compare(password, cuenta.password))) {
            await responderFallo(req, res, cuenta, "contraseña incorrecta", CREDENCIALES_INCORRECTAS);
            return;
        }

        // Con dos pasos todavía no hay sesión: falta el código de la app
        if (cuenta.totp_activo) {
            res.json({ ok: true, requiere2fa: true, desafio: emitirDesafio(cuenta, esPasswordCorta(password)) });
            return;
        }

        res.json({ ok: true, ...(await completarIngreso(req, cuenta, esPasswordCorta(password), false)) });
    } catch (err) {
        handleError(res, err, "Error en login");
    }
};

/** Segundo paso del ingreso: el código de la app (o uno de recuperación). */
export const verificarDosPasos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { desafio, codigo } = req.body as { desafio: string; codigo: string };

        const datos = leerDesafio(desafio);
        const cuenta = datos ? await buscarCuentaPorId(datos.id) : null;
        if (!datos || !cuenta || !cuenta.activo || !cuenta.totp_activo) {
            res.status(401).json({ ok: false, codigo: "desafio_vencido", message: "Pasó mucho tiempo. Volvé a ingresar con tu email y tu contraseña." });
            return;
        }

        const bloqueo = minutosDeBloqueo(cuenta);
        if (bloqueo > 0) {
            res.status(429).json({ ok: false, codigo: "cuenta_bloqueada", message: mensajeDeBloqueo(bloqueo) });
            return;
        }

        const metodo = await validarSegundoPaso(cuenta, codigo);
        if (!metodo) {
            await responderFallo(req, res, cuenta, "código de dos pasos incorrecto", "El código no es correcto. Fijate que sea el que muestra la app en este momento.");
            return;
        }

        const ingreso = await completarIngreso(req, cuenta, datos.corta, true);
        // Si entró con un código de recuperación se le avisa cuántos le quedan
        const codigosRestantes = metodo === "recuperacion" ? await codigosDisponibles(cuenta.id) : undefined;
        res.json({ ok: true, ...ingreso, ...(codigosRestantes !== undefined ? { codigosRestantes } : {}) });
    } catch (err) {
        handleError(res, err, "Error verificando el segundo paso");
    }
};

export const me = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        if (!req.user) {
            res.status(401).json({ ok: false, message: "No autenticado." });
            return;
        }

        const cuenta = await buscarCuentaPorId(req.user.id);
        if (!cuenta || !cuenta.activo) {
            res.status(401).json({ ok: false, message: "Usuario desactivado." });
            return;
        }

        res.json({ ok: true, user: usuarioParaElFrontend(cuenta) });
    } catch (err) {
        handleError(res, err, "Error en /me");
    }
};

// ─── Mi cuenta ───────────────────────────────────────────────

/** La cuenta de quien está haciendo el pedido. */
async function miCuenta(req: AuthRequest): Promise<Cuenta> {
    const cuenta = req.user ? await buscarCuentaPorId(req.user.id) : null;
    if (!cuenta || !cuenta.activo) throw new HttpError(401, "No autenticado.");
    return cuenta;
}

/** Pide la contraseña para una acción delicada. Un error cuenta como intento fallido. */
async function exigirPassword(req: AuthRequest, res: Response, cuenta: Cuenta, password: string): Promise<boolean> {
    // Con la cuenta bloqueada tampoco se prueba la contraseña desde adentro de una sesión
    const bloqueo = minutosDeBloqueo(cuenta);
    if (bloqueo > 0) {
        res.status(429).json({ ok: false, codigo: "cuenta_bloqueada", message: mensajeDeBloqueo(bloqueo) });
        return false;
    }
    if (await bcrypt.compare(password, cuenta.password)) return true;
    await responderFallo(req, res, cuenta, "contraseña incorrecta en mi cuenta", "La contraseña actual no es correcta.", 400);
    return false;
}

export const getMiCuenta = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const cuenta = await miCuenta(req);
        const extra = await prisma.usuario.findUnique({ where: { id: cuenta.id }, select: { password_cambiada_at: true, ultimo_ingreso_at: true } });
        res.json({
            ok: true,
            data: {
                nombre: cuenta.nombre,
                email: cuenta.email,
                dosPasos: cuenta.totp_activo,
                // Si el rol los exige, no se pueden desactivar
                dosPasosObligatorios: cuenta.rol.exige_2fa,
                codigosDeRecuperacion: cuenta.totp_activo ? await codigosDisponibles(cuenta.id) : 0,
                passwordCambiadaAt: extra?.password_cambiada_at ?? null,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo la cuenta");
    }
};

export const cambiarPassword = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { actual, nueva } = req.body as { actual: string; nueva: string };
        const cuenta = await miCuenta(req);
        if (!(await exigirPassword(req, res, cuenta, actual))) return;

        const problema = problemaDePassword(nueva, { email: cuenta.email });
        if (problema) throw new HttpError(400, problema);
        if (await bcrypt.compare(nueva, cuenta.password)) throw new HttpError(400, "La contraseña nueva tiene que ser distinta de la actual.");

        const cuando = new Date();
        await prisma.usuario.update({
            where: { id: cuenta.id },
            data: { password: await bcrypt.hash(nueva, config.bcrypt.saltRounds), debe_cambiar_password: false, password_cambiada_at: cuando, intentos_fallidos: 0, bloqueado_hasta: null },
        });
        await auditLog({ req, accion: "cambiar_password", entidad: "usuario", entidad_id: cuenta.id, detalle: { email: cuenta.email } });

        // Las sesiones anteriores dejan de valer: se entrega una nueva para seguir trabajando
        const actualizada: Cuenta = { ...cuenta, debe_cambiar_password: false };
        res.json({ ok: true, token: emitirSesion(cuenta), user: usuarioParaElFrontend(actualizada), message: "Contraseña cambiada." });
    } catch (err) {
        handleError(res, err, "Error cambiando la contraseña");
    }
};

// ─── Dos pasos ───────────────────────────────────────────────

/** Empieza a configurar los dos pasos: devuelve lo que hay que escanear con la app. Todavía no quedan activos. */
export const iniciar2fa = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const cuenta = await miCuenta(req);
        if (cuenta.totp_activo) throw new HttpError(400, "Ya tenés la verificación en dos pasos activa.");
        res.json({ ok: true, data: await iniciarDosPasos(cuenta) });
    } catch (err) {
        handleError(res, err, "Error iniciando los dos pasos");
    }
};

/** Confirma el primer código de la app: recién ahí quedan activos. Devuelve los códigos de recuperación, una sola vez. */
export const activar2fa = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { codigo } = req.body as { codigo: string };
        const cuenta = await miCuenta(req);
        if (cuenta.totp_activo) throw new HttpError(400, "Ya tenés la verificación en dos pasos activa.");

        const secreto = secretoDe(cuenta);
        if (!secreto) throw new HttpError(400, "Primero escaneá el código con la app.");
        const paso = verificarCodigo(secreto, codigo, Date.now());
        if (paso === null) throw new HttpError(400, "El código no es correcto. Fijate que sea el que muestra la app en este momento.");

        await prisma.usuario.update({ where: { id: cuenta.id }, data: { totp_activo: true, totp_ultimo_paso: BigInt(paso) } });
        const codigos = await generarCodigosDeRecuperacion(cuenta.id);
        await auditLog({ req, accion: "activar_2fa", entidad: "usuario", entidad_id: cuenta.id, detalle: { email: cuenta.email } });

        res.json({ ok: true, data: { codigos }, user: usuarioParaElFrontend({ ...cuenta, totp_activo: true }), message: "Verificación en dos pasos activada." });
    } catch (err) {
        handleError(res, err, "Error activando los dos pasos");
    }
};

/** Cerrar sesión de verdad: las sesiones abiertas hasta ahora dejan de valer, en todos los dispositivos. */
export const cerrarSesion = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        if (req.user) await prisma.usuario.update({ where: { id: req.user.id }, data: { sesiones_desde: new Date() } });
        res.json({ ok: true, message: "Sesión cerrada." });
    } catch (err) {
        handleError(res, err, "Error cerrando la sesión");
    }
};

export const desactivar2fa = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { password } = req.body as { password: string };
        const cuenta = await miCuenta(req);
        if (!cuenta.totp_activo) throw new HttpError(400, "No tenés la verificación en dos pasos activa.");
        if (cuenta.rol.exige_2fa) {
            throw new HttpError(400, "Tu rol exige la verificación en dos pasos: no se puede desactivar. Si cambiaste de teléfono, pedile a un administrador que te la reinicie.");
        }
        if (!(await exigirPassword(req, res, cuenta, password))) return;

        await quitarDosPasos(cuenta.id);
        await auditLog({ req, accion: "desactivar_2fa", entidad: "usuario", entidad_id: cuenta.id, detalle: { email: cuenta.email } });
        res.json({ ok: true, user: usuarioParaElFrontend({ ...cuenta, totp_activo: false }), message: "Verificación en dos pasos desactivada." });
    } catch (err) {
        handleError(res, err, "Error desactivando los dos pasos");
    }
};

/** Códigos de recuperación nuevos: los anteriores dejan de valer. */
export const regenerarCodigos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { password } = req.body as { password: string };
        const cuenta = await miCuenta(req);
        if (!cuenta.totp_activo) throw new HttpError(400, "Primero activá la verificación en dos pasos.");
        if (!(await exigirPassword(req, res, cuenta, password))) return;

        const codigos = await generarCodigosDeRecuperacion(cuenta.id);
        await auditLog({ req, accion: "regenerar_codigos_2fa", entidad: "usuario", entidad_id: cuenta.id, detalle: { email: cuenta.email } });
        res.json({ ok: true, data: { codigos } });
    } catch (err) {
        handleError(res, err, "Error generando los códigos de recuperación");
    }
};
