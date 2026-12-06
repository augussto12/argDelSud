import { useEffect } from 'react';
import { KeyRound, ShieldCheck, LogOut } from 'lucide-react';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import CambiarPasswordForm from './CambiarPasswordForm';
import ActivarDosPasos from './ActivarDosPasos';

/**
 * Lo que ve una persona que entró pero tiene algo pendiente antes de usar el sistema:
 *  - 'password': la contraseña se la dio el club (o es más corta que el mínimo) y tiene que elegir la suya.
 *  - 'dos-pasos': su rol exige la verificación en dos pasos y todavía no la activó.
 * Mientras tanto el servidor no le responde ninguna otra cosa (ver authMiddleware en el backend).
 */
export default function CuentaPendientePage({ tipo }: { tipo: 'password' | 'dos-pasos' }) {
  const { user, logout, actualizarSesion } = useAuthStore();
  const esPassword = tipo === 'password';

  useEffect(() => {
    document.title = `${esPassword ? 'Elegí tu contraseña' : 'Verificación en dos pasos'} · Argentinos del Sud`;
    return () => { document.title = 'Argentinos del Sud — Gestión'; };
  }, [esPassword]);

  return (
    <div className="min-h-screen bg-page flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-card border border-card rounded-2xl p-6 sm:p-7 animate-fadeIn">
          <div className="w-12 h-12 rounded-full bg-accent-100 text-accent-600 dark:bg-accent-500/15 dark:text-accent-300 flex items-center justify-center mb-4">
            {esPassword ? <KeyRound size={22} /> : <ShieldCheck size={22} />}
          </div>
          <h1 className="text-xl font-bold text-heading">
            {esPassword ? 'Elegí tu contraseña' : 'Activá la verificación en dos pasos'}
          </h1>
          <p className="text-sm text-muted mt-1.5 mb-6">
            {esPassword
              ? 'La contraseña con la que entraste te la dio el club, o quedó corta para las reglas de hoy. Antes de seguir elegí una que sepas solo vos.'
              : 'Tu rol en el club la exige. Además de la contraseña, cada vez que entres se te va a pedir un número que genera tu teléfono: así nadie entra con tu usuario aunque sepa la contraseña.'}
          </p>

          {esPassword
            ? <CambiarPasswordForm etiquetaActual="Contraseña con la que entraste" textoBoton="Guardar y seguir" />
            : <ActivarDosPasos onListo={(u) => actualizarSesion(u)} />}
        </div>

        <div className="flex items-center justify-between gap-3 mt-4 px-1 text-xs text-muted">
          <span className="truncate">Entraste como {user?.email}</span>
          <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 font-semibold hover:text-body cursor-pointer shrink-0">
            <LogOut size={14} /> Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  );
}
