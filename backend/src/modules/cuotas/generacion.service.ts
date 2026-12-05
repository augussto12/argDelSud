import { Prisma, Configuracion } from "@prisma/client";
import prisma from "../../prismaClient";
import logger from "../../shared/utils/logger";
import { HttpError } from "../../shared/utils/httpError";
import { fechaAISO, fechaISOEnArgentina, finDeMes, hoyFecha, hoyISO, inicioDeMes, periodoActual } from "../../shared/utils/fechas";
import { normalizar } from "../familias/familias.service";
import {
    calcularCuotasFamilia, claveActividad, claveSocial, CLAVE_SOCIAL_FAMILIA,
    type CuotaCalculada, type DescuentoEntrada, type EntradaCalculo, type ReglaEntrada,
} from "./calculo";
import { cargarPrecios, precioDeGrupoEn, precioSocialEn, type TablaPrecios } from "./precios.service";
import { leerConfiguracion, paraCalculo } from "./configuracion.service";
import { aplicarSaldoAFavor } from "../cobros/cobros.service";

/**
 * Generación de las cuotas del mes.
 *
 * No hay un paso de "generar cuotas" que alguien tenga que acordarse de hacer: las cuotas
 * del mes en curso se generan solas todos los días, al inscribir a alguien (solo para esa
 * familia) y desde el botón "Actualizar". Es repetible: correrla dos veces no duplica nada.
 *
 * Se trabaja una transacción por familia. Si una falla, se anota y se sigue con las demás.
 * El importe se calcula con `calcularCuotasFamilia` y queda fijo en la cuota, junto con la
 * frase que lo explica: un cambio de precio o de regla no altera cuotas ya generadas.
 *
 * Estas cuotas no son plata: son lo que el club espera cobrar. A tesorería entra recién
 * lo que se cobra.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** Una cuota que nace después del vencimiento del mes (alta tardía) vence a estos días de generada. */
const DIAS_PARA_PAGAR_ALTA_TARDIA = 10;

// ─── Contexto: lo que vale para todas las familias en un mes ──

export interface Contexto {
    mes: number;
    anio: number;
    primerDia: Date;
    ultimoDia: Date;
    config: Configuracion;
    precios: TablaPrecios;
    reglaHermano: ReglaEntrada | null;
    reglaSegundaActividad: ReglaEntrada | null;
}

export async function cargarContexto(mes: number, anio: number): Promise<Contexto> {
    const [config, precios, reglas] = await Promise.all([
        leerConfiguracion(),
        cargarPrecios(),
        prisma.tipoDescuento.findMany({
            where: { activo: true, clase: { in: ["regla_hermano", "regla_segunda_actividad"] } },
            include: { escalas: { where: { activo: true } } },
        }),
    ]);

    const regla = (clase: string): ReglaEntrada | null => {
        const tipo = reglas.find((r) => r.clase === clase);
        if (!tipo) return null;
        return {
            tipoId: tipo.id,
            nombre: tipo.nombre,
            porcentaje: Number(tipo.porcentaje ?? 0),
            escalas: tipo.escalas.map((e) => ({ desde: e.posicion_desde, porcentaje: Number(e.porcentaje) })),
            alcanzaSocial: tipo.alcanza_social,
        };
    };

    return {
        mes, anio,
        primerDia: inicioDeMes(anio, mes),
        ultimoDia: finDeMes(anio, mes),
        config, precios,
        reglaHermano: regla("regla_hermano"),
        reglaSegundaActividad: regla("regla_segunda_actividad"),
    };
}

export const contextoActual = (): Promise<Contexto> => {
    const { mes, anio } = periodoActual();
    return cargarContexto(mes, anio);
};

/** Cómo se muestra la cuota de un grupo: "Fútbol · Liga 2012". */
export function descripcionDeGrupo(grupo: { nombre: string; disciplina?: { nombre: string } | null }): string {
    if (!grupo.disciplina) return grupo.nombre;
    return normalizar(grupo.nombre).startsWith(normalizar(grupo.disciplina.nombre))
        ? grupo.nombre
        : `${grupo.disciplina.nombre} · ${grupo.nombre}`;
}

