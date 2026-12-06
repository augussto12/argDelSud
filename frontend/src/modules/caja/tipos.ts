/** Tipos y utilidades de la pantalla de Tesorería (cuentas, cajas y movimientos). */

export interface Ref { id: number; nombre: string }

export type TipoMovimiento = 'ingreso' | 'egreso' | 'transferencia';

export interface Movimiento {
  id: number;
  fecha: string;
  tipo: TipoMovimiento;
  monto: string;
  descripcion: string | null;
  /** manual: lo cargó una persona · cuota: vino del cobro de una cuota · contramovimiento: anula a otro */
  origen: 'manual' | 'cuota' | 'contramovimiento' | 'saldo_a_favor' | 'reclasificacion' | 'arqueo';
  comprobante_tipo: string | null;
  comprobante_numero: string | null;
  motivo: string | null;
  cuenta: Ref | null;
  caja: Ref;
  cajaDestino: Ref | null;
  centro: Ref | null;
  registrado_por: Ref | null;
  revertidoPor: { id: number; fecha: string; motivo: string | null } | null;
  anulado: boolean;
}

export interface Caja {
  id: number;
  nombre: string;
  tipo: 'efectivo' | 'banco' | 'billetera';
  saldo_inicial: string;
  fecha_saldo_inicial: string;
  activo: boolean;
  saldo: string;
}

export interface Cuenta {
  id: number;
  nombre: string;
  tipo: 'ingreso' | 'egreso';
  padre_id: number | null;
  /** Solo en las cuentas que usa el sistema (los cobros de cuotas). */
  clave: string | null;
  activo: boolean;
}

export interface Centro { id: number; nombre: string; activo: boolean }
export interface Medio {
  clave: string; nombre: string; caja_id: number;
  /** Los cobros con este medio quedan «a verificar» hasta que tesorería los confirma contra el banco */
  requiere_verificacion: boolean;
}

/** Algo que el club sabe que tiene que pagar: puntual o todos los meses. */
export interface Compromiso {
  id: number;
  concepto: string;
  proveedor: string | null;
  monto: string;
  /** El próximo vencimiento */
  vencimiento: string;
  repeticion: 'ninguna' | 'mensual';
  dia: number | null;
  estado: 'pendiente' | 'pagado';
  observaciones: string | null;
  activo: boolean;
  cuenta: Ref;
  centro: Ref | null;
  /** vencido · semana (próximos 7 días) · mes (próximos 30) · despues */
  tramo: 'vencido' | 'semana' | 'mes' | 'despues';
}

export interface Compromisos {
  hoy: string;
  pendientes: Compromiso[];
  /** Acumulados: «semana» incluye lo vencido y «mes» incluye los dos */
  totales: { vencido: string; semana: string; mes: string };
  pagos: { id: number; fecha: string; monto: string; caja: Ref; compromiso: { id: number; concepto: string; proveedor: string | null } | null; anulado: boolean }[];
}

/** Cuánta plata va a haber dentro de 30 días. */
export interface Proyeccion {
  hoy: string;
  hasta: string;
  saldo: string;
  /** Lo que falta cobrar de las cuotas que vencen de acá a 30 días, y de las ya vencidas */
  porCobrar: string;
  /** Los compromisos que vencen de acá a 30 días, y los ya vencidos */
  aPagar: string;
  /** Lo que entró por cuotas por mes, en promedio, en los últimos meses completos */
  ritmoMensual: number;
  /** Con cuántos meses se calculó (0 = todavía no hay un mes completo de uso) */
  mesesDelRitmo: number;
  siCobranTodos: number;
  alRitmo: number;
  compromisos: Compromiso[];
}

/** Un cobro (un medio de pago de un recibo) que falta verificar contra el banco. */
export interface Verificacion {
  id: number;
  medio: string;
  nombre: string;
  monto: string;
  numero_operacion: string | null;
  /** El mismo número de operación figura en otro recibo vigente */
  operacion_repetida: boolean;
  caja: Ref;
  recibo: { id: number; numero: number; fecha: string; creado_at: string; familia: Ref; registrado_por: Ref | null };
}

export interface Verificaciones { cantidad: number; total: string; pendientes: Verificacion[] }

export interface Periodo { anio: number; mes: number }

export interface Config {
  cuentas: Cuenta[]; cajas: Caja[]; centros: Centro[]; medios: Medio[];
  /** El último mes cerrado: los movimientos nuevos llevan fecha posterior. null = nunca se cerró ninguno. */
  cerradoHasta?: Periodo | null;
}

