import { Response } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import prisma from "../../prismaClient";
import { AuthRequest, SELECT_ACCESO_ROL, accesoDeRol } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { config } from "../../shared/config/app.config";
import { handleError } from "../../shared/utils/httpError";

export const login = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { email, password } = req.body;

        // Búsqueda sin distinguir mayúsculas: "Admin@club.com" y "admin@club.com" son el mismo usuario
        const usuario = await prisma.usuario.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
            include: { rol: { select: SELECT_ACCESO_ROL } },
        });

        if (!usuario || !usuario.activo) {
            res.status(401).json({ ok: false, message: "Email o contraseña incorrectos." });
            return;
        }

        const passwordMatch = await bcrypt.compare(password, usuario.password);
        if (!passwordMatch) {
            res.status(401).json({ ok: false, message: "Email o contraseña incorrectos." });
            return;
        }

        const token = jwt.sign(
            { id: usuario.id, email: usuario.email, rol: usuario.rol.nombre },
            config.jwt.secret,
            { expiresIn: config.jwt.expiresIn, algorithm: config.jwt.algorithm }
        );

        const acceso = accesoDeRol(usuario.rol);

        // Simular user en req para el auditLog
        req.user = { id: usuario.id, email: usuario.email, rol: usuario.rol.nombre, profesorId: usuario.profesor_id, ...acceso };
        await auditLog({ req, accion: 'login', entidad: 'usuario', entidad_id: usuario.id, detalle: { email: usuario.email } });

        res.json({
            ok: true,
            token,
            user: {
                id: usuario.id,
                nombre: usuario.nombre,
                email: usuario.email,
                rol: usuario.rol.nombre,
                // El frontend los usa para armar el menú; quien decide siempre es el servidor
                permisos: [...acceso.permisos],
                alcance: acceso.alcance,
            },
        });
    } catch (err) {
        handleError(res, err, "Error en login");
    }
};

export const me = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        if (!req.user) {
            res.status(401).json({ ok: false, message: "No autenticado." });
            return;
        }

        const usuario = await prisma.usuario.findUnique({
            where: { id: req.user.id },
            include: { rol: { select: SELECT_ACCESO_ROL } },
        });

        if (!usuario || !usuario.activo) {
            res.status(401).json({ ok: false, message: "Usuario desactivado." });
            return;
        }

        res.json({
            ok: true,
            user: {
                id: usuario.id,
                nombre: usuario.nombre,
                email: usuario.email,
                rol: usuario.rol.nombre,
                permisos: [...req.user.permisos],
                alcance: req.user.alcance,
            },
        });
    } catch (err) {
        handleError(res, err, "Error en /me");
    }
};