/** Un grupo que se dicta (aunque sea un día) en el mes del contexto. */
const grupoVigente = (ctx: Contexto) => ({
    activo: true,
    fecha_inicio: { lte: ctx.ultimoDia },
    OR: [{ fecha_fin: null }, { fecha_fin: { gte: ctx.primerDia } }],
});

// ─── De la base a la función de cálculo ──────────────────────

/** "Si además este socio se inscribiera en este grupo": para la vista previa de una inscripción. */
export interface Suposicion {
    alumnoId: number;
    tallerId: number;
}

const SELECT_GRUPO = {
    id: true, nombre: true, disciplina_id: true, nivel_id: true, complementario: true,
    disciplina: { select: { nombre: true } },
} as const;

async function armarEntrada(db: Db, familiaId: number, ctx: Contexto, suponer?: Suposicion) {
    const alumnos = await db.alumno.findMany({
        where: { familia_id: familiaId, activo: true },
        orderBy: [{ fecha_nacimiento: "asc" }, { id: "asc" }],
        select: {
            id: true, nombre: true, apellido: true, fecha_nacimiento: true,
            inscripciones: {
                where: { activa: true, fecha_inscripcion: { lte: ctx.ultimoDia }, taller: grupoVigente(ctx) },
                orderBy: { id: "asc" },
                select: { id: true, fecha_inscripcion: true, taller: { select: SELECT_GRUPO } },
            },
        },
    });

    const grupoSupuesto = suponer
        ? await db.taller.findFirst({ where: { id: suponer.tallerId, ...grupoVigente(ctx) }, select: SELECT_GRUPO })
        : null;

    const idsAlumnos = alumnos.map((a) => a.id);
    const idsInscripciones = alumnos.flatMap((a) => a.inscripciones.map((i) => i.id));
    const asignados = idsAlumnos.length === 0 ? [] : await db.descuentoAsignado.findMany({
        where: {
            activo: true,
            // Vigente = con algún día dentro del mes
            fecha_inicio: { lte: ctx.ultimoDia },
            fecha_fin: { gte: ctx.primerDia },
            tipo: { activo: true, clase: { in: ["condicion", "beca"] } },
            OR: [{ familia_id: familiaId }, { alumno_id: { in: idsAlumnos } }, { inscripcion_id: { in: idsInscripciones } }],
        },
        select: {
            id: true, familia_id: true, alumno_id: true, inscripcion_id: true, porcentaje: true, monto_fijo: true,
            tipo: { select: { id: true, nombre: true, clase: true, porcentaje: true, alcanza_social: true } },
        },
    });

    const descuentos: DescuentoEntrada[] = asignados.map((d) => {
        const esBeca = d.tipo.clase === "beca";
        return {
            id: d.id,
            tipoId: d.tipo.id,
            nombre: d.tipo.nombre,
            clase: esBeca ? "beca" : "condicion",
            destino: d.inscripcion_id !== null ? { tipo: "inscripcion", id: d.inscripcion_id }
                : d.alumno_id !== null ? { tipo: "alumno", id: d.alumno_id }
                    : { tipo: "familia" },
            // En una condición el porcentaje es el del tipo: si el club lo cambia, rige para todos
            porcentaje: esBeca
                ? (d.porcentaje !== null ? Number(d.porcentaje) : null)
                : Number(d.tipo.porcentaje ?? 0),
            montoFijo: esBeca && d.monto_fijo !== null ? Number(d.monto_fijo) : null,
            alcanzaSocial: d.tipo.alcanza_social,
        };
    });

    const precioDe = (grupo: { id: number; disciplina_id: number | null; nivel_id: number | null }) =>
        precioDeGrupoEn(ctx.precios, grupo, ctx.primerDia)?.monto ?? null;

    const entrada: EntradaCalculo = {
        mes: ctx.mes,
        anio: ctx.anio,
        config: paraCalculo(ctx.config),
        precioSocial: precioSocialEn(ctx.precios, ctx.primerDia),
        reglaHermano: ctx.reglaHermano,
        reglaSegundaActividad: ctx.reglaSegundaActividad,
        descuentos,
        socios: alumnos.map((a) => ({
            id: a.id,
            nombre: a.nombre,
            fechaNacimiento: fechaAISO(a.fecha_nacimiento),
            actividades: [
                ...a.inscripciones.map((i) => ({
                    inscripcionId: i.id,
                    tallerId: i.taller.id,
                    descripcion: descripcionDeGrupo(i.taller),
                    disciplinaId: i.taller.disciplina_id,
                    complementario: i.taller.complementario,
                    precio: precioDe(i.taller),
                    fechaInscripcion: fechaAISO(i.fecha_inscripcion),
                })),
                // La inscripción supuesta lleva un id negativo: no existe todavía
                ...(grupoSupuesto && suponer && suponer.alumnoId === a.id && !a.inscripciones.some((i) => i.taller.id === grupoSupuesto.id)
                    ? [{
                        inscripcionId: -1,
                        tallerId: grupoSupuesto.id,
                        descripcion: descripcionDeGrupo(grupoSupuesto),
                        disciplinaId: grupoSupuesto.disciplina_id,
                        complementario: grupoSupuesto.complementario,
                        precio: precioDe(grupoSupuesto),
                        fechaInscripcion: hoyISO(),
                    }]
                    : []),
            ],
        })),
    };

    return { entrada, alumnos: alumnos.map((a) => ({ id: a.id, nombre: a.nombre, apellido: a.apellido })) };
}

