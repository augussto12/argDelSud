import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { fechaAISO, hoyFecha, inicioDeMes } from "../../shared/utils/fechas";
import { queryInt, queryString } from "../../shared/utils/parseQuery";
import { INSCRIPCION_VIGENTE } from "../talleres/talleres.controller";
import { leerConfiguracion } from "../cuotas/configuracion.service";
import {
    cargarPrecios, guardarPrecio, precioDeGrupoEn, proximoDespuesDe, redondearA, vigenteEn,
    type DestinoPrecio, type FilaPrecio, type TablaPrecios,
} from "../cuotas/precios.service";

// La tabla de precios: la cuota social arriba y, debajo, disciplina → nivel → grupo.
// Los grupos heredan el precio de su nivel (o de su disciplina) y solo se carga aparte el
// que cuesta distinto. Un aumento se puede dejar cargado con fecha futura.

type Tx = Prisma.TransactionClient;

/** "2027-03" o "2027-03-15" → el día 1 de ese mes: un precio rige por mes entero. */
function primerDiaDe(valor: string): Date {
    const m = /^(\d{4})-(\d{2})/.exec(valor);
    if (!m) throw new HttpError(400, "Fecha de vigencia inválida.");
    const anio = Number(m[1]);
    const mes = Number(m[2]);
    if (mes < 1 || mes > 12 || anio < 2000 || anio > 2100) throw new HttpError(400, "Fecha de vigencia inválida.");
    return inicioDeMes(anio, mes);
}

const celda = (filas: FilaPrecio[] | undefined, hoy: Date) => {
    const fila = (f: FilaPrecio | null) => (f ? { id: f.id, monto: f.monto, vigente_desde: fechaAISO(f.vigente_desde) } : null);
    return { vigente: fila(vigenteEn(filas, hoy)), proximo: fila(proximoDespuesDe(filas, hoy)) };
};

// ─── La tabla ────────────────────────────────────────────────

export const getPrecios = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const hoy = hoyFecha();
        const [precios, disciplinas, grupos, config] = await Promise.all([
            cargarPrecios(),
            prisma.disciplina.findMany({
                where: { activo: true },
                orderBy: { nombre: "asc" },
                select: { id: true, nombre: true, niveles: { where: { activo: true }, orderBy: [{ orden: "asc" }, { id: "asc" }], select: { id: true, nombre: true } } },
            }),
            prisma.taller.findMany({
                where: { activo: true },
                orderBy: [{ anio_desde: "asc" }, { nombre: "asc" }],
                select: {
                    id: true, nombre: true, disciplina_id: true, nivel_id: true, complementario: true,
                    _count: { select: { inscripciones: { where: INSCRIPCION_VIGENTE } } },
                },
            }),
            leerConfiguracion(),
        ]);

        const filaDeGrupo = (g: (typeof grupos)[number]) => {
            const efectivo = precioDeGrupoEn(precios, g, hoy);
            return {
                id: g.id,
                nombre: g.nombre,
                inscriptos: g._count.inscripciones,
                complementario: g.complementario,
                propio: celda(precios.porTaller.get(g.id), hoy),
                efectivo: efectivo?.monto ?? null,
                origen: efectivo?.origen ?? null,
            };
        };

        const idsDeDisciplinas = new Set(disciplinas.map((d) => d.id));
        res.json({
            ok: true,
            data: {
                hoy: fechaAISO(hoy),
                redondeo: config.redondeo,
                social: celda(precios.social, hoy),
                disciplinas: disciplinas.map((d) => {
                    const idsDeNiveles = new Set(d.niveles.map((n) => n.id));
                    return {
                        id: d.id,
                        nombre: d.nombre,
                        precio: celda(precios.porDisciplina.get(d.id), hoy),
                        niveles: d.niveles.map((n) => ({
                            id: n.id,
                            nombre: n.nombre,
                            precio: celda(precios.porNivel.get(n.id), hoy),
                            grupos: grupos.filter((g) => g.nivel_id === n.id).map(filaDeGrupo),
                        })),
                        // Grupos de la disciplina que no tienen nivel (o lo tienen dado de baja)
                        grupos: grupos.filter((g) => g.disciplina_id === d.id && (g.nivel_id === null || !idsDeNiveles.has(g.nivel_id))).map(filaDeGrupo),
                    };
                }),
                sin_disciplina: grupos.filter((g) => g.disciplina_id === null || !idsDeDisciplinas.has(g.disciplina_id)).map(filaDeGrupo),
            },
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo los precios");
    }
};

// ─── Cargar un precio ────────────────────────────────────────

type CuerpoPrecio = {
    concepto: "social" | "actividad";
    disciplina_id?: number; nivel_id?: number; taller_id?: number;
    monto: number; vigente_desde: string; mantener_precio_publico?: boolean;
};

