import { Request, Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import {
    calcularEstadoDeCuenta, cuotasDeAlumno, cuotasParaLaFamilia, estadoDeCuentaDeFilas, haceDias, idsDeAlumnosDelUsuario,
    leerTokenDeCarnet, resumenDeAsistencia, talleresDeAlumno, tokenDeCarnet,
} from "./portal.service";
import { leerConfiguracion } from "../cuotas/configuracion.service";

/**
 * Regla de seguridad del portal: un socio solo ve a los alumnos que tiene vinculados.
 * Si pide otro, la respuesta es 404 (no 403), para no confirmar que ese alumno existe.
 */
async function exigirAlumnoPropio(req: AuthRequest): Promise<number> {
    const alumnoId = parseId(req.params.id, "alumno");
    const propios = await idsDeAlumnosDelUsuario(req.user!.id);
    if (!propios.includes(alumnoId)) throw new HttpError(404, "Alumno no encontrado.");
    return alumnoId;
}

// ─── Inicio: todo lo que la familia necesita de un vistazo ───

export const getResumen = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const ids = await idsDeAlumnosDelUsuario(req.user!.id);

        const [config, usuario, alumnosBase, novedades] = await Promise.all([
            leerConfiguracion(),
            prisma.usuario.findUnique({ where: { id: req.user!.id }, select: { nombre: true, email: true } }),
            prisma.alumno.findMany({
                where: { id: { in: ids } },
                select: { id: true, nombre: true, apellido: true, dni: true, activo: true },
                orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
            }),
            prisma.novedad.findMany({
                where: { activo: true },
                orderBy: { creado_at: "desc" },
                take: 5,
                select: { id: true, titulo: true, contenido: true, creado_at: true },
            }),
        ]);

        const alumnos = await Promise.all(
            alumnosBase.map(async (a) => {
                const [talleres, cuotas, asistencia] = await Promise.all([
                    talleresDeAlumno(a.id),
                    cuotasDeAlumno(a.id),
                    resumenDeAsistencia(a.id, 60),
                ]);
                return {
                    ...a,
                    carnetToken: tokenDeCarnet(a.id),
                    talleres,
                    // Contado como lo ve la familia: con la social sumada a la actividad, es una sola cuota por mes
                    cuenta: estadoDeCuentaDeFilas(cuotasParaLaFamilia(cuotas, config.mostrar_social_familias)),
                    asistencia,
                };
            })
        );

        res.json({ ok: true, data: { usuario, alumnos, novedades } });
    } catch (err) {
        handleError(res, err, "Error obteniendo el resumen del portal");
    }
};

// ─── Cuotas y pagos de un alumno propio ─────────────────────

export const getCuotasDeAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const alumnoId = await exigirAlumnoPropio(req);
        const [cuotas, config] = await Promise.all([cuotasDeAlumno(alumnoId), leerConfiguracion()]);

        const data = cuotasParaLaFamilia(cuotas, config.mostrar_social_familias);

        res.json({ ok: true, data, resumen: estadoDeCuentaDeFilas(data) });
    } catch (err) {
        handleError(res, err, "Error obteniendo cuotas del portal");
    }
};

// ─── Asistencia de un alumno propio (últimos 90 días) ───────

export const getAsistenciaDeAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const alumnoId = await exigirAlumnoPropio(req);

        const [registros, resumen] = await Promise.all([
            prisma.asistencia.findMany({
                where: { alumno_id: alumnoId, fecha: { gte: haceDias(90) } },
                select: { id: true, fecha: true, presente: true, taller: { select: { id: true, nombre: true } } },
                orderBy: { fecha: "desc" },
            }),
            resumenDeAsistencia(alumnoId, 90),
        ]);

        res.json({ ok: true, data: registros, resumen });
    } catch (err) {
        handleError(res, err, "Error obteniendo asistencia del portal");
    }
};

// ─── Novedades publicadas ───────────────────────────────────

export const getNovedades = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const novedades = await prisma.novedad.findMany({
            where: { activo: true },
            orderBy: { creado_at: "desc" },
            take: 30,
            select: { id: true, titulo: true, contenido: true, creado_at: true },
        });
        res.json({ ok: true, data: novedades });
    } catch (err) {
        handleError(res, err, "Error obteniendo novedades");
    }
};

// ─── Verificación pública del carnet (la abre quien escanea el QR) ───
// Sin login. Muestra lo mínimo: nombre, final del DNI y si está activo y al día.

export const verificarCarnet = async (req: Request, res: Response): Promise<void> => {
    try {
        const raw = req.params.token;
        const alumnoId = leerTokenDeCarnet(Array.isArray(raw) ? raw[0] : raw);
        if (alumnoId === null) {
            res.status(404).json({ ok: false, message: "Carnet inválido." });
            return;
        }

        const alumno = await prisma.alumno.findUnique({
            where: { id: alumnoId },
            select: { nombre: true, apellido: true, dni: true, activo: true },
        });
        if (!alumno) {
            res.status(404).json({ ok: false, message: "Carnet inválido." });
            return;
        }

        const [cuotas, talleres] = await Promise.all([cuotasDeAlumno(alumnoId), talleresDeAlumno(alumnoId)]);
        const cuenta = calcularEstadoDeCuenta(cuotas);

        res.json({
            ok: true,
            data: {
                nombre: alumno.nombre,
                apellido: alumno.apellido,
                // Un socio cargado sin documento no tiene terminación para mostrar
                dniFinal: alumno.dni ? alumno.dni.slice(-3) : null,
                activo: alumno.activo,
                alDia: cuenta.alDia,
                actividades: talleres.map((t) => t.nombre),
                verificadoAt: new Date().toISOString(),
            },
        });
    } catch (err) {
        handleError(res, err, "Error verificando carnet");
    }
};
