import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../../prismaClient";
import { config } from "../config/app.config";
import logger from "../utils/logger";

export interface UserPayload {
    id: number;
    email: string;
    rol: string;
    /** Ficha de profesor vinculada (solo rol "profesor"). Define qué cursos y alumnos ve. */
    profesorId?: number | null;
}

export interface AuthRequest extends Request {
    user?: UserPayload;
}

/**
 * Verifica el JWT y carga el usuario desde la base.
 *
 * Códigos:
 *  - 401 → no hay sesión válida (sin token, token vencido/inválido, usuario desactivado).
 *          El frontend cierra sesión y manda al login.
 *  - 403 → hay sesión pero el rol no alcanza (ver authorizeRole).
 */
export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
        res.status(401).json({ ok: false, message: "Acceso denegado. Token requerido." });
        return;
    }

    let decoded: UserPayload;
    try {
        decoded = jwt.verify(token, config.jwt.secret, { algorithms: [config.jwt.algorithm] }) as UserPayload;
    } catch {
        res.status(401).json({ ok: false, message: "Tu sesión venció. Volvé a iniciar sesión." });
        return;
    }

    try {
        // El rol y el estado se leen de la base en cada request: si a alguien le cambian
        // el rol o lo desactivan, aplica al instante y no cuando venza el token.
        const usuario = await prisma.usuario.findUnique({
            where: { id: decoded.id },
            select: { id: true, email: true, activo: true, profesor_id: true, rol: { select: { nombre: true } } },
        });

        if (!usuario || !usuario.activo) {
            res.status(401).json({ ok: false, message: "Usuario desactivado." });
            return;
        }

        req.user = { id: usuario.id, email: usuario.email, rol: usuario.rol.nombre, profesorId: usuario.profesor_id };
        next();
    } catch (err) {
        logger.error({ err }, "Error verificando usuario autenticado");
        res.status(500).json({ ok: false, message: "Error interno del servidor." });
    }
};

export const authorizeRole = (roles: string[]) => {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
        if (!req.user || !roles.includes(req.user.rol)) {
            res.status(403).json({ ok: false, message: "No tenés permisos para realizar esta acción." });
            return;
        }
        next();
    };
};

/** Roles con acceso a administración y tesorería. */
export const ROLES_ADMIN = ["superadmin", "admin"];

/**
 * Personal del club. El rol "socio" (portal) queda afuera: un socio solo puede usar
 * /api/portal, nunca los listados internos de alumnos, profesores, talleres o asistencia.
 *
 * Ojo: que un profesor pase este filtro no significa que vea todo. Los controladores
 * le acotan los datos a sus propios cursos (ver shared/utils/alcanceProfesor.ts).
 */
export const ROLES_STAFF = ["superadmin", "admin", "profesor"];

export const ROL_PROFESOR = "profesor";

/** Usuarios del portal del socio. */
export const ROL_SOCIO = "socio";
