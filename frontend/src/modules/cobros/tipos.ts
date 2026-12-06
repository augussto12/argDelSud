import { MESES, fmtFecha, fmtMoney } from '../../shared/utils/format';

// Cobros: lo que entra de una familia sale con un recibo numerado.

export interface ItemDeRecibo {
  cuota_id: number;
  alumno: string;
  descripcion: string;
  mes: number;
  anio: number;
  concepto: string;
  monto: number;
}

export interface Recibo {
  id: number;
  numero: number;
  fecha: string;
  total: number;
  /** El código del QR: abre la página pública del recibo */
  codigo: string;
  observaciones: string | null;
  creado_at: string;
  anulado: boolean;
  anulado_at: string | null;
  motivo_anulacion: string | null;
  familia: { id: number; nombre: string };
  responsable: { nombre: string; telefono: string | null; email?: string | null } | null;
  registrado_por: { id: number; nombre: string } | null;
  anulado_por: { id: number; nombre: string } | null;
  /** a_verificar: una transferencia que tesorería todavía no confirmó contra el banco */
  medios: { medio: string; nombre: string; monto: number; numero_operacion: string | null; a_verificar?: boolean }[];
  /** Lo que se pagó con la plata de este recibo */
  items: ItemDeRecibo[];
  /** Lo que quedó a cuenta al emitirlo (pagó de más) */
  a_cuenta: number;
  /** De eso, lo que después se usó en otras cuotas */
  aplicaciones: ItemDeRecibo[];
  /** Lo que todavía tiene a favor de este recibo */
  saldo_disponible: number;
}

export interface Pendiente {
  id: number;
  anio: number;
  mes: number;
  concepto: string;
  alumno: { id: number; nombre: string; apellido: string };
  descripcion: string;
  vencimiento: string;
  monto_final: number;
  abonado: number;
  saldo: number;
}

export interface ParaCobrar {
  familia: { id: number; nombre: string; activo: boolean };
  responsable: { nombre: string; telefono: string | null } | null;
  socios: { id: number; nombre: string; apellido: string }[];
  pendientes: Pendiente[];
  deuda: number;
  saldo_a_favor: number;
  medios: { clave: string; nombre: string; requiere_verificacion?: boolean }[];
  ultimo_medio: string | null;
}

export interface DeudorFamilia {
  familia: { id: number; nombre: string; activo: boolean };
  responsable: { nombre: string; telefono: string | null } | null;
  socios: string[];
  deuda: number;
  cuotasPendientes: number;
  cuotasVencidas: number;
  venceDesde: string | null;
  mesesAtraso: number;
  saldoAFavor: number;
  ultimoPago: string | null;
}

export const INPUT = 'w-full py-2.5 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium';
export const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
export const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50';
export const BTN_SECUNDARIO = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm disabled:opacity-50';

/** "N.º 000123" */
export const numeroDeRecibo = (numero: number) => `N.º ${String(numero).padStart(6, '0')}`;

/** La dirección pública del recibo: es lo que abre el QR y lo que se manda por WhatsApp. */
export const urlDeRecibo = (codigo: string) => `${window.location.origin}/recibo/${codigo}`;

/** "Santino, Felipe y Mateo" */
export function listaDeNombres(nombres: string[]): string {
  const unicos = [...new Set(nombres)];
  if (unicos.length <= 1) return unicos[0] ?? '';
  return `${unicos.slice(0, -1).join(', ')} y ${unicos[unicos.length - 1]}`;
}

/** El texto que acompaña al recibo cuando se manda por WhatsApp. */
export function mensajeDeRecibo(r: Recibo): string {
  return [
    `Recibo ${numeroDeRecibo(r.numero)} · Club Argentinos del Sud`,
    `Familia ${r.familia.nombre} · ${fmtFecha(r.fecha)}`,
    `Total: ${fmtMoney(r.total)}`,
    `Lo podés ver acá: ${urlDeRecibo(r.codigo)}`,
  ].join('\n');
}

/** Abre el programa de correo con el recibo listo para mandarle al titular de la familia. */
export function linkMailDeRecibo(email: string, r: Recibo): string {
  const asunto = `Recibo ${numeroDeRecibo(r.numero)} · Club Argentinos del Sud`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(mensajeDeRecibo(r))}`;
}

/** Reemplaza {responsable}, {socios} y {monto} en el mensaje de aviso de deuda. */
export function mensajeDeDeuda(plantilla: string, d: DeudorFamilia): string {
  const nombre = (d.responsable?.nombre ?? '').split(' ')[0];
  return plantilla
    .split('{responsable}').join(nombre)
    .split('{socios}').join(listaDeNombres(d.socios))
    .split('{monto}').join(fmtMoney(d.deuda))
    .replace(/\s+,/g, ',')
    .trim();
}

export const periodoDe = (c: { mes: number; anio: number }) => `${MESES[c.mes]} ${c.anio}`;
