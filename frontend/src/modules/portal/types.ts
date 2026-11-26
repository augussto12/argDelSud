export interface TallerPortal {
  id: number;
  nombre: string;
  categoria: string;
  profesor: string;
  dias: { dia: string; hora_inicio: string; hora_fin: string }[];
}

export interface CuentaPortal {
  deuda: string;
  cuotasPendientes: number;
  cuotasVencidas: number;
  alDia: boolean;
}

export interface AsistenciaResumen {
  total: number;
  presentes: number;
  ausentes: number;
  /** null cuando todavía no hay registros en el período */
  porcentaje: number | null;
}

export interface AlumnoPortal {
  id: number;
  nombre: string;
  apellido: string;
  dni: string;
  activo: boolean;
  carnetToken: string;
  talleres: TallerPortal[];
  cuenta: CuentaPortal;
  asistencia: AsistenciaResumen;
}

export interface NovedadPortal {
  id: number;
  titulo: string;
  contenido: string;
  creado_at: string;
}

export interface ResumenPortal {
  usuario: { nombre: string; email: string } | null;
  alumnos: AlumnoPortal[];
  novedades: NovedadPortal[];
}

export interface CuotaPortal {
  id: number;
  mes: number;
  anio: number;
  taller: string;
  monto_original: string;
  descuento_aplicado: string;
  monto_final: string;
  abonado: number;
  saldo: number;
  estado: string;
  pagos: { id: number; monto_abonado: string; metodo_pago: string; creado_at: string }[];
}

export interface AsistenciaPortal {
  id: number;
  fecha: string;
  presente: boolean;
  taller: { id: number; nombre: string };
}

export type TabPortal = 'inicio' | 'cuotas' | 'asistencia' | 'carnet';

/** Número de socio que se muestra en el carnet. */
export const numeroDeSocio = (id: number) => String(id).padStart(5, '0');
