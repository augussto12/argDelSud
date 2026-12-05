import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { hoyFecha, parseFecha } from "../../shared/utils/fechas";
import { queryInt, queryString } from "../../shared/utils/parseQuery";
import { recalcularFamiliaDe } from "../cuotas/generacion.service";

// Descuentos y becas (ver database/14_descuentos.sql).
//  · Los TIPOS son el catálogo: dos reglas automáticas (hermano, segunda actividad), las
//    condiciones (comisión directiva, personal, un convenio) y la beca.
//  · Los ASIGNADOS son las condiciones y becas que una persona le otorgó a una familia, a un
//    socio o a una inscripción, con motivo y fecha de fin.
// Baja lógica: un tipo o un descuento asignado se desactivan, no se borran.

const REGLAS = ["regla_hermano", "regla_segunda_actividad"];
const DIAS_POR_VENCER = 30;
const UN_DIA = 86_400_000;

// ─── Tipos ───────────────────────────────────────────────────

export const getTipos = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const hoy = hoyFecha();
        const tipos = await prisma.tipoDescuento.findMany({
            orderBy: [{ activo: "desc" }, { id: "asc" }],
            select: {
                id: true, nombre: true, clase: true, porcentaje: true, alcanza_social: true, activo: true,
                escalas: { where: { activo: true }, orderBy: { posicion_desde: "asc" }, select: { posicion_desde: true, porcentaje: true } },
                _count: { select: { asignados: { where: { activo: true, fecha_fin: { gte: hoy } } } } },
            },
        });

        res.json({
            ok: true,
            data: tipos.map(({ _count, porcentaje, escalas, ...t }) => ({
                ...t,
                porcentaje: porcentaje !== null ? Number(porcentaje) : null,
                escalas: escalas.map((e) => ({ posicion_desde: e.posicion_desde, porcentaje: Number(e.porcentaje) })),
                asignados: _count.asignados,
            })),
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo los tipos de descuento");
    }
};

export const crearTipo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { nombre, clase, porcentaje, alcanza_social } = req.body as { nombre: string; clase: "condicion" | "beca"; porcentaje?: number | null; alcanza_social?: boolean };
        if (clase === "condicion" && porcentaje == null) throw new HttpError(400, "Indicá el porcentaje de descuento.");

        const tipo = await prisma.tipoDescuento.create({
            data: { nombre, clase, porcentaje: clase === "condicion" ? porcentaje : null, alcanza_social: alcanza_social ?? false },
        });

        await auditLog({ req, accion: "crear", entidad: "tipo_descuento", entidad_id: tipo.id, detalle: { nombre, clase, porcentaje: porcentaje ?? null } });
        res.status(201).json({ ok: true, data: tipo });
    } catch (err) {
        handleError(res, err, "Error creando el tipo de descuento", { conflict: "Ya hay un tipo de descuento con ese nombre." });
    }
};

