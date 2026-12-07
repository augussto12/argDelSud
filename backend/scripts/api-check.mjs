// Chequeo de regresión de la API: ~360 pruebas sobre auth, permisos, alumnos, familias, grupos,
// disciplinas, precios, cuotas, cobros con recibo, descuentos y becas, asistencia, usuarios, métricas, vista
// del profesor, portal del socio, tesorería y roles configurables.
// (El cálculo de las cuotas y la imputación de un cobro tienen además sus pruebas sin base de datos: `npm test`.)
//
// ⚠️  CREA Y DESACTIVA DATOS DE PRUEBA (alumnos "Prueba", un taller "Taller Probe", un usuario
//     probe…@test.com), genera las cuotas del mes en curso y, mientras corre, cambia la
//     configuración de cuotas, la cuota social y el porcentaje de las reglas de descuento (al
//     terminar los deja como estaban). Correrlo SOLO contra una base de pruebas, nunca contra
//     la del club.
//
// Contraseña del admin: en una base recién creada es admin123, que el sistema obliga a cambiar por
// ser corta. La prueba la cambia por la de API_CHECK_ADMIN_PASSWORD (o la que trae por defecto) y
// las corridas siguientes entran con esa.
// El backend de pruebas se levanta con LOGIN_INTENTOS_POR_IP=1000: las pruebas fallan el ingreso a
// propósito más veces que las que el sistema le tolera a una misma dirección.
//
// Uso (con el backend levantado y el admin por defecto admin@argdelsud.com):
//   node scripts/api-check.mjs                          → http://localhost:3000/api
//   node scripts/api-check.mjs http://localhost:8092/api
//
// Sale con código 1 si alguna prueba falla.
import { createHmac } from 'node:crypto';

const BASE = process.argv[2] || 'http://localhost:3000/api';
const results = [];
let token = '';

async function call(method, path, body, tk = token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: `Bearer ${tk}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  const text = await res.text();
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 120) }; }
  return { status: res.status, json };
}

function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  → ' + detail : ''}`);
}

// Contraseñas: la que carga un administrador es provisoria, y el usuario elige la suya en el primer
// ingreso. El admin de una base recién creada (admin123) también tiene que cambiarla: queda esta.
const CLAVE_ADMIN = process.env.API_CHECK_ADMIN_PASSWORD || 'clave-de-pruebas-2026';
const PROVISORIA = 'provisoria-probe-1';
const PROVISORIA_PORTAL = 'portal-probe-01';
const claves = new Map();

/** Entra como lo haría una persona: si la contraseña es provisoria, elige la definitiva y sigue. */
async function entrar(email, provisoria = PROVISORIA) {
  const actual = claves.get(email.toLowerCase()) ?? provisoria;
  let r = await call('POST', '/auth/login', { email, password: actual }, '');
  if (r.status === 200 && r.json.user?.debeCambiarPassword) {
    const nueva = `${provisoria}-definitiva`;
    const c = await call('POST', '/auth/cambiar-password', { actual, nueva }, r.json.token);
    if (c.status === 200) { claves.set(email.toLowerCase(), nueva); r = { status: 200, json: { ...c.json, cambioObligado: true } }; }
  }
  return r;
}

/** El código de seis dígitos de la app de dos pasos (TOTP, RFC 6238), para un intervalo de 30 segundos. */
function codigoDeLaApp(secreto, paso) {
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, valor = 0; const bytes = [];
  for (const letra of secreto) { valor = (valor << 5) | B32.indexOf(letra); bits += 5; if (bits >= 8) { bytes.push((valor >>> (bits - 8)) & 255); bits -= 8; } }
  const contador = Buffer.alloc(8); contador.writeBigUInt64BE(BigInt(paso));
  const h = createHmac('sha1', Buffer.from(bytes)).update(contador).digest();
  const d = h[h.length - 1] & 15;
  const n = ((h[d] & 127) << 24) | (h[d + 1] << 16) | (h[d + 2] << 8) | h[d + 3];
  return String(n % 1e6).padStart(6, '0');
}
const pasoActual = () => Math.floor(Date.now() / 30000);
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

const now = new Date();
const mes = now.getMonth() + 1;
const anio = now.getFullYear();
const uniq = String(Date.now()).slice(-7);

// ─── Auth ───
let r = await call('GET', '/health');
check('health responde 200', r.status === 200, `status ${r.status}`);

r = await call('POST', '/auth/login', { email: 'admin@argdelsud.com', password: CLAVE_ADMIN }, '');
if (r.status === 401) {
  // Base recién creada: el admin todavía tiene la contraseña inicial, que es más corta que el mínimo
  r = await call('POST', '/auth/login', { email: 'admin@argdelsud.com', password: 'admin123' }, '');
  if (r.status === 200) {
    check('con la contraseña inicial (corta) el sistema obliga a cambiarla', r.json.user?.debeCambiarPassword === true, `debeCambiar=${r.json.user?.debeCambiarPassword}`);
    const frenado = await call('GET', '/alumnos', undefined, r.json.token);
    check('y mientras tanto no deja usar nada más (403 con el motivo)', frenado.status === 403 && frenado.json.codigo === 'cambiar_password', `status ${frenado.status}`);
    r = await call('POST', '/auth/cambiar-password', { actual: 'admin123', nueva: CLAVE_ADMIN }, r.json.token);
  }
}
check('login admin', r.status === 200 && !!r.json.token && r.json.user?.debeCambiarPassword === false, `status ${r.status} ${r.json.message || ''}`);
token = r.json.token;
claves.set('admin@argdelsud.com', CLAVE_ADMIN);

// En una base recién creada los roles que manejan plata exigen la verificación en dos pasos. El
// admin los activa, se comprueba qué roles nacieron obligados y se les quita la exigencia, para
// que el resto de la prueba entre solo con contraseña (los dos pasos se prueban más abajo).
if (r.json.user?.debeActivar2fa) {
  const frenado = await call('GET', '/alumnos');
  check('en una base nueva, quien maneja plata tiene que activar los dos pasos (403 activar_2fa)', frenado.status === 403 && frenado.json.codigo === 'activar_2fa', `status ${frenado.status} codigo=${frenado.json.codigo}`);
  const secretoAdmin = (await call('POST', '/auth/2fa/iniciar', {})).json.data?.secreto;
  r = await call('POST', '/auth/2fa/activar', { codigo: codigoDeLaApp(secretoAdmin, pasoActual()) });
  check('el admin los activa y ya puede trabajar', r.status === 200 && r.json.user?.debeActivar2fa === false, `status ${r.status} ${r.json.message || ''}`);
  const rolesDeEntrada = (await call('GET', '/roles')).json.data || [];
  const obligados = rolesDeEntrada.filter((x) => x.exige_2fa).map((x) => x.nombre).sort();
  check('nacen obligados la administración general, la administración y tesorería; profesores y familias no',
    JSON.stringify(obligados) === JSON.stringify(['Tesorería', 'admin', 'superadmin']), `obligados=${obligados}`);
  for (const rol of rolesDeEntrada.filter((x) => x.exige_2fa)) await call('PUT', `/roles/${rol.id}`, { exige_2fa: false });
  r = await call('POST', '/auth/2fa/desactivar', { password: CLAVE_ADMIN });
  check('cuando el rol deja de exigirlos, el admin los puede desactivar', r.status === 200, `status ${r.status} ${r.json.message || ''}`);
}

r = await call('POST', '/auth/login', { email: 'Admin@ArgDelSud.com', password: CLAVE_ADMIN }, '');
check('login no distingue mayúsculas en el email', r.status === 200, `status ${r.status}`);

r = await call('GET', '/alumnos', undefined, 'token.invalido.x');
check('token inválido devuelve 401 (no 403)', r.status === 401, `status ${r.status}`);

r = await call('GET', '/alumnos', undefined, '');
check('sin token devuelve 401', r.status === 401, `status ${r.status}`);

let rateOk = true;
for (let i = 0; i < 30; i++) { const x = await call('GET', '/auth/me'); if (x.status === 429) { rateOk = false; break; } }
check('30 refrescos de sesión seguidos no disparan rate limit', rateOk);

// ─── Errores y rutas ───
r = await call('GET', '/ruta-que-no-existe');
check('ruta inexistente devuelve 404 JSON', r.status === 404 && r.json.ok === false, `status ${r.status} ${JSON.stringify(r.json).slice(0, 60)}`);

r = await call('GET', '/alumnos/abc');
check('ID inválido devuelve 400 (no 500)', r.status === 400, `status ${r.status}`);

r = await call('GET', '/cuotas/pagos');
check('GET /cuotas/pagos funciona (orden de rutas)', r.status === 200 && Array.isArray(r.json.data), `status ${r.status}`);

r = await call('GET', '/cuotas?mes=abc');
check('filtro numérico inválido no rompe (no 500)', r.status !== 500, `status ${r.status}`);

r = await call('GET', '/auditoria?limit=abc&page=xyz');
check('auditoría con paginación inválida no rompe', r.status === 200, `status ${r.status}`);

// ─── Preparación: reglas de cuotas conocidas ───
// Las pruebas no pueden depender de cómo esté configurada la base: se fijan las opciones y se
// deja la cuota social en $0. Al final se restaura todo (ver "Limpieza").
const mm = String(mes).padStart(2, '0');
const cfgOriginal = (await call('GET', '/cuotas/configuracion')).json.data;
const CFG_PRUEBA = {
  generacion_automatica: false, dia_vencimiento: 28, combinacion: 'mayor', redondeo: 1,
  hermano_paga_completo: 'mayor_cuota', social_por: 'socio', mostrar_social_familias: false,
  alta_dia_corte: null, alta_porcentaje: 100,
};
r = await call('PUT', '/cuotas/configuracion', CFG_PRUEBA);
check('guardar la configuración de cuotas', r.status === 200 && r.json.data.generacion_automatica === false && r.json.data.dia_vencimiento === 28, `status ${r.status} ${r.json.message || ''}`);
r = await call('PUT', '/cuotas/configuracion', { dia_vencimiento: 31 });
check('un día de vencimiento que no existe todos los meses se rechaza', r.status === 400, `status ${r.status}`);
const preciosDePrueba = [];
r = await call('POST', '/precios', { concepto: 'social', monto: 0, vigente_desde: `${anio}-${mm}` });
check('cargar el precio de la cuota social', r.status === 201, `status ${r.status} ${r.json.message || ''}`);
if (r.json.data?.id) preciosDePrueba.push(r.json.data.id);
const tiposDescuento = (await call('GET', '/descuentos/tipos')).json.data || [];
const tipoBeca = tiposDescuento.find(t => t.clase === 'beca' && t.activo);
const tipoHermano = tiposDescuento.find(t => t.clase === 'regla_hermano');
const tipoComision = tiposDescuento.find(t => t.clase === 'condicion' && t.nombre === 'Comisión directiva');
const reglaSegunda = tiposDescuento.find(t => t.clase === 'regla_segunda_actividad');
check('vienen cargados los tipos de descuento: las dos reglas, comisión directiva y beca',
  !!tipoBeca && !!tipoHermano && !!tipoComision && !!reglaSegunda, `tipos=${tiposDescuento.map(t => t.nombre)}`);
// Las reglas, en los valores con los que vienen (al final se dejan como estaban)
if (tipoHermano) await call('PUT', `/descuentos/tipos/${tipoHermano.id}`, { porcentaje: 50, alcanza_social: false, activo: true, escalas: [] });
if (reglaSegunda) await call('PUT', `/descuentos/tipos/${reglaSegunda.id}`, { porcentaje: 0, alcanza_social: false, activo: true, escalas: [] });
check('comisión directiva nace al 100 % y alcanza también a la cuota social (sus hijos no pagan nada)',
  Number(tipoComision?.porcentaje) === 100 && tipoComision?.alcanza_social === true, `porcentaje=${tipoComision?.porcentaje} social=${tipoComision?.alcanza_social}`);
if (tipoComision) await call('PUT', `/descuentos/tipos/${tipoComision.id}`, { porcentaje: 100, alcanza_social: false, activo: true });

// ─── Alumnos ───
r = await call('POST', '/alumnos', { nombre: 'Prueba', apellido: 'Uno', dni: '9' + uniq, fecha_nacimiento: '2012-05-10' });
check('crear alumno', r.status === 201, `status ${r.status}`);
const alumnoA = r.json.data;
check('un alumno cargado sin elegir familia queda con una propia, con su apellido', alumnoA?.familia?.id > 0 && alumnoA.familia.nombre === 'Uno', `familia=${JSON.stringify(alumnoA?.familia)}`);
r = await call('POST', '/alumnos', { nombre: 'Prueba', apellido: 'Dos', dni: '8' + uniq, fecha_nacimiento: '2012-05-10' });
const alumnoB = r.json.data;

r = await call('PUT', `/alumnos/${alumnoB.id}`, { dni: alumnoA.dni });
check('editar alumno con DNI duplicado devuelve 409 (no 500)', r.status === 409, `status ${r.status} ${r.json.message}`);

r = await call('POST', '/alumnos', { nombre: 'Futuro', apellido: 'Test', dni: '7' + uniq, fecha_nacimiento: '2999-01-01' });
check('fecha de nacimiento futura se rechaza', r.status === 400, `status ${r.status}`);
if (r.status === 201) await call('DELETE', `/alumnos/${r.json.data.id}`);

r = await call('POST', '/alumnos', { nombre: 'Vacio', apellido: 'Tel', dni: '6' + uniq, fecha_nacimiento: '2012-05-10', telefono: '', nombre_tutor: '' });
check('campos opcionales vacíos se guardan como null', r.status === 201 && r.json.data.telefono === null && r.json.data.nombre_tutor === null, `tel=${JSON.stringify(r.json.data?.telefono)}`);
const alumnoC = r.json.data;

// ─── Profesores / Talleres ───
r = await call('POST', '/profesores', { nombre: 'Profe', apellido: 'Test', dni: '5' + uniq, email: '' });
check('crear profesor con email vacío', r.status === 201, `status ${r.status} ${JSON.stringify(r.json).slice(0, 100)}`);
const profe = r.json.data;

const tallerBase = { nombre: 'Taller Probe ' + uniq, categoria: 'Deportes', precio_mensual: 10000, cupo_maximo: 2, profesor_id: profe?.id, fecha_inicio: `${anio}-01-01`, fecha_fin: `${anio}-12-31` };

r = await call('POST', '/talleres', { ...tallerBase, dias: [{ dia_id: 1, hora_inicio: '18:00', hora_fin: '19:30' }, { dia_id: 1, hora_inicio: '10:00', hora_fin: '11:00' }] });
check('taller con día repetido devuelve 400 (no 500)', r.status === 400, `status ${r.status}`);

r = await call('POST', '/talleres', { ...tallerBase, dias: [{ dia_id: 1, hora_inicio: '19:00', hora_fin: '18:00' }] });
check('taller con hora fin <= inicio se rechaza', r.status === 400, `status ${r.status}`);
if (r.status === 201) await call('DELETE', `/talleres/${r.json.data.id}`);

r = await call('POST', '/talleres', { ...tallerBase, fecha_inicio: `${anio}-12-31`, fecha_fin: `${anio}-01-01`, dias: [{ dia_id: 2, hora_inicio: '18:00', hora_fin: '19:00' }] });
check('taller con fecha fin < inicio se rechaza', r.status === 400, `status ${r.status}`);
if (r.status === 201) await call('DELETE', `/talleres/${r.json.data.id}`);

r = await call('POST', '/talleres', { ...tallerBase, profesor_id: 999999, dias: [{ dia_id: 2, hora_inicio: '18:00', hora_fin: '19:00' }] });
check('taller con profesor inexistente devuelve 400/404 (no 500)', r.status === 400 || r.status === 404, `status ${r.status}`);

r = await call('POST', '/talleres', { ...tallerBase, dias: [{ dia_id: 1, hora_inicio: '18:00', hora_fin: '19:30' }] });
check('crear taller', r.status === 201, `status ${r.status} ${JSON.stringify(r.json).slice(0, 100)}`);
const taller = r.json.data;
const horaGuardada = taller?.tallerDias?.[0]?.hora_inicio?.slice(11, 16);
check('horario del taller se guarda sin corrimiento de zona horaria', horaGuardada === '18:00', `guardó ${horaGuardada}`);

r = await call('PUT', `/talleres/${taller.id}`, { dias: [] });
check('editar taller dejando 0 días se rechaza', r.status === 400, `status ${r.status}`);

// ─── Inscripciones ───
r = await call('POST', `/talleres/${taller.id}/inscribir`, { alumno_id: 999999 });
check('inscribir alumno inexistente devuelve 404 (no 500)', r.status === 404, `status ${r.status}`);

r = await call('POST', `/talleres/${taller.id}/inscribir`, { alumno_id: alumnoA.id });
check('inscribir alumno A', r.status === 201, `status ${r.status}`);
const inscA = r.json.data;
r = await call('POST', `/talleres/${taller.id}/inscribir`, { alumno_id: alumnoB.id });
check('inscribir alumno B', r.status === 201, `status ${r.status}`);
r = await call('POST', `/talleres/${taller.id}/inscribir`, { alumno_id: alumnoC.id });
check('cupo lleno devuelve 409', r.status === 409, `status ${r.status}`);

// ─── Cuotas ───
// Con la generación automática apagada, inscribir no genera nada: se generan al actualizar el mes.
// Alumno B se desactiva: no debería recibir cuotas nuevas
await call('DELETE', `/alumnos/${alumnoB.id}`);
r = await call('GET', `/cuotas?taller_id=${taller.id}&mes=${mes}&anio=${anio}`);
check('con la generación automática apagada, inscribir no genera cuotas', r.status === 200 && r.json.data.length === 0, `cuotas=${r.json.data?.length}`);
r = await call('POST', '/cuotas/mes/actualizar', { mes, anio });
check('actualizar el mes genera las cuotas que faltan', r.status === 201 && r.json.data.generadas >= 1 && typeof r.json.message === 'string', `status ${r.status} ${r.json.message}`);
r = await call('GET', `/cuotas?taller_id=${taller.id}&mes=${mes}&anio=${anio}`);
const cuotasTaller = r.json.data || [];
check('alumno desactivado no recibe cuota nueva', cuotasTaller.length === 1 && cuotasTaller[0].alumno.id === alumnoA.id, `cuotas generadas: ${cuotasTaller.length}`);
const cuotaA = cuotasTaller.find(c => c.alumno.id === alumnoA.id);
check('la cuota nace con el precio del grupo, su concepto, su descripción y su vencimiento',
  Number(cuotaA?.monto_final) === 10000 && cuotaA.concepto === 'actividad' && cuotaA.descripcion === tallerBase.nombre && /^\d{4}-\d{2}-\d{2}/.test(cuotaA.vencimiento || ''),
  `monto=${cuotaA?.monto_final} concepto=${cuotaA?.concepto} desc=${cuotaA?.descripcion} vence=${cuotaA?.vencimiento}`);

r = await call('POST', '/cuotas/mes/actualizar', {});
check('actualizar dos veces no duplica (y sin mes ni año es el mes en curso)', r.status === 201 && r.json.data.generadas === 0 && r.json.data.mes === mes, `generadas ${r.json.data?.generadas}`);
r = await call('POST', '/cuotas/mes/actualizar', { mes });
check('mes sin año se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/cuotas/mes/actualizar', { mes, anio: anio + 2 });
check('no se generan cuotas más allá del mes que viene', r.status === 400, `status ${r.status}`);
r = await call('GET', '/cuotas/mes');
check('el panel del mes informa lo esperado y lo cobrado', r.status === 200 && r.json.data.cuotas >= 1 && r.json.data.esperado >= 10000 && Array.isArray(r.json.data.por_concepto) && r.json.data.generacion_automatica === false,
  `status ${r.status} cuotas=${r.json.data?.cuotas}`);

// Beca con aplicar a cuota actual
const becaBase = { tipo_descuento_id: tipoBeca?.id, inscripcion_id: inscA.id, motivo: 'probe', fecha_inicio: `${anio}-01-01`, fecha_fin: `${anio}-12-31` };
r = await call('POST', '/descuentos', { ...becaBase, porcentaje: 50, aplicar_cuota_actual: true });
check('otorgar una beca', r.status === 201 && r.json.data.estado !== 'inactivo' && r.json.data.alumno?.id === alumnoA.id, `status ${r.status} ${r.json.message || ''}`);
const beca = r.json.data;
check('"aplicar a la cuota actual" realmente recalcula la cuota', r.json.cuotaActualizada === true, `cuotaActualizada=${r.json.cuotaActualizada}`);
r = await call('GET', `/cuotas/${cuotaA.id}`);
check('cuota quedó con 50% de descuento y la frase que lo explica', Number(r.json.data.monto_final) === 5000 && r.json.data.descuento_detalle === 'Beca 50 %' && r.json.data.tipoDescuento?.id === tipoBeca.id,
  `monto_final=${r.json.data.monto_final} detalle=${r.json.data.descuento_detalle}`);
r = await call('GET', `/familias/${alumnoA.familia.id}`);
check('la ficha de la familia muestra lo que debe', r.status === 200 && r.json.data.cuenta?.deuda === 5000 && r.json.data.cuenta.cuotasPendientes === 1 && r.json.data.cuenta.alDia === true && r.json.data.cuotas.length === 1 && r.json.data.cuotas[0].descuento_detalle === 'Beca 50 %',
  `status ${r.status} cuenta=${JSON.stringify(r.json.data?.cuenta)}`);

