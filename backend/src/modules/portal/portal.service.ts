import crypto from "crypto";
import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { config } from "../../shared/config/app.config";
import { dateAHora, hoyFecha } from "../../shared/utils/fechas";
import { INSCRIPCION_VIGENTE } from "../talleres/talleres.controller";

const Decimal = Prisma.Decimal;

// ─── Carnet digital ──────────────────────────────────────────
// El QR del carnet lleva un token "<id>.<firma>". La firma (HMAC con el secreto del
// servidor) impide inventar carnets de otros socios cambiando el número.

const firma = (alumnoId: number) =>
    crypto.createHmac("sha256", config.jwt.secret).update(`carnet:${alumnoId}`).digest("base64url").slice(0, 20);

export const tokenDeCarnet = (alumnoId: number) => `${alumnoId}.${firma(alumnoId)}`;

/** Devuelve el id del alumno si el token es auténtico; si no, null. */
export function leerTokenDeCarnet(token: string): number | null {
    const match = /^(\d{1,9})\.([A-Za-z0-9_-]{20})$/.exec(token);
    if (!match) return null;
    const alumnoId = Number(match[1]);
    const esperada = Buffer.from(firma(alumnoId));
    const recibida = Buffer.from(match[2]);
    if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) return null;
    return alumnoId;
}

// ─── Qué alumnos ve cada usuario del portal ─────────────────
// El acceso es por familia: el usuario ve a todos los socios de la suya. Cuando se
// inscribe un hermano, aparece solo, sin que nadie tenga que vincularlo.

export async function idsDeAlumnosDelUsuario(usuarioId: number): Promise<number[]> {
    const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { familia_id: true } });
    if (!usuario?.familia_id) return [];
    const socios = await prisma.alumno.findMany({ where: { familia_id: usuario.familia_id }, select: { id: true } });
    return socios.map((a) => a.id);
}

// ─── Estado de cuenta ────────────────────────────────────────

export interface EstadoDeCuenta {
    deuda: Prisma.Decimal;
    cuotasPendientes: number;
    /** Pendientes con el vencimiento ya pasado: son las que cuentan como atraso */
    cuotasVencidas: number;
    alDia: boolean;
}

type CuotaParaSaldo = { vencimiento: Date; estado: string; monto_final: Prisma.Decimal; pagos: { monto_abonado: Prisma.Decimal }[] };

export function calcularEstadoDeCuenta(cuotas: CuotaParaSaldo[]): EstadoDeCuenta {
    const hoy = hoyFecha();
    let deuda = new Decimal(0);
    let cuotasPendientes = 0;
    let cuotasVencidas = 0;

    for (const c of cuotas) {
        if (c.estado !== "pendiente") continue;
        const abonado = c.pagos.reduce((s, p) => s.plus(p.monto_abonado), new Decimal(0));
        deuda = deuda.plus(c.monto_final.minus(abonado));
        cuotasPendientes++;
        if (c.vencimiento < hoy) cuotasVencidas++;
    }

    return { deuda, cuotasPendientes, cuotasVencidas, alDia: cuotasVencidas === 0 };
}

/** Cuotas de un alumno con sus pagos vigentes (los anulados no cuentan ni se muestran). */
export const cuotasDeAlumno = (alumnoId: number) =>
    prisma.cuota.findMany({
        where: { alumno_id: alumnoId, estado: { not: "anulada" } },
        // Dentro del mes, primero la social y después las actividades de mayor a menor
        orderBy: [{ anio: "desc" }, { mes: "desc" }, { concepto: "desc" }, { monto_final: "desc" }, { id: "asc" }],
        include: {
            inscripcion: { select: { taller: { select: { id: true, nombre: true } } } },
            pagos: {
                where: { anulado: false },
                select: { id: true, monto_abonado: true, metodo_pago: true, creado_at: true },
                orderBy: { creado_at: "desc" },
            },
        },
    });

type CuotaDelPortal = Awaited<ReturnType<typeof cuotasDeAlumno>>[number];

const redondo = (n: number) => Math.round(n * 100) / 100;

/**
 * Las cuotas de un socio tal como las ve su familia.
 *
 * Salvo que el club decida mostrarla aparte, la familia ve un solo importe por mes: la cuota
 * social va sumada a la de la actividad ("Cuota de noviembre: $ 45.000"). Tesorería las ve
 * siempre separadas. Si ese mes el socio no tiene actividad, la social se muestra sola.
 */
