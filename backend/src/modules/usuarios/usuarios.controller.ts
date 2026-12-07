import { Response } from "express";
import bcrypt from "bcrypt";
import prisma from "../../prismaClient";
import { AuthRequest, ROL_SOCIO, ROL_SUPERADMIN } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { queryBool, queryString } from "../../shared/utils/parseQuery";
import { config } from "../../shared/config/app.config";
import { asegurarPerfilDeProfesor, ResultadoPerfil } from "./perfilProfesor";
import { problemaDePassword } from "../../shared/seguridad/password";
import { quitarDosPasos } from "../auth/cuenta.service";

const ERRORES = {
    notFound: "Usuario no encontrado.",
    conflict: "Ya existe un usuario con ese email.",
    invalidReference: "El rol seleccionado no existe.",
};

const SELECT_USUARIO = {
    id: true,
    nombre: true,
    email: true,
    activo: true,
    creado_at: true,
    // Estado de la cuenta: si tiene que cambiar la contraseña, si usa dos pasos y si está bloqueada
    debe_cambiar_password: true,
    totp_activo: true,
    bloqueado_hasta: true,
    ultimo_ingreso_at: true,
    rol: { select: { id: true, nombre: true, alcance: true, exige_2fa: true } },
    // Solo los usuarios que trabajan con sus grupos (rol con alcance "asignados"): su ficha y cuántos talleres activos dictan
    profesor: {
        select: {
            id: true, nombre: true, apellido: true,
            _count: { select: { talleres: { where: { activo: true } } } },
        },
    },
} as const;

async function verificarEmailLibre(email: string, exceptoId?: number): Promise<void> {
    const existente = await prisma.usuario.findFirst({
        where: { email: { equals: email, mode: "insensitive" }, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
        select: { id: true },
    });
    if (existente) throw new HttpError(409, ERRORES.conflict);
}

const SELECT_ROL_ASIGNABLE = {
    id: true, nombre: true, activo: true, alcance: true,
    permisos: { where: { activo: true }, select: { permiso: true } },
} as const;

/**
 * Sin escalada de permisos: nadie administra a quien puede más que él. No le asigna ese
 * rol a nadie, ni le cambia la contraseña o los datos a un usuario que lo tiene.
 * Superadmin no tiene este límite.
 */
function exigirRolAlAlcance(req: AuthRequest, rol: { nombre: string; permisos: { permiso: string }[] }, mensaje: string): void {
    if (req.user?.rol === ROL_SUPERADMIN) return;
    const propios: ReadonlySet<string> = req.user?.permisos ?? new Set<string>();
    const excede = rol.nombre === ROL_SUPERADMIN || rol.permisos.some((p) => !propios.has(p.permiso));
    if (excede) throw new HttpError(403, mensaje);
}

async function verificarRol(req: AuthRequest, rolId: number): Promise<void> {
    const rol = await prisma.rol.findUnique({ where: { id: rolId }, select: SELECT_ROL_ASIGNABLE });
    if (!rol) throw new HttpError(400, ERRORES.invalidReference);
    if (rol.nombre === ROL_SOCIO) {
        throw new HttpError(400, "Los accesos de socios se crean desde \"Portal del Socio\", vinculados a sus alumnos.");
    }
    if (!rol.activo) throw new HttpError(400, "Ese rol está dado de baja. Elegí otro.");
    exigirRolAlAlcance(req, rol, "No podés asignar un rol con más permisos que los tuyos.");
}

/** Corta si quien hace el pedido intenta modificar a un usuario con más permisos que él. */
async function verificarPuedeAdministrar(req: AuthRequest, usuarioId: number): Promise<void> {
    if (req.user?.rol === ROL_SUPERADMIN) return;
    const objetivo = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { rol: { select: SELECT_ROL_ASIGNABLE } } });
    if (!objetivo) return; // el 404 lo informa quien llama
    exigirRolAlAlcance(req, objetivo.rol, "No podés modificar a un usuario con más permisos que los tuyos.");
}

/** El sistema nunca puede quedarse sin un superadmin activo (nadie podría administrar usuarios). */
async function verificarQuedaOtroSuperadmin(usuarioId: number): Promise<void> {
    const usuario = await prisma.usuario.findUnique({
        where: { id: usuarioId },
        select: { activo: true, rol: { select: { nombre: true } } },
    });
    if (!usuario || usuario.rol.nombre !== "superadmin" || !usuario.activo) return;

    const otros = await prisma.usuario.count({
        where: { id: { not: usuarioId }, activo: true, rol: { nombre: "superadmin" } },
    });
    if (otros === 0) {
        throw new HttpError(400, "Es el único superadmin activo. Asigná otro superadmin antes de cambiarlo.");
    }
}