export const editarTipo = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { escalas, ...datos } = req.body as {
            nombre?: string; porcentaje?: number | null; alcanza_social?: boolean; activo?: boolean;
            escalas?: { posicion_desde: number; porcentaje: number }[];
        };

        const actual = await prisma.tipoDescuento.findUnique({ where: { id } });
        if (!actual) throw new HttpError(404, "Tipo de descuento no encontrado.");

        const esRegla = REGLAS.includes(actual.clase);
        if (escalas !== undefined && !esRegla) throw new HttpError(400, "Solo las reglas automáticas tienen escalas.");
        // En una beca el porcentaje se escribe al otorgarla: el tipo no tiene uno
        if (actual.clase === "beca") delete datos.porcentaje;
        else if (datos.porcentaje === null) throw new HttpError(400, "Indicá el porcentaje de descuento.");

        const tipo = await prisma.$transaction(async (tx) => {
            if (escalas !== undefined) {
                // Baja lógica: las posiciones que ya no están se desactivan; las demás se crean o se actualizan
                await tx.descuentoEscala.updateMany({
                    where: { tipo_descuento_id: id, activo: true, posicion_desde: { notIn: escalas.map((e) => e.posicion_desde) } },
                    data: { activo: false },
                });
                for (const e of escalas) {
                    await tx.descuentoEscala.upsert({
                        where: { tipo_descuento_id_posicion_desde: { tipo_descuento_id: id, posicion_desde: e.posicion_desde } },
                        update: { porcentaje: e.porcentaje, activo: true },
                        create: { tipo_descuento_id: id, posicion_desde: e.posicion_desde, porcentaje: e.porcentaje },
                    });
                }
            }
            return tx.tipoDescuento.update({ where: { id }, data: datos });
        });

        const accion = datos.activo === true && !actual.activo ? "reactivar" : datos.activo === false && actual.activo ? "desactivar" : "editar";
        await auditLog({ req, accion, entidad: "tipo_descuento", entidad_id: id, detalle: { nombre: actual.nombre, ...req.body } });
        res.json({ ok: true, data: tipo });
    } catch (err) {
        handleError(res, err, "Error editando el tipo de descuento", { conflict: "Ya hay un tipo de descuento con ese nombre." });
    }
};

// ─── Asignados ───────────────────────────────────────────────

const INCLUDE_ASIGNADO = {
    tipo: { select: { id: true, nombre: true, clase: true, porcentaje: true, activo: true } },
    familia: { select: { id: true, nombre: true } },
    alumno: { select: { id: true, nombre: true, apellido: true, dni: true, familia: { select: { id: true, nombre: true } } } },
    inscripcion: {
        select: {
            id: true,
            alumno: { select: { id: true, nombre: true, apellido: true, dni: true, familia: { select: { id: true, nombre: true } } } },
            taller: { select: { id: true, nombre: true } },
        },
    },
    creado_por: { select: { id: true, nombre: true } },
} as const;

type Asignado = Prisma.DescuentoAsignadoGetPayload<{ include: typeof INCLUDE_ASIGNADO }>;

function presentar(d: Asignado, hoy: Date) {
    const alumno = d.alumno ?? d.inscripcion?.alumno ?? null;
    const diasParaVencer = Math.round((d.fecha_fin.getTime() - hoy.getTime()) / UN_DIA);
    const estado = !d.activo ? "inactivo"
        : d.fecha_fin < hoy ? "vencido"
            : d.fecha_inicio > hoy ? "futuro"
                : diasParaVencer <= DIAS_POR_VENCER ? "por_vencer" : "vigente";

    return {
        id: d.id,
        tipo: { id: d.tipo.id, nombre: d.tipo.nombre, clase: d.tipo.clase, activo: d.tipo.activo },
        destino: d.familia_id !== null ? "familia" : d.alumno_id !== null ? "alumno" : "inscripcion",
        familia: d.familia ?? alumno?.familia ?? null,
        alumno: alumno ? { id: alumno.id, nombre: alumno.nombre, apellido: alumno.apellido, dni: alumno.dni } : null,
        inscripcion_id: d.inscripcion_id,
        taller: d.inscripcion?.taller ?? null,
        // En una condición el porcentaje es el del tipo
        porcentaje: d.tipo.clase === "beca" ? (d.porcentaje !== null ? Number(d.porcentaje) : null) : Number(d.tipo.porcentaje ?? 0),
        monto_fijo: d.monto_fijo !== null ? Number(d.monto_fijo) : null,
        motivo: d.motivo,
        fecha_inicio: d.fecha_inicio,
        fecha_fin: d.fecha_fin,
        activo: d.activo,
        estado,
        dias_para_vencer: diasParaVencer,
        creado_por: d.creado_por,
        creado_at: d.creado_at,
    };
}

