/**
 * Cálculo de las cuotas de una familia para un mes.
 *
 * Esta función NO toca la base de datos: recibe la familia, los precios y las reglas ya
 * leídos, y devuelve las cuotas que corresponden con la frase que explica cada descuento.
 * La usan la generación del mes, la vista previa y el botón "Recalcular", así las tres
 * dan siempre el mismo número. Se prueba sola, con una tabla de casos (calculo.test.ts).
 *
 * Reglas, en el orden en que se aplican:
 *  1. Una cuota por disciplina. Si un socio está en dos grupos de la misma disciplina paga
 *     el más caro; un grupo "complementario" (arqueros, preparación física) no genera cuota.
 *  2. Alta a mitad de mes: si el club lo configuró, quien se inscribe después de cierto día
 *     paga ese mes solo un porcentaje.
 *  3. Una beca (lo que una persona cargó para ese socio o esa actividad) pisa a todo lo
 *     automático, sea más o menos descuento.
 *  4. Si no hay beca, compiten la regla de hermanos, la de segunda actividad y las
 *     condiciones de la familia (comisión directiva, personal). Según la configuración
 *     gana el mayor, se encadenan o se suman.
 *  5. La cuota social no lleva descuento, salvo de los tipos marcados "alcanza a la social".
 *
 * Los importes entran y salen en pesos; adentro se trabaja en centavos enteros.
 */

export type Combinacion = "mayor" | "encadenar" | "sumar";
export type PagaCompleto = "mayor_cuota" | "mas_antiguo" | "mayor_edad";

export interface ConfigCalculo {
    combinacion: Combinacion;
    /** A cuánto se redondea una cuota con descuento, en pesos: 1, 10, 50, 100, 500 o 1000 */
    redondeo: number;
    hermanoPagaCompleto: PagaCompleto;
    socialPor: "socio" | "familia";
    /** Quien se inscribe después de este día paga ese mes solo `altaPorcentaje`. null = paga entero */
    altaDiaCorte: number | null;
    altaPorcentaje: number;
}

export interface ActividadEntrada {
    inscripcionId: number;
    tallerId: number;
    /** Cómo se muestra: "Fútbol · Liga 2012" */
    descripcion: string;
    /** null = grupo sin disciplina: se cobra por separado */
    disciplinaId: number | null;
    complementario: boolean;
    /** Precio vigente ese mes. null = no tiene precio cargado */
    precio: number | null;
    /** "YYYY-MM-DD" */
    fechaInscripcion: string;
}

export interface SocioEntrada {
    id: number;
    nombre: string;
    /** "YYYY-MM-DD" */
    fechaNacimiento: string;
    actividades: ActividadEntrada[];
}

export interface ReglaEntrada {
    tipoId: number;
    nombre: string;
    /** Lo que se le descuenta al segundo */
    porcentaje: number;
    /** Otro valor desde cierta posición: [{ desde: 3, porcentaje: 60 }] */
    escalas: { desde: number; porcentaje: number }[];
    alcanzaSocial: boolean;
}

export type DestinoDescuento =
    | { tipo: "familia" }
    | { tipo: "alumno"; id: number }
    | { tipo: "inscripcion"; id: number };

export interface DescuentoEntrada {
    id: number;
    tipoId: number;
    /** Nombre del tipo: "Beca", "Comisión directiva" */
    nombre: string;
    clase: "condicion" | "beca";
    destino: DestinoDescuento;
    /** En una condición viene ya resuelto con el porcentaje del tipo */
    porcentaje: number | null;
    /** Lo que paga por esa actividad en lugar del precio (solo becas sobre una inscripción) */
    montoFijo: number | null;
    alcanzaSocial: boolean;
}

export interface EntradaCalculo {
    mes: number;
    anio: number;
    config: ConfigCalculo;
    /** 0 = el club no cobra cuota social */
    precioSocial: number;
    /** Los socios activos de la familia, con sus inscripciones vigentes ese mes */
    socios: SocioEntrada[];
    reglaHermano: ReglaEntrada | null;
    reglaSegundaActividad: ReglaEntrada | null;
    /** Condiciones y becas vigentes ese mes */
    descuentos: DescuentoEntrada[];
}

