import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import api from '../../../shared/api/client';
import Spinner from '../../../shared/components/Spinner';
import { getErrorMessage } from '../../../shared/utils/apiError';
import { MESES, fmtMoney } from '../../../shared/utils/format';

/**
 * Cobranza: lo que la comisión mira a fin de mes. Cuánto se esperaba cobrar y cuánto se cobró,
 * por actividad; cuánta deuda hay y de cuándo; y cuánta plata resigna el club por los descuentos.
 */

interface Cobranza {
  mes: number;
  anio: number;
  actividades: { clave: string; nombre: string; cuotas: number; esperado: number; cobrado: number; pendiente: number; porcentaje: number }[];
  totales: { esperado: number; cobrado: number; pendiente: number; porcentaje: number };
  /** meses: 0 = del mes en curso, 1 y 2 = de meses anteriores, 3 = de tres meses o más */
  antiguedad: { meses: number; cuotas: number; familias: number; deuda: number }[];
  descuentos: { nombre: string; cuotas: number; socios: number; monto: number }[];
  totalDescuentos: number;
  porcentajeDescuentos: number;
}

const TITULO = 'px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted border-b border-card';
const TH = 'px-4 py-2.5 font-semibold text-muted uppercase tracking-wider text-xs whitespace-nowrap';
const ANTIGUEDAD = ['Del mes en curso', 'De hace 1 mes', 'De hace 2 meses', 'De 3 meses o más'];
const COLOR_ANTIGUEDAD = ['text-heading', 'text-warning-600', 'text-warning-600', 'text-danger-500'];

/** Barra de avance de lo cobrado sobre lo esperado. */
function Avance({ porcentaje }: { porcentaje: number }) {
  const ancho = Math.max(0, Math.min(100, porcentaje));
  return (
    <div className="flex items-center gap-2 min-w-[130px]">
      <div className="flex-1 h-2 rounded-full bg-surface-alt overflow-hidden" role="img" aria-label={`${porcentaje} % cobrado`}>
        <div className={`h-full rounded-full ${ancho >= 85 ? 'bg-success-500' : ancho >= 60 ? 'bg-accent-500' : 'bg-warning-500'}`} style={{ width: `${ancho}%` }} />
      </div>
      <span className="text-xs font-semibold text-body tabular-nums w-12 text-right">{porcentaje.toLocaleString('es-AR')} %</span>
    </div>
  );
}

