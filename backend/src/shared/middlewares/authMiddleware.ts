import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../../prismaClient";
import { config } from "../config/app.config";
import logger from "../utils/logger";
import { Permiso, TODOS_LOS_PERMISOS, esPermiso } from "../permisos/catalogo";

export type Alcance = "todo" | "asignados";

export interface UserPayload {
    id: number;
    email: string;
    rol: string;
    /** Ficha de profesor del usuario. Con alcance "asignados" define qué talleres y alumnos ve. */
    profesorId?: number | null;
    /** Permisos efectivos: los de su rol. Superadmin tiene siempre todos. */
    permisos: ReadonlySet<Permiso>;
    /** "todo" = ve todo el club · "asignados" = ve solo sus talleres y sus alumnos. */
    alcance: Alcance;
}

export interface AuthRequest extends Request {
    user?: UserPayload;
}

export const ROL_SUPERADMIN = "superadmin";
export const ROL_PROFESOR = "profesor";
/** Usuarios del portal del socio. */
export const ROL_SOCIO = "socio";

/** Lo que hay que leer de un rol para saber qué puede hacer quien lo tiene. */
export const SELECT_ACCESO_ROL = {
    nombre: true,
    alcance: true,
    activo: true,
    permisos: { where: { activo: true }, select: { permiso: true } },
} as const;

type RolConAcceso = { nombre: string; alcance: string; activo: boolean; permisos: { permiso: string }[] };

/**
 * Permisos y alcance que da un rol.
 *  - superadmin: todos los permisos del catálogo, siempre (no depende de filas en la base).
 *  - un rol desactivado no da ningún permiso.
 *  - se ignoran claves guardadas que ya no existen en el catálogo.
 */
export function accesoDeRol(rol: RolConAcceso): { permisos: ReadonlySet<Permiso>; alcance: Alcance } {
    if (rol.nombre === ROL_SUPERADMIN) return { permisos: new Set(TODOS_LOS_PERMISOS), alcance: "todo" };
    if (!rol.activo) return { permisos: new Set(), alcance: "asignados" };
    return {
        permisos: new Set(rol.permisos.map((p) => p.permiso).filter(esPermiso)),
        alcance: rol.alcance === "asignados" ? "asignados" : "todo",
    };
}

/**
 * Verifica el JWT y carga el usuario desde la base.
 *
 * Códigos:
 *  - 401 → no hay sesión válida (sin token, token vencido/inválido, usuario desactivado).
 *          El frontend cierra sesión y manda al login.
 *  - 403 → hay sesión pero no alcanza el permiso (ver requierePermiso).
 *  - 403 con `codigo` → la cuenta tiene algo pendiente antes de poder usar el sistema:
 *          "cambiar_password" (la contraseña la puso otra persona o es corta) o
 *          "activar_2fa" (su rol exige la verificación en dos pasos). Mientras tanto solo
 *          responden las rutas de /api/auth, que son las que permiten resolverlo.
 */