/** Arqueo de una caja: lo que decía el sistema, lo que se contó y la diferencia (contado − sistema). */
export interface Arqueo {
  id: number;
  fecha: string;
  saldo_sistema: string;
  saldo_contado: string;
  diferencia: string;
  /** El movimiento que registró la diferencia; null si no se registró o no hubo */
  movimiento_id: number | null;
  observaciones: string | null;
  creado_at: string;
  activo: boolean;
  anulado_at: string | null;
  motivo_anulacion: string | null;
  caja: Ref;
  cerrado_por: Ref | null;
  anulado_por: Ref | null;
}

export interface MesDeTesoreria extends Periodo {
  estado: 'en_curso' | 'abierto' | 'cerrado';
  ingresos: string;
  egresos: string;
  /** null en un mes abierto, y en uno que quedó cerrado junto con uno posterior */
  cierre: {
    id: number; cerrado_at: string; cerrado_por: string | null; observaciones: string | null;
    saldos: { caja_id: number; nombre: string; saldo: string }[];
    sePuedeReabrir: boolean;
  } | null;
  reapertura: { reabierto_at: string | null; reabierto_por: string | null; motivo: string | null } | null;
}

export interface Cierres {
  actual: Periodo;
  ultimoCerrado: Periodo | null;
  /** El mes que toca cerrar ahora (null si no hay ninguno terminado sin cerrar) */
  proximo: Periodo | null;
  meses: MesDeTesoreria[];
  cajas: { id: number; nombre: string; tipo: Caja['tipo']; saldo: string; ultimoArqueo: Arqueo | null }[];
  arqueos: Arqueo[];
}

const NOMBRES_DE_MES = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const nombreDeMes = (p: Periodo): string => `${NOMBRES_DE_MES[p.mes]} de ${p.anio}`;

/** El primer día en el que se pueden cargar movimientos: el 1 del mes siguiente al último cerrado. */
export function primerDiaAbierto(cerradoHasta?: Periodo | null): string | undefined {
  if (!cerradoHasta) return undefined;
  const siguiente = new Date(Date.UTC(cerradoHasta.anio, cerradoHasta.mes, 1));
  return siguiente.toISOString().slice(0, 10);
}

export interface Totales { ingresos: string; egresos: string; resultado: string }

export interface Resumen {
  cajas: Caja[];
  total: string;
  hoy: { ingresos: string; egresos: string; fecha: string };
  mes: Totales & { mes: number; anio: number };
  porCobrarMes: string;
  /** Transferencias anotadas que tesorería todavía no vio en el banco */
  aVerificar?: { cantidad: number; total: string };
  ultimos: Movimiento[];
}

export const TIPO_CAJA: Record<Caja['tipo'], string> = { efectivo: 'Efectivo', banco: 'Banco', billetera: 'Billetera virtual' };

export const COMPROBANTES: [string, string][] = [
  ['factura', 'Factura'],
  ['ticket', 'Ticket'],
  ['recibo', 'Recibo'],
  ['sin_comprobante', 'Sin comprobante'],
];

/** Cuentas ordenadas para un desplegable: cada cuenta madre seguida de sus subcuentas. */
export function cuentasEnOrden(cuentas: Cuenta[], tipo: 'ingreso' | 'egreso', soloActivas = true): { cuenta: Cuenta; nivel: 0 | 1 }[] {
  const delTipo = cuentas.filter((c) => c.tipo === tipo && (!soloActivas || c.activo));
  const salida: { cuenta: Cuenta; nivel: 0 | 1 }[] = [];
  for (const madre of delTipo.filter((c) => !c.padre_id)) {
    salida.push({ cuenta: madre, nivel: 0 });
    for (const hija of delTipo.filter((c) => c.padre_id === madre.id)) salida.push({ cuenta: hija, nivel: 1 });
  }
  // Subcuentas cuya madre está dada de baja: se muestran igual, sueltas
  for (const suelta of delTipo.filter((c) => c.padre_id && !salida.some((s) => s.cuenta.id === c.id))) salida.push({ cuenta: suelta, nivel: 0 });
  return salida;
}

export const INPUT = 'w-full py-2.5 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium';
export const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
export const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 cursor-pointer text-sm disabled:opacity-50 disabled:hover:translate-y-0';
export const BTN_SECUNDARIO = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm';