r = await call('POST', '/descuentos', { ...becaBase, porcentaje: 10, fecha_inicio: `${anio}-12-31`, fecha_fin: `${anio}-01-01` });
check('beca con fecha fin < inicio se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { ...becaBase, porcentaje: 10 });
check('la misma beca dos veces sobre la misma actividad se rechaza (409)', r.status === 409, `status ${r.status}`);

// Pagos
const saldoActual = Number((await call('GET', `/cuotas/${cuotaA.id}`)).json.data.monto_final);
r = await call('POST', '/cuotas/pagos', { cuota_id: cuotaA.id, monto_abonado: saldoActual + 5000, metodo_pago: 'efectivo' });
check('pago mayor al saldo se rechaza', r.status === 400, `status ${r.status} ${r.json.message || ''}`);
if (r.status === 201) await call('DELETE', `/cuotas/pagos/${r.json.data.id}`);

r = await call('POST', '/cuotas/pagos', { cuota_id: cuotaA.id, monto_abonado: 1000, metodo_pago: 'efectivo' });
check('pago parcial', r.status === 201, `status ${r.status}`);
const pagoParcial = r.json.data;

r = await call('PATCH', `/cuotas/${cuotaA.id}/anular`);
check('no se puede anular una cuota con pagos registrados', r.status === 400, `status ${r.status}`);
if (r.status === 200) console.log('   (cuota quedó anulada con plata cobrada)');

// Baja lógica: el pago se anula, no se borra
r = await call('PATCH', `/cuotas/pagos/${pagoParcial.id}/anular`);
check('anular pago', r.status === 200 && r.json.data?.anulado === true, `status ${r.status}`);
r = await call('GET', `/cuotas/${cuotaA.id}`);
const pagoGuardado = (r.json.data?.pagos || []).find(p => p.id === pagoParcial.id);
check('el pago anulado sigue existiendo en la base (baja lógica)', !!pagoGuardado && pagoGuardado.anulado === true && !!pagoGuardado.anulado_at, `encontrado=${!!pagoGuardado}`);
check('la cuota vuelve a pendiente al anular su pago', r.json.data?.estado === 'pendiente', `estado=${r.json.data?.estado}`);
r = await call('GET', `/cuotas/cuenta/${alumnoA.id}`);
const enCuenta = (r.json.data?.cuotas || []).find(c => c.id === cuotaA.id);
check('el pago anulado no cuenta en el saldo', Number(enCuenta?.abonado) === 0 && Number(enCuenta?.saldo) === Number(enCuenta?.monto_final), `abonado=${enCuenta?.abonado} saldo=${enCuenta?.saldo}`);
r = await call('PATCH', `/cuotas/pagos/${pagoParcial.id}/anular`);
check('anular dos veces el mismo pago se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/cuotas/pagos', { cuota_id: cuotaA.id, monto_abonado: saldoActual, metodo_pago: 'transferencia' });
check('con el pago anulado se puede cobrar el total de nuevo', r.status === 201 && r.json.cuotaPagada === true, `status ${r.status}`);
r = await call('GET', '/cuotas/pagos');
check('el listado de pagos no trae anulados por defecto', r.status === 200 && !(r.json.data || []).some(p => p.id === pagoParcial.id));

// Baja lógica de horarios: al cambiar los días de un taller, el día quitado deja de mostrarse
r = await call('PUT', `/talleres/${taller.id}`, { dias: [{ dia_id: 3, hora_inicio: '10:00', hora_fin: '11:00' }] });
check('editar días del taller: queda solo el nuevo', r.status === 200 && r.json.data.tallerDias.length === 1 && r.json.data.tallerDias[0].dia_id === 3, `dias=${JSON.stringify(r.json.data?.tallerDias?.map(d => d.dia_id))}`);
r = await call('PUT', `/talleres/${taller.id}`, { dias: [{ dia_id: 1, hora_inicio: '18:00', hora_fin: '19:30' }, { dia_id: 3, hora_inicio: '10:00', hora_fin: '11:00' }] });
check('volver a agregar un día quitado lo reactiva', r.status === 200 && r.json.data.tallerDias.length === 2, `dias=${JSON.stringify(r.json.data?.tallerDias?.map(d => d.dia_id))}`);

r = await call('GET', '/cuotas/deudores');
const negativos = (r.json.data || []).filter(d => d.mesesAtraso < 0);
check('deudores sin meses de atraso negativos', r.status === 200 && negativos.length === 0);

// ─── Familias ───
// La familia es el grupo que se cobra junto. Al cargar un socio se elige una o se arma en el momento.
const apellidoFam = 'Ñandú' + uniq;
const dniResp = '30' + uniq;
const telResp = '223' + uniq;
r = await call('POST', '/alumnos', {
  nombre: 'Santino', apellido: apellidoFam, dni: '3' + uniq, fecha_nacimiento: '2014-03-02',
  familia_nueva: { direccion: 'Av. Colón 1234', responsable: { nombre: 'Laura Probe', dni: dniResp, telefono: '223 ' + uniq.slice(0, 3) + '-' + uniq.slice(3), email: 'LAURA' + uniq + '@Test.com', parentesco: 'Madre' } },
});
const hijo1 = r.json.data;
check('crear alumno armando su familia en el mismo paso', r.status === 201 && hijo1?.familia?.nombre === apellidoFam, `status ${r.status} ${r.json.message || ''}`);
const famProbe = hijo1?.familia?.id;

r = await call('GET', `/familias/${famProbe}`);
const respLaura = r.json.data?.responsables?.[0];
check('la familia nace con su responsable titular, teléfono en dígitos y mail en minúsculas',
  r.status === 200 && r.json.data.responsables.length === 1 && respLaura.es_titular === true && respLaura.telefono === telResp && respLaura.email === 'laura' + uniq + '@test.com' && r.json.data.direccion === 'Av. Colón 1234',
  `resp=${JSON.stringify(respLaura)}`);

r = await call('GET', `/familias/sugerir?apellido=Otro&dni=${dniResp}`);
check('sugerencia por documento del responsable', r.status === 200 && r.json.data[0]?.id === famProbe && r.json.data[0].motivo === 'documento', `status ${r.status} ${JSON.stringify(r.json.data?.map(x => x.motivo))}`);
r = await call('GET', `/familias/sugerir?telefono=${encodeURIComponent('0223 15 ' + uniq)}`);
check('sugerencia por teléfono, aunque venga con 0 y 15', r.status === 200 && r.json.data[0]?.id === famProbe && r.json.data[0].motivo === 'telefono', `status ${r.status} ${JSON.stringify(r.json.data?.map(x => x.motivo))}`);
r = await call('GET', `/familias/sugerir?apellido=${encodeURIComponent('nandu' + uniq)}`);
check('sugerencia por apellido, sin distinguir acentos ni mayúsculas', r.status === 200 && r.json.data.length === 1 && r.json.data[0].id === famProbe && r.json.data[0].motivo === 'apellido' && r.json.data[0].socios.length === 1, `status ${r.status} n=${r.json.data?.length}`);
r = await call('GET', `/familias/sugerir?apellido=${encodeURIComponent(apellidoFam)}&direccion=${encodeURIComponent('av. colon 1234')}`);
check('apellido con el mismo domicilio pesa más que el apellido solo', r.status === 200 && r.json.data[0]?.motivo === 'domicilio', `motivo=${r.json.data?.[0]?.motivo}`);
r = await call('GET', '/familias/sugerir?apellido=ApellidoQueNoExiste' + uniq);
check('sin coincidencias no sugiere nada', r.status === 200 && r.json.data.length === 0, `n=${r.json.data?.length}`);

r = await call('POST', '/alumnos', { nombre: 'Felipe', apellido: apellidoFam, dni: '2' + uniq, fecha_nacimiento: '2016-08-20', familia_id: famProbe });
const hijo2 = r.json.data;
check('cargar un hermano eligiendo la familia', r.status === 201 && hijo2?.familia?.id === famProbe, `status ${r.status} ${r.json.message || ''}`);
r = await call('GET', `/familias?search=${encodeURIComponent(apellidoFam)}`);
const famListada = (r.json.data || []).find(x => x.id === famProbe);
check('el listado muestra a la familia con sus dos socios, su responsable y su cuenta', r.status === 200 && famListada?.socios.length === 2 && famListada.responsables.length === 1 && famListada.cuenta?.alDia === true && famListada.tieneAccesoPortal === false, `socios=${famListada?.socios?.length}`);
r = await call('GET', `/familias?search=${dniResp}`);
check('la familia se encuentra por el documento del responsable', r.status === 200 && (r.json.data || []).some(x => x.id === famProbe), `n=${r.json.data?.length}`);

r = await call('POST', '/alumnos', { nombre: 'Doble', apellido: 'Familia', dni: '1' + uniq, fecha_nacimiento: '2015-01-01', familia_id: famProbe, familia_nueva: { direccion: 'x' } });
check('elegir una familia y cargar otra a la vez se rechaza (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/alumnos', { nombre: 'Sin', apellido: 'Familia', dni: '1' + uniq, fecha_nacimiento: '2015-01-01', familia_id: 999999 });
check('una familia que no existe se rechaza (400, no 500)', r.status === 400, `status ${r.status}`);

r = await call('POST', '/alumnos', { nombre: 'Adulto', apellido: 'Solo' + uniq, dni: '1' + uniq, fecha_nacimiento: '1985-06-15', telefono: '2235550000' });
const adulto = r.json.data;
r = await call('GET', `/familias/${adulto?.familia?.id}`);
check('un adulto que viene solo es una familia de uno y su propio responsable', r.status === 200 && r.json.data.socios.length === 1 && r.json.data.responsables.length === 1 && r.json.data.responsables[0].dni === '1' + uniq && r.json.data.responsables[0].es_titular === true, `resp=${JSON.stringify(r.json.data?.responsables)}`);
const famAdulto = adulto?.familia?.id;

// Responsables: siempre hay un titular, y uno solo
r = await call('POST', `/familias/${famProbe}/responsables`, { nombre: 'Pedro Probe', telefono: '2234440000', parentesco: 'Padre', es_titular: true });
const respPedro = r.json.data;
check('agregar un segundo responsable y marcarlo titular', r.status === 201 && respPedro?.es_titular === true, `status ${r.status} ${r.json.message || ''}`);
r = await call('GET', `/familias/${famProbe}`);
check('el titular anterior deja de serlo: queda uno solo', r.json.data.responsables.filter(x => x.es_titular).length === 1 && r.json.data.responsables.find(x => x.id === respLaura.id).es_titular === false);
r = await call('PUT', `/familias/${famProbe}/responsables/${respPedro.id}`, { activo: false });
check('dar de baja al titular (baja lógica)', r.status === 200 && r.json.data.activo === false && r.json.data.es_titular === false, `status ${r.status}`);
r = await call('GET', `/familias/${famProbe}`);
check('al darlo de baja, el otro responsable pasa a ser el titular', r.json.data.responsables.find(x => x.id === respLaura.id).es_titular === true && r.json.data.responsables.some(x => x.id === respPedro.id && x.activo === false));
r = await call('POST', `/familias/${famProbe}/responsables`, { nombre: 'X' });
check('un responsable sin nombre válido se rechaza (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/familias/${famAdulto}/responsables/${respLaura.id}`, { nombre: 'Otra familia' });
check('no se edita un responsable desde una familia que no es la suya (404)', r.status === 404, `status ${r.status}`);

// Cambiar a un socio de familia
r = await call('PUT', `/familias/${famProbe}`, { activo: false });
check('una familia con socios activos no se da de baja (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/alumnos/${hijo2.id}`, { familia_id: famAdulto });
check('pasar a un socio a otra familia', r.status === 200 && r.json.data.familia.id === famAdulto, `status ${r.status} ${r.json.message || ''}`);
r = await call('GET', `/familias/${famProbe}`);
check('la familia que dejó sigue activa mientras le quede alguien', r.json.data.activo === true && r.json.data.socios.length === 1);
r = await call('PUT', `/alumnos/${hijo1.id}`, { familia_id: famAdulto });
r = await call('GET', `/familias/${famProbe}`);
check('una familia que se queda sin socios se da de baja sola, sin borrarse', r.status === 200 && r.json.data.activo === false && r.json.data.socios.length === 0 && r.json.data.responsables.length === 2, `activo=${r.json.data?.activo}`);
r = await call('GET', `/familias/sugerir?dni=${dniResp}`);
check('una familia dada de baja se sigue sugiriendo, marcada (para no duplicarla si vuelve un hermano)', r.status === 200 && r.json.data[0]?.id === famProbe && r.json.data[0].activo === false, `n=${r.json.data?.length}`);
r = await call('PUT', `/alumnos/${hijo1.id}`, { familia_id: famProbe });
r = await call('GET', `/familias/${famProbe}`);
check('sumarle un socio a una familia dada de baja la reactiva', r.json.data.activo === true && r.json.data.socios.length === 1, `activo=${r.json.data?.activo}`);
await call('DELETE', `/alumnos/${hijo1.id}`);
r = await call('GET', `/familias/${famProbe}`);
check('al dar de baja a su último socio activo, la familia pasa a inactiva', r.json.data.activo === false && r.json.data.socios.length === 1 && r.json.data.socios[0].activo === false, `activo=${r.json.data?.activo}`);
r = await call('PUT', `/alumnos/${hijo1.id}`, { activo: true });
r = await call('GET', `/familias/${famProbe}`);
check('reactivar al socio reactiva a su familia', r.json.data.activo === true, `activo=${r.json.data?.activo}`);
r = await call('PUT', `/familias/${famProbe}`, { nombre: 'Probe ' + uniq, notas: 'renombrada por la prueba' });
check('renombrar una familia', r.status === 200 && r.json.data.nombre === 'Probe ' + uniq, `status ${r.status}`);
r = await call('POST', '/familias', { nombre: 'Suelta ' + uniq, responsables: [{ nombre: 'Uno Suelto' }, { nombre: 'Dos Suelto', es_titular: true }] });
const famSuelta = r.json.data;
r = await call('GET', `/familias/${famSuelta?.id}`);
check('crear una familia sola, con dos responsables y el titular elegido', r.status === 200 && r.json.data.responsables.length === 2 && r.json.data.responsables.find(x => x.es_titular)?.nombre === 'Dos Suelto', `status ${r.status}`);
r = await call('GET', '/familias/abc');
check('ID de familia inválido devuelve 400 (no 500)', r.status === 400, `status ${r.status}`);
r = await call('GET', '/familias/999999');
check('familia inexistente devuelve 404', r.status === 404, `status ${r.status}`);

for (const a of [hijo1, hijo2, adulto]) if (a?.id) await call('DELETE', `/alumnos/${a.id}`);
if (famSuelta?.id) await call('PUT', `/familias/${famSuelta.id}`, { activo: false });
if (famProbe) await call('PUT', `/familias/${famProbe}`, { activo: false });

// ─── Asistencia ───
const hoyAR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
r = await call('POST', '/asistencias', { taller_id: taller.id, fecha: hoyAR, asistencias: [{ alumno_id: alumnoA.id, presente: true }] });
check('registrar asistencia', r.status === 200, `status ${r.status}`);
r = await call('POST', '/asistencias', { taller_id: taller.id, fecha: hoyAR, asistencias: [{ alumno_id: 999999, presente: true }] });
check('asistencia de alumno no inscripto se rechaza (no 500)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/asistencias', { taller_id: taller.id, fecha: '2999-01-01', asistencias: [{ alumno_id: alumnoA.id, presente: true }] });
check('asistencia con fecha futura se rechaza', r.status === 400, `status ${r.status}`);
r = await call('GET', '/dashboard/stats');
check('dashboard cuenta la asistencia de hoy (hora Argentina)', r.status === 200 && r.json.data.asistencia_hoy >= 1, `asistencia_hoy=${r.json.data?.asistencia_hoy}`);

// ─── Usuarios ───
r = await call('GET', '/usuarios/roles');
const roles = r.json.data || [];
const rolProfe = roles.find(x => x.nombre === 'profesor');
const rolSuper = roles.find(x => x.nombre === 'superadmin');
const me = (await call('GET', '/auth/me')).json.user;

r = await call('PUT', `/usuarios/${me.id}`, { activo: false });
check('un superadmin no puede desactivarse a sí mismo vía edición', r.status === 400, `status ${r.status}`);
if (r.status === 200) { /* revertir para no quedar afuera */ }

r = await call('PUT', `/usuarios/${me.id}`, { rol_id: rolProfe.id });
check('un superadmin no puede quitarse su propio rol', r.status === 400, `status ${r.status}`);
if (r.status === 200) console.log('   (¡el admin se bajó el rol a profesor!)');

r = await call('POST', '/usuarios', { nombre: 'Profe Probe', email: `PROBE${uniq}@Test.com`, password: PROVISORIA, rol_id: rolProfe.id });
check('crear usuario profesor', r.status === 201, `status ${r.status}`);
const usrProfe = r.json.data;
check('email de usuario se normaliza a minúsculas', usrProfe?.email === `probe${uniq}@test.com`, `email=${usrProfe?.email}`);

r = await call('PUT', `/usuarios/${usrProfe.id}`, { rol_id: 999999 });
check('rol inexistente devuelve 400 (no 500)', r.status === 400, `status ${r.status}`);

r = await call('PUT', `/usuarios/${usrProfe.id}`, { email: 'admin@argdelsud.com' });
check('email duplicado al editar devuelve 409 (no 500)', r.status === 409, `status ${r.status}`);

// Rol profesor: permisos
r = await call('POST', '/auth/login', { email: `probe${uniq}@test.com`, password: PROVISORIA }, '');
check('la contraseña que cargó el administrador es provisoria: el primer ingreso obliga a cambiarla', r.status === 200 && r.json.user?.debeCambiarPassword === true, `status ${r.status} debeCambiar=${r.json.user?.debeCambiarPassword}`);
r = await entrar(`probe${uniq}@test.com`);
const tkProfe = r.json.token;
check('login del profesor', r.status === 200 && r.json.cambioObligado === true && r.json.user?.debeCambiarPassword === false, `status ${r.status}`);
r = await call('GET', '/cuotas', undefined, tkProfe);
check('profesor NO puede ver cuotas/tesorería', r.status === 403, `status ${r.status}`);
r = await call('GET', '/descuentos', undefined, tkProfe);
check('profesor NO puede ver descuentos ni becas', r.status === 403, `status ${r.status}`);
r = await call('GET', '/precios', undefined, tkProfe);
check('profesor NO puede ver la tabla de precios', r.status === 403, `status ${r.status}`);
r = await call('POST', '/actividades/disciplinas', { nombre: 'No debería ' + uniq }, tkProfe);
check('profesor NO puede crear disciplinas', r.status === 403, `status ${r.status}`);
r = await call('GET', '/talleres?activo=true', undefined, tkProfe);
check('profesor puede ver talleres', r.status === 200, `status ${r.status}`);

// ─── Vista del profesor ───
// Un usuario con rol profesor ES un profesor: queda con su ficha sin que nadie la vincule,
// y ve solo sus cursos y los alumnos inscriptos en ellos.
check('al crear un usuario con rol profesor se le crea su ficha', usrProfe?.profesor?.id > 0, `profesor=${JSON.stringify(usrProfe?.profesor)}`);
r = await call('GET', '/profesores?search=Probe');
check('ese profesor aparece en la pantalla Profesores, con su usuario', (r.json.data || []).some(p => p.id === usrProfe.profesor.id && p.usuario?.id === usrProfe.id), `status ${r.status}`);

// Todavía no dicta ningún taller: no ve nada de los demás
r = await call('GET', '/mis-cursos', undefined, tkProfe);
check('profesor sin cursos: Mis cursos responde vacío', r.status === 200 && r.json.data.cursos.length === 0 && r.json.data.profesor?.id === usrProfe.profesor.id, `status ${r.status}`);
r = await call('GET', '/talleres', undefined, tkProfe);
check('profesor NO ve talleres de otros profesores', r.status === 200 && r.json.data.length === 0, `ve ${r.json.data?.length}`);
r = await call('GET', '/alumnos', undefined, tkProfe);
check('profesor NO ve alumnos que no son suyos', r.status === 200 && r.json.data.length === 0, `ve ${r.json.data?.length}`);
r = await call('GET', `/talleres/${taller.id}`, undefined, tkProfe);
check('profesor NO abre un taller ajeno (404)', r.status === 404, `status ${r.status}`);
r = await call('GET', `/asistencias/taller/${taller.id}?fecha=${hoyAR}`, undefined, tkProfe);
check('profesor NO ve la lista de un taller ajeno (404)', r.status === 404, `status ${r.status}`);
r = await call('POST', '/asistencias', { taller_id: taller.id, fecha: hoyAR, asistencias: [{ alumno_id: alumnoA.id, presente: false }] }, tkProfe);
check('profesor NO puede pasar lista en un taller ajeno (404)', r.status === 404, `status ${r.status}`);
r = await call('GET', `/asistencias/alumno/${alumnoA.id}`, undefined, tkProfe);
check('profesor NO ve el historial de un alumno ajeno (404)', r.status === 404, `status ${r.status}`);
r = await call('GET', `/alumnos/${alumnoA.id}`, undefined, tkProfe);
check('profesor NO abre la ficha de un alumno ajeno (404)', r.status === 404, `status ${r.status}`);
r = await call('GET', '/profesores', undefined, tkProfe);
check('profesor NO ve el legajo de los demás profesores', r.status === 403, `status ${r.status}`);
r = await call('GET', '/familias', undefined, tkProfe);
check('quien ve solo sus grupos NO ve familias (403)', r.status === 403, `status ${r.status}`);
r = await call('GET', `/familias/${alumnoA.familia.id}`, undefined, tkProfe);
check('ni abre la ficha de una familia (403)', r.status === 403, `status ${r.status}`);

// Administración le asigna el taller: ahora es su curso
r = await call('PUT', `/talleres/${taller.id}`, { profesor_id: usrProfe.profesor.id });
check('asignarle un taller al profesor', r.status === 200, `status ${r.status} ${r.json.message || ''}`);
r = await call('GET', '/mis-cursos', undefined, tkProfe);
const miCurso = r.json.data?.cursos?.[0];
check('Mis cursos muestra el taller asignado con sus alumnos', r.status === 200 && r.json.data.cursos.length === 1 && miCurso.id === taller.id && miCurso.alumnos.length === 1 && miCurso.alumnos[0].id === alumnoA.id,
  `cursos=${r.json.data?.cursos?.length} alumnos=${miCurso?.alumnos?.length}`);
check('Mis cursos resume la última clase y la asistencia', miCurso?.ultimaClase?.fecha === hoyAR && miCurso?.ultimaClase?.presentes === 1 && miCurso?.alumnos?.[0]?.asistencia?.porcentaje === 100,
  JSON.stringify(miCurso?.ultimaClase));
r = await call('GET', '/talleres', undefined, tkProfe);
check('profesor ve solo su taller', r.status === 200 && r.json.data.length === 1 && r.json.data[0].id === taller.id, `ve ${r.json.data?.length}`);
r = await call('GET', '/alumnos', undefined, tkProfe);
check('profesor ve solo a sus alumnos', r.status === 200 && r.json.data.length === 1 && r.json.data[0].id === alumnoA.id, `ve ${JSON.stringify(r.json.data?.map(a => a.id))}`);
r = await call('GET', `/alumnos/${alumnoA.id}`, undefined, tkProfe);
check('profesor abre la ficha de su alumno, sin cuotas ni descuentos', r.status === 200 && r.json.data.inscripciones.length === 1 && !('cuotas' in r.json.data.inscripciones[0]) && !('descuentos' in r.json.data.inscripciones[0]), `status ${r.status}`);
r = await call('GET', `/alumnos/${alumnoC.id}`, undefined, tkProfe);
check('profesor sigue sin ver a un alumno de otro curso (404)', r.status === 404, `status ${r.status}`);
r = await call('POST', '/asistencias', { taller_id: taller.id, fecha: hoyAR, asistencias: [{ alumno_id: alumnoA.id, presente: true }] }, tkProfe);
check('profesor pasa lista en su curso', r.status === 200, `status ${r.status}`);
r = await call('GET', `/asistencias/alumno/${alumnoA.id}`, undefined, tkProfe);
check('profesor ve el historial de su alumno', r.status === 200 && r.json.data.length >= 1, `status ${r.status}`);
r = await call('POST', '/alumnos', { nombre: 'No', apellido: 'Permitido', dni: '4' + uniq, fecha_nacimiento: '2015-01-01' }, tkProfe);
check('profesor NO puede crear alumnos', r.status === 403, `status ${r.status}`);
r = await call('GET', '/mis-cursos');
check('Mis cursos es solo para el rol profesor', r.status === 403, `status ${r.status}`);

// Si la persona ya estaba cargada en Profesores con ese email, el usuario toma esa ficha
const emailFicha = `ficha${uniq}@test.com`;
r = await call('POST', '/profesores', { nombre: 'Ya', apellido: 'Cargado', dni: '6' + uniq, email: emailFicha });
const fichaPrevia = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Otro Nombre', email: emailFicha, password: PROVISORIA, rol_id: rolProfe.id });
const usrFicha = r.json.data;
check('un usuario profesor con el email de una ficha existente toma esa ficha', r.status === 201 && usrFicha?.profesor?.id === fichaPrevia?.id && r.json.perfilProfesor?.origen === 'asociada',
  `status ${r.status} profesor=${usrFicha?.profesor?.id} ficha=${fichaPrevia?.id} origen=${r.json.perfilProfesor?.origen}`);
r = await call('POST', '/usuarios', { nombre: 'Admin Probe', email: `adm${uniq}@test.com`, password: PROVISORIA, rol_id: roles.find(x => x.nombre === 'admin').id });
check('a un usuario que no es profesor no se le crea ficha', r.status === 201 && !r.json.data.profesor && !r.json.perfilProfesor, `profesor=${JSON.stringify(r.json.data?.profesor)}`);
if (r.json.data?.id) await call('DELETE', `/usuarios/${r.json.data.id}`);
if (usrFicha?.id) await call('DELETE', `/usuarios/${usrFicha.id}`);
if (fichaPrevia?.id) await call('DELETE', `/profesores/${fichaPrevia.id}`);

// Cambio de rol se refleja sin re-login
await call('PUT', `/usuarios/${usrProfe.id}`, { rol_id: rolSuper.id });
r = await call('GET', '/usuarios', undefined, tkProfe);
check('cambio de rol aplica al instante (sin esperar que venza el token)', r.status === 200, `status ${r.status}`);
await call('PUT', `/usuarios/${usrProfe.id}`, { rol_id: rolProfe.id });

// Usuario desactivado
await call('DELETE', `/usuarios/${usrProfe.id}`);
r = await call('GET', '/talleres', undefined, tkProfe);
check('usuario desactivado pierde acceso con 401', r.status === 401, `status ${r.status}`);

// ─── Portal del socio ───
// Lo central acá es el aislamiento: un socio ve SOLO a los socios de su familia y nada del sistema interno.
const emailSocio = `socio${uniq}@test.com`;
const famA = alumnoA.familia.id;
r = await call('POST', '/portal-admin/accesos', { nombre: 'Familia Probe', email: emailSocio, password: PROVISORIA_PORTAL, familia_id: famA });
check('crear acceso al portal para una familia', r.status === 201 && r.json.data.familia?.id === famA && r.json.data.alumnos.length === 1, `status ${r.status} ${r.json.message || ''}`);
const acceso = r.json.data;

r = await call('POST', '/portal-admin/accesos', { nombre: 'Sin familia', email: `vacio${uniq}@test.com`, password: PROVISORIA_PORTAL });
check('un acceso sin familia se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/portal-admin/accesos', { nombre: 'Familia inexistente', email: `vacio${uniq}@test.com`, password: PROVISORIA_PORTAL, familia_id: 999999 });
check('un acceso a una familia que no existe se rechaza (400, no 500)', r.status === 400, `status ${r.status}`);

r = await entrar(emailSocio, PROVISORIA_PORTAL);
const tkSocio = r.json.token;
check('login del socio', r.status === 200 && r.json.user?.rol === 'socio', `status ${r.status} rol=${r.json.user?.rol}`);
check('el acceso al portal también arranca con contraseña provisoria', r.json.cambioObligado === true, `cambioObligado=${r.json.cambioObligado}`);

r = await call('GET', '/portal/resumen', undefined, tkSocio);
check('el socio ve solo a su alumno', r.status === 200 && r.json.data.alumnos.length === 1 && r.json.data.alumnos[0].id === alumnoA.id, `alumnos=${JSON.stringify(r.json.data?.alumnos?.map(a => a.id))}`);
const carnetToken = r.json.data?.alumnos?.[0]?.carnetToken;

for (const ruta of ['/alumnos', '/familias', `/familias/${famA}`, '/profesores', '/talleres', '/mis-cursos', '/cuotas', '/cuotas/deudores', '/cuotas/mes', '/cuotas/configuracion', `/cuotas/familia/${famA}/calculo`, '/descuentos', '/descuentos/tipos', '/precios', '/actividades/estructura', '/cobros/deudores', '/cobros/recibos', `/cobros/familia/${famA}`, '/usuarios', '/dashboard/stats', '/metricas', '/auditoria', `/asistencias/taller/${taller.id}?fecha=${hoyAR}`, '/portal-admin/accesos']) {
  r = await call('GET', ruta, undefined, tkSocio);
  check(`socio NO puede leer ${ruta.split('?')[0]}`, r.status === 403, `status ${r.status}`);
}

r = await call('GET', `/portal/alumnos/${alumnoA.id}/cuotas`, undefined, tkSocio);
check('socio ve las cuotas de su alumno', r.status === 200 && Array.isArray(r.json.data) && r.json.data.length >= 1, `status ${r.status}`);
r = await call('GET', `/portal/alumnos/${alumnoC.id}/cuotas`, undefined, tkSocio);
check('socio NO ve las cuotas de un alumno ajeno (404)', r.status === 404, `status ${r.status}`);
r = await call('GET', `/portal/alumnos/${alumnoC.id}/asistencia`, undefined, tkSocio);
check('socio NO ve la asistencia de un alumno ajeno (404)', r.status === 404, `status ${r.status}`);
r = await call('GET', `/portal/alumnos/${alumnoA.id}/asistencia`, undefined, tkSocio);
check('socio ve la asistencia de su alumno', r.status === 200 && r.json.data.length >= 1, `status ${r.status}`);

// Se inscribe un hermano: aparece solo en el portal de la familia, sin tocar el acceso
r = await call('POST', '/alumnos', { nombre: 'Hermano', apellido: 'Uno', dni: '2' + String(Number(uniq) + 1).padStart(7, '0'), fecha_nacimiento: '2015-04-04', familia_id: famA });
const hermano = r.json.data;
r = await call('GET', '/portal/resumen', undefined, tkSocio);
check('un hermano nuevo aparece solo en el portal de la familia', hermano?.id > 0 && r.status === 200 && r.json.data.alumnos.length === 2 && r.json.data.alumnos.some(a => a.id === hermano.id), `alumnos=${JSON.stringify(r.json.data?.alumnos?.map(a => a.id))}`);
r = await call('GET', `/familias/${famA}`);
check('la ficha de la familia muestra su acceso al portal', r.status === 200 && r.json.data.accesos?.some(u => u.email === emailSocio), `accesos=${r.json.data?.accesos?.length}`);
r = await call('PUT', `/alumnos/${hermano.id}`, { familia_id: alumnoC.familia.id });
r = await call('GET', `/portal/alumnos/${hermano.id}/cuotas`, undefined, tkSocio);
check('si el hermano pasa a otra familia, deja de verse al instante', r.status === 404, `status ${r.status}`);
if (hermano?.id) await call('DELETE', `/alumnos/${hermano.id}`);

r = await call('GET', '/portal/resumen');
check('un usuario interno no entra al portal del socio', r.status === 403, `status ${r.status}`);

r = await call('GET', `/portal/verificar/${carnetToken}`, undefined, '');
check('verificación pública del carnet (QR) responde sin login', r.status === 200 && r.json.data.nombre === alumnoA.nombre && r.json.data.dniFinal.length === 3 && !('dni' in r.json.data), `status ${r.status}`);
r = await call('GET', `/portal/verificar/${alumnoC.id}.${carnetToken.split('.')[1]}`, undefined, '');
check('un carnet con el número cambiado es inválido', r.status === 404, `status ${r.status}`);

r = await call('GET', '/usuarios');
check('los socios no aparecen entre los usuarios internos', r.status === 200 && !r.json.data.some(u => u.email === emailSocio));
r = await call('GET', '/usuarios/roles');
check('"socio" no es un rol asignable desde Usuarios', r.status === 200 && !r.json.data.some(x => x.nombre === 'socio'));

r = await call('POST', '/portal-admin/novedades', { titulo: 'Novedad probe ' + uniq, contenido: 'Contenido de prueba' });
check('publicar novedad', r.status === 201, `status ${r.status}`);
const novedad = r.json.data;
r = await call('GET', '/portal/novedades', undefined, tkSocio);
check('el socio ve la novedad publicada', r.status === 200 && r.json.data.some(n => n.id === novedad.id));
await call('PUT', `/portal-admin/novedades/${novedad.id}`, { activo: false });
r = await call('GET', '/portal/novedades', undefined, tkSocio);
check('una novedad oculta deja de verse (y no se borra)', r.status === 200 && !r.json.data.some(n => n.id === novedad.id));
r = await call('GET', '/portal-admin/novedades');
check('la novedad oculta sigue existiendo para administración', r.json.data.some(n => n.id === novedad.id && n.activo === false));

r = await call('PUT', `/portal-admin/accesos/${acceso.id}`, { familia_id: alumnoC.familia.id });
check('cambiar la familia de un acceso', r.status === 200 && r.json.data.familia.id === alumnoC.familia.id && r.json.data.alumnos.some(a => a.id === alumnoC.id) && !r.json.data.alumnos.some(a => a.id === alumnoA.id), `status ${r.status}`);
r = await call('GET', `/portal/alumnos/${alumnoA.id}/cuotas`, undefined, tkSocio);
check('al cambiarle la familia, el socio deja de ver a la anterior al instante', r.status === 404, `status ${r.status}`);

await call('PUT', `/portal-admin/accesos/${acceso.id}`, { activo: false });
r = await call('GET', '/portal/resumen', undefined, tkSocio);
check('acceso desactivado: el socio pierde la sesión (401)', r.status === 401, `status ${r.status}`);

// ─── Métricas / dashboard ───
r = await call('GET', '/metricas?meses=99999');
check('métricas con meses absurdo no cuelga ni rompe', r.status === 200 && r.json.data.cashFlow.length <= 36, `status ${r.status} len=${r.json.data?.cashFlow?.length}`);
r = await call('GET', '/dashboard/recaudacion?meses=abc');
check('recaudación con meses inválido no rompe', r.status === 200, `status ${r.status}`);

// ─── Tesorería ───
r = await call('GET', '/tesoreria/config');
const tesCfg = r.json.data;
const cajaEf = tesCfg?.cajas.find(c => c.nombre === 'Efectivo');
const cajaBa = tesCfg?.cajas.find(c => c.nombre === 'Banco');
const ctaCuotas = tesCfg?.cuentas.find(c => c.clave === 'cuotas');
const ctaEgreso = tesCfg?.cuentas.find(c => c.tipo === 'egreso' && c.activo);
const ctaIngreso = tesCfg?.cuentas.find(c => c.tipo === 'ingreso' && !c.clave && c.activo);
check('tesorería: cajas, cuentas y medios de cobro iniciales', r.status === 200 && !!cajaEf && !!cajaBa && !!ctaCuotas && !!ctaEgreso && !!ctaIngreso && tesCfg.medios.length === 3, `status ${r.status}`);

const hoyStr = `${anio}-${String(mes).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const mesStr = `${anio}-${String(mes).padStart(2, '0')}`;
const cerca = (a, b) => Math.abs(a - b) < 0.005;

// Los cobros de la sección Cuotas: $1.000 en efectivo (después anulado) y $5.000 por transferencia
r = await call('GET', `/tesoreria/movimientos?incluir_anulaciones=true&desde=${hoyStr}&hasta=${hoyStr}`);
const delTaller = (r.json.data || []).filter(m => (m.descripcion || '').includes('Taller Probe ' + uniq));
const ingParcial = delTaller.find(m => m.origen === 'cuota' && Number(m.monto) === 1000);
const contraParcial = delTaller.find(m => m.origen === 'contramovimiento' && Number(m.monto) === -1000);
const ingTotal = delTaller.find(m => m.origen === 'cuota' && Number(m.monto) === 5000);
check('el cobro de una cuota entra solo a tesorería, en la caja de su medio de pago',
  !!ingParcial && ingParcial.caja.id === cajaEf.id && ingParcial.cuenta.id === ctaCuotas.id && !!ingTotal && ingTotal.caja.id === cajaBa.id,
  `parcial=${!!ingParcial} total=${!!ingTotal} cajaTotal=${ingTotal?.caja?.nombre}`);
check('anular el pago genera un contramovimiento y el ingreso original queda marcado',
  !!contraParcial && contraParcial.revierte_id === ingParcial?.id && ingParcial?.anulado === true && ingTotal?.anulado === false,
  `contra=${!!contraParcial} anulado=${ingParcial?.anulado}`);

r = await call('POST', `/tesoreria/movimientos/${ingTotal?.id}/anular`, { motivo: 'prueba' });
check('un ingreso que viene de una cuota no se anula desde tesorería (400)', r.status === 400, `status ${r.status}`);

const saldosTes = async () => {
  const c = (await call('GET', '/tesoreria/config')).json.data.cajas;
  return { ef: Number(c.find(x => x.id === cajaEf.id).saldo), ba: Number(c.find(x => x.id === cajaBa.id).saldo) };
};
const s0 = await saldosTes();

r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 2500.5, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id, descripcion: 'Egreso probe ' + uniq, comprobante_tipo: 'sin_comprobante' });
const egresoTes = r.json.data;
check('cargar un egreso', r.status === 201 && egresoTes?.tipo === 'egreso' && egresoTes.anulado === false, `status ${r.status} ${r.json.message || ''}`);

r = await call('POST', '/tesoreria/movimientos', { tipo: 'ingreso', monto: 10000, cuenta_id: ctaIngreso.id, caja_id: cajaBa.id, descripcion: 'Ingreso probe ' + uniq, comprobante_tipo: 'factura', comprobante_numero: 'B-0001-00000001' });
check('cargar un ingreso con su comprobante', r.status === 201 && r.json.data?.comprobante_tipo === 'factura', `status ${r.status} ${r.json.message || ''}`);

r = await call('POST', '/tesoreria/movimientos', { tipo: 'transferencia', monto: 3000, caja_id: cajaEf.id, caja_destino_id: cajaBa.id, descripcion: 'Depósito probe ' + uniq });
check('transferencia entre cajas', r.status === 201 && r.json.data?.cajaDestino?.id === cajaBa.id && r.json.data.cuenta === null, `status ${r.status} ${r.json.message || ''}`);

const s1 = await saldosTes();
check('los saldos de caja reflejan el ingreso, el egreso y la transferencia', cerca(s1.ef, s0.ef - 2500.5 - 3000) && cerca(s1.ba, s0.ba + 10000 + 3000), `efectivo ${s0.ef}→${s1.ef} · banco ${s0.ba}→${s1.ba}`);

r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaIngreso.id, caja_id: cajaEf.id });
check('una cuenta de ingreso no sirve para un egreso (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'transferencia', monto: 100, caja_id: cajaEf.id, caja_destino_id: cajaEf.id });
check('transferencia a la misma caja se rechaza (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: -5, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id });
check('monto negativo se rechaza (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, caja_id: cajaEf.id });
check('egreso sin cuenta se rechaza (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id, fecha: `${anio + 1}-01-01` });
check('fecha futura se rechaza (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/tesoreria/movimientos/${egresoTes?.id}`, { monto: 1 });
check('un movimiento no se puede editar: la ruta no existe (404)', r.status === 404, `status ${r.status}`);

const t0 = (await call('GET', `/tesoreria/movimientos?desde=${hoyStr}&hasta=${hoyStr}`)).json.totales;
await call('POST', '/tesoreria/movimientos', { tipo: 'transferencia', monto: 1, caja_id: cajaBa.id, caja_destino_id: cajaEf.id });
const t1 = (await call('GET', `/tesoreria/movimientos?desde=${hoyStr}&hasta=${hoyStr}`)).json.totales;
check('una transferencia no cuenta como ingreso ni como egreso', Number(t0.ingresos) === Number(t1.ingresos) && Number(t0.egresos) === Number(t1.egresos), `ingresos ${t0.ingresos}→${t1.ingresos}`);

r = await call('POST', `/tesoreria/movimientos/${egresoTes?.id}/anular`, {});
check('anular sin decir el motivo se rechaza (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', `/tesoreria/movimientos/${egresoTes?.id}/anular`, { motivo: 'Cargado por error (probe)' });
check('anular un egreso', r.status === 200 && r.json.data.anulado === true, `status ${r.status} ${r.json.message || ''}`);
r = await call('POST', `/tesoreria/movimientos/${egresoTes?.id}/anular`, { motivo: 'otra vez' });
check('anular dos veces el mismo movimiento se rechaza (400)', r.status === 400, `status ${r.status}`);
const s2 = await saldosTes();
check('al anular el egreso, el saldo de la caja se recupera', cerca(s2.ef, s1.ef + 2500.5 + 1), `efectivo ${s1.ef}→${s2.ef}`);

r = await call('GET', `/tesoreria/movimientos?desde=${hoyStr}&hasta=${hoyStr}`);
const egresoListado = (r.json.data || []).find(m => m.id === egresoTes?.id);
check('el movimiento anulado sigue en el listado, marcado (baja lógica)', egresoListado?.anulado === true && !r.json.data.some(m => m.origen === 'contramovimiento'), `anulado=${egresoListado?.anulado}`);
check('los totales del día descuentan lo anulado', cerca(Number(r.json.totales.egresos), Number(t1.egresos) - 2500.5), `egresos ${t1.egresos}→${r.json.totales.egresos}`);

r = await call('GET', `/tesoreria/flujo?anio=${anio}&mes=${mes}`);
const diaHoy = (r.json.data?.detalle || []).find(d => d.periodo === hoyStr);
check('flujo del mes, día por día', r.status === 200 && !!diaHoy && Number(diaHoy.ingresos) >= 10000 && cerca(Number(diaHoy.neto), Number(diaHoy.ingresos) - Number(diaHoy.egresos)), `status ${r.status} hoy=${JSON.stringify(diaHoy)}`);
r = await call('GET', `/tesoreria/flujo?anio=${anio}`);
check('flujo del año, mes por mes', r.status === 200 && r.json.data.detalle.some(d => d.periodo === mesStr), `status ${r.status}`);

r = await call('GET', `/tesoreria/reporte?anio=${anio}&mes=${mes}`);
const filaIng = (r.json.data?.cuentas || []).find(c => c.id === ctaIngreso.id);
check('reporte mensual por cuenta', r.status === 200 && Number(filaIng?.total) >= 10000 && cerca(Number(r.json.data.totales.resultado), Number(r.json.data.totales.ingresos) - Number(r.json.data.totales.egresos)), `status ${r.status} total=${filaIng?.total}`);

r = await call('GET', '/tesoreria/resumen');
const sumaCajas = (r.json.data?.cajas || []).reduce((a, c) => a + Number(c.saldo), 0);
check('resumen: saldo por caja, total, hoy, mes y por cobrar', r.status === 200 && r.json.data.cajas.length >= 2 && cerca(Number(r.json.data.total), sumaCajas) && r.json.data.ultimos.length > 0 && r.json.data.porCobrarMes !== undefined, `status ${r.status}`);

r = await call('GET', `/tesoreria/exportar?desde=${hoyStr}&hasta=${hoyStr}`);
check('descarga de movimientos para Excel', r.status === 200 && (r.json.raw || '').includes('Fecha;Tipo;Cuenta'), `status ${r.status}`);

r = await call('POST', '/tesoreria/cuentas', { nombre: 'Cuenta probe ' + uniq, tipo: 'egreso' });
const ctaNueva = r.json.data;
check('crear una cuenta', r.status === 201, `status ${r.status}`);
r = await call('POST', '/tesoreria/cuentas', { nombre: 'Cuenta probe ' + uniq, tipo: 'egreso' });
check('cuenta repetida → 409', r.status === 409, `status ${r.status}`);
r = await call('POST', '/tesoreria/cuentas', { nombre: 'Subcuenta probe ' + uniq, tipo: 'egreso', padre_id: ctaNueva?.id });
const subcta = r.json.data;
check('crear una subcuenta', r.status === 201 && subcta?.padre_id === ctaNueva?.id, `status ${r.status}`);
r = await call('POST', '/tesoreria/cuentas', { nombre: 'Tercer nivel probe ' + uniq, tipo: 'egreso', padre_id: subcta?.id });
check('el plan de cuentas tiene dos niveles (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/tesoreria/cuentas/${ctaCuotas.id}`, { activo: false });
check('la cuenta de cuotas no se da de baja (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/tesoreria/cajas/${cajaEf.id}`, { activo: false });
check('no se da de baja una caja que recibe cobros de cuotas (400)', r.status === 400, `status ${r.status}`);

r = await call('POST', '/tesoreria/cajas', { nombre: 'Caja probe ' + uniq, tipo: 'efectivo', saldo_inicial: 1500 });
const cajaNueva = r.json.data;
const cajaNuevaLeida = (await call('GET', '/tesoreria/config')).json.data.cajas.find(c => c.id === cajaNueva?.id);
check('una caja nueva arranca con su saldo inicial', r.status === 201 && Number(cajaNuevaLeida?.saldo) === 1500, `status ${r.status} saldo=${cajaNuevaLeida?.saldo}`);

if (subcta?.id) await call('PUT', `/tesoreria/cuentas/${subcta.id}`, { activo: false });
if (ctaNueva?.id) await call('PUT', `/tesoreria/cuentas/${ctaNueva.id}`, { activo: false });
if (cajaNueva?.id) await call('PUT', `/tesoreria/cajas/${cajaNueva.id}`, { activo: false });
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaNueva?.id, caja_id: cajaEf.id });
check('no se carga un movimiento en una cuenta dada de baja (400)', r.status === 400, `status ${r.status}`);

// ─── Actividades: disciplinas, niveles, sedes y grupos ───
// Lo único que se crea es el grupo (el "taller" de siempre); disciplina, nivel y categoría lo ordenan.
r = await call('POST', '/actividades/disciplinas', { nombre: 'Fútbol probe ' + uniq, niveles: ['Liga', 'Preliga'] });
check('crear una disciplina con sus niveles en un paso', r.status === 201 && r.json.data.niveles.length === 2 && r.json.data.niveles[0].nombre === 'Liga', `status ${r.status} ${r.json.message || ''}`);
const disc = r.json.data;
const nivLiga = disc?.niveles[0];
const nivPre = disc?.niveles[1];
r = await call('POST', '/actividades/disciplinas', { nombre: 'Fútbol probe ' + uniq });
check('una disciplina repetida devuelve 409', r.status === 409, `status ${r.status}`);
r = await call('POST', '/actividades/disciplinas', { nombre: 'Otra probe ' + uniq });
const discOtra = r.json.data;
r = await call('POST', `/actividades/disciplinas/${disc.id}/niveles`, { nombre: 'Academia' });
check('agregar un nivel a una disciplina: queda último', r.status === 201 && r.json.data.orden === 3, `status ${r.status} orden=${r.json.data?.orden}`);
const nivAcad = r.json.data;
r = await call('POST', '/actividades/sedes', { nombre: 'Sede probe ' + uniq, direccion: '' });
check('crear una sede', r.status === 201 && r.json.data.direccion === null, `status ${r.status}`);
const sede = r.json.data;

const grupoBase = { cupo_maximo: 20, profesor_id: profe.id, fecha_inicio: `${anio}-01-01`, dias: [{ dia_id: 2, hora_inicio: '18:00', hora_fin: '19:00' }] };
r = await call('POST', '/talleres', { ...grupoBase, nombre: 'Liga 2012 probe ' + uniq, nivel_id: nivLiga.id, anio_desde: 2012, sede_id: sede.id });
check('crear un grupo con nivel, categoría y sede: sin fecha de fin y sin precio propio',
  r.status === 201 && r.json.data.disciplina?.id === disc.id && r.json.data.nivel?.id === nivLiga.id && r.json.data.anio_hasta === 2012 && r.json.data.fecha_fin === null && r.json.data.precio_vigente === null && r.json.data.sede?.id === sede.id,
  `status ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
const grupoLiga = r.json.data;
r = await call('POST', '/talleres', { ...grupoBase, nombre: 'Preliga 2013 probe ' + uniq, disciplina_id: disc.id, nivel_id: nivPre.id, anio_desde: 2013, anio_hasta: 2014 });
const grupoPre = r.json.data;
r = await call('POST', '/talleres', { ...grupoBase, nombre: 'Arqueros probe ' + uniq, disciplina_id: disc.id, complementario: true });
const grupoArq = r.json.data;
check('crear un grupo de otro nivel y uno complementario', grupoPre?.id > 0 && grupoArq?.complementario === true, `pre=${grupoPre?.id} arq=${grupoArq?.complementario}`);
r = await call('POST', '/talleres', { ...grupoBase, nombre: 'Cruzado probe ' + uniq, disciplina_id: discOtra.id, nivel_id: nivLiga.id });
check('un nivel de otra disciplina se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/talleres', { ...grupoBase, nombre: 'Al revés probe ' + uniq, disciplina_id: disc.id, anio_desde: 2015, anio_hasta: 2012 });
check('categoría con el año «hasta» anterior al «desde» se rechaza', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/actividades/disciplinas/${disc.id}`, { activo: false });
check('no se da de baja una disciplina con grupos activos', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/actividades/niveles/${nivAcad.id}`, { activo: false });
check('un nivel sin grupos se da de baja (y no se borra)', r.status === 200 && r.json.data.activo === false, `status ${r.status}`);
r = await call('GET', '/actividades/estructura');
const discLeida = r.json.data?.disciplinas.find(d => d.id === disc.id);
check('la estructura informa los niveles (también los dados de baja) y cuántos grupos tiene cada uno',
  r.status === 200 && discLeida?.grupos === 3 && discLeida.niveles.length === 3 && discLeida.niveles.find(n => n.id === nivLiga.id)?.grupos === 1 && discLeida.niveles.find(n => n.id === nivAcad.id)?.activo === false,
  `grupos=${discLeida?.grupos} niveles=${discLeida?.niveles.length}`);
r = await call('PUT', `/actividades/disciplinas/${disc.id}`, { cuenta_id: ctaIngreso.id });
check('una disciplina puede tener su cuenta de ingreso en tesorería', r.status === 200 && r.json.data.cuenta_id === ctaIngreso.id, `status ${r.status}`);
r = await call('PUT', `/actividades/disciplinas/${disc.id}`, { cuenta_id: ctaEgreso.id });
check('la cuenta de una disciplina tiene que ser de ingreso', r.status === 400, `status ${r.status}`);

// ─── Precios con vigencia ───
const sig = new Date(anio, mes, 1);
const mesSig = `${sig.getFullYear()}-${String(sig.getMonth() + 1).padStart(2, '0')}`;
const leerGrupo = async (id) => (await call('GET', `/talleres/${id}`)).json.data;
const historialDe = async (nivelId) => (await call('GET', `/precios/historial?nivel_id=${nivelId}`)).json.data || [];

r = await call('POST', '/precios', { concepto: 'actividad', nivel_id: nivLiga.id, monto: 40000, vigente_desde: `${anio}-${mm}` });
check('cargar el precio de un nivel', r.status === 201, `status ${r.status} ${r.json.message || ''}`);
let grupoLeido = await leerGrupo(grupoLiga.id);
check('el grupo hereda el precio de su nivel', grupoLeido.precio_vigente === 40000 && grupoLeido.precio_origen === 'nivel' && grupoLeido.precio_propio === null, `precio=${grupoLeido.precio_vigente} origen=${grupoLeido.precio_origen}`);
r = await call('POST', '/precios', { concepto: 'actividad', disciplina_id: disc.id, monto: 30000, vigente_desde: `${anio}-${mm}-15` });
check('cargar el precio de una disciplina: rige desde el día 1 de ese mes', r.status === 201 && String(r.json.data.vigente_desde).startsWith(`${anio}-${mm}-01`), `status ${r.status} desde=${r.json.data?.vigente_desde}`);
grupoLeido = await leerGrupo(grupoPre.id);
check('sin precio en su nivel, el grupo hereda el de la disciplina', grupoLeido.precio_vigente === 30000 && grupoLeido.precio_origen === 'disciplina', `precio=${grupoLeido.precio_vigente} origen=${grupoLeido.precio_origen}`);
r = await call('PUT', `/talleres/${grupoLiga.id}`, { precio: 45000 });
check('precio propio de un grupo: pisa al del nivel', r.status === 200 && r.json.data.precio_vigente === 45000 && r.json.data.precio_origen === 'grupo', `status ${r.status} precio=${r.json.data?.precio_vigente}`);
r = await call('PUT', `/talleres/${grupoLiga.id}`, { precio: null });
check('quitarle el precio propio: vuelve a heredar', r.status === 200 && r.json.data.precio_vigente === 40000 && r.json.data.precio_origen === 'nivel', `precio=${r.json.data?.precio_vigente} origen=${r.json.data?.precio_origen}`);

r = await call('POST', '/precios', { concepto: 'actividad', nivel_id: nivLiga.id, monto: 50000, vigente_desde: mesSig });
const precioFuturo = r.json.data;
grupoLeido = await leerGrupo(grupoLiga.id);
r = await call('GET', '/precios');
const filaLiga = r.json.data?.disciplinas.find(d => d.id === disc.id)?.niveles.find(n => n.id === nivLiga.id);
check('un aumento con fecha futura queda cargado y no cambia el precio de hoy',
  grupoLeido.precio_vigente === 40000 && filaLiga?.precio.vigente?.monto === 40000 && filaLiga.precio.proximo?.monto === 50000 && filaLiga.grupos[0]?.efectivo === 40000,
  `hoy=${grupoLeido.precio_vigente} proximo=${filaLiga?.precio.proximo?.monto}`);
r = await call('PATCH', `/precios/${precioFuturo.id}/anular`);
check('anular un precio (baja lógica)', r.status === 200, `status ${r.status}`);
let historial = await historialDe(nivLiga.id);
check('el historial conserva el precio anulado', historial.length === 2 && historial.some(p => p.id === precioFuturo.id && p.activo === false), `filas=${historial.length}`);

const aumento = { porcentaje: 10, vigente_desde: mesSig, redondeo: 1000, disciplina_id: disc.id };
r = await call('POST', '/precios/aumento', aumento);
const cambioLiga = r.json.data?.cambios.find(c => c.nombre === `${disc.nombre} · Liga`);
check('aumentar una disciplina un 10 %: muestra el antes y el después sin cargarlo',
  r.status === 200 && r.json.data.aplicado === false && r.json.data.cambios.length === 2 && cambioLiga?.actual === 40000 && cambioLiga.nuevo === 44000 && (await historialDe(nivLiga.id)).length === 2,
  `status ${r.status} cambios=${JSON.stringify(r.json.data?.cambios)}`);
r = await call('POST', '/precios/aumento', { ...aumento, aplicar: true });
historial = await historialDe(nivLiga.id);
check('aplicar el aumento lo deja cargado para el mes que viene', r.status === 201 && historial.some(p => p.activo && Number(p.monto) === 44000 && String(p.vigente_desde).startsWith(mesSig)) && (await leerGrupo(grupoLiga.id)).precio_vigente === 40000,
  `status ${r.status} historial=${historial.map(p => `${p.monto}${p.activo ? '' : '(anulado)'}`)}`);
r = await call('POST', '/precios/aumento', { ...aumento, aplicar: true });
historial = await historialDe(nivLiga.id);
check('repetir el mismo aumento lo corrige, no lo aplica dos veces', historial.filter(p => p.activo && String(p.vigente_desde).startsWith(mesSig)).length === 1 && historial.some(p => p.activo && Number(p.monto) === 44000) && !historial.some(p => Number(p.monto) === 48000),
  `historial=${historial.map(p => `${p.monto}${p.activo ? '' : '(anulado)'}`)}`);
r = await call('POST', '/precios/aumento', { porcentaje: 10, vigente_desde: mesSig });
check('el aumento general incluye la cuota social y los precios de todas las disciplinas', r.status === 200 && r.json.data.aplicado === false && r.json.data.cambios.length >= 2, `cambios=${r.json.data?.cambios?.length}`);

r = await call('POST', '/precios', { concepto: 'actividad', nivel_id: nivLiga.id, disciplina_id: disc.id, monto: 1, vigente_desde: mesSig });
check('un precio con dos destinos se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/precios', { concepto: 'actividad', nivel_id: nivLiga.id, monto: -5, vigente_desde: mesSig });
check('un precio negativo se rechaza', r.status === 400, `status ${r.status}`);
r = await call('GET', '/precios/historial');
check('el historial pide de qué precio', r.status === 400, `status ${r.status}`);

// ─── Generación automática, hermanos y descuentos ───
// De acá en adelante la generación automática está prendida y hay cuota social ($ 7.000).
await call('PUT', '/cuotas/configuracion', { generacion_automatica: true });
r = await call('POST', '/precios', { concepto: 'social', monto: 7000, vigente_desde: `${anio}-${mm}` });
if (r.json.data?.id) preciosDePrueba.push(r.json.data.id);

const apeH = 'Hnos' + uniq;
r = await call('POST', '/alumnos', { nombre: 'Santino', apellido: apeH, dni: '41' + uniq, fecha_nacimiento: '2012-03-03', familia_nueva: { responsable: { nombre: 'Laura ' + apeH, telefono: '2235' + uniq } } });
const h1 = r.json.data;
const famH = h1?.familia?.id;
const cuotasDe = async (alumnoId, concepto = 'actividad') => (await call('GET', `/cuotas?alumno_id=${alumnoId}&mes=${mes}&anio=${anio}&concepto=${concepto}`)).json.data || [];
let socialH1 = (await cuotasDe(h1.id, 'social'))[0];
check('con cuota social, al dar de alta un socio nace su cuota social del mes',
  Number(socialH1?.monto_final) === 7000 && socialH1.inscripcion === null && socialH1.descripcion === 'Cuota social' && (await cuotasDe(h1.id)).length === 0, `social=${socialH1?.monto_final}`);
r = await call('POST', '/alumnos', { nombre: 'Felipe', apellido: apeH, dni: '42' + uniq, fecha_nacimiento: '2013-06-06', familia_id: famH });
const h2 = r.json.data;

r = await call('POST', `/talleres/${grupoLiga.id}/inscribir`, { alumno_id: h1.id });
check('al inscribir a un socio nace su cuota del mes', r.status === 201 && r.json.cuotasGeneradas === 1, `status ${r.status} generadas=${r.json.cuotasGeneradas}`);
r = await call('POST', `/talleres/${grupoPre.id}/inscribir`, { alumno_id: h2.id });
const inscH2 = r.json.data;
let cH1 = (await cuotasDe(h1.id))[0];
let cH2 = (await cuotasDe(h2.id))[0];
check('entre hermanos, el de la cuota más alta paga completo', Number(cH1?.monto_final) === 40000 && !cH1.descuento_detalle && cH1.descripcion === `${disc.nombre} · ${grupoLiga.nombre}`, `monto=${cH1?.monto_final} desc=${cH1?.descripcion}`);
check('el hermano nace con su descuento y la frase que lo explica',
  Number(cH2?.monto_final) === 15000 && Number(cH2.descuento_aplicado) === 15000 && cH2.descuento_detalle === 'Hermano 50 %. Paga completo: Santino', `monto=${cH2?.monto_final} detalle=${cH2?.descuento_detalle}`);
r = await call('POST', `/talleres/${grupoArq.id}/inscribir`, { alumno_id: h1.id });
check('un grupo complementario no genera otra cuota', r.status === 201 && r.json.cuotasGeneradas === 0, `generadas=${r.json.cuotasGeneradas}`);

r = await call('GET', `/cuotas/familia/${famH}/calculo`);
check('el cálculo de la familia coincide con lo generado: nada para cambiar',
  r.status === 200 && r.json.data.total === 69000 && r.json.data.cuotas.length === 4 && r.json.data.cambios.length === 0 && r.json.data.faltan.length === 0, `status ${r.status} total=${r.json.data?.total}`);
r = await call('GET', `/cuotas/familia/${famH}/calculo?alumno_id=${h2.id}&taller_id=${taller.id}`);
check('vista previa «¿y si además se inscribe en…?»: suma esa cuota sin generar nada',
  r.json.data?.faltan.length === 1 && r.json.data.total === 74000 && (await cuotasDe(h2.id)).length === 1, `total=${r.json.data?.total} faltan=${r.json.data?.faltan?.length}`);

// Cambia una regla: lo ya generado no se mueve hasta recalcular
await call('PUT', `/descuentos/tipos/${tipoHermano.id}`, { porcentaje: 40 });
r = await call('GET', `/cuotas/familia/${famH}/calculo`);
check('si cambia una regla, la cuota generada no cambia sola: queda para recalcular',
  r.json.data?.cambios.length === 1 && r.json.data.cambios[0].actual.monto_final === 15000 && r.json.data.cambios[0].nuevo.monto_final === 18000 && Number((await cuotasDe(h2.id))[0].monto_final) === 15000,
  `cambios=${JSON.stringify(r.json.data?.cambios?.map(c => [c.actual.monto_final, c.nuevo.monto_final]))}`);
r = await call('POST', `/cuotas/familia/${famH}/recalcular`, {});
cH2 = (await cuotasDe(h2.id))[0];
check('recalcular aplica la regla nueva a las cuotas pendientes', r.status === 200 && r.json.data.actualizadas === 1 && Number(cH2.monto_final) === 18000 && cH2.descuento_detalle.startsWith('Hermano 40 %'), `status ${r.status} monto=${cH2.monto_final}`);
await call('PUT', `/descuentos/tipos/${tipoHermano.id}`, { porcentaje: 50 });
r = await call('POST', `/cuotas/familia/${famH}/recalcular`, {});
check('recalcular sin nada que cambiar lo dice', (await call('POST', `/cuotas/familia/${famH}/recalcular`, {})).json.data.actualizadas === 0 && r.json.data.actualizadas === 1, `actualizadas=${r.json.data?.actualizadas}`);

r = await call('PUT', `/descuentos/tipos/${tipoHermano.id}`, { escalas: [{ posicion_desde: 3, porcentaje: 75 }] });
r = await call('GET', '/descuentos/tipos');
check('escala de la regla de hermanos: otro porcentaje desde el tercero', r.json.data.find(t => t.id === tipoHermano.id)?.escalas[0]?.porcentaje === 75, `escalas=${JSON.stringify(r.json.data.find(t => t.id === tipoHermano.id)?.escalas)}`);
await call('PUT', `/descuentos/tipos/${tipoHermano.id}`, { escalas: [] });
r = await call('PUT', `/descuentos/tipos/${tipoBeca.id}`, { escalas: [{ posicion_desde: 3, porcentaje: 10 }] });
check('solo las reglas automáticas tienen escalas', r.status === 400, `status ${r.status}`);

// Se cobran la cuota de fútbol y la social del mayor
r = await call('POST', '/cuotas/pagos', { cuota_id: cH1.id, monto_abonado: 40000, metodo_pago: 'efectivo' });
r = await call('POST', '/cuotas/pagos', { cuota_id: socialH1.id, monto_abonado: 7000, metodo_pago: 'efectivo' });
r = await call('GET', `/tesoreria/movimientos?desde=${hoyStr}&hasta=${hoyStr}`);
const movH = (r.json.data || []).filter(m => (m.descripcion || '').includes(apeH));
const ctaSocial = tesCfg.cuentas.find(c => c.clave === 'cuota_social');
check('en tesorería la cuota social entra a su cuenta y la de la actividad a la cuenta de su disciplina',
  !!ctaSocial && movH.find(m => Number(m.monto) === 7000)?.cuenta.id === ctaSocial.id && movH.find(m => Number(m.monto) === 40000)?.cuenta.id === ctaIngreso.id,
  `social=${movH.find(m => Number(m.monto) === 7000)?.cuenta.nombre} actividad=${movH.find(m => Number(m.monto) === 40000)?.cuenta.nombre}`);

// Una condición de la familia: comisión directiva al 100 %
const fechas = { fecha_inicio: `${anio}-01-01`, fecha_fin: `${anio + 1}-12-31` };
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoComision.id, familia_id: famH, motivo: 'probe', ...fechas, aplicar_cuota_actual: true });
const condicion = r.json.data;
cH1 = (await cuotasDe(h1.id))[0];
cH2 = (await cuotasDe(h2.id))[0];
check('una condición de la familia deja en $0 las cuotas pendientes de sus hijos',
  r.status === 201 && r.json.cuotasRecalculadas === 1 && Number(cH2.monto_final) === 0 && cH2.estado === 'pagada' && cH2.descuento_detalle === 'Comisión directiva 100 %',
  `status ${r.status} recalculadas=${r.json.cuotasRecalculadas} monto=${cH2.monto_final} ${r.json.message || ''}`);
check('una cuota ya pagada no se recalcula nunca', Number(cH1.monto_final) === 40000 && cH1.estado === 'pagada', `monto=${cH1.monto_final}`);
const socialH2 = (await cuotasDe(h2.id, 'social'))[0];
check('una condición sin esa marca no alcanza a la cuota social', Number(socialH2?.monto_final) === 7000 && socialH2.estado === 'pendiente', `social=${socialH2?.monto_final}`);
r = await call('PATCH', `/descuentos/${condicion.id}/desactivar`, { aplicar_cuota_actual: true });
cH2 = (await cuotasDe(h2.id))[0];
check('al quitar el descuento, la cuota que había quedado en $0 vuelve a su importe', r.status === 200 && Number(cH2.monto_final) === 15000 && cH2.estado === 'pendiente', `status ${r.status} monto=${cH2.monto_final} estado=${cH2.estado}`);

// Como nace el tipo (alcanza a la cuota social), al hijo de comisión directiva no le queda nada por pagar
await call('PUT', `/descuentos/tipos/${tipoComision.id}`, { alcanza_social: true });
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoComision.id, familia_id: famH, motivo: 'probe social', ...fechas, aplicar_cuota_actual: true });
const condicionSocial = r.json.data;
let pendientesH2 = [...(await cuotasDe(h2.id)), ...(await cuotasDe(h2.id, 'social'))];
check('hijo de comisión directiva: ni la actividad ni la cuota social le quedan por pagar',
  r.status === 201 && pendientesH2.length === 2 && pendientesH2.every((c) => Number(c.monto_final) === 0 && c.estado === 'pagada'),
  `status ${r.status} cuotas=${pendientesH2.map((c) => `${c.monto_final}/${c.estado}`)}`);
r = await call('PATCH', `/descuentos/${condicionSocial?.id}/desactivar`, { aplicar_cuota_actual: true });
pendientesH2 = [...(await cuotasDe(h2.id)), ...(await cuotasDe(h2.id, 'social'))];
check('y al quitárselo vuelven las dos a su importe',
  r.status === 200 && pendientesH2.map((c) => Number(c.monto_final)).sort((a, b) => a - b).join() === '7000,15000' && pendientesH2.every((c) => c.estado === 'pendiente'),
  `status ${r.status} cuotas=${pendientesH2.map((c) => `${c.monto_final}/${c.estado}`)}`);
await call('PUT', `/descuentos/tipos/${tipoComision.id}`, { alcanza_social: false });

r = await call('POST', '/descuentos', { tipo_descuento_id: tipoComision.id, inscripcion_id: inscH2.id, ...fechas });
check('una condición no se asigna a una actividad', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, familia_id: famH, porcentaje: 20, motivo: 'x', ...fechas });
check('una beca no se otorga a toda la familia', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, alumno_id: h2.id, monto_fijo: 9000, motivo: 'x', ...fechas });
check('el monto fijo necesita una actividad', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, inscripcion_id: inscH2.id, porcentaje: 20, monto_fijo: 9000, motivo: 'x', ...fechas });
check('porcentaje y monto fijo a la vez se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, inscripcion_id: inscH2.id, porcentaje: 20, ...fechas });
check('una beca sin motivo se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoHermano.id, alumno_id: h2.id, ...fechas });
check('una regla automática no se asigna a mano', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, inscripcion_id: inscH2.id, alumno_id: h2.id, porcentaje: 20, motivo: 'x', ...fechas });
check('un descuento con dos destinos se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, inscripcion_id: inscH2.id, porcentaje: 20, motivo: 'x', fecha_inicio: `${anio}-01-01` });
check('un descuento sin fecha de fin se rechaza', r.status === 400, `status ${r.status}`);

const en10dias = new Date(Date.UTC(anio, mes - 1, now.getDate() + 10)).toISOString().slice(0, 10);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, inscripcion_id: inscH2.id, monto_fijo: 9000, motivo: 'acuerdo probe', fecha_inicio: `${anio}-01-01`, fecha_fin: en10dias, aplicar_cuota_actual: true });
const becaFija = r.json.data;
cH2 = (await cuotasDe(h2.id))[0];
check('beca de monto fijo: pisa a la regla de hermanos', r.status === 201 && Number(cH2.monto_final) === 9000 && cH2.descuento_detalle === 'Beca: paga $ 9.000 por mes', `status ${r.status} monto=${cH2.monto_final} detalle=${cH2.descuento_detalle}`);
r = await call('GET', '/descuentos?estado=por_vencer');
check('una beca que vence en menos de 30 días aparece en «vencen pronto»', r.status === 200 && r.json.data.some(d => d.id === becaFija.id && d.estado === 'por_vencer' && d.dias_para_vencer <= 10), `status ${r.status}`);
r = await call('GET', `/descuentos?familia_id=${famH}&estado=todos`);
check('descuentos de una familia: los suyos y los de sus socios, también los dados de baja',
  r.status === 200 && r.json.data.length === 3 && r.json.data.some(d => d.id === condicion.id && d.estado === 'inactivo') && r.json.data.some(d => d.id === condicionSocial?.id && d.estado === 'inactivo') && r.json.data.some(d => d.id === becaFija.id && d.familia?.id === famH), `n=${r.json.data?.length}`);
r = await call('PATCH', `/descuentos/${becaFija.id}`, { monto_fijo: null, porcentaje: 25, aplicar_cuota_actual: true });
cH2 = (await cuotasDe(h2.id))[0];
check('editar una beca: de monto fijo a porcentaje', r.status === 200 && r.json.data.porcentaje === 25 && r.json.data.monto_fijo === null && Number(cH2.monto_final) === 22500, `status ${r.status} monto=${cH2.monto_final} ${r.json.message || ''}`);
r = await call('GET', `/descuentos/socios?search=${apeH}`);
check('buscar a quién asignarle: socios con su familia y sus actividades', r.status === 200 && r.json.data.length === 2 && r.json.data.find(s => s.id === h1.id)?.inscripciones.length === 2 && r.json.data[0].familia?.id === famH, `n=${r.json.data?.length}`);

r = await call('POST', '/descuentos/tipos', { nombre: 'Convenio probe ' + uniq, clase: 'condicion', porcentaje: 15 });
check('crear un tipo de descuento propio (un convenio)', r.status === 201, `status ${r.status} ${r.json.message || ''}`);
const tipoConv = r.json.data;
r = await call('POST', '/descuentos/tipos', { nombre: 'Sin valor probe ' + uniq, clase: 'condicion' });
check('una condición sin porcentaje se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoConv.id, alumno_id: h2.id, ...fechas });
const convAsignado = r.json.data;
check('una condición también se asigna a un socio solo, con el porcentaje del tipo', r.status === 201 && convAsignado.porcentaje === 15 && convAsignado.destino === 'alumno', `status ${r.status} ${r.json.message || ''}`);

// Cuota social por familia: una sola para todos
await call('PUT', '/cuotas/configuracion', { social_por: 'familia' });
r = await call('POST', '/alumnos', { nombre: 'Mateo', apellido: apeH, dni: '43' + uniq, fecha_nacimiento: '2016-01-01', familia_id: famH });
const h3 = r.json.data;
check('con cuota social por familia, un hermano nuevo no genera otra', h3?.id > 0 && (await cuotasDe(h3.id, 'social')).length === 0, `status ${r.status}`);
await call('PUT', '/cuotas/configuracion', { social_por: 'socio' });

// En el portal la familia ve un solo importe por mes
r = await call('POST', '/portal-admin/accesos', { nombre: 'Familia Hnos', email: `hnos${uniq}@test.com`, password: PROVISORIA_PORTAL, familia_id: famH });
const accesoH = r.json.data;
const tkH = (await entrar(`hnos${uniq}@test.com`, PROVISORIA_PORTAL)).json.token;
r = await call('GET', `/portal/alumnos/${h1.id}/cuotas`, undefined, tkH);
check('en el portal la cuota social va sumada a la de la actividad: un solo importe por mes',
  r.status === 200 && r.json.data.length === 1 && Number(r.json.data[0].monto_final) === 47000 && r.json.data[0].estado === 'pagada' && r.json.data[0].pagos.length === 2, `status ${r.status} filas=${r.json.data?.length} monto=${r.json.data?.[0]?.monto_final}`);
await call('PUT', '/cuotas/configuracion', { mostrar_social_familias: true });
r = await call('GET', `/portal/alumnos/${h1.id}/cuotas`, undefined, tkH);
check('si el club lo decide, el portal muestra la cuota social aparte', r.status === 200 && r.json.data.length === 2, `filas=${r.json.data?.length}`);
await call('PUT', '/cuotas/configuracion', { mostrar_social_familias: false });
if (accesoH?.id) await call('PUT', `/portal-admin/accesos/${accesoH.id}`, { activo: false });

// ─── Cobrar a una familia: recibo, saldo a favor y anulación ───
// La familia debe la cuota social de Felipe ($ 7.000) y lo que le queda de su actividad ($ 22.500).
const abonado = (c) => (c?.pagos || []).filter(p => !p.anulado).reduce((s, p) => s + Number(p.monto_abonado), 0);
r = await call('GET', `/cobros/familia/${famH}`);
check('para cobrar: lo que debe la familia, en el orden en que se paga (primero la social)',
  r.status === 200 && r.json.data.deuda === 29500 && r.json.data.pendientes.length === 2 && r.json.data.pendientes[0].concepto === 'social' && r.json.data.saldo_a_favor === 0 && r.json.data.medios.length === 3 && r.json.data.ultimo_medio === 'efectivo',
  `status ${r.status} deuda=${r.json.data?.deuda} pendientes=${r.json.data?.pendientes?.length} ultimo=${r.json.data?.ultimo_medio}`);

const cobroParcial = { familia_id: famH, medios: [{ medio: 'efectivo', monto: 10000 }, { medio: 'transferencia', monto: 5000, numero_operacion: `OP-${uniq}-a` }], idempotencia: `probe-${uniq}-a` };
r = await call('POST', '/cobros', cobroParcial);
const reciboParcial = r.json.data;
check('cobro parcial con dos medios: sale un recibo numerado y se imputa de la más vieja a la más nueva',
  r.status === 201 && reciboParcial.numero > 0 && reciboParcial.total === 15000 && reciboParcial.items.length === 2 && reciboParcial.items.find(i => i.concepto === 'social')?.monto === 7000 && reciboParcial.items.find(i => i.concepto === 'actividad')?.monto === 8000 && reciboParcial.a_cuenta === 0 && reciboParcial.medios.length === 2 && reciboParcial.medios[1].numero_operacion === `OP-${uniq}-a`,
  `status ${r.status} ${r.json.message || ''} items=${JSON.stringify(reciboParcial?.items?.map(i => [i.concepto, i.monto]))}`);
r = await call('POST', '/cobros', cobroParcial);
check('el mismo cobro enviado dos veces (doble clic) se carga una sola', r.status === 200 && r.json.repetido === true && r.json.data.id === reciboParcial.id, `status ${r.status} repetido=${r.json.repetido}`);
cH2 = (await cuotasDe(h2.id))[0];
check('la cuota social quedó pagada y la actividad con lo que falta', (await cuotasDe(h2.id, 'social'))[0].estado === 'pagada' && cH2.estado === 'pendiente' && abonado(cH2) === 8000, `abonado=${abonado(cH2)} estado=${cH2.estado}`);
r = await call('GET', `/tesoreria/movimientos?desde=${hoyStr}&hasta=${hoyStr}`);
let movsH = (r.json.data || []).filter(m => (m.descripcion || '').includes(apeH));
check('cada parte del cobro entra a tesorería en la caja de su medio',
  movsH.some(m => Number(m.monto) === 3000 && m.caja.id === cajaEf.id && m.cuenta.id === ctaIngreso.id) && movsH.some(m => Number(m.monto) === 5000 && m.caja.id === cajaBa.id && m.cuenta.id === ctaIngreso.id),
  `montos=${movsH.map(m => `${m.monto}@${m.caja.nombre}`)}`);

r = await call('GET', `/cuotas/${socialH2.id}`);
const pagoSocial = (r.json.data?.pagos || []).find(p => !p.anulado);
check('cada pago dice de qué recibo es', pagoSocial?.recibo?.numero === reciboParcial.numero, `recibo=${pagoSocial?.recibo?.numero}`);
r = await call('PATCH', `/cuotas/pagos/${pagoSocial?.id}/anular`);
check('un pago de un recibo que cubre varias cuotas no se anula suelto', r.status === 400 && /recibo/.test(r.json.message || ''), `status ${r.status} ${r.json.message || ''}`);

// Paga de más: lo que sobra queda a favor
const cajasAntes = await saldosTes();
r = await call('POST', '/cobros', { familia_id: famH, medios: [{ medio: 'transferencia', monto: 20000 }], idempotencia: `probe-${uniq}-b` });
const reciboDeMas = r.json.data;
check('pagar de más: cancela lo que debía y el resto queda a favor',
  r.status === 201 && reciboDeMas.items.length === 1 && reciboDeMas.items[0].monto === 14500 && reciboDeMas.a_cuenta === 5500 && reciboDeMas.saldo_disponible === 5500 && reciboDeMas.numero === reciboParcial.numero + 1,
  `status ${r.status} a_cuenta=${reciboDeMas?.a_cuenta} numero=${reciboDeMas?.numero}`);
r = await call('GET', `/familias/${famH}`);
check('la familia queda sin deuda y con saldo a favor', r.json.data.cuenta.deuda === 0 && r.json.data.cuenta.saldoAFavor === 5500 && (await call('GET', `/cobros/familia/${famH}`)).json.data.saldo_a_favor === 5500, `cuenta=${JSON.stringify(r.json.data?.cuenta)}`);
const ctaACuenta = (await call('GET', '/tesoreria/config')).json.data.cuentas.find(c => c.clave === 'pagos_a_cuenta');
r = await call('GET', `/tesoreria/movimientos?desde=${hoyStr}&hasta=${hoyStr}`);
check('en tesorería el sobrante entra a la cuenta «Pagos a cuenta»',
  !!ctaACuenta && (r.json.data || []).some(m => m.origen === 'saldo_a_favor' && Number(m.monto) === 5500 && m.cuenta.id === ctaACuenta.id && m.caja.id === cajaBa.id && (m.descripcion || '').includes(apeH)),
  `cuenta=${ctaACuenta?.nombre}`);

// Nace una cuota nueva: el saldo a favor se usa solo
r = await call('POST', `/talleres/${grupoPre.id}/inscribir`, { alumno_id: h3.id });
const socialH3 = (await cuotasDe(h3.id, 'social'))[0];
check('el saldo a favor se aplica solo a las cuotas que nacen después',
  r.status === 201 && r.json.cuotasGeneradas === 2 && abonado(socialH3) === 5500 && socialH3.pagos.some(p => p.metodo_pago === 'saldo_a_favor') && Number((await cuotasDe(h3.id))[0]?.monto_final) === 15000,
  `generadas=${r.json.cuotasGeneradas} abonado=${abonado(socialH3)}`);
r = await call('GET', `/cobros/familia/${famH}`);
check('y la familia queda sin saldo a favor', r.json.data.saldo_a_favor === 0 && r.json.data.deuda === 16500, `saldo=${r.json.data?.saldo_a_favor} deuda=${r.json.data?.deuda}`);
r = await call('GET', `/cobros/recibos/${reciboDeMas.id}`);
check('el recibo muestra en qué se usó lo que había sobrado', r.status === 200 && r.json.data.aplicaciones.length === 1 && r.json.data.aplicaciones[0].monto === 5500 && r.json.data.saldo_disponible === 0, `aplicaciones=${JSON.stringify(r.json.data?.aplicaciones)}`);
const cajasConSaldoUsado = await saldosTes();
check('usar el saldo a favor no mueve la caja: solo cambia de cuenta', cerca(cajasConSaldoUsado.ba, cajasAntes.ba + 20000) && cerca(cajasConSaldoUsado.ef, cajasAntes.ef), `banco ${cajasAntes.ba} → ${cajasConSaldoUsado.ba}`);

// Anular el recibo
r = await call('POST', `/cobros/recibos/${reciboDeMas.id}/anular`, { motivo: 'x' });
check('anular un recibo pide un motivo', r.status === 400, `status ${r.status}`);
r = await call('POST', `/cobros/recibos/${reciboDeMas.id}/anular`, { motivo: 'Transferencia rechazada por el banco' });
check('anular un recibo: queda registrado con su motivo y sus cuotas vuelven a pendiente',
  r.status === 200 && r.json.data.anulado === true && r.json.data.motivo_anulacion === 'Transferencia rechazada por el banco' && r.json.data.saldo_disponible === 0 && /1 cuota volvió/.test(r.json.message || ''),
  `status ${r.status} ${r.json.message || ''}`);
r = await call('GET', `/cobros/familia/${famH}`);
check('se desaplica también lo pagado con su saldo a favor: vuelve toda la deuda', r.json.data.deuda === 36500 && r.json.data.saldo_a_favor === 0 && abonado((await cuotasDe(h3.id, 'social'))[0]) === 0, `deuda=${r.json.data?.deuda}`);
const cajasDespues = await saldosTes();
check('en tesorería la anulación deja las cajas como estaban', cerca(cajasDespues.ba, cajasAntes.ba) && cerca(cajasDespues.ef, cajasAntes.ef), `banco ${cajasAntes.ba} → ${cajasDespues.ba}`);
r = await call('POST', `/cobros/recibos/${reciboDeMas.id}/anular`, { motivo: 'otra vez, por las dudas' });
check('un recibo no se anula dos veces', r.status === 400, `status ${r.status}`);

r = await call('POST', '/cobros', { familia_id: famH, cuota_ids: [cH2.id], medios: [{ medio: 'efectivo', monto: 14500 }] });
check('cobrar solo las cuotas elegidas; el número de un recibo anulado no se vuelve a usar', r.status === 201 && r.json.data.numero === reciboDeMas.numero + 1 && r.json.data.items.length === 1 && r.json.data.items[0].cuota_id === cH2.id, `status ${r.status} numero=${r.json.data?.numero}`);
r = await call('POST', '/cobros', { familia_id: famH, cuota_ids: [cuotaA.id], medios: [{ medio: 'efectivo', monto: 100 }] });
check('no se cobra una cuota de otra familia (409)', r.status === 409, `status ${r.status}`);
r = await call('POST', '/cobros', { familia_id: famH, medios: [{ medio: 'cheque', monto: 100 }] });
check('un medio de pago que no existe se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/cobros', { familia_id: famH, medios: [] });
check('un cobro sin medio de pago se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/cobros', { familia_id: 999999, medios: [{ medio: 'efectivo', monto: 100 }] });
check('cobrarle a una familia que no existe devuelve 404', r.status === 404, `status ${r.status}`);

// El QR del recibo
r = await call('GET', `/cobros/verificar/${reciboParcial.codigo}`, undefined, '');
check('verificación pública del recibo (QR): sin login y sin datos de más',
  r.status === 200 && r.json.data.numero === reciboParcial.numero && r.json.data.total === 15000 && r.json.data.anulado === false && r.json.data.items.every(i => i.alumno === 'Felipe') && !('codigo' in r.json.data) && !('responsable' in r.json.data),
  `status ${r.status}`);
check('en el recibo que ve la familia la cuota social va sumada a la actividad: un solo renglón',
  r.json.data?.items.length === 1 && r.json.data.items[0].monto === 15000 && r.json.data.items[0].descripcion.includes('Preliga'), `items=${JSON.stringify(r.json.data?.items)}`);
r = await call('GET', `/cobros/recibos/${reciboParcial.id}`);
check('el recibo, puertas adentro, trae el teléfono y el mail del titular para mandárselo',
  r.status === 200 && !!r.json.data?.responsable && 'telefono' in r.json.data.responsable && 'email' in r.json.data.responsable, `status ${r.status} responsable=${JSON.stringify(r.json.data?.responsable)}`);
r = await call('GET', `/cobros/verificar/${reciboDeMas.codigo}`, undefined, '');
check('un recibo anulado figura como anulado al verificarlo', r.status === 200 && r.json.data.anulado === true, `status ${r.status}`);
r = await call('GET', `/cobros/verificar/${'0'.repeat(32)}`, undefined, '');
check('un código inventado es inválido (404)', r.status === 404, `status ${r.status}`);

r = await call('GET', `/cobros/recibos?familia_id=${famH}`);
check('recibos de la familia: del más nuevo al más viejo, con los anulados', r.status === 200 && r.json.data.length >= 5 && r.json.data[0].numero > r.json.data[1].numero && r.json.data.some(x => x.anulado), `n=${r.json.data?.length}`);
r = await call('GET', '/cobros/deudores');
const deudorH = (r.json.data || []).find(d => d.familia.id === famH);
check('deudores por familia: cuánto debe, quiénes y a quién llamar',
  r.status === 200 && deudorH?.deuda === 22000 && deudorH.socios.includes('Mateo') && deudorH.responsable?.telefono === '2235' + uniq && typeof r.json.mensaje === 'string' && r.json.mensaje.includes('{monto}'),
  `deuda=${deudorH?.deuda} socios=${deudorH?.socios}`);

// Precios y reglas es un permiso aparte: ni quien genera cuotas ni quien arma los grupos lo tiene por eso
r = await call('POST', '/roles', { nombre: 'Cobrador probe ' + uniq, alcance: 'todo', permisos: ['cuotas.cobrar', 'cuotas.ajustar', 'descuentos.ver', 'actividades.gestionar'] });
const rolCob = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Cob Probe', email: `cob${uniq}@test.com`, password: PROVISORIA, rol_id: rolCob?.id });
const usrCob = r.json.data;
const tkCob = (await entrar(`cob${uniq}@test.com`)).json.token;
r = await call('GET', '/precios', undefined, tkCob);
check('quien ve cuotas ve la tabla de precios', r.status === 200, `status ${r.status}`);
r = await call('POST', '/precios', { concepto: 'social', monto: 1, vigente_desde: mesSig }, tkCob);
check('sin el permiso de precios y reglas no se carga un precio (403)', r.status === 403, `status ${r.status}`);
r = await call('PUT', '/cuotas/configuracion', { dia_vencimiento: 5 }, tkCob);
check('ni se cambia la configuración de cuotas (403)', r.status === 403, `status ${r.status}`);
r = await call('PUT', `/descuentos/tipos/${tipoHermano.id}`, { porcentaje: 10 }, tkCob);
check('ni se cambia el porcentaje de una regla (403)', r.status === 403, `status ${r.status}`);
r = await call('PUT', `/talleres/${grupoPre.id}`, { precio: 1 }, tkCob);
check('ni se cambia el precio de un grupo desde su ficha (403)', r.status === 403, `status ${r.status}`);
r = await call('PUT', `/talleres/${grupoPre.id}`, { cupo_maximo: 21 }, tkCob);
check('pero sí puede editar el grupo', r.status === 200 && r.json.data.cupo_maximo === 21, `status ${r.status}`);
r = await call('POST', '/descuentos', { tipo_descuento_id: tipoBeca.id, alumno_id: h1.id, porcentaje: 10, motivo: 'x', ...fechas }, tkCob);
check('quien solo ve descuentos no otorga una beca (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', `/cuotas/familia/${famH}/recalcular`, {}, tkCob);
check('quien puede generar cuotas puede recalcular las de una familia', r.status === 200, `status ${r.status}`);
r = await call('POST', `/cobros/recibos/${reciboParcial.id}/anular`, { motivo: 'no debería poder' }, tkCob);
check('quien cobra no anula un recibo si no tiene ese permiso (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', '/cobros', { familia_id: famH, medios: [{ medio: 'efectivo', monto: 1000 }] }, tkCob);
check('y quien tiene el permiso de cobrar, cobra', r.status === 201 && r.json.data.registrado_por?.nombre === 'Cob Probe', `status ${r.status}`);
if (usrCob?.id) await call('DELETE', `/usuarios/${usrCob.id}`);
if (rolCob?.id) await call('PUT', `/roles/${rolCob.id}`, { activo: false });

// Se deja todo dado de baja: socios, descuentos, grupos, disciplinas y sede
await call('PUT', '/cuotas/configuracion', { generacion_automatica: false });
for (const d of [becaFija, convAsignado]) if (d?.id) await call('PATCH', `/descuentos/${d.id}/desactivar`, {});
if (tipoConv?.id) await call('PUT', `/descuentos/tipos/${tipoConv.id}`, { activo: false });
for (const a of [h1, h2, h3]) if (a?.id) await call('DELETE', `/alumnos/${a.id}`);
for (const g of [grupoLiga, grupoPre, grupoArq]) if (g?.id) await call('DELETE', `/talleres/${g.id}`);
r = await call('PUT', `/actividades/disciplinas/${disc.id}`, { activo: false });
check('con sus grupos dados de baja, la disciplina se puede dar de baja', r.status === 200 && r.json.data.activo === false, `status ${r.status} ${r.json.message || ''}`);
if (discOtra?.id) await call('PUT', `/actividades/disciplinas/${discOtra.id}`, { activo: false });
if (sede?.id) await call('PUT', `/actividades/sedes/${sede.id}`, { activo: false });

// ─── Roles y permisos ───
r = await call('GET', '/auth/me');
check('la sesión informa permisos y alcance', Array.isArray(r.json.user?.permisos) && r.json.user.permisos.includes('roles.gestionar') && r.json.user.alcance === 'todo', `status ${r.status}`);

r = await call('GET', '/roles/catalogo');
const totalPermisos = (r.json.data || []).reduce((a, m) => a + m.permisos.length, 0);
check('catálogo de permisos disponible', r.status === 200 && totalPermisos > 15, `status ${r.status} permisos=${totalPermisos}`);

// El frontend tiene una copia de las claves para tipar: tiene que coincidir con el catálogo del backend
{
  const { readFileSync } = await import('node:fs');
  const delBack = (r.json.data || []).flatMap(m => m.permisos.map(p => p.clave)).sort();
  let delFront = [];
  try { delFront = [...readFileSync(new URL('../../frontend/src/shared/permisos.ts', import.meta.url), 'utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(m => m[1]).sort(); } catch { /* sin frontend al lado: falla la prueba */ }
  const sobran = delFront.filter(p => !delBack.includes(p));
  const faltan = delBack.filter(p => !delFront.includes(p));
  check('las claves de permisos del frontend coinciden con el catálogo', sobran.length === 0 && faltan.length === 0, `faltan en el frontend: [${faltan}] · sobran: [${sobran}]`);
}

r = await call('GET', '/roles');
const rpRoles = r.json.data || [];
const rpAdmin = rpRoles.find(x => x.nombre === 'admin');
const rpSuper = rpRoles.find(x => x.nombre === 'superadmin');
const rpSocio = rpRoles.find(x => x.nombre === 'socio');
check('lista de roles con sus permisos', r.status === 200 && rpSuper?.permisos.length === totalPermisos && rpAdmin?.permisos.length > 10 && rpSocio?.permisos.length === 0,
  `super=${rpSuper?.permisos.length} admin=${rpAdmin?.permisos.length} socio=${rpSocio?.permisos.length}`);

r = await call('POST', '/roles', { nombre: 'Tesorería probe ' + uniq, descripcion: 'rol de prueba', alcance: 'todo', permisos: ['cuotas.cobrar'] });
const rolTeso = r.json.data;
check('crear rol propio', r.status === 201 && rolTeso?.tipo === 'propio', `status ${r.status}`);
check('cobrar implica ver cuotas y poder buscar alumnos y talleres: se agregan solos', rolTeso?.permisos.length === 4 && ['cuotas.ver', 'cuotas.cobrar', 'socios.ver', 'actividades.ver'].every(p => rolTeso.permisos.includes(p)), `permisos=${rolTeso?.permisos}`);

r = await call('POST', '/roles', { nombre: 'tesorería PROBE ' + uniq, alcance: 'todo', permisos: [] });
check('nombre de rol repetido (sin distinguir mayúsculas) → 409', r.status === 409, `status ${r.status}`);

r = await call('POST', '/roles', { nombre: 'Rol malo ' + uniq, alcance: 'todo', permisos: ['no.existe'] });
check('permiso que no existe en el catálogo → 400', r.status === 400, `status ${r.status}`);

r = await call('POST', '/usuarios', { nombre: 'Teso Probe', email: `teso${uniq}@test.com`, password: PROVISORIA, rol_id: rolTeso.id });
const usrTeso = r.json.data;
check('crear usuario con un rol propio', r.status === 201, `status ${r.status}`);

r = await entrar(`teso${uniq}@test.com`);
const tkTeso = r.json.token;
check('el login de ese usuario trae los permisos de su rol', r.status === 200 && r.json.user.permisos.length === 4 && r.json.user.alcance === 'todo', `permisos=${r.json.user?.permisos}`);

r = await call('GET', '/cuotas', undefined, tkTeso);
check('rol propio: puede lo que tiene tildado (ver cuotas)', r.status === 200, `status ${r.status}`);
r = await call('GET', '/profesores', undefined, tkTeso);
check('rol propio: no puede lo que no tiene tildado (profesores → 403)', r.status === 403, `status ${r.status}`);
r = await call('PATCH', '/cuotas/pagos/999999/anular', undefined, tkTeso);
check('rol propio: poder cobrar no alcanza para anular un cobro (403)', r.status === 403, `status ${r.status}`);
r = await call('GET', '/roles', undefined, tkTeso);
check('rol propio: no entra a roles y permisos (403)', r.status === 403, `status ${r.status}`);
r = await call('GET', '/tesoreria/resumen', undefined, tkTeso);
check('quien no tiene el permiso no ve tesorería (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id }, tkTeso);
check('ni carga movimientos (403)', r.status === 403, `status ${r.status}`);
r = await call('GET', '/mis-cursos', undefined, tkTeso);
check('un rol que ve todo el club no usa la vista "mis cursos" (403)', r.status === 403, `status ${r.status}`);

r = await call('PUT', `/roles/${rolTeso.id}`, { permisos: ['cuotas.cobrar', 'cuotas.anular_cobro', 'personal.ver'] });
check('editar los permisos de un rol', r.status === 200 && r.json.data.permisos.length === 6, `status ${r.status} permisos=${r.json.data?.permisos}`);
r = await call('GET', '/profesores', undefined, tkTeso);
check('un permiso nuevo aplica al instante, sin volver a entrar', r.status === 200, `status ${r.status}`);

await call('PUT', `/roles/${rolTeso.id}`, { permisos: ['cuotas.cobrar'] });
r = await call('GET', '/profesores', undefined, tkTeso);
check('quitar un permiso también aplica al instante', r.status === 403, `status ${r.status}`);

await call('PUT', `/roles/${rolTeso.id}`, { permisos: ['cuotas.cobrar', 'personal.ver'] });
r = await call('GET', '/profesores', undefined, tkTeso);
check('volver a dar un permiso que se había quitado funciona', r.status === 200, `status ${r.status}`);

r = await call('PUT', `/roles/${rpSuper.id}`, { permisos: [] });
check('un rol del sistema no se modifica (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/roles/${rpAdmin.id}`, { nombre: 'otro nombre ' + uniq });
check('a un rol de base no se le cambia el nombre (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/roles/${rpAdmin.id}`, { activo: false });
check('un rol de base no se da de baja (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/roles/${rolTeso.id}`, { activo: false });
check('no se da de baja un rol que tiene usuarios activos (400)', r.status === 400, `status ${r.status}`);

// Sin escalada de permisos
await call('PUT', `/roles/${rolTeso.id}`, { permisos: ['cuotas.cobrar', 'usuarios.gestionar'] });
r = await call('POST', '/usuarios', { nombre: 'Escalada Probe', email: `esc${uniq}@test.com`, password: PROVISORIA, rol_id: rpSuper.id }, tkTeso);
check('sin escalada: no se asigna un rol con más permisos que los propios (403)', r.status === 403, `status ${r.status}`);
r = await call('GET', '/usuarios', undefined, tkTeso);
const rpIdSuper = (r.json.data || []).find(u => u.email === 'admin@argdelsud.com')?.id;
r = await call('PUT', `/usuarios/${rpIdSuper}`, { password: 'hackeado-12345' }, tkTeso);
check('sin escalada: no se le cambia la contraseña a un superadmin (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', '/auth/login', { email: 'admin@argdelsud.com', password: CLAVE_ADMIN }, '');
check('la contraseña del superadmin sigue siendo la misma', r.status === 200, `status ${r.status}`);
r = await call('POST', '/usuarios', { nombre: 'Par Probe', email: `par${uniq}@test.com`, password: PROVISORIA, rol_id: rolTeso.id }, tkTeso);
const usrPar = r.json.data;
check('sí puede crear un usuario con su mismo rol', r.status === 201, `status ${r.status}`);

// Baja del rol
await call('DELETE', `/usuarios/${usrTeso.id}`);
if (usrPar?.id) await call('DELETE', `/usuarios/${usrPar.id}`);
r = await call('PUT', `/roles/${rolTeso.id}`, { activo: false });
check('un rol sin usuarios activos se da de baja', r.status === 200 && r.json.data.activo === false, `status ${r.status}`);
r = await call('GET', '/usuarios/roles');
check('un rol dado de baja no se ofrece al crear usuarios', r.status === 200 && !r.json.data.some(x => x.id === rolTeso.id), `status ${r.status}`);
r = await call('POST', '/usuarios', { nombre: 'Tarde Probe', email: `tarde${uniq}@test.com`, password: PROVISORIA, rol_id: rolTeso.id });
check('no se asigna un rol dado de baja (400)', r.status === 400, `status ${r.status}`);

// Rol propio que ve "solo sus grupos"
r = await call('POST', '/roles', { nombre: 'Ayudante probe ' + uniq, alcance: 'asignados', permisos: ['asistencia.tomar', 'actividades.ver', 'socios.ver'] });
const rolAyu = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Ayu Probe', email: `ayu${uniq}@test.com`, password: PROVISORIA, rol_id: rolAyu?.id });
const usrAyu = r.json.data;
check('rol propio con alcance "sus grupos": el usuario recibe su ficha sola', r.status === 201 && !!usrAyu?.profesor?.id, `status ${r.status}`);
r = await entrar(`ayu${uniq}@test.com`);
const tkAyu = r.json.token;
r = await call('GET', '/mis-cursos', undefined, tkAyu);
check('ese usuario entra a "mis cursos"', r.status === 200, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkAyu);
check('y no ve alumnos de grupos que no son suyos', r.status === 200 && r.json.data.length === 0, `status ${r.status} n=${r.json.data?.length}`);
if (usrAyu?.id) await call('DELETE', `/usuarios/${usrAyu.id}`);
if (usrAyu?.profesor?.id) await call('DELETE', `/profesores/${usrAyu.profesor.id}`);
if (rolAyu?.id) await call('PUT', `/roles/${rolAyu.id}`, { activo: false });

// ─── Seguridad de las cuentas ───
// Contraseñas, bloqueo por intentos y verificación en dos pasos (database/16_seguridad_cuentas.sql)
const emailSeg = `seg${uniq}@test.com`;
const CLAVE_SEG = 'definitiva-seg-01';
const entrarSeg = (password) => call('POST', '/auth/login', { email: emailSeg, password }, '');
r = await call('POST', '/roles', { nombre: 'Seguro probe ' + uniq, alcance: 'todo', permisos: ['socios.ver'] });
const rolSeg = r.json.data;
check('un rol nuevo no exige los dos pasos', r.status === 201 && rolSeg?.exige_2fa === false, `status ${r.status} exige=${rolSeg?.exige_2fa}`);

r = await call('POST', '/usuarios', { nombre: 'Seg Probe', email: emailSeg, password: 'corta1234', rol_id: rolSeg?.id });
check('contraseña de menos de 10 caracteres: rechazada (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/usuarios', { nombre: 'Seg Probe', email: emailSeg, password: '1234567890', rol_id: rolSeg?.id });
check('contraseña de las más usadas: rechazada (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/usuarios', { nombre: 'Seg Probe', email: emailSeg, password: `seg${uniq}-clave`, rol_id: rolSeg?.id });
check('contraseña que contiene el email: rechazada (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/usuarios', { nombre: 'Seg Probe', email: emailSeg, password: PROVISORIA, rol_id: rolSeg?.id });
const usrSeg = r.json.data;
check('usuario nuevo: queda con el cambio de contraseña pendiente', r.status === 201 && usrSeg?.debe_cambiar_password === true, `status ${r.status} debe=${usrSeg?.debe_cambiar_password}`);

r = await entrarSeg(PROVISORIA);
let tkSeg = r.json.token;
check('primer ingreso con la contraseña provisoria: entra, pero con el cambio pendiente', r.status === 200 && r.json.user?.debeCambiarPassword === true, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkSeg);
check('con el cambio pendiente no se usa el sistema (403 cambiar_password)', r.status === 403 && r.json.codigo === 'cambiar_password', `status ${r.status} codigo=${r.json.codigo}`);
r = await call('GET', '/auth/me', undefined, tkSeg);
check('pero sí responde /auth/me, que es lo que usa la pantalla', r.status === 200 && r.json.user?.debeCambiarPassword === true, `status ${r.status}`);
r = await call('POST', '/auth/cambiar-password', { actual: 'no-es-la-mia-123', nueva: CLAVE_SEG }, tkSeg);
check('cambiar la contraseña pide la actual: si está mal, no la cambia (400)', r.status === 400 && /actual/.test(r.json.message || ''), `status ${r.status}`);
r = await call('POST', '/auth/cambiar-password', { actual: PROVISORIA, nueva: PROVISORIA }, tkSeg);
check('la contraseña nueva no puede ser la misma (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/auth/cambiar-password', { actual: PROVISORIA, nueva: 'cortita' }, tkSeg);
check('ni una corta (400)', r.status === 400, `status ${r.status}`);
await esperar(2100);
r = await call('POST', '/auth/cambiar-password', { actual: PROVISORIA, nueva: CLAVE_SEG }, tkSeg);
const tkSegViejo = tkSeg;
tkSeg = r.json.token;
check('elige su contraseña: recibe una sesión nueva y ya no tiene nada pendiente', r.status === 200 && !!tkSeg && r.json.user?.debeCambiarPassword === false, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkSeg);
check('con la sesión nueva ya trabaja', r.status === 200, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkSegViejo);
check('la sesión anterior al cambio de contraseña deja de valer (401)', r.status === 401, `status ${r.status}`);
r = await entrarSeg(PROVISORIA);
check('la contraseña provisoria ya no sirve', r.status === 401, `status ${r.status}`);
r = await entrarSeg(CLAVE_SEG);
check('entra con la contraseña que eligió', r.status === 200 && r.json.user?.debeCambiarPassword === false, `status ${r.status}`);

// Bloqueo: cinco intentos fallidos seguidos bloquean la cuenta
const estados = [];
for (let i = 0; i < 5; i++) estados.push((await entrarSeg('no-es-esta-clave')).status);
check('cuatro intentos fallidos dan 401 y el quinto bloquea la cuenta (429)', estados.join(',') === '401,401,401,401,429', `estados ${estados.join(',')}`);
r = await entrarSeg(CLAVE_SEG);
check('con la cuenta bloqueada no entra ni la contraseña correcta', r.status === 429 && r.json.codigo === 'cuenta_bloqueada' && /minuto/.test(r.json.message || ''), `status ${r.status} ${r.json.message}`);
r = await call('GET', '/usuarios');
check('el administrador ve la cuenta bloqueada', !!(r.json.data || []).find(u => u.id === usrSeg?.id)?.bloqueado_hasta, 'sin bloqueado_hasta');
r = await call('GET', '/auditoria?accion=cuenta_bloqueada&limit=20');
check('el bloqueo queda en la auditoría', (r.json.data || []).some(l => l.entidad_id === usrSeg?.id), `n=${r.json.data?.length}`);
r = await call('GET', '/auditoria?accion=login_fallido&limit=50');
check('y también cada intento fallido', (r.json.data || []).filter(l => l.entidad_id === usrSeg?.id).length >= 5, `n=${(r.json.data || []).filter(l => l.entidad_id === usrSeg?.id).length}`);
r = await call('PUT', `/usuarios/${usrSeg?.id}`, { desbloquear: true });
check('el administrador la desbloquea', r.status === 200 && !r.json.data?.bloqueado_hasta, `status ${r.status}`);
r = await entrarSeg(CLAVE_SEG);
tkSeg = r.json.token;
check('desbloqueada, vuelve a entrar', r.status === 200 && !!tkSeg, `status ${r.status}`);

// Verificación en dos pasos
const distinto = (codigo) => String((Number(codigo) + 1) % 1e6).padStart(6, '0');
r = await call('POST', '/auth/2fa/iniciar', {}, tkSeg);
let secretoSeg = r.json.data?.secreto;
check('dos pasos: al empezar entrega la clave para la app', r.status === 200 && /^[A-Z2-7]{16,}$/.test(secretoSeg || '') && (r.json.data?.url || '').startsWith('otpauth://totp/'), `status ${r.status}`);
r = await call('GET', '/auth/cuenta', undefined, tkSeg);
check('todavía no quedan activos: falta confirmar el primer código', r.status === 200 && r.json.data?.dosPasos === false, `status ${r.status} dosPasos=${r.json.data?.dosPasos}`);
let pasoSeg = pasoActual();
r = await call('POST', '/auth/2fa/activar', { codigo: distinto(codigoDeLaApp(secretoSeg, pasoSeg)) }, tkSeg);
check('con un código equivocado no se activan (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/auth/2fa/activar', { codigo: codigoDeLaApp(secretoSeg, pasoSeg) }, tkSeg);
let codigosSeg = r.json.data?.codigos || [];
check('con el código de la app se activan y entrega 8 códigos de recuperación', r.status === 200 && codigosSeg.length === 8 && new Set(codigosSeg).size === 8 && r.json.user?.dosPasos === true, `status ${r.status} n=${codigosSeg.length}`);

r = await entrarSeg(CLAVE_SEG);
let desafio = r.json.desafio;
check('con dos pasos, la contraseña sola no abre la sesión: pide el código', r.status === 200 && r.json.requiere2fa === true && !!desafio && !r.json.token, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, desafio);
check('lo que se entrega entre un paso y otro no sirve como sesión (401)', r.status === 401, `status ${r.status}`);
r = await call('POST', '/auth/2fa/verificar', { desafio: 'x'.repeat(40), codigo: codigoDeLaApp(secretoSeg, pasoSeg + 1) }, '');
check('segundo paso sin haber puesto la contraseña: rechazado (401)', r.status === 401, `status ${r.status}`);
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: distinto(codigoDeLaApp(secretoSeg, pasoSeg + 1)) }, '');
check('código equivocado: no entra (401)', r.status === 401, `status ${r.status}`);
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: codigoDeLaApp(secretoSeg, pasoSeg) }, '');
check('un código que ya se usó no sirve otra vez (401)', r.status === 401, `status ${r.status}`);
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: codigoDeLaApp(secretoSeg, pasoSeg + 1) }, '');
check('con el código siguiente de la app entra', r.status === 200 && !!r.json.token && r.json.user?.dosPasos === true, `status ${r.status} ${r.json.message || ''}`);
tkSeg = r.json.token || tkSeg;

