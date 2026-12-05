import { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { AuthRequest } from "../../shared/middlewares/authMiddleware";
import { auditLog } from "../../shared/utils/auditLog";
import { parseId } from "../../shared/utils/parseId";
import { handleError, HttpError } from "../../shared/utils/httpError";
import { queryBool, queryInt, queryString } from "../../shared/utils/parseQuery";
import type { Permiso } from "../../shared/permisos/catalogo";
import {
    aFamiliaResumen, crearFamilia as crearFamiliaEnBase, cuentaPorFamilia, CUENTA_SIN_DEUDA,
    DatosFamilia, DatosResponsable, SELECT_FAMILIA_RESUMEN, soloDigitos, sugerirFamilias,
} from "./familias.service";
import { saldosAFavor } from "../cobros/cobros.service";

const ERRORES = { notFound: "Familia no encontrada." };

// ─── Listado ─────────────────────────────────────────────────

export const getFamilias = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const search = queryString(req.query.search);
        const activo = queryBool(req.query.activo);

        const where: Prisma.FamiliaWhereInput = {};
        if (activo !== undefined) where.activo = activo;
        if (search) {
            // Con cuatro dígitos o más también se busca por documento y por teléfono
            const digitos = soloDigitos(search);
            const porNumero = digitos.length >= 4;
            where.OR = [
                { nombre: { contains: search, mode: "insensitive" } },
                { responsables: { some: { activo: true, OR: [
                    { nombre: { contains: search, mode: "insensitive" } },
                    ...(porNumero ? [{ dni: { contains: digitos } }, { telefono: { contains: digitos } }] : []),
                ] } } },
                { alumnos: { some: { OR: [
                    { nombre: { contains: search, mode: "insensitive" } },
                    { apellido: { contains: search, mode: "insensitive" } },
                    ...(porNumero ? [{ dni: { contains: digitos } }] : []),
                ] } } },
            ];
        }

        const familias = await prisma.familia.findMany({
            where,
            orderBy: [{ nombre: "asc" }, { id: "asc" }],
            select: { ...SELECT_FAMILIA_RESUMEN, usuarios: { where: { activo: true }, select: { id: true } } },
        });

        // La deuda es dato de cobranza: solo para quien puede ver cuotas
        const cuentas = req.user!.permisos.has("cuotas.ver") ? await cuentaPorFamilia(familias.map((f) => f.id)) : null;
        const aFavor = cuentas ? await saldosAFavor(familias.map((f) => f.id)) : null;

        res.json({
            ok: true,
            data: familias.map((f) => ({
                ...aFamiliaResumen(f),
                tieneAccesoPortal: f.usuarios.length > 0,
                ...(cuentas ? { cuenta: { ...(cuentas.get(f.id) ?? CUENTA_SIN_DEUDA), saldoAFavor: aFavor?.get(f.id) ?? 0 } } : {}),
            })),
        });
    } catch (err) {
        handleError(res, err, "Error obteniendo familias");
    }
};

// ─── Sugerencias para el alta de un socio ────────────────────

export const getSugerencias = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const sugerencias = await sugerirFamilias({
            apellido: queryString(req.query.apellido),
            dni: queryString(req.query.dni),
            telefono: queryString(req.query.telefono),
            direccion: queryString(req.query.direccion),
        });
        // Al cambiar a un socio de familia, la suya no se ofrece
        const excluir = queryInt(req.query.excluir, "excluir");
        res.json({ ok: true, data: sugerencias.filter((s) => s.id !== excluir) });
    } catch (err) {
        handleError(res, err, "Error buscando familias parecidas");
    }
};

// ─── Ficha de la familia ─────────────────────────────────────

