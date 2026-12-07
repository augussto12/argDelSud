import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError } from "../../shared/utils/httpError";
import { parseFecha } from "../../shared/utils/fechas";
import { generarCuotasDelSocio } from "../cuotas/generacion.service";
import { queryBool, queryString } from "../../shared/utils/parseQuery";
import { esProfesor, filtroAlumnos, filtroInscripciones } from "../../shared/utils/alcanceProfesor";
import {
    crearFamilia, darDeBajaSiNoQuedaNadie, DatosResponsable, familiaParaSumarSocio, familiaPorDefecto,
} from "../familias/familias.service";

const ERRORES = {
    notFound: "Alumno no encontrado.",
    conflict: "Ya existe un alumno con ese DNI.",
};

/** La familia del socio, como se muestra al lado de su nombre. */
const FAMILIA_BREVE = { select: { id: true, nombre: true } } as const;

interface FamiliaNueva {
    nombre?: string | null;
    direccion?: string | null;
    responsable?: DatosResponsable;
}

export const getAlumnos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);

        // Un profesor solo ve a los alumnos inscriptos en sus talleres (y solo esas inscripciones)
        const where: any = { ...filtroAlumnos(req) };
        if (activo !== undefined) where.activo = activo;
        if (search) {
            where.OR = [
                { nombre: { contains: search, mode: "insensitive" as const } },
                { apellido: { contains: search, mode: "insensitive" as const } },
                { dni: { contains: search } },
            ];
        }

        const alumnos = await prisma.alumno.findMany({
            where,
            orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
            include: {
                familia: FAMILIA_BREVE,
                inscripciones: {
                    where: { activa: true, ...filtroInscripciones(req) },
                    include: { taller: { select: { id: true, nombre: true } } },
                },
            },
        });

        res.json({ ok: true, data: alumnos });
    } catch (err) {
        handleError(res, err, "Error obteniendo alumnos");
    }
};

export const getAlumnoById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const alumno = await prisma.alumno.findFirst({
            where: { id, ...filtroAlumnos(req) },
            include: {
                familia: FAMILIA_BREVE,
                inscripciones: esProfesor(req)
                    // Un profesor no ve cuotas ni becas: solo en qué talleres suyos está el alumno
                    ? { where: filtroInscripciones(req), include: { taller: true } }
                    : {
                        include: {
                            taller: true,
                            // Las cuotas y las becas son de quien tiene esos permisos, no de cualquiera que ve alumnos
                            ...(req.user!.permisos.has("cuotas.ver") ? { cuotas: { orderBy: [{ anio: "desc" as const }, { mes: "desc" as const }], take: 12 } } : {}),
                            ...(req.user!.permisos.has("descuentos.ver") ? {
                                descuentos: {
                                    where: { activo: true },
                                    select: { id: true, porcentaje: true, monto_fijo: true, motivo: true, fecha_inicio: true, fecha_fin: true, tipo: { select: { nombre: true } } },
                                },
                            } : {}),
                        },
                    },
            },
        });

        if (!alumno) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        res.json({ ok: true, data: alumno });
    } catch (err) {
        handleError(res, err, "Error obteniendo alumno", ERRORES);
    }
};

export const createAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { familia_id, familia_nueva, ...resto } = req.body as { familia_id?: number; familia_nueva?: FamiliaNueva } & Record<string, any>;
        const data = { ...resto, fecha_nacimiento: parseFecha(resto.fecha_nacimiento)! } as Record<string, any> & {
            nombre: string; apellido: string; dni: string; fecha_nacimiento: Date;
        };

        const existing = await prisma.alumno.findUnique({ where: { dni: data.dni } });
        if (existing) {
            res.status(409).json({
                ok: false,
                message: existing.activo
                    ? ERRORES.conflict
                    : "Ya existe un alumno con ese DNI, pero está desactivado. Buscalo en \"Inactivos\" y reactivalo.",
            });
            return;
        }

        // Todo socio pertenece a una familia: la elegida, la que se cargó en el formulario
        // o, si no vino ninguna, una propia armada con los datos que haya.
        const alumno = await prisma.$transaction(async (tx) => {
            let familiaId = familia_id;
            if (familiaId) {
                await familiaParaSumarSocio(tx, familiaId);
            } else {
                const porDefecto = familiaPorDefecto(data);
                const familia = await crearFamilia(tx, familia_nueva
                    ? {
                        nombre: familia_nueva.nombre || data.apellido,
                        direccion: familia_nueva.direccion ?? data.direccion,
                        responsables: familia_nueva.responsable ? [familia_nueva.responsable] : porDefecto.responsables,
                    }
                    : porDefecto);
                familiaId = familia.id;
            }
            return tx.alumno.create({ data: { ...(data as any), familia_id: familiaId }, include: { familia: FAMILIA_BREVE } });
        });

        await auditLog({
            req, accion: 'crear', entidad: 'alumno', entidad_id: alumno.id,
            detalle: { nombre: alumno.nombre, apellido: alumno.apellido, dni: alumno.dni, familia_id: alumno.familia_id, familia_nueva: !familia_id },
        });
        // Si el club cobra cuota social, la de este mes nace con el alta
        await generarCuotasDelSocio(alumno.id);
        res.status(201).json({ ok: true, data: alumno });
    } catch (err) {
        handleError(res, err, "Error creando alumno", ERRORES);
    }
};

