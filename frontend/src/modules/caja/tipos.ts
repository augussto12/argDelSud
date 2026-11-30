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
  origen: 'manual' | 'cuota' | 'contramovimiento';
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
export interface Medio { clave: string; nombre: string; caja_id: number }

export interface Config { cuentas: Cuenta[]; cajas: Caja[]; centros: Centro[]; medios: Medio[] }

export interface Totales { ingresos: string; egresos: string; resultado: string }

export interface Resumen {
  cajas: Caja[];
  total: string;
  hoy: { ingresos: string; egresos: string; fecha: string };
  mes: Totales & { mes: number; anio: number };
  porCobrarMes: string;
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
