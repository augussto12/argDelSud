import { Request, Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import {
    calcularEstadoDeCuenta, cuotasDeAlumno, haceDias, idsDeAlumnosDelUsuario,
    leerTokenDeCarnet, resumenDeAsistencia, talleresDeAlumno, tokenDeCarnet,
} from "./portal.service";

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

        const [usuario, alumnosBase, novedades] = await Promise.all([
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
                    cuenta: calcularEstadoDeCuenta(cuotas),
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
        const cuotas = await cuotasDeAlumno(alumnoId);

        const data = cuotas.map((c) => {
            const abonado = c.pagos.reduce((s, p) => s + Number(p.monto_abonado), 0);
            const saldo = c.estado === "pendiente" ? Math.max(0, Number(c.monto_final) - abonado) : 0;
            return {
                id: c.id,
                mes: c.mes,
                anio: c.anio,
                taller: c.inscripcion.taller.nombre,
                monto_original: c.monto_original,
                descuento_aplicado: c.descuento_aplicado,
                monto_final: c.monto_final,
                abonado: Math.round(abonado * 100) / 100,
                saldo: Math.round(saldo * 100) / 100,
                estado: c.estado,
                pagos: c.pagos,
            };
        });

        res.json({ ok: true, data, resumen: calcularEstadoDeCuenta(cuotas) });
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
                dniFinal: alumno.dni.slice(-3),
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