export const getDescuentos = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const tipo_id = queryInt(req.query.tipo_id, "tipo_id");
        const familia_id = queryInt(req.query.familia_id, "familia_id");
        const alumno_id = queryInt(req.query.alumno_id, "alumno_id");
        const estado = queryString(req.query.estado) ?? "vigentes";
        const hoy = hoyFecha();

        const where: Prisma.DescuentoAsignadoWhereInput = {};
        if (tipo_id !== undefined) where.tipo_descuento_id = tipo_id;
        if (estado === "vigentes") Object.assign(where, { activo: true, fecha_fin: { gte: hoy } });
        else if (estado === "por_vencer") Object.assign(where, { activo: true, fecha_inicio: { lte: hoy }, fecha_fin: { gte: hoy, lte: new Date(hoy.getTime() + DIAS_POR_VENCER * UN_DIA) } });
        else if (estado === "vencidos") Object.assign(where, { activo: true, fecha_fin: { lt: hoy } });
        else if (estado === "inactivos") where.activo = false;
        else if (estado !== "todos") throw new HttpError(400, 'Parámetro "estado" inválido.');

        // Todo lo que alcanza a una familia: lo suyo, lo de sus socios y lo de sus inscripciones
        if (familia_id !== undefined) {
            where.OR = [{ familia_id }, { alumno: { familia_id } }, { inscripcion: { alumno: { familia_id } } }];
        } else if (alumno_id !== undefined) {
            where.OR = [{ alumno_id }, { inscripcion: { alumno_id } }];
        }

        const descuentos = await prisma.descuentoAsignado.findMany({
            where,
            orderBy: [{ activo: "desc" }, { fecha_fin: "asc" }, { id: "desc" }],
            take: 500,
            include: INCLUDE_ASIGNADO,
        });

        res.json({ ok: true, data: descuentos.map((d) => presentar(d, hoy)) });
    } catch (err) {
        handleError(res, err, "Error obteniendo los descuentos");
    }
};

type CuerpoAsignar = {
    tipo_descuento_id: number;
    familia_id?: number; alumno_id?: number; inscripcion_id?: number;
    porcentaje?: number | null; monto_fijo?: number | null;
    motivo?: string | null; fecha_inicio: string; fecha_fin: string;
    aplicar_cuota_actual?: boolean;
};

/** Verifica que el destino exista y esté activo. */
async function exigirDestino(c: { familia_id?: number; alumno_id?: number; inscripcion_id?: number }): Promise<void> {
    if (c.familia_id !== undefined) {
        const familia = await prisma.familia.findUnique({ where: { id: c.familia_id }, select: { activo: true } });
        if (!familia) throw new HttpError(404, "Familia no encontrada.");
        if (!familia.activo) throw new HttpError(400, "La familia está dada de baja.");
    } else if (c.alumno_id !== undefined) {
        const alumno = await prisma.alumno.findUnique({ where: { id: c.alumno_id }, select: { activo: true } });
        if (!alumno) throw new HttpError(404, "Socio no encontrado.");
        if (!alumno.activo) throw new HttpError(400, "El socio está dado de baja.");
    } else {
        const inscripcion = await prisma.inscripcion.findUnique({ where: { id: c.inscripcion_id }, select: { activa: true } });
        if (!inscripcion) throw new HttpError(404, "Inscripción no encontrada.");
        if (!inscripcion.activa) throw new HttpError(400, "La inscripción no está activa.");
    }
}

/** Qué valores lleva un descuento según la clase de su tipo. Lanza 400 si no corresponden. */
function valoresSegunClase(clase: string, c: { familia_id?: number | null; inscripcion_id?: number | null; porcentaje?: number | null; monto_fijo?: number | null; motivo?: string | null }) {
    if (clase === "condicion") {
        if (c.inscripcion_id != null) throw new HttpError(400, "Una condición se asigna a una familia o a un socio, no a una actividad.");
        // El porcentaje es el del tipo: acá no se escribe
        return { porcentaje: null, monto_fijo: null };
    }

    if (c.familia_id != null) throw new HttpError(400, "Una beca se otorga a un socio o a una de sus actividades, no a toda la familia.");
    const conPorcentaje = c.porcentaje != null;
    const conMonto = c.monto_fijo != null;
    if (conPorcentaje === conMonto) throw new HttpError(400, "Indicá un porcentaje o un monto fijo (uno de los dos).");
    if (conMonto && c.inscripcion_id == null) throw new HttpError(400, "El monto fijo es el precio de una actividad: elegí cuál.");
    if (!c.motivo) throw new HttpError(400, "Indicá el motivo de la beca.");
    return { porcentaje: conPorcentaje ? c.porcentaje! : null, monto_fijo: conMonto ? c.monto_fijo! : null };
}

