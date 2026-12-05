import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import api from '../../../shared/api/client';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { INPUT, listaDeSocios, type FamiliaResumen } from '../tipos';

interface Props {
  onElegir: (familia: FamiliaResumen) => void;
  /** Una familia que no hay que ofrecer (por ejemplo, la que el socio ya tiene). */
  excluirId?: number;
  /** También ofrece las dadas de baja: sumarles un socio las reactiva. */
  incluirInactivas?: boolean;
  id?: string;
  error?: boolean;
}

/** Busca una familia por apellido, por un socio o por el documento o teléfono de un responsable. */
export default function BuscadorDeFamilia({ onElegir, excluirId, incluirInactivas = false, id = 'buscar-familia', error }: Props) {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<FamiliaResumen[]>([]);
  const [buscado, setBuscado] = useState('');
  const debounced = useDebounce(texto, 300);

  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) return;
    let cancelado = false;
    api.get('/familias', { params: { search: q, ...(incluirInactivas ? {} : { activo: 'true' }) } })
      .then(({ data }) => { if (!cancelado) { setResultados(data.data ?? []); setBuscado(q); } })
      .catch(() => { if (!cancelado) { setResultados([]); setBuscado(q); } });
    return () => { cancelado = true; };
  }, [debounced, incluirInactivas]);

  const q = debounced.trim();
  const visibles = q.length < 2 ? [] : resultados.filter((f) => f.id !== excluirId).slice(0, 8);
  const sinResultados = q.length >= 2 && buscado === q && visibles.length === 0;

  return (
    <div>
      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" />
        <input id={id} type="search" value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off"
          placeholder="Apellido, socio, documento o teléfono..."
          className={`${INPUT} pl-9 ${error ? 'border-danger-400' : ''}`} />
      </div>
      {visibles.length > 0 && (
        <div className="mt-2 rounded-lg border border-card max-h-52 overflow-y-auto">
          {visibles.map((f) => (
            <button key={f.id} type="button" onClick={() => { onElegir(f); setTexto(''); setResultados([]); }}
              className="w-full text-left px-3 py-2.5 border-b border-card last:border-b-0 hover-surface cursor-pointer">
              <span className="block text-sm font-semibold text-heading">
                Familia {f.nombre}
                {!f.activo && <span className="ml-2 chip px-2 py-0.5 rounded-full text-[10px] font-semibold align-middle">Dada de baja</span>}
              </span>
              <span className="block text-xs text-muted truncate">
                {listaDeSocios(f.socios)}{f.responsables[0] ? ` · ${f.responsables[0].nombre}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      {sinResultados && <p className="mt-1.5 text-xs text-muted">No hay familias que coincidan con «{q}».</p>}
    </div>
  );
}