export default function CobranzaTab() {
  const ahora = new Date();
  const [periodo, setPeriodo] = useState({ mes: ahora.getMonth() + 1, anio: ahora.getFullYear() });
  const [datos, setDatos] = useState<Cobranza | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/cuotas/reportes/cobranza', { params: periodo })
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar la cobranza')));
  }, [periodo]);

  const mover = (delta: number) => setPeriodo(({ mes, anio }) => {
    const fecha = new Date(anio, mes - 1 + delta, 1);
    return { mes: fecha.getMonth() + 1, anio: fecha.getFullYear() };
  });
  const esElActual = periodo.mes === ahora.getMonth() + 1 && periodo.anio === ahora.getFullYear();

  return (
    <div className="space-y-5 animate-fadeIn">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => mover(-1)} aria-label="Mes anterior" className="tap-target rounded-lg border border-card bg-card hover-surface cursor-pointer"><ChevronLeft size={18} /></button>
        <p className="text-base font-bold text-heading min-w-[150px] text-center">{MESES[periodo.mes]} {periodo.anio}</p>
        <button type="button" onClick={() => mover(1)} disabled={esElActual} aria-label="Mes siguiente" className="tap-target rounded-lg border border-card bg-card hover-surface cursor-pointer disabled:opacity-40 disabled:cursor-default"><ChevronRight size={18} /></button>
      </div>

      {error && <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>}
      {!datos && !error && <Spinner text="Cargando la cobranza..." />}

      {datos && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-card border border-card rounded-xl p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-muted">Se esperaba cobrar</p>
              <p className="text-xl font-bold text-heading tabular-nums mt-1">{fmtMoney(datos.totales.esperado)}</p>
            </div>
            <div className="bg-card border border-card rounded-xl p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-muted">Se cobró</p>
              <p className="text-xl font-bold text-success-600 tabular-nums mt-1">{fmtMoney(datos.totales.cobrado)}</p>
              <div className="mt-2"><Avance porcentaje={datos.totales.porcentaje} /></div>
            </div>
            <div className="bg-card border border-card rounded-xl p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-muted">Falta cobrar</p>
              <p className="text-xl font-bold text-warning-600 tabular-nums mt-1">{fmtMoney(datos.totales.pendiente)}</p>
            </div>
          </div>

          <section className="bg-card border border-card rounded-xl overflow-hidden">
            <p className={TITULO}>Cobranza de {MESES[datos.mes].toLowerCase()} por actividad</p>
            {datos.actividades.length === 0 ? (
              <p className="p-6 text-sm text-muted text-center">No hay cuotas de ese mes.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-card bg-surface-alt">
                      <th className={`${TH} text-left`}>Actividad</th>
                      <th className={`${TH} text-right`}>Cuotas</th>
                      <th className={`${TH} text-right`}>Esperado</th>
                      <th className={`${TH} text-right`}>Cobrado</th>
                      <th className={`${TH} text-right`}>Falta</th>
                      <th className={`${TH} text-left`}>Avance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.actividades.map((a) => (
                      <tr key={a.clave} className="border-b border-card last:border-b-0">
                        <td className="px-4 py-2.5 font-medium text-heading whitespace-nowrap">{a.nombre}</td>
                        <td className="px-4 py-2.5 text-right text-muted tabular-nums">{a.cuotas}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{fmtMoney(a.esperado)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-success-600 tabular-nums whitespace-nowrap">{fmtMoney(a.cobrado)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{fmtMoney(a.pendiente)}</td>
                        <td className="px-4 py-2.5"><Avance porcentaje={a.porcentaje} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-card border border-card rounded-xl">
            <p className={TITULO}>Deuda de hoy, según de cuándo es</p>
            <div className="grid grid-cols-2 lg:grid-cols-4">
              {datos.antiguedad.map((a) => (
                <div key={a.meses} className="p-4 border-b lg:border-b-0 border-r border-card last:border-r-0 even:border-r-0 lg:even:border-r">
                  <p className="text-xs text-muted">{ANTIGUEDAD[a.meses]}</p>
                  <p className={`text-lg font-bold tabular-nums mt-0.5 ${a.deuda > 0 ? COLOR_ANTIGUEDAD[a.meses] : 'text-muted'}`}>{fmtMoney(a.deuda)}</p>
                  <p className="text-xs text-muted mt-0.5">
                    {a.deuda > 0 ? `${a.familias === 1 ? '1 familia' : `${a.familias} familias`} · ${a.cuotas === 1 ? '1 cuota' : `${a.cuotas} cuotas`}` : 'Nadie debe'}
                  </p>
                </div>
              ))}
            </div>
            <p className="px-4 py-2.5 text-xs text-muted border-t border-card">Es la deuda al día de hoy, no la del mes elegido. El detalle por familia está en Deudores.</p>
          </section>

          <section className="bg-card border border-card rounded-xl overflow-hidden">
            <p className={TITULO}>Lo que el club resigna por descuentos en {MESES[datos.mes].toLowerCase()}</p>
            {datos.descuentos.length === 0 ? (
              <p className="p-6 text-sm text-muted text-center">Ese mes no hubo cuotas con descuento.</p>
            ) : (
              <>
                {datos.descuentos.map((d) => (
                  <div key={d.nombre} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-2.5 border-b border-card">
                    <span className="flex-1 min-w-[140px] text-sm font-medium text-heading">{d.nombre}</span>
                    <span className="text-xs text-muted">{d.socios === 1 ? '1 socio' : `${d.socios} socios`} · {d.cuotas === 1 ? '1 cuota' : `${d.cuotas} cuotas`}</span>
                    <span className="text-sm font-bold text-heading tabular-nums w-28 text-right">{fmtMoney(d.monto)}</span>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-x-4 px-4 py-3">
                  <span className="flex-1 text-sm font-bold text-heading">Total</span>
                  <span className="text-xs text-muted">{datos.porcentajeDescuentos.toLocaleString('es-AR')} % de lo que se cobraría sin descuentos</span>
                  <span className="text-sm font-bold text-heading tabular-nums w-28 text-right">{fmtMoney(datos.totalDescuentos)}</span>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