desafio = (await entrarSeg(CLAVE_SEG)).json.desafio;
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: codigosSeg[0] }, '');
check('sin el teléfono se entra con un código de recuperación, y avisa cuántos quedan', r.status === 200 && r.json.codigosRestantes === 7, `status ${r.status} restantes=${r.json.codigosRestantes}`);
desafio = (await entrarSeg(CLAVE_SEG)).json.desafio;
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: codigosSeg[0] }, '');
check('cada código de recuperación sirve una sola vez (401)', r.status === 401, `status ${r.status}`);
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: codigosSeg[1].replace(/-/g, '').toLowerCase() }, '');
check('se acepta escrito sin guiones y en minúsculas', r.status === 200 && r.json.codigosRestantes === 6, `status ${r.status} restantes=${r.json.codigosRestantes}`);
tkSeg = r.json.token || tkSeg;
r = await call('POST', '/auth/2fa/codigos', { password: CLAVE_SEG }, tkSeg);
const codigosNuevos = r.json.data?.codigos || [];
check('se pueden pedir códigos de recuperación nuevos', r.status === 200 && codigosNuevos.length === 8, `status ${r.status}`);
desafio = (await entrarSeg(CLAVE_SEG)).json.desafio;
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: codigosSeg[2] }, '');
check('y los anteriores dejan de valer (401)', r.status === 401, `status ${r.status}`);
r = await call('POST', '/auth/2fa/verificar', { desafio, codigo: codigosNuevos[0] }, '');
check('los nuevos sí', r.status === 200, `status ${r.status}`);
tkSeg = r.json.token || tkSeg;
r = await call('POST', '/auth/2fa/desactivar', { password: 'no-es-esta-clave' }, tkSeg);
check('desactivar los dos pasos pide la contraseña (400 si está mal)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/auth/2fa/desactivar', { password: CLAVE_SEG }, tkSeg);
check('con la contraseña se desactivan', r.status === 200 && r.json.user?.dosPasos === false, `status ${r.status}`);
r = await entrarSeg(CLAVE_SEG);
tkSeg = r.json.token;
check('y vuelve a entrar solo con la contraseña', r.status === 200 && !!tkSeg && !r.json.requiere2fa, `status ${r.status}`);

