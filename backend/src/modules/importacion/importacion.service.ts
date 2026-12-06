import prisma from "../../prismaClient";
import logger from "../../shared/utils/logger";
import { hoyFecha, hoyISO, parseFecha, periodoActual } from "../../shared/utils/fechas";
import { crearFamilia, edadEnAnios, familiaParaSumarSocio, type DatosResponsable } from "../familias/familias.service";
import { leerConfiguracion } from "../cuotas/configuracion.service";
import { descripcionDeGrupo, generarMes } from "../cuotas/generacion.service";
import {
    claveDeFamilia, claveTelefono, estaVacia, leerFila, marcarRepetidas, normalizar, type FilaCruda, type FilaLeida,
} from "./filas";

/**
 * Importación de socios desde la planilla del club (database/20_importacion.sql).
 *
 *  · Primero se REVISA: se lee cada fila, se dice cuáles tienen errores y qué va a pasar
 *    con las demás (socio nuevo, se actualiza, queda igual), sin tocar nada.
 *  · Después se APLICA: se importan las filas sin errores; las que tienen errores se saltean
 *    para corregirlas en la planilla y volver a subirla.
 *  · Es repetible: un socio se reconoce por su documento (o, si no tiene, por nombre y fecha
 *    de nacimiento), así que subir la misma planilla dos veces no duplica a nadie.
 *  · Nada se pisa de más: a un socio que ya existe se le completan datos y se le suman
 *    inscripciones, pero no se lo cambia de familia ni se lo desinscribe de nada.
 */

/** Cómo se llama el cargo con lo que un socio debía al empezar a usar el sistema. */
export const SALDO_ANTERIOR = "Saldo anterior";

// Cuántas filas se aceptan por planilla
export const MAXIMO_DE_FILAS = 2000;

type Accion = "nuevo" | "actualiza" | "igual";

interface Plan {
    fila: FilaLeida;
    alumnoId: number | null;
    accion: Accion;
    /** Lo que va a cambiar, dicho en palabras */
    cambios: string[];
    /** Los grupos en los que hay que inscribirlo (los que todavía no tiene) */
    tallerIds: number[];
    /** La familia a la que va: una que ya existe o una nueva (las filas con la misma clave van juntas) */
    familia: { id: number } | { clave: string };
    saldo: "crear" | "actualizar" | "nada";
    saldoCuotaId?: number;
    /** Datos a corregir de un socio que ya existe */
    actualizar: { nombre?: string; apellido?: string; fecha_nacimiento?: Date; dni?: string; activo?: boolean };
}

export interface FilaRevisada {
    fila: number;
    apellido: string;
    nombre: string;
    dni: string | null;
    estado: Accion | "error";
    errores: string[];
    avisos: string[];
    cambios: string[];
}

export interface Resumen {
    filas: number;
    conError: number;
    nuevos: number;
    actualizan: number;
    iguales: number;
    sinDocumento: number;
    familiasNuevas: number;
    inscripciones: number;
    saldo: { socios: number; total: number };
}

