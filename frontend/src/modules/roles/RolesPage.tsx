import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Plus, Copy, Lock, Users, ShieldAlert, Check, RotateCcw, Ban } from 'lucide-react';
import api from '../../shared/api/client';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { capitalizar } from '../../shared/utils/format';

/**
 * Roles y permisos.
 *
 * El club arma cada rol tildando permisos. La lista de permisos (el catálogo) viene del
 * servidor: acá no hay ninguna clave escrita a mano. Lo que se guarda lo valida y lo
 * completa el servidor (un permiso que necesita otro lo agrega solo).
 */

interface PermisoDef { clave: string; nivel: 'ver' | 'gestionar' | 'especial'; nombre: string; descripcion: string; sensible: boolean; requiere: string[] }
interface ModuloDef { clave: string; nombre: string; permisos: PermisoDef[] }
interface Rol {
  id: number;
  nombre: string;
  descripcion: string | null;
  alcance: 'todo' | 'asignados';
  tipo: 'sistema' | 'base' | 'propio';
  activo: boolean;
  permisos: string[];
  usuarios: number;
  /** Quien tiene este rol tiene que usar la verificación en dos pasos */
  exige_2fa: boolean;
}

interface Form { nombre: string; descripcion: string; alcance: 'todo' | 'asignados'; permisos: string[]; exige_2fa: boolean }

/** Lo único que se le puede dar a un rol que ve solo sus grupos: el resto es de todo el club (lo exige el servidor). */
const PERMISOS_DE_SUS_GRUPOS = ['socios.ver', 'actividades.ver', 'asistencia.ver', 'asistencia.tomar'];
const FORM_VACIO: Form = { nombre: '', descripcion: '', alcance: 'todo', permisos: [], exige_2fa: false };

const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
const INPUT = 'w-full py-2.5 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium disabled:opacity-60';
const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 cursor-pointer text-sm disabled:opacity-50 disabled:hover:translate-y-0';
const BTN_SECUNDARIO = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm';

const TIPO_LABEL: Record<Rol['tipo'], string> = { sistema: 'Del sistema', base: 'De base', propio: 'Propio' };