// Un rol puede exigir los dos pasos
r = await call('PUT', `/roles/${rolSeg?.id}`, { exige_2fa: true });
check('a un rol se le puede exigir la verificación en dos pasos', r.status === 200 && r.json.data?.exige_2fa === true, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkSeg);
check('quien tiene ese rol y no los activó no usa el sistema (403 activar_2fa)', r.status === 403 && r.json.codigo === 'activar_2fa', `status ${r.status} codigo=${r.json.codigo}`);
r = await call('GET', '/auth/me', undefined, tkSeg);
check('y la pantalla lo sabe por /auth/me', r.status === 200 && r.json.user?.debeActivar2fa === true, `status ${r.status}`);
secretoSeg = (await call('POST', '/auth/2fa/iniciar', {}, tkSeg)).json.data?.secreto;
r = await call('POST', '/auth/2fa/activar', { codigo: codigoDeLaApp(secretoSeg, pasoActual()) }, tkSeg);
check('los activa y deja de tener pendientes', r.status === 200 && r.json.user?.debeActivar2fa === false, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkSeg);
check('y ya puede trabajar', r.status === 200, `status ${r.status}`);
r = await call('POST', '/auth/2fa/desactivar', { password: CLAVE_SEG }, tkSeg);
check('si el rol los exige, no se pueden desactivar (400)', r.status === 400, `status ${r.status}`);
// La sesión tiene que ser de más de un segundo antes: es el margen con el que se compara
await esperar(1100);
r = await call('PUT', `/usuarios/${usrSeg?.id}`, { reiniciar_2fa: true });
check('si pierde el teléfono, el administrador se los reinicia', r.status === 200 && r.json.data?.totp_activo === false, `status ${r.status} totp=${r.json.data?.totp_activo}`);
r = await call('GET', '/alumnos', undefined, tkSeg);
check('al reiniciárselos, las sesiones que tenía abiertas dejan de valer (401)', r.status === 401, `status ${r.status}`);
await esperar(1100);
tkSeg = (await entrarSeg(CLAVE_SEG)).json.token;
r = await call('GET', '/alumnos', undefined, tkSeg);
check('y al volver a entrar tiene que activarlos de nuevo (403 activar_2fa)', r.status === 403 && r.json.codigo === 'activar_2fa', `status ${r.status}`);
r = await call('PUT', `/roles/${rolSeg?.id}`, { exige_2fa: false });
r = await call('GET', '/alumnos', undefined, tkSeg);
check('si el rol deja de exigirlos, sigue trabajando', r.status === 200, `status ${r.status}`);

