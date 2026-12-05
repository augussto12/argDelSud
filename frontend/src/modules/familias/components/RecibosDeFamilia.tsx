import { useCallback, useEffect, useState } from 'react';
import { Receipt } from 'lucide-react';
import api from '../../../shared/api/client';
import { fmtFecha, fmtMoney } from '../../../shared/utils/format';
import ReciboModal from '../../cobros/ReciboModal';
import { listaDeNombres, numeroDeRecibo, type Recibo } from '../../cobros/tipos';

const TITULO = 'text-xs font-bold uppercase tracking-wider text-muted';
const A_LA_VISTA = 6;

/** Los recibos emitidos a una familia, del más nuevo al más viejo: para volver a imprimir, mandar o anular. */
export default function RecibosDeFamilia({ familiaId, onCambio }: { familiaId: number; onCambio: () => void }) {
  const [recibos, setRecibos] = useState<Recibo[]>([]);
  const [verTodos, setVerTodos] = useState(false);
  const [abierto, setAbierto] = useState<Recibo | null>(null);

  const cargar = useCallback(() => {
    api.get('/cobros/recibos', { params: { familia_id: familiaId } })
      .then(({ data }) => setRecibos(data.data ?? []))
      .catch(() => setRecibos([]));
  }, [familiaId]);

  useEffect(() => { cargar(); }, [cargar]);

  if (recibos.length === 0) return null;
  const visibles = verTodos ? recibos : recibos.slice(0, A_LA_VISTA);

  return (
    <section className="bg-card border border-card rounded-xl mt-4">
      <div className="px-4 py-3 border-b border-card"><p className={TITULO}>Recibos</p></div>
      {visibles.map((r) => (
        <button key={r.id} type="button" onClick={() => setAbierto(r)}
          className={`w-full text-left flex items-center gap-3 px-4 py-2.5 border-b border-card last:border-b-0 hover-surface cursor-pointer ${r.anulado ? 'opacity-60' : ''}`}>
          <Receipt size={16} className="text-muted shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-heading">
              {numeroDeRecibo(r.numero)} <span className="font-normal text-muted">· {fmtFecha(r.fecha)}</span>
            </p>
            <p className="text-xs text-muted truncate">
              {r.items.length > 0 ? listaDeNombres(r.items.map((i) => i.alumno.split(' ')[0])) : 'Pago a cuenta'}
              {' · '}{r.medios.map((m) => m.nombre.toLowerCase()).join(' y ')}
              {r.saldo_disponible > 0 ? ` · ${fmtMoney(r.saldo_disponible)} a favor` : ''}
            </p>
          </div>
          {r.anulado && <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-danger-100 text-danger-700">Anulado</span>}
          <p className={`font-semibold tabular-nums ${r.anulado ? 'line-through text-muted' : 'text-heading'}`}>{fmtMoney(r.total)}</p>
        </button>
      ))}
      {!verTodos && recibos.length > A_LA_VISTA && (
        <button onClick={() => setVerTodos(true)} className="w-full py-2.5 text-xs font-semibold text-accent-500 hover-surface cursor-pointer rounded-b-xl">Ver los recibos anteriores</button>
      )}

      {abierto && (
        <ReciboModal recibo={abierto} onClose={() => setAbierto(null)}
          onCambio={() => { cargar(); onCambio(); }} />
      )}
    </section>
  );
}
