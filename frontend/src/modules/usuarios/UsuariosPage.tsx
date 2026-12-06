import { Shield, Plus, Pencil, UserX, RotateCcw, Search } from 'lucide-react';
import Spinner from '../../shared/components/Spinner';
import TableLoader from '../../shared/components/TableLoader';
import TablePagination from '../../shared/components/TablePagination';
import { useUsuarios, estaBloqueada, type Usuario } from './hooks/useUsuarios';
import UsuarioFormModal from './components/UsuarioFormModal';
import { useAuthStore, usePuede } from '../../shared/hooks/useAuthStore';
import { fmtFechaDeTimestamp, capitalizar } from '../../shared/utils/format';

const rolBadge = (rol: string) => {
  const styles: Record<string, string> = {
    superadmin: 'bg-danger-100 text-danger-700',
    admin: 'bg-accent-100 text-accent-700',
    profesor: 'bg-success-100 text-success-700',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${styles[rol] || 'bg-secondary-100 text-secondary-600'}`}>
      {capitalizar(rol)}
    </span>
  );
};

/** Para un usuario cuyo rol ve "sus grupos" (como profesor): cuántos cursos dicta. */
const cursosDe = (usr: Usuario) => {
  if (usr.rol.alcance !== 'asignados' || !usr.profesor) return '';
  const n = usr.profesor._count.talleres;
  return n === 0 ? 'Sin cursos' : n === 1 ? '1 curso' : `${n} cursos`;
};

/** Lo que conviene saber de la cuenta de un vistazo: bloqueada, contraseña provisoria, dos pasos. */
const avisosDeCuenta = (usr: Usuario) => {
  const CHIP = 'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold';
  return (
    <>
      {estaBloqueada(usr) && <span className={`${CHIP} bg-danger-100 text-danger-700`} title="Demasiados intentos fallidos. Se desbloquea sola en unos minutos, o desde Editar.">Bloqueada</span>}
      {usr.activo && usr.debe_cambiar_password && <span className={`${CHIP} bg-warning-100 text-warning-700`} title="Al entrar tiene que elegir su propia contraseña">Contraseña provisoria</span>}
      {usr.totp_activo && <span className={`${CHIP} bg-success-100 text-success-700`} title="Usa la verificación en dos pasos">Dos pasos</span>}
      {usr.activo && !usr.totp_activo && usr.rol.exige_2fa && <span className={`${CHIP} bg-warning-100 text-warning-700`} title="Su rol exige los dos pasos: se le va a pedir al entrar">Falta activar dos pasos</span>}
    </>
  );
};

export default function UsuariosPage() {
  const u = useUsuarios();
  const yo = useAuthStore((s) => s.user);
  const puedeGestionar = usePuede('usuarios.gestionar');

  return (
    <div className="animate-fadeIn">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-heading">Usuarios</h1>
          <p className="text-muted text-sm mt-0.5">Quiénes pueden ingresar al sistema y con qué permisos</p>
        </div>
        {puedeGestionar && <button onClick={u.openCreate}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 cursor-pointer text-sm">
          <Plus className="w-4 h-4" />
          Nuevo Usuario
        </button>}
      </div>

      <div className="relative max-w-md mb-5">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary-400" />
        <input type="search" placeholder="Buscar por nombre o email..." aria-label="Buscar usuarios" value={u.search} onChange={e => u.setSearch(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 rounded-xl border bg-input border-input text-sm text-heading placeholder:text-secondary-400 transition-colors" />
      </div>

      {/* Mobile card view */}
      <div className="md:hidden space-y-3">
        {u.loadingPage ? (
          <Spinner text="Cargando usuarios..." />
        ) : u.usuarios.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted">
            <Shield size={32} className="mb-2 text-secondary-300" />
            <p>{u.errorCarga || 'No se encontraron usuarios'}</p>
          </div>
        ) : (
          u.paginatedUsuarios.map(usr => (
            <div key={usr.id} className="bg-card border border-card rounded-xl p-4 space-y-2 animate-fadeIn">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-heading truncate">{usr.nombre}{usr.id === yo?.id && <span className="ml-1.5 text-xs font-medium text-muted">(vos)</span>}</p>
                  <p className="text-xs text-muted truncate">{usr.email}</p>
                </div>
                {puedeGestionar && <div className="flex gap-1 shrink-0">
                  <button onClick={() => u.openEdit(usr)}
                    className="tap-target rounded-lg text-accent-400 hover-surface transition-colors cursor-pointer" title="Editar" aria-label="Editar">
                    <Pencil size={18} />
                  </button>
                  {usr.activo && usr.id !== yo?.id && (
                    <button onClick={() => u.handleDesactivar(usr)}
                      className="tap-target rounded-lg text-danger-400 hover-surface transition-colors cursor-pointer" title="Desactivar" aria-label="Desactivar">
                      <UserX size={18} />
                    </button>
                  )}
                  {!usr.activo && (
                    <button onClick={() => u.handleReactivar(usr)}
                      className="tap-target rounded-lg text-success-600 hover-surface transition-colors cursor-pointer" title="Reactivar" aria-label="Reactivar">
                      <RotateCcw size={18} />
                    </button>
                  )}
                </div>}
              </div>
              <div className="flex items-center gap-2">
                {rolBadge(usr.rol.nombre)}
                <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${
                  usr.activo ? 'bg-success-100 text-success-700' : 'chip'
                }`}>
                  {usr.activo ? 'Activo' : 'Inactivo'}
                </span>
                {cursosDe(usr) && <span className="text-xs text-muted">{cursosDe(usr)}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 empty:hidden">{avisosDeCuenta(usr)}</div>
            </div>
          ))
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block bg-card border border-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card bg-surface-alt">
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Nombre</th>
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Email</th>
                <th className="text-center px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Rol</th>
                <th className="text-center px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Estado</th>
                <th className="text-center px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Creado</th>
                <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {u.loadingPage ? (
                <TableLoader colSpan={6} text="Cargando usuarios..." />
              ) : u.usuarios.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-16">
                    <Shield className="w-12 h-12 text-secondary-300 mx-auto mb-3" />
                    <p className="text-muted font-medium">{u.errorCarga || 'No se encontraron usuarios'}</p>
                  </td>
                </tr>
              ) : (
                u.paginatedUsuarios.map(usr => (
                  <tr key={usr.id} className="border-b border-card hover-row transition-colors">
                    <td className="px-4 py-3 font-medium text-heading">{usr.nombre}{usr.id === yo?.id && <span className="ml-1.5 text-xs font-medium text-muted">(vos)</span>}</td>
                    <td className="px-4 py-3 text-body">{usr.email}</td>
                    <td className="px-4 py-3 text-center">
                      {rolBadge(usr.rol.nombre)}
                      {cursosDe(usr) && <p className="text-[11px] text-muted mt-1">{cursosDe(usr)}</p>}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${
                        usr.activo ? 'bg-success-100 text-success-700' : 'chip'
                      }`}>
                        {usr.activo ? 'Activo' : 'Inactivo'}
                      </span>
                      <div className="flex flex-wrap items-center justify-center gap-1 mt-1.5 empty:hidden">{avisosDeCuenta(usr)}</div>
                    </td>
                    <td className="px-4 py-3 text-center text-sm text-muted">{fmtFechaDeTimestamp(usr.creado_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {puedeGestionar && <div className="flex items-center justify-end gap-1">
                        <button onClick={() => u.openEdit(usr)}
                          className="tap-target rounded-lg hover-surface transition-colors cursor-pointer" title="Editar" aria-label="Editar">
                          <Pencil className="w-4 h-4 text-accent-400" />
                        </button>
                        {usr.activo && usr.id !== yo?.id && (
                          <button onClick={() => u.handleDesactivar(usr)}
                            className="tap-target rounded-lg hover-surface transition-colors cursor-pointer" title="Desactivar" aria-label="Desactivar">
                            <UserX className="w-4 h-4 text-danger-400" />
                          </button>
                        )}
                        {!usr.activo && (
                          <button onClick={() => u.handleReactivar(usr)}
                            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-success-600 hover-surface transition-colors cursor-pointer">
                            <RotateCcw size={14} /> Reactivar
                          </button>
                        )}
                      </div>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {u.usuarios.length > 0 && <div className="bg-card border border-card rounded-xl overflow-hidden mt-3">
        <TablePagination
          currentPage={u.page}
          totalItems={u.usuarios.length}
          pageSize={u.pageSize}
          onPageChange={u.setPage}
          onPageSizeChange={u.setPageSize}
        />
      </div>}

      {u.showModal && (
        <UsuarioFormModal
          editing={u.editing}
          esUnoMismo={u.editing?.id === yo?.id}
          form={u.form}
          setForm={u.setForm}
          roles={u.roles} fichas={u.fichas}
          showPassword={u.showPassword}
          setShowPassword={u.setShowPassword}
          fieldErrors={u.fieldErrors}
          setFieldErrors={u.setFieldErrors}
          loading={u.loading}
          onClose={() => u.setShowModal(false)}
          onSubmit={u.handleSubmit}
          onDesbloquear={u.handleDesbloquear}
          onQuitarDosPasos={u.handleQuitarDosPasos}
        />
      )}
    </div>
  );
}