export function cuotasParaLaFamilia(cuotas: CuotaDelPortal[], mostrarSocialAparte: boolean) {
    const filas = cuotas.map((c) => {
        const abonado = c.pagos.reduce((s, p) => s + Number(p.monto_abonado), 0);
        const saldo = c.estado === "pendiente" ? Math.max(0, Number(c.monto_final) - abonado) : 0;
        return {
            id: c.id,
            mes: c.mes,
            anio: c.anio,
            concepto: c.concepto,
            taller: c.descripcion ?? c.inscripcion?.taller.nombre ?? "Cuota",
            vencimiento: c.vencimiento,
            monto_original: Number(c.monto_original),
            descuento_aplicado: Number(c.descuento_aplicado),
            monto_final: Number(c.monto_final),
            abonado: redondo(abonado),
            saldo: redondo(saldo),
            estado: c.estado,
            pagos: c.pagos,
        };
    });
    if (mostrarSocialAparte) return filas;

    const delMismoMes = (a: { mes: number; anio: number }, b: { mes: number; anio: number }) => a.mes === b.mes && a.anio === b.anio;
    const actividades = filas.filter((f) => f.concepto !== "social").map((f) => ({ ...f }));
    const sueltas: typeof filas = [];

    for (const social of filas.filter((f) => f.concepto === "social")) {
        const destino = actividades.find((a) => a.concepto === "actividad" && delMismoMes(a, social));
        if (!destino) {
            sueltas.push({ ...social, taller: "Cuota del club" });
            continue;
        }
        destino.monto_original = redondo(destino.monto_original + social.monto_original);
        destino.descuento_aplicado = redondo(destino.descuento_aplicado + social.descuento_aplicado);
        destino.monto_final = redondo(destino.monto_final + social.monto_final);
        destino.abonado = redondo(destino.abonado + social.abonado);
        destino.saldo = redondo(destino.saldo + social.saldo);
        destino.pagos = [...destino.pagos, ...social.pagos];
        if (social.estado === "pendiente") destino.estado = "pendiente";
        if (social.vencimiento < destino.vencimiento) destino.vencimiento = social.vencimiento;
    }

    // Del mes más nuevo al más viejo, como venían
    return [...actividades, ...sueltas].sort((a, b) => b.anio - a.anio || b.mes - a.mes || a.id - b.id);
}

/** El estado de cuenta contado como lo ve la familia: una cuota por cada fila que tiene a la vista. */
export function estadoDeCuentaDeFilas(filas: { estado: string; saldo: number; vencimiento: Date }[]): EstadoDeCuenta {
    const hoy = hoyFecha();
    const pendientes = filas.filter((f) => f.estado === "pendiente");
    const vencidas = pendientes.filter((f) => f.vencimiento < hoy).length;
    return {
        deuda: new Decimal(redondo(pendientes.reduce((s, f) => s + f.saldo, 0))),
        cuotasPendientes: pendientes.length,
        cuotasVencidas: vencidas,
        alDia: vencidas === 0,
    };
}

// ─── Talleres y horarios ─────────────────────────────────────

export async function talleresDeAlumno(alumnoId: number) {
    const inscripciones = await prisma.inscripcion.findMany({
        where: { alumno_id: alumnoId, ...INSCRIPCION_VIGENTE, taller: { activo: true } },
        include: {
            taller: {
                select: {
                    id: true, nombre: true, categoria: true,
                    disciplina: { select: { nombre: true } },
                    profesor: { select: { nombre: true, apellido: true } },
                    tallerDias: { where: { activo: true }, include: { dia: true }, orderBy: { dia_id: "asc" } },
                },
            },
        },
        orderBy: { taller: { nombre: "asc" } },
    });

    return inscripciones.map((i) => ({
        id: i.taller.id,
        nombre: i.taller.nombre,
        categoria: i.taller.disciplina?.nombre ?? i.taller.categoria,
        profesor: `${i.taller.profesor.nombre} ${i.taller.profesor.apellido}`,
        dias: i.taller.tallerDias.map((td) => ({
            dia: td.dia.nombre,
            hora_inicio: dateAHora(td.hora_inicio),
            hora_fin: dateAHora(td.hora_fin),
        })),
    }));
}

// ─── Asistencia ──────────────────────────────────────────────

/** Fecha de hace `dias` días (medianoche UTC), para filtrar columnas DATE. */
export const haceDias = (dias: number) => new Date(hoyFecha().getTime() - dias * 86_400_000);

export async function resumenDeAsistencia(alumnoId: number, dias: number) {
    const registros = await prisma.asistencia.findMany({
        where: { alumno_id: alumnoId, fecha: { gte: haceDias(dias) } },
        select: { presente: true },
    });
    const total = registros.length;
    const presentes = registros.filter((r) => r.presente).length;
    return { total, presentes, ausentes: total - presentes, porcentaje: total > 0 ? Math.round((presentes / total) * 100) : null };
}
