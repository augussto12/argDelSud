import { Response } from "express";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";

// Disciplinas, niveles y sedes: lo que ordena a los grupos (ver database/12_actividades.sql).
// Los grupos en sí son los "talleres" de siempre y se manejan en /api/talleres.
// Baja lógica: nada se borra, se desactiva. Y no se da de baja algo que tiene grupos activos.

const CONFLICTO = { conflict: "Ya hay otro con ese nombre." };

async function exigirCuentaDeIngreso(cuentaId: number | null | undefined): Promise<void> {
    if (cuentaId == null) return;
    const cuenta = await prisma.cuenta.findUnique({ where: { id: cuentaId }, select: { tipo: true, activo: true } });
    if (!cuenta || !cuenta.activo) throw new HttpError(400, "La cuenta de tesorería elegida no existe o está dada de baja.");
    if (cuenta.tipo !== "ingreso") throw new HttpError(400, "La cuenta tiene que ser de ingreso.");
}

async function exigirCentro(centroId: number | null | undefined): Promise<void> {
    if (centroId == null) return;
    const centro = await prisma.centro.findUnique({ where: { id: centroId }, select: { activo: true } });
    if (!centro || !centro.activo) throw new HttpError(400, "El centro de tesorería elegido no existe o está dado de baja.");
}

const gruposActivos = (where: { disciplina_id?: number; nivel_id?: number; sede_id?: number }) =>
    prisma.taller.count({ where: { ...where, activo: true } });

const fraseGrupos = (n: number) => (n === 1 ? "Tiene 1 grupo activo" : `Tiene ${n} grupos activos`);

// ─── Todo junto, para armar las pantallas ────────────────────

export const getEstructura = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const puedeGestionar = req.user!.permisos.has("actividades.gestionar");

        const [disciplinas, sedes, cuentas, centros] = await Promise.all([
            prisma.disciplina.findMany({
                orderBy: [{ activo: "desc" }, { nombre: "asc" }],
                select: {
                    id: true, nombre: true, activo: true, cuenta_id: true, centro_id: true,
                    niveles: {
                        orderBy: [{ activo: "desc" }, { orden: "asc" }, { id: "asc" }],
                        select: { id: true, nombre: true, orden: true, activo: true, _count: { select: { talleres: { where: { activo: true } } } } },
                    },
                    _count: { select: { talleres: { where: { activo: true } } } },
                },
            }),
            prisma.sede.findMany({
                orderBy: [{ activo: "desc" }, { nombre: "asc" }],
                select: { id: true, nombre: true, direccion: true, activo: true, _count: { select: { talleres: { where: { activo: true } } } } },
            }),
            // Para elegir a qué cuenta y a qué centro van las cuotas de una disciplina
            puedeGestionar
                ? prisma.cuenta.findMany({ where: { activo: true, tipo: "ingreso" }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } })
                : Promise.resolve([]),
            puedeGestionar
                ? prisma.centro.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } })
                : Promise.resolve([]),
        ]);

        res.json({
            ok: true,
            data: {
                disciplinas: disciplinas.map(({ _count, niveles, ...d }) => ({
                    ...d,
                    grupos: _count.talleres,
                    niveles: niveles.map(({ _count: c, ...n }) => ({ ...n, grupos: c.talleres })),
                })),
                sedes: sedes.map(({ _count, ...s }) => ({ ...s, grupos: _count.talleres })),
                cuentas,
                centros,
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo la estructura de actividades");
    }
};

// ─── Disciplinas ─────────────────────────────────────────────

export const crearDisciplina = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { niveles, ...datos } = req.body as { nombre: string; cuenta_id?: number | null; centro_id?: number | null; niveles?: string[] };
        await exigirCuentaDeIngreso(datos.cuenta_id);
        await exigirCentro(datos.centro_id);

        const disciplina = await prisma.disciplina.create({
            data: {
                ...datos,
                // Los niveles se pueden cargar en el mismo paso: Liga, Preliga, Academia
                niveles: niveles && niveles.length > 0 ? { create: niveles.map((nombre, i) => ({ nombre, orden: i + 1 })) } : undefined,
            },
            include: { niveles: { orderBy: { orden: "asc" } } },
        });

        await auditLog({ req, accion: "crear", entidad: "disciplina", entidad_id: disciplina.id, detalle: { nombre: disciplina.nombre, niveles: niveles ?? [] } });
        res.status(201).json({ ok: true, data: disciplina });
    } catch (err) {
        handleError(res, err, "Error creando la disciplina", { conflict: "Ya hay una disciplina con ese nombre." });
    }
};

