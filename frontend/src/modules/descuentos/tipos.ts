// Descuentos y becas: el catálogo de tipos y lo que se le asignó a cada familia o socio.

export type Clase = 'regla_hermano' | 'regla_segunda_actividad' | 'condicion' | 'beca';

export interface TipoDescuento {
  id: number;
  nombre: string;
  clase: Clase;
  /** En una regla: lo que se le descuenta al segundo. En una beca no hay: se escribe al otorgarla */
  porcentaje: number | null;
  alcanza_social: boolean;
  activo: boolean;
  /** Solo en las reglas: otro porcentaje desde cierta posición */
  escalas: { posicion_desde: number; porcentaje: number }[];
  /** Cuántos descuentos vigentes hay asignados de este tipo */
  asignados: number;
}

export type EstadoDescuento = 'vigente' | 'por_vencer' | 'vencido' | 'futuro' | 'inactivo';

export interface DescuentoAsignado {
  id: number;
  tipo: { id: number; nombre: string; clase: Clase; activo: boolean };
  destino: 'familia' | 'alumno' | 'inscripcion';
  familia: { id: number; nombre: string } | null;
  alumno: { id: number; nombre: string; apellido: string; dni: string } | null;
  inscripcion_id: number | null;
  taller: { id: number; nombre: string } | null;
  porcentaje: number | null;
  monto_fijo: number | null;
  motivo: string | null;
  fecha_inicio: string;
  fecha_fin: string;
  activo: boolean;
  estado: EstadoDescuento;
  dias_para_vencer: number;
  creado_por: { id: number; nombre: string } | null;
  creado_at: string;
}

/** Resultado de buscar a quién asignarle (GET /descuentos/socios) */
export interface SocioParaAsignar {
  id: number;
  nombre: string;
  apellido: string;
  dni: string;
  familia: { id: number; nombre: string } | null;
  inscripciones: { id: number; taller: { id: number; nombre: string } }[];
}

export const esRegla = (clase: Clase) => clase === 'regla_hermano' || clase === 'regla_segunda_actividad';

/** Un campo sin ancho: para los angostos (un porcentaje) se le suma w-20 o similar */
export const CAMPO = 'py-2.5 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium';
export const INPUT = `w-full ${CAMPO}`;
export const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
export const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50';
export const BTN_SECUNDARIO = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm';

/** "50 %" o "paga $15.000" */
export function textoDelValor(d: { porcentaje: number | null; monto_fijo: number | null }, fmtMoney: (n: number) => string): string {
  return d.monto_fijo !== null ? `paga ${fmtMoney(d.monto_fijo)}` : `${String(d.porcentaje ?? 0).replace('.', ',')} %`;
}
