import { useState, useEffect, useCallback } from 'react';
import api from '../../../shared/api/client';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { showConfirm } from '../../../shared/hooks/useConfirmStore';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { getErrorMessage, getFieldErrors } from '../../../shared/utils/apiError';

export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  activo: boolean;
  creado_at: string;
  rol: { id: number; nombre: string; alcance?: string; exige_2fa?: boolean };
  /** La contraseña se la puso un administrador: al entrar tiene que elegir la suya */
  debe_cambiar_password?: boolean;
  /** Tiene activa la verificación en dos pasos */
  totp_activo?: boolean;
  /** Bloqueada por intentos fallidos hasta esta hora (puede haber quedado una hora ya pasada) */
  bloqueado_hasta?: string | null;
  ultimo_ingreso_at?: string | null;
  /** Solo los usuarios cuyo rol ve "sus grupos" (como profesor): su ficha y cuántos cursos activos dictan */
  profesor?: { id: number; nombre: string; apellido: string; _count: { talleres: number } } | null;
}

/** Ficha de la pantalla Profesores (para avisar si el usuario nuevo ya está cargado ahí). */
export interface FichaProfesor {
  id: number;
  nombre: string;
  apellido: string;
  email?: string | null;
  talleres?: { id: number }[];
  usuario?: { id: number } | null;
}

export interface Rol {
  id: number;
  nombre: string;
  descripcion?: string | null;
  /** "todo" = ve todo el club · "asignados" = ve solo sus talleres y sus alumnos */
  alcance?: string;
}

const EMPTY_FORM = { nombre: '', email: '', password: '', rol_id: '' };

/** ¿La cuenta está bloqueada en este momento por intentos fallidos? */
export const estaBloqueada = (u: Pick<Usuario, 'bloqueado_hasta'>): boolean =>
  Boolean(u.bloqueado_hasta) && new Date(u.bloqueado_hasta as string).getTime() > Date.now();

