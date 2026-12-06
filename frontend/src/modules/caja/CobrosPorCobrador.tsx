import { useEffect, useState } from 'react';
import api from '../../shared/api/client';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtMoney, hoyISO } from '../../shared/utils/format';
import { INPUT } from './tipos';

/**
 * Cobros por cobrador y por medio: lo que cada persona cobró en un día, para comparar con lo
 * que rinde al cerrar su caja.
 */

interface Cobros {
  desde: string;
  hasta: string;
  medios: { clave: string; nombre: string }[];
  cobradores: { usuario_id: number | null; nombre: string; recibos: number; medios: Record<string, string>; total: string }[];
  totales: Record<string, string>;
  total: string;
  recibos: number;
}

const TH = 'px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs whitespace-nowrap';

export default function CobrosPorCobrador({ version }: { version: number }) {
  const [fecha, setFecha] = useState(hoyISO());
  const [datos, setDatos] = useState<Cobros | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!fecha) return;
    api.get('/tesoreria/cobros-por-cobrador', { params: { desde: fecha, hasta: fecha } })
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudieron cargar los cobros')));
  }, [fecha, version]);

  return (
    <section aria-labelledby="titulo-cobradores">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div className="max-w-2xl">
          <h2 id="titulo-cobradores" className="text-lg font-bold text-heading">Cobros por cobrador</h2>
          <p className="text-sm text-muted mt-0.5">Lo que cobró cada persona en el día y con qué medio, para comparar con lo que rinde.</p>
        </div>
        <div>
          <label htmlFor="cobradores-fecha" className="sr-only">Día</label>
          <input id="cobradores-fecha" type="date" className={`${INPUT} w-auto`} value={fecha} max={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
        </div>
      </div>

      {error && <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>}
      {datos && datos.cobradores.length === 0 && (
        <div className="bg-card border border-card rounded-xl p-4 text-sm text-muted">Ese día no se cobró nada.</div>
      )}
      {datos && datos.cobradores.length > 0 && (
        <div className="bg-card border border-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card bg-surface-alt">
                  <th className={`${TH} text-left`}>Cobró</th>
                  <th className={`${TH} text-right`}>Recibos</th>
                  {datos.medios.map((m) => <th key={m.clave} className={`${TH} text-right`}>{m.nombre}</th>)}
                  <th className={`${TH} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody>
                {datos.cobradores.map((c) => (
                  <tr key={String(c.usuario_id)} className="border-b border-card">
                    <td className="px-4 py-2.5 font-medium text-heading whitespace-nowrap">{c.nombre}</td>
                    <td className="px-4 py-2.5 text-right text-muted tabular-nums">{c.recibos}</td>
                    {datos.medios.map((m) => (
                      <td key={m.clave} className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{c.medios[m.clave] ? fmtMoney(c.medios[m.clave]) : <span className="text-muted">—</span>}</td>
                    ))}
                    <td className="px-4 py-2.5 text-right font-bold text-heading tabular-nums whitespace-nowrap">{fmtMoney(c.total)}</td>
                  </tr>
                ))}
                <tr className="bg-surface-alt">
                  <td className="px-4 py-2.5 font-bold text-heading">Total</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{datos.recibos}</td>
                  {datos.medios.map((m) => <td key={m.clave} className="px-4 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">{fmtMoney(datos.totales[m.clave] ?? 0)}</td>)}
                  <td className="px-4 py-2.5 text-right font-bold text-heading tabular-nums whitespace-nowrap">{fmtMoney(datos.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
