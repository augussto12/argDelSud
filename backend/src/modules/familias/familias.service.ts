import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";
import { HttpError } from "../../shared/utils/httpError";
import { hoyFecha, periodoActual } from "../../shared/utils/fechas";
import logger from "../../shared/utils/logger";

// La familia es el grupo de socios que el club cobra junto (ver database/11_familias.sql).
// Acá vive lo que comparten el alta de socios, el portal y la pantalla Familias.

type Tx = Prisma.TransactionClient;

// ─── Comparar textos y teléfonos ─────────────────────────────

/** Minúsculas, sin acentos ni espacios de más: "  Gómez " y "gomez" son el mismo apellido. */
export const normalizar = (texto?: string | null): string =>
    (texto ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export const soloDigitos = (texto?: string | null): string => (texto ?? "").replace(/\D/g, "");

/**
 * Los últimos 7 dígitos del teléfono: así coinciden 2236001234, 02236001234,
 * 5492236001234 y 223 15 600-1234. Con menos de 6 dígitos no se compara.
 */
export const claveTelefono = (telefono?: string | null): string => {
    const digitos = soloDigitos(telefono);
    return digitos.length >= 6 ? digitos.slice(-7) : "";
};

/** Lo mismo que `normalizar`, hecho en la base (no se depende de la extensión unaccent). */
const sqlNormalizado = (columna: Prisma.Sql) =>
    Prisma.sql`translate(lower(btrim(${columna})), 'áéíóúäëïöüàèìòùâêîôûñ', 'aeiouaeiouaeiouaeioun')`;

export function edadEnAnios(nacimiento: Date): number {
    const hoy = hoyFecha();
    let edad = hoy.getUTCFullYear() - nacimiento.getUTCFullYear();
    const cumplio = hoy.getUTCMonth() > nacimiento.getUTCMonth()
        || (hoy.getUTCMonth() === nacimiento.getUTCMonth() && hoy.getUTCDate() >= nacimiento.getUTCDate());
    if (!cumplio) edad--;
    return edad;
}

// ─── Alta ────────────────────────────────────────────────────

export interface DatosResponsable {
    nombre: string;
    dni?: string | null;
    telefono?: string | null;
    email?: string | null;
    parentesco?: string | null;
    es_titular?: boolean;
}

export interface DatosFamilia {
    nombre: string;
    direccion?: string | null;
    notas?: string | null;
    responsables?: DatosResponsable[];
}

/** Crea la familia con sus responsables. Siempre queda un titular (el marcado, o el primero). */
export async function crearFamilia(tx: Tx, datos: DatosFamilia) {
    const familia = await tx.familia.create({
        data: { nombre: datos.nombre, direccion: datos.direccion ?? null, notas: datos.notas ?? null },
    });

    const responsables = datos.responsables ?? [];
    const titular = Math.max(0, responsables.findIndex((r) => r.es_titular));
    for (const [i, r] of responsables.entries()) {
        await tx.responsable.create({
            data: {
                familia_id: familia.id,
                nombre: r.nombre,
                dni: r.dni ?? null,
                telefono: soloDigitos(r.telefono) || null,
                email: r.email ?? null,
                parentesco: r.parentesco ?? null,
                es_titular: i === titular,
            },
        });
    }
    return familia;
}

interface DatosDeSocio {
    nombre: string;
    apellido: string;
    dni?: string | null;
    fecha_nacimiento: Date;
    telefono?: string | null;
    telefono_tutor?: string | null;
    nombre_tutor?: string | null;
    direccion?: string | null;
}

/**
 * Los datos de la familia que le corresponde a un socio cuando nadie eligió una:
 * lleva su apellido y, como responsable, al tutor que tenga cargado. Un adulto sin
 * tutor es su propio responsable (familia de uno).
 */
export function familiaPorDefecto(socio: DatosDeSocio): DatosFamilia {
    const responsables: DatosResponsable[] = [];
    if (socio.nombre_tutor || claveTelefono(socio.telefono_tutor)) {
        responsables.push({
            nombre: socio.nombre_tutor || `Responsable de ${socio.nombre}`,
            telefono: socio.telefono_tutor,
        });
    } else if (edadEnAnios(socio.fecha_nacimiento) >= 18) {
        responsables.push({
            nombre: `${socio.nombre} ${socio.apellido}`,
            dni: socio.dni,
            telefono: socio.telefono,
        });
    }
    return { nombre: socio.apellido, direccion: socio.direccion, responsables };
}

/**
 * Deja la familia lista para recibir a un socio: corta con 400 si no existe y, si estaba
 * dada de baja (se habían ido todos), la reactiva: vuelve a tener a alguien en el club.
 */
export async function familiaParaSumarSocio(tx: Tx, familiaId: number): Promise<void> {
    const familia = await tx.familia.findUnique({ where: { id: familiaId }, select: { activo: true } });
    if (!familia) throw new HttpError(400, "La familia elegida no existe.");
    if (!familia.activo) await tx.familia.update({ where: { id: familiaId }, data: { activo: true } });
}

/**
 * Una familia activa es una que tiene a alguien en el club. Cuando su último socio activo
 * se va (baja o cambio de familia), se da de baja sola: baja lógica, con su historia y su
 * deuda intactas. Si alguno vuelve, se reactiva. Devuelve si la dio de baja.
 */
export async function darDeBajaSiNoQuedaNadie(tx: Tx, familiaId: number): Promise<boolean> {
    const activos = await tx.alumno.count({ where: { familia_id: familiaId, activo: true } });
    if (activos > 0) return false;
    const { count } = await tx.familia.updateMany({ where: { id: familiaId, activo: true }, data: { activo: false } });
    return count > 0;
}

// ─── Sugerir una familia al cargar un socio ──────────────────

export type MotivoSugerencia = "documento" | "telefono" | "domicilio" | "apellido";

const FUERZA: Record<MotivoSugerencia, number> = { documento: 4, telefono: 3, domicilio: 2, apellido: 1 };

const ETIQUETA: Record<MotivoSugerencia, string> = {
    documento: "Mismo documento del responsable",
    telefono: "Mismo teléfono del responsable",
    domicilio: "Mismo apellido y domicilio",
    apellido: "Mismo apellido (posible)",
};

export const SELECT_FAMILIA_RESUMEN = {
    id: true,
    nombre: true,
    direccion: true,
    activo: true,
    responsables: {
        where: { activo: true },
        orderBy: [{ es_titular: "desc" }, { id: "asc" }],
        select: { id: true, nombre: true, telefono: true, parentesco: true, es_titular: true },
    },
    alumnos: {
        orderBy: [{ fecha_nacimiento: "asc" }, { id: "asc" }],
        select: {
            id: true, nombre: true, apellido: true, fecha_nacimiento: true, activo: true,
            inscripciones: {
                where: { activa: true, taller: { activo: true } },
                select: { taller: { select: { id: true, nombre: true } } },
            },
        },
    },
} satisfies Prisma.FamiliaSelect;

type FamiliaResumen = Prisma.FamiliaGetPayload<{ select: typeof SELECT_FAMILIA_RESUMEN }>;

export const aFamiliaResumen = (f: FamiliaResumen) => ({
    id: f.id,
    nombre: f.nombre,
    direccion: f.direccion,
    activo: f.activo,
    responsables: f.responsables,
    socios: f.alumnos.map((a) => ({
        id: a.id,
        nombre: a.nombre,
        apellido: a.apellido,
        fecha_nacimiento: a.fecha_nacimiento,
        activo: a.activo,
        talleres: a.inscripciones.map((i) => i.taller),
    })),
});

interface Pistas {
    apellido?: string;
    dni?: string;
    telefono?: string;
    direccion?: string;
}

/**
 * Familias que podrían ser la de un socio que se está cargando, de la coincidencia más
 * fuerte a la más débil: documento del responsable, teléfono, apellido con domicilio y
 * apellido solo. Nunca une nada: propone, y la persona elige.
 * Incluye a las familias dadas de baja (primero las activas): si vuelve un hermano de
 * chicos que ya se fueron, se suma a su familia de siempre en vez de duplicarla.
 */
export async function sugerirFamilias(pistas: Pistas) {
    const motivos = new Map<number, MotivoSugerencia>();
    const anotar = (id: number, motivo: MotivoSugerencia) => {
        const previo = motivos.get(id);
        if (!previo || FUERZA[motivo] > FUERZA[previo]) motivos.set(id, motivo);
    };

    const dni = soloDigitos(pistas.dni);
    if (dni.length >= 7) {
        const filas = await prisma.responsable.findMany({
            where: { dni, activo: true },
            select: { familia_id: true },
        });
        filas.forEach((f) => anotar(f.familia_id, "documento"));
    }

    const telefono = claveTelefono(pistas.telefono);
    if (telefono) {
        const filas = await prisma.$queryRaw<{ familia_id: number }[]>`
            SELECT r.familia_id
              FROM argentinos_del_sud.responsables r
             WHERE r.activo AND right(r.telefono, 7) = ${telefono}`;
        filas.forEach((f) => anotar(f.familia_id, "telefono"));
    }

    const apellido = normalizar(pistas.apellido);
    if (apellido.length >= 2) {
        const direccion = normalizar(pistas.direccion);
        const filas = await prisma.$queryRaw<{ id: number; direccion: string | null }[]>`
            SELECT DISTINCT f.id, f.direccion
              FROM argentinos_del_sud.familias f
              LEFT JOIN argentinos_del_sud.alumnos a ON a.familia_id = f.id
             WHERE ${sqlNormalizado(Prisma.sql`f.nombre`)} = ${apellido}
                OR ${sqlNormalizado(Prisma.sql`a.apellido`)} = ${apellido}`;
        filas.forEach((f) => anotar(f.id, direccion && normalizar(f.direccion) === direccion ? "domicilio" : "apellido"));
    }

    if (motivos.size === 0) return [];

    const familias = await prisma.familia.findMany({
        where: { id: { in: [...motivos.keys()] } },
        select: SELECT_FAMILIA_RESUMEN,
    });

    return familias
        .map((f) => {
            const motivo = motivos.get(f.id)!;
            return { ...aFamiliaResumen(f), motivo, etiqueta: ETIQUETA[motivo] };
        })
        .sort((a, b) => FUERZA[b.motivo] - FUERZA[a.motivo] || Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre) || a.id - b.id)
        .slice(0, 8);
}