export const getFamiliaById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const puede = (permiso: Permiso) => req.user!.permisos.has(permiso);

        const familia = await prisma.familia.findUnique({
            where: { id },
            select: {
                id: true, nombre: true, direccion: true, notas: true, activo: true, creado_at: true,
                responsables: {
                    orderBy: [{ activo: "desc" }, { es_titular: "desc" }, { id: "asc" }],
                    select: { id: true, nombre: true, dni: true, telefono: true, email: true, parentesco: true, es_titular: true, activo: true },
                },
                alumnos: {
                    orderBy: [{ activo: "desc" }, { fecha_nacimiento: "asc" }, { id: "asc" }],
                    select: {
                        id: true, nombre: true, apellido: true, dni: true, fecha_nacimiento: true, activo: true,
                        inscripciones: {
                            where: { activa: true, taller: { activo: true } },
                            select: { taller: { select: { id: true, nombre: true } } },
                        },
                    },
                },
                usuarios: {
                    where: { rol: { nombre: "socio" } },
                    orderBy: [{ activo: "desc" }, { nombre: "asc" }],
                    select: { id: true, nombre: true, email: true, activo: true },
                },
            },
        });
        if (!familia) throw new HttpError(404, ERRORES.notFound);

        const { alumnos, usuarios, ...datos } = familia;
        const data: Record<string, unknown> = {
            ...datos,
            socios: alumnos.map(({ inscripciones, ...a }) => ({ ...a, talleres: inscripciones.map((i) => i.taller) })),
        };

        if (puede("portal.accesos")) data.accesos = usuarios;

        if (puede("cuotas.ver")) {
            const [cuentas, cuotas] = await Promise.all([
                cuentaPorFamilia([id]),
                prisma.cuota.findMany({
                    where: { alumno: { familia_id: id }, estado: { not: "anulada" } },
                    // Dentro del mes: por socio, y primero la cuota social
                    orderBy: [{ anio: "desc" }, { mes: "desc" }, { alumno_id: "asc" }, { concepto: "desc" }, { id: "asc" }],
                    take: 240,
                    select: {
                        id: true, mes: true, anio: true, estado: true, concepto: true, descripcion: true, vencimiento: true,
                        monto_original: true, descuento_aplicado: true, monto_final: true, descuento_detalle: true,
                        alumno: { select: { id: true, nombre: true, apellido: true } },
                        inscripcion: { select: { taller: { select: { id: true, nombre: true } } } },
                        pagos: { where: { anulado: false }, select: { monto_abonado: true } },
                    },
                }),
            ]);

            // Lo que la familia pagó de más y todavía no se usó
            data.cuenta = { ...(cuentas.get(id) ?? CUENTA_SIN_DEUDA), saldoAFavor: (await saldosAFavor([id])).get(id) ?? 0 };
            data.cuotas = cuotas.map(({ inscripcion, pagos, descripcion, ...c }) => {
                const abonado = pagos.reduce((s, p) => s + Number(p.monto_abonado), 0);
                const saldo = c.estado === "pendiente" ? Math.max(0, Number(c.monto_final) - abonado) : 0;
                return {
                    ...c,
                    descripcion: descripcion ?? inscripcion?.taller.nombre ?? "Cuota",
                    taller: inscripcion?.taller ?? null,
                    abonado: Math.round(abonado * 100) / 100,
                    saldo: Math.round(saldo * 100) / 100,
                };
            });
        }

        res.json({ ok: true, data });
    } catch (err) {
        handleError(res, err, "Error obteniendo la familia", ERRORES);
    }
};

// ─── Alta y edición ──────────────────────────────────────────

export const crearFamilia = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const datos = req.body as DatosFamilia;
        const familia = await prisma.$transaction((tx) => crearFamiliaEnBase(tx, datos));
        await auditLog({ req, accion: "crear", entidad: "familia", entidad_id: familia.id, detalle: { nombre: familia.nombre, responsables: datos.responsables?.length ?? 0 } });
        res.status(201).json({ ok: true, data: familia });
    } catch (err) {
        handleError(res, err, "Error creando la familia");
    }
};