export function useUsuarios() {
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [roles, setRoles] = useState<Rol[]>([]);
  const [fichas, setFichas] = useState<FichaProfesor[]>([]);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Usuario | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingPage, setLoadingPage] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const fetchUsuarios = useCallback(async () => {
    setErrorCarga('');
    try {
      const params: Record<string, string> = {};
      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
      const { data } = await api.get('/usuarios', { params });
      setUsuarios(data.data || []);
    } catch (err) {
      setUsuarios([]);
      setErrorCarga(getErrorMessage(err, 'No se pudieron cargar los usuarios.'));
    }
    finally { setLoadingPage(false); }
  }, [debouncedSearch]);

  useEffect(() => { setPage(1); fetchUsuarios(); }, [fetchUsuarios]);
  useEffect(() => { api.get('/usuarios/roles').then(r => setRoles(r.data.data || [])).catch(() => {}); }, []);

  const fetchFichas = useCallback(() => {
    api.get('/profesores').then(r => setFichas(r.data.data || [])).catch(() => {});
  }, []);
  useEffect(() => { fetchFichas(); }, [fetchFichas]);

  /** Un usuario con rol profesor queda con su ficha: se avisa cuál es y con cuántos cursos entra. */
  const avisarPerfil = (titulo: string, perfil?: { origen: string; nombre: string; talleres: number }, porDefecto?: string) => {
    const detalle = !perfil ? porDefecto
      : perfil.origen === 'creada' ? 'Ya figura en Profesores: asignale sus cursos desde Talleres.'
      : perfil.talleres > 0 ? `Es ${perfil.nombre}: entra con ${perfil.talleres === 1 ? '1 curso ya asignado' : `${perfil.talleres} cursos ya asignados`}.`
      : `Es ${perfil.nombre}. Todavía no tiene cursos: asignáselos desde Talleres.`;
    useToastStore.getState().success(titulo, detalle);
  };

  const paginatedUsuarios = usuarios.slice((page - 1) * pageSize, page * pageSize);

  const openCreate = () => {
    setEditing(null);
    // Por defecto el rol con menos permisos: crear un superadmin tiene que ser una decisión explícita
    const rolPorDefecto = roles.find(r => r.nombre === 'profesor') ?? roles[roles.length - 1];
    setForm({ ...EMPTY_FORM, rol_id: rolPorDefecto?.id?.toString() || '' });
    setShowPassword(false);
    setFieldErrors({});
    setShowModal(true);
  };

  const openEdit = (u: Usuario) => {
    setEditing(u);
    setForm({ nombre: u.nombre, email: u.email, password: '', rol_id: u.rol.id.toString() });
    setShowPassword(false);
    setFieldErrors({});
    setShowModal(true);
  };

  const handleSubmit = async () => {
    if (loading) return;
    const errs: Record<string, string> = {};
    if (!form.nombre.trim()) errs.nombre = 'El nombre es obligatorio';
    else if (form.nombre.trim().length < 2) errs.nombre = 'Mínimo 2 caracteres';
    if (!form.email.trim()) errs.email = 'El email es obligatorio';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = 'Formato de email inválido';
    if (!editing && !form.password) errs.password = 'La contraseña es obligatoria';
    else if (form.password && form.password.length < 10) errs.password = 'Mínimo 10 caracteres';
    if (!form.rol_id) errs.rol_id = 'Seleccioná un rol';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      if (editing) {
        const payload: Record<string, string | number> = { nombre: form.nombre.trim(), email: form.email.trim(), rol_id: parseInt(form.rol_id) };
        if (form.password) payload.password = form.password;
        const { data } = await api.put(`/usuarios/${editing.id}`, payload);
        avisarPerfil('Usuario actualizado', data.perfilProfesor);
      } else {
        const { data } = await api.post('/usuarios', {
          nombre: form.nombre.trim(), email: form.email.trim(),
          password: form.password, rol_id: parseInt(form.rol_id),
        });
        avisarPerfil('Usuario creado', data.perfilProfesor, 'Ya puede ingresar con su email y contraseña.');
      }
      setShowModal(false);
      fetchUsuarios();
      fetchFichas();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      const status = (err as { response?: { status?: number } }).response?.status;
      if (porCampo) setFieldErrors(porCampo);
      else if (status === 409) setFieldErrors({ email: getErrorMessage(err) });
      else useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setLoading(false); }
  };

  const handleDesactivar = async (u: Usuario) => {
    const confirmed = await showConfirm({ title: 'Desactivar usuario', message: `¿Seguro que querés desactivar a ${u.nombre}? No va a poder ingresar al sistema hasta que lo reactives.`, confirmText: 'Desactivar', variant: 'danger' });
    if (!confirmed) return;
    try {
      await api.delete(`/usuarios/${u.id}`);
      useToastStore.getState().success('Usuario desactivado');
      fetchUsuarios();
    } catch (err) {
      useToastStore.getState().error('No se pudo desactivar', getErrorMessage(err));
    }
  };

  /** Acciones sobre la seguridad de la cuenta de otro: se aplican en el momento y actualizan el formulario abierto. */
  const accionDeSeguridad = async (u: Usuario, cuerpo: Record<string, boolean>, hecho: string, detalle?: string) => {
    try {
      const { data } = await api.put(`/usuarios/${u.id}`, cuerpo);
      useToastStore.getState().success(hecho, detalle);
      if (data.data) setEditing((actual) => (actual?.id === u.id ? { ...actual, ...data.data } : actual));
      fetchUsuarios();
    } catch (err) {
      useToastStore.getState().error('No se pudo completar', getErrorMessage(err));
    }
  };

  const handleDesbloquear = (u: Usuario) =>
    accionDeSeguridad(u, { desbloquear: true }, 'Cuenta desbloqueada', `${u.nombre} ya puede volver a entrar.`);

  const handleQuitarDosPasos = async (u: Usuario) => {
    const exige = Boolean(u.rol.exige_2fa);
    const confirmed = await showConfirm({
      title: 'Quitar la verificación en dos pasos',
      message: exige
        ? `${u.nombre} va a tener que configurarla de nuevo en su teléfono la próxima vez que entre, porque su rol la exige. Hacelo solo si te lo pidió esa persona (por ejemplo, porque cambió de teléfono).`
        : `${u.nombre} va a entrar solo con su contraseña hasta que la vuelva a activar. Hacelo solo si te lo pidió esa persona (por ejemplo, porque cambió de teléfono).`,
      confirmText: 'Quitar',
      variant: 'danger',
    });
    if (!confirmed) return;
    await accionDeSeguridad(u, { reiniciar_2fa: true }, 'Verificación en dos pasos quitada');
  };

  const handleReactivar = async (u: Usuario) => {
    try {
      await api.put(`/usuarios/${u.id}`, { activo: true });
      useToastStore.getState().success('Usuario reactivado');
      fetchUsuarios();
    } catch (err) {
      useToastStore.getState().error('No se pudo reactivar', getErrorMessage(err));
    }
  };

  return {
    usuarios, paginatedUsuarios, roles, fichas,
    search, setSearch,
    showModal, setShowModal,
    editing, form, setForm,
    showPassword, setShowPassword,
    loading, loadingPage, errorCarga,
    fieldErrors, setFieldErrors,
    page, setPage, pageSize, setPageSize,
    openCreate, openEdit, handleSubmit, handleDesactivar, handleReactivar, handleDesbloquear, handleQuitarDosPasos,
  };
}
