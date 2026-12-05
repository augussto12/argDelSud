import { Prisma } from "@prisma/client";
import prisma from "../../prismaClient";

/**
 * Precios con vigencia (ver database/13_cuotas_conceptos.sql).
 *
 * Un precio de actividad se carga para una disciplina, un nivel o un grupo. El grupo usa
 * el suyo si tiene; si no, el de su nivel; si no, el de su disciplina. Cambiar los precios
 * de fútbol son tres números, no cuarenta.
 *
 * Un precio rige desde su fecha (siempre un día 1) hasta que haya otro más nuevo: así un
 * aumento se puede dejar cargado para el mes que viene.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export interface FilaPrecio {
    id: number;
    monto: number;
    vigente_desde: Date;
}

export interface TablaPrecios {
    social: FilaPrecio[];
    porDisciplina: Map<number, FilaPrecio[]>;
    porNivel: Map<number, FilaPrecio[]>;
    porTaller: Map<number, FilaPrecio[]>;
}

export type OrigenPrecio = "grupo" | "nivel" | "disciplina";

/** Todos los precios activos, cada lista ordenada del más nuevo al más viejo. */
export async function cargarPrecios(db: Db = prisma): Promise<TablaPrecios> {
    const filas = await db.precio.findMany({
        where: { activo: true },
        orderBy: [{ vigente_desde: "desc" }, { id: "desc" }],
        select: { id: true, concepto: true, disciplina_id: true, nivel_id: true, taller_id: true, monto: true, vigente_desde: true },
    });

    const tabla: TablaPrecios = { social: [], porDisciplina: new Map(), porNivel: new Map(), porTaller: new Map() };
    const sumar = (mapa: Map<number, FilaPrecio[]>, clave: number, fila: FilaPrecio) => {
        const lista = mapa.get(clave);
        if (lista) lista.push(fila);
        else mapa.set(clave, [fila]);
    };

    for (const f of filas) {
        const fila: FilaPrecio = { id: f.id, monto: Number(f.monto), vigente_desde: f.vigente_desde };
        if (f.concepto === "social") tabla.social.push(fila);
        else if (f.taller_id !== null) sumar(tabla.porTaller, f.taller_id, fila);
        else if (f.nivel_id !== null) sumar(tabla.porNivel, f.nivel_id, fila);
        else if (f.disciplina_id !== null) sumar(tabla.porDisciplina, f.disciplina_id, fila);
    }
    return tabla;
}

/** El precio que rige en una fecha: el más nuevo entre los que ya empezaron. */
export function vigenteEn(filas: FilaPrecio[] | undefined, fecha: Date): FilaPrecio | null {
    return filas?.find((f) => f.vigente_desde <= fecha) ?? null;
}

/** El próximo cambio ya cargado, si hay uno con fecha posterior. */
export function proximoDespuesDe(filas: FilaPrecio[] | undefined, fecha: Date): FilaPrecio | null {
    const futuros = (filas ?? []).filter((f) => f.vigente_desde > fecha);
    return futuros.length > 0 ? futuros[futuros.length - 1] : null;
}

export function precioSocialEn(tabla: TablaPrecios, fecha: Date): number {
    return vigenteEn(tabla.social, fecha)?.monto ?? 0;
}

export interface GrupoParaPrecio {
    id: number;
    disciplina_id: number | null;
    nivel_id: number | null;
}

/** Precio de un grupo en una fecha: el propio, o el heredado del nivel o de la disciplina. */
export function precioDeGrupoEn(tabla: TablaPrecios, grupo: GrupoParaPrecio, fecha: Date): { monto: number; origen: OrigenPrecio } | null {
    const propio = vigenteEn(tabla.porTaller.get(grupo.id), fecha);
    if (propio) return { monto: propio.monto, origen: "grupo" };
    if (grupo.nivel_id !== null) {
        const delNivel = vigenteEn(tabla.porNivel.get(grupo.nivel_id), fecha);
        if (delNivel) return { monto: delNivel.monto, origen: "nivel" };
    }
    if (grupo.disciplina_id !== null) {
        const deLaDisciplina = vigenteEn(tabla.porDisciplina.get(grupo.disciplina_id), fecha);
        if (deLaDisciplina) return { monto: deLaDisciplina.monto, origen: "disciplina" };
    }
    return null;
}

export type DestinoPrecio =
    | { concepto: "social" }
    | { concepto: "actividad"; disciplina_id: number }
    | { concepto: "actividad"; nivel_id: number }
    | { concepto: "actividad"; taller_id: number };

const filtroDeDestino = (destino: DestinoPrecio) => ({
    concepto: destino.concepto,
    disciplina_id: "disciplina_id" in destino ? destino.disciplina_id : null,
    nivel_id: "nivel_id" in destino ? destino.nivel_id : null,
    taller_id: "taller_id" in destino ? destino.taller_id : null,
});

/**
 * Carga un precio nuevo. Si ya había uno para ese destino con la misma fecha, lo reemplaza:
 * el anterior queda dado de baja (no se borra) y cuenta el nuevo.
 */
export async function guardarPrecio(db: Db, destino: DestinoPrecio, monto: number, vigenteDesde: Date, usuarioId: number | null) {
    const filtro = filtroDeDestino(destino);
    await db.precio.updateMany({ where: { ...filtro, vigente_desde: vigenteDesde, activo: true }, data: { activo: false } });
    return db.precio.create({ data: { ...filtro, monto, vigente_desde: vigenteDesde, creado_por_id: usuarioId } });
}

/** Deja a un destino sin precio propio (un grupo vuelve a heredar el de su nivel). Baja lógica. */
export async function quitarPrecios(db: Db, destino: DestinoPrecio): Promise<number> {
    const { count } = await db.precio.updateMany({ where: { ...filtroDeDestino(destino), activo: true }, data: { activo: false } });
    return count;
}

/** Redondea al múltiplo más cercano de `unidad` pesos. */
export const redondearA = (monto: number, unidad: number): number => {
    const u = Math.max(1, unidad);
    return Math.round(monto / u) * u;
};
