import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../middlewares/authMiddleware";
import { HttpError } from "./httpError";

/**
 * Alcance de los usuarios cuyo rol ve "solo sus grupos" (alcance "asignados"), como el
 * rol profesor que viene con el sistema.
 *
 * Ven únicamente los talleres que dictan y los alumnos inscriptos en ellos.
 * Un rol con alcance "todo" no tiene restricción: estos filtros devuelven {}.
 *
 * El alcance es independiente de los permisos: los permisos dicen qué puede hacer,
 * el alcance dice sobre qué datos.
 *
 * Un usuario con alcance "asignados" que todavía no tiene ficha de profesor no ve nada.
 */

export const esProfesor = (req: AuthRequest): boolean => req.user?.alcance === "asignados";

/** Id de profesor para filtrar. -1 nunca coincide con una fila: "sin vincular" = no ve nada. */
const idPropio = (req: AuthRequest): number => req.user?.profesorId ?? -1;

/** Filtro de talleres visibles para quien hace el pedido. */
export function filtroTalleres(req: AuthRequest): Prisma.TallerWhereInput {
    return esProfesor(req) ? { profesor_id: idPropio(req) } : {};
}

/** Filtro de inscripciones que un profesor puede ver: las de sus talleres. */
export function filtroInscripciones(req: AuthRequest): Prisma.InscripcionWhereInput {
    return esProfesor(req) ? { taller: { profesor_id: idPropio(req) } } : {};
}

/** Filtro de alumnos visibles: para un profesor, los inscriptos hoy en alguno de sus talleres. */
export function filtroAlumnos(req: AuthRequest): Prisma.AlumnoWhereInput {
    return esProfesor(req)
        ? { inscripciones: { some: { activa: true, taller: { profesor_id: idPropio(req) } } } }
        : {};
}

/**
 * Corta con 404 si un profesor pide un taller que no es suyo.
 * (404 y no 403: no se confirma que el taller exista.)
 */
export async function exigirTallerPropio(req: AuthRequest, tallerId: number): Promise<void> {
    if (!esProfesor(req)) return;
    const taller = await prisma.taller.findFirst({
        where: { id: tallerId, profesor_id: idPropio(req) },
        select: { id: true },
    });
    if (!taller) throw new HttpError(404, "Taller no encontrado.");
}

/**
 * Corta con 404 si un profesor pide un alumno que nunca estuvo en sus talleres.
 * Se aceptan inscripciones dadas de baja: sirve para consultar el historial de un ex alumno suyo.
 */
export async function exigirAlumnoPropio(req: AuthRequest, alumnoId: number): Promise<void> {
    if (!esProfesor(req)) return;
    const inscripcion = await prisma.inscripcion.findFirst({
        where: { alumno_id: alumnoId, taller: { profesor_id: idPropio(req) } },
        select: { id: true },
    });
    if (!inscripcion) throw new HttpError(404, "Alumno no encontrado.");
}
