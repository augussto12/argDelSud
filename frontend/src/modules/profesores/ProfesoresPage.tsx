import { useEffect, useState, useCallback } from 'react';
import api from '../../shared/api/client';
import type { Profesor, ApiResponse } from '../../shared/types';
import { Plus, Search, Pencil, Ban, GraduationCap, RotateCcw, KeyRound } from 'lucide-react';
import Spinner from '../../shared/components/Spinner';
import TableLoader from '../../shared/components/TableLoader';
import TablePagination from '../../shared/components/TablePagination';
import EstadoFiltro from '../../shared/components/EstadoFiltro';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { useDebounce } from '../../shared/hooks/useDebounce';
import { getErrorMessage } from '../../shared/utils/apiError';
import ProfesorFormModal from './components/ProfesorFormModal';

export default function ProfesoresPage() {
  // Alta, edición y baja de profesores
  const esAdmin = usePuede('personal.gestionar');
  const [profesores, setProfesores] = useState<Profesor[]>([]);
  const [search, setSearch] = useState('');
  const [verActivos, setVerActivos] = useState(true);
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Profesor | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const debouncedSearch = useDebounce(search, 300);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setErrorCarga('');
    try {
      const params: Record<string, string> = { activo: String(verActivos) };
      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
      const res = await api.get<ApiResponse<Profesor[]>>('/profesores', { params });
      setProfesores(res.data?.data ?? []);
    } catch (err) {
      setProfesores([]);
      setErrorCarga(getErrorMessage(err, 'No se pudieron cargar los profesores.'));
    } finally { setLoading(false); }
  }, [debouncedSearch, verActivos]);

  useEffect(() => { setPage(1); fetchData(); }, [fetchData]);

  const paginatedProfesores = profesores.slice((page - 1) * pageSize, page * pageSize);

  const handleDelete = async (p: Profesor) => {
    const confirmed = await showConfirm({ title: 'Desactivar profesor', message: `¿Seguro que querés desactivar a ${p.nombre} ${p.apellido}?`, confirmText: 'Desactivar', variant: 'danger' });
    if (!confirmed) return;
    try {
      await api.delete(`/profesores/${p.id}`);
      useToastStore.getState().success('Profesor desactivado', 'Lo encontrás en la pestaña "Inactivos".');
      fetchData();
    } catch (err) {
      // Ej: "tiene talleres activos a cargo" — el motivo lo explica el servidor
      useToastStore.getState().error('No se pudo desactivar', getErrorMessage(err));
    }
  };

  const handleReactivar = async (p: Profesor) => {
    try {
      await api.put(`/profesores/${p.id}`, { activo: true });
      useToastStore.getState().success('Profesor reactivado');
      fetchData();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'Error al reactivar profesor'));
    }
  };

  const vacio = errorCarga
    ? errorCarga
    : debouncedSearch.trim()
      ? `No hay profesores ${verActivos ? 'activos' : 'inactivos'} que coincidan con "${debouncedSearch.trim()}"`
      : verActivos ? 'Todavía no hay profesores cargados' : 'No hay profesores inactivos';

  const acciones = (p: Profesor, size: number) => esAdmin && (p.activo ? (
    <>
      <button onClick={() => { setEditing(p); setShowForm(true); }}
        className="tap-target rounded-lg text-accent-400 hover-surface transition-colors cursor-pointer" title="Editar" aria-label="Editar">
        <Pencil size={size} />
      </button>
      <button onClick={() => handleDelete(p)}
        className="tap-target rounded-lg text-danger-400 hover-surface transition-colors cursor-pointer" title="Desactivar" aria-label="Desactivar">
        <Ban size={size} />
      </button>
    </>
  ) : (
    <button onClick={() => handleReactivar(p)}
      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-success-600 hover-surface transition-colors cursor-pointer" title="Reactivar">
      <RotateCcw size={14} /> Reactivar
    </button>
  ));

  return (
    <div className="animate-slideUp space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-heading">Profesores</h1>
          <p className="text-sm text-muted mt-0.5">Gestión del cuerpo docente</p>
        </div>
        {esAdmin && (
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 cursor-pointer text-sm">
            <Plus size={16} /> Nuevo Profesor
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary-400" />
          <input type="search" placeholder="Buscar por nombre, apellido o DNI..." aria-label="Buscar profesores"
            value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border bg-input border-input text-sm text-heading placeholder:text-secondary-400 transition-colors" />
        </div>
        <EstadoFiltro value={verActivos} onChange={setVerActivos} />
      </div>

      {/* Mobile card view */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <Spinner text="Cargando profesores..." />
        ) : profesores.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted text-center px-4">
            <GraduationCap size={32} className="mb-2 text-secondary-300" />
            <p>{vacio}</p>
          </div>
        ) : (
          paginatedProfesores.map((p) => (
            <div key={p.id} className="bg-card border border-card rounded-xl p-4 space-y-2 animate-fadeIn">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-heading truncate">{p.apellido}, {p.nombre}</p>
                  <code className="chip text-xs px-2 py-0.5 rounded-md">DNI: {p.dni || 'sin cargar'}</code>
                  {p.usuario && (
                    <span className={`ml-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${p.usuario.activo ? 'bg-success-100 text-success-700' : 'chip'}`} title={p.usuario.email}>
                      <KeyRound size={10} /> Con usuario
                    </span>
                  )}
                </div>
                <div className="flex gap-1 shrink-0">{acciones(p, 18)}</div>
              </div>
              {p.especialidad && <p className="text-sm text-body flex items-center gap-1.5"><GraduationCap size={14} className="text-muted" /> {p.especialidad}</p>}
              {p.talleres && p.talleres.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {p.talleres.map(t => (
                    <span key={t.id} className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warning-50 text-warning-600">{t.nombre}</span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block bg-card border border-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-surface-alt border-b border-card">
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted">Apellido</th>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted">Nombre</th>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted">DNI</th>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted hidden lg:table-cell">Especialidad</th>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted hidden lg:table-cell">Talleres</th>
                {esAdmin && <th className="text-right px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableLoader colSpan={6} text="Cargando profesores..." />
              ) : profesores.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-16 text-muted">
                  <GraduationCap size={32} className="inline-block mb-2 text-secondary-300" /><br />{vacio}
                </td></tr>
              ) : (
                paginatedProfesores.map((p) => (
                  <tr key={p.id} className="border-b border-card hover-row transition-colors">
                    <td className="px-4 py-3 font-semibold text-heading">{p.apellido}</td>
                    <td className="px-4 py-3 text-body">
                      {p.nombre}
                      {p.usuario && (
                        <span className={`ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold align-middle ${p.usuario.activo ? 'bg-success-100 text-success-700' : 'chip'}`}
                          title={`Entra al sistema con ${p.usuario.email}${p.usuario.activo ? '' : ' (usuario desactivado)'}`}>
                          <KeyRound size={10} /> Con usuario
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {p.dni
                        ? <code className="chip text-xs px-2 py-0.5 rounded-md">{p.dni}</code>
                        : <span className="text-xs text-warning-600 font-medium">Sin cargar</span>}
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell text-body">{p.especialidad || '—'}</td>
                    <td className="px-4 py-3 hidden lg:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {(p.talleres?.length ?? 0) === 0 && <span className="text-muted">—</span>}
                        {p.talleres?.map(t => (
                          <span key={t.id} className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warning-50 text-warning-600">{t.nombre}</span>
                        ))}
                      </div>
                    </td>
                    {esAdmin && (
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">{acciones(p, 16)}</div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {profesores.length > 0 && (
        <div className="bg-card border border-card rounded-xl overflow-hidden mt-3">
          <TablePagination
            currentPage={page}
            totalItems={profesores.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {showForm && <ProfesorFormModal profesor={editing} onClose={() => setShowForm(false)} onSaved={fetchData} />}
    </div>
  );
}
