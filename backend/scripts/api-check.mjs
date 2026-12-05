// Chequeo de regresión de la API: ~225 pruebas sobre auth, permisos, alumnos, familias, talleres,
// cuotas, pagos, becas, asistencia, usuarios, métricas, vista del profesor, portal del socio,
// tesorería y roles configurables.
//
// ⚠️  CREA Y DESACTIVA DATOS DE PRUEBA (alumnos "Prueba", un taller "Taller Probe", un usuario
//     probe…@test.com) y genera las cuotas del mes en curso. Correrlo SOLO contra una base de
//     pruebas, nunca contra la del club.
//
// Uso (con el backend levantado y el admin por defecto admin@argdelsud.com / admin123):
//   node scripts/api-check.mjs                          → http://localhost:3000/api
//   node scripts/api-check.mjs http://localhost:8092/api
//
// Sale con código 1 si alguna prueba falla.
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

const now = new Date();
const mes = now.getMonth() + 1;
const anio = now.getFullYear();
const uniq = String(Date.now()).slice(-7);

// ─── Auth ───
let r = await call('GET', '/health');
check('health responde 200', r.status === 200, `status ${r.status}`);

r = await call('POST', '/auth/login', { email: 'admin@argdelsud.com', password: 'admin123' }, '');
check('login admin', r.status === 200 && !!r.json.token, `status ${r.status}`);
token = r.json.token;

r = await call('POST', '/auth/login', { email: 'Admin@ArgDelSud.com', password: 'admin123' }, '');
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
// Alumno B se desactiva: no debería recibir cuotas nuevas
await call('DELETE', `/alumnos/${alumnoB.id}`);
r = await call('POST', '/cuotas/generar-masivo', { mes, anio });
check('generar cuotas masivo', r.status === 201, `status ${r.status} ${r.json.message}`);
r = await call('GET', `/cuotas?taller_id=${taller.id}&mes=${mes}&anio=${anio}`);
const cuotasTaller = r.json.data || [];
check('alumno desactivado no recibe cuota nueva', cuotasTaller.length === 1 && cuotasTaller[0].inscripcion.alumno.id === alumnoA.id, `cuotas generadas: ${cuotasTaller.length}`);
const cuotaA = cuotasTaller.find(c => c.inscripcion.alumno.id === alumnoA.id);

r = await call('POST', '/cuotas/generar-masivo', { mes, anio });
check('generar masivo dos veces no duplica', r.status === 201 && r.json.data.totalGeneradas === 0, `generadas ${r.json.data?.totalGeneradas}`);

// Beca con aplicar a cuota actual
r = await call('POST', '/becas', { inscripcion_id: inscA.id, porcentaje_descuento: 50, motivo: 'probe', fecha_inicio: `${anio}-01-01`, fecha_fin: `${anio}-12-31`, aplicar_cuota_actual: true });
check('crear beca', r.status === 201, `status ${r.status}`);
const beca = r.json.data;
check('"aplicar a la cuota actual" realmente recalcula la cuota', r.json.cuotaActualizada === true, `cuotaActualizada=${r.json.cuotaActualizada}`);
r = await call('GET', `/cuotas/${cuotaA.id}`);
check('cuota quedó con 50% de descuento', Number(r.json.data.monto_final) === 5000, `monto_final=${r.json.data.monto_final}`);
r = await call('GET', `/familias/${alumnoA.familia.id}`);
check('la ficha de la familia muestra lo que debe', r.status === 200 && r.json.data.cuenta?.deuda === 5000 && r.json.data.cuenta.cuotasPendientes === 1 && r.json.data.cuenta.alDia === true && r.json.data.cuotas.length === 1,
  `status ${r.status} cuenta=${JSON.stringify(r.json.data?.cuenta)}`);

r = await call('POST', '/becas', { inscripcion_id: inscA.id, porcentaje_descuento: 10, fecha_inicio: `${anio}-12-31`, fecha_fin: `${anio}-01-01` });
check('beca con fecha fin < inicio se rechaza', r.status === 400, `status ${r.status}`);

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

r = await call('POST', '/usuarios', { nombre: 'Profe Probe', email: `PROBE${uniq}@Test.com`, password: 'secreto1', rol_id: rolProfe.id });
check('crear usuario profesor', r.status === 201, `status ${r.status}`);
const usrProfe = r.json.data;
check('email de usuario se normaliza a minúsculas', usrProfe?.email === `probe${uniq}@test.com`, `email=${usrProfe?.email}`);

