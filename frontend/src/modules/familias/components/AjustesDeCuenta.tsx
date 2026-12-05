import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Award } from 'lucide-react';
import api from '../../../shared/api/client';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { usePuede } from '../../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../../shared/utils/apiError';
import { fmtFecha, fmtMoney } from '../../../shared/utils/format';

interface Importe { monto_original: number; descuento: number; monto_final: number; detalle: string | null }
interface Cambio {
  cuota_id: number;
  alumno: string;
  descripcion: string;
  actual: Importe;
  nuevo: Importe;
  abonado: number;
  /** false = ya tiene pagos por más que el importe nuevo: no se cambia */
  aplicable: boolean;
}
interface Faltante { clave: string; alumno: string; descripcion: string; montoFinal: number; detalle: string | null }
interface Calculo { cambios: Cambio[]; faltan: Faltante[]; avisos: string[] }

interface Descuento {
  id: number;
  tipo: { nombre: string; clase: string };
  destino: 'familia' | 'alumno' | 'inscripcion';
  alumno: { nombre: string } | null;
  taller: { nombre: string } | null;
  porcentaje: number | null;
  monto_fijo: number | null;
  motivo: string | null;
  fecha_fin: string;
  estado: string;
}

const TITULO = 'text-xs font-bold uppercase tracking-wider text-muted';

/**
 * Lo que la ficha de la familia agrega sobre sus cuotas:
 *  · si las cuotas pendientes de este mes cambiarían con las reglas de hoy (entró un hermano,
 *    se asignó una beca), lo muestra con el antes y el después y permite recalcular;
 *  · los descuentos vigentes de la familia y cuándo vencen.
 */
export default function AjustesDeCuenta({ familiaId, onCambio }: { familiaId: number; onCambio: () => void }) {
  const puedeRecalcular = usePuede('cuotas.ajustar');
  const puedeVerDescuentos = usePuede('descuentos.ver');
  const [calculo, setCalculo] = useState<Calculo | null>(null);
  const [descuentos, setDescuentos] = useState<Descuento[]>([]);
  const [recalculando, setRecalculando] = useState(false);

  const cargar = useCallback(() => {
    api.get(`/cuotas/familia/${familiaId}/calculo`).then(({ data }) => setCalculo(data.data)).catch(() => setCalculo(null));
    if (puedeVerDescuentos) {
      api.get('/descuentos', { params: { familia_id: familiaId, estado: 'vigentes' } })
        .then(({ data }) => setDescuentos(data.data ?? [])).catch(() => setDescuentos([]));
    }
  }, [familiaId, puedeVerDescuentos]);

  useEffect(() => { cargar(); }, [cargar]);

  const recalcular = async () => {
    setRecalculando(true);
    try {
      const { data } = await api.post(`/cuotas/familia/${familiaId}/recalcular`, {});
      useToastStore.getState().success('Cuotas recalculadas', data.message);
      cargar();
      onCambio();
    } catch (err) {
      useToastStore.getState().error('No se pudo recalcular', getErrorMessage(err));
    } finally { setRecalculando(false); }
  };

  const hayParaRecalcular = calculo && (calculo.cambios.length > 0 || calculo.faltan.length > 0);

  return (
    <>
      {hayParaRecalcular && (
        <section className="bg-card border-2 border-warning-400 rounded-xl mt-4">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-card">
            <div className="min-w-0">
              <p className={TITULO}>Cuotas de este mes para revisar</p>
              <p className="text-sm text-body mt-0.5">Con los precios y los descuentos de hoy quedarían distintas. Una cuota ya pagada no se toca.</p>
            </div>
            {puedeRecalcular && (
              <button onClick={recalcular} disabled={recalculando}
                className="ml-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50">
                <RefreshCw className={`w-4 h-4 ${recalculando ? 'animate-spin' : ''}`} />
                {recalculando ? 'Recalculando...' : 'Recalcular'}
              </button>
            )}
          </div>
          {calculo.cambios.map((c) => (
            <div key={c.cuota_id} className="px-4 py-2.5 border-b border-card last:border-b-0 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <p className="flex-1 min-w-0 text-body">{c.alumno} <span className="text-muted">· {c.descripcion}</span></p>
                <p className="tabular-nums whitespace-nowrap">
                  <span className="text-muted line-through">{fmtMoney(c.actual.monto_final)}</span>
                  <span className="mx-1.5 text-muted">→</span>
                  <span className="font-bold text-heading">{fmtMoney(c.nuevo.monto_final)}</span>
                </p>
              </div>
              <p className="text-xs text-muted mt-0.5">
                {c.aplicable
                  ? (c.nuevo.detalle ?? 'Sin descuento')
                  : `No se cambia: ya tiene pagos por ${fmtMoney(c.abonado)}, más que el importe nuevo.`}
              </p>
            </div>
          ))}
          {calculo.faltan.map((f) => (
            <div key={f.clave} className="px-4 py-2.5 border-b border-card last:border-b-0 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <p className="flex-1 min-w-0 text-body">{f.alumno} <span className="text-muted">· {f.descripcion}</span></p>
                <p className="tabular-nums whitespace-nowrap font-bold text-heading">{fmtMoney(f.montoFinal)}</p>
              </div>
              <p className="text-xs text-muted mt-0.5">Falta generarla{f.detalle ? `. ${f.detalle}` : ''}</p>
            </div>
          ))}
        </section>
      )}

      {calculo && calculo.avisos.length > 0 && !hayParaRecalcular && (
        <p className="mt-4 text-sm text-warning-600 bg-card border border-card rounded-xl px-4 py-3">{calculo.avisos.join(' ')}</p>
      )}

      {puedeVerDescuentos && descuentos.length > 0 && (
        <section className="bg-card border border-card rounded-xl mt-4">
          <div className="flex items-center px-4 py-3 border-b border-card">
            <p className={TITULO}>Descuentos y becas vigentes</p>
            <Link to="/descuentos" className="ml-auto text-xs font-semibold text-accent-500 hover:text-accent-600">Administrar</Link>
          </div>
          {descuentos.map((d) => (
            <div key={d.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-card last:border-b-0">
              <Award size={16} className="text-muted shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-heading truncate">
                  {d.tipo.nombre} · {d.monto_fijo !== null ? `paga ${fmtMoney(d.monto_fijo)}` : `${d.porcentaje ?? 0} %`}
                </p>
                <p className="text-xs text-muted truncate">
                  {d.destino === 'familia' ? 'Toda la familia' : d.destino === 'alumno' ? `${d.alumno?.nombre}: todas sus actividades` : `${d.alumno?.nombre} · ${d.taller?.nombre}`}
                  {d.motivo ? ` · ${d.motivo}` : ''}
                </p>
              </div>
              <span className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold ${d.estado === 'por_vencer' ? 'bg-warning-100 text-warning-700' : 'chip'}`}>
                Hasta el {fmtFecha(d.fecha_fin)}
              </span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
