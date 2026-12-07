import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { horaADate, hoyFecha, inicioDeMes, parseFecha, periodoActual } from "../../shared/utils/fechas";
import { queryBool, queryInt, queryString } from "../../shared/utils/parseQuery";
import { filtroTalleres } from "../../shared/utils/alcanceProfesor";
import { cargarPrecios, guardarPrecio, precioDeGrupoEn, quitarPrecios, vigenteEn, type TablaPrecios } from "../cuotas/precios.service";
import { generarCuotasDelSocio } from "../cuotas/generacion.service";

// Un "taller" es un GRUPO: lo que el socio cursa, con días, horarios, sede y lista.
// Disciplina, nivel y categoría (año de nacimiento) son datos suyos: solo lo ordenan.

const ERRORES = { notFound: "Grupo no encontrado." };

/**
 * Inscripción que cuenta para cupo, asistencia y cuotas: activa y de un alumno activo.
 * (El filtro por alumno cubre datos viejos donde se desactivó al alumno sin darlo de baja del taller.)
 */
export const INSCRIPCION_VIGENTE = { activa: true, alumno: { activo: true } } as const;

/** Horarios vigentes de un taller (los días quitados quedan en la base con activo = false). */
const DIAS_VIGENTES = { where: { activo: true }, include: { dia: true }, orderBy: { dia_id: "asc" } } as const;

const ESTRUCTURA = {
    disciplina: { select: { id: true, nombre: true } },
    nivel: { select: { id: true, nombre: true, orden: true } },
    sede: { select: { id: true, nombre: true } },
} as const;

type DiaInput = { dia_id: number; hora_inicio: string; hora_fin: string };

const mapDias = (dias: DiaInput[]) =>
    dias.map((d) => ({
        dia_id: d.dia_id,
        hora_inicio: horaADate(d.hora_inicio),
        hora_fin: horaADate(d.hora_fin),
    }));

async function verificarProfesorActivo(profesorId: number): Promise<void> {
    const profesor = await prisma.profesor.findUnique({ where: { id: profesorId }, select: { activo: true } });
    if (!profesor) throw new HttpError(400, "El profesor seleccionado no existe.");
    if (!profesor.activo) throw new HttpError(400, "El profesor seleccionado está desactivado.");
}

// ─── Precio ──────────────────────────────────────────────────

type GrupoConEstructura = { id: number; disciplina_id: number | null; nivel_id: number | null; categoria: string; disciplina?: { nombre: string } | null };

/**
 * Agrega a un grupo su precio de hoy: el propio, o el heredado de su nivel o de su disciplina.
 * `precio_mensual` se sigue devolviendo con ese valor para las pantallas que lo muestran.
 */
function conPrecio<T extends GrupoConEstructura>(grupo: T, precios: TablaPrecios, hoy: Date) {
    const vigente = precioDeGrupoEn(precios, grupo, hoy);
    return {
        ...grupo,
        categoria: grupo.disciplina?.nombre ?? grupo.categoria,
        precio_mensual: vigente?.monto ?? 0,
        precio_vigente: vigente?.monto ?? null,
        precio_origen: vigente?.origen ?? null,
        precio_propio: vigenteEn(precios.porTaller.get(grupo.id), hoy)?.monto ?? null,
    };
}

/** El precio que mandó el formulario ("precio", o su nombre anterior "precio_mensual"). */
function precioPedido(body: { precio?: number | null; precio_mensual?: number | null }): number | null | undefined {
    return body.precio !== undefined ? body.precio : body.precio_mensual;
}

function exigirPermisoDePrecios(req: AuthRequest): void {
    if (!req.user!.permisos.has("cuotas.configurar")) {
        throw new HttpError(403, "No tenés permiso para cambiar precios. Pedile a quien administra las cuotas que lo cargue.");
    }
}

// ─── Estructura ──────────────────────────────────────────────

type Estructura = { disciplina_id?: number | null; nivel_id?: number | null; sede_id?: number | null; anio_desde?: number | null; anio_hasta?: number | null };

/**
 * Valida disciplina, nivel y sede, y completa lo que se deduce: el nivel trae su disciplina
 * y una categoría de un solo año es "desde = hasta".
 */
