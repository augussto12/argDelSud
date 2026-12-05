/**
 * Casos de la imputación de un cobro. No necesita base de datos ni servidor:
 *   npm test          (desde backend/)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { imputar, ordenarParaImputar, repartirEnMedios, type CuotaPendiente } from "./imputacion";

const cuota = (id: number, mes: number, concepto: string, saldo: number, anio = 2026): CuotaPendiente => ({ id, anio, mes, concepto, saldo });

// Una familia de dos hermanos que debe octubre y noviembre
const DEUDA = [
    cuota(4, 11, "actividad", 35000),
    cuota(3, 11, "social", 10000),
    cuota(2, 10, "actividad", 17500),
    cuota(1, 10, "social", 10000),
];

test("se paga de la más vieja a la más nueva y, dentro del mes, primero la social", () => {
    assert.deepEqual(ordenarParaImputar(DEUDA).map((c) => c.id), [1, 2, 3, 4]);
    // Diciembre del año anterior va antes que enero
    assert.deepEqual(ordenarParaImputar([cuota(1, 1, "social", 1, 2027), cuota(2, 12, "actividad", 1, 2026)]).map((c) => c.id), [2, 1]);
});

test("si alcanza para todo, cancela todas y no sobra nada", () => {
    const r = imputar(DEUDA, 72500);
    assert.deepEqual(r.imputaciones, [
        { cuotaId: 1, monto: 10000, cancela: true },
        { cuotaId: 2, monto: 17500, cancela: true },
        { cuotaId: 3, monto: 10000, cancela: true },
        { cuotaId: 4, monto: 35000, cancela: true },
    ]);
    assert.equal(r.sobrante, 0);
});

test("si no alcanza, la última queda con un pago parcial y las siguientes sin tocar", () => {
    const r = imputar(DEUDA, 30000);
    assert.deepEqual(r.imputaciones, [
        { cuotaId: 1, monto: 10000, cancela: true },
        { cuotaId: 2, monto: 17500, cancela: true },
        { cuotaId: 3, monto: 2500, cancela: false },
    ]);
    assert.equal(r.sobrante, 0);
});

test("si sobra, el sobrante es saldo a favor", () => {
    const r = imputar([cuota(1, 11, "actividad", 45000)], 50000);
    assert.deepEqual(r.imputaciones, [{ cuotaId: 1, monto: 45000, cancela: true }]);
    assert.equal(r.sobrante, 5000);
});

test("sin deuda, todo lo entregado queda a cuenta", () => {
    const r = imputar([], 20000);
    assert.deepEqual(r.imputaciones, []);
    assert.equal(r.sobrante, 20000);
});

test("no hay errores de centavos", () => {
    const r = imputar([cuota(1, 11, "social", 0.1), cuota(2, 11, "actividad", 0.2)], 0.3);
    assert.deepEqual(r.imputaciones.map((i) => i.monto), [0.1, 0.2]);
    assert.equal(r.sobrante, 0);
});

test("un solo medio: cada cuota es un pago de ese medio", () => {
    const { imputaciones } = imputar(DEUDA, 72500);
    const r = repartirEnMedios(imputaciones, [{ medio: "efectivo", monto: 72500 }]);
    assert.deepEqual(r.partes.map((p) => [p.cuotaId, p.medio, p.monto]), [[1, 0, 10000], [2, 0, 17500], [3, 0, 10000], [4, 0, 35000]]);
    assert.deepEqual(r.sobrantes, []);
});

test("dos medios: la cuota que cae en el medio se parte en dos pagos", () => {
    const { imputaciones } = imputar(DEUDA, 72500);
    const r = repartirEnMedios(imputaciones, [{ medio: "efectivo", monto: 20000 }, { medio: "transferencia", monto: 52500 }]);
    assert.deepEqual(r.partes.map((p) => [p.cuotaId, p.medio, p.monto]), [
        [1, 0, 10000],
        [2, 0, 10000], [2, 1, 7500],
        [3, 1, 10000],
        [4, 1, 35000],
    ]);
    assert.deepEqual(r.sobrantes, []);
});

test("lo que sobra queda en el último medio", () => {
    const { imputaciones } = imputar([cuota(1, 11, "actividad", 45000)], 50000);
    const r = repartirEnMedios(imputaciones, [{ medio: "efectivo", monto: 20000 }, { medio: "transferencia", monto: 30000 }]);
    assert.deepEqual(r.partes.map((p) => [p.cuotaId, p.medio, p.monto]), [[1, 0, 20000], [1, 1, 25000]]);
    assert.deepEqual(r.sobrantes, [{ medio: 1, monto: 5000 }]);
});

test("la suma de las partes y los sobrantes es siempre lo entregado", () => {
    const medios = [{ medio: "efectivo", monto: 33333.33 }, { medio: "debito", monto: 12345.67 }, { medio: "transferencia", monto: 40000 }];
    const total = 33333.33 + 12345.67 + 40000;
    const { imputaciones, sobrante } = imputar(DEUDA, total);
    const r = repartirEnMedios(imputaciones, medios);
    const centavos = (n: number) => Math.round(n * 100);
    const repartido = r.partes.reduce((s, p) => s + centavos(p.monto), 0) + r.sobrantes.reduce((s, x) => s + centavos(x.monto), 0);
    assert.equal(repartido, centavos(total));
    assert.equal(r.sobrantes.reduce((s, x) => s + centavos(x.monto), 0), centavos(sobrante));
});