// ─── Estado de cuenta ────────────────────────────────────────

export interface CuentaDeFamilia {
    deuda: number;
    cuotasPendientes: number;
    /** Pendientes de meses anteriores al actual: son las que cuentan como atraso */
    cuotasVencidas: number;
    alDia: boolean;
}

export const CUENTA_SIN_DEUDA: CuentaDeFamilia = { deuda: 0, cuotasPendientes: 0, cuotasVencidas: 0, alDia: true };

/**
 * Lo que debe cada familia: la suma de las cuotas pendientes de todos sus socios, menos
 * lo ya abonado (los pagos anulados no cuentan). Sin argumentos, todas las familias.
 */
export async function cuentaPorFamilia(familiaIds?: number[]): Promise<Map<number, CuentaDeFamilia>> {
    if (familiaIds && familiaIds.length === 0) return new Map();
    const { mes, anio } = periodoActual();
    const filtro = familiaIds ? Prisma.sql`AND a.familia_id IN (${Prisma.join(familiaIds)})` : Prisma.empty;

    const filas = await prisma.$queryRaw<{ familia_id: number; deuda: Prisma.Decimal; pendientes: bigint; vencidas: bigint }[]>`
        SELECT a.familia_id,
               SUM(c.monto_final - COALESCE(p.abonado, 0)) AS deuda,
               COUNT(*) AS pendientes,
               COUNT(*) FILTER (WHERE c.anio < ${anio} OR (c.anio = ${anio} AND c.mes < ${mes})) AS vencidas
          FROM argentinos_del_sud.cuotas c
          JOIN argentinos_del_sud.inscripciones i ON i.id = c.inscripcion_id
          JOIN argentinos_del_sud.alumnos a ON a.id = i.alumno_id
          LEFT JOIN (SELECT cuota_id, SUM(monto_abonado) AS abonado
                       FROM argentinos_del_sud.pagos
                      WHERE NOT anulado
                      GROUP BY cuota_id) p ON p.cuota_id = c.id
         WHERE c.estado = 'pendiente' AND a.familia_id IS NOT NULL ${filtro}
         GROUP BY a.familia_id`;

    return new Map(filas.map((f) => {
        const vencidas = Number(f.vencidas);
        return [f.familia_id, {
            deuda: Number(f.deuda),
            cuotasPendientes: Number(f.pendientes),
            cuotasVencidas: vencidas,
            alDia: vencidas === 0,
        }];
    }));
}

