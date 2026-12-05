import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Home, Phone, Smartphone, ChevronRight } from 'lucide-react';
import api from '../../shared/api/client';
import Spinner from '../../shared/components/Spinner';
import TablePagination from '../../shared/components/TablePagination';
import EstadoFiltro from '../../shared/components/EstadoFiltro';
import { useDebounce } from '../../shared/hooks/useDebounce';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtMoney } from '../../shared/utils/format';
import FamiliaFicha from './components/FamiliaFicha';
import { anioDe, fmtTelefono, type CuentaDeFamilia, type FamiliaResumen } from './tipos';

/**
 * Familias: el grupo de socios que el club cobra junto.
 * No hay "nueva familia": se arma sola al cargar un socio (pantalla Alumnos).
 */
export default function FamiliasPage() {
  const [params, setParams] = useSearchParams();
  const idAbierto = Number(params.get('id')) || null;

  const [familias, setFamilias] = useState<FamiliaResumen[]>([]);
  const [search, setSearch] = useState('');
  const [verActivas, setVerActivas] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const debounced = useDebounce(search, 300);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const q: Record<string, string> = { activo: String(verActivas) };
      if (debounced.trim()) q.search = debounced.trim();
      const { data } = await api.get('/familias', { params: q });
      setFamilias(data.data ?? []);
    } catch (err) {
      setFamilias([]);
      setError(getErrorMessage(err, 'No se pudieron cargar las familias.'));
    } finally { setLoading(false); }
  }, [debounced, verActivas]);

  useEffect(() => { setPage(1); cargar(); }, [cargar]);

  const abrir = (id: number) => setParams({ id: String(id) });
  // Al volver se recarga: en la ficha pudo cambiar el nombre, el titular o el estado
  const volver = () => { setParams({}); cargar(); };

  if (idAbierto) return <FamiliaFicha key={idAbierto} id={idAbierto} onVolver={volver} />;

  const visibles = familias.slice((page - 1) * pageSize, page * pageSize);
  const vacio = error
    ? error
    : debounced.trim()
      ? `No hay familias ${verActivas ? 'activas' : 'dadas de baja'} que coincidan con «${debounced.trim()}»`
      : verActivas ? 'Todavía no hay familias. Se arman solas al cargar un alumno.' : 'No hay familias dadas de baja';

  return (
    <div className="animate-slideUp space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-heading">Familias</h1>
        <p className="text-sm text-muted mt-0.5">Cada familia con sus socios, a quién llamar y cómo viene con las cuotas</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary-400" />
          <input type="search" placeholder="Apellido, socio, documento o teléfono..." aria-label="Buscar familias"
            value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border bg-input border-input text-sm text-heading placeholder:text-secondary-400 transition-colors" />
        </div>
        <EstadoFiltro value={verActivas} onChange={setVerActivas} labels={['Activas', 'Inactivas']} />
      </div>

      {loading ? (
        <Spinner text="Cargando familias..." />
      ) : familias.length === 0 ? (
        <div className="bg-card border border-card rounded-xl flex flex-col items-center justify-center py-16 text-center px-4">
          <Home size={32} className="mb-2 text-secondary-300" />
          <p className={error ? 'text-danger-500 font-medium' : 'text-muted'}>{vacio}</p>
        </div>
      ) : (
        <div className="bg-card border border-card rounded-xl overflow-hidden">
          {visibles.map((f) => {
            const titular = f.responsables[0];
            const activos = f.socios.filter((s) => s.activo);
            return (
              <button key={f.id} onClick={() => abrir(f.id)}
                className="w-full text-left flex items-center gap-3 px-4 py-3.5 border-b border-card last:border-b-0 hover-row transition-colors cursor-pointer">
                <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-x-6 gap-y-1">
                  <div className="min-w-0">
                    <p className="font-semibold text-heading truncate">
                      Familia {f.nombre}
                      {f.tieneAccesoPortal && <Smartphone size={13} className="inline-block ml-2 -mt-0.5 text-accent-400" aria-label="Tiene acceso al portal" />}
                    </p>
                    <p className="text-sm text-body truncate">
                      {activos.length === 0
                        ? <span className="text-muted">Sin socios activos</span>
                        : activos.map((s, i) => (
                          <span key={s.id}>{i > 0 && ' · '}{s.nombre} <span className="text-muted">({anioDe(s.fecha_nacimiento)})</span></span>
                        ))}
                    </p>
                  </div>
                  <div className="min-w-0 md:self-center">
                    {titular ? (
                      <p className="text-sm text-body truncate">
                        {titular.nombre}
                        {titular.telefono && <span className="text-muted"> · <Phone size={12} className="inline-block -mt-0.5" /> {fmtTelefono(titular.telefono)}</span>}
                      </p>
                    ) : <p className="text-sm text-warning-600">Falta cargar un responsable</p>}
                  </div>
                </div>
                {f.cuenta && <EstadoDeCuenta cuenta={f.cuenta} />}
                <ChevronRight size={18} className="text-secondary-300 shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {familias.length > 0 && (
        <div className="bg-card border border-card rounded-xl overflow-hidden">
          <TablePagination currentPage={page} totalItems={familias.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </div>
      )}
    </div>
  );
}

function EstadoDeCuenta({ cuenta }: { cuenta: CuentaDeFamilia }) {
  if (cuenta.deuda <= 0) {
    return <span className="shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold bg-success-100 text-success-700">Al día</span>;
  }
  return (
    <span className="shrink-0 text-right">
      <span className={`block text-sm font-bold tabular-nums ${cuenta.alDia ? 'text-heading' : 'text-danger-500'}`}>{fmtMoney(cuenta.deuda)}</span>
      <span className="block text-[11px] text-muted">
        {cuenta.alDia ? 'mes en curso' : `${cuenta.cuotasVencidas} ${cuenta.cuotasVencidas === 1 ? 'vencida' : 'vencidas'}`}
      </span>
    </span>
  );
}