export const updateAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { familia_id, ...data } = req.body as { familia_id?: number } & Record<string, any>;
        if (data.fecha_nacimiento) data.fecha_nacimiento = parseFecha(data.fecha_nacimiento);

        const previo = await prisma.alumno.findUnique({ where: { id }, select: { familia_id: true } });
        if (!previo) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        const cambiaDeFamilia = familia_id !== undefined && familia_id !== previo.familia_id;

        const alumno = await prisma.$transaction(async (tx) => {
            if (cambiaDeFamilia) await familiaParaSumarSocio(tx, familia_id!);
            const actualizado = await tx.alumno.update({
                where: { id },
                data: { ...data, ...(cambiaDeFamilia ? { familia_id } : {}) },
                include: { familia: FAMILIA_BREVE },
            });
            // Sus cuotas y pagos quedan con él. La familia que deja, si quedó sin nadie, se da de baja sola.
            if (cambiaDeFamilia && previo.familia_id) await darDeBajaSiNoQuedaNadie(tx, previo.familia_id);
            if (actualizado.familia_id) {
                // Reactivar a un socio reactiva a su familia; darlo de baja, si era el último, la da de baja
                if (req.body.activo === true) await tx.familia.updateMany({ where: { id: actualizado.familia_id, activo: false }, data: { activo: true } });
                if (req.body.activo === false) await darDeBajaSiNoQuedaNadie(tx, actualizado.familia_id);
            }
            return actualizado;
        });
        // Si la edición lo desactiva, aplica la misma baja de inscripciones que el DELETE
        if (req.body.activo === false) await darDeBajaInscripciones(id);

        const accion = req.body.activo === true ? 'reactivar' : req.body.activo === false ? 'desactivar' : 'editar';
        await auditLog({
            req, accion, entidad: 'alumno', entidad_id: id,
            detalle: { ...req.body, ...(cambiaDeFamilia ? { familia_anterior: previo.familia_id } : {}) },
        });
        res.json({ ok: true, data: alumno });
    } catch (err) {
        handleError(res, err, "Error actualizando alumno", ERRORES);
    }
};

async function darDeBajaInscripciones(alumnoId: number): Promise<number> {
    const { count } = await prisma.inscripcion.updateMany({
        where: { alumno_id: alumnoId, activa: true },
        data: { activa: false },
    });
    return count;
}

/**
 * Baja lógica del alumno. También da de baja sus inscripciones activas: así libera
 * cupo, deja de aparecer en las listas de asistencia y no se le generan cuotas nuevas.
 * Las cuotas ya generadas (y su deuda) se conservan. Si era el último socio activo de su
 * familia, la familia pasa a "Inactivas" (con su deuda a la vista).
 */
export const deleteAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);

        const familiaDadaDeBaja = await prisma.$transaction(async (tx) => {
            const alumno = await tx.alumno.update({ where: { id }, data: { activo: false }, select: { familia_id: true } });
            // Si era el último socio activo de su familia, la familia también queda dada de baja
            return alumno.familia_id ? darDeBajaSiNoQuedaNadie(tx, alumno.familia_id) : false;
        });
        const inscripcionesBaja = await darDeBajaInscripciones(id);

        await auditLog({ req, accion: 'desactivar', entidad: 'alumno', entidad_id: id, detalle: { inscripciones_dadas_de_baja: inscripcionesBaja, familia_dada_de_baja: familiaDadaDeBaja } });
        res.json({ ok: true, message: "Alumno desactivado.", data: { inscripcionesBaja } });
    } catch (err) {
        handleError(res, err, "Error desactivando alumno", ERRORES);
    }
};
