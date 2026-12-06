import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../../shared/api/client';
import type { Alumno, ApiResponse } from '../../shared/types';
import { Plus, Search, Pencil, Ban, Users, RotateCcw, ClipboardCheck, Phone } from 'lucide-react';
import Spinner from '../../shared/components/Spinner';
import TableLoader from '../../shared/components/TableLoader';
import TablePagination from '../../shared/components/TablePagination';
import EstadoFiltro from '../../shared/components/EstadoFiltro';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { usePuede, useEsProfesor } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import AlumnoFormModal from './components/AlumnoFormModal';
import AlumnoAsistenciaModal from './components/AlumnoAsistenciaModal';
import { useDebounce } from '../../shared/hooks/useDebounce';

export default function AlumnosPage() {
  // Alta, edición y baja de alumnos
  const esAdmin = usePuede('socios.gestionar');
  const puedeVerAsistencia = usePuede('asistencia.ver');
  const esProfesor = useEsProfesor();
  const [alumnos, setAlumnos] = useState<Alumno[]>([]);
  const [search, setSearch] = useState('');
  const [verActivos, setVerActivos] = useState(true);
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [editingAlumno, setEditingAlumno] = useState<Alumno | null>(null);
  const [historialDe, setHistorialDe] = useState<Alumno | null>(null);

  const debouncedSearch = useDebounce(search, 300);

  const fetchAlumnos = useCallback(async () => {
    setLoading(true);
    setErrorCarga('');
    try {
      const params: Record<string, string> = { activo: String(verActivos) };
      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
      const res = await api.get<ApiResponse<Alumno[]>>('/alumnos', { params });
      setAlumnos(res.data?.data ?? []);
    } catch (err) {
      setAlumnos([]);
      setErrorCarga(getErrorMessage(err, 'No se pudieron cargar los alumnos.'));
    } finally { setLoading(false); }
  }, [debouncedSearch, verActivos]);

  useEffect(() => { setPage(1); fetchAlumnos(); }, [fetchAlumnos]);

  const paginatedAlumnos = alumnos.slice((page - 1) * pageSize, page * pageSize);

  const handleDelete = async (a: Alumno) => {
    const talleres = a.inscripciones?.filter(i => i.activa).length ?? 0;
    const confirmed = await showConfirm({
      title: 'Desactivar alumno',
      message: `¿Seguro que querés desactivar a ${a.nombre} ${a.apellido}?${talleres > 0 ? ` Se lo va a dar de baja de ${talleres === 1 ? 'su taller' : `sus ${talleres} talleres`}.` : ''} Sus cuotas y pagos se conservan.`,
      confirmText: 'Desactivar', variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await api.delete(`/alumnos/${a.id}`);
      useToastStore.getState().success('Alumno desactivado', 'Lo encontrás en la pestaña "Inactivos".');
      fetchAlumnos();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'Error al desactivar alumno'));
    }
  };

  const handleReactivar = async (a: Alumno) => {
    try {
      await api.put(`/alumnos/${a.id}`, { activo: true });
      useToastStore.getState().success('Alumno reactivado', 'Recordá volver a inscribirlo en sus talleres.');
      fetchAlumnos();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'Error al reactivar alumno'));
    }
  };

  const vacio = errorCarga
    ? errorCarga
    : debouncedSearch.trim()
      ? `No hay alumnos ${verActivos ? 'activos' : 'inactivos'} que coincidan con "${debouncedSearch.trim()}"`
      : esProfesor ? 'Todavía no tenés alumnos inscriptos en tus cursos'
      : verActivos ? 'Todavía no hay alumnos cargados' : 'No hay alumnos inactivos';

  const acciones = (a: Alumno, size: number) => (
    <>
      {puedeVerAsistencia && (
        <button onClick={() => setHistorialDe(a)}
          className="tap-target rounded-lg text-secondary-400 hover-surface transition-colors cursor-pointer" title="Historial de asistencia" aria-label="Historial de asistencia">
          <ClipboardCheck size={size} />
        </button>
      )}
      {esAdmin && (a.activo ? (
        <>
          <button onClick={() => { setEditingAlumno(a); setShowForm(true); }}
            className="tap-target rounded-lg text-accent-400 hover-surface transition-colors cursor-pointer" title="Editar" aria-label="Editar">
            <Pencil size={size} />
          </button>
          <button onClick={() => handleDelete(a)}
            className="tap-target rounded-lg text-danger-400 hover-surface transition-colors cursor-pointer" title="Desactivar" aria-label="Desactivar">
            <Ban size={size} />
          </button>
        </>
      ) : (
        <button onClick={() => handleReactivar(a)}
          className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-success-600 hover-surface transition-colors cursor-pointer" title="Reactivar">
          <RotateCcw size={14} /> Reactivar
        </button>
      ))}
    </>
  );

  return (
    <div className="animate-slideUp space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-heading">{esProfesor ? 'Mis alumnos' : 'Alumnos'}</h1>
          <p className="text-sm text-muted mt-0.5">{esProfesor ? 'Los alumnos inscriptos en tus cursos' : 'Gestión de alumnos del club'}</p>
        </div>
        {esAdmin && (
          <button onClick={() => { setEditingAlumno(null); setShowForm(true); }}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 cursor-pointer text-sm">
            <Plus size={16} /> Nuevo Alumno
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary-400" />
          <input type="search" placeholder="Buscar por nombre, apellido o DNI..." aria-label="Buscar alumnos"
            value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border bg-input border-input text-sm text-heading placeholder:text-secondary-400 transition-colors" />
        </div>
        {!esProfesor && <EstadoFiltro value={verActivos} onChange={setVerActivos} />}
      </div>

      {/* Mobile card view */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <Spinner text="Cargando alumnos..." />
        ) : alumnos.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted text-center px-4">
            <Users size={32} className="mb-2 text-secondary-300" />
            <p>{vacio}</p>
          </div>
        ) : (
          paginatedAlumnos.map((a) => (
            <div key={a.id} className="bg-card border border-card rounded-xl p-4 space-y-2 animate-fadeIn">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-heading truncate">{a.apellido}, {a.nombre}</p>
                  {a.dni
                    ? <code className="chip text-xs px-2 py-0.5 rounded-md">DNI: {a.dni}</code>
                    : <span className="text-xs px-2 py-0.5 rounded-md bg-warning-100 text-warning-700 font-semibold">Falta documento</span>}
                </div>
                <div className="flex gap-1 shrink-0">{acciones(a, 18)}</div>
              </div>
              {a.telefono && <p className="text-sm text-body flex items-center gap-1.5"><Phone size={13} className="text-muted" /> {a.telefono}</p>}
              {!esProfesor && a.familia && (
                <p className="text-sm text-body">Familia <Link to={`/familias?id=${a.familia.id}`} className="text-accent-500 font-medium">{a.familia.nombre}</Link></p>
              )}
              {(a.inscripciones?.filter(i => i.activa).length ?? 0) > 0 && (
                <div className="flex flex-wrap gap-1">
                  {a.inscripciones?.filter(i => i.activa).map(i => (
                    <span key={i.id} className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-accent-50 text-accent-600">
                      {i.taller?.nombre}
                    </span>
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
                {!esProfesor && <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted hidden lg:table-cell">Familia</th>}
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted hidden lg:table-cell">Teléfono</th>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted hidden lg:table-cell">Talleres</th>
                <th className="text-right px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableLoader colSpan={esProfesor ? 6 : 7} text="Cargando alumnos..." />
              ) : alumnos.length === 0 ? (
                <tr><td colSpan={esProfesor ? 6 : 7} className="text-center py-16 text-muted">
                  <Users size={32} className="inline-block mb-2 text-secondary-300" /><br />{vacio}
                </td></tr>
              ) : (
                paginatedAlumnos.map((a) => (
                  <tr key={a.id} className="border-b border-card hover-row transition-colors">
                    <td className="px-4 py-3 font-semibold text-heading">{a.apellido}</td>
                    <td className="px-4 py-3 text-body">{a.nombre}</td>
                    <td className="px-4 py-3">
                      {a.dni
                        ? <code className="chip text-xs px-2 py-0.5 rounded-md">{a.dni}</code>
                        : <span className="text-xs px-2 py-0.5 rounded-md bg-warning-100 text-warning-700 font-semibold whitespace-nowrap">Falta documento</span>}
                    </td>
                    {!esProfesor && (
                      <td className="px-4 py-3 hidden lg:table-cell">
                        {a.familia
                          ? <Link to={`/familias?id=${a.familia.id}`} className="text-accent-500 hover:text-accent-600 font-medium">{a.familia.nombre}</Link>
                          : <span className="text-muted">—</span>}
                      </td>
                    )}
                    <td className="px-4 py-3 hidden lg:table-cell text-body">{a.telefono || a.telefono_tutor || '—'}</td>
                    <td className="px-4 py-3 hidden lg:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {(a.inscripciones?.filter(i => i.activa).length ?? 0) === 0 && <span className="text-muted">—</span>}
                        {a.inscripciones?.filter(i => i.activa).map(i => (
                          <span key={i.id} className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-accent-50 text-accent-600">
                            {i.taller?.nombre}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">{acciones(a, 16)}</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {alumnos.length > 0 && (
        <div className="bg-card border border-card rounded-xl overflow-hidden mt-3">
          <TablePagination
            currentPage={page}
            totalItems={alumnos.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {showForm && <AlumnoFormModal alumno={editingAlumno} onClose={() => setShowForm(false)} onSaved={fetchAlumnos} />}
      {historialDe && <AlumnoAsistenciaModal alumno={historialDe} onClose={() => setHistorialDe(null)} />}
    </div>
  );
}