r = await call('PUT', `/usuarios/${usrProfe.id}`, { rol_id: 999999 });
check('rol inexistente devuelve 400 (no 500)', r.status === 400, `status ${r.status}`);

r = await call('PUT', `/usuarios/${usrProfe.id}`, { email: 'admin@argdelsud.com' });
check('email duplicado al editar devuelve 409 (no 500)', r.status === 409, `status ${r.status}`);

// Rol profesor: permisos
r = await call('POST', '/auth/login', { email: `probe${uniq}@test.com`, password: 'secreto1' }, '');
const tkProfe = r.json.token;
check('login del profesor', r.status === 200);
r = await call('GET', '/cuotas', undefined, tkProfe);
check('profesor NO puede ver cuotas/tesorería', r.status === 403, `status ${r.status}`);
r = await call('GET', '/becas', undefined, tkProfe);
check('profesor NO puede ver becas', r.status === 403, `status ${r.status}`);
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
check('profesor abre la ficha de su alumno, sin cuotas ni becas', r.status === 200 && r.json.data.inscripciones.length === 1 && !('cuotas' in r.json.data.inscripciones[0]) && !('becas' in r.json.data.inscripciones[0]), `status ${r.status}`);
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
r = await call('POST', '/usuarios', { nombre: 'Otro Nombre', email: emailFicha, password: 'secreto1', rol_id: rolProfe.id });
const usrFicha = r.json.data;
check('un usuario profesor con el email de una ficha existente toma esa ficha', r.status === 201 && usrFicha?.profesor?.id === fichaPrevia?.id && r.json.perfilProfesor?.origen === 'asociada',
  `status ${r.status} profesor=${usrFicha?.profesor?.id} ficha=${fichaPrevia?.id} origen=${r.json.perfilProfesor?.origen}`);
r = await call('POST', '/usuarios', { nombre: 'Admin Probe', email: `adm${uniq}@test.com`, password: 'secreto1', rol_id: roles.find(x => x.nombre === 'admin').id });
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
r = await call('POST', '/portal-admin/accesos', { nombre: 'Familia Probe', email: emailSocio, password: 'portal1', familia_id: famA });
check('crear acceso al portal para una familia', r.status === 201 && r.json.data.familia?.id === famA && r.json.data.alumnos.length === 1, `status ${r.status} ${r.json.message || ''}`);
const acceso = r.json.data;

r = await call('POST', '/portal-admin/accesos', { nombre: 'Sin familia', email: `vacio${uniq}@test.com`, password: 'portal1' });
check('un acceso sin familia se rechaza', r.status === 400, `status ${r.status}`);
r = await call('POST', '/portal-admin/accesos', { nombre: 'Familia inexistente', email: `vacio${uniq}@test.com`, password: 'portal1', familia_id: 999999 });
check('un acceso a una familia que no existe se rechaza (400, no 500)', r.status === 400, `status ${r.status}`);

r = await call('POST', '/auth/login', { email: emailSocio, password: 'portal1' }, '');
const tkSocio = r.json.token;
check('login del socio', r.status === 200 && r.json.user?.rol === 'socio', `status ${r.status} rol=${r.json.user?.rol}`);

r = await call('GET', '/portal/resumen', undefined, tkSocio);
check('el socio ve solo a su alumno', r.status === 200 && r.json.data.alumnos.length === 1 && r.json.data.alumnos[0].id === alumnoA.id, `alumnos=${JSON.stringify(r.json.data?.alumnos?.map(a => a.id))}`);
const carnetToken = r.json.data?.alumnos?.[0]?.carnetToken;