async function resolverEstructura(datos: Estructura, actual?: { disciplina_id: number | null; nivel_id: number | null }): Promise<void> {
    if (datos.nivel_id != null) {
        const nivel = await prisma.nivel.findUnique({ where: { id: datos.nivel_id }, select: { disciplina_id: true, activo: true } });
        if (!nivel) throw new HttpError(400, "El nivel seleccionado no existe.");
        if (!nivel.activo && datos.nivel_id !== actual?.nivel_id) throw new HttpError(400, "El nivel seleccionado está dado de baja.");
        const disciplina = datos.disciplina_id !== undefined ? datos.disciplina_id : actual?.disciplina_id;
        if (disciplina != null && disciplina !== nivel.disciplina_id) throw new HttpError(400, "El nivel no es de esa disciplina.");
        datos.disciplina_id = nivel.disciplina_id;
    } else if (datos.disciplina_id !== undefined && datos.nivel_id === undefined && actual?.nivel_id != null && datos.disciplina_id !== actual.disciplina_id) {
        // Cambió de disciplina sin decir nada del nivel: el nivel anterior ya no corresponde
        datos.nivel_id = null;
    }

    if (datos.disciplina_id != null && datos.disciplina_id !== actual?.disciplina_id) {
        const disciplina = await prisma.disciplina.findUnique({ where: { id: datos.disciplina_id }, select: { activo: true } });
        if (!disciplina) throw new HttpError(400, "La disciplina seleccionada no existe.");
        if (!disciplina.activo) throw new HttpError(400, "La disciplina seleccionada está dada de baja.");
    }

    if (datos.sede_id != null) {
        const sede = await prisma.sede.findUnique({ where: { id: datos.sede_id }, select: { activo: true } });
        if (!sede) throw new HttpError(400, "La sede seleccionada no existe.");
    }

    if (datos.anio_desde != null && datos.anio_hasta == null) datos.anio_hasta = datos.anio_desde;
    if (datos.anio_hasta != null && datos.anio_desde == null) datos.anio_desde = datos.anio_hasta;
}

// ─── Listado y ficha ─────────────────────────────────────────

export const getTalleres = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);
        const disciplina_id = queryInt(req.query.disciplina_id, "disciplina_id");

        // Un profesor solo ve los talleres que dicta
        const where: Prisma.TallerWhereInput = { ...filtroTalleres(req) };
        if (activo !== undefined) where.activo = activo;
        if (disciplina_id !== undefined) where.disciplina_id = disciplina_id;
        if (search) where.nombre = { contains: search, mode: "insensitive" };

        const [talleres, precios] = await Promise.all([
            prisma.taller.findMany({
                where,
                orderBy: { nombre: "asc" },
                include: {
                    profesor: { select: { id: true, nombre: true, apellido: true } },
                    tallerDias: DIAS_VIGENTES,
                    ...ESTRUCTURA,
                    _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } },
                },
            }),
            cargarPrecios(),
        ]);

        const hoy = hoyFecha();
        res.json({ ok: true, data: talleres.map((t) => conPrecio(t, precios, hoy)) });
    } catch (err) {
        handleError(res, err, "Error obteniendo talleres");
    }
};

export const getTallerById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const taller = await prisma.taller.findFirst({
            where: { id, ...filtroTalleres(req) },
            include: {
                // El documento, el teléfono y el mail del profesor son de quien ve al personal
                profesor: req.user!.permisos.has("personal.ver") ? true : { select: { id: true, nombre: true, apellido: true } },
                tallerDias: DIAS_VIGENTES,
                ...ESTRUCTURA,
                inscripciones: {
                    where: INSCRIPCION_VIGENTE,
                    include: { alumno: { select: { id: true, nombre: true, apellido: true, dni: true, fecha_nacimiento: true } } },
                    orderBy: [{ alumno: { apellido: "asc" } }, { alumno: { nombre: "asc" } }],
                },
            },
        });
        if (!taller) {
            res.status(404).json({ ok: false, message: ERRORES.notFound });
            return;
        }
        res.json({ ok: true, data: conPrecio(taller, await cargarPrecios(), hoyFecha()) });
    } catch (err) {
        handleError(res, err, "Error obteniendo taller", ERRORES);
    }
};

// ─── Alta y edición ──────────────────────────────────────────

/** El día 1 del mes en curso: desde ahí rige un precio cargado desde la ficha del grupo. */
const desdeEsteMes = (): Date => {
    const { mes, anio } = periodoActual();
    return inicioDeMes(anio, mes);
};