export interface CuotaCalculada {
    /** Identifica "la misma cuota" entre un cálculo y lo que ya está generado */
    clave: string;
    alumnoId: number;
    concepto: "social" | "actividad";
    inscripcionId: number | null;
    descripcion: string;
    montoOriginal: number;
    descuento: number;
    montoFinal: number;
    tipoDescuentoId: number | null;
    /** "Hermano 50 %. Paga completo: Santino" */
    detalle: string | null;
}

export interface ResultadoCalculo {
    cuotas: CuotaCalculada[];
    /** Cosas para revisar: un grupo sin precio, por ejemplo */
    avisos: string[];
}

// ─── Claves ──────────────────────────────────────────────────

export const CLAVE_SOCIAL_FAMILIA = "social:familia";
export const claveSocial = (alumnoId: number): string => `social:${alumnoId}`;
/** Una cuota de actividad por socio y disciplina (o por grupo, si el grupo no tiene disciplina). */
export const claveActividad = (alumnoId: number, disciplinaId: number | null, tallerId: number): string =>
    `actividad:${alumnoId}:${disciplinaId !== null ? `d${disciplinaId}` : `t${tallerId}`}`;

// ─── Utilidades ──────────────────────────────────────────────

const aCentavos = (pesos: number): number => Math.round(pesos * 100);
const aPesos = (centavos: number): number => centavos / 100;

/** 50 → "50 %", 12.5 → "12,5 %" */
export const textoPorcentaje = (p: number): string => `${String(Math.round(p * 100) / 100).replace(".", ",")} %`;

/** 2000000 centavos → "$ 20.000" */
const textoImporte = (centavos: number): string => {
    const pesos = Math.round(centavos) / 100;
    const [entero, decimales] = pesos.toFixed(2).split(".");
    const conPuntos = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `$ ${conPuntos}${decimales === "00" ? "" : `,${decimales}`}`;
};

/** Al múltiplo más cercano de `unidad` pesos, sin pasarse del importe original. */
function redondear(centavos: number, unidadEnPesos: number, tope: number): number {
    const unidad = Math.max(1, unidadEnPesos) * 100;
    const redondeado = Math.round(centavos / unidad) * unidad;
    return Math.max(0, Math.min(tope, redondeado));
}

function porcentajeDeRegla(regla: ReglaEntrada, posicion: number): number {
    if (posicion < 2) return 0;
    const escala = regla.escalas
        .filter((e) => e.desde <= posicion)
        .sort((a, b) => b.desde - a.desde)[0];
    return escala ? escala.porcentaje : regla.porcentaje;
}

interface Candidato {
    tipoId: number;
    porcentaje: number;
    texto: string;
    /** Va al final de la frase: "Paga completo: Santino" */
    nota?: string;
}

/** Aplica los descuentos automáticos que compiten, según la política del club. */
function combinar(base: number, candidatos: Candidato[], politica: Combinacion): { final: number; tipoId: number | null; texto: string | null } {
    const validos = candidatos.filter((c) => c.porcentaje > 0);
    if (validos.length === 0) return { final: base, tipoId: null, texto: null };

    const mayor = validos.reduce((a, b) => (b.porcentaje > a.porcentaje ? b : a));
    const conNota = (texto: string, notas: (string | undefined)[]): string =>
        [texto, ...notas.filter(Boolean)].join(". ");

    if (validos.length === 1 || politica === "mayor") {
        return {
            final: Math.round(base * (1 - mayor.porcentaje / 100)),
            tipoId: mayor.tipoId,
            texto: conNota(mayor.texto, [mayor.nota]),
        };
    }

    const nombres = validos.map((c) => c.texto).join(" + ");
    const notas = validos.map((c) => c.nota);
    if (politica === "encadenar") {
        const final = validos.reduce((monto, c) => monto * (1 - c.porcentaje / 100), base);
        return { final: Math.round(final), tipoId: mayor.tipoId, texto: conNota(`${nombres}, uno sobre el otro`, notas) };
    }
    // "sumar": los porcentajes se suman, con tope en 100
    const total = Math.min(100, validos.reduce((s, c) => s + c.porcentaje, 0));
    return {
        final: Math.round(base * (1 - total / 100)),
        tipoId: mayor.tipoId,
        texto: conNota(`${nombres} = ${textoPorcentaje(total)}`, notas),
    };
}