for (const ruta of ['/alumnos', '/familias', `/familias/${famA}`, '/profesores', '/talleres', '/mis-cursos', '/cuotas', '/cuotas/deudores', '/becas', '/usuarios', '/dashboard/stats', '/metricas', '/auditoria', `/asistencias/taller/${taller.id}?fecha=${hoyAR}`, '/portal-admin/accesos']) {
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

r = await call('POST', '/usuarios', { nombre: 'Teso Probe', email: `teso${uniq}@test.com`, password: 'secreto1', rol_id: rolTeso.id });
const usrTeso = r.json.data;
check('crear usuario con un rol propio', r.status === 201, `status ${r.status}`);

r = await call('POST', '/auth/login', { email: `teso${uniq}@test.com`, password: 'secreto1' }, '');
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
r = await call('POST', '/usuarios', { nombre: 'Escalada Probe', email: `esc${uniq}@test.com`, password: 'secreto1', rol_id: rpSuper.id }, tkTeso);
check('sin escalada: no se asigna un rol con más permisos que los propios (403)', r.status === 403, `status ${r.status}`);
r = await call('GET', '/usuarios', undefined, tkTeso);
const rpIdSuper = (r.json.data || []).find(u => u.email === 'admin@argdelsud.com')?.id;
r = await call('PUT', `/usuarios/${rpIdSuper}`, { password: 'hackeado1' }, tkTeso);
check('sin escalada: no se le cambia la contraseña a un superadmin (403)', r.status === 403, `status ${r.status}`);
r = await call('POST', '/auth/login', { email: 'admin@argdelsud.com', password: 'admin123' }, '');
check('la contraseña del superadmin sigue siendo la misma', r.status === 200, `status ${r.status}`);
r = await call('POST', '/usuarios', { nombre: 'Par Probe', email: `par${uniq}@test.com`, password: 'secreto1', rol_id: rolTeso.id }, tkTeso);
const usrPar = r.json.data;
check('sí puede crear un usuario con su mismo rol', r.status === 201, `status ${r.status}`);

// Baja del rol
await call('DELETE', `/usuarios/${usrTeso.id}`);
if (usrPar?.id) await call('DELETE', `/usuarios/${usrPar.id}`);
r = await call('PUT', `/roles/${rolTeso.id}`, { activo: false });
check('un rol sin usuarios activos se da de baja', r.status === 200 && r.json.data.activo === false, `status ${r.status}`);
r = await call('GET', '/usuarios/roles');
check('un rol dado de baja no se ofrece al crear usuarios', r.status === 200 && !r.json.data.some(x => x.id === rolTeso.id), `status ${r.status}`);
r = await call('POST', '/usuarios', { nombre: 'Tarde Probe', email: `tarde${uniq}@test.com`, password: 'secreto1', rol_id: rolTeso.id });
check('no se asigna un rol dado de baja (400)', r.status === 400, `status ${r.status}`);

// Rol propio que ve "solo sus grupos"
r = await call('POST', '/roles', { nombre: 'Ayudante probe ' + uniq, alcance: 'asignados', permisos: ['asistencia.tomar', 'actividades.ver', 'socios.ver'] });
const rolAyu = r.json.data;
r = await call('POST', '/usuarios', { nombre: 'Ayu Probe', email: `ayu${uniq}@test.com`, password: 'secreto1', rol_id: rolAyu?.id });
const usrAyu = r.json.data;
check('rol propio con alcance "sus grupos": el usuario recibe su ficha sola', r.status === 201 && !!usrAyu?.profesor?.id, `status ${r.status}`);
r = await call('POST', '/auth/login', { email: `ayu${uniq}@test.com`, password: 'secreto1' }, '');
const tkAyu = r.json.token;
r = await call('GET', '/mis-cursos', undefined, tkAyu);
check('ese usuario entra a "mis cursos"', r.status === 200, `status ${r.status}`);
r = await call('GET', '/alumnos', undefined, tkAyu);
check('y no ve alumnos de grupos que no son suyos', r.status === 200 && r.json.data.length === 0, `status ${r.status} n=${r.json.data?.length}`);
if (usrAyu?.id) await call('DELETE', `/usuarios/${usrAyu.id}`);
if (usrAyu?.profesor?.id) await call('DELETE', `/profesores/${usrAyu.profesor.id}`);
if (rolAyu?.id) await call('PUT', `/roles/${rolAyu.id}`, { activo: false });

// ─── Limpieza ───
await call('PATCH', `/becas/${beca.id}/desactivar`);
await call('DELETE', `/talleres/${taller.id}/desinscribir/${alumnoA.id}`);
await call('DELETE', `/talleres/${taller.id}`);
await call('DELETE', `/alumnos/${alumnoA.id}`);
await call('DELETE', `/alumnos/${alumnoC.id}`);
await call('DELETE', `/profesores/${profe.id}`);
if (usrProfe?.profesor?.id) await call('DELETE', `/profesores/${usrProfe.profesor.id}`);

const fails = results.filter(x => !x.ok);
console.log(`\n${results.length - fails.length}/${results.length} OK — ${fails.length} fallan`);
process.exit(fails.length ? 1 : 0);