export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
        res.status(401).json({ ok: false, message: "Acceso denegado. Token requerido." });
        return;
    }

    let decoded: { id: number; iat?: number; proposito?: string };
    try {
        decoded = jwt.verify(token, config.jwt.secret, { algorithms: [config.jwt.algorithm] }) as { id: number; iat?: number; proposito?: string };
    } catch {
        res.status(401).json({ ok: false, message: "Tu sesión venció. Volvé a iniciar sesión." });
        return;
    }

    // El "desafío" del segundo paso del ingreso no es una sesión: no abre ninguna ruta
    if (decoded.proposito) {
        res.status(401).json({ ok: false, message: "Acceso denegado. Token requerido." });
        return;
    }

    try {
        // El rol, sus permisos y el estado se leen de la base en cada request: si a alguien le
        // cambian el rol, le editan los permisos o lo desactivan, aplica al instante y no
        // cuando venza el token.
        const usuario = await prisma.usuario.findUnique({
            where: { id: decoded.id },
            select: {
                id: true, email: true, activo: true, profesor_id: true,
                debe_cambiar_password: true, password_cambiada_at: true, sesiones_desde: true, totp_activo: true,
                rol: { select: { ...SELECT_ACCESO_ROL, exige_2fa: true } },
            },
        });

        if (!usuario || !usuario.activo) {
            res.status(401).json({ ok: false, message: "Usuario desactivado." });
            return;
        }

        // Al cambiar la contraseña (o cuando un administrador la blanquea), las sesiones abiertas
        // antes dejan de valer. El segundo de margen es porque el token guarda la hora sin milisegundos.
        if (usuario.password_cambiada_at && decoded.iat !== undefined && decoded.iat * 1000 < usuario.password_cambiada_at.getTime() - 1000) {
            res.status(401).json({ ok: false, message: "Tu sesión venció porque se cambió la contraseña. Volvé a iniciar sesión." });
            return;
        }

        // Lo mismo al cerrar sesión, o cuando un administrador reinicia los dos pasos
        if (usuario.sesiones_desde && decoded.iat !== undefined && decoded.iat * 1000 < usuario.sesiones_desde.getTime() - 1000) {
            res.status(401).json({ ok: false, message: "Tu sesión se cerró. Volvé a iniciar sesión." });
            return;
        }

        // Con algo pendiente solo se llega a /api/auth: ahí se cambia la contraseña y se activan los dos pasos
        const pendiente = usuario.debe_cambiar_password ? "cambiar_password"
            : usuario.rol.exige_2fa && !usuario.totp_activo ? "activar_2fa" : null;
        if (pendiente && !req.originalUrl.startsWith("/api/auth/")) {
            res.status(403).json({
                ok: false,
                codigo: pendiente,
                message: pendiente === "cambiar_password"
                    ? "Antes de seguir tenés que elegir una contraseña nueva."
                    : "Tu rol exige la verificación en dos pasos: activala para seguir.",
            });
            return;
        }

        req.user = {
            id: usuario.id,
            email: usuario.email,
            rol: usuario.rol.nombre,
            profesorId: usuario.profesor_id,
            ...accesoDeRol(usuario.rol),
        };
        next();
    } catch (err) {
        logger.error({ err }, "Error verificando usuario autenticado");
        res.status(500).json({ ok: false, message: "Error interno del servidor." });
    }
};

const sinPermiso = (res: Response): void => {
    res.status(403).json({ ok: false, message: "No tenés permisos para realizar esta acción." });
};

/**
 * Exige un permiso del catálogo. Es la forma normal de proteger una ruta:
 *
 *     router.post("/", requierePermiso("socios.gestionar"), validate(schema), crear);
 */
export const requierePermiso = (permiso: Permiso) => {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
        if (!req.user || !req.user.permisos.has(permiso)) return sinPermiso(res);
        next();
    };
};

/**
 * Solo para usuarios que trabajan con grupos asignados (alcance "asignados"): la vista
 * "Mis cursos". Quien ve todo el club usa Talleres y Asistencia.
 */
export const requiereAlcanceAsignado = (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user || req.user.alcance !== "asignados") return sinPermiso(res);
    next();
};

/**
 * Solo para quien ve todo el club (alcance "todo"). Se usa en lo que no tiene sentido
 * acotar a "mis grupos", como las familias: teléfonos, domicilios y deuda.
 */
export const requiereAlcanceTodo = (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user || req.user.alcance !== "todo") return sinPermiso(res);
    next();
};

/**
 * Exige un rol por nombre. Queda solo para los roles del sistema que no se arman con
 * permisos: el portal del socio (ROL_SOCIO). Para todo lo demás usar requierePermiso.
 */
export const authorizeRole = (roles: string[]) => {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
        if (!req.user || !roles.includes(req.user.rol)) return sinPermiso(res);
        next();
    };
};
