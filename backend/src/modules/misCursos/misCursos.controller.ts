import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { handleError } from "../../shared/utils/httpError";
import { dateAHora, hoyFecha } from "../../shared/utils/fechas";
import { INSCRIPCION_VIGENTE } from "../talleres/talleres.controller";

/** Nombres tal como están en el catálogo de días (tabla dias). Índice = Date.getUTCDay(). */
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const UN_DIA = 86_400_000;
/** Ventana de asistencia que se resume en la pantalla (5 semanas). */
const DIAS_DE_RESUMEN = 35;
/** Hasta cuántos días atrás se avisa que quedó una clase sin pasar lista. */
const DIAS_DE_PENDIENTES = 7;

const iso = (d: Date) => d.toISOString().substring(0, 10);
const porcentaje = (presentes: number, total: number) => (total > 0 ? Math.round((presentes / total) * 100) : null);

function edad(nacimiento: Date, hoy: Date): number {
    let e = hoy.getUTCFullYear() - nacimiento.getUTCFullYear();
    const m = hoy.getUTCMonth() - nacimiento.getUTCMonth();
    if (m < 0 || (m === 0 && hoy.getUTCDate() < nacimiento.getUTCDate())) e--;
    return e;
}

/**
 * Lo que ve un profesor al entrar: sus cursos (los talleres que dicta), con horarios,
 * alumnos, cómo viene la asistencia y qué listas le falta pasar.
 */
export const getMisCursos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const hoy = hoyFecha();
        const diaHoy = DIAS[hoy.getUTCDay()];
        const profesorId = req.user?.profesorId ?? null;

        const profesor = profesorId
            ? await prisma.profesor.findUnique({
                where: { id: profesorId },
                select: { id: true, nombre: true, apellido: true, especialidad: true },
            })
            : null;

        if (!profesor) {
            res.json({ ok: true, data: { profesor: null, hoy: iso(hoy), diaHoy, resumen: { cursos: 0, alumnos: 0, clasesHoy: 0, listasPendientes: 0 }, cursos: [] } });
            return;
        }

        const talleres = await prisma.taller.findMany({
            where: { profesor_id: profesor.id, activo: true },
            orderBy: { nombre: "asc" },
            include: {
                disciplina: { select: { nombre: true } },
                tallerDias: { where: { activo: true }, include: { dia: true }, orderBy: { dia_id: "asc" } },
                inscripciones: {
                    where: INSCRIPCION_VIGENTE,
                    orderBy: [{ alumno: { apellido: "asc" } }, { alumno: { nombre: "asc" } }],
                    include: {
                        alumno: {
                            select: { id: true, nombre: true, apellido: true, fecha_nacimiento: true, telefono: true, nombre_tutor: true, telefono_tutor: true },
                        },
                    },
                },
            },
        });

        const asistencias = await prisma.asistencia.findMany({
            where: { taller_id: { in: talleres.map((t) => t.id) }, fecha: { gte: new Date(hoy.getTime() - DIAS_DE_RESUMEN * UN_DIA) } },
            select: { taller_id: true, alumno_id: true, fecha: true, presente: true },
            orderBy: { fecha: "desc" },
        });

        const cursos = talleres.map((t) => {
            const registros = asistencias.filter((a) => a.taller_id === t.id);

            // Clases dictadas: una por fecha con registros
            const porFecha = new Map<string, { presentes: number; total: number }>();
            for (const r of registros) {
                const clase = porFecha.get(iso(r.fecha)) ?? { presentes: 0, total: 0 };
                clase.total++;
                if (r.presente) clase.presentes++;
                porFecha.set(iso(r.fecha), clase);
            }
            const fechasDictadas = [...porFecha.keys()].sort().reverse();

            const horarios = t.tallerDias.map((td) => ({
                dia: td.dia.nombre,
                hora_inicio: dateAHora(td.hora_inicio),
                hora_fin: dateAHora(td.hora_fin),
            }));
            const diasDeClase = new Set(horarios.map((h) => h.dia));
            const horarioDeHoy = horarios.find((h) => h.dia === diaHoy);

            // Clases de los últimos días a las que les falta la lista
            const listasPendientes: string[] = [];
            if (t.inscripciones.length > 0) {
                for (let d = 1; d <= DIAS_DE_PENDIENTES; d++) {
                    const fecha = new Date(hoy.getTime() - d * UN_DIA);
                    if (fecha < t.fecha_inicio || (t.fecha_fin !== null && fecha > t.fecha_fin)) continue;
                    if (diasDeClase.has(DIAS[fecha.getUTCDay()]) && !porFecha.has(iso(fecha))) listasPendientes.push(iso(fecha));
                }
            }

            const alumnos = t.inscripciones.map(({ alumno }) => {
                const suyos = registros.filter((r) => r.alumno_id === alumno.id); // ya vienen del más nuevo al más viejo
                const presentes = suyos.filter((r) => r.presente).length;
                let faltasSeguidas = 0;
                for (const r of suyos) {
                    if (r.presente) break;
                    faltasSeguidas++;
                }
                return {
                    id: alumno.id,
                    nombre: alumno.nombre,
                    apellido: alumno.apellido,
                    edad: edad(alumno.fecha_nacimiento, hoy),
                    telefono: alumno.telefono,
                    nombre_tutor: alumno.nombre_tutor,
                    telefono_tutor: alumno.telefono_tutor,
                    asistencia: { total: suyos.length, presentes, porcentaje: porcentaje(presentes, suyos.length) },
                    faltasSeguidas,
                };
            });

            const ultima = fechasDictadas[0];
            return {
                id: t.id,
                nombre: t.nombre,
                categoria: t.disciplina?.nombre ?? t.categoria,
                cupo_maximo: t.cupo_maximo,
                inscriptos: t.inscripciones.length,
                horarios,
                claseDeHoy: horarioDeHoy
                    ? { hora_inicio: horarioDeHoy.hora_inicio, hora_fin: horarioDeHoy.hora_fin, listaTomada: porFecha.has(iso(hoy)) }
                    : null,
                listasPendientes,
                ultimaClase: ultima ? { fecha: ultima, ...porFecha.get(ultima)! } : null,
                clasesDictadas: fechasDictadas.length,
                asistenciaPromedio: porcentaje(registros.filter((r) => r.presente).length, registros.length),
                alumnos,
            };
        });

        // Primero lo de hoy (por horario), después el resto por nombre
        cursos.sort((a, b) => {
            if (a.claseDeHoy && b.claseDeHoy) return a.claseDeHoy.hora_inicio.localeCompare(b.claseDeHoy.hora_inicio);
            if (a.claseDeHoy) return -1;
            if (b.claseDeHoy) return 1;
            return a.nombre.localeCompare(b.nombre, "es");
        });

        res.json({
            ok: true,
            data: {
                profesor,
                hoy: iso(hoy),
                diaHoy,
                resumen: {
                    cursos: cursos.length,
                    alumnos: new Set(cursos.flatMap((c) => c.alumnos.map((a) => a.id))).size,
                    clasesHoy: cursos.filter((c) => c.claseDeHoy).length,
                    listasPendientes: cursos.reduce((n, c) => n + c.listasPendientes.length, 0),
                },
                cursos,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo los cursos del profesor");
    }
};
