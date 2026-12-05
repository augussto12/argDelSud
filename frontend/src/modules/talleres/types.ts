import type { TallerDia } from '../../shared/types';

export interface Profesor { id: number; nombre: string; apellido: string }
export interface DiaForm { dia_id: number; hora_inicio: string; hora_fin: string }
export interface InscriptoInfo { id: number; nombre: string; apellido: string; dni: string }

/** Respuesta de GET /talleres/:id */
export interface TallerDetalle {
  id: number;
  nombre: string;
  categoria: string;
  precio_mensual: string | number;
  precio_vigente?: number | null;
  complementario?: boolean;
  cupo_maximo: number;
  activo: boolean;
  profesor?: { id: number; nombre: string; apellido: string };
  tallerDias?: TallerDia[];
  inscripciones?: { id: number; alumno: InscriptoInfo }[];
}

// ─── Estructura: lo que ordena a los grupos ──────────────────

export interface Nivel { id: number; nombre: string; orden: number; activo: boolean; grupos: number }
export interface Disciplina {
  id: number;
  nombre: string;
  activo: boolean;
  /** A qué cuenta y centro de tesorería van sus cuotas. Vacío = cuenta general de cuotas */
  cuenta_id: number | null;
  centro_id: number | null;
  grupos: number;
  niveles: Nivel[];
}
export interface Sede { id: number; nombre: string; direccion: string | null; activo: boolean; grupos: number }
export interface Estructura {
  disciplinas: Disciplina[];
  sedes: Sede[];
  /** Solo para quien puede gestionar actividades */
  cuentas: { id: number; nombre: string }[];
  centros: { id: number; nombre: string }[];
}

export const ESTRUCTURA_VACIA: Estructura = { disciplinas: [], sedes: [], cuentas: [], centros: [] };

// ─── Formulario de un grupo ──────────────────────────────────

export interface TallerForm {
  nombre: string;
  disciplina_id: string;
  nivel_id: string;
  anio_desde: string;
  anio_hasta: string;
  sufijo: string;
  sede_id: string;
  complementario: boolean;
  /** Precio propio. Vacío = usa el de su nivel o el de su disciplina */
  precio: string;
  cupo_maximo: string;
  profesor_id: string;
  fecha_inicio: string;
  fecha_fin: string;
}

export const EMPTY_FORM: TallerForm = {
  nombre: '', disciplina_id: '', nivel_id: '', anio_desde: '', anio_hasta: '', sufijo: '', sede_id: '',
  complementario: false, precio: '', cupo_maximo: '30', profesor_id: '', fecha_inicio: '', fecha_fin: '',
};

/** "2012", "2018 y 2019", "2015 a 2018" */
export function textoCategoria(desde?: number | string | null, hasta?: number | string | null): string {
  const d = desde ? Number(desde) : null;
  const h = hasta ? Number(hasta) : d;
  if (!d) return '';
  if (!h || h === d) return String(d);
  return h === d + 1 ? `${d} y ${h}` : `${d} a ${h}`;
}

/** El nombre que se propone para un grupo: nivel, categoría y sufijo ("Liga 2012 B"). */
export function nombreSugerido(form: Pick<TallerForm, 'anio_desde' | 'anio_hasta' | 'sufijo'>, nivel?: string, disciplina?: string): string {
  const partes = [nivel, textoCategoria(form.anio_desde, form.anio_hasta), form.sufijo.trim()].filter(Boolean);
  // Sin nivel ni categoría, el nombre de la disciplina es mejor que nada
  if (partes.length === 0 || (partes.length === 1 && form.sufijo.trim() && !nivel)) return [disciplina, ...partes].filter(Boolean).join(' ');
  return partes.join(' ');
}
