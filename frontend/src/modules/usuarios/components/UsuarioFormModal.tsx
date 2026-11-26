import Modal from '../../../shared/components/Modal';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import type { Usuario, Rol } from '../hooks/useUsuarios';

interface Props {
  editing: Usuario | null;
  /** Editarse a uno mismo: no se puede cambiar el propio rol */
  esUnoMismo?: boolean;
  form: { nombre: string; email: string; password: string; rol_id: string };
  setForm: (f: { nombre: string; email: string; password: string; rol_id: string }) => void;
  roles: Rol[];
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  fieldErrors: Record<string, string>;
  setFieldErrors: (f: Record<string, string>) => void;
  loading: boolean;
  onClose: () => void;
  onSubmit: () => void;
}

export default function UsuarioFormModal({
  editing, esUnoMismo, form, setForm, roles,
  showPassword, setShowPassword,
  fieldErrors, setFieldErrors, loading,
  onClose, onSubmit,
}: Props) {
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
              placeholder={editing ? '••••••' : 'Mínimo 6 caracteres'} />
            <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-body cursor-pointer">
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {fieldErrors.password && <p className="mt-1 text-xs text-danger-500">{fieldErrors.password}</p>}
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
              : 'Superadmin: todo + usuarios y auditoría · Admin: gestión y tesorería · Profesor: consulta y pasa lista.'}
          </p>
        </div>
      </div>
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
