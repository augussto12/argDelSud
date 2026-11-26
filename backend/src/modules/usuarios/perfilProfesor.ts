import prisma from "../../prismaClient";
import logger from "../../shared/utils/logger";
import { ROL_PROFESOR } from "../../shared/middlewares/authMiddleware";

/**
 * Un usuario con rol "profesor" ES un profesor: tiene su ficha (la de la pantalla
 * Profesores, a la que se le asignan los talleres). Nadie la vincula a mano.
 *
 * Al asignar el rol:
 *  1. si el usuario ya tiene ficha, se conserva (y se reactiva si estaba dada de baja);
 *  2. si en Profesores ya hay una ficha con su mismo email y sin usuario, es la misma
 *     persona: se queda con esa ficha y, por lo tanto, con sus talleres;
 *  3. si no, se crea una ficha nueva con su nombre. Los talleres se le asignan desde Talleres.
 *
 * Si más adelante al usuario le cambian el rol, la ficha no se toca: sigue siendo el
 * profesor de sus talleres, solo que deja de ver la vista de profesor.
 */

export interface ResultadoPerfil {
    profesorId: number;
    /** "existente": ya la tenía · "asociada": tomó la ficha con su email · "creada": ficha nueva */
    origen: "existente" | "asociada" | "creada";
    nombre: string;
    talleres: number;
}

/** "María José López" → { nombre: "María José", apellido: "López" } */
export function partirNombre(nombreCompleto: string): { nombre: string; apellido: string } {
    const partes = nombreCompleto.trim().split(/\s+/);
    if (partes.length < 2) return { nombre: partes[0] ?? "", apellido: "(completar)" };
    return { nombre: partes.slice(0, -1).join(" "), apellido: partes[partes.length - 1] };
}

export async function asegurarPerfilDeProfesor(usuarioId: number): Promise<ResultadoPerfil> {
    return prisma.$transaction(async (tx) => {
        const usuario = await tx.usuario.findUniqueOrThrow({
            where: { id: usuarioId },
            select: { id: true, nombre: true, email: true, profesor_id: true },
        });
        const contarTalleres = (profesorId: number) => tx.taller.count({ where: { profesor_id: profesorId, activo: true } });

        if (usuario.profesor_id) {
            const ficha = await tx.profesor.update({ where: { id: usuario.profesor_id }, data: { activo: true } });
            return { profesorId: ficha.id, origen: "existente", nombre: `${ficha.nombre} ${ficha.apellido}`, talleres: await contarTalleres(ficha.id) };
        }

        const mismaPersona = await tx.profesor.findFirst({
            where: { email: { equals: usuario.email, mode: "insensitive" }, usuario: null },
            orderBy: [{ activo: "desc" }, { id: "asc" }],
        });

        const ficha = mismaPersona
            ? await tx.profesor.update({ where: { id: mismaPersona.id }, data: { activo: true } })
            : await tx.profesor.create({ data: { ...partirNombre(usuario.nombre), email: usuario.email } });

        await tx.usuario.update({ where: { id: usuario.id }, data: { profesor_id: ficha.id } });

        return {
            profesorId: ficha.id,
            origen: mismaPersona ? "asociada" : "creada",
            nombre: `${ficha.nombre} ${ficha.apellido}`,
            talleres: await contarTalleres(ficha.id),
        };
    });
}

/**
 * Al arrancar: completa la ficha de los usuarios con rol profesor que todavía no la tienen
 * (usuarios creados antes de que existiera esta regla).
 */
export async function completarPerfilesDeProfesores(): Promise<void> {
    const pendientes = await prisma.usuario.findMany({
        where: { profesor_id: null, rol: { nombre: ROL_PROFESOR } },
        select: { id: true, email: true },
    });
    for (const u of pendientes) {
        const r = await asegurarPerfilDeProfesor(u.id);
        logger.info({ usuario: u.email, profesor_id: r.profesorId, origen: r.origen }, "Ficha de profesor completada para un usuario con rol profesor");
    }
}
