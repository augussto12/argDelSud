import { test } from "node:test";
import assert from "node:assert/strict";
import { proyectar, sumarDias, tramoDe, vencimientoAnterior, vencimientoSiguiente } from "./compromisos.reglas";

const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (fecha: Date) => fecha.toISOString().substring(0, 10);

test("un compromiso mensual pasa al mes siguiente, el mismo día", () => {
    assert.equal(iso(vencimientoSiguiente(dia("2026-12-10"), 10)), "2027-01-10");
    assert.equal(iso(vencimientoSiguiente(dia("2027-01-10"), 10)), "2027-02-10");
});

test("si el mes es más corto vence el último día, y después recupera su día", () => {
    assert.equal(iso(vencimientoSiguiente(dia("2027-01-31"), 31)), "2027-02-28");
    assert.equal(iso(vencimientoSiguiente(dia("2027-02-28"), 31)), "2027-03-31");
    assert.equal(iso(vencimientoSiguiente(dia("2028-01-30"), 30)), "2028-02-29");
});

test("anular el último pago devuelve el vencimiento al mes anterior", () => {
    assert.equal(iso(vencimientoAnterior(dia("2027-01-10"), 10)), "2026-12-10");
    assert.equal(iso(vencimientoAnterior(dia("2027-03-31"), 31)), "2027-02-28");
    // Ida y vuelta
    const original = dia("2026-11-15");
    assert.equal(iso(vencimientoAnterior(vencimientoSiguiente(original, 15), 15)), "2026-11-15");
});

test("tramo de un vencimiento: vencido, esta semana, este mes o después", () => {
    const hoy = dia("2026-12-06");
    assert.equal(tramoDe(dia("2026-12-05"), hoy), "vencido");
    assert.equal(tramoDe(hoy, hoy), "semana");
    assert.equal(tramoDe(dia("2026-12-13"), hoy), "semana");
    assert.equal(tramoDe(dia("2026-12-14"), hoy), "mes");
    assert.equal(tramoDe(sumarDias(hoy, 30), hoy), "mes");
    assert.equal(tramoDe(sumarDias(hoy, 31), hoy), "despues");
});

test("proyección a 30 días: si cobran todos y al ritmo de los últimos meses", () => {
    const p = proyectar({ saldo: 1_000_000, porCobrar: 800_000, cobradoPorMes: [500_000, 600_000, 700_000], aPagar: 900_000 });
    assert.equal(p.ritmoMensual, 600_000);
    assert.equal(p.siCobranTodos, 900_000);
    assert.equal(p.alRitmo, 700_000);
});

test("proyección sin historia de cobros: el ritmo es cero y puede dar negativo", () => {
    const p = proyectar({ saldo: 100_000, porCobrar: 50_000.5, cobradoPorMes: [], aPagar: 300_000 });
    assert.equal(p.ritmoMensual, 0);
    assert.equal(p.siCobranTodos, -149_999.5);
    assert.equal(p.alRitmo, -200_000);
});