export const editarDisciplina = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const datos = req.body as { nombre?: string; cuenta_id?: number | null; centro_id?: number | null; activo?: boolean };

        const actual = await prisma.disciplina.findUnique({ where: { id }, select: { activo: true } });
        if (!actual) throw new HttpError(404, "Disciplina no encontrada.");

        if (datos.activo === false && actual.activo) {
            const grupos = await gruposActivos({ disciplina_id: id });
            if (grupos > 0) throw new HttpError(400, `${fraseGrupos(grupos)}. Pasalos a otra disciplina o dalos de baja antes.`);
        }
        await exigirCuentaDeIngreso(datos.cuenta_id);
        await exigirCentro(datos.centro_id);

        const disciplina = await prisma.disciplina.update({ where: { id }, data: datos });
        const accion = datos.activo === true && !actual.activo ? "reactivar" : datos.activo === false && actual.activo ? "desactivar" : "editar";
        await auditLog({ req, accion, entidad: "disciplina", entidad_id: id, detalle: datos });
        res.json({ ok: true, data: disciplina });
    } catch (err) {
        handleError(res, err, "Error editando la disciplina", { conflict: "Ya hay una disciplina con ese nombre." });
    }
};

// ─── Niveles ─────────────────────────────────────────────────

export const crearNivel = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const disciplina_id = parseId(req.params.id, "disciplina");
        const { nombre, orden } = req.body as { nombre: string; orden?: number };

        const disciplina = await prisma.disciplina.findUnique({ where: { id: disciplina_id }, select: { activo: true } });
        if (!disciplina) throw new HttpError(404, "Disciplina no encontrada.");
        if (!disciplina.activo) throw new HttpError(400, "La disciplina está dada de baja.");

        // Si ya existía con ese nombre y estaba de baja, se reactiva en vez de duplicar
        const existente = await prisma.nivel.findUnique({ where: { disciplina_id_nombre: { disciplina_id, nombre } } });
        if (existente?.activo) throw new HttpError(409, "Esa disciplina ya tiene un nivel con ese nombre.");

        const ultimo = await prisma.nivel.aggregate({ where: { disciplina_id }, _max: { orden: true } });
        const nivel = existente
            ? await prisma.nivel.update({ where: { id: existente.id }, data: { activo: true, ...(orden !== undefined ? { orden } : {}) } })
            : await prisma.nivel.create({ data: { disciplina_id, nombre, orden: orden ?? (ultimo._max.orden ?? 0) + 1 } });

        await auditLog({ req, accion: existente ? "reactivar" : "crear", entidad: "nivel", entidad_id: nivel.id, detalle: { disciplina_id, nombre } });
        res.status(201).json({ ok: true, data: nivel });
    } catch (err) {
        handleError(res, err, "Error creando el nivel", CONFLICTO);
    }
};

export const editarNivel = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const datos = req.body as { nombre?: string; orden?: number; activo?: boolean };

        const actual = await prisma.nivel.findUnique({ where: { id }, select: { activo: true } });
        if (!actual) throw new HttpError(404, "Nivel no encontrado.");

        if (datos.activo === false && actual.activo) {
            const grupos = await gruposActivos({ nivel_id: id });
            if (grupos > 0) throw new HttpError(400, `${fraseGrupos(grupos)}. Pasalos a otro nivel o dalos de baja antes.`);
        }

        const nivel = await prisma.nivel.update({ where: { id }, data: datos });
        const accion = datos.activo === true && !actual.activo ? "reactivar" : datos.activo === false && actual.activo ? "desactivar" : "editar";
        await auditLog({ req, accion, entidad: "nivel", entidad_id: id, detalle: datos });
        res.json({ ok: true, data: nivel });
    } catch (err) {
        handleError(res, err, "Error editando el nivel", { conflict: "Esa disciplina ya tiene un nivel con ese nombre." });
    }
};

// ─── Sedes ───────────────────────────────────────────────────

export const crearSede = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const sede = await prisma.sede.create({ data: req.body });
        await auditLog({ req, accion: "crear", entidad: "sede", entidad_id: sede.id, detalle: { nombre: sede.nombre } });
        res.status(201).json({ ok: true, data: sede });
    } catch (err) {
        handleError(res, err, "Error creando la sede", { conflict: "Ya hay una sede con ese nombre." });
    }
};

export const editarSede = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const datos = req.body as { nombre?: string; direccion?: string | null; activo?: boolean };

        const actual = await prisma.sede.findUnique({ where: { id }, select: { activo: true } });
        if (!actual) throw new HttpError(404, "Sede no encontrada.");

        if (datos.activo === false && actual.activo) {
            const grupos = await gruposActivos({ sede_id: id });
            if (grupos > 0) throw new HttpError(400, `${fraseGrupos(grupos)} en esta sede. Cambiales la sede antes de darla de baja.`);
        }

        const sede = await prisma.sede.update({ where: { id }, data: datos });
        const accion = datos.activo === true && !actual.activo ? "reactivar" : datos.activo === false && actual.activo ? "desactivar" : "editar";
        await auditLog({ req, accion, entidad: "sede", entidad_id: id, detalle: datos });
        res.json({ ok: true, data: sede });
    } catch (err) {
        handleError(res, err, "Error editando la sede", { conflict: "Ya hay una sede con ese nombre." });
    }
};
