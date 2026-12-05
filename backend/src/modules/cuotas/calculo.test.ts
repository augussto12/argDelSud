/**
 * Casos del cálculo de cuotas. No necesita base de datos ni servidor:
 *   npm test          (desde backend/)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    calcularCuotasFamilia, CLAVE_SOCIAL_FAMILIA,
    type ActividadEntrada, type ConfigCalculo, type DescuentoEntrada, type EntradaCalculo, type ReglaEntrada, type SocioEntrada,
} from "./calculo";

// ─── Armado de casos ─────────────────────────────────────────

const CONFIG: ConfigCalculo = {
    combinacion: "mayor", redondeo: 1, hermanoPagaCompleto: "mayor_cuota",
    socialPor: "socio", altaDiaCorte: null, altaPorcentaje: 100,
};
const HERMANO: ReglaEntrada = { tipoId: 1, nombre: "Hermano", porcentaje: 50, escalas: [], alcanzaSocial: false };
const SEGUNDA: ReglaEntrada = { tipoId: 2, nombre: "Segunda actividad", porcentaje: 20, escalas: [], alcanzaSocial: false };

const FUTBOL = 1;
const BOXEO = 2;

let proximaInscripcion = 100;
const actividad = (precio: number | null, extra: Partial<ActividadEntrada> = {}): ActividadEntrada => {
    const id = proximaInscripcion++;
    return {
        inscripcionId: id, tallerId: id, descripcion: "Fútbol · Liga 2012", disciplinaId: FUTBOL,
        complementario: false, precio, fechaInscripcion: "2026-03-01", ...extra,
    };
};
const socio = (id: number, nombre: string, actividades: ActividadEntrada[], fechaNacimiento = "2012-05-10"): SocioEntrada =>
    ({ id, nombre, fechaNacimiento, actividades });

const caso = (socios: SocioEntrada[], extra: Partial<EntradaCalculo> = {}): EntradaCalculo => ({
    mes: 11, anio: 2026, config: CONFIG, precioSocial: 0, socios,
    reglaHermano: HERMANO, reglaSegundaActividad: SEGUNDA, descuentos: [], ...extra,
});

const beca = (destino: DescuentoEntrada["destino"], valores: Partial<DescuentoEntrada>): DescuentoEntrada =>
    ({ id: 1, tipoId: 5, nombre: "Beca", clase: "beca", destino, porcentaje: null, montoFijo: null, alcanzaSocial: false, ...valores });
const condicion = (destino: DescuentoEntrada["destino"], porcentaje: number, extra: Partial<DescuentoEntrada> = {}): DescuentoEntrada =>
    ({ id: 2, tipoId: 3, nombre: "Comisión directiva", clase: "condicion", destino, porcentaje, montoFijo: null, alcanzaSocial: false, ...extra });

const de = (r: ReturnType<typeof calcularCuotasFamilia>, alumnoId: number, concepto = "actividad") =>
    r.cuotas.filter((c) => c.alumnoId === alumnoId && c.concepto === concepto);

// ─── Lo básico ───────────────────────────────────────────────

test("un socio con una actividad paga el precio, sin descuento ni explicación", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [actividad(35000)])]));
    assert.equal(r.cuotas.length, 1);
    assert.deepEqual(
        { original: r.cuotas[0].montoOriginal, descuento: r.cuotas[0].descuento, final: r.cuotas[0].montoFinal, detalle: r.cuotas[0].detalle, tipo: r.cuotas[0].tipoDescuentoId },
        { original: 35000, descuento: 0, final: 35000, detalle: null, tipo: null },
    );
    assert.deepEqual(r.avisos, []);
});

test("un grupo sin precio no genera cuota y avisa", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [actividad(null)])]));
    assert.equal(r.cuotas.length, 0);
    assert.equal(r.avisos.length, 1);
    assert.match(r.avisos[0], /no tiene precio/);
});

// ─── Hermanos ────────────────────────────────────────────────

test("dos hermanos: el de la cuota más alta paga completo y el otro tiene 50 %", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Felipe", [actividad(30000)]),
        socio(2, "Santino", [actividad(35000)]),
    ]));
    assert.equal(de(r, 2)[0].montoFinal, 35000);
    assert.equal(de(r, 2)[0].detalle, null);
    assert.equal(de(r, 1)[0].montoFinal, 15000);
    assert.equal(de(r, 1)[0].descuento, 15000);
    assert.equal(de(r, 1)[0].detalle, "Hermano 50 %. Paga completo: Santino");
    assert.equal(de(r, 1)[0].tipoDescuentoId, 1);
});

test("con la misma cuota, paga completo el de inscripción más vieja", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Felipe", [actividad(35000, { fechaInscripcion: "2026-04-01" })]),
        socio(2, "Santino", [actividad(35000, { fechaInscripcion: "2025-03-01" })]),
    ]));
    assert.equal(de(r, 2)[0].montoFinal, 35000);
    assert.equal(de(r, 1)[0].montoFinal, 17500);
});

test("tres hermanos con escala: el tercero tiene otro porcentaje", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35000)]),
        socio(2, "Felipe", [actividad(30000)]),
        socio(3, "Mateo", [actividad(20000)]),
    ], { reglaHermano: { ...HERMANO, escalas: [{ desde: 3, porcentaje: 75 }] } }));
    assert.equal(de(r, 1)[0].montoFinal, 35000);
    assert.equal(de(r, 2)[0].montoFinal, 15000);
    assert.equal(de(r, 3)[0].montoFinal, 5000);
    assert.equal(de(r, 3)[0].detalle, "Hermano 75 %. Paga completo: Santino");
});

test("quién paga completo se puede cambiar: el más antiguo o el mayor de edad", () => {
    const socios = [
        socio(1, "Felipe", [actividad(30000, { fechaInscripcion: "2024-03-01" })], "2014-01-01"),
        socio(2, "Santino", [actividad(35000, { fechaInscripcion: "2025-03-01" })], "2011-01-01"),
    ];
    const antiguo = calcularCuotasFamilia(caso(socios, { config: { ...CONFIG, hermanoPagaCompleto: "mas_antiguo" } }));
    assert.equal(de(antiguo, 1)[0].montoFinal, 30000);
    assert.equal(de(antiguo, 2)[0].montoFinal, 17500);

    const mayor = calcularCuotasFamilia(caso(socios, { config: { ...CONFIG, hermanoPagaCompleto: "mayor_edad" } }));
    assert.equal(de(mayor, 2)[0].montoFinal, 35000);
    assert.equal(de(mayor, 1)[0].montoFinal, 15000);
});

test("sin regla de hermanos (o en 0 %) nadie tiene descuento", () => {
    const socios = [socio(1, "Santino", [actividad(35000)]), socio(2, "Felipe", [actividad(30000)])];
    const sinRegla = calcularCuotasFamilia(caso(socios, { reglaHermano: null }));
    assert.deepEqual(sinRegla.cuotas.map((c) => c.descuento), [0, 0]);
    const enCero = calcularCuotasFamilia(caso(socios, { reglaHermano: { ...HERMANO, porcentaje: 0 } }));
    assert.deepEqual(enCero.cuotas.map((c) => c.descuento), [0, 0]);
});

// ─── Actividades del mismo socio ─────────────────────────────

test("segunda actividad: la más cara paga completo", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [
        actividad(20000, { disciplinaId: BOXEO, descripcion: "Boxeo" }),
        actividad(35000),
    ])]));
    const [futbol, boxeo] = de(r, 1);
    assert.equal(futbol.montoFinal, 35000);
    assert.equal(boxeo.montoFinal, 16000);
    assert.equal(boxeo.detalle, "Segunda actividad 20 %");
});

test("dos grupos de la misma disciplina: una sola cuota, la del más caro", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [
        actividad(30000, { descripcion: "Fútbol · Preliga 2012" }),
        actividad(35000, { descripcion: "Fútbol · Liga 2012" }),
    ])]));
    assert.equal(r.cuotas.length, 1);
    assert.equal(r.cuotas[0].descripcion, "Fútbol · Liga 2012");
    assert.equal(r.cuotas[0].montoFinal, 35000);
});

test("un grupo complementario no genera cuota", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [
        actividad(35000),
        actividad(10000, { complementario: true, descripcion: "Fútbol · Arqueros" }),
    ])]));
    assert.equal(r.cuotas.length, 1);
    assert.equal(r.cuotas[0].montoFinal, 35000);
});

test("un grupo gratuito (precio 0) no genera cuota ni aviso, y no cuenta para los descuentos", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [
        actividad(35000),
        actividad(0, { disciplinaId: BOXEO, descripcion: "Boxeo" }),
    ])]));
    assert.equal(r.cuotas.length, 1);
    assert.equal(r.cuotas[0].montoFinal, 35000);
    assert.deepEqual(r.avisos, []);
});

test("dos grupos sin disciplina se cobran por separado", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [
        actividad(18000, { disciplinaId: null, descripcion: "Guitarra" }),
        actividad(12000, { disciplinaId: null, descripcion: "Danzas" }),
    ])], { reglaSegundaActividad: null }));
    assert.deepEqual(r.cuotas.map((c) => c.montoFinal), [18000, 12000]);
    assert.notEqual(r.cuotas[0].clave, r.cuotas[1].clave);
});

// ─── Cuando coinciden varios descuentos ──────────────────────

test("segundo hermano (50 %) con segunda actividad (20 %) de $ 70.000: las tres políticas", () => {
    const socios = [
        socio(1, "Santino", [actividad(90000)]),
        socio(2, "Felipe", [actividad(80000), actividad(70000, { disciplinaId: BOXEO, descripcion: "Boxeo" })]),
    ];
    const segunda = (combinacion: ConfigCalculo["combinacion"]) =>
        de(calcularCuotasFamilia(caso(socios, { config: { ...CONFIG, combinacion } })), 2)[1];

    assert.equal(segunda("mayor").montoFinal, 35000);
    assert.equal(segunda("mayor").detalle, "Hermano 50 %. Paga completo: Santino");
    assert.equal(segunda("encadenar").montoFinal, 28000);
    assert.equal(segunda("encadenar").detalle, "Hermano 50 % + Segunda actividad 20 %, uno sobre el otro. Paga completo: Santino");
    assert.equal(segunda("sumar").montoFinal, 21000);
    assert.equal(segunda("sumar").detalle, "Hermano 50 % + Segunda actividad 20 % = 70 %. Paga completo: Santino");
});

test("sumados nunca pasan del 100 %", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35000)]),
        socio(2, "Felipe", [actividad(30000)]),
    ], { config: { ...CONFIG, combinacion: "sumar" }, descuentos: [condicion({ tipo: "alumno", id: 2 }, 80, { nombre: "Personal del club" })] }));
    assert.equal(de(r, 2)[0].montoFinal, 0);
    assert.equal(de(r, 2)[0].descuento, 30000);
});

// ─── Becas y condiciones ─────────────────────────────────────

test("una beca pisa lo automático aunque sea menos descuento", () => {
    const felipe = actividad(30000);
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35000)]),
        socio(2, "Felipe", [felipe]),
    ], { descuentos: [beca({ tipo: "inscripcion", id: felipe.inscripcionId }, { porcentaje: 10 })] }));
    assert.equal(de(r, 2)[0].montoFinal, 27000);
    assert.equal(de(r, 2)[0].detalle, "Beca 10 %");
    assert.equal(de(r, 2)[0].tipoDescuentoId, 5);
});

test("beca de monto fijo: paga eso en lugar del precio", () => {
    const a = actividad(35000);
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [a])],
        { descuentos: [beca({ tipo: "inscripcion", id: a.inscripcionId }, { montoFijo: 20000 })] }));
    assert.equal(r.cuotas[0].montoFinal, 20000);
    assert.equal(r.cuotas[0].descuento, 15000);
    assert.equal(r.cuotas[0].detalle, "Beca: paga $ 20.000 por mes");
});

test("la beca de la inscripción va antes que la del socio", () => {
    const a = actividad(40000);
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [a])], { descuentos: [
        beca({ tipo: "alumno", id: 1 }, { id: 1, porcentaje: 80 }),
        beca({ tipo: "inscripcion", id: a.inscripcionId }, { id: 2, porcentaje: 25 }),
    ] }));
    assert.equal(r.cuotas[0].montoFinal, 30000);
});

test("una beca del socio vale para todas sus actividades", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [
        actividad(40000), actividad(20000, { disciplinaId: BOXEO, descripcion: "Boxeo" }),
    ])], { descuentos: [beca({ tipo: "alumno", id: 1 }, { porcentaje: 50 })] }));
    assert.deepEqual(r.cuotas.map((c) => c.montoFinal), [20000, 10000]);
});

test("un becado al 100 % no cuenta como el que paga completo", () => {
    const santino = actividad(35000);
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [santino]),
        socio(2, "Felipe", [actividad(30000)]),
    ], { descuentos: [beca({ tipo: "inscripcion", id: santino.inscripcionId }, { porcentaje: 100 })] }));
    assert.equal(de(r, 1)[0].montoFinal, 0);
    assert.equal(de(r, 2)[0].montoFinal, 30000);
    assert.equal(de(r, 2)[0].detalle, null);
});

test("comisión directiva al 100 %: todos los hijos en cero", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35000)]),
        socio(2, "Felipe", [actividad(30000)]),
    ], { descuentos: [condicion({ tipo: "familia" }, 100)] }));
    assert.deepEqual(r.cuotas.map((c) => c.montoFinal), [0, 0]);
    assert.equal(r.cuotas[0].detalle, "Comisión directiva 100 %");
    assert.equal(r.cuotas[0].tipoDescuentoId, 3);
});

test("entre una condición y la regla de hermanos gana el mayor", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35000)]),
        socio(2, "Felipe", [actividad(30000)]),
    ], { descuentos: [condicion({ tipo: "familia" }, 30, { nombre: "Personal del club" })] }));
    assert.equal(de(r, 1)[0].montoFinal, 24500);
    assert.equal(de(r, 1)[0].detalle, "Personal del club 30 %");
    assert.equal(de(r, 2)[0].montoFinal, 15000);
    assert.equal(de(r, 2)[0].detalle, "Hermano 50 %. Paga completo: Santino");
});

// ─── Redondeo y alta a mitad de mes ──────────────────────────

test("una cuota con descuento se redondea; una sin descuento no se toca", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35550)]),
        socio(2, "Felipe", [actividad(30550)]),
    ], { config: { ...CONFIG, redondeo: 100 } }));
    assert.equal(de(r, 1)[0].montoFinal, 35550);
    assert.equal(de(r, 2)[0].montoFinal, 15300);
    assert.equal(de(r, 2)[0].descuento, 15250);
});

test("alta después del día de corte: paga un porcentaje de ese mes", () => {
    const config = { ...CONFIG, altaDiaCorte: 15, altaPorcentaje: 50 };
    const tarde = calcularCuotasFamilia(caso([socio(1, "Santino", [actividad(40000, { fechaInscripcion: "2026-11-20" })])], { config }));
    assert.equal(tarde.cuotas[0].montoOriginal, 40000);
    assert.equal(tarde.cuotas[0].montoFinal, 20000);
    assert.equal(tarde.cuotas[0].detalle, "Alta el 20/11: paga el 50 % del mes");
    assert.equal(tarde.cuotas[0].tipoDescuentoId, null);

    const aTiempo = calcularCuotasFamilia(caso([socio(1, "Santino", [actividad(40000, { fechaInscripcion: "2026-11-10" })])], { config }));
    assert.equal(aTiempo.cuotas[0].montoFinal, 40000);

    // Al mes siguiente ya paga entero
    const diciembre = calcularCuotasFamilia(caso([socio(1, "Santino", [actividad(40000, { fechaInscripcion: "2026-11-20" })])], { config, mes: 12 }));
    assert.equal(diciembre.cuotas[0].montoFinal, 40000);
});

// ─── Cuota social ────────────────────────────────────────────

test("cuota social por socio, sin descuentos por defecto", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35000)]),
        socio(2, "Felipe", [actividad(30000)]),
        socio(3, "Laura", []),
    ], { precioSocial: 10000 }));
    assert.deepEqual([1, 2, 3].map((id) => de(r, id, "social")[0].montoFinal), [10000, 10000, 10000]);
    // La social va primero dentro de cada socio
    assert.deepEqual(r.cuotas.map((c) => `${c.alumnoId}:${c.concepto}`), ["1:social", "1:actividad", "2:social", "2:actividad", "3:social"]);
});

test("un tipo marcado «alcanza a la social» también la descuenta", () => {
    const socios = [socio(1, "Santino", [actividad(35000)]), socio(2, "Felipe", [actividad(30000)])];
    const hermano = calcularCuotasFamilia(caso(socios, { precioSocial: 10000, reglaHermano: { ...HERMANO, alcanzaSocial: true } }));
    assert.equal(de(hermano, 1, "social")[0].montoFinal, 10000);
    assert.equal(de(hermano, 2, "social")[0].montoFinal, 5000);

    const comision = calcularCuotasFamilia(caso(socios, { precioSocial: 10000, descuentos: [condicion({ tipo: "familia" }, 100, { alcanzaSocial: true })] }));
    assert.deepEqual(comision.cuotas.map((c) => c.montoFinal), [0, 0, 0, 0]);

    const soloActividad = calcularCuotasFamilia(caso(socios, { precioSocial: 10000, descuentos: [condicion({ tipo: "familia" }, 100)] }));
    assert.deepEqual(soloActividad.cuotas.map((c) => c.montoFinal), [10000, 0, 10000, 0]);
});

test("cuota social por familia: una sola, a nombre del socio más antiguo", () => {
    const r = calcularCuotasFamilia(caso([
        socio(7, "Felipe", [actividad(30000)]),
        socio(4, "Santino", [actividad(35000)]),
    ], { precioSocial: 10000, config: { ...CONFIG, socialPor: "familia" } }));
    const sociales = r.cuotas.filter((c) => c.concepto === "social");
    assert.equal(sociales.length, 1);
    assert.equal(sociales[0].alumnoId, 4);
    assert.equal(sociales[0].clave, CLAVE_SOCIAL_FAMILIA);
});

test("sin precio de cuota social no se genera", () => {
    const r = calcularCuotasFamilia(caso([socio(1, "Santino", [])], { precioSocial: 0 }));
    assert.equal(r.cuotas.length, 0);
});

// ─── Claves ──────────────────────────────────────────────────

test("cada cuota tiene una clave distinta", () => {
    const r = calcularCuotasFamilia(caso([
        socio(1, "Santino", [actividad(35000), actividad(20000, { disciplinaId: BOXEO })]),
        socio(2, "Felipe", [actividad(30000)]),
    ], { precioSocial: 10000 }));
    assert.equal(new Set(r.cuotas.map((c) => c.clave)).size, r.cuotas.length);
    assert.equal(r.cuotas.length, 5);
});