export const asignarDescuento = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const cuerpo = req.body as CuerpoAsignar;
        const fecha_inicio = parseFecha(cuerpo.fecha_inicio)!;
        const fecha_fin = parseFecha(cuerpo.fecha_fin)!;

        const tipo = await prisma.tipoDescuento.findUnique({ where: { id: cuerpo.tipo_descuento_id } });
        if (!tipo) throw new HttpError(404, "Tipo de descuento no encontrado.");
        if (!tipo.activo) throw new HttpError(400, "Ese tipo de descuento está dado de baja.");
        if (REGLAS.includes(tipo.clase)) throw new HttpError(400, `«${tipo.nombre}» es automático: el sistema lo aplica solo, no se asigna.`);

        const valores = valoresSegunClase(tipo.clase, cuerpo);
        await exigirDestino(cuerpo);

        const destino = {
            familia_id: cuerpo.familia_id ?? null,
            alumno_id: cuerpo.alumno_id ?? null,
            inscripcion_id: cuerpo.inscripcion_id ?? null,
        };

        // El mismo tipo dos veces sobre lo mismo y en las mismas fechas es una carga duplicada
        const repetido = await prisma.descuentoAsignado.findFirst({
            where: { ...destino, tipo_descuento_id: tipo.id, activo: true, fecha_inicio: { lte: fecha_fin }, fecha_fin: { gte: fecha_inicio } },
            select: { id: true },
        });
        if (repetido) throw new HttpError(409, `Ya tiene «${tipo.nombre}» cargado en esas fechas. Editá ese o dalo de baja antes.`);

        const creado = await prisma.descuentoAsignado.create({
            data: { ...destino, ...valores, tipo_descuento_id: tipo.id, motivo: cuerpo.motivo ?? null, fecha_inicio, fecha_fin, creado_por_id: req.user!.id },
            include: INCLUDE_ASIGNADO,
        });

        const recalculadas = cuerpo.aplicar_cuota_actual ? await recalcularFamiliaDe(destino) : 0;

        await auditLog({
            req, accion: "crear", entidad: "descuento", entidad_id: creado.id,
            detalle: { tipo: tipo.nombre, ...destino, ...valores, fecha_fin: cuerpo.fecha_fin, cuotas_recalculadas: recalculadas },
        });

        res.status(201).json({ ok: true, data: presentar(creado, hoyFecha()), cuotaActualizada: recalculadas > 0, cuotasRecalculadas: recalculadas });
    } catch (err) {
        handleError(res, err, "Error asignando el descuento");
    }
};