export const createTaller = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { dias, precio: _p, precio_mensual: _pm, categoria: _c, ...tallerData } = req.body;
        const precio = precioPedido(req.body);
        if (precio != null) exigirPermisoDePrecios(req);

        tallerData.fecha_inicio = parseFecha(tallerData.fecha_inicio);
        tallerData.fecha_fin = tallerData.fecha_fin ? parseFecha(tallerData.fecha_fin) : null;

        await verificarProfesorActivo(tallerData.profesor_id);
        await resolverEstructura(tallerData);

        const taller = await prisma.$transaction(async (tx) => {
            const creado = await tx.taller.create({
                data: { ...tallerData, tallerDias: { create: mapDias(dias) } },
                select: { id: true },
            });
            // Precio propio (opcional): si no se carga, el grupo usa el de su nivel o su disciplina
            if (precio != null) await guardarPrecio(tx, { concepto: "actividad", taller_id: creado.id }, precio, desdeEsteMes(), req.user!.id);
            return tx.taller.findUniqueOrThrow({
                where: { id: creado.id },
                include: {
                    profesor: { select: { id: true, nombre: true, apellido: true } },
                    tallerDias: DIAS_VIGENTES,
                    ...ESTRUCTURA,
                },
            });
        });

        await auditLog({ req, accion: 'crear', entidad: 'taller', entidad_id: taller.id, detalle: { nombre: tallerData.nombre, ...(precio != null ? { precio } : {}) } });

        res.status(201).json({ ok: true, data: conPrecio(taller, await cargarPrecios(), hoyFecha()) });
    } catch (err) {
        handleError(res, err, "Error creando taller", { invalidReference: "El día o el profesor seleccionado no existe." });
    }
};

export const updateTaller = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { dias, precio: _p, precio_mensual: _pm, categoria: _c, ...tallerData } = req.body;
        const precio = precioPedido(req.body);
        if (precio !== undefined) exigirPermisoDePrecios(req);

        const actual = await prisma.taller.findUnique({
            where: { id },
            include: { _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } } },
        });
        if (!actual) throw new HttpError(404, ERRORES.notFound);

        if (tallerData.fecha_inicio) tallerData.fecha_inicio = parseFecha(tallerData.fecha_inicio);
        if (tallerData.fecha_fin) tallerData.fecha_fin = parseFecha(tallerData.fecha_fin);

        const fechaInicio: Date = tallerData.fecha_inicio ?? actual.fecha_inicio;
        const fechaFin: Date | null = tallerData.fecha_fin !== undefined ? tallerData.fecha_fin : actual.fecha_fin;
        if (fechaFin && fechaFin < fechaInicio) {
            throw new HttpError(400, "La fecha de fin no puede ser anterior a la de inicio.");
        }

        if (tallerData.cupo_maximo !== undefined && tallerData.cupo_maximo < actual._count.inscripciones) {
            throw new HttpError(400, `El cupo no puede ser menor a los ${actual._count.inscripciones} alumnos ya inscriptos.`);
        }

        if (tallerData.profesor_id !== undefined && tallerData.profesor_id !== actual.profesor_id) {
            await verificarProfesorActivo(tallerData.profesor_id);
        }

        await resolverEstructura(tallerData, actual);

        // Transacción para mantener consistencia entre días, precio y taller
        const taller = await prisma.$transaction(async (tx) => {
            if (dias) {
                // Baja lógica: los días que ya no están se desactivan (no se borran);
                // los que siguen o vuelven se actualizan y quedan activos.
                const nuevos = mapDias(dias);
                await tx.tallerDia.updateMany({
                    where: { taller_id: id, activo: true, dia_id: { notIn: nuevos.map((d) => d.dia_id) } },
                    data: { activo: false },
                });
                for (const d of nuevos) {
                    await tx.tallerDia.upsert({
                        where: { taller_id_dia_id: { taller_id: id, dia_id: d.dia_id } },
                        update: { hora_inicio: d.hora_inicio, hora_fin: d.hora_fin, activo: true },
                        create: { ...d, taller_id: id },
                    });
                }
            }

            // Precio propio: un número lo carga desde este mes; null se lo quita (vuelve a heredar)
            if (precio === null) await quitarPrecios(tx, { concepto: "actividad", taller_id: id });
            else if (precio !== undefined) await guardarPrecio(tx, { concepto: "actividad", taller_id: id }, precio, desdeEsteMes(), req.user!.id);

            return tx.taller.update({
                where: { id },
                data: tallerData,
                include: {
                    profesor: { select: { id: true, nombre: true, apellido: true } },
                    tallerDias: DIAS_VIGENTES,
                    ...ESTRUCTURA,
                },
            });
        });

        const accion = req.body.activo === true ? 'reactivar' : req.body.activo === false ? 'desactivar' : 'editar';
        await auditLog({ req, accion, entidad: 'taller', entidad_id: id, detalle: req.body });

        res.json({ ok: true, data: conPrecio(taller, await cargarPrecios(), hoyFecha()) });
    } catch (err) {
        handleError(res, err, "Error actualizando taller", { ...ERRORES, invalidReference: "El día o el profesor seleccionado no existe." });
    }
};

