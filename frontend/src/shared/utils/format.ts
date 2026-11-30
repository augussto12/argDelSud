/**
 * Formateo de fechas, horas y plata — un solo lugar para toda la app.
 *
 * Regla de fechas: las columnas DATE llegan del backend como "2026-03-01T00:00:00.000Z".
 * NO hay que pasarlas por `new Date(...).toLocaleDateString()`: en Argentina (UTC-3) eso
 * las convierte al día anterior. Se formatean tomando directamente la parte YYYY-MM-DD.
 */

export const MESES = [
  '', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const pad = (n: number) => String(n).padStart(2, '0');

/** Fecha de hoy del dispositivo como "YYYY-MM-DD" (hora local, no UTC). */
export function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Columna DATE ("YYYY-MM-DD" o ISO completo) → "dd/mm/aaaa", sin corrimiento de zona horaria. */
export function fmtFecha(valor?: string | null): string {
  if (!valor) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

/** Columna DATE → "YYYY-MM-DD" para un <input type="date">. */
export function fechaParaInput(valor?: string | null): string {
  return valor ? valor.substring(0, 10) : '';
}

/** Nombre del día de la semana de una fecha "YYYY-MM-DD". */
export function diaDeLaSemana(fechaISO: string): string {
  const [a, m, d] = fechaISO.split('-').map(Number);
  return DIAS_SEMANA[new Date(a, m - 1, d).getDay()] ?? '';
}

/** Marca de tiempo (creado_at) → "dd/mm/aaaa" en hora local. */
export function fmtFechaDeTimestamp(valor?: string | null): string {
  if (!valor) return '—';
  const d = new Date(valor);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Marca de tiempo → "HH:MM" en hora local. */
export function fmtHoraDeTimestamp(valor?: string | null): string {
  if (!valor) return '';
  const d = new Date(valor);
  // hour12: false → siempre 24 hs ("20:02"), sin depender de cómo el navegador formatee es-AR
  return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Columna TIME ("1970-01-01T18:00:00.000Z") → "18:00". */
export function fmtHora(valor?: string | null): string {
  if (!valor) return '';
  return valor.length >= 16 ? valor.substring(11, 16) : valor;
}

/** Importe en pesos: sin decimales si es redondo, con dos si tiene centavos. */
export function fmtMoney(valor: string | number | null | undefined): string {
  const n = typeof valor === 'number' ? valor : parseFloat(String(valor ?? 0));
  if (isNaN(n)) return '$0';
  const tieneCentavos = Math.abs(n - Math.round(n)) > 0.004;
  // El signo va antes del símbolo: −$5.000, no $-5.000
  const numero = Math.abs(n).toLocaleString('es-AR', {
    minimumFractionDigits: tieneCentavos ? 2 : 0,
    maximumFractionDigits: tieneCentavos ? 2 : 0,
  });
  return (n < 0 ? '−$' : '$') + numero;
}

/** Redondea a 2 decimales (evita 0.1 + 0.2 = 0.30000000000000004 al sumar pagos). */
export const redondear = (n: number) => Math.round(n * 100) / 100;

export const capitalizar = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
