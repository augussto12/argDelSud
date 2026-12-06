import type { Alcance, Permiso } from '../permisos';

export interface User {
  id: number;
  nombre: string;
  email: string;
  /** Nombre del rol. Se usa para mostrarlo; lo que el usuario puede hacer sale de `permisos`. */
  rol: string;
  /** Permisos efectivos del usuario (los de su rol). */
  permisos: Permiso[];
  /** "todo" = ve todo el club · "asignados" = ve solo sus talleres y sus alumnos. */
  alcance: Alcance;
  /** La contraseña se la puso otra persona (o es más corta que el mínimo): antes de seguir tiene que elegir la suya. */
  debeCambiarPassword?: boolean;
  /** Su rol exige la verificación en dos pasos y todavía no la activó. */
  debeActivar2fa?: boolean;
  /** Tiene activa la verificación en dos pasos. */
  dosPasos?: boolean;
}

export interface Alumno {
  id: number;
  nombre: string;
  apellido: string;
  /** null = se cargó sin documento (desde una planilla) y falta completarlo */
  dni: string | null;
  fecha_nacimiento: string;
  telefono?: string;
  telefono_tutor?: string;
  nombre_tutor?: string;
  direccion?: string;
  notas?: string;
  activo: boolean;
  inscripciones?: Inscripcion[];
  /** La familia con la que se lo cobra */
  familia_id?: number | null;
  familia?: { id: number; nombre: string } | null;
}

export interface Profesor {
  id: number;
  nombre: string;
  apellido: string;
  /** Vacío si la ficha se creó sola al darle el rol profesor a un usuario */
  dni?: string | null;
  especialidad?: string;
  telefono?: string;
  email?: string;
  activo: boolean;
  talleres?: Taller[];
  /** Su usuario del sistema (rol profesor), si tiene */
  usuario?: { id: number; email: string; activo: boolean } | null;
}

/**
 * Un "taller" es un grupo: lo que el socio cursa, con días, horarios, sede y lista.
 * Disciplina, nivel y categoría (año de nacimiento) son datos suyos.
 */
export interface Taller {
  id: number;
  nombre: string;
  /** El nombre de su disciplina (o el texto viejo, en los grupos que no tienen una) */
  categoria: string;
  /** El precio de hoy: el propio o el heredado. 0 si no tiene */
  precio_mensual: number;
  precio_vigente?: number | null;
  /** De dónde sale el precio de hoy */
  precio_origen?: 'grupo' | 'nivel' | 'disciplina' | null;
  /** El precio cargado en el grupo, si tiene uno propio */
  precio_propio?: number | null;
  cupo_maximo: number;
  profesor_id: number;
  profesor?: { id: number; nombre: string; apellido: string };
  fecha_inicio: string;
  /** Vacía = el grupo sigue año tras año */
  fecha_fin: string | null;
  disciplina_id?: number | null;
  nivel_id?: number | null;
  /** Categoría: año de nacimiento desde/hasta */
  anio_desde?: number | null;
  anio_hasta?: number | null;
  sufijo?: string | null;
  sede_id?: number | null;
  /** Acompaña a otro grupo de la misma disciplina: no genera otra cuota */
  complementario?: boolean;
  disciplina?: { id: number; nombre: string } | null;
  nivel?: { id: number; nombre: string; orden: number } | null;
  sede?: { id: number; nombre: string } | null;
  activo: boolean;
  tallerDias?: TallerDia[];
  _count?: { inscripciones: number };
}

export interface TallerDia {
  taller_id: number;
  dia_id: number;
  hora_inicio: string;
  hora_fin: string;
  dia?: Dia;
}

export interface Dia {
  id: number;
  nombre: string;
}

export interface Inscripcion {
  id: number;
  alumno_id: number;
  taller_id: number;
  fecha_inscripcion: string;
  activa: boolean;
  taller?: Taller;
  alumno?: Alumno;
}

export interface Cuota {
  id: number;
  inscripcion_id: number;
  mes: number;
  anio: number;
  monto_original: number;
  descuento_aplicado: number;
  monto_final: number;
  estado: 'pendiente' | 'pagada' | 'anulada';
}

export interface Pago {
  id: number;
  cuota_id: number;
  monto_abonado: number;
  metodo_pago: string;
  observaciones?: string;
  creado_at: string;
}

export interface Beca {
  id: number;
  inscripcion_id: number;
  porcentaje_descuento: number;
  motivo?: string;
  fecha_inicio: string;
  fecha_fin: string;
  activa: boolean;
}

export interface ApiResponse<T> {
  ok: boolean;
  data: T;
  message?: string;
}