// El administrador le pone una contraseña nueva: las sesiones abiertas se cierran y tiene que cambiarla
await esperar(2100);
r = await call('PUT', `/usuarios/${usrSeg?.id}`, { password: 'reinicio-admin-01' });
check('el administrador le pone una contraseña provisoria', r.status === 200 && r.json.data?.debe_cambiar_password === true, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkSeg);
check('la sesión que tenía abierta se cierra (401)', r.status === 401, `status ${r.status}`);
r = await entrarSeg(CLAVE_SEG);
check('la contraseña anterior ya no sirve (401)', r.status === 401, `status ${r.status}`);
r = await entrarSeg('reinicio-admin-01');
check('entra con la provisoria y tiene que elegir otra', r.status === 200 && r.json.user?.debeCambiarPassword === true, `status ${r.status}`);

// Los roles del sistema no se editan, salvo para exigirles los dos pasos
r = await call('PUT', `/roles/${rolSuper?.id}`, { exige_2fa: true, descripcion: 'cambiada' });
check('un rol del sistema no se edita (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/roles/${rolSuper?.id}`, { exige_2fa: false });
check('pero sí se decide si exige los dos pasos', r.status === 200 && r.json.data?.exige_2fa === false, `status ${r.status}`);

if (usrSeg?.id) await call('DELETE', `/usuarios/${usrSeg.id}`);
if (rolSeg?.id) await call('PUT', `/roles/${rolSeg.id}`, { activo: false });

// ─── Cierre de mes y arqueo de caja ───
// Al terminar deja todo como estaba: el mes que cierra lo reabre y los arqueos los anula.
const leerCierres = async () => (await call('GET', '/tesoreria/cierres')).json.data;
// Si una corrida anterior se cortó con un mes cerrado, se reabre antes de empezar
for (let i = 0; i < 24; i++) {
  const pendiente = (await leerCierres())?.meses.find(m => m.cierre?.sePuedeReabrir);
  if (!pendiente) break;
  await call('POST', `/tesoreria/cierres/mes/${pendiente.cierre.id}/reabrir`, { motivo: 'Limpieza de una corrida anterior' });
}
r = await call('GET', '/tesoreria/cierres');
let cz = r.json.data;
check('cierres: lista los meses con su estado, las cajas y los arqueos', r.status === 200 && cz?.meses?.[0]?.estado === 'en_curso' && cz.ultimoCerrado === null && cz.cajas.some(c => c.id === cajaEf.id) && Array.isArray(cz.arqueos), `status ${r.status}`);
const mesAnt = cz.actual.mes === 1 ? { anio: cz.actual.anio - 1, mes: 12 } : { anio: cz.actual.anio, mes: cz.actual.mes - 1 };
const finMesAnt = new Date(Date.UTC(mesAnt.anio, mesAnt.mes, 0)).toISOString().slice(0, 10);

// Un usuario que carga movimientos pero no cierra meses
r = await call('POST', '/roles', { nombre: 'Cajero probe ' + uniq, alcance: 'todo', permisos: ['tesoreria.ver', 'tesoreria.cargar'] });
const rolCajero = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Cajero Probe', email: `cajero${uniq}@test.com`, password: PROVISORIA, rol_id: rolCajero?.id });
const usrCajero = r.json.data;
const tkCajero = (await entrar(`cajero${uniq}@test.com`)).json.token;

r = await call('POST', '/tesoreria/cierres/mes', mesAnt, tkCajero);
check('cerrar un mes pide su propio permiso (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', '/tesoreria/cierres/mes', cz.actual);
check('el mes en curso no se puede cerrar (400)', r.status === 400 && /todavía no terminó/.test(r.json.message || ''), `status ${r.status} ${r.json.message}`);
r = await call('POST', '/tesoreria/cierres/mes', { ...mesAnt, observaciones: 'Cierre de prueba' });
const cierreMes = r.json.data;
check('cerrar el mes anterior guarda la foto: saldos por caja, ingresos y egresos', r.status === 201 && Array.isArray(cierreMes?.saldos) && cierreMes.saldos.some(s => s.caja_id === cajaEf.id) && Array.isArray(cierreMes.totales) && cierreMes.ingresos !== undefined, `status ${r.status} ${r.json.message || ''}`);
r = await call('POST', '/tesoreria/cierres/mes', mesAnt);
check('un mes cerrado no se cierra dos veces (400)', r.status === 400 && /ya está cerrado/.test(r.json.message || ''), `status ${r.status} ${r.json.message}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id, fecha: finMesAnt, descripcion: 'Tarde probe ' + uniq });
check('no se cargan movimientos con fecha de un mes cerrado (400, y dice qué hacer)', r.status === 400 && /cerrada hasta/.test(r.json.message || ''), `status ${r.status} ${r.json.message}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id, fecha: `${mesAnt.anio - 1}-06-15` });
check('ni de un mes anterior al cerrado (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id, descripcion: 'Abierto probe ' + uniq });
check('en el mes abierto se sigue cargando normalmente', r.status === 201, `status ${r.status}`);
if (r.json.data?.id) await call('POST', `/tesoreria/movimientos/${r.json.data.id}/anular`, { motivo: 'Prueba automática' });
r = await call('GET', '/tesoreria/config');
check('la configuración informa hasta qué mes está cerrado', r.json.data?.cerradoHasta?.mes === mesAnt.mes && r.json.data?.cerradoHasta?.anio === mesAnt.anio, JSON.stringify(r.json.data?.cerradoHasta));
const cajaEfCfg = r.json.data.cajas.find(c => c.id === cajaEf.id);
r = await call('PUT', `/tesoreria/cajas/${cajaEf.id}`, { saldo_inicial: Number(cajaEfCfg.saldo_inicial) + 1 });
check('con meses cerrados no se cambia el saldo inicial de una caja (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/tesoreria/cajas/${cajaEf.id}`, { nombre: cajaEfCfg.nombre });
check('pero sí el resto de sus datos', r.status === 200, `status ${r.status}`);
cz = await leerCierres();
const mesCerrado = cz.meses.find(m => m.anio === mesAnt.anio && m.mes === mesAnt.mes);
check('el mes figura cerrado, con quién lo cerró, y es el único que se puede reabrir', mesCerrado?.estado === 'cerrado' && !!mesCerrado.cierre?.cerrado_por && mesCerrado.cierre.sePuedeReabrir === true && cz.proximo === null && cz.ultimoCerrado?.mes === mesAnt.mes, JSON.stringify({ e: mesCerrado?.estado, p: cz.proximo }));
r = await call('POST', `/tesoreria/cierres/mes/${cierreMes?.id}/reabrir`, { motivo: 'no' });
check('reabrir un mes pide un motivo (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', `/tesoreria/cierres/mes/${cierreMes?.id}/reabrir`, { motivo: 'Prueba automática' }, tkCajero);
check('y el permiso de cierres (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', `/tesoreria/cierres/mes/${cierreMes?.id}/reabrir`, { motivo: 'Prueba automática: faltaba cargar un gasto' });
check('el último mes cerrado se reabre, y queda registrado quién y por qué', r.status === 200 && r.json.data?.activo === false && !!r.json.data?.reabierto_at, `status ${r.status} ${r.json.message || ''}`);
r = await call('POST', `/tesoreria/cierres/mes/${cierreMes?.id}/reabrir`, { motivo: 'Prueba automática otra vez' });
check('un mes abierto no se reabre de nuevo (400)', r.status === 400, `status ${r.status}`);
cz = await leerCierres();
const mesReabierto = cz.meses.find(m => m.anio === mesAnt.anio && m.mes === mesAnt.mes);
check('el mes vuelve a figurar abierto, con el motivo de la reapertura, y es el que toca cerrar', mesReabierto?.estado === 'abierto' && /faltaba cargar/.test(mesReabierto.reapertura?.motivo || '') && cz.ultimoCerrado === null && cz.proximo !== null, JSON.stringify({ e: mesReabierto?.estado, p: cz.proximo }));
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 100, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id, fecha: finMesAnt, descripcion: 'Reabierto probe ' + uniq });
check('y admite otra vez movimientos con su fecha', r.status === 201, `status ${r.status} ${r.json.message || ''}`);
if (r.json.data?.id) await call('POST', `/tesoreria/movimientos/${r.json.data.id}/anular`, { motivo: 'Prueba automática' });