// ─── Listar usuarios ────────────────────────────────────────

export const getUsuarios = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);

        // Los usuarios del portal (rol socio) se administran en "Portal del Socio", no acá
        const where: any = { rol: { nombre: { not: ROL_SOCIO } } };
        if (activo !== undefined) where.activo = activo;
        if (search) {
            where.OR = [
                { nombre: { contains: search, mode: "insensitive" as const } },
                { email: { contains: search, mode: "insensitive" as const } },
            ];
        }

        const usuarios = await prisma.usuario.findMany({
            where,
            orderBy: [{ activo: "desc" }, { nombre: "asc" }],
            select: SELECT_USUARIO,
        });

        res.json({ ok: true, data: usuarios });
    } catch (err) {
        handleError(res, err, "Error obteniendo usuarios");
    }
};

// ─── Obtener usuario por ID ─────────────────────────────────

export const getUsuarioById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const usuario = await prisma.usuario.findUnique({ where: { id }, select: SELECT_USUARIO });

        // Los accesos de las familias se administran en «Portal del Socio», con su propio permiso
        if (!usuario || usuario.rol.nombre === ROL_SOCIO) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        res.json({ ok: true, data: usuario });
    } catch (err) {
        handleError(res, err, "Error obteniendo usuario", ERRORES);
    }
};

// ─── Crear usuario ──────────────────────────────────────────

export const createUsuario = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { nombre, email, password, rol_id } = req.body;

        await verificarEmailLibre(email);
        await verificarRol(req, rol_id);

        const problema = problemaDePassword(password, { email });
        if (problema) throw new HttpError(400, problema);
        const hashedPassword = await bcrypt.hash(password, config.bcrypt.saltRounds);

        const creado = await prisma.usuario.create({
            // La contraseña la eligió otra persona: es provisoria, y la cambia en su primer ingreso
            data: { nombre, email, password: hashedPassword, rol_id, debe_cambiar_password: true },
            select: { id: true, rol: { select: { nombre: true, alcance: true } } },
        });

        // Un usuario cuyo rol ve "solo sus grupos" (como profesor) necesita su ficha: se le asocia o se le crea
        let perfilProfesor: ResultadoPerfil | undefined;
        if (creado.rol.alcance === "asignados") perfilProfesor = await asegurarPerfilDeProfesor(creado.id);

        const usuario = await prisma.usuario.findUniqueOrThrow({ where: { id: creado.id }, select: SELECT_USUARIO });

        await auditLog({
            req, accion: 'crear', entidad: 'usuario', entidad_id: usuario.id,
            detalle: { nombre, email, rol: usuario.rol.nombre, ...(perfilProfesor ? { ficha_profesor: perfilProfesor.origen } : {}) },
        });

        res.status(201).json({ ok: true, data: usuario, perfilProfesor });
    } catch (err) {
        handleError(res, err, "Error creando usuario", ERRORES);
    }
};

// ─── Actualizar usuario ─────────────────────────────────────