// ─── El cálculo ──────────────────────────────────────────────

interface Linea {
    socio: SocioEntrada;
    actividad: ActividadEntrada;
    original: number;
    /** El precio después del ajuste por alta a mitad de mes */
    base: number;
    notaAlta: string | null;
    beca: { descuento: DescuentoEntrada; final: number } | null;
    /** El mayor porcentaje entre las condiciones que le tocan */
    condiciones: DescuentoEntrada[];
    /** Si después de becas y condiciones todavía paga algo */
    paga: boolean;
}

export function calcularCuotasFamilia(entrada: EntradaCalculo): ResultadoCalculo {
    const { config, mes, anio } = entrada;
    const avisos: string[] = [];
    const becas = entrada.descuentos.filter((d) => d.clase === "beca");
    const condiciones = entrada.descuentos.filter((d) => d.clase === "condicion");

    const condicionesDe = (socioId: number, inscripcionId: number | null): DescuentoEntrada[] =>
        condiciones.filter((d) =>
            d.destino.tipo === "familia"
            || (d.destino.tipo === "alumno" && d.destino.id === socioId)
            || (d.destino.tipo === "inscripcion" && inscripcionId !== null && d.destino.id === inscripcionId));

    // 1 y 2. Una línea por socio y disciplina, con el ajuste por alta a mitad de mes
    const lineas: Linea[] = [];
    for (const socio of entrada.socios) {
        const porDisciplina = new Map<string, ActividadEntrada>();
        for (const act of socio.actividades) {
            // Un grupo complementario o gratuito (precio 0) no genera cuota
            if (act.complementario || act.precio === 0) continue;
            if (act.precio === null) {
                avisos.push(`${act.descripcion} no tiene precio cargado: a ${socio.nombre} no se le generó esa cuota.`);
                continue;
            }
            const grupo = act.disciplinaId !== null ? `d${act.disciplinaId}` : `t${act.tallerId}`;
            const elegida = porDisciplina.get(grupo);
            const gana = !elegida
                || act.precio > (elegida.precio as number)
                || (act.precio === elegida.precio && (act.fechaInscripcion < elegida.fechaInscripcion
                    || (act.fechaInscripcion === elegida.fechaInscripcion && act.inscripcionId < elegida.inscripcionId)));
            if (gana) porDisciplina.set(grupo, act);
        }

        for (const actividad of porDisciplina.values()) {
            const original = aCentavos(actividad.precio as number);
            let base = original;
            let notaAlta: string | null = null;
            const [aAlta, mAlta, dAlta] = actividad.fechaInscripcion.split("-").map(Number);
            if (config.altaDiaCorte !== null && config.altaPorcentaje < 100
                && aAlta === anio && mAlta === mes && dAlta > config.altaDiaCorte) {
                base = Math.round(original * config.altaPorcentaje / 100);
                notaAlta = `Alta el ${dAlta}/${mAlta}: paga el ${textoPorcentaje(config.altaPorcentaje)} del mes`;
            }

            // 3. La beca más específica (la de la inscripción antes que la del socio); si hay
            //    más de una del mismo nivel, la que más lo beneficia.
            const finalConBeca = (d: DescuentoEntrada): number =>
                d.montoFijo !== null ? Math.min(base, aCentavos(d.montoFijo)) : Math.round(base * (1 - (d.porcentaje ?? 0) / 100));
            const elegirBeca = (lista: DescuentoEntrada[]) =>
                lista.map((d) => ({ descuento: d, final: finalConBeca(d) }))
                    .sort((a, b) => a.final - b.final || b.descuento.id - a.descuento.id)[0] ?? null;
            const beca = elegirBeca(becas.filter((d) => d.destino.tipo === "inscripcion" && d.destino.id === actividad.inscripcionId))
                ?? elegirBeca(becas.filter((d) => d.destino.tipo === "alumno" && d.destino.id === socio.id));

            const susCondiciones = condicionesDe(socio.id, actividad.inscripcionId);
            const mayorCondicion = susCondiciones.reduce((max, d) => Math.max(max, d.porcentaje ?? 0), 0);
            const paga = beca ? beca.final > 0 : base > 0 && mayorCondicion < 100;

            lineas.push({ socio, actividad, original, base, notaAlta, beca, condiciones: susCondiciones, paga });
        }
    }

    // 4a. Hermanos: se ordena a los socios que pagan algo; el primero paga completo
    const lineasDe = (socioId: number) => lineas.filter((l) => l.socio.id === socioId);
    const pagadores = entrada.socios
        .map((socio) => {
            const suyas = lineasDe(socio.id);
            const quePaga = suyas.filter((l) => l.paga);
            return {
                socio,
                paga: quePaga.length > 0,
                mayorCuota: quePaga.reduce((max, l) => Math.max(max, l.beca ? l.beca.final : l.base), 0),
                primeraInscripcion: suyas.map((l) => l.actividad.fechaInscripcion).sort()[0] ?? "9999-12-31",
            };
        })
        .filter((p) => p.paga)
        .sort((a, b) => {
            const porAntiguedad = a.primeraInscripcion.localeCompare(b.primeraInscripcion) || a.socio.id - b.socio.id;
            if (config.hermanoPagaCompleto === "mayor_cuota") return b.mayorCuota - a.mayorCuota || porAntiguedad;
            if (config.hermanoPagaCompleto === "mayor_edad") return a.socio.fechaNacimiento.localeCompare(b.socio.fechaNacimiento) || porAntiguedad;
            return porAntiguedad;
        });
    const posicionHermano = new Map(pagadores.map((p, i) => [p.socio.id, i + 1]));
    const pagaCompleto = pagadores[0]?.socio ?? null;

    const candidatoHermano = (socioId: number, paraSocial: boolean): Candidato | null => {
        const regla = entrada.reglaHermano;
        if (!regla || !pagaCompleto || (paraSocial && !regla.alcanzaSocial)) return null;
        const porcentaje = porcentajeDeRegla(regla, posicionHermano.get(socioId) ?? 0);
        if (porcentaje <= 0) return null;
        return {
            tipoId: regla.tipoId, porcentaje,
            texto: `${regla.nombre} ${textoPorcentaje(porcentaje)}`,
            nota: `Paga completo: ${pagaCompleto.nombre}`,
        };
    };

    // 4b. Segunda actividad: dentro de cada socio, la más cara paga completo
    const posicionActividad = new Map<number, number>();
    for (const socio of entrada.socios) {
        lineasDe(socio.id)
            .filter((l) => l.paga)
            .sort((a, b) => b.base - a.base
                || a.actividad.fechaInscripcion.localeCompare(b.actividad.fechaInscripcion)
                || a.actividad.inscripcionId - b.actividad.inscripcionId)
            .forEach((l, i) => posicionActividad.set(l.actividad.inscripcionId, i + 1));
    }

    const candidatosDeCondiciones = (lista: DescuentoEntrada[], paraSocial: boolean): Candidato[] =>
        lista
            .filter((d) => !paraSocial || d.alcanzaSocial)
            .map((d) => ({ tipoId: d.tipoId, porcentaje: d.porcentaje ?? 0, texto: `${d.nombre} ${textoPorcentaje(d.porcentaje ?? 0)}` }));

    /** Cierra una cuota: redondea si hubo descuento y arma la frase. */
    const cerrar = (original: number, final: number, partes: (string | null)[]) => {
        const conRedondeo = final === original ? original : redondear(final, config.redondeo, original);
        const detalle = partes.filter(Boolean).join(". ");
        return {
            montoOriginal: aPesos(original),
            descuento: aPesos(original - conRedondeo),
            montoFinal: aPesos(conRedondeo),
            detalle: detalle || null,
        };
    };

    const cuotasActividad = new Map<number, CuotaCalculada[]>();
    for (const l of lineas) {
        let final: number;
        let tipoId: number | null;
        let texto: string | null;

        if (l.beca) {
            const d = l.beca.descuento;
            final = l.beca.final;
            tipoId = d.tipoId;
            texto = d.montoFijo !== null
                ? `${d.nombre}: paga ${textoImporte(aCentavos(d.montoFijo))} por mes`
                : `${d.nombre} ${textoPorcentaje(d.porcentaje ?? 0)}`;
        } else {
            const candidatos: Candidato[] = [];
            const hermano = candidatoHermano(l.socio.id, false);
            if (hermano) candidatos.push(hermano);
            const regla2 = entrada.reglaSegundaActividad;
            if (regla2) {
                const porcentaje = porcentajeDeRegla(regla2, posicionActividad.get(l.actividad.inscripcionId) ?? 0);
                if (porcentaje > 0) candidatos.push({ tipoId: regla2.tipoId, porcentaje, texto: `${regla2.nombre} ${textoPorcentaje(porcentaje)}` });
            }
            candidatos.push(...candidatosDeCondiciones(l.condiciones, false));
            ({ final, tipoId, texto } = combinar(l.base, candidatos, config.combinacion));
        }

        const cuota: CuotaCalculada = {
            clave: claveActividad(l.socio.id, l.actividad.disciplinaId, l.actividad.tallerId),
            alumnoId: l.socio.id,
            concepto: "actividad",
            inscripcionId: l.actividad.inscripcionId,
            descripcion: l.actividad.descripcion,
            tipoDescuentoId: tipoId,
            ...cerrar(l.original, final, [l.notaAlta, texto]),
        };
        cuotasActividad.set(l.socio.id, [...(cuotasActividad.get(l.socio.id) ?? []), cuota]);
    }

    // 5. Cuota social
    const social = aCentavos(entrada.precioSocial);
    const cuotasSociales = new Map<number, CuotaCalculada>();
    if (social > 0 && entrada.socios.length > 0) {
        if (config.socialPor === "familia") {
            // Una sola para toda la familia, a nombre del socio más antiguo
            const titular = [...entrada.socios].sort((a, b) => a.id - b.id)[0];
            const deLaFamilia = condiciones.filter((d) => d.destino.tipo === "familia");
            const { final, tipoId, texto } = combinar(social, candidatosDeCondiciones(deLaFamilia, true), config.combinacion);
            cuotasSociales.set(titular.id, {
                clave: CLAVE_SOCIAL_FAMILIA,
                alumnoId: titular.id,
                concepto: "social",
                inscripcionId: null,
                descripcion: "Cuota social de la familia",
                tipoDescuentoId: tipoId,
                ...cerrar(social, final, [texto]),
            });
        } else {
            for (const socio of entrada.socios) {
                // Una beca del socio (no de una actividad) marcada "alcanza a la social" también pisa
                const beca = becas
                    .filter((d) => d.alcanzaSocial && d.porcentaje !== null && d.destino.tipo === "alumno" && d.destino.id === socio.id)
                    .sort((a, b) => (b.porcentaje as number) - (a.porcentaje as number) || b.id - a.id)[0];

                let final: number;
                let tipoId: number | null;
                let texto: string | null;
                if (beca) {
                    final = Math.round(social * (1 - (beca.porcentaje as number) / 100));
                    tipoId = beca.tipoId;
                    texto = `${beca.nombre} ${textoPorcentaje(beca.porcentaje as number)}`;
                } else {
                    const candidatos: Candidato[] = [];
                    const hermano = candidatoHermano(socio.id, true);
                    if (hermano) candidatos.push(hermano);
                    candidatos.push(...candidatosDeCondiciones(condicionesDe(socio.id, null), true));
                    ({ final, tipoId, texto } = combinar(social, candidatos, config.combinacion));
                }

                cuotasSociales.set(socio.id, {
                    clave: claveSocial(socio.id),
                    alumnoId: socio.id,
                    concepto: "social",
                    inscripcionId: null,
                    descripcion: "Cuota social",
                    tipoDescuentoId: tipoId,
                    ...cerrar(social, final, [texto]),
                });
            }
        }
    }

    // Salida ordenada: por socio, primero la social y después las actividades de mayor a menor
    const cuotas: CuotaCalculada[] = [];
    for (const socio of entrada.socios) {
        const suSocial = cuotasSociales.get(socio.id);
        if (suSocial) cuotas.push(suSocial);
        cuotas.push(...(cuotasActividad.get(socio.id) ?? []).sort((a, b) => b.montoOriginal - a.montoOriginal));
    }

    return { cuotas, avisos };
}
