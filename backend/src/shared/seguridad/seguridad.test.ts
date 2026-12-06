/**
 * Casos de los códigos de dos pasos y de la política de contraseñas. Sin base ni servidor:
 *   npm test          (desde backend/)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    aBase32, deBase32, codigoDelPaso, pasoDe, verificarCodigo, urlParaLaApp, generarSecreto,
    generarCodigoDeRecuperacion, huellaDeCodigo, normalizarCodigoDeRecuperacion,
} from "./totp";
import { problemaDePassword } from "./password";

// El secreto de los ejemplos del estándar (RFC 6238, apéndice B): "12345678901234567890"
const SECRETO = aBase32(Buffer.from("12345678901234567890"));

test("base32: ida y vuelta, y como lo tipea una persona", () => {
    assert.equal(SECRETO, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    assert.equal(deBase32(SECRETO).toString(), "12345678901234567890");
    assert.equal(deBase32("gezd gnbv-gy3t qojq gezd gnbv gy3t qojq").toString(), "12345678901234567890");
    const azar = Buffer.from([0, 255, 17, 34, 51, 68, 85]);
    assert.deepEqual(deBase32(aBase32(azar)), azar);
});

test("los códigos coinciden con los ejemplos del estándar (RFC 6238)", () => {
    // Los ejemplos del RFC son de 8 dígitos: los seis de la app son los últimos seis
    assert.equal(codigoDelPaso(SECRETO, pasoDe(59_000)), "287082");
    assert.equal(codigoDelPaso(SECRETO, pasoDe(1_111_111_109_000)), "081804");
    assert.equal(codigoDelPaso(SECRETO, pasoDe(1_234_567_890_000)), "005924");
    assert.equal(codigoDelPaso(SECRETO, pasoDe(2_000_000_000_000)), "279037");
});

test("se acepta el código de ahora, el anterior y el siguiente; no uno más viejo", () => {
    const ahora = 1_234_567_890_000;
    const paso = pasoDe(ahora);
    assert.equal(verificarCodigo(SECRETO, "005924", ahora), paso);
    assert.equal(verificarCodigo(SECRETO, "005 924", ahora), paso);
    assert.equal(verificarCodigo(SECRETO, codigoDelPaso(SECRETO, paso - 1), ahora), paso - 1);
    assert.equal(verificarCodigo(SECRETO, codigoDelPaso(SECRETO, paso + 1), ahora), paso + 1);
    assert.equal(verificarCodigo(SECRETO, codigoDelPaso(SECRETO, paso - 2), ahora), null);
    assert.equal(verificarCodigo(SECRETO, "000000", ahora), null);
    assert.equal(verificarCodigo(SECRETO, "12345", ahora), null);
    assert.equal(verificarCodigo(SECRETO, "abcdef", ahora), null);
});

test("un código ya usado no sirve otra vez", () => {
    const ahora = 1_234_567_890_000;
    const paso = pasoDe(ahora);
    assert.equal(verificarCodigo(SECRETO, "005924", ahora, paso), null);
    assert.equal(verificarCodigo(SECRETO, "005924", ahora, paso - 1), paso);
});

test("el secreto nuevo tiene 160 bits y el enlace para la app lleva lo que hace falta", () => {
    const secreto = generarSecreto();
    assert.equal(secreto.length, 32);
    assert.equal(deBase32(secreto).length, 20);
    const url = urlParaLaApp(secreto, "tesoreria@club.com", "Argentinos del Sud");
    assert.ok(url.startsWith("otpauth://totp/Argentinos%20del%20Sud%3Atesoreria%40club.com?"));
    assert.ok(url.includes(`secret=${secreto}`) && url.includes("issuer=Argentinos%20del%20Sud") && url.includes("digits=6") && url.includes("period=30"));
});

test("códigos de recuperación: formato legible y misma huella con o sin guiones", () => {
    const codigo = generarCodigoDeRecuperacion();
    assert.match(codigo, /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{2}$/);
    assert.equal(huellaDeCodigo(codigo), huellaDeCodigo(codigo.toLowerCase().replace(/-/g, " ")));
    assert.equal(normalizarCodigoDeRecuperacion(" k7qf-2mxa-5d "), "K7QF2MXA5D");
    assert.notEqual(generarCodigoDeRecuperacion(), codigo);
});

test("contraseñas: mínimo 10, y se rechazan las obvias", () => {
    assert.equal(problemaDePassword("arbol-verde-27"), null);
    assert.equal(problemaDePassword("micasaquedaenelsur"), null);
    assert.match(problemaDePassword("corta123") ?? "", /al menos 10/);
    assert.match(problemaDePassword("1234567890") ?? "", /más usadas/);
    assert.match(problemaDePassword("Password12") ?? "", /más usadas/);
    assert.match(problemaDePassword("aaaaaaaaaaaa") ?? "", /fácil de adivinar/);
    assert.match(problemaDePassword("tesoreria2026", { email: "tesoreria@club.com" }) ?? "", /tu email/);
    assert.equal(problemaDePassword("tesoreria2026", { email: "ana@club.com" }), null);
    assert.match(problemaDePassword("x".repeat(101)) ?? "", /más de 100/);
});