// Arqueo de caja
const saldoArq = (await saldosTes()).ef;
r = await call('POST', '/tesoreria/arqueos', { caja_id: cajaEf.id, saldo_contado: saldoArq }, tkCajero);
const arqueoJusto = r.json.data;
check('arqueo sin diferencia: lo hace quien carga movimientos y no genera ningún movimiento', r.status === 201 && Number(arqueoJusto?.diferencia) === 0 && arqueoJusto.movimiento_id === null && Number(arqueoJusto.saldo_sistema) === saldoArq, `status ${r.status} ${r.json.message || ''}`);
r = await call('POST', '/tesoreria/arqueos', { caja_id: cajaEf.id, saldo_contado: saldoArq - 150.5, observaciones: 'Faltan 150,50' });
const arqueoFalta = r.json.data;
check('arqueo con faltante: guarda sistema, contado y diferencia, y la registra como movimiento', r.status === 201 && Number(arqueoFalta?.diferencia) === -150.5 && arqueoFalta.movimiento_id !== null, `status ${r.status} dif=${arqueoFalta?.diferencia}`);
check('después del arqueo el saldo del sistema es igual a lo contado', Math.abs((await saldosTes()).ef - (saldoArq - 150.5)) < 0.005, `saldo ${(await saldosTes()).ef}`);
r = await call('POST', `/tesoreria/movimientos/${arqueoFalta?.movimiento_id}/anular`, { motivo: 'Prueba automática' });
check('la diferencia de un arqueo no se anula como un movimiento suelto (400)', r.status === 400 && /arqueo/.test(r.json.message || ''), `status ${r.status} ${r.json.message}`);
r = await call('POST', `/tesoreria/arqueos/${arqueoFalta?.id}/anular`, { motivo: 'Prueba automática' }, tkCajero);
check('anular un arqueo pide el permiso de cierres (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', `/tesoreria/arqueos/${arqueoFalta?.id}/anular`, { motivo: 'Prueba automática: conté mal' });
check('un arqueo mal cargado se anula y el saldo vuelve a ser el de antes', r.status === 200 && r.json.data?.activo === false && Math.abs((await saldosTes()).ef - saldoArq) < 0.005, `status ${r.status} saldo ${(await saldosTes()).ef}`);
r = await call('POST', `/tesoreria/arqueos/${arqueoFalta?.id}/anular`, { motivo: 'Prueba automática otra vez' });
check('un arqueo anulado no se anula de nuevo (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/arqueos', { caja_id: cajaEf.id, saldo_contado: saldoArq + 80, registrar_diferencia: false });
const arqueoSobra = r.json.data;
check('se puede dejar anotada la diferencia sin registrarla: el saldo no cambia', r.status === 201 && Number(arqueoSobra?.diferencia) === 80 && arqueoSobra.movimiento_id === null && Math.abs((await saldosTes()).ef - saldoArq) < 0.005, `status ${r.status}`);
r = await call('POST', '/tesoreria/arqueos', { caja_id: cajaEf.id, saldo_contado: -5 });
check('en efectivo no se puede contar menos de cero (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/arqueos', { caja_id: 999999, saldo_contado: 10 });
check('arqueo de una caja que no existe (400)', r.status === 400, `status ${r.status}`);
cz = await leerCierres();
check('la caja muestra su último arqueo vigente y el historial incluye los anulados', cz.cajas.find(c => c.id === cajaEf.id)?.ultimoArqueo?.id === arqueoSobra?.id && cz.arqueos.some(a => a.id === arqueoFalta?.id && a.activo === false && !!a.motivo_anulacion), JSON.stringify(cz.cajas.find(c => c.id === cajaEf.id)?.ultimoArqueo?.id));
for (const a of [arqueoJusto, arqueoSobra]) if (a?.id) await call('POST', `/tesoreria/arqueos/${a.id}/anular`, { motivo: 'Limpieza de la prueba automática' });
if (usrCajero?.id) await call('DELETE', `/usuarios/${usrCajero.id}`);
if (rolCajero?.id) await call('PUT', `/roles/${rolCajero.id}`, { activo: false });