export default function RolesPage() {
  const yo = useAuthStore((s) => s.user);
  const [catalogo, setCatalogo] = useState<ModuloDef[]>([]);
  const [roles, setRoles] = useState<Rol[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /** Rol que se está viendo: un id, 'nuevo' o nada. */
  const [seleccion, setSeleccion] = useState<number | 'nuevo' | null>(null);
  const [form, setForm] = useState<Form>(FORM_VACIO);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [c, r] = await Promise.all([api.get('/roles/catalogo'), api.get('/roles')]);
      setCatalogo(c.data.data || []);
      setRoles(r.data.data || []);
      setError('');
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudieron cargar los roles'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const rol = typeof seleccion === 'number' ? roles.find((r) => r.id === seleccion) ?? null : null;
  const esNuevo = seleccion === 'nuevo';
  const soloLectura = rol?.tipo === 'sistema';
  const esDeBase = rol?.tipo === 'base';

  // Todas las definiciones a mano por clave
  const porClave = useMemo(() => {
    const m = new Map<string, PermisoDef & { modulo: ModuloDef }>();
    for (const mod of catalogo) for (const p of mod.permisos) m.set(p.clave, { ...p, modulo: mod });
    return m;
  }, [catalogo]);

  /** Lo que un permiso necesita para funcionar: el "ver" de su módulo y lo que declare el catálogo. */
  const necesita = useCallback((clave: string): string[] => {
    const def = porClave.get(clave);
    if (!def) return [];
    const ver = def.modulo.permisos.find((p) => p.nivel === 'ver');
    return [...(ver && ver.clave !== clave ? [ver.clave] : []), ...def.requiere];
  }, [porClave]);

  const abrir = (r: Rol) => {
    setSeleccion(r.id);
    setForm({ nombre: r.nombre, descripcion: r.descripcion ?? '', alcance: r.alcance, permisos: r.permisos, exige_2fa: r.exige_2fa });
  };

  const abrirNuevo = (base?: Rol) => {
    setSeleccion('nuevo');
    setForm(base
      ? { nombre: `${capitalizar(base.nombre)} (copia)`, descripcion: base.descripcion ?? '', alcance: base.alcance, permisos: base.permisos, exige_2fa: base.exige_2fa }
      : FORM_VACIO);
  };

  /** Tildar agrega lo que el permiso necesita; destildar quita lo que dependía de él. */
  const alternar = (clave: string) => {
    setForm((f) => {
      const set = new Set(f.permisos);
      if (set.has(clave)) {
        const quitar = (c: string) => {
          set.delete(c);
          for (const otro of [...set]) if (necesita(otro).includes(c)) quitar(otro);
        };
        quitar(clave);
      } else {
        const agregar = (c: string) => {
          if (set.has(c)) return;
          set.add(c);
          for (const otro of necesita(c)) agregar(otro);
        };
        agregar(clave);
      }
      return { ...f, permisos: [...set] };
    });
  };

  const guardar = async () => {
    if (form.nombre.trim().length < 2) {
      useToastStore.getState().warning('Falta el nombre del rol');
      return;
    }
    if (rol && rol.usuarios > 0) {
      const ok = await showConfirm({
        title: 'Guardar cambios',
        message: `${rol.usuarios === 1 ? 'Este cambio afecta a 1 usuario' : `Este cambio afecta a ${rol.usuarios} usuarios`} y se aplica en el momento, sin que tengan que volver a entrar.`,
        confirmText: 'Guardar',
      });
      if (!ok) return;
    }
    setGuardando(true);
    try {
      const cuerpo = {
        // A un rol de base solo se le cambian los permisos y la descripción
        ...(esDeBase ? {} : { nombre: form.nombre.trim(), alcance: form.alcance }),
        descripcion: form.descripcion.trim(),
        permisos: form.permisos,
        exige_2fa: form.exige_2fa,
      };
      const { data } = esNuevo
        ? await api.post('/roles', { ...cuerpo, nombre: form.nombre.trim(), alcance: form.alcance })
        : await api.put(`/roles/${rol!.id}`, cuerpo);
      useToastStore.getState().success(esNuevo ? 'Rol creado' : 'Rol actualizado', esNuevo ? 'Ya lo podés asignar desde Usuarios.' : undefined);
      await cargar();
      abrir(data.data);
      // Si cambié mi propio rol, el menú se actualiza con los permisos nuevos
      if (rol && yo?.rol === rol.nombre) useAuthStore.getState().checkAuth();
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  /**
   * De un rol del sistema lo único que se decide es si exige los dos pasos, y se guarda en el
   * momento (el resto del formulario está bloqueado y no tiene botón de guardar).
   */
  const exigirDosPasosAlSistema = async (r: Rol, exige: boolean) => {
    if (exige) {
      const ok = await showConfirm({
        title: 'Exigir verificación en dos pasos',
        message: `${r.usuarios === 1 ? 'El usuario' : `Los ${r.usuarios} usuarios`} con el rol "${capitalizar(r.nombre)}" ${r.usuarios === 1 ? 'va' : 'van'} a tener que activarla con su teléfono antes de seguir usando el sistema${yo?.rol === r.nombre ? ', vos también' : ''}.`,
        confirmText: 'Exigirla',
      });
      if (!ok) return;
    }
    try {
      await api.put(`/roles/${r.id}`, { exige_2fa: exige });
      useToastStore.getState().success(exige ? 'Ahora el rol exige los dos pasos' : 'El rol ya no exige los dos pasos');
      setForm((f) => ({ ...f, exige_2fa: exige }));
      await cargar();
      if (yo?.rol === r.nombre) useAuthStore.getState().checkAuth();
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    }
  };

  const cambiarEstado = async (r: Rol, activo: boolean) => {
    if (!activo) {
      const ok = await showConfirm({
        title: 'Dar de baja el rol',
        message: `El rol "${capitalizar(r.nombre)}" deja de poder asignarse. No se borra: lo podés reactivar cuando quieras.`,
        confirmText: 'Dar de baja',
        variant: 'danger',
      });
      if (!ok) return;
    }
    try {
      const { data } = await api.put(`/roles/${r.id}`, { activo });
      useToastStore.getState().success(activo ? 'Rol reactivado' : 'Rol dado de baja');
      await cargar();
      abrir(data.data);
    } catch (err) {
      useToastStore.getState().error('No se pudo cambiar el rol', getErrorMessage(err));
    }
  };

  // Resumen en palabras de lo que el rol puede hacer
  const resumen = useMemo(() => {
    const partes: string[] = [];
    for (const mod of catalogo) {
      const tildados = mod.permisos.filter((p) => form.permisos.includes(p.clave));
      if (tildados.length) partes.push(`${mod.nombre}: ${tildados.map((p) => p.nombre.toLowerCase()).join(', ')}`);
    }
    return partes;
  }, [catalogo, form.permisos]);

  if (loading) return <Spinner text="Cargando roles..." />;

  return (
    <div className="animate-fadeIn">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-heading">Roles y permisos</h1>
          <p className="text-muted text-sm mt-0.5">Qué puede ver y hacer cada rol. Los roles se asignan desde Usuarios.</p>
        </div>
        <button onClick={() => abrirNuevo()} className={BTN_PRIMARIO}><Plus className="w-4 h-4" /> Nuevo rol</button>
      </div>

      {error && <div className="bg-card border border-card rounded-xl p-4 mb-4 text-sm text-danger-500 font-medium">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 items-start">
        {/* ── Lista de roles ── */}
        <div className="bg-card border border-card rounded-xl p-2 space-y-1">
          {roles.map((r) => (
            <button key={r.id} onClick={() => abrir(r)}
              className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors cursor-pointer ${seleccion === r.id ? 'bg-accent-500/10 ring-1 ring-accent-400/40' : 'hover-surface'} ${r.activo ? '' : 'opacity-60'}`}>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-heading text-sm truncate">{capitalizar(r.nombre)}</span>
                {r.tipo === 'sistema' && <Lock size={12} className="text-muted shrink-0" />}
                {!r.activo && <span className="chip px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0">Baja</span>}
                <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted shrink-0"><Users size={12} /> {r.usuarios}</span>
              </div>
              <p className="text-xs text-muted mt-0.5">{TIPO_LABEL[r.tipo]} · {r.alcance === 'asignados' ? 've solo sus grupos' : 've todo el club'}{r.exige_2fa ? ' · exige dos pasos' : ''}</p>
            </button>
          ))}
        </div>

        {/* ── Editor ── */}
        {!rol && !esNuevo ? (
          <div className="bg-card border border-card rounded-xl flex flex-col items-center justify-center py-16 text-center px-4">
            <KeyRound size={36} className="mb-3 text-secondary-300" />
            <p className="font-medium text-body">Elegí un rol para ver sus permisos</p>
            <p className="text-sm text-muted mt-1">O creá uno nuevo para un puesto del club: tesorería, coordinación, ayudante de campo.</p>
          </div>
        ) : (
          <div className="bg-card border border-card rounded-xl p-5">
            {soloLectura && (
              <div className="flex items-start gap-2 rounded-lg bg-secondary-100/60 p-3 mb-5 text-sm text-body">
                <Lock size={16} className="mt-0.5 shrink-0 text-muted" />
                <span>
                  {rol?.nombre === 'superadmin'
                    ? 'Este rol es del sistema y no se modifica: tiene siempre todos los permisos. Tiene que haber al menos un usuario activo con él.'
                    : 'Este rol es del sistema y no se modifica: es el de las familias, que entran solo al Portal del Socio y ven únicamente a sus hijos.'}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
              <div>
                <label className={LABEL}>Nombre</label>
                <input className={INPUT} value={form.nombre} disabled={soloLectura || esDeBase} maxLength={50}
                  onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej.: Tesorería" />
                {esDeBase && <p className="text-xs text-muted mt-1">Este rol viene con el sistema: se le cambian los permisos, no el nombre.</p>}
              </div>
              <div>
                <label className={LABEL}>Para qué es</label>
                <input className={INPUT} value={form.descripcion} disabled={soloLectura} maxLength={300}
                  onChange={(e) => setForm({ ...form, descripcion: e.target.value })} placeholder="Una línea que lo explique" />
              </div>
            </div>

            <div className="mb-5">
              <label className={LABEL}>Qué datos ve</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {([
                  ['todo', 'Todo el club', 'Todos los talleres y todos los alumnos.'],
                  ['asignados', 'Solo sus grupos', 'Los talleres que tiene asignados y los alumnos inscriptos en ellos.'],
                ] as const).map(([valor, titulo, detalle]) => (
                  <button key={valor} type="button" disabled={soloLectura || esDeBase}
                    onClick={() => setForm({ ...form, alcance: valor, permisos: valor === 'asignados' ? form.permisos.filter((p) => PERMISOS_DE_SUS_GRUPOS.includes(p)) : form.permisos })}
                    className={`text-left rounded-lg border p-3 transition-colors ${form.alcance === valor ? 'border-accent-400 bg-accent-500/10' : 'border-card'} ${soloLectura || esDeBase ? 'opacity-70 cursor-default' : 'cursor-pointer hover-surface'}`}>
                    <span className="flex items-center gap-2 text-sm font-semibold text-heading">
                      <span className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${form.alcance === valor ? 'border-accent-500 bg-accent-500 text-white' : 'border-input'}`}>
                        {form.alcance === valor && <Check size={11} />}
                      </span>
                      {titulo}
                    </span>
                    <span className="block text-xs text-muted mt-1 ml-6">{detalle}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Las familias (rol "socio") no entran acá: a ellas no se les exige */}
            {rol?.nombre !== 'socio' && (
              <div className="mb-5">
                <label className={LABEL}>Seguridad del ingreso</label>
                <label className="flex items-start gap-2.5 rounded-lg border border-card p-3 cursor-pointer hover-surface">
                  <input type="checkbox" className="mt-0.5 w-4 h-4 accent-accent-500 shrink-0" checked={form.exige_2fa}
                    onChange={(e) => (soloLectura && rol ? exigirDosPasosAlSistema(rol, e.target.checked) : setForm({ ...form, exige_2fa: e.target.checked }))} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-heading">Exigir verificación en dos pasos</span>
                    <span className="block text-xs text-muted mt-0.5">
                      Quien tenga este rol tiene que activar el código en su teléfono para poder usar el sistema. Conviene para los roles que manejan plata o usuarios.
                    </span>
                  </span>
                </label>
              </div>
            )}

            <label className={LABEL}>Qué puede hacer</label>
            {form.alcance === 'asignados' && (
              <p className="text-xs text-muted mb-2">Un rol que ve solo sus grupos puede ver a sus alumnos y sus actividades y tomar asistencia. Lo demás es de todo el club.</p>
            )}
            <div className="border border-card rounded-lg">
              {catalogo.map((mod) => (
                <div key={mod.clave} className="grid grid-cols-1 md:grid-cols-[170px_1fr] gap-x-4 gap-y-2 p-3 border-b border-card last:border-b-0">
                  <p className="text-sm font-semibold text-heading pt-1">{mod.nombre}</p>
                  <div className="flex flex-col gap-1.5">
                    {mod.permisos.map((p) => {
                      const tildado = form.permisos.includes(p.clave);
                      const fueraDeAlcance = form.alcance === 'asignados' && !PERMISOS_DE_SUS_GRUPOS.includes(p.clave);
                      return (
                        <label key={p.clave} className={`flex items-start gap-2.5 rounded-lg px-2 py-1.5 ${fueraDeAlcance ? 'opacity-40' : ''} ${soloLectura || fueraDeAlcance ? '' : 'cursor-pointer hover-surface'}`}
                          title={fueraDeAlcance ? 'No se puede dar a un rol que ve solo sus grupos' : undefined}>
                          <input type="checkbox" className="mt-0.5 w-4 h-4 accent-accent-500 shrink-0" checked={tildado} disabled={soloLectura || fueraDeAlcance}
                            onChange={() => alternar(p.clave)} />
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 text-sm font-medium text-body">
                              {p.nombre}
                              {p.sensible && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-warning-100 text-warning-700" title="Toca plata, datos sensibles o la seguridad">
                                  <ShieldAlert size={10} /> Sensible
                                </span>
                              )}
                            </span>
                            <span className="block text-xs text-muted">{p.descripcion}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg bg-secondary-100/60 p-3 mt-4 text-sm">
              <p className="font-semibold text-heading mb-1">En resumen, este rol puede:</p>
              {resumen.length === 0
                ? <p className="text-muted">Nada todavía: tildá al menos un permiso.</p>
                : <ul className="text-body space-y-0.5">{resumen.map((linea) => <li key={linea}>· {linea}</li>)}</ul>}
            </div>

            {!soloLectura && (
              <div className="flex flex-wrap items-center gap-2 mt-5">
                <button onClick={guardar} disabled={guardando} className={BTN_PRIMARIO}>
                  {guardando ? 'Guardando...' : esNuevo ? 'Crear rol' : 'Guardar cambios'}
                </button>
                {rol && <button onClick={() => abrirNuevo(rol)} className={BTN_SECUNDARIO}><Copy size={15} /> Duplicar</button>}
                {rol?.tipo === 'propio' && rol.activo && (
                  <button onClick={() => cambiarEstado(rol, false)} className={`${BTN_SECUNDARIO} text-danger-500 ml-auto`}><Ban size={15} /> Dar de baja</button>
                )}
                {rol?.tipo === 'propio' && !rol.activo && (
                  <button onClick={() => cambiarEstado(rol, true)} className={`${BTN_SECUNDARIO} text-success-600 ml-auto`}><RotateCcw size={15} /> Reactivar</button>
                )}
                {esNuevo && <button onClick={() => setSeleccion(null)} className={BTN_SECUNDARIO}>Cancelar</button>}
              </div>
            )}
            {soloLectura && rol && (
              <div className="mt-5">
                <button onClick={() => abrirNuevo(rol)} className={BTN_SECUNDARIO}><Copy size={15} /> Duplicar como rol nuevo</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