export const deleteTaller = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        await prisma.taller.update({ where: { id }, data: { activo: false } });
        await auditLog({ req, accion: 'desactivar', entidad: 'taller', entidad_id: id });
        res.json({ ok: true, message: "Grupo desactivado." });
    } catch (err) {
        handleError(res, err, "Error desactivando taller", ERRORES);
    }
};

// ─── Inscripciones ───────────────────────────────────────

export const inscribirAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = parseId(req.params.id, "taller_id");
        const { alumno_id } = req.body;

        const inscripcion = await prisma.$transaction(async (tx) => {
            // Bloquea la fila del taller: dos inscripciones simultáneas no pueden pasarse del cupo
            await tx.$queryRaw`SELECT id FROM argentinos_del_sud.talleres WHERE id = ${taller_id} FOR UPDATE`;

            const taller = await tx.taller.findUnique({
                where: { id: taller_id },
                include: { _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } } },
            });
            if (!taller) throw new HttpError(404, ERRORES.notFound);
            if (!taller.activo) throw new HttpError(400, "El taller está desactivado.");

            const alumno = await tx.alumno.findUnique({ where: { id: alumno_id }, select: { activo: true } });
            if (!alumno) throw new HttpError(404, "Alumno no encontrado.");
            if (!alumno.activo) throw new HttpError(400, "El alumno está desactivado. Reactivalo antes de inscribirlo.");

            const existente = await tx.inscripcion.findUnique({
                where: { alumno_id_taller_id: { alumno_id, taller_id } },
            });
            if (existente?.activa) throw new HttpError(409, "El alumno ya está inscripto en este taller.");

            if (taller._count.inscripciones >= taller.cupo_maximo) {
                throw new HttpError(409, `El taller está lleno (${taller.cupo_maximo}/${taller.cupo_maximo}).`);
            }

            // Si ya estuvo inscripto antes, se reactiva la misma inscripción (conserva su historial)
            return tx.inscripcion.upsert({
                where: { alumno_id_taller_id: { alumno_id, taller_id } },
                update: { activa: true },
                create: { alumno_id, taller_id },
            });
        });

        await auditLog({ req, accion: 'inscribir_alumno', entidad: 'inscripcion', entidad_id: inscripcion.id, detalle: { alumno_id, taller_id } });

        // La cuota de este mes nace en el momento, ya con los descuentos de su familia
        const cuotasGeneradas = await generarCuotasDelSocio(alumno_id);

        res.status(201).json({ ok: true, data: inscripcion, cuotasGeneradas });
    } catch (err) {
        handleError(res, err, "Error inscribiendo alumno");
    }
};

export const desinscribirAlumno = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const taller_id = parseId(req.params.id, "taller_id");
        const alumno_id = parseId(req.params.alumno_id, "alumno_id");

        const inscripcion = await prisma.inscripcion.update({
            where: { alumno_id_taller_id: { alumno_id, taller_id } },
            data: { activa: false },
        });

        await auditLog({ req, accion: 'desinscribir_alumno', entidad: 'inscripcion', entidad_id: inscripcion.id, detalle: { alumno_id, taller_id } });

        res.json({ ok: true, message: "Alumno desinscripto." });
    } catch (err) {
        handleError(res, err, "Error desinscribiendo alumno", { notFound: "Inscripción no encontrada." });
    }
};

// ─── Días disponibles ────────────────────────────────────

export const getDias = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const dias = await prisma.dia.findMany({ orderBy: { id: "asc" } });
        res.json({ ok: true, data: dias });
    } catch (err) {
        handleError(res, err, "Error obteniendo días");
    }
};