// ─── Lo ya generado ──────────────────────────────────────────

const SELECT_GENERADA = {
    id: true, alumno_id: true, concepto: true, estado: true, descripcion: true,
    monto_original: true, descuento_aplicado: true, monto_final: true, descuento_detalle: true,
    inscripcion: { select: { taller: { select: { id: true, disciplina_id: true } } } },
    pagos: { where: { anulado: false }, select: { monto_abonado: true } },
} as const;

type Generada = Prisma.CuotaGetPayload<{ select: typeof SELECT_GENERADA }>;

/** Las cuotas del mes de esos socios (sociales y de actividad, también las anuladas), por clave. */
async function generadasPorClave(db: Db, alumnoIds: number[], ctx: Contexto): Promise<Map<string, Generada>> {
    const cuotas = alumnoIds.length === 0 ? [] : await db.cuota.findMany({
        where: { alumno_id: { in: alumnoIds }, mes: ctx.mes, anio: ctx.anio, concepto: { in: ["social", "actividad"] } },
        orderBy: { id: "asc" },
        select: SELECT_GENERADA,
    });

    const porClave = new Map<string, Generada>();
    for (const c of cuotas) {
        if (c.concepto === "social") {
            porClave.set(claveSocial(c.alumno_id), c);
            // Con cuota social por familia alcanza con que uno de sus socios ya la tenga
            if (ctx.config.social_por === "familia" && !porClave.has(CLAVE_SOCIAL_FAMILIA)) porClave.set(CLAVE_SOCIAL_FAMILIA, c);
        } else if (c.inscripcion) {
            porClave.set(claveActividad(c.alumno_id, c.inscripcion.taller.disciplina_id, c.inscripcion.taller.id), c);
        }
    }
    return porClave;
}

function vencimientoDe(ctx: Contexto): Date {
    const delMes = new Date(Date.UTC(ctx.anio, ctx.mes - 1, ctx.config.dia_vencimiento));
    const hoy = hoyFecha();
    return hoy > delMes ? new Date(hoy.getTime() + DIAS_PARA_PAGAR_ALTA_TARDIA * 86_400_000) : delMes;
}

const filaDeCuota = (c: CuotaCalculada, ctx: Contexto, vencimiento: Date): Prisma.CuotaCreateManyInput => ({
    alumno_id: c.alumnoId,
    concepto: c.concepto,
    inscripcion_id: c.inscripcionId,
    mes: ctx.mes,
    anio: ctx.anio,
    descripcion: c.descripcion,
    vencimiento,
    monto_original: c.montoOriginal,
    descuento_aplicado: c.descuento,
    monto_final: c.montoFinal,
    tipo_descuento_id: c.tipoDescuentoId,
    descuento_detalle: c.detalle,
    // Un descuento del 100 % deja la cuota en $0: no hay nada que cobrar
    estado: c.montoFinal <= 0 ? "pagada" : "pendiente",
});