export const editarDescuento = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const { aplicar_cuota_actual, ...cuerpo } = req.body as {
            porcentaje?: number | null; monto_fijo?: number | null; motivo?: string | null;
            fecha_inicio?: string; fecha_fin?: string; aplicar_cuota_actual?: boolean;
        };

        const actual = await prisma.descuentoAsignado.findUnique({ where: { id }, include: { tipo: { select: { clase: true, nombre: true } } } });
        if (!actual) throw new HttpError(404, "Descuento no encontrado.");

        const fecha_inicio = cuerpo.fecha_inicio ? parseFecha(cuerpo.fecha_inicio)! : actual.fecha_inicio;
        const fecha_fin = cuerpo.fecha_fin ? parseFecha(cuerpo.fecha_fin)! : actual.fecha_fin;
        if (fecha_fin < fecha_inicio) throw new HttpError(400, "La fecha de fin no puede ser anterior a la de inicio.");

        const cambiaValor = cuerpo.porcentaje !== undefined || cuerpo.monto_fijo !== undefined;
        const motivo = cuerpo.motivo !== undefined ? cuerpo.motivo : actual.motivo;
        const valores = cambiaValor || actual.tipo.clase === "condicion"
            ? valoresSegunClase(actual.tipo.clase, {
                familia_id: actual.familia_id,
                inscripcion_id: actual.inscripcion_id,
                porcentaje: cuerpo.porcentaje !== undefined ? cuerpo.porcentaje : (cuerpo.monto_fijo != null ? null : (actual.porcentaje !== null ? Number(actual.porcentaje) : null)),
                monto_fijo: cuerpo.monto_fijo !== undefined ? cuerpo.monto_fijo : (cuerpo.porcentaje != null ? null : (actual.monto_fijo !== null ? Number(actual.monto_fijo) : null)),
                motivo,
            })
            : {};

        const actualizado = await prisma.descuentoAsignado.update({
            where: { id },
            data: { ...valores, motivo, fecha_inicio, fecha_fin },
            include: INCLUDE_ASIGNADO,
        });

        const recalculadas = aplicar_cuota_actual && actualizado.activo ? await recalcularFamiliaDe(actualizado) : 0;

        await auditLog({ req, accion: "editar", entidad: "descuento", entidad_id: id, detalle: { tipo: actual.tipo.nombre, ...cuerpo, cuotas_recalculadas: recalculadas } });

        res.json({ ok: true, data: presentar(actualizado, hoyFecha()), cuotaActualizada: recalculadas > 0, cuotasRecalculadas: recalculadas });
    } catch (err) {
        handleError(res, err, "Error editando el descuento");
    }
};

export const desactivarDescuento = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const actual = await prisma.descuentoAsignado.findUnique({ where: { id }, select: { activo: true } });
        if (!actual) throw new HttpError(404, "Descuento no encontrado.");
        if (!actual.activo) throw new HttpError(400, "Ese descuento ya estaba dado de baja.");

        const desactivado = await prisma.descuentoAsignado.update({ where: { id }, data: { activo: false }, include: INCLUDE_ASIGNADO });
        const recalculadas = req.body?.aplicar_cuota_actual ? await recalcularFamiliaDe(desactivado) : 0;

        await auditLog({ req, accion: "desactivar", entidad: "descuento", entidad_id: id, detalle: { tipo: desactivado.tipo.nombre, cuotas_recalculadas: recalculadas } });

        res.json({ ok: true, data: presentar(desactivado, hoyFecha()), message: "Descuento dado de baja.", cuotasRecalculadas: recalculadas });
    } catch (err) {
        handleError(res, err, "Error dando de baja el descuento");
    }
};

// ─── Buscar a quién asignarle ────────────────────────────────

/** Socios activos con su familia y sus actividades, para el formulario de asignación. */
export const buscarSocios = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        if (!search || search.length < 2) {
            res.json({ ok: true, data: [] });
            return;
        }

        const socios = await prisma.alumno.findMany({
            where: {
                activo: true,
                OR: [
                    { nombre: { contains: search, mode: "insensitive" } },
                    { apellido: { contains: search, mode: "insensitive" } },
                    { dni: { contains: search } },
                ],
            },
            orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
            take: 12,
            select: {
                id: true, nombre: true, apellido: true, dni: true,
                familia: { select: { id: true, nombre: true } },
                inscripciones: {
                    where: { activa: true, taller: { activo: true } },
                    orderBy: { id: "asc" },
                    select: { id: true, taller: { select: { id: true, nombre: true } } },
                },
            },
        });

        res.json({ ok: true, data: socios });
    } catch (err) {
        handleError(res, err, "Error buscando socios");
    }
};