// ─── Transferencias a verificar ───
// Los recibos que crea esta parte se anulan al final.
r = await call('GET', '/tesoreria/config');
check('la transferencia arranca como medio que se verifica; el efectivo no', r.json.data?.medios.find(m => m.clave === 'transferencia')?.requiere_verificacion === true && r.json.data.medios.find(m => m.clave === 'efectivo')?.requiere_verificacion === false, JSON.stringify(r.json.data?.medios));
const opVer = `OP-${uniq}`;
const pendientesDe = async () => (await call('GET', '/tesoreria/verificaciones')).json.data;
const antesVer = await pendientesDe();
r = await call('POST', '/cobros', { familia_id: famA, medios: [{ medio: 'transferencia', monto: 1234, numero_operacion: opVer }], idempotencia: `ver-${uniq}-1` });
const recVer1 = r.json.data;
check('un cobro por transferencia emite su recibo y queda «a verificar»', r.status === 201 && recVer1?.medios?.[0]?.a_verificar === true && recVer1.medios[0].numero_operacion === opVer, `status ${r.status} ${r.json.message || ''}`);
let listaVer = await pendientesDe();
const medioVer1 = listaVer.pendientes.find(p => p.recibo.id === recVer1?.id);
check('tesorería lo ve en la lista de transferencias a verificar, con familia, recibo y número de operación', !!medioVer1 && medioVer1.numero_operacion === opVer && medioVer1.recibo.familia.id === famA && medioVer1.operacion_repetida === false && listaVer.cantidad === antesVer.cantidad + 1 && Math.abs(Number(listaVer.total) - Number(antesVer.total) - 1234) < 0.005, JSON.stringify({ c: listaVer.cantidad, a: antesVer.cantidad }));
r = await call('GET', '/tesoreria/resumen');
check('el inicio de tesorería avisa cuánto falta verificar', r.json.data?.aVerificar?.cantidad === listaVer.cantidad && Number(r.json.data.aVerificar.total) === Number(listaVer.total), JSON.stringify(r.json.data?.aVerificar));
r = await call('GET', `/cobros/verificar/${recVer1?.codigo}`, undefined, '');
check('el recibo público dice que la transferencia está sujeta a verificación', r.status === 200 && r.json.data?.a_verificar === true, `status ${r.status} a_verificar=${r.json.data?.a_verificar}`);

r = await call('POST', '/cobros', { familia_id: famA, medios: [{ medio: 'transferencia', monto: 1234, numero_operacion: opVer.toLowerCase() }], idempotencia: `ver-${uniq}-2` });
check('el mismo número de operación en otro cobro: avisa antes de cobrar (409 operacion_repetida)', r.status === 409 && r.json.codigo === 'operacion_repetida' && /ya figura en el recibo/.test(r.json.message || ''), `status ${r.status} codigo=${r.json.codigo}`);
r = await call('POST', '/cobros', { familia_id: famA, medios: [{ medio: 'transferencia', monto: 1234, numero_operacion: opVer }], idempotencia: `ver-${uniq}-2`, confirmar_operacion_repetida: true });
const recVer2 = r.json.data;
check('si quien cobra lo confirma, se cobra igual', r.status === 201 && recVer2?.id !== recVer1?.id, `status ${r.status} ${r.json.message || ''}`);
listaVer = await pendientesDe();
check('y los dos quedan marcados con el número de operación repetido', listaVer.pendientes.filter(p => p.numero_operacion === opVer && p.operacion_repetida).length === 2, JSON.stringify(listaVer.pendientes.filter(p => p.numero_operacion === opVer).map(p => p.operacion_repetida)));
r = await call('POST', '/cobros', { familia_id: famA, medios: [{ medio: 'efectivo', monto: 500 }], idempotencia: `ver-${uniq}-3` });
const recVer3 = r.json.data;
check('un cobro en efectivo no pasa por la verificación', r.status === 201 && recVer3?.medios?.[0]?.a_verificar === false, `status ${r.status}`);

r = await call('POST', '/roles', { nombre: 'Carga probe ' + uniq, alcance: 'todo', permisos: ['tesoreria.ver', 'tesoreria.cargar'] });
const rolCarga = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Carga Probe', email: `carga${uniq}@test.com`, password: PROVISORIA, rol_id: rolCarga?.id });
const usrCarga = r.json.data;
const tkCarga = (await entrar(`carga${uniq}@test.com`)).json.token;
r = await call('POST', `/tesoreria/verificaciones/${medioVer1?.id}/acreditar`, {}, tkCarga);
check('acreditar una transferencia pide su propio permiso (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', `/tesoreria/verificaciones/${medioVer1?.id}/acreditar`, {});
check('tesorería la acredita cuando la ve en el banco', r.status === 200, `status ${r.status} ${r.json.message || ''}`);
r = await call('POST', `/tesoreria/verificaciones/${medioVer1?.id}/acreditar`, {});
check('una ya acreditada no se acredita de nuevo (400)', r.status === 400, `status ${r.status}`);
listaVer = await pendientesDe();
check('y sale de la lista de pendientes', !listaVer.pendientes.some(p => p.id === medioVer1?.id), 'sigue en la lista');
r = await call('GET', `/cobros/recibos/${recVer1?.id}`);
check('el recibo ya no figura a verificar', r.status === 200 && r.json.data?.medios?.[0]?.a_verificar === false, `status ${r.status}`);
r = await call('GET', '/auditoria?accion=acreditar&limit=5');
check('la acreditación queda en la auditoría', (r.json.data || []).some(l => l.entidad_id === medioVer1?.id), `n=${r.json.data?.length}`);

// La transferencia que no llegó: se anula el recibo
const medioVer2 = listaVer.pendientes.find(p => p.recibo.id === recVer2?.id);
r = await call('POST', `/cobros/recibos/${recVer2?.id}/anular`, { motivo: 'Prueba automática: la transferencia no llegó' });
check('si la transferencia no llegó, se anula el recibo', r.status === 200, `status ${r.status} ${r.json.message || ''}`);
listaVer = await pendientesDe();
check('y deja de figurar entre las pendientes', !listaVer.pendientes.some(p => p.recibo.id === recVer2?.id), 'sigue en la lista');
r = await call('POST', `/tesoreria/verificaciones/${medioVer2?.id}/acreditar`, {});
check('un cobro de un recibo anulado no se puede acreditar (400)', r.status === 400, `status ${r.status}`);

// El club decide qué medios se verifican
r = await call('PUT', '/tesoreria/medios/transferencia', {});
check('editar un medio sin cambios: 400', r.status === 400, `status ${r.status}`);
r = await call('PUT', '/tesoreria/medios/transferencia', { requiere_verificacion: false });
check('el club puede dejar de verificar las transferencias', r.status === 200 && r.json.data?.requiere_verificacion === false, `status ${r.status}`);
r = await call('POST', '/cobros', { familia_id: famA, medios: [{ medio: 'transferencia', monto: 300 }], idempotencia: `ver-${uniq}-4` });
const recVer4 = r.json.data;
check('y entonces un cobro por transferencia queda acreditado de entrada', r.status === 201 && recVer4?.medios?.[0]?.a_verificar === false, `status ${r.status}`);
r = await call('PUT', '/tesoreria/medios/transferencia', { requiere_verificacion: true });
check('se vuelve a activar la verificación', r.status === 200 && r.json.data?.requiere_verificacion === true, `status ${r.status}`);

for (const rec of [recVer1, recVer3, recVer4]) if (rec?.id) await call('POST', `/cobros/recibos/${rec.id}/anular`, { motivo: 'Limpieza de la prueba automática' });
if (usrCarga?.id) await call('DELETE', `/usuarios/${usrCarga.id}`);
if (rolCarga?.id) await call('PUT', `/roles/${rolCarga.id}`, { activo: false });

// ─── Compromisos a pagar y proyección ───
// Los compromisos que crea esta parte se dan de baja al final y sus pagos se anulan.
const sumarDiasISO = (iso, dias) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10);
const proyAntes = (await call('GET', '/tesoreria/proyeccion')).json.data;
r = await call('POST', '/tesoreria/compromisos', { concepto: 'Alquiler probe ' + uniq, proveedor: 'Canchas SA', cuenta_id: ctaIngreso.id, monto: 1000, vencimiento: hoyAR });
check('un compromiso va a una cuenta de egreso (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/compromisos', { concepto: 'Alquiler probe ' + uniq, cuenta_id: ctaEgreso.id, monto: 0, vencimiento: hoyAR });
check('compromiso sin monto: 400', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/compromisos', { concepto: 'Alquiler probe ' + uniq, cuenta_id: ctaEgreso.id, monto: 1000, vencimiento: '2026-02-31' });
check('compromiso con una fecha que no existe: 400', r.status === 400, `status ${r.status}`);
r = await call('POST', '/tesoreria/compromisos', { concepto: 'Compra probe ' + uniq, proveedor: 'Deportes SA', cuenta_id: ctaEgreso.id, monto: 45000.5, vencimiento: sumarDiasISO(hoyAR, 3) });
const compPuntual = r.json.data;
check('compromiso puntual: queda pendiente y cae «esta semana»', r.status === 201 && compPuntual?.estado === 'pendiente' && compPuntual.repeticion === 'ninguna' && compPuntual.dia === null && compPuntual.tramo === 'semana', `status ${r.status} ${JSON.stringify(compPuntual)}`);
r = await call('POST', '/tesoreria/compromisos', { concepto: 'Cancha probe ' + uniq, cuenta_id: ctaEgreso.id, monto: 120000, vencimiento: sumarDiasISO(hoyAR, -2), repeticion: 'mensual' });
const compMensual = r.json.data;
const diaMensual = Number(sumarDiasISO(hoyAR, -2).slice(8));
check('compromiso mensual ya vencido: guarda el día del mes y figura vencido', r.status === 201 && compMensual?.repeticion === 'mensual' && compMensual.dia === diaMensual && compMensual.tramo === 'vencido', `status ${r.status} dia=${compMensual?.dia} tramo=${compMensual?.tramo}`);
r = await call('POST', '/tesoreria/compromisos', { concepto: 'Seguro probe ' + uniq, cuenta_id: ctaEgreso.id, monto: 9000, vencimiento: sumarDiasISO(hoyAR, 45) });
const compLejano = r.json.data;
check('uno que vence en 45 días cae «después»', r.status === 201 && compLejano?.tramo === 'despues', `tramo=${compLejano?.tramo}`);

r = await call('GET', '/tesoreria/compromisos');
let comps = r.json.data;
check('la lista viene ordenada por vencimiento, con lo vencido primero y los totales por tramo', r.status === 200 && comps.pendientes.findIndex(c => c.id === compMensual.id) < comps.pendientes.findIndex(c => c.id === compPuntual.id) && Number(comps.totales.semana) >= 165000.5 && Number(comps.totales.vencido) >= 120000 && Number(comps.totales.mes) >= Number(comps.totales.semana), JSON.stringify(comps?.totales));
let proy = (await call('GET', '/tesoreria/proyeccion')).json.data;
check('la proyección resta lo que vence en 30 días (no lo que vence después)', Math.abs((Number(proy.aPagar) - Number(proyAntes.aPagar)) - 165000.5) < 0.005 && Math.abs((proyAntes.siCobranTodos - proy.siCobranTodos) - 165000.5) < 0.005 && Math.abs((proyAntes.alRitmo - proy.alRitmo) - 165000.5) < 0.005, JSON.stringify({ antes: proyAntes.aPagar, ahora: proy.aPagar }));
check('la proyección cierra: saldo + por cobrar − a pagar, y saldo + ritmo − a pagar', Math.abs(proy.siCobranTodos - (Number(proy.saldo) + Number(proy.porCobrar) - Number(proy.aPagar))) < 0.01 && Math.abs(proy.alRitmo - (Number(proy.saldo) + proy.ritmoMensual - Number(proy.aPagar))) < 0.01 && proy.mesesDelRitmo >= 0 && proy.mesesDelRitmo <= 3, JSON.stringify({ s: proy.saldo, c: proy.porCobrar, p: proy.aPagar, t: proy.siCobranTodos, r: proy.ritmoMensual, a: proy.alRitmo }));

// Pagar
const saldoAntesComp = await saldosTes();
r = await call('POST', `/tesoreria/compromisos/${compPuntual.id}/pagar`, { caja_id: 999999 });
check('pagar desde una caja que no existe: 400', r.status === 400, `status ${r.status}`);
r = await call('POST', `/tesoreria/compromisos/${compPuntual.id}/pagar`, { caja_id: cajaEf.id, fecha: sumarDiasISO(hoyAR, 1) });
check('pagar con fecha futura: 400', r.status === 400, `status ${r.status}`);
r = await call('POST', `/tesoreria/compromisos/${compPuntual.id}/pagar`, { caja_id: cajaEf.id });
const pagoPuntual = r.json.data;
check('pagar un compromiso puntual: queda pagado y carga el egreso', r.status === 201 && pagoPuntual?.compromiso?.estado === 'pagado' && pagoPuntual.movimiento_id > 0, `status ${r.status} ${r.json.message || ''}`);
check('el egreso sale de la caja elegida', Math.abs((saldoAntesComp.ef - (await saldosTes()).ef) - 45000.5) < 0.005, `saldo ${(await saldosTes()).ef}`);
r = await call('GET', `/tesoreria/movimientos?desde=${hoyAR}&hasta=${hoyAR}&tipo=egreso`);
const movComp = (r.json.data || []).find(m => m.id === pagoPuntual?.movimiento_id);
check('el egreso lleva el concepto, el proveedor y la cuenta del compromiso', !!movComp && movComp.descripcion.includes('Compra probe') && movComp.descripcion.includes('Deportes SA') && movComp.cuenta.id === ctaEgreso.id && Number(movComp.monto) === 45000.5, JSON.stringify(movComp?.descripcion));
r = await call('POST', `/tesoreria/compromisos/${compPuntual.id}/pagar`, { caja_id: cajaEf.id });
check('un compromiso pagado no se paga dos veces (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/tesoreria/compromisos/${compPuntual.id}`, { monto: 1 });
check('ni se modifica (400)', r.status === 400, `status ${r.status}`);
comps = (await call('GET', '/tesoreria/compromisos')).json.data;
check('sale de los pendientes y figura entre los últimos pagos', !comps.pendientes.some(c => c.id === compPuntual.id) && comps.pagos.some(p => p.id === pagoPuntual?.movimiento_id && p.compromiso.id === compPuntual.id && p.anulado === false), 'no figura');

r = await call('POST', `/tesoreria/compromisos/${compMensual.id}/pagar`, { caja_id: cajaBa.id, monto: 125000 });
const pagoMensual = r.json.data;
const proximoMensual = (() => { const v = new Date(`${compMensual.vencimiento.slice(0, 10)}T00:00:00Z`); const ult = new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth() + 2, 0)).getUTCDate(); return new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth() + 1, Math.min(diaMensual, ult))).toISOString().slice(0, 10); })();
check('pagar uno mensual con otro importe: sigue pendiente y pasa solo al mes siguiente, el mismo día', r.status === 201 && pagoMensual?.compromiso?.estado === 'pendiente' && pagoMensual.compromiso.vencimiento.slice(0, 10) === proximoMensual && Number(pagoMensual.compromiso.monto) === 120000, `status ${r.status} venc=${pagoMensual?.compromiso?.vencimiento} esperado=${proximoMensual}`);
check('y sale de la caja lo que realmente se pagó', Math.abs((saldoAntesComp.ba - (await saldosTes()).ba) - 125000) < 0.005, `saldo ${(await saldosTes()).ba}`);

// Anular un pago devuelve el compromiso
r = await call('POST', `/tesoreria/movimientos/${pagoPuntual?.movimiento_id}/anular`, { motivo: 'Prueba automática' });
check('anular el pago de un compromiso puntual lo deja otra vez pendiente', r.status === 200 && (await call('GET', '/tesoreria/compromisos')).json.data.pendientes.some(c => c.id === compPuntual.id), `status ${r.status}`);
r = await call('POST', `/tesoreria/movimientos/${pagoMensual?.movimiento_id}/anular`, { motivo: 'Prueba automática' });
comps = (await call('GET', '/tesoreria/compromisos')).json.data;
check('anular el último pago de uno mensual lo devuelve al mes que se había pagado', r.status === 200 && comps.pendientes.find(c => c.id === compMensual.id)?.vencimiento.slice(0, 10) === compMensual.vencimiento.slice(0, 10), `venc=${comps.pendientes.find(c => c.id === compMensual.id)?.vencimiento}`);
check('y la plata vuelve a las cajas', Math.abs((await saldosTes()).ef - saldoAntesComp.ef) < 0.005 && Math.abs((await saldosTes()).ba - saldoAntesComp.ba) < 0.005, JSON.stringify(await saldosTes()));

