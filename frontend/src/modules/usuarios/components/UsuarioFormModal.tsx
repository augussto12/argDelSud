import Modal from '../../../shared/components/Modal';
import { ChevronDown, Eye, EyeOff, LockOpen, ShieldOff } from 'lucide-react';
import { estaBloqueada, type Usuario, type Rol, type FichaProfesor } from '../hooks/useUsuarios';
import { fmtFechaDeTimestamp } from '../../../shared/utils/format';

interface Props {
  editing: Usuario | null;
  /** Editarse a uno mismo: no se puede cambiar el propio rol */
  esUnoMismo?: boolean;
  form: { nombre: string; email: string; password: string; rol_id: string };
  setForm: (f: { nombre: string; email: string; password: string; rol_id: string }) => void;
  roles: Rol[];
  /** Fichas de Profesores: para avisar si el usuario nuevo ya está cargado ahí */
  fichas: FichaProfesor[];
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  fieldErrors: Record<string, string>;
  setFieldErrors: (f: Record<string, string>) => void;
  loading: boolean;
  onClose: () => void;
  onSubmit: () => void;
  onDesbloquear: (u: Usuario) => void;
  onQuitarDosPasos: (u: Usuario) => void;
}

export default function UsuarioFormModal({
  editing, esUnoMismo, form, setForm, roles, fichas,
  showPassword, setShowPassword,
  fieldErrors, setFieldErrors, loading,
  onClose, onSubmit, onDesbloquear, onQuitarDosPasos,
}: Props) {
  // Un usuario cuyo rol ve "solo sus grupos" (como profesor) ES un profesor: se le explica con qué cursos va a entrar
  const esRolProfesor = roles.find(r => String(r.id) === form.rol_id)?.alcance === 'asignados';
  const email = form.email.trim().toLowerCase();
  const yaCargado = email
    ? fichas.find(f => f.email?.toLowerCase() === email && (!f.usuario || f.usuario.id === editing?.id))
    : undefined;
  const cursos = (n: number) => (n === 0 ? 'todavía sin cursos asignados' : n === 1 ? '1 curso asignado' : `${n} cursos asignados`);
  const avisoProfesor = !esRolProfesor ? null
    : editing?.profesor ? `Es ${editing.profesor.nombre} ${editing.profesor.apellido}, ${cursos(editing.profesor._count.talleres)}. Al entrar ve solo sus cursos y sus alumnos.`
    : yaCargado ? `Ya está cargado en Profesores como ${yaCargado.nombre} ${yaCargado.apellido} (${cursos(yaCargado.talleres?.length ?? 0)}): va a entrar con sus cursos.`
    : 'Va a aparecer en Profesores para que le asignes sus cursos desde Talleres. Al entrar ve solo sus cursos y sus alumnos.';

  return (
    <Modal open onClose={onClose} title={editing ? 'Editar Usuario' : 'Nuevo Usuario'} maxWidth="max-w-md">
      <form onSubmit={e => { e.preventDefault(); onSubmit(); }} noValidate>
      <div className="space-y-5">
        <div>
          <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">Nombre <span className="text-danger-500">*</span></label>
          <input type="text" value={form.nombre} maxLength={100} placeholder="Ej: Juan Pérez" autoComplete="off"
            onChange={e => { setForm({ ...form, nombre: e.target.value }); if (fieldErrors.nombre) setFieldErrors({ ...fieldErrors, nombre: '' }); }}
            className={`w-full py-2.5 px-3 rounded-lg border bg-input text-body text-sm font-medium ${fieldErrors.nombre ? 'border-danger-400' : 'border-input'}`} />
          {fieldErrors.nombre && <p className="mt-1 text-xs text-danger-500">{fieldErrors.nombre}</p>}
        </div>
        <div>
          <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">Email <span className="text-danger-500">*</span></label>
          <input type="email" value={form.email} maxLength={100} placeholder="Ej: juan@email.com" autoComplete="off"
            onChange={e => { setForm({ ...form, email: e.target.value }); if (fieldErrors.email) setFieldErrors({ ...fieldErrors, email: '' }); }}
            className={`w-full py-2.5 px-3 rounded-lg border bg-input text-body text-sm font-medium ${fieldErrors.email ? 'border-danger-400' : 'border-input'}`} />
          {fieldErrors.email && <p className="mt-1 text-xs text-danger-500">{fieldErrors.email}</p>}
        </div>
        <div>
          <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">
            Contraseña {!editing && <span className="text-danger-500">*</span>} {editing && <span className="normal-case font-normal">(dejar vacío para no cambiar)</span>}
          </label>
          <div className="relative">
            <input type={showPassword ? 'text' : 'password'} value={form.password} maxLength={100} autoComplete="new-password"
              onChange={e => { setForm({ ...form, password: e.target.value }); if (fieldErrors.password) setFieldErrors({ ...fieldErrors, password: '' }); }}
              className={`w-full py-2.5 px-3 pr-10 rounded-lg border bg-input text-body text-sm font-medium ${fieldErrors.password ? 'border-danger-400' : 'border-input'}`}
              placeholder={editing ? '••••••••••' : 'Mínimo 10 caracteres'} />
            <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-body cursor-pointer">
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {fieldErrors.password && <p className="mt-1 text-xs text-danger-500">{fieldErrors.password}</p>}
          {!esUnoMismo && (
            <p className="mt-1 text-xs text-muted">
              Es provisoria: la primera vez que entre, la persona tiene que elegir la suya{editing ? ', y se le cierran las sesiones abiertas' : ''}.
            </p>
          )}
        </div>
        <div>
          <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">Rol <span className="text-danger-500">*</span></label>
          <div className="relative">
            <select value={form.rol_id} onChange={e => setForm({ ...form, rol_id: e.target.value })} disabled={esUnoMismo}
              className="w-full py-2.5 pl-3 pr-8 rounded-lg border border-input bg-input text-body text-sm font-medium appearance-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">
              {roles.map(r => <option key={r.id} value={r.id}>{r.nombre.charAt(0).toUpperCase() + r.nombre.slice(1)}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
          <p className="mt-1.5 text-xs text-muted">
            {esUnoMismo
              ? 'No podés cambiar tu propio rol.'
              : 'Superadmin: todo + usuarios y auditoría · Admin: gestión y tesorería · Profesor: sus cursos y pasar lista.'}
          </p>
          {avisoProfesor && (
            <p className="mt-2 text-xs rounded-lg bg-success-50 text-success-700 dark:bg-success-500/10 dark:text-success-300 px-3 py-2">{avisoProfesor}</p>
          )}
        </div>
      </div>
      {/* Seguridad de la cuenta de otra persona. La propia se maneja desde "Mi cuenta". */}
      {editing && !esUnoMismo && (
        <div className="mt-6 pt-5 border-t border-card">
          <p className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Seguridad de la cuenta</p>
          <ul className="text-sm text-body space-y-2">
            <li>{editing.ultimo_ingreso_at ? `Último ingreso: ${fmtFechaDeTimestamp(editing.ultimo_ingreso_at)}.` : 'Todavía no ingresó nunca.'}</li>
            {editing.debe_cambiar_password && <li>Tiene una contraseña provisoria: va a elegir la suya cuando entre.</li>}
            {estaBloqueada(editing) && (
              <li className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-danger-600 font-medium">Bloqueada por intentos fallidos.</span>
                <button type="button" onClick={() => onDesbloquear(editing)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card text-xs font-semibold text-body hover-surface transition-colors cursor-pointer">
                  <LockOpen size={14} /> Desbloquear
                </button>
              </li>
            )}
            <li className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {editing.totp_activo ? 'Usa la verificación en dos pasos.'
                  : editing.rol.exige_2fa ? 'Su rol exige los dos pasos y todavía no los activó: se le va a pedir al entrar.'
                  : 'No usa la verificación en dos pasos.'}
              </span>
              {editing.totp_activo && (
                <button type="button" onClick={() => onQuitarDosPasos(editing)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card text-xs font-semibold text-danger-600 hover-surface transition-colors cursor-pointer">
                  <ShieldOff size={14} /> Quitar
                </button>
              )}
            </li>
          </ul>
        </div>
      )}
      <div className="flex gap-3 mt-8">
        <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
          Cancelar
        </button>
        <button type="submit" disabled={loading}
          className="flex-1 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
          {loading ? 'Guardando...' : editing ? 'Guardar Cambios' : 'Crear Usuario'}
        </button>
      </div>
      </form>
    </Modal>
  );
}