async function destinoDe(cuerpo: CuerpoPrecio): Promise<{ destino: DestinoPrecio; nombre: string }> {
    if (cuerpo.concepto === "social") return { destino: { concepto: "social" }, nombre: "Cuota social" };
    if (cuerpo.taller_id !== undefined) {
        const grupo = await prisma.taller.findUnique({ where: { id: cuerpo.taller_id }, select: { nombre: true } });
        if (!grupo) throw new HttpError(404, "Grupo no encontrado.");
        return { destino: { concepto: "actividad", taller_id: cuerpo.taller_id }, nombre: grupo.nombre };
    }
    if (cuerpo.nivel_id !== undefined) {
        const nivel = await prisma.nivel.findUnique({ where: { id: cuerpo.nivel_id }, select: { nombre: true, disciplina: { select: { nombre: true } } } });
        if (!nivel) throw new HttpError(404, "Nivel no encontrado.");
        return { destino: { concepto: "actividad", nivel_id: cuerpo.nivel_id }, nombre: `${nivel.disciplina.nombre} · ${nivel.nombre}` };
    }
    const disciplina = await prisma.disciplina.findUnique({ where: { id: cuerpo.disciplina_id as number }, select: { nombre: true } });
    if (!disciplina) throw new HttpError(404, "Disciplina no encontrada.");
    return { destino: { concepto: "actividad", disciplina_id: cuerpo.disciplina_id as number }, nombre: disciplina.nombre };
}

/** Todos los destinos de actividad que tienen precio cargado, con su lista de precios. */
function destinosDeActividad(tabla: TablaPrecios): { destino: DestinoPrecio; filas: FilaPrecio[] }[] {
    return [
        ...[...tabla.porDisciplina].map(([id, filas]) => ({ destino: { concepto: "actividad", disciplina_id: id } as DestinoPrecio, filas })),
        ...[...tabla.porNivel].map(([id, filas]) => ({ destino: { concepto: "actividad", nivel_id: id } as DestinoPrecio, filas })),
        ...[...tabla.porTaller].map(([id, filas]) => ({ destino: { concepto: "actividad", taller_id: id } as DestinoPrecio, filas })),
    ];
}

const diaAnterior = (fecha: Date): Date => new Date(fecha.getTime() - 86_400_000);

export const crearPrecio = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const cuerpo = req.body as CuerpoPrecio;
        const desde = primerDiaDe(cuerpo.vigente_desde);
        const { destino, nombre } = await destinoDe(cuerpo);

        const resultado = await prisma.$transaction(async (tx: Tx) => {
            let actividadesAjustadas = 0;

            // Al cambiar la cuota social se puede mantener el precio al público: lo que sube la
            // social baja en cada actividad, y la familia sigue pagando lo mismo.
            if (destino.concepto === "social" && cuerpo.mantener_precio_publico) {
                const tabla = await cargarPrecios(tx);
                const socialAntes = vigenteEn(tabla.social, diaAnterior(desde))?.monto ?? 0;
                const diferencia = cuerpo.monto - socialAntes;
                if (diferencia !== 0) {
                    for (const { destino: d, filas } of destinosDeActividad(tabla)) {
                        const antes = vigenteEn(filas, diaAnterior(desde));
                        if (!antes) continue;
                        await guardarPrecio(tx, d, Math.max(0, Math.round((antes.monto - diferencia) * 100) / 100), desde, req.user!.id);
                        actividadesAjustadas++;
                    }
                }
            }

            const precio = await guardarPrecio(tx, destino, cuerpo.monto, desde, req.user!.id);
            return { precio, actividadesAjustadas };
        });

        await auditLog({
            req, accion: "cambiar_precio", entidad: "precio", entidad_id: resultado.precio.id,
            detalle: { de: nombre, monto: cuerpo.monto, vigente_desde: fechaAISO(desde), ...(resultado.actividadesAjustadas > 0 ? { actividades_ajustadas: resultado.actividadesAjustadas } : {}) },
        });

        res.status(201).json({ ok: true, data: resultado.precio, actividadesAjustadas: resultado.actividadesAjustadas });
    } catch (err) {
        handleError(res, err, "Error guardando el precio");
    }
};

// ─── Aumentar todo un X % ────────────────────────────────────