export const editarFamilia = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const id = parseId(req.params.id);
        const cambios = req.body as { nombre?: string; direccion?: string | null; notas?: string | null; activo?: boolean };

        const actual = await prisma.familia.findUnique({
            where: { id },
            select: { activo: true, _count: { select: { alumnos: { where: { activo: true } } } } },
        });
        if (!actual) throw new HttpError(404, ERRORES.notFound);

        if (cambios.activo === false && actual.activo && actual._count.alumnos > 0) {
            throw new HttpError(400, "La familia tiene socios activos. Para darla de baja, primero pasalos a otra familia o dalos de baja.");
        }

        const familia = await prisma.familia.update({ where: { id }, data: cambios });

        const accion = cambios.activo === true && !actual.activo ? "reactivar" : cambios.activo === false && actual.activo ? "desactivar" : "editar";
        await auditLog({ req, accion, entidad: "familia", entidad_id: id, detalle: cambios });
        res.json({ ok: true, data: familia });
    } catch (err) {
        handleError(res, err, "Error editando la familia", ERRORES);
    }
};

// ─── Responsables ────────────────────────────────────────────

const SELECT_RESPONSABLE = {
    id: true, familia_id: true, nombre: true, dni: true, telefono: true, email: true, parentesco: true, es_titular: true, activo: true,
} satisfies Prisma.ResponsableSelect;

export const agregarResponsable = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const familia_id = parseId(req.params.id);
        const { es_titular, ...datos } = req.body as DatosResponsable;

        const responsable = await prisma.$transaction(async (tx) => {
            const familia = await tx.familia.findUnique({
                where: { id: familia_id },
                select: { _count: { select: { responsables: { where: { activo: true, es_titular: true } } } } },
            });
            if (!familia) throw new HttpError(404, ERRORES.notFound);

            // Siempre hay un titular: el primero que se carga lo es aunque no se lo marque
            const titular = es_titular === true || familia._count.responsables === 0;
            if (titular) await tx.responsable.updateMany({ where: { familia_id, es_titular: true }, data: { es_titular: false } });

            return tx.responsable.create({ data: { ...datos, familia_id, es_titular: titular }, select: SELECT_RESPONSABLE });
        });

        await auditLog({ req, accion: "crear", entidad: "responsable", entidad_id: responsable.id, detalle: { familia_id, nombre: responsable.nombre } });
        res.status(201).json({ ok: true, data: responsable });
    } catch (err) {
        handleError(res, err, "Error agregando el responsable", ERRORES);
    }
};

export const editarResponsable = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const familia_id = parseId(req.params.id);
        const id = parseId(req.params.responsableId, "responsable");
        const { es_titular, ...cambios } = req.body as Partial<DatosResponsable> & { activo?: boolean };

        const responsable = await prisma.$transaction(async (tx) => {
            const actual = await tx.responsable.findFirst({ where: { id, familia_id }, select: { es_titular: true, activo: true } });
            if (!actual) throw new HttpError(404, "Responsable no encontrado.");

            const quedaActivo = cambios.activo ?? actual.activo;
            const quedaTitular = quedaActivo && (es_titular ?? actual.es_titular);

            if (quedaTitular && !actual.es_titular) {
                await tx.responsable.updateMany({ where: { familia_id, es_titular: true }, data: { es_titular: false } });
            }
            await tx.responsable.update({ where: { id }, data: { ...cambios, es_titular: quedaTitular } });

            // Si el titular deja de serlo (o se da de baja), pasa a serlo otro responsable vigente
            if (actual.es_titular && !quedaTitular) {
                const siguiente = await tx.responsable.findFirst({ where: { familia_id, activo: true, id: { not: id } }, orderBy: { id: "asc" }, select: { id: true } });
                if (siguiente) await tx.responsable.update({ where: { id: siguiente.id }, data: { es_titular: true } });
                else if (quedaActivo) await tx.responsable.update({ where: { id }, data: { es_titular: true } });
            }

            return tx.responsable.findUniqueOrThrow({ where: { id }, select: SELECT_RESPONSABLE });
        });

        const accion = cambios.activo === false ? "desactivar" : cambios.activo === true ? "reactivar" : "editar";
        await auditLog({ req, accion, entidad: "responsable", entidad_id: id, detalle: { familia_id, ...req.body } });
        res.json({ ok: true, data: responsable });
    } catch (err) {
        handleError(res, err, "Error editando el responsable", ERRORES);
    }
};
