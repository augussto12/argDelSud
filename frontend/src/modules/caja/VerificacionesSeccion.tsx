import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, CircleAlert, X } from 'lucide-react';
import api from '../../shared/api/client';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtFecha, fmtMoney } from '../../shared/utils/format';
import MotivoModal from './MotivoModal';
import type { Verificacion, Verificaciones } from './tipos';

/**
 * Transferencias a verificar: cobros anotados con un comprobante que tesorería todavía no vio
 * en el banco. «Llegó» la acredita; «No llegó» anula el recibo y las cuotas vuelven a deberse.
 */

const TH = 'text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs whitespace-nowrap';

export default function VerificacionesSeccion({ version, onCambio }: { version: number; onCambio: () => void }) {
  const puedeVerificar = usePuede('tesoreria.verificar');
  const puedeAnularCobro = usePuede('cuotas.anular_cobro');

  const [datos, setDatos] = useState<Verificaciones | null>(null);
  const [error, setError] = useState('');
  const [acreditando, setAcreditando] = useState<number | null>(null);
  const [noLlego, setNoLlego] = useState<Verificacion | null>(null);

  useEffect(() => {
    api.get('/tesoreria/verificaciones')
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudieron cargar las transferencias a verificar')));
  }, [version]);

  const acreditar = async (v: Verificacion) => {
    if (acreditando !== null) return;
    setAcreditando(v.id);
    try {
      await api.post(`/tesoreria/verificaciones/${v.id}/acreditar`, {});
      useToastStore.getState().success('Transferencia acreditada', `Familia ${v.recibo.familia.nombre} · ${fmtMoney(v.monto)}`);
      onCambio();
    } catch (err) {
      useToastStore.getState().error('No se pudo acreditar', getErrorMessage(err));
    } finally {
      setAcreditando(null);
    }
  };

  return (
    <section aria-labelledby="titulo-verificar">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="titulo-verificar" className="text-lg font-bold text-heading">Transferencias a verificar</h2>
        {datos && datos.cantidad > 0 && (
          <p className="text-sm font-semibold text-warning-600 tabular-nums">{datos.cantidad === 1 ? '1 pendiente' : `${datos.cantidad} pendientes`} · {fmtMoney(datos.total)}</p>
        )}
      </div>
      <p className="text-sm text-muted mt-0.5 mb-4 max-w-2xl">
        Cobros anotados con el comprobante de la familia. Tildalos cuando veas la plata en el banco; si no llegó, se anula el recibo y las cuotas vuelven a quedar pendientes.
      </p>

      {error && <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>}
      {datos && datos.cantidad === 0 && (
        <div className="bg-card border border-card rounded-xl p-4 text-sm text-muted">No hay transferencias a verificar.</div>
      )}
      {datos && datos.cantidad > 0 && (
        <div className="bg-card border border-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card bg-surface-alt">
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Familia</th>
                  <th className={`${TH} text-right`}>Monto</th>
                  <th className={TH}>N.º de operación</th>
                  <th className={TH}>Recibo</th>
                  <th className={TH}>Cobró</th>
                  <th className={TH}><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {datos.pendientes.map((v) => (
                  <tr key={v.id} className="border-b border-card last:border-b-0">
                    <td className="px-4 py-3 whitespace-nowrap text-body">{fmtFecha(v.recibo.fecha)}</td>
                    <td className="px-4 py-3 font-medium whitespace-nowrap">
                      <Link to={`/familias?id=${v.recibo.familia.id}`} className="text-heading hover:text-accent-500">{v.recibo.familia.nombre}</Link>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap">{fmtMoney(v.monto)}</td>
                    <td className="px-4 py-3 min-w-[170px]">
                      {v.numero_operacion ?? <span className="text-muted">Sin número</span>}
                      {v.operacion_repetida && (
                        <span className="flex items-center gap-1 text-xs font-semibold text-danger-500 mt-0.5">
                          <CircleAlert size={12} /> Figura en otro recibo
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted tabular-nums">N.º {v.recibo.numero}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">{v.recibo.registrado_por?.nombre ?? '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {puedeVerificar && (
                          <button type="button" onClick={() => acreditar(v)} disabled={acreditando !== null}
                            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg bg-success-100 text-success-700 text-xs font-semibold hover:opacity-80 transition-opacity cursor-pointer disabled:opacity-50 whitespace-nowrap">
                            <Check size={14} /> {acreditando === v.id ? 'Un momento…' : 'Llegó'}
                          </button>
                        )}
                        {puedeAnularCobro && (
                          <button type="button" onClick={() => setNoLlego(v)}
                            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-card text-danger-500 text-xs font-semibold hover-surface transition-colors cursor-pointer whitespace-nowrap">
                            <X size={14} /> No llegó
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {noLlego && (
        <MotivoModal
          titulo="La transferencia no llegó"
          texto={<>Se anula el recibo N.º {noLlego.recibo.numero} de la familia <strong>{noLlego.recibo.familia.nombre}</strong> ({fmtMoney(noLlego.monto)}). Las cuotas que cubría vuelven a quedar pendientes y el ingreso se revierte en tesorería. El recibo no se borra: queda anulado.</>}
          ejemplo="Ej.: no figura en el resumen del banco"
          boton="Anular el recibo" minimo={5}
          enviar={(motivo) => api.post(`/cobros/recibos/${noLlego.recibo.id}/anular`, { motivo })}
          exito="Recibo anulado" onClose={() => setNoLlego(null)} onHecho={() => { setNoLlego(null); onCambio(); }}
        />
      )}
    </section>
  );
}