const bloquearFamilia = (tx: Prisma.TransactionClient, familiaId: number) =>
    tx.$queryRaw`SELECT id FROM argentinos_del_sud.familias WHERE id = ${familiaId} FOR UPDATE`;

// ─── Generar ─────────────────────────────────────────────────

/** Crea las cuotas que le faltan a una familia en el mes del contexto. Las que ya existen no se tocan. */
export async function generarCuotasDeFamilia(familiaId: number, ctx: Contexto): Promise<{ generadas: number; avisos: string[] }> {
    return prisma.$transaction(async (tx) => {
        // Se bloquea la familia: la generación y un cobro no se pisan
        await bloquearFamilia(tx, familiaId);

        const { entrada } = await armarEntrada(tx, familiaId, ctx);
        if (entrada.socios.length === 0) return { generadas: 0, avisos: [] };

        const { cuotas, avisos } = calcularCuotasFamilia(entrada);
        const yaGeneradas = await generadasPorClave(tx, entrada.socios.map((s) => s.id), ctx);
        const nuevas = cuotas.filter((c) => !yaGeneradas.has(c.clave));

        if (nuevas.length > 0) {
            const vencimiento = vencimientoDe(ctx);
            await tx.cuota.createMany({ data: nuevas.map((c) => filaDeCuota(c, ctx, vencimiento)), skipDuplicates: true });
            // Si la familia tenía saldo a favor (pagó de más), se usa solo en las cuotas que acaban de nacer
            await aplicarSaldoAFavor(tx, familiaId, null);
        }
        return { generadas: nuevas.length, avisos };
    });
}

export interface ResumenGeneracion {
    mes: number;
    anio: number;
    generadas: number;
    familias: number;
    para_revisar: { familia_id: number; familia: string; motivo: string }[];
    cuando: string;
}

let generando = false;

/**
 * Genera las cuotas que falten en un mes, para todas las familias con socios activos
 * (o solo para las indicadas). Devuelve un resumen pensado para mostrarse tal cual.
 */
export async function generarMes(mes: number, anio: number, familiaIds?: number[]): Promise<ResumenGeneracion> {
    const esCompleta = !familiaIds;
    if (esCompleta) {
        if (generando) throw new HttpError(409, "Ya se están generando las cuotas. Probá de nuevo en un minuto.");
        generando = true;
    }

    try {
        const ctx = await cargarContexto(mes, anio);
        const familias = await prisma.familia.findMany({
            where: { activo: true, alumnos: { some: { activo: true } }, ...(familiaIds ? { id: { in: familiaIds } } : {}) },
            orderBy: { id: "asc" },
            select: { id: true, nombre: true },
        });

        const resumen: ResumenGeneracion = { mes, anio, generadas: 0, familias: familias.length, para_revisar: [], cuando: new Date().toISOString() };

        for (const familia of familias) {
            try {
                const r = await generarCuotasDeFamilia(familia.id, ctx);
                resumen.generadas += r.generadas;
                if (r.avisos.length > 0) resumen.para_revisar.push({ familia_id: familia.id, familia: familia.nombre, motivo: r.avisos.join(" ") });
            } catch (err) {
                logger.error({ err, familia_id: familia.id }, "No se pudieron generar las cuotas de una familia");
                resumen.para_revisar.push({ familia_id: familia.id, familia: familia.nombre, motivo: "No se pudieron generar sus cuotas por un error. Probá con «Actualizar»." });
            }
        }

        if (esCompleta) {
            await prisma.configuracion.update({
                where: { id: 1 },
                data: { ultima_generacion: new Date(), ultima_generacion_resumen: resumen as unknown as Prisma.InputJsonValue },
            });
            logger.info({ mes, anio, generadas: resumen.generadas, familias: resumen.familias, para_revisar: resumen.para_revisar.length }, "Cuotas del mes generadas");
        }
        return resumen;
    } finally {
        if (esCompleta) generando = false;
    }
}

