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
  cupo_maximo: number;
  activo: boolean;
  profesor?: { id: number; nombre: string; apellido: string };
  tallerDias?: TallerDia[];
  inscripciones?: { id: number; alumno: InscriptoInfo }[];
}

export interface TallerForm {
  nombre: string;
  categoria: string;
  precio_mensual: string;
  cupo_maximo: string;
  profesor_id: string;
  fecha_inicio: string;
  fecha_fin: string;
}

export const EMPTY_FORM: TallerForm = {
  nombre: '', categoria: 'Deportes', precio_mensual: '', cupo_maximo: '30',
  profesor_id: '', fecha_inicio: '', fecha_fin: '',
};

export const CATEGORIAS = ['Deportes', 'Arte', 'Música', 'Educación', 'Otro'];
