import { test } from "node:test";
import assert from "node:assert/strict";
import { claveDeFamilia, estaVacia, leerDni, leerFecha, leerFila, leerMonto, marcarRepetidas } from "./filas";

const HOY = "2026-12-06";
const fila = (datos: Record<string, unknown>, n = 2) =>
    leerFila({ apellido: "Gómez", nombre: "Santino", documento: "50.123.456", nacimiento: "15/03/2014", ...datos }, n, HOY);

test("documentos: con puntos, como número de Excel, y los que no lo son", () => {
    assert.equal(leerDni("50.123.456"), "50123456");
    assert.equal(leerDni(50123456), "50123456");
    assert.equal(leerDni(" 5 012 345 "), "5012345");
    assert.equal(leerDni("123"), null);
    assert.equal(leerDni("no tiene"), null);
    assert.equal(leerDni(""), null);
});

test("fechas: día/mes/año, con guiones, año corto y lo que manda Excel", () => {
    assert.equal(leerFecha("15/03/2014", HOY), "2014-03-15");
    assert.equal(leerFecha("5-3-2014", HOY), "2014-03-05");
    assert.equal(leerFecha("15.03.14", HOY), "2014-03-15");
    assert.equal(leerFecha("15/03/85", HOY), "1985-03-15");
    assert.equal(leerFecha("2014-03-15T00:00:00.000Z", HOY), "2014-03-15");
    assert.equal(leerFecha("31/02/2014", HOY), null);
    assert.equal(leerFecha("marzo de 2014", HOY), null);
    assert.equal(leerFecha("", HOY), null);
});

test("montos: con separador de miles, coma decimal, signo de pesos o número de Excel", () => {
    assert.equal(leerMonto("12.500"), 12500);
    assert.equal(leerMonto("12.500,50"), 12500.5);
    assert.equal(leerMonto("$ 12.500"), 12500);
    assert.equal(leerMonto("12500.5"), 12500.5);
    assert.equal(leerMonto("1.234.567"), 1234567);
    assert.equal(leerMonto(8000), 8000);
    assert.equal(leerMonto("debe dos meses"), null);
    assert.equal(leerMonto(""), null);
});

test("una fila completa se lee limpia", () => {
    const f = fila({ actividad: "Fútbol · Liga 2014; Vóley Mixto", responsable: "Laura Gómez", documento_responsable: "28.111.222", telefono_responsable: "223 15 600-1234", mail_responsable: " Laura@Mail.com ", saldo_anterior: "24.000" });
    assert.deepEqual(f.errores, []);
    assert.deepEqual(f.avisos, []);
    assert.equal(f.dni, "50123456");
    assert.equal(f.nacimiento, "2014-03-15");
    assert.deepEqual(f.actividades, ["Fútbol · Liga 2014", "Vóley Mixto"]);
    assert.equal(f.dniResponsable, "28111222");
    assert.equal(f.telefonoResponsable, "223156001234");
    assert.equal(f.mailResponsable, "laura@mail.com");
    assert.equal(f.saldo, 24000);
});

test("sin documento se carga igual, con un aviso", () => {
    const f = fila({ documento: "" });
    assert.deepEqual(f.errores, []);
    assert.equal(f.dni, null);
    assert.match(f.avisos.join(" "), /Falta el documento/);
});

test("lo que frena una fila: sin nombre, documento o fecha mal escritos, saldo que no es número", () => {
    assert.match(fila({ nombre: "" }).errores.join(" "), /Falta el nombre/);
    assert.match(fila({ documento: "12ab" }).errores.join(" "), /no parece un DNI/);
    assert.match(fila({ nacimiento: "" }).errores.join(" "), /Falta la fecha de nacimiento/);
    assert.match(fila({ nacimiento: "ayer" }).errores.join(" "), /no se entiende/);
    assert.match(fila({ nacimiento: "15/03/2030" }).errores.join(" "), /futuro/);
    assert.match(fila({ saldo_anterior: "mucho" }).errores.join(" "), /no es un número/);
    assert.match(fila({ saldo_anterior: -100 }).errores.join(" "), /negativo/);
});

test("datos del responsable mal escritos no frenan la fila: se avisa y no se guardan", () => {
    const f = fila({ documento_responsable: "x", telefono_responsable: "12", mail_responsable: "sin arroba" });
    assert.deepEqual(f.errores, []);
    assert.equal(f.dniResponsable, null);
    assert.equal(f.telefonoResponsable, null);
    assert.equal(f.mailResponsable, null);
    assert.equal(f.avisos.length, 3);
});

test("filas vacías y documentos repetidos en la planilla", () => {
    assert.equal(estaVacia({ apellido: "  ", nombre: null }), true);
    assert.equal(estaVacia({ apellido: "Gómez" }), false);
    const filas = [fila({}, 2), fila({ nombre: "Otro" }, 3), fila({ documento: "", nombre: "Mora" }, 4), fila({ documento: "", nombre: "MORA" }, 5)];
    marcarRepetidas(filas);
    assert.deepEqual(filas[0].errores, []);
    assert.match(filas[1].errores.join(" "), /ya está en la fila 2/);
    assert.deepEqual(filas[2].errores, []);
    assert.match(filas[3].errores.join(" "), /ya está en la fila 4/);
});

test("familias: por documento del responsable; si no, por teléfono y apellido; si no, cada uno la suya", () => {
    const a = fila({ documento_responsable: "28111222", telefono_responsable: "2236001234" }, 2);
    const b = fila({ nombre: "Mora", documento: "51000111", documento_responsable: "28.111.222" }, 3);
    assert.equal(claveDeFamilia(a), claveDeFamilia(b));
    const c = fila({ telefono_responsable: "0223 600-1234" }, 4);
    const d = fila({ nombre: "Mora", documento: "51000112", telefono_responsable: "5492236001234" }, 5);
    assert.equal(claveDeFamilia(c), claveDeFamilia(d));
    // Mismo teléfono y otro apellido: no se juntan solas
    const e = leerFila({ apellido: "Pérez", nombre: "Lola", nacimiento: "1/1/2015", telefono_responsable: "2236001234" }, 6, HOY);
    assert.notEqual(claveDeFamilia(c), claveDeFamilia(e));
    assert.notEqual(claveDeFamilia(fila({}, 7)), claveDeFamilia(fila({}, 8)));
});