const MESES = ["", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const miles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export function mensajeDeResumen(r: ResumenGeneracion): string {
    const periodo = `${MESES[r.mes]} de ${r.anio}`;
    const partes = [
        r.generadas > 0
            ? `${r.generadas === 1 ? "Se generó 1 cuota" : `Se generaron ${miles(r.generadas)} cuotas`} de ${periodo}.`
            : `Las cuotas de ${periodo} ya estaban al día: no faltaba generar ninguna.`,
    ];
    if (r.para_revisar.length > 0) {
        partes.push(r.para_revisar.length === 1 ? "Hay 1 familia para revisar." : `Hay ${r.para_revisar.length} familias para revisar.`);
    }
    return partes.join(" ");
}

/**
 * Después de un alta o una inscripción: genera lo que le falte a la familia de ese socio en
 * el mes en curso. No interrumpe la operación que la llamó: si falla, queda en el log y la
 * tarea diaria lo vuelve a intentar.
 */
export async function generarCuotasDelSocio(alumnoId: number): Promise<number> {
    try {
        const config = await leerConfiguracion();
        if (!config.generacion_automatica) return 0;
        const alumno = await prisma.alumno.findUnique({ where: { id: alumnoId }, select: { familia_id: true, activo: true } });
        if (!alumno?.activo || alumno.familia_id === null) return 0;
        const { generadas } = await generarCuotasDeFamilia(alumno.familia_id, await contextoActual());
        return generadas;
    } catch (err) {
        logger.warn({ err, alumno_id: alumnoId }, "No se pudieron generar las cuotas del socio en el momento");
        return 0;
    }
}

// ─── Vista previa y recalcular ───────────────────────────────

export interface ImporteDeCuota {
    monto_original: number;
    descuento: number;
    monto_final: number;
    detalle: string | null;
}

export interface CambioDeCuota {
    cuota_id: number;
    alumno_id: number;
    concepto: string;
    descripcion: string;
    actual: ImporteDeCuota;
    nuevo: ImporteDeCuota;
    nuevo_tipo_descuento_id: number | null;
    abonado: number;
    /** false = ya tiene pagos por más que el importe nuevo: no se cambia */
    aplicable: boolean;
}

export interface Comparacion {
    /** Lo que da el cálculo con las reglas y los precios de hoy */
    calculo: CuotaCalculada[];
    /** Cuotas pendientes cuyo importe cambiaría */
    cambios: CambioDeCuota[];
    /** Cuotas que faltan generar */
    faltan: CuotaCalculada[];
    avisos: string[];
    socios: { id: number; nombre: string; apellido: string }[];
}

const centavos = (valor: Prisma.Decimal | number): number => Math.round(Number(valor) * 100);

async function comparar(db: Db, familiaId: number, ctx: Contexto, suponer?: Suposicion): Promise<Comparacion> {
    const { entrada, alumnos } = await armarEntrada(db, familiaId, ctx, suponer);
    const { cuotas, avisos } = calcularCuotasFamilia(entrada);
    const generadas = await generadasPorClave(db, alumnos.map((a) => a.id), ctx);

    const cambios: CambioDeCuota[] = [];
    const faltan: CuotaCalculada[] = [];
    for (const c of cuotas) {
        const existente = generadas.get(c.clave);
        if (!existente) {
            faltan.push(c);
            continue;
        }
        // Una cuota pagada o anulada no se toca nunca. La excepción es la que quedó "pagada"
        // solo porque un descuento del 100 % la dejó en $0: nadie la pagó, así que si el
        // descuento cambia tiene que poder volver a su importe.
        const quedoEnCero = existente.estado === "pagada" && centavos(existente.monto_final) === 0 && existente.pagos.length === 0;
        if (existente.estado !== "pendiente" && !quedoEnCero) continue;
        const cambia = centavos(existente.monto_final) !== centavos(c.montoFinal) || centavos(existente.monto_original) !== centavos(c.montoOriginal);
        if (!cambia) continue;

        const abonado = existente.pagos.reduce((s, p) => s + centavos(p.monto_abonado), 0) / 100;
        cambios.push({
            cuota_id: existente.id,
            alumno_id: existente.alumno_id,
            concepto: existente.concepto,
            descripcion: existente.descripcion ?? c.descripcion,
            actual: {
                monto_original: Number(existente.monto_original),
                descuento: Number(existente.descuento_aplicado),
                monto_final: Number(existente.monto_final),
                detalle: existente.descuento_detalle,
            },
            nuevo: { monto_original: c.montoOriginal, descuento: c.descuento, monto_final: c.montoFinal, detalle: c.detalle },
            nuevo_tipo_descuento_id: c.tipoDescuentoId,
            abonado,
            aplicable: abonado <= c.montoFinal,
        });
    }

    return { calculo: cuotas, cambios, faltan, avisos, socios: alumnos };
}

/** Qué pasaría si se recalculara el mes de una familia. No modifica nada. */
export const verRecalculo = (familiaId: number, ctx: Contexto, suponer?: Suposicion): Promise<Comparacion> =>
    comparar(prisma, familiaId, ctx, suponer);

/**
 * Recalcula las cuotas PENDIENTES del mes de una familia con las reglas de hoy (entró un
 * hermano, se asignó una beca) y genera las que falten. Las pagadas y las anuladas no se
 * tocan. Tampoco una que ya tenga pagos por más que su importe nuevo.
 */
export async function aplicarRecalculo(familiaId: number, ctx: Contexto): Promise<{ actualizadas: number; generadas: number; sin_cambiar: number }> {
    return prisma.$transaction(async (tx) => {
        await bloquearFamilia(tx, familiaId);
        const { cambios, faltan } = await comparar(tx, familiaId, ctx);

        let actualizadas = 0;
        for (const cambio of cambios.filter((c) => c.aplicable)) {
            await tx.cuota.update({
                where: { id: cambio.cuota_id },
                data: {
                    monto_original: cambio.nuevo.monto_original,
                    descuento_aplicado: cambio.nuevo.descuento,
                    monto_final: cambio.nuevo.monto_final,
                    descuento_detalle: cambio.nuevo.detalle,
                    tipo_descuento_id: cambio.nuevo_tipo_descuento_id,
                    // Si con el importe nuevo lo ya abonado alcanza (o quedó en $0), la cuota queda paga
                    estado: cambio.abonado >= cambio.nuevo.monto_final ? "pagada" : "pendiente",
                },
            });
            actualizadas++;
        }

        if (faltan.length > 0) {
            const vencimiento = vencimientoDe(ctx);
            await tx.cuota.createMany({ data: faltan.map((c) => filaDeCuota(c, ctx, vencimiento)), skipDuplicates: true });
        }

        return { actualizadas, generadas: faltan.length, sin_cambiar: cambios.filter((c) => !c.aplicable).length };
    });
}

/**
 * Después de asignar o cambiar un descuento: recalcula el mes en curso de la familia a la
 * que alcanza. Devuelve cuántas cuotas cambió.
 */
export async function recalcularFamiliaDe(destino: { familia_id: number | null; alumno_id: number | null; inscripcion_id: number | null }): Promise<number> {
    let familiaId = destino.familia_id;
    if (familiaId === null) {
        const alumnoId = destino.alumno_id
            ?? (destino.inscripcion_id !== null
                ? (await prisma.inscripcion.findUnique({ where: { id: destino.inscripcion_id }, select: { alumno_id: true } }))?.alumno_id
                : null);
        if (!alumnoId) return 0;
        familiaId = (await prisma.alumno.findUnique({ where: { id: alumnoId }, select: { familia_id: true } }))?.familia_id ?? null;
    }
    if (familiaId === null) return 0;
    const { actualizadas } = await aplicarRecalculo(familiaId, await contextoActual());
    return actualizadas;
}

// ─── Tarea diaria ────────────────────────────────────────────

const CADA_HORA = 60 * 60 * 1000;

async function generarSiHaceFalta(): Promise<void> {
    try {
        const config = await leerConfiguracion();
        if (!config.generacion_automatica) return;
        // Una vez por día: la primera revisión después de la medianoche de Argentina
        if (config.ultima_generacion && fechaISOEnArgentina(config.ultima_generacion) === hoyISO()) return;
        const { mes, anio } = periodoActual();
        await generarMes(mes, anio);
    } catch (err) {
        logger.warn({ err }, "La generación automática de cuotas no pudo correr; se reintenta en una hora");
    }
}

/** Arranca la revisión horaria que genera las cuotas del mes una vez por día. */
export function iniciarGeneracionAutomatica(): void {
    setTimeout(generarSiHaceFalta, 15_000).unref();
    setInterval(generarSiHaceFalta, CADA_HORA).unref();
}
