import { useCallback, useEffect, useState } from 'react';
import { Plus, Search, Pencil, UserX, RotateCcw, Users, Megaphone, Eye, EyeOff, X, ExternalLink } from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { useDebounce } from '../../shared/hooks/useDebounce';
import { getErrorMessage, getFieldErrors } from '../../shared/utils/apiError';
import { fmtFechaDeTimestamp } from '../../shared/utils/format';

interface AlumnoRef { id: number; nombre: string; apellido: string; dni: string; activo?: boolean }
interface Acceso { id: number; nombre: string; email: string; activo: boolean; creado_at: string; alumnos: AlumnoRef[] }
interface Novedad { id: number; titulo: string; contenido: string; activo: boolean; creado_at: string; creado_por: { id: number; nombre: string } | null }

type Tab = 'accesos' | 'novedades';

const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
const inputClass = (error?: string) =>
  `w-full py-2.5 px-3 rounded-lg border bg-input text-body text-sm font-medium ${error ? 'border-danger-400' : 'border-input'}`;
const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 cursor-pointer text-sm';

export default function PortalAdminPage() {
  const puedeAccesos = usePuede('portal.accesos');
  const puedeNovedades = usePuede('novedades.publicar');

  // Cada pestaña pide su permiso: se muestran solo las que el usuario puede usar
  const tabs: { key: Tab; label: string; icon: typeof Users }[] = [
    ...(puedeAccesos ? [{ key: 'accesos' as Tab, label: 'Accesos de familias', icon: Users }] : []),
    ...(puedeNovedades ? [{ key: 'novedades' as Tab, label: 'Novedades', icon: Megaphone }] : []),
  ];
  const [tab, setTab] = useState<Tab>(puedeAccesos ? 'accesos' : 'novedades');

  return (
    <div className="animate-fadeIn">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-heading">Portal del Socio</h1>
        <p className="text-muted text-sm mt-0.5">Quién puede entrar al portal y qué novedades ve</p>
      </div>

      {tabs.length > 1 && <div className="flex gap-1 bg-card border border-card rounded-xl p-1 mb-6" role="tablist">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} role="tab" aria-selected={tab === t.key}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer min-h-[44px] ${tab === t.key
              ? 'bg-accent-500 text-white shadow-md shadow-accent-500/20' : 'text-muted hover-surface'}`}>
            <t.icon className="w-4 h-4 shrink-0" /> {t.label}
          </button>
        ))}
      </div>}

      {tab === 'accesos' ? <Accesos /> : <Novedades />}
    </div>
  );
}

/* ─────────────────────────── Accesos ─────────────────────────── */

function Accesos() {
  const [accesos, setAccesos] = useState<Acceso[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<Acceso | 'nuevo' | null>(null);
  const debounced = useDebounce(search, 300);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/portal-admin/accesos', { params: debounced.trim() ? { search: debounced.trim() } : {} });
      setAccesos(data.data ?? []);
    } catch (err) {
      setAccesos([]);
      setError(getErrorMessage(err, 'No se pudieron cargar los accesos.'));
    } finally { setLoading(false); }
  }, [debounced]);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiarEstado = async (a: Acceso, activo: boolean) => {
    if (!activo) {
      const ok = await showConfirm({ title: 'Desactivar acceso', message: `¿Seguro que querés desactivar el acceso de ${a.nombre}? No va a poder entrar al portal hasta que lo reactives.`, confirmText: 'Desactivar', variant: 'danger' });
      if (!ok) return;
    }
    try {
      await api.put(`/portal-admin/accesos/${a.id}`, { activo });
      useToastStore.getState().success(activo ? 'Acceso reactivado' : 'Acceso desactivado');
      cargar();
    } catch (err) {
      useToastStore.getState().error('No se pudo cambiar el acceso', getErrorMessage(err));
    }
  };

  return (
    <>
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between mb-5">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary-400" />
          <input type="search" placeholder="Buscar por familia, email o alumno..." aria-label="Buscar accesos" value={search} onChange={e => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border bg-input border-input text-sm text-heading placeholder:text-secondary-400 transition-colors" />
        </div>
        <button onClick={() => setEditando('nuevo')} className={BTN_PRIMARIO}><Plus className="w-4 h-4" /> Nuevo acceso</button>
      </div>

      {loading ? (
        <Spinner text="Cargando accesos..." />
      ) : accesos.length === 0 ? (
        <div className="bg-card border border-card rounded-xl flex flex-col items-center justify-center py-16 text-center px-4">
          <Users size={36} className="mb-3 text-secondary-300" />
          <p className={`font-medium ${error ? 'text-danger-500' : 'text-body'}`}>{error || (debounced.trim() ? 'No hay accesos que coincidan con la búsqueda' : 'Todavía no hay familias con acceso al portal')}</p>
          {!error && !debounced.trim() && <p className="text-sm text-muted mt-1">Creá un acceso y vinculalo a uno o más alumnos.</p>}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {accesos.map(a => (
            <div key={a.id} className={`bg-card border border-card rounded-xl p-4 ${a.activo ? '' : 'opacity-70'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-heading truncate">{a.nombre}</p>
                  <p className="text-xs text-muted truncate">{a.email}</p>
                </div>
                <span className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${a.activo ? 'bg-success-100 text-success-700' : 'chip'}`}>
                  {a.activo ? 'Activo' : 'Inactivo'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {a.alumnos.length === 0 && <span className="text-xs text-warning-600">Sin alumnos vinculados</span>}
                {a.alumnos.map(al => (
                  <span key={al.id} className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-50 text-accent-600">{al.apellido}, {al.nombre}</span>
                ))}
              </div>
              <div className="flex items-center gap-1 mt-3 pt-3 border-t border-card">
                <span className="text-xs text-muted mr-auto">Alta: {fmtFechaDeTimestamp(a.creado_at)}</span>
                <button onClick={() => setEditando(a)} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-body hover-surface transition-colors cursor-pointer">
                  <Pencil size={14} className="text-accent-400" /> Editar
                </button>
                {a.activo ? (
                  <button onClick={() => cambiarEstado(a, false)} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-danger-500 hover-surface transition-colors cursor-pointer">
                    <UserX size={14} /> Desactivar
                  </button>
                ) : (
                  <button onClick={() => cambiarEstado(a, true)} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-success-600 hover-surface transition-colors cursor-pointer">
                    <RotateCcw size={14} /> Reactivar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {editando && <AccesoForm acceso={editando === 'nuevo' ? null : editando} onClose={() => setEditando(null)} onSaved={cargar} />}
    </>
  );
}

function AccesoForm({ acceso, onClose, onSaved }: { acceso: Acceso | null; onClose: () => void; onSaved: () => void }) {
  const [nombre, setNombre] = useState(acceso?.nombre ?? '');
  const [email, setEmail] = useState(acceso?.email ?? '');
  const [password, setPassword] = useState('');
  const [verPassword, setVerPassword] = useState(false);
  const [alumnos, setAlumnos] = useState<AlumnoRef[]>(acceso?.alumnos ?? []);
  const [buscar, setBuscar] = useState('');
  const [resultados, setResultados] = useState<AlumnoRef[]>([]);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);
  const debounced = useDebounce(buscar, 300);

  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) return;
    let cancelado = false;
    api.get('/alumnos', { params: { search: q, activo: 'true' } })
      .then(({ data }) => { if (!cancelado) setResultados((data.data ?? []).slice(0, 8)); })
      .catch(() => { if (!cancelado) setResultados([]); });
    return () => { cancelado = true; };
  }, [debounced]);

  const sugeridos = debounced.trim().length < 2 ? [] : resultados.filter(r => !alumnos.some(a => a.id === r.id));

  const agregar = (a: AlumnoRef) => {
    setAlumnos([...alumnos, a]);
    setBuscar('');
    setResultados([]);
    // Atajo: si todavía no se escribió el nombre, proponer "Familia <apellido>"
    if (!nombre.trim()) setNombre(`Familia ${a.apellido}`);
    if (errores.alumno_ids) setErrores({ ...errores, alumno_ids: '' });
  };

  const guardar = async () => {
    if (guardando) return;
    const errs: Record<string, string> = {};
    if (nombre.trim().length < 2) errs.nombre = 'Ingresá un nombre';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = 'Ingresá un email válido';
    if (!acceso && !password) errs.password = 'La contraseña es obligatoria';
    else if (password && password.length < 6) errs.password = 'Mínimo 6 caracteres';
    if (alumnos.length === 0) errs.alumno_ids = 'Vinculá al menos un alumno';
    setErrores(errs);
    if (Object.keys(errs).length > 0) return;

    setGuardando(true);
    try {
      const payload: Record<string, unknown> = { nombre: nombre.trim(), email: email.trim(), alumno_ids: alumnos.map(a => a.id) };
      if (password) payload.password = password;
      if (acceso) await api.put(`/portal-admin/accesos/${acceso.id}`, payload);
      else await api.post('/portal-admin/accesos', payload);
      useToastStore.getState().success(acceso ? 'Acceso actualizado' : 'Acceso creado', acceso ? undefined : 'Ya puede entrar al portal con su email y contraseña.');
      onSaved();
      onClose();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      const status = (err as { response?: { status?: number } }).response?.status;
      if (porCampo) setErrores(porCampo);
      else if (status === 409) setErrores({ email: getErrorMessage(err) });
      else useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  const err = (campo: string) => errores[campo] && <p className="mt-1 text-xs text-danger-500">{errores[campo]}</p>;

  return (
    <Modal open onClose={onClose} title={acceso ? 'Editar acceso' : 'Nuevo acceso al portal'} maxWidth="max-w-md">
      <form onSubmit={e => { e.preventDefault(); guardar(); }} noValidate>
        <div className="space-y-5">
          <div>
            <span className={LABEL}>Alumnos que va a ver <span className="text-danger-500">*</span></span>
            {alumnos.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {alumnos.map(a => (
                  <span key={a.id} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full text-xs font-semibold bg-accent-50 text-accent-700">
                    {a.apellido}, {a.nombre}
                    <button type="button" onClick={() => setAlumnos(alumnos.filter(x => x.id !== a.id))} aria-label={`Quitar a ${a.nombre}`}
                      className="p-0.5 rounded-full hover:bg-accent-100 cursor-pointer"><X size={12} /></button>
                  </span>
                ))}
              </div>
            )}
            <input id="acceso-buscar" type="search" value={buscar} onChange={e => setBuscar(e.target.value)} autoComplete="off"
              placeholder="Buscar alumno por nombre, apellido o DNI..." className={inputClass(errores.alumno_ids)} />
            {sugeridos.length > 0 && (
              <div className="mt-2 rounded-lg border border-card max-h-44 overflow-y-auto">
                {sugeridos.map(r => (
                  <button key={r.id} type="button" onClick={() => agregar(r)}
                    className="w-full text-left px-3 py-2.5 text-sm border-b border-card last:border-b-0 hover-surface text-body cursor-pointer">
                    {r.apellido}, {r.nombre} <span className="text-muted">· DNI {r.dni}</span>
                  </button>
                ))}
              </div>
            )}
            {err('alumno_ids')}
            <p className="mt-1.5 text-xs text-muted">Para hermanos, vinculá a todos en el mismo acceso: la familia entra una sola vez y elige a quién ver.</p>
          </div>
          <div>
            <label htmlFor="acceso-nombre" className={LABEL}>Nombre de la familia o del adulto <span className="text-danger-500">*</span></label>
            <input id="acceso-nombre" type="text" value={nombre} maxLength={100} onChange={e => setNombre(e.target.value)} placeholder="Ej: Laura Rodríguez" className={inputClass(errores.nombre)} autoComplete="off" />
            {err('nombre')}
          </div>
          <div>
            <label htmlFor="acceso-email" className={LABEL}>Email (con este ingresa) <span className="text-danger-500">*</span></label>
            <input id="acceso-email" type="email" value={email} maxLength={100} onChange={e => setEmail(e.target.value)} placeholder="Ej: laura@email.com" className={inputClass(errores.email)} autoComplete="off" />
            {err('email')}
          </div>
          <div>
            <label htmlFor="acceso-password" className={LABEL}>
              Contraseña {!acceso && <span className="text-danger-500">*</span>} {acceso && <span className="normal-case font-normal">(vacío = no cambia)</span>}
            </label>
            <div className="relative">
              <input id="acceso-password" type={verPassword ? 'text' : 'password'} value={password} maxLength={100} onChange={e => setPassword(e.target.value)}
                placeholder={acceso ? '••••••' : 'Mínimo 6 caracteres'} className={`${inputClass(errores.password)} pr-10`} autoComplete="new-password" />
              <button type="button" onClick={() => setVerPassword(!verPassword)} aria-label={verPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted cursor-pointer">
                {verPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {err('password')}
          </div>
        </div>
        <div className="flex gap-3 mt-8">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">Cancelar</button>
          <button type="submit" disabled={guardando} className="flex-1 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
            {guardando ? 'Guardando...' : acceso ? 'Guardar Cambios' : 'Crear acceso'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ─────────────────────────── Novedades ─────────────────────────── */

function Novedades() {
  const [novedades, setNovedades] = useState<Novedad[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<Novedad | 'nueva' | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/portal-admin/novedades');
      setNovedades(data.data ?? []);
    } catch (err) {
      setNovedades([]);
      setError(getErrorMessage(err, 'No se pudieron cargar las novedades.'));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  // Baja lógica: una novedad no se borra, se oculta (y se puede volver a publicar)
  const publicar = async (n: Novedad, activo: boolean) => {
    try {
      await api.put(`/portal-admin/novedades/${n.id}`, { activo });
      useToastStore.getState().success(activo ? 'Novedad publicada' : 'Novedad oculta', activo ? undefined : 'Ya no se ve en el portal. Podés volver a publicarla.');
      cargar();
    } catch (err) {
      useToastStore.getState().error('No se pudo cambiar la novedad', getErrorMessage(err));
    }
  };

  return (
    <>
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between mb-5">
        <p className="text-sm text-muted">Las novedades publicadas aparecen en el inicio del portal de todas las familias.</p>
        <button onClick={() => setEditando('nueva')} className={`${BTN_PRIMARIO} shrink-0`}><Plus className="w-4 h-4" /> Nueva novedad</button>
      </div>

      {loading ? (
        <Spinner text="Cargando novedades..." />
      ) : novedades.length === 0 ? (
        <div className="bg-card border border-card rounded-xl flex flex-col items-center justify-center py-16 text-center px-4">
          <Megaphone size={36} className="mb-3 text-secondary-300" />
          <p className={`font-medium ${error ? 'text-danger-500' : 'text-body'}`}>{error || 'Todavía no hay novedades'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {novedades.map(n => (
            <div key={n.id} className={`bg-card border border-card rounded-xl p-4 ${n.activo ? '' : 'opacity-70'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-semibold text-heading">{n.titulo}</h3>
                  <p className="text-xs text-muted">{fmtFechaDeTimestamp(n.creado_at)}{n.creado_por ? ` · ${n.creado_por.nombre}` : ''}</p>
                </div>
                <span className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${n.activo ? 'bg-success-100 text-success-700' : 'chip'}`}>
                  {n.activo ? 'Publicada' : 'Oculta'}
                </span>
              </div>
              <p className="text-sm text-body mt-2 whitespace-pre-line line-clamp-3">{n.contenido}</p>
              <div className="flex items-center justify-end gap-1 mt-3 pt-3 border-t border-card">
                <button onClick={() => setEditando(n)} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-body hover-surface transition-colors cursor-pointer">
                  <Pencil size={14} className="text-accent-400" /> Editar
                </button>
                {n.activo ? (
                  <button onClick={() => publicar(n, false)} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-danger-500 hover-surface transition-colors cursor-pointer">
                    <EyeOff size={14} /> Ocultar
                  </button>
                ) : (
                  <button onClick={() => publicar(n, true)} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-success-600 hover-surface transition-colors cursor-pointer">
                    <ExternalLink size={14} /> Publicar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {editando && <NovedadForm novedad={editando === 'nueva' ? null : editando} onClose={() => setEditando(null)} onSaved={cargar} />}
    </>
  );
}

function NovedadForm({ novedad, onClose, onSaved }: { novedad: Novedad | null; onClose: () => void; onSaved: () => void }) {
  const [titulo, setTitulo] = useState(novedad?.titulo ?? '');
  const [contenido, setContenido] = useState(novedad?.contenido ?? '');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    if (guardando) return;
    const errs: Record<string, string> = {};
    if (titulo.trim().length < 3) errs.titulo = 'Ingresá un título';
    if (contenido.trim().length < 3) errs.contenido = 'Escribí el contenido';
    setErrores(errs);
    if (Object.keys(errs).length > 0) return;

    setGuardando(true);
    try {
      const payload = { titulo: titulo.trim(), contenido: contenido.trim() };
      if (novedad) await api.put(`/portal-admin/novedades/${novedad.id}`, payload);
      else await api.post('/portal-admin/novedades', payload);
      useToastStore.getState().success(novedad ? 'Novedad actualizada' : 'Novedad publicada');
      onSaved();
      onClose();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) setErrores(porCampo);
      else useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  return (
    <Modal open onClose={onClose} title={novedad ? 'Editar novedad' : 'Nueva novedad'}>
      <form onSubmit={e => { e.preventDefault(); guardar(); }} noValidate>
        <div className="space-y-5">
          <div>
            <label htmlFor="novedad-titulo" className={LABEL}>Título <span className="text-danger-500">*</span></label>
            <input id="novedad-titulo" type="text" value={titulo} maxLength={150} onChange={e => setTitulo(e.target.value)}
              placeholder="Ej: Cierre de temporada: sábado 12 de diciembre" className={inputClass(errores.titulo)} />
            {errores.titulo && <p className="mt-1 text-xs text-danger-500">{errores.titulo}</p>}
          </div>
          <div>
            <label htmlFor="novedad-contenido" className={LABEL}>Contenido <span className="text-danger-500">*</span></label>
            <textarea id="novedad-contenido" value={contenido} maxLength={5000} rows={6} onChange={e => setContenido(e.target.value)}
              placeholder="Lo que quieran comunicar a las familias..." className={`${inputClass(errores.contenido)} resize-y`} />
            {errores.contenido && <p className="mt-1 text-xs text-danger-500">{errores.contenido}</p>}
          </div>
        </div>
        <div className="flex gap-3 mt-8">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">Cancelar</button>
          <button type="submit" disabled={guardando} className="flex-1 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
            {guardando ? 'Guardando...' : novedad ? 'Guardar Cambios' : 'Publicar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