export const updateUsuario = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { desbloquear, reiniciar_2fa, ...resto } = req.body as { desbloquear?: boolean; reiniciar_2fa?: boolean } & Record<string, any>;
        const data: any = { ...resto };

        const actual = await prisma.usuario.findUnique({ where: { id }, select: { id: true, rol_id: true, activo: true, email: true, rol: { select: { nombre: true } } } });
        // Los accesos de las familias se administran en «Portal del Socio», con su propio permiso
        if (!actual || actual.rol.nombre === ROL_SOCIO) throw new HttpError(404, ERRORES.notFound);
        await verificarPuedeAdministrar(req, id);

        const cambiaRol = data.rol_id !== undefined && data.rol_id !== actual.rol_id;
        const seDesactiva = data.activo === false && actual.activo;
        const esUnoMismo = req.user?.id === id;

        if (esUnoMismo && seDesactiva) throw new HttpError(400, "No podés desactivar tu propio usuario.");
        if (esUnoMismo && cambiaRol) throw new HttpError(400, "No podés cambiar tu propio rol. Pedile a otro superadmin que lo haga.");
        // Lo propio se cambia en «Mi cuenta», que pide la contraseña actual. Desde acá, a quien encuentre
        // una sesión abierta le alcanzaría para quedarse con la cuenta sin saber la contraseña.
        if (esUnoMismo && (data.password || reiniciar_2fa)) {
            throw new HttpError(400, "Tu contraseña y tu verificación en dos pasos se cambian desde «Mi cuenta», con tu contraseña actual.");
        }

        if (data.email) await verificarEmailLibre(data.email, id);
        if (cambiaRol) await verificarRol(req, data.rol_id);
        if (cambiaRol || seDesactiva) await verificarQuedaOtroSuperadmin(id);

        const cambioPassword = Boolean(data.password);
        if (data.password) {
            const problema = problemaDePassword(data.password, { email: data.email ?? actual.email });
            if (problema) throw new HttpError(400, problema);
            data.password = await bcrypt.hash(data.password, config.bcrypt.saltRounds);
            // Blanqueo: la contraseña que pone otra persona es provisoria. Las sesiones abiertas
            // de ese usuario dejan de valer y arranca sin intentos fallidos.
            data.debe_cambiar_password = !esUnoMismo;
            data.password_cambiada_at = new Date();
            data.intentos_fallidos = 0;
            data.bloqueado_hasta = null;
        }
        if (desbloquear) {
            data.intentos_fallidos = 0;
            data.bloqueado_hasta = null;
        }
        if (reiniciar_2fa) {
            await quitarDosPasos(id);
            // Si se reinician porque se perdió o robaron el teléfono, las sesiones abiertas dejan de valer
            data.sesiones_desde = new Date();
        }

        const actualizado = await prisma.usuario.update({ where: { id }, data, select: { id: true, rol: { select: { nombre: true, alcance: true } } } });

        // Si quedó con un rol que ve "solo sus grupos" y todavía no tenía ficha, se le asocia o se le crea
        let perfilProfesor: ResultadoPerfil | undefined;
        if (actualizado.rol.alcance === "asignados") {
            const perfil = await asegurarPerfilDeProfesor(id);
            if (perfil.origen !== "existente") perfilProfesor = perfil;
        }

        const usuario = await prisma.usuario.findUniqueOrThrow({ where: { id }, select: SELECT_USUARIO });

        const accion = data.activo === true && !actual.activo ? 'reactivar' : seDesactiva ? 'desactivar' : 'editar';
        await auditLog({
            req, accion, entidad: 'usuario', entidad_id: id,
            // Nunca se guarda la contraseña en la auditoría, solo que cambió
            detalle: {
                nombre: usuario.nombre, email: usuario.email, rol: usuario.rol.nombre,
                ...(cambioPassword ? { cambio_password: true } : {}),
                ...(desbloquear ? { desbloqueo: true } : {}),
                ...(reiniciar_2fa ? { reinicio_dos_pasos: true } : {}),
                ...(perfilProfesor ? { ficha_profesor: perfilProfesor.origen } : {}),
            },
        });

        res.json({ ok: true, data: usuario, perfilProfesor });
    } catch (err) {
        handleError(res, err, "Error actualizando usuario", ERRORES);
    }
};

// ─── Desactivar usuario ─────────────────────────────────────

export const deleteUsuario = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        if (req.user?.id === id) throw new HttpError(400, "No podés desactivar tu propio usuario.");
        const objetivo = await prisma.usuario.findUnique({ where: { id }, select: { rol: { select: { nombre: true } } } });
        if (!objetivo || objetivo.rol.nombre === ROL_SOCIO) throw new HttpError(404, ERRORES.notFound);
        await verificarPuedeAdministrar(req, id);
        await verificarQuedaOtroSuperadmin(id);

        await prisma.usuario.update({ where: { id }, data: { activo: false } });
        await auditLog({ req, accion: 'desactivar', entidad: 'usuario', entidad_id: id });
        res.json({ ok: true, message: "Usuario desactivado." });
    } catch (err) {
        handleError(res, err, "Error desactivando usuario", ERRORES);
    }
};

// ─── Obtener roles disponibles ──────────────────────────────

export const getRoles = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        // Los roles que se pueden asignar: activos y sin el del portal (ese se da desde "Portal del Socio")
        const roles = await prisma.rol.findMany({
            where: { nombre: { not: ROL_SOCIO }, activo: true },
            orderBy: { id: "asc" },
            select: { id: true, nombre: true, descripcion: true, alcance: true, tipo: true },
        });
        res.json({ ok: true, data: roles });
    } catch (err) {
        handleError(res, err, "Error obteniendo roles");
    }
};