export const aumentarPrecios = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { porcentaje, vigente_desde, incluir_social, aplicar, disciplina_id } = req.body as {
            porcentaje: number; vigente_desde: string; redondeo?: number; incluir_social: boolean; aplicar: boolean; disciplina_id?: number;
        };
        const desde = primerDiaDe(vigente_desde);
        const redondeo = req.body.redondeo ?? (await leerConfiguracion()).redondeo;

        const [tabla, disciplinas, niveles, grupos] = await Promise.all([
            cargarPrecios(),
            prisma.disciplina.findMany({ select: { id: true, nombre: true, activo: true } }),
            prisma.nivel.findMany({ select: { id: true, nombre: true, activo: true, disciplina_id: true, disciplina: { select: { nombre: true, activo: true } } } }),
            prisma.taller.findMany({ select: { id: true, nombre: true, activo: true, disciplina_id: true } }),
        ]);
        if (disciplina_id !== undefined && !disciplinas.some((d) => d.id === disciplina_id)) throw new HttpError(404, "Disciplina no encontrada.");

        const nombreDe = (d: DestinoPrecio): { nombre: string; activo: boolean; disciplina: number | null } | null => {
            if (d.concepto === "social") return { nombre: "Cuota social", activo: true, disciplina: null };
            if ("taller_id" in d) {
                const g = grupos.find((x) => x.id === d.taller_id);
                return g ? { nombre: g.nombre, activo: g.activo, disciplina: g.disciplina_id } : null;
            }
            if ("nivel_id" in d) {
                const n = niveles.find((x) => x.id === d.nivel_id);
                return n ? { nombre: `${n.disciplina.nombre} · ${n.nombre}`, activo: n.activo && n.disciplina.activo, disciplina: n.disciplina_id } : null;
            }
            const disc = disciplinas.find((x) => x.id === d.disciplina_id);
            return disc ? { nombre: disc.nombre, activo: disc.activo, disciplina: disc.id } : null;
        };

        // Con una disciplina elegida el aumento es solo de sus precios (y no toca la cuota social)
        const destinos = [
            ...(incluir_social && disciplina_id === undefined ? [{ destino: { concepto: "social" } as DestinoPrecio, filas: tabla.social }] : []),
            ...destinosDeActividad(tabla),
        ];

        // La base es el precio del día anterior a la vigencia: repetir el mismo aumento para
        // la misma fecha lo corrige, no lo aplica dos veces.
        const cambios = destinos
            .map(({ destino, filas }) => {
                const antes = vigenteEn(filas, diaAnterior(desde));
                const info = nombreDe(destino);
                if (!antes || !info || !info.activo || antes.monto <= 0) return null;
                if (disciplina_id !== undefined && info.disciplina !== disciplina_id) return null;
                return {
                    destino,
                    nombre: info.nombre,
                    tipo: destino.concepto === "social" ? "social" : "taller_id" in destino ? "grupo" : "nivel_id" in destino ? "nivel" : "disciplina",
                    actual: antes.monto,
                    nuevo: redondearA(antes.monto * (1 + porcentaje / 100), redondeo),
                };
            })
            .filter((c): c is NonNullable<typeof c> => c !== null);

        if (aplicar) {
            if (cambios.length === 0) throw new HttpError(400, "No hay precios cargados para aumentar.");
            await prisma.$transaction(async (tx: Tx) => {
                for (const c of cambios) await guardarPrecio(tx, c.destino, c.nuevo, desde, req.user!.id);
            });
            await auditLog({ req, accion: "aumentar_precios", entidad: "precio", detalle: { porcentaje, vigente_desde: fechaAISO(desde), redondeo, incluir_social, ...(disciplina_id !== undefined ? { disciplina_id } : {}), precios: cambios.length } });
        }

        res.status(aplicar ? 201 : 200).json({
            ok: true,
            data: { aplicado: aplicar, vigente_desde: fechaAISO(desde), redondeo, cambios: cambios.map(({ destino: _d, ...c }) => c) },
        });
    } catch (err) {
        handleError(res, err, "Error aumentando los precios");
    }
};

// ─── Historial y anulación ───────────────────────────────────

export const getHistorial = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const disciplina_id = queryInt(req.query.disciplina_id, "disciplina_id");
        const nivel_id = queryInt(req.query.nivel_id, "nivel_id");
        const taller_id = queryInt(req.query.taller_id, "taller_id");
        const social = queryString(req.query.concepto) === "social";

        const elegidos = [disciplina_id, nivel_id, taller_id].filter((v) => v !== undefined).length + (social ? 1 : 0);
        if (elegidos !== 1) throw new HttpError(400, "Indicá de qué querés ver el historial: la cuota social, una disciplina, un nivel o un grupo.");

        const where: Prisma.PrecioWhereInput = social
            ? { concepto: "social" }
            : { concepto: "actividad", disciplina_id: disciplina_id ?? null, nivel_id: nivel_id ?? null, taller_id: taller_id ?? null };

        const filas = await prisma.precio.findMany({
            where,
            orderBy: [{ vigente_desde: "desc" }, { id: "desc" }],
            take: 60,
            select: { id: true, monto: true, vigente_desde: true, activo: true, creado_at: true },
        });

        res.json({ ok: true, data: filas });
    } catch (err) {
        handleError(res, err, "Error obteniendo el historial de precios");
    }
};

/** Baja lógica de un precio: deja de contar y rige el anterior (o, en un grupo, el heredado). */
export const anularPrecio = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const precio = await prisma.precio.findUnique({ where: { id } });
        if (!precio) throw new HttpError(404, "Precio no encontrado.");
        if (!precio.activo) throw new HttpError(400, "Ese precio ya estaba anulado.");

        await prisma.precio.update({ where: { id }, data: { activo: false } });
        await auditLog({ req, accion: "anular_precio", entidad: "precio", entidad_id: id, detalle: { monto: Number(precio.monto), vigente_desde: fechaAISO(precio.vigente_desde) } });

        res.json({ ok: true, message: "Precio anulado. Las cuotas ya generadas no cambian." });
    } catch (err) {
        handleError(res, err, "Error anulando el precio");
    }
};
