import { Banknote, ArrowRightLeft, Landmark } from 'lucide-react';
import { capitalizar, redondear } from '../../shared/utils/format';

// Re-exportados para que los componentes del módulo sigan importando desde acá
export { MESES, fmtMoney } from '../../shared/utils/format';

export interface CuotaPago {
  id: number;
  monto_abonado: string;
  metodo_pago: string;
  observaciones?: string | null;
  creado_at: string;
  /** Baja lógica: un pago anulado sigue en la lista pero no cuenta en el saldo */
  anulado?: boolean;
  anulado_at?: string | null;
}

export interface Cuota {
  id: number;
  mes: number;
  anio: number;
  monto_original: string;
  descuento_aplicado: string;
  monto_final: string;
  estado: string;
  inscripcion: {
    alumno: { id: number; nombre: string; apellido: string; dni: string };
    taller: { id: number; nombre: string };
  };
  pagos: CuotaPago[];
}

export interface TallerOption {
  id: number;
  nombre: string;
}

export interface Deudor {
  alumno: { id: number; nombre: string; apellido: string; dni: string; activo?: boolean };
  talleres: string[];
  mesesAtraso: number;
  deudaTotal: string;
  cuotasPendientes: number;
  ultimoPago: string | null;
  cuotas: { id: number; mes: number; anio: number; monto_final: string; abonado: string; saldo: string; taller: string }[];
}

export interface CuentaCuota {
  id: number;
  mes: number;
  anio: number;
  taller: { id: number; nombre: string };
  monto_original: string;
  descuento_aplicado: string;
  monto_final: string;
  abonado: string;
  saldo: string;
  estado: string;
  pagos: CuotaPago[];
}

export interface CuentaAlumno {
  alumno: { id: number; nombre: string; apellido: string; dni: string; activo?: boolean };
  resumen: {
    totalAdeudado: string;
    totalPagado: string;
    cuotasPendientes: number;
    cuotasPagadas: number;
    totalCuotas: number;
  };
  cuotas: CuentaCuota[];
}

export interface AlumnoSearch {
  id: number;
  nombre: string;
  apellido: string;
  dni: string;
  activo?: boolean;
}

export type Tab = 'cuotas' | 'deudores' | 'cuenta';

export const METODOS_PAGO = ['efectivo', 'transferencia', 'debito'] as const;

export const METODO_LABELS: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  debito: 'Débito',
};

export const METODO_ICONS: Record<string, typeof Banknote> = {
  efectivo: Banknote,
  transferencia: ArrowRightLeft,
  debito: Landmark,
};

/** Pagos que cuentan: los anulados quedan registrados pero no suman. */
export const pagosVigentes = <T extends { anulado?: boolean }>(pagos: T[]): T[] => pagos.filter(p => !p.anulado);

/** Total abonado y saldo de una cuota, sin errores de punto flotante. */
export function saldoDeCuota(cuota: { monto_final: string; estado: string; pagos: { monto_abonado: string; anulado?: boolean }[] }) {
  const abonado = redondear(pagosVigentes(cuota.pagos).reduce((s, p) => s + parseFloat(p.monto_abonado), 0));
  const saldo = cuota.estado === 'pendiente' ? Math.max(0, redondear(parseFloat(cuota.monto_final) - abonado)) : 0;
  return { abonado, saldo };
}

/** La cuenta corriente devuelve las cuotas con otra forma: se adapta para reusar los modales de pago y detalle. */
export function cuotaDesdeCuenta(c: CuentaCuota, alumno: CuentaAlumno['alumno']): Cuota {
  return {
    id: c.id, mes: c.mes, anio: c.anio,
    monto_original: c.monto_original, descuento_aplicado: c.descuento_aplicado, monto_final: c.monto_final,
    estado: c.estado, pagos: c.pagos,
    inscripcion: { alumno, taller: c.taller },
  };
}

export const estadoBadge = (estado: string) => {
  const styles: Record<string, string> = {
    pendiente: 'bg-warning-100 text-warning-700',
    pagada: 'bg-success-100 text-success-700',
    anulada: 'bg-danger-100 text-danger-700',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${styles[estado] || 'bg-secondary-100 text-secondary-700'}`}>
      {capitalizar(estado)}
    </span>
  );
};