// Editar y dar de baja
r = await call('PUT', `/tesoreria/compromisos/${compLejano.id}`, { monto: 9500, vencimiento: sumarDiasISO(hoyAR, 20), repeticion: 'mensual' });
check('editar un compromiso: monto, vencimiento y repetición', r.status === 200 && Number(r.json.data?.monto) === 9500 && r.json.data.repeticion === 'mensual' && r.json.data.dia === Number(sumarDiasISO(hoyAR, 20).slice(8)) && r.json.data.tramo === 'mes', `status ${r.status} ${JSON.stringify(r.json.data)}`);
r = await call('PUT', `/tesoreria/compromisos/${compLejano.id}`, { cuenta_id: ctaIngreso.id });
check('no se lo pasa a una cuenta de ingreso (400)', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/tesoreria/compromisos/${compLejano.id}`, { activo: false });
check('un compromiso se da de baja (no se borra) y deja de figurar', r.status === 200 && r.json.data?.activo === false && !(await call('GET', '/tesoreria/compromisos')).json.data.pendientes.some(c => c.id === compLejano.id), `status ${r.status}`);
r = await call('POST', `/tesoreria/compromisos/${compLejano.id}/pagar`, { caja_id: cajaEf.id });
check('uno dado de baja no se paga (404)', r.status === 404, `status ${r.status}`);
// Quien solo puede ver tesorería ve los compromisos y la proyección, pero no carga ni paga
r = await call('POST', '/roles', { nombre: 'Lector probe ' + uniq, alcance: 'todo', permisos: ['tesoreria.ver'] });
const rolLector = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Lector Probe', email: `lector${uniq}@test.com`, password: PROVISORIA, rol_id: rolLector?.id });
const usrLector = r.json.data;
const tkLector = (await entrar(`lector${uniq}@test.com`)).json.token;
r = await call('GET', '/tesoreria/compromisos', undefined, tkLector);
const veProyeccion = await call('GET', '/tesoreria/proyeccion', undefined, tkLector);
check('con permiso de ver tesorería se ven los compromisos y la proyección', r.status === 200 && veProyeccion.status === 200, `status ${r.status}/${veProyeccion.status}`);
r = await call('POST', '/tesoreria/compromisos', { concepto: 'Sin permiso probe', cuenta_id: ctaEgreso.id, monto: 10, vencimiento: hoyAR }, tkLector);
check('pero cargar un compromiso pide el permiso de cargar movimientos (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', `/tesoreria/compromisos/${compMensual.id}/pagar`, { caja_id: cajaEf.id }, tkLector);
check('y pagarlo también (403)', r.status === 403, `status ${r.status}`);
if (usrLector?.id) await call('DELETE', `/usuarios/${usrLector.id}`);
if (rolLector?.id) await call('PUT', `/roles/${rolLector.id}`, { activo: false });
for (const c of [compPuntual, compMensual]) if (c?.id) await call('PUT', `/tesoreria/compromisos/${c.id}`, { activo: false });
proy = (await call('GET', '/tesoreria/proyeccion')).json.data;
check('con todo dado de baja la proyección vuelve a lo de antes', Math.abs(Number(proy.aPagar) - Number(proyAntes.aPagar)) < 0.005, JSON.stringify({ antes: proyAntes.aPagar, ahora: proy.aPagar }));

// ─── Reportes: cobranza del mes, deuda por antigüedad, descuentos y cobros por cobrador ───
r = await call('GET', `/cuotas/reportes/cobranza?mes=${now.getMonth() + 1}&anio=${now.getFullYear()}`);
const cobranza = r.json.data;
check('cobranza del mes: por actividad, con la cuota social primero', r.status === 200 && Array.isArray(cobranza?.actividades) && cobranza.actividades.length > 0 && (cobranza.actividades[0].clave === 'social' || !cobranza.actividades.some(a => a.clave === 'social')), `status ${r.status} ${r.json.message || ''}`);
check('los totales son la suma de las actividades, y lo cobrado nunca supera lo esperado',
  cerca(cobranza.totales.esperado, cobranza.actividades.reduce((s, a) => s + a.esperado, 0)) && cerca(cobranza.totales.cobrado, cobranza.actividades.reduce((s, a) => s + a.cobrado, 0))
  && cobranza.actividades.every(a => a.cobrado <= a.esperado + 0.005 && cerca(a.pendiente, a.esperado - a.cobrado) && a.porcentaje >= 0 && a.porcentaje <= 100),
  JSON.stringify(cobranza.totales));
check('la deuda por antigüedad trae siempre los cuatro tramos', cobranza.antiguedad.map(a => a.meses).join(',') === '0,1,2,3' && cobranza.antiguedad.every(a => a.deuda >= 0 && a.cuotas >= 0), JSON.stringify(cobranza.antiguedad));
r = await call('GET', '/cobros/deudores');
const deudaTotal = (Array.isArray(r.json.data) ? r.json.data : (r.json.data?.familias ?? [])).reduce((s, f) => s + Number(f.deuda ?? 0), 0);
check('y suma lo mismo que la lista de deudores', cerca(cobranza.antiguedad.reduce((s, a) => s + a.deuda, 0), deudaTotal), `antigüedad=${cobranza.antiguedad.reduce((s, a) => s + a.deuda, 0)} deudores=${deudaTotal}`);
check('el costo de los descuentos es la suma de cada tipo', cerca(cobranza.totalDescuentos, cobranza.descuentos.reduce((s, d) => s + d.monto, 0)) && cobranza.descuentos.every(d => d.monto > 0 && d.cuotas > 0 && d.socios > 0) && cobranza.porcentajeDescuentos >= 0 && cobranza.porcentajeDescuentos <= 100, JSON.stringify(cobranza.descuentos));
r = await call('GET', '/cuotas/reportes/cobranza?mes=1&anio=2020');
check('un mes sin cuotas devuelve el reporte vacío, sin romper', r.status === 200 && r.json.data?.actividades.length === 0 && r.json.data.totales.esperado === 0 && r.json.data.totales.porcentaje === 0, `status ${r.status}`);

r = await call('GET', '/tesoreria/cobros-por-cobrador');
const porCobrador = r.json.data;
check('cobros por cobrador: lo de hoy, por persona y por medio', r.status === 200 && porCobrador?.desde === hoyAR && porCobrador.hasta === hoyAR && porCobrador.cobradores.length > 0, `status ${r.status} ${r.json.message || ''}`);
check('cada fila suma sus medios, y el total suma las filas',
  porCobrador.cobradores.every(c => cerca(Number(c.total), Object.values(c.medios).reduce((s, m) => s + Number(m), 0)))
  && cerca(Number(porCobrador.total), porCobrador.cobradores.reduce((s, c) => s + Number(c.total), 0))
  && cerca(Number(porCobrador.total), Object.values(porCobrador.totales).reduce((s, m) => s + Number(m), 0))
  && porCobrador.recibos === porCobrador.cobradores.reduce((s, c) => s + c.recibos, 0),
  JSON.stringify({ total: porCobrador.total, totales: porCobrador.totales }));
r = await call('GET', '/tesoreria/cobros-por-cobrador?desde=2020-01-01&hasta=2020-01-31');
check('un período sin cobros devuelve la lista vacía', r.status === 200 && r.json.data?.cobradores.length === 0 && Number(r.json.data.total) === 0, `status ${r.status}`);
r = await call('GET', `/tesoreria/cobros-por-cobrador?desde=${hoyAR}&hasta=2020-01-01`);
check('fechas al revés: 400', r.status === 400, `status ${r.status}`);

// ─── Importación de socios desde la planilla ───
// Los socios que crea esta parte se dan de baja al final y su saldo anterior se anula.
r = await call('GET', '/importacion/socios/plantilla');
const plantilla = r.json.data;
check('planilla modelo: las columnas y las actividades que se pueden nombrar', r.status === 200 && plantilla?.columnas.length === 11 && plantilla.columnas[0].clave === 'apellido' && plantilla.actividades.length > 0 && plantilla.maximoDeFilas === 2000, `status ${r.status} ${r.json.message || ''}`);
const actImp = plantilla.actividades[0];
const apeImp = 'Importado' + uniq;
// Documentos de nueve cifras: no chocan con los que usan las otras partes de la prueba
const dniImpA = '10' + uniq, dniImpB = '11' + uniq, dniImpResp = '12' + uniq;
const buscarImp = async (texto) => (await call('GET', `/alumnos?search=${encodeURIComponent(texto)}`)).json.data || [];
const planilla = [
  { fila: 2, apellido: apeImp, nombre: 'Uno', documento: dniImpA.replace(/(\d{2})(\d{3})(\d{3})/, '$1.$2.$3'), nacimiento: '15/03/2014', actividad: actImp, responsable: 'Mamá Importada', documento_responsable: dniImpResp, telefono_responsable: '223 15 5' + uniq.slice(0, 6), mail_responsable: `IMP${uniq}@test.com`, domicilio: 'Paso 1234', saldo_anterior: '24.000' },
  { fila: 3, apellido: apeImp, nombre: 'Dos', documento: Number(dniImpB), nacimiento: '2016-07-01', documento_responsable: dniImpResp },
  { fila: 4, apellido: 'Sindoc' + uniq, nombre: 'Tres', documento: '', nacimiento: '1/2/2015' },
  { fila: 5, apellido: 'Mal' + uniq, nombre: '', documento: '12', nacimiento: 'ayer' },
  { fila: 6, apellido: 'Otra' + uniq, nombre: 'Act', documento: '13' + uniq, nacimiento: '10/10/2013', actividad: 'Actividad inexistente ' + uniq },
  { fila: 7, apellido: '', nombre: null },
  { fila: 8, apellido: apeImp, nombre: 'Repetido', documento: dniImpA, nacimiento: '15/03/2014' },
];
r = await call('POST', '/importacion/socios/revisar', { filas: planilla });
let rev = r.json.data;
check('vista previa: cuenta socios nuevos, familias, inscripciones, saldo y filas con error (la vacía no cuenta)',
  r.status === 200 && rev?.resumen.filas === 6 && rev.resumen.conError === 3 && rev.resumen.nuevos === 3 && rev.resumen.sinDocumento === 1
  && rev.resumen.familiasNuevas === 2 && rev.resumen.inscripciones === 1 && rev.resumen.saldo.socios === 1 && rev.resumen.saldo.total === 24000,
  `status ${r.status} ${JSON.stringify(rev?.resumen)} ${r.json.message || ''}`);
const filaRev = (n) => rev.filas.find(f => f.fila === n);
check('cada fila con error dice qué corregir', filaRev(5)?.estado === 'error' && /nombre/.test(filaRev(5).errores.join(' ')) && /DNI/.test(filaRev(5).errores.join(' ')) && /no se entiende/.test(filaRev(5).errores.join(' '))
  && /No existe la actividad/.test(filaRev(6)?.errores.join(' ')) && /ya está en la fila 2/.test(filaRev(8)?.errores.join(' ')), JSON.stringify([filaRev(5)?.errores, filaRev(6)?.errores, filaRev(8)?.errores]));
check('y las que entran dicen qué va a pasar', filaRev(2)?.estado === 'nuevo' && /familia nueva/.test(filaRev(2).cambios.join(' ')) && /Se inscribe en/.test(filaRev(2).cambios.join(' ')) && /saldo anterior de \$24\.000/.test(filaRev(2).cambios.join(' ')) && /Falta el documento/.test(filaRev(4)?.avisos.join(' ')), JSON.stringify({ actividad: actImp, fila2: filaRev(2) }));
check('la vista previa no graba nada', (await buscarImp(apeImp)).length === 0, 'ya hay socios');

r = await call('POST', '/importacion/socios/aplicar', { filas: planilla });
check('importar: entran las filas sin error y las otras se saltean', r.status === 200 && r.json.data?.resumen.nuevos === 3 && r.json.data.resumen.conError === 3 && r.json.data.fallidas === 0, `status ${r.status} ${JSON.stringify(r.json.data?.resumen)} ${r.json.message || ''}`);
let importados = await buscarImp(apeImp);
const impUno = importados.find(a => a.nombre === 'Uno'), impDos = importados.find(a => a.nombre === 'Dos');
check('los hermanos quedan en la misma familia, con el documento sin puntos', importados.length === 2 && impUno?.dni === dniImpA && impDos?.dni === dniImpB && !!impUno.familia?.id && impUno.familia.id === impDos.familia?.id, JSON.stringify(importados.map(a => [a.nombre, a.dni, a.familia?.id])));
r = await call('GET', `/familias/${impUno?.familia?.id}`);
const respImp = r.json.data?.responsables?.[0];
check('la familia lleva el apellido y al responsable con sus datos limpios', r.status === 200 && r.json.data?.nombre === apeImp && respImp?.nombre === 'Mamá Importada' && respImp.dni === dniImpResp && /^\d+$/.test(respImp.telefono || '') && respImp.email === `imp${uniq}@test.com`, JSON.stringify(respImp));
r = await call('GET', `/cobros/familia/${impUno?.familia?.id}`);
const saldoImp = (r.json.data?.pendientes || []).find(p => p.descripcion === 'Saldo anterior');
check('el saldo anterior queda como un cargo pendiente del socio', r.status === 200 && Number(saldoImp?.saldo) === 24000, JSON.stringify(r.json.data?.pendientes?.map(p => [p.descripcion, p.saldo])));
const sinDoc = (await buscarImp('Sindoc' + uniq))[0];
check('el socio sin documento se cargó igual, en su propia familia', !!sinDoc && sinDoc.dni === null && !!sinDoc.familia?.id && sinDoc.familia.id !== impUno?.familia?.id, JSON.stringify(sinDoc));
r = await call('GET', '/auditoria?accion=importar&limit=3');
check('la importación queda en la auditoría', (r.json.data || []).some(l => l.detalle?.nuevos === 3), `n=${r.json.data?.length}`);

// Repetible: subir la misma planilla no duplica nada
r = await call('POST', '/importacion/socios/aplicar', { filas: planilla });
check('subir la misma planilla otra vez no cambia nada', r.status === 200 && r.json.data?.resumen.nuevos === 0 && r.json.data.resumen.actualizan === 0 && r.json.data.resumen.iguales === 3 && (await buscarImp(apeImp)).length === 2 && (await buscarImp('Sindoc' + uniq)).length === 1, JSON.stringify(r.json.data?.resumen));

// Una planilla corregida actualiza
const corregida = [
  { ...planilla[0], saldo_anterior: 30000 },
  { ...planilla[1], nombre: 'Dos Cambiado' },
  { ...planilla[2], documento: '14' + uniq },
];
r = await call('POST', '/importacion/socios/revisar', { filas: corregida });
rev = r.json.data;
check('la planilla corregida actualiza: saldo, nombre y documento que faltaba', r.status === 200 && rev?.resumen.actualizan === 3 && rev.resumen.nuevos === 0 && /saldo anterior pasa de \$24\.000 a \$30\.000/.test(filaRev(2)?.cambios.join(' ')) && /Pasa a llamarse/.test(filaRev(3)?.cambios.join(' ')) && /completa el documento/.test(filaRev(4)?.cambios.join(' ')), JSON.stringify(rev?.filas.map(f => f.cambios)));
r = await call('POST', '/importacion/socios/aplicar', { filas: corregida });
importados = await buscarImp(apeImp);
r = await call('GET', `/cobros/familia/${impUno?.familia?.id}`);
check('y queda grabado', importados.some(a => a.nombre === 'Dos Cambiado') && (await buscarImp('Sindoc' + uniq))[0]?.dni === '14' + uniq && Number((r.json.data?.pendientes || []).find(p => p.descripcion === 'Saldo anterior')?.saldo) === 30000, JSON.stringify(importados.map(a => a.nombre)));

// Lo que no entra
r = await call('POST', '/importacion/socios/revisar', { filas: [{ fila: 2, apellido: 'Distinto', nombre: 'Persona', documento: dniImpA, nacimiento: '1/1/2010' }] });
check('un documento que ya es de otro socio con otro nombre: error, no lo renombra', r.json.data?.filas[0]?.estado === 'error' && /ya es de/.test(r.json.data.filas[0].errores.join(' ')), JSON.stringify(r.json.data?.filas[0]));
r = await call('POST', '/importacion/socios/revisar', { filas: [] });
check('planilla sin filas: 400', r.status === 400, `status ${r.status}`);
r = await call('POST', '/importacion/socios/revisar', { filas: Array.from({ length: 2001 }, (_, i) => ({ fila: i + 2, apellido: 'A' })) });
check('más de 2000 filas: 400', r.status === 400, `status ${r.status}`);
r = await call('POST', '/roles', { nombre: 'Secretaría probe ' + uniq, alcance: 'todo', permisos: ['socios.ver', 'socios.gestionar'] });
const rolSecre = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Secre Probe', email: `secre${uniq}@test.com`, password: PROVISORIA, rol_id: rolSecre?.id });
const usrSecre = r.json.data;
const tkSecre = (await entrar(`secre${uniq}@test.com`)).json.token;
r = await call('POST', '/importacion/socios/revisar', { filas: corregida }, tkSecre);
check('importar pide su propio permiso: gestionar socios no alcanza (403)', r.status === 403, `status ${r.status}`);
if (usrSecre?.id) await call('DELETE', `/usuarios/${usrSecre.id}`);
if (rolSecre?.id) await call('PUT', `/roles/${rolSecre.id}`, { activo: false });

// Limpieza: se anula el saldo anterior y se dan de baja los socios importados
r = await call('GET', `/cobros/familia/${impUno?.familia?.id}`);
for (const p of (r.json.data?.pendientes || [])) await call('PATCH', `/cuotas/${p.id}/anular`);
for (const a of [...importados, ...(await buscarImp('Sindoc' + uniq))]) {
  r = await call('GET', `/cobros/familia/${a.familia?.id}`);
  for (const p of (r.json.data?.pendientes || [])) await call('PATCH', `/cuotas/${p.id}/anular`);
  await call('DELETE', `/alumnos/${a.id}`);
}

// ─── Descargar todos los datos ───
r = await call('GET', '/datos/exportar');
const hojasDatos = r.json.data?.hojas || [];
const hojaDe = (nombre) => hojasDatos.find((h) => h.nombre === nombre);
check('descargar todos los datos: una hoja por tema, con sus títulos y sus filas',
  r.status === 200 && ['Socios', 'Familias', 'Responsables', 'Actividades', 'Inscripciones', 'Cuotas', 'Recibos', 'Pagos', 'Movimientos', 'Descuentos y becas', 'Precios', 'Profesores', 'Asistencia', 'Usuarios'].every((n) => hojaDe(n))
    && hojasDatos.every((h) => h.columnas.length > 0 && h.filas.every((f) => f.length === h.columnas.length)),
  `status ${r.status} hojas=${hojasDatos.map((h) => h.nombre)}`);
check('trae lo cargado, también lo dado de baja y lo anulado',
  hojaDe('Socios')?.filas.length > 5 && hojaDe('Socios').filas.some((f) => f[9] === 'No') && hojaDe('Recibos')?.filas.some((f) => f[7] === 'Sí') && hojaDe('Movimientos')?.filas.length > 5,
  `socios=${hojaDe('Socios')?.filas.length} recibos=${hojaDe('Recibos')?.filas.length} movimientos=${hojaDe('Movimientos')?.filas.length}`);
const textoDatos = JSON.stringify(r.json.data || {});
check('no salen contraseñas ni claves de los dos pasos', !/$2[aby]$dd$/.test(textoDatos) && !/password|totp_secreto|secreto/i.test(textoDatos), 'hay datos de acceso en la descarga');
r = await call('GET', '/auditoria?limit=5');
check('cada descarga queda en la auditoría', r.status === 200 && (r.json.data || []).some((a) => a.accion === 'exportar' && a.entidad === 'datos'), `status ${r.status}`);
// Alguien que ve todo el club pero no tiene el permiso de descarga
r = await call('POST', '/roles', { nombre: 'Sin descarga probe ' + uniq, alcance: 'todo', permisos: ['socios.ver', 'tesoreria.ver', 'auditoria.ver'] });
const rolSinDescarga = r.json.data;
await call('POST', '/usuarios', { nombre: 'Sin Descarga', email: `sindescarga${uniq}@test.com`, password: PROVISORIA, rol_id: rolSinDescarga?.id });
const tkSinDescarga = (await entrar(`sindescarga${uniq}@test.com`)).json.token;
r = await call('GET', '/datos/exportar', undefined, tkSinDescarga);
check('sin el permiso no se descarga nada (403)', r.status === 403, `status ${r.status}`);
r = await call('GET', '/datos/exportar', undefined, '');
check('y sin sesión tampoco (401)', r.status === 401, `status ${r.status}`);


// ─── Revisión de seguridad ───
// Lo propio se cambia en «Mi cuenta», no desde Usuarios
const yo = (await call('GET', '/auth/me')).json.user;
r = await call('PUT', `/usuarios/${yo?.id}`, { password: 'otra-clave-bien-larga-2026' });
check('desde Usuarios nadie se cambia su propia contraseña (400): va por Mi cuenta', r.status === 400, `status ${r.status}`);
r = await call('PUT', `/usuarios/${yo?.id}`, { reiniciar_2fa: true });
check('ni se reinicia sus propios dos pasos (400)', r.status === 400, `status ${r.status}`);
r = await call('POST', '/auth/login', { email: 'admin@argdelsud.com', password: CLAVE_ADMIN }, '');
check('y la contraseña del admin sigue siendo la misma', r.status === 200 && !!r.json.token, `status ${r.status}`);

// Un rol que ve solo sus grupos no puede tener permisos que el servidor no sabe acotar
r = await call('POST', '/roles', { nombre: 'Profe con cuotas probe ' + uniq, alcance: 'asignados', permisos: ['socios.ver', 'cuotas.ver'] });
check('un rol «solo sus grupos» con un permiso de todo el club se rechaza (400)', r.status === 400, `status ${r.status} ${r.json.message || ''}`);
r = await call('POST', '/roles', { nombre: 'Profe con inscripción probe ' + uniq, alcance: 'asignados', permisos: ['asistencia.tomar', 'actividades.inscribir'] });
check('tampoco con inscribir alumnos (400)', r.status === 400, `status ${r.status}`);
const rolProfeBase = (await call('GET', '/roles')).json.data.find((x) => x.nombre === 'profesor');
r = await call('PUT', `/roles/${rolProfeBase?.id}`, { permisos: [...(rolProfeBase?.permisos || []), 'cuotas.ver'] });
check('y al rol profesor no se le agrega ver cuotas (400)', r.status === 400, `status ${r.status}`);

// Los dos pasos de un rol del sistema los decide solo la administración general
r = await call('POST', '/roles', { nombre: 'Arma roles probe ' + uniq, alcance: 'todo', permisos: ['roles.gestionar', 'usuarios.ver'] });
const rolArmaRoles = r.json.data;
await call('POST', '/usuarios', { nombre: 'Arma Roles', email: `armaroles${uniq}@test.com`, password: PROVISORIA, rol_id: rolArmaRoles?.id });
const tkArmaRoles = (await entrar(`armaroles${uniq}@test.com`)).json.token;
r = await call('PUT', `/roles/${rolSuper?.id}`, { exige_2fa: false }, tkArmaRoles);
check('quien arma roles sin ser administración general no le saca los dos pasos al superadmin (403)', r.status === 403, `status ${r.status}`);

// La ficha del socio no muestra cuotas ni becas a quien no tiene esos permisos
r = await call('GET', `/alumnos/${h2.id}`, undefined, tkSinDescarga);
check('quien solo ve socios no recibe sus cuotas ni sus becas en la ficha',
  r.status === 200 && r.json.data.inscripciones.length > 0 && r.json.data.inscripciones.every((i) => !('cuotas' in i) && !('descuentos' in i)), `status ${r.status}`);
r = await call('GET', `/alumnos/${h2.id}`);
check('quien tiene los permisos sí las ve', r.status === 200 && r.json.data.inscripciones.some((i) => Array.isArray(i.cuotas) && Array.isArray(i.descuentos)), `status ${r.status}`);

// En el Excel de movimientos un texto no puede ser una fórmula
r = await call('POST', '/tesoreria/movimientos', { tipo: 'egreso', monto: 1, cuenta_id: ctaEgreso.id, caja_id: cajaEf.id, descripcion: '=HYPERLINK("http://ejemplo.invalid","probe ' + uniq + '")' });
const movFormula = r.json.data;
const csvMov = await (await fetch(`${BASE}/tesoreria/exportar?desde=${hoyStr}&hasta=${hoyStr}`, { headers: { Authorization: `Bearer ${token}` } })).text();
check('una descripción que empieza con = sale en el Excel como texto, no como fórmula',
  r.status === 201 && csvMov.includes("'=HYPERLINK(") && !/(^|;)"?=HYPERLINK/m.test(csvMov), `status ${r.status}`);
if (movFormula?.id) await call('POST', `/tesoreria/movimientos/${movFormula.id}/anular`, { motivo: 'Prueba automática' });

// Cerrar sesión corta el acceso en el servidor
const tkPorCerrar = (await entrar(`armaroles${uniq}@test.com`)).json.token;
r = await call('GET', '/auth/me', undefined, tkPorCerrar);
const antesDeCerrar = r.status;
await esperar(1100);
r = await call('POST', '/auth/logout', undefined, tkPorCerrar);
const alCerrar = r.status;
r = await call('GET', '/auth/me', undefined, tkPorCerrar);
check('después de cerrar sesión, ese acceso ya no sirve (401)', antesDeCerrar === 200 && alCerrar === 200 && r.status === 401, `antes ${antesDeCerrar} · cerrar ${alCerrar} · después ${r.status}`);
await esperar(1100);
r = await entrar(`armaroles${uniq}@test.com`);
check('y se puede volver a entrar', r.status === 200 && !!r.json.token, `status ${r.status}`);
if (rolArmaRoles?.id) {
  const usrArma = ((await call('GET', `/usuarios?search=armaroles${uniq}`)).json.data || [])[0];
  if (usrArma?.id) await call('DELETE', `/usuarios/${usrArma.id}`);
  await call('PUT', `/roles/${rolArmaRoles.id}`, { activo: false });
}

if (rolSinDescarga?.id) await call('PUT', `/roles/${rolSinDescarga.id}`, { activo: false });

// ─── Limpieza ───
// Se restauran las opciones y los precios que la prueba cambió (los precios se anulan: no se borran)
for (const id of preciosDePrueba) await call('PATCH', `/precios/${id}/anular`);
for (const t of [tipoHermano, reglaSegunda, tipoComision]) {
  if (t) await call('PUT', `/descuentos/tipos/${t.id}`, { porcentaje: t.porcentaje, alcanza_social: t.alcanza_social, activo: t.activo, ...(t.clase.startsWith('regla_') ? { escalas: t.escalas } : {}) });
}
if (cfgOriginal) await call('PUT', '/cuotas/configuracion', cfgOriginal);
r = await call('GET', '/cuotas/configuracion');
check('la configuración de cuotas vuelve a quedar como estaba', JSON.stringify(r.json.data) === JSON.stringify(cfgOriginal), `quedó ${JSON.stringify(r.json.data)}`);
await call('PATCH', `/descuentos/${beca.id}/desactivar`, {});
await call('DELETE', `/talleres/${taller.id}/desinscribir/${alumnoA.id}`);
await call('DELETE', `/talleres/${taller.id}`);
await call('DELETE', `/alumnos/${alumnoA.id}`);
await call('DELETE', `/alumnos/${alumnoC.id}`);
await call('DELETE', `/profesores/${profe.id}`);
if (usrProfe?.profesor?.id) await call('DELETE', `/profesores/${usrProfe.profesor.id}`);

const fails = results.filter(x => !x.ok);
console.log(`\n${results.length - fails.length}/${results.length} OK — ${fails.length} fallan`);
process.exit(fails.length ? 1 : 0);
