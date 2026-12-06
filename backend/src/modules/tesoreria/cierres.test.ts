import { test } from "node:test";
import assert from "node:assert/strict";
import { motivoParaNoCerrar, orden, periodoDe, periodoDeFecha, proximoACerrar } from "./periodos";

const dic = { anio: 2026, mes: 12 };
const nov = { anio: 2026, mes: 11 };
const oct = { anio: 2026, mes: 10 };
const ene27 = { anio: 2027, mes: 1 };

test("los períodos se ordenan y pasan de año", () => {
    assert.deepEqual(periodoDe(orden(dic) + 1), ene27);
    assert.deepEqual(periodoDe(orden(ene27) - 1), dic);
    assert.ok(orden(nov) < orden(dic) && orden(dic) < orden(ene27));
    assert.deepEqual(periodoDeFecha(new Date("2026-11-30T00:00:00.000Z")), nov);
    assert.deepEqual(periodoDeFecha(new Date("2026-12-01T00:00:00.000Z")), dic);
});

test("no se cierra el mes en curso ni uno futuro", () => {
    assert.match(motivoParaNoCerrar(dic, null, dic) ?? "", /todavía no terminó/);
    assert.match(motivoParaNoCerrar(ene27, nov, dic) ?? "", /todavía no terminó/);
});

test("sin cierres previos se puede empezar por cualquier mes terminado", () => {
    assert.equal(motivoParaNoCerrar(nov, null, dic), null);
    assert.equal(motivoParaNoCerrar(oct, null, dic), null);
});

test("los meses se cierran en orden, de a uno", () => {
    assert.equal(motivoParaNoCerrar(nov, oct, dic), null);
    assert.match(motivoParaNoCerrar(oct, oct, dic) ?? "", /ya está cerrado/);
    assert.match(motivoParaNoCerrar({ anio: 2026, mes: 9 }, oct, dic) ?? "", /ya está cerrado/);
    // Con septiembre cerrado, noviembre tiene que esperar a octubre
    assert.match(motivoParaNoCerrar(nov, { anio: 2026, mes: 9 }, dic) ?? "", /primero hay que cerrar octubre de 2026/);
});

test("el mes que toca cerrar", () => {
    // Nunca se cerró nada: el primero con movimientos, si ya terminó
    assert.deepEqual(proximoACerrar(null, dic, oct), oct);
    assert.equal(proximoACerrar(null, dic, dic), null);
    assert.equal(proximoACerrar(null, dic, null), null);
    // Con octubre cerrado toca noviembre; con noviembre cerrado no toca nada hasta enero
    assert.deepEqual(proximoACerrar(oct, dic, oct), nov);
    assert.equal(proximoACerrar(nov, dic, oct), null);
    assert.deepEqual(proximoACerrar(nov, ene27, oct), dic);
});