const pesos = (n: number): string => `$${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
const fechaCorta = (iso: string): string => iso.split("-").reverse().join("/");

/** Las actividades que se pueden nombrar en la planilla (para la plantilla y para los mensajes). */
export async function actividadesValidas(): Promise<string[]> {
    const talleres = await prisma.taller.findMany({
        where: { activo: true },
        orderBy: [{ disciplina: { nombre: "asc" } }, { nombre: "asc" }],
        select: { nombre: true, disciplina: { select: { nombre: true } } },
    });
    return talleres.map((t) => descripcionDeGrupo(t));
}

/** Lee la planilla y decide, fila por fila, qué habría que hacer. No escribe nada. */
async function planificar(crudas: (FilaCruda & { fila?: unknown })[]): Promise<{ filas: FilaLeida[]; planes: Plan[] }> {
    const hoy = hoyISO();
    const filas = crudas
        .map((cruda, i) => ({ cruda, numero: typeof cruda.fila === "number" && cruda.fila > 0 ? Math.round(cruda.fila) : i + 2 }))
        .filter(({ cruda }) => { const { fila: _fila, ...celdas } = cruda; return !estaVacia(celdas); })
        .map(({ cruda, numero }) => leerFila(cruda, numero, hoy));
    marcarRepetidas(filas);

    const [alumnos, talleres, responsables, saldos] = await Promise.all([
        prisma.alumno.findMany({
            select: {
                id: true, dni: true, nombre: true, apellido: true, fecha_nacimiento: true, familia_id: true, activo: true,
                inscripciones: { select: { taller_id: true, activa: true } },
            },
        }),
        prisma.taller.findMany({ where: { activo: true }, select: { id: true, nombre: true, disciplina: { select: { nombre: true } } } }),
        prisma.responsable.findMany({ where: { activo: true }, select: { dni: true, telefono: true, familia: { select: { id: true, nombre: true } } } }),
        prisma.cuota.findMany({
            where: { concepto: "otro", descripcion: SALDO_ANTERIOR, estado: { not: "anulada" } },
            select: { id: true, alumno_id: true, monto_final: true, estado: true, _count: { select: { pagos: { where: { anulado: false } } } } },
        }),
    ]);

    // Un grupo se puede nombrar por su nombre («Liga 2014») o como se ve en la cuota («Fútbol · Liga 2014»)
    const grupos = new Map<string, Set<number>>();
    const nombreDeGrupo = new Map<number, string>();
    for (const t of talleres) {
        nombreDeGrupo.set(t.id, descripcionDeGrupo(t));
        for (const clave of new Set([normalizar(t.nombre), normalizar(descripcionDeGrupo(t))])) {
            grupos.set(clave, (grupos.get(clave) ?? new Set()).add(t.id));
        }
    }

    const porDni = new Map(alumnos.filter((a) => a.dni).map((a) => [a.dni as string, a]));
    const porNombre = new Map<string, typeof alumnos>();
    for (const a of alumnos) {
        const clave = `${normalizar(a.apellido)}|${normalizar(a.nombre)}|${a.fecha_nacimiento.toISOString().substring(0, 10)}`;
        porNombre.set(clave, [...(porNombre.get(clave) ?? []), a]);
    }

    const familiaPorDni = new Map<string, number>();
    const familiaPorTelefono = new Map<string, number>();
    for (const r of responsables) {
        if (r.dni && !familiaPorDni.has(r.dni)) familiaPorDni.set(r.dni, r.familia.id);
        const telefono = claveTelefono(r.telefono);
        if (telefono) {
            const clave = `${telefono}|${normalizar(r.familia.nombre)}`;
            if (!familiaPorTelefono.has(clave)) familiaPorTelefono.set(clave, r.familia.id);
        }
    }
    const saldoDe = new Map(saldos.map((s) => [s.alumno_id, s]));

    const planes: Plan[] = [];
    for (const f of filas) {
        // ── Las actividades tienen que existir. Se revisan aunque la fila ya tenga otros errores,
        //    para que quien corrige la planilla vea todo lo que falta de una sola vez.
        const tallerIdsPedidos: number[] = [];
        for (const nombre of f.actividades) {
            const ids = grupos.get(normalizar(nombre));
            if (!ids) f.errores.push(`No existe la actividad «${nombre}». Los nombres que valen están en la hoja «Actividades» de la planilla.`);
            else if (ids.size > 1) f.errores.push(`Hay más de un grupo llamado «${nombre}»: escribilo completo, como figura en la hoja «Actividades».`);
            else tallerIdsPedidos.push([...ids][0]);
        }
        if (f.errores.length > 0) continue;

        // ── ¿Ya existe? Por documento; si no, por nombre y fecha de nacimiento
        const mismoNombre = porNombre.get(`${normalizar(f.apellido)}|${normalizar(f.nombre)}|${f.nacimiento}`) ?? [];
        let alumno = f.dni ? porDni.get(f.dni) ?? null : null;
        if (!alumno) {
            // Con documento en la planilla solo coincide con uno que todavía no lo tenga cargado
            const candidatos = f.dni ? mismoNombre.filter((a) => !a.dni) : mismoNombre;
            if (candidatos.length === 1) alumno = candidatos[0];
            else if (candidatos.length > 1) {
                f.errores.push("Hay más de un socio con ese nombre y esa fecha de nacimiento: agregale el documento para saber cuál es.");
                continue;
            }
        }

        // Mismo documento y ni el nombre ni el apellido coinciden: es un documento mal tipeado, no un cambio de nombre
        if (alumno && f.dni && alumno.dni === f.dni
            && normalizar(alumno.apellido) !== normalizar(f.apellido) && normalizar(alumno.nombre) !== normalizar(f.nombre)) {
            f.errores.push(`El documento ${f.dni} ya es de ${alumno.nombre} ${alumno.apellido}. Revisá el documento de esta fila.`);
            continue;
        }

        const cambios: string[] = [];
        const actualizar: Plan["actualizar"] = {};
        if (alumno) {
            if (alumno.nombre.trim() !== f.nombre || alumno.apellido.trim() !== f.apellido) {
                // Mismas letras con otra escritura (mayúsculas, acentos) también se corrige
                actualizar.nombre = f.nombre; actualizar.apellido = f.apellido;
                cambios.push(`Pasa a llamarse ${f.apellido}, ${f.nombre}.`);
            }
            if (alumno.fecha_nacimiento.toISOString().substring(0, 10) !== f.nacimiento) {
                actualizar.fecha_nacimiento = parseFecha(f.nacimiento!)!;
                cambios.push(`Cambia la fecha de nacimiento a ${fechaCorta(f.nacimiento!)}.`);
            }
            if (!alumno.dni && f.dni) { actualizar.dni = f.dni; cambios.push("Se le completa el documento."); }
            if (!alumno.activo) { actualizar.activo = true; cambios.push("Estaba dado de baja: se reactiva."); }
        }

        const yaInscripto = new Set((alumno?.inscripciones ?? []).filter((i) => i.activa).map((i) => i.taller_id));
        const tallerIds = [...new Set(tallerIdsPedidos)].filter((id) => !yaInscripto.has(id));
        for (const id of tallerIds) cambios.push(`Se inscribe en ${nombreDeGrupo.get(id)}.`);

        // ── La familia: un socio que ya tiene una no se mueve
        let familia: Plan["familia"];
        if (alumno?.familia_id) {
            familia = { id: alumno.familia_id };
        } else {
            const existente = (f.dniResponsable && familiaPorDni.get(f.dniResponsable))
                || familiaPorTelefono.get(`${claveTelefono(f.telefonoResponsable)}|${normalizar(f.apellido)}`);
            familia = existente ? { id: existente } : { clave: claveDeFamilia(f) };
            if (alumno) cambios.push("No tenía familia: se le arma una.");
        }

        // ── Lo que debía al empezar
        let saldo: Plan["saldo"] = "nada";
        let saldoCuotaId: number | undefined;
        if (f.saldo > 0) {
            const previo = alumno ? saldoDe.get(alumno.id) : undefined;
            if (!previo) {
                saldo = "crear";
                cambios.push(`Se le carga un saldo anterior de ${pesos(f.saldo)}.`);
            } else if (Number(previo.monto_final) !== f.saldo) {
                if (previo.estado === "pendiente" && previo._count.pagos === 0) {
                    saldo = "actualizar"; saldoCuotaId = previo.id;
                    cambios.push(`El saldo anterior pasa de ${pesos(Number(previo.monto_final))} a ${pesos(f.saldo)}.`);
                } else {
                    f.avisos.push(`Ya tiene un saldo anterior de ${pesos(Number(previo.monto_final))} con pagos: no se cambia.`);
                }
            }
        }

        planes.push({
            fila: f, alumnoId: alumno?.id ?? null, cambios, tallerIds, familia, saldo, saldoCuotaId, actualizar,
            accion: !alumno ? "nuevo" : cambios.length > 0 ? "actualiza" : "igual",
        });
    }
    return { filas, planes };
}

function resumir(filas: FilaLeida[], planes: Plan[]): Resumen {
    const conSaldo = planes.filter((p) => p.saldo !== "nada");
    return {
        filas: filas.length,
        conError: filas.filter((f) => f.errores.length > 0).length,
        nuevos: planes.filter((p) => p.accion === "nuevo").length,
        actualizan: planes.filter((p) => p.accion === "actualiza").length,
        iguales: planes.filter((p) => p.accion === "igual").length,
        sinDocumento: planes.filter((p) => !p.fila.dni && p.accion === "nuevo").length,
        familiasNuevas: new Set(planes.map((p) => ("clave" in p.familia ? p.familia.clave : null)).filter(Boolean)).size,
        inscripciones: planes.reduce((s, p) => s + p.tallerIds.length, 0),
        saldo: { socios: conSaldo.length, total: Math.round(conSaldo.reduce((s, p) => s + p.fila.saldo, 0) * 100) / 100 },
    };
}

function presentar(filas: FilaLeida[], planes: Plan[]): FilaRevisada[] {
    const plan = new Map(planes.map((p) => [p.fila.fila, p]));
    return filas.map((f) => {
        const p = plan.get(f.fila);
        return {
            fila: f.fila, apellido: f.apellido, nombre: f.nombre, dni: f.dni,
            estado: f.errores.length > 0 || !p ? "error" : p.accion,
            errores: f.errores, avisos: f.avisos,
            cambios: p ? [...(p.accion === "nuevo" ? [`Socio nuevo${"clave" in p.familia ? ", en una familia nueva" : ", en una familia que ya existe"}.`] : []), ...p.cambios] : [],
        };
    });
}

/** La vista previa: qué pasaría si se importa esta planilla. */
export async function revisar(crudas: FilaCruda[]): Promise<{ resumen: Resumen; filas: FilaRevisada[] }> {
    const { filas, planes } = await planificar(crudas);
    return { resumen: resumir(filas, planes), filas: presentar(filas, planes) };
}

/** Importa las filas sin errores. Cada familia se graba entera o no se graba. */
export async function aplicar(crudas: FilaCruda[]): Promise<{ resumen: Resumen; filas: FilaRevisada[]; fallidas: number; cuotasGeneradas: number }> {
    const { filas, planes } = await planificar(crudas);
    const { mes, anio } = periodoActual();
    const hoy = hoyFecha();

    // Las filas que van a la misma familia se graban juntas
    const grupos = new Map<string, Plan[]>();
    for (const p of planes) {
        const clave = "id" in p.familia ? `e:${p.familia.id}` : `n:${p.familia.clave}`;
        grupos.set(clave, [...(grupos.get(clave) ?? []), p]);
    }

    const familiasTocadas = new Set<number>();
    const fallidos = new Set<Plan>();
    for (const grupo of grupos.values()) {
        // Un grupo donde nadie cambia no necesita tocar la base
        if (grupo.every((p) => p.accion === "igual" && p.saldo === "nada")) continue;
        try {
            const familiaId = await prisma.$transaction(async (tx) => {
                let id: number;
                const destino = grupo[0].familia;
                if ("id" in destino) {
                    id = destino.id;
                    await familiaParaSumarSocio(tx, id);
                } else {
                    // El responsable sale de la primera fila que lo trae; un adulto solo es su propio responsable
                    const conAdulto = grupo.find((p) => p.fila.responsable || p.fila.dniResponsable || p.fila.telefonoResponsable);
                    const responsables: DatosResponsable[] = [];
                    if (conAdulto) {
                        responsables.push({
                            nombre: conAdulto.fila.responsable ?? `Responsable de ${conAdulto.fila.nombre}`,
                            dni: conAdulto.fila.dniResponsable, telefono: conAdulto.fila.telefonoResponsable, email: conAdulto.fila.mailResponsable,
                        });
                    } else if (grupo.length === 1 && edadEnAnios(parseFecha(grupo[0].fila.nacimiento!)!) >= 18) {
                        responsables.push({ nombre: `${grupo[0].fila.nombre} ${grupo[0].fila.apellido}`, dni: grupo[0].fila.dni });
                    }
                    const familia = await crearFamilia(tx, {
                        nombre: grupo[0].fila.apellido,
                        direccion: grupo.find((p) => p.fila.domicilio)?.fila.domicilio ?? null,
                        responsables,
                    });
                    id = familia.id;
                }

                for (const p of grupo) {
                    const f = p.fila;
                    let alumnoId = p.alumnoId;
                    if (alumnoId === null) {
                        const creado = await tx.alumno.create({
                            data: {
                                nombre: f.nombre, apellido: f.apellido, dni: f.dni, fecha_nacimiento: parseFecha(f.nacimiento!)!,
                                direccion: f.domicilio, nombre_tutor: f.responsable, telefono_tutor: f.telefonoResponsable, familia_id: id,
                            },
                            select: { id: true },
                        });
                        alumnoId = creado.id;
                    } else {
                        const actual = await tx.alumno.findUnique({ where: { id: alumnoId }, select: { familia_id: true } });
                        const datos = { ...p.actualizar, ...(actual && !actual.familia_id ? { familia_id: id } : {}) };
                        if (Object.keys(datos).length > 0) await tx.alumno.update({ where: { id: alumnoId }, data: datos });
                    }

                    for (const tallerId of p.tallerIds) {
                        await tx.inscripcion.upsert({
                            where: { alumno_id_taller_id: { alumno_id: alumnoId, taller_id: tallerId } },
                            create: { alumno_id: alumnoId, taller_id: tallerId },
                            update: { activa: true },
                        });
                    }

                    if (p.saldo === "crear") {
                        await tx.cuota.create({
                            data: {
                                alumno_id: alumnoId, concepto: "otro", mes, anio, descripcion: SALDO_ANTERIOR, vencimiento: hoy,
                                monto_original: f.saldo, monto_final: f.saldo, estado: "pendiente",
                            },
                        });
                    } else if (p.saldo === "actualizar" && p.saldoCuotaId) {
                        await tx.cuota.update({ where: { id: p.saldoCuotaId }, data: { monto_original: f.saldo, monto_final: f.saldo } });
                    }
                }
                return id;
            }, { timeout: 30_000 });
            familiasTocadas.add(familiaId);
        } catch (err) {
            // Lo más probable: un documento que alguien cargó a mano mientras se importaba
            logger.warn({ err, filas: grupo.map((p) => p.fila.fila) }, "No se pudo importar una familia de la planilla");
            for (const p of grupo) {
                fallidos.add(p);
                p.fila.errores.push("No se pudo importar esta fila. Volvé a subir la planilla para ver el motivo.");
            }
        }
    }

    // Las cuotas del mes de los que entraron, si el club las genera solas
    let cuotasGeneradas = 0;
    if (familiasTocadas.size > 0) {
        try {
            const config = await leerConfiguracion();
            if (config.generacion_automatica) cuotasGeneradas = (await generarMes(mes, anio, [...familiasTocadas])).generadas;
        } catch (err) {
            logger.error({ err }, "La importación terminó, pero no se pudieron generar las cuotas del mes");
        }
    }

    const hechos = planes.filter((p) => !fallidos.has(p));
    return { resumen: resumir(filas, hechos), filas: presentar(filas, hechos), fallidas: fallidos.size, cuotasGeneradas };
}
