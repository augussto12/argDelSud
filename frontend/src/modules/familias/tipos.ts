// Familias: el grupo de socios que el club cobra junto, con sus responsables.

export interface ResponsableBreve {
  id: number;
  nombre: string;
  telefono: string | null;
  parentesco: string | null;
  es_titular: boolean;
}

export interface Responsable extends ResponsableBreve {
  dni: string | null;
  email: string | null;
  activo: boolean;
}

export interface SocioDeFamilia {
  id: number;
  nombre: string;
  apellido: string;
  dni?: string;
  fecha_nacimiento: string;
  activo: boolean;
  talleres: { id: number; nombre: string }[];
}

export interface CuentaDeFamilia {
  deuda: number;
  cuotasPendientes: number;
  /** Pendientes con el vencimiento ya pasado: son las que cuentan como atraso */
  cuotasVencidas: number;
  alDia: boolean;
  /** Lo que la familia pagó de más y todavía no se usó */
  saldoAFavor?: number;
}

export interface FamiliaResumen {
  id: number;
  nombre: string;
  direccion: string | null;
  activo: boolean;
  responsables: ResponsableBreve[];
  socios: SocioDeFamilia[];
  tieneAccesoPortal?: boolean;
  /** Solo viene si quien consulta puede ver cuotas */
  cuenta?: CuentaDeFamilia;
}

export type MotivoSugerencia = 'documento' | 'telefono' | 'domicilio' | 'apellido';

export interface Sugerencia extends FamiliaResumen {
  motivo: MotivoSugerencia;
  etiqueta: string;
}

export interface CuotaDeFamilia {
  id: number;
  mes: number;
  anio: number;
  estado: 'pendiente' | 'pagada';
  monto_original: string;
  descuento_aplicado: string;
  monto_final: string;
  /** "social" o "actividad" */
  concepto: string;
  /** Cómo se muestra: "Cuota social", "Fútbol · Liga 2012" */
  descripcion: string;
  vencimiento: string;
  /** La frase que explica el descuento: "Hermano 50 %. Paga completo: Santino" */
  descuento_detalle: string | null;
  alumno: { id: number; nombre: string; apellido: string };
  /** Solo en la cuota de una actividad */
  taller: { id: number; nombre: string } | null;
  abonado: number;
  saldo: number;
}

export interface FamiliaDetalle {
  id: number;
  nombre: string;
  direccion: string | null;
  notas: string | null;
  activo: boolean;
  creado_at: string;
  responsables: Responsable[];
  socios: SocioDeFamilia[];
  /** Solo si quien consulta puede ver cuotas */
  cuenta?: CuentaDeFamilia;
  cuotas?: CuotaDeFamilia[];
  /** Solo si quien consulta administra los accesos del portal */
  accesos?: { id: number; nombre: string; email: string; activo: boolean }[];
}

export const INPUT = 'w-full py-2.5 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium';
export const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
export const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50';
export const BTN_SECUNDARIO = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm';

export const anioDe = (fecha: string) => fecha.substring(0, 4);

/** "Santino (2014) y Felipe (2016)" */
export function listaDeSocios(socios: SocioDeFamilia[]): string {
  const partes = socios.filter((s) => s.activo).map((s) => `${s.nombre} (${anioDe(s.fecha_nacimiento)})`);
  if (partes.length === 0) return 'Sin socios activos';
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

/** "223 600-1234": más fácil de leer y de dictar que diez dígitos seguidos. */
export function fmtTelefono(telefono: string): string {
  const d = telefono.replace(/\D/g, '');
  if (d.length !== 10) return telefono;
  // Buenos Aires: característica de dos dígitos y número de ocho
  if (d.startsWith('11')) return `11 ${d.slice(2, 6)}-${d.slice(6)}`;
  return `${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Abre el WhatsApp de quien está usando el sistema, con el chat de ese número. */
export function linkWhatsApp(telefono: string, texto?: string): string {
  let d = telefono.replace(/\D/g, '');
  if (d.startsWith('54')) d = d.slice(2);
  if (d.startsWith('9') && d.length === 11) d = d.slice(1);
  if (d.startsWith('0')) d = d.slice(1);
  return `https://wa.me/549${d}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}