// ─── Completar datos al arrancar ─────────────────────────────

/**
 * Deja a todos los socios con familia y a todos los accesos del portal apuntando a una.
 * Corre al arrancar el backend y es repetible: solo actúa sobre lo que falta.
 *
 *  1. Socios sin familia (cargados antes de que existieran, o por un script): se arma una
 *     familia por socio, juntando a los que comparten apellido y teléfono del tutor.
 *  2. Accesos del portal que todavía apuntan a alumnos sueltos (`usuario_alumnos`): pasan a
 *     apuntar a la familia. Si los alumnos que tenía vinculados estaban en familias distintas,
 *     se reúnen en una: el club ya había dicho que van juntos al darles un mismo acceso.
 */
export async function completarFamilias(): Promise<{ familias: number; accesos: number }> {
    const sueltos = await prisma.alumno.findMany({ where: { familia_id: null }, orderBy: { id: "asc" } });

    const grupos = new Map<string, typeof sueltos>();
    for (const a of sueltos) {
        const telefono = claveTelefono(a.telefono_tutor);
        const clave = telefono ? `${normalizar(a.apellido)}|${telefono}` : `solo|${a.id}`;
        grupos.set(clave, [...(grupos.get(clave) ?? []), a]);
    }

    for (const grupo of grupos.values()) {
        const conTutor = grupo.find((a) => a.nombre_tutor || claveTelefono(a.telefono_tutor)) ?? grupo[0];
        const datos = familiaPorDefecto(conTutor);
        datos.direccion = grupo.find((a) => a.direccion)?.direccion ?? null;
        await prisma.$transaction(async (tx) => {
            const familia = await crearFamilia(tx, datos);
            // Una familia de socios todos dados de baja nace dada de baja
            if (!grupo.some((a) => a.activo)) await tx.familia.update({ where: { id: familia.id }, data: { activo: false } });
            await tx.alumno.updateMany({ where: { id: { in: grupo.map((a) => a.id) } }, data: { familia_id: familia.id } });
        });
    }

    const accesos = await prisma.usuario.findMany({
        where: { familia_id: null, rol: { nombre: "socio" }, alumnosPortal: { some: { activo: true } } },
        select: {
            id: true,
            alumnosPortal: {
                where: { activo: true },
                orderBy: { alumno_id: "asc" },
                select: { alumno: { select: { id: true, familia_id: true } } },
            },
        },
    });

    for (const acceso of accesos) {
        const vinculados = acceso.alumnosPortal.map((v) => v.alumno).filter((a) => a.familia_id !== null);
        if (vinculados.length === 0) continue;
        const destino = vinculados[0].familia_id!;
        await prisma.$transaction(async (tx) => {
            for (const a of vinculados.filter((v) => v.familia_id !== destino)) {
                await tx.alumno.update({ where: { id: a.id }, data: { familia_id: destino } });
                await darDeBajaSiNoQuedaNadie(tx, a.familia_id!);
            }
            await tx.usuario.update({ where: { id: acceso.id }, data: { familia_id: destino } });
        });
    }

    if (grupos.size > 0 || accesos.length > 0) {
        logger.info({ familias: grupos.size, socios: sueltos.length, accesos: accesos.length }, "Familias completadas");
    }
    return { familias: grupos.size, accesos: accesos.length };
}
