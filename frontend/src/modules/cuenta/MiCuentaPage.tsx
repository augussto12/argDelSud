import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, ShieldCheck, ShieldAlert } from 'lucide-react';
import api from '../../shared/api/client';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import type { User } from '../../shared/types';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtFechaDeTimestamp, capitalizar } from '../../shared/utils/format';
import Modal from '../../shared/components/Modal';
import Spinner from '../../shared/components/Spinner';
import CambiarPasswordForm from './CambiarPasswordForm';
import ActivarDosPasos from './ActivarDosPasos';
import CodigosDeRecuperacion from './CodigosDeRecuperacion';
import { INPUT, LABEL, type MiCuenta } from './tipos';

type Accion = 'desactivar' | 'codigos';

const TARJETA = 'bg-card border border-card rounded-xl p-5 sm:p-6';
const BOTON_SECUNDARIO = 'px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm';

/**
 * "Mi cuenta": la contraseña y la verificación en dos pasos de quien está usando el sistema.
 * La usan tanto el personal del club (dentro del menú) como las familias desde el portal
 * (`volverA` muestra el enlace para volver, porque ahí no hay menú).
 */
export default function MiCuentaPage({ volverA }: { volverA?: string }) {
  const { user, actualizarSesion } = useAuthStore();
  const [cuenta, setCuenta] = useState<MiCuenta | null>(null);
  const [error, setError] = useState('');
  const [activando, setActivando] = useState(false);
  // Recién activados: ya rigen, aunque la persona todavía esté guardando los códigos de recuperación
  const [recienActivados, setRecienActivados] = useState(false);
  const [accion, setAccion] = useState<Accion | null>(null);
  const [codigosNuevos, setCodigosNuevos] = useState<string[] | null>(null);

  const cargar = useCallback(() => {
    api.get('/auth/cuenta')
      .then((res) => { setCuenta(res.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar tu cuenta.')));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  useEffect(() => {
    document.title = 'Mi cuenta · Argentinos del Sud';
    return () => { document.title = 'Argentinos del Sud — Gestión'; };
  }, []);

  const contenido = !cuenta ? (
    error
      ? <div className="text-center py-16">
          <p className="text-muted mb-3">{error}</p>
          <button type="button" onClick={cargar} className="text-sm font-semibold text-accent-500 hover:underline cursor-pointer">Reintentar</button>
        </div>
      : <Spinner text="Cargando tu cuenta..." />
  ) : (
    <div className="space-y-5 max-w-2xl">
      {/* Quién soy */}
      <section className={`${TARJETA} flex items-center gap-4`}>
        <div className="w-12 h-12 rounded-full bg-gradient-to-br from-accent-400 to-primary-400 flex items-center justify-center text-lg font-bold text-white shrink-0">
          {cuenta.nombre.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-heading truncate">{cuenta.nombre}</p>
          <p className="text-sm text-muted truncate">{cuenta.email}{user?.rol ? ` · ${capitalizar(user.rol)}` : ''}</p>
        </div>
      </section>

      {/* Contraseña */}
      <section className={TARJETA} aria-labelledby="cuenta-titulo-password">
        <div className="flex items-start gap-3 mb-5">
          <KeyRound size={20} className="text-accent-500 mt-0.5 shrink-0" />
          <div>
            <h2 id="cuenta-titulo-password" className="font-bold text-heading">Contraseña</h2>
            <p className="text-sm text-muted mt-0.5">
              {cuenta.passwordCambiadaAt ? `La cambiaste por última vez el ${fmtFechaDeTimestamp(cuenta.passwordCambiadaAt)}.` : 'Podés cambiarla cuando quieras.'}
              {' '}Al cambiarla se cierran las sesiones que tengas abiertas en otros equipos.
            </p>
          </div>
        </div>
        <CambiarPasswordForm onListo={cargar} />
      </section>

      {/* Dos pasos */}
      <section className={TARJETA} aria-labelledby="cuenta-titulo-2fa">
        <div className="flex items-start gap-3">
          {cuenta.dosPasos || recienActivados
            ? <ShieldCheck size={20} className="text-success-600 mt-0.5 shrink-0" />
            : <ShieldAlert size={20} className="text-warning-600 mt-0.5 shrink-0" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="cuenta-titulo-2fa" className="font-bold text-heading">Verificación en dos pasos</h2>
              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${cuenta.dosPasos || recienActivados ? 'bg-success-100 text-success-700' : 'chip'}`}>
                {cuenta.dosPasos || recienActivados ? 'Activa' : 'Sin activar'}
              </span>
            </div>
            <p className="text-sm text-muted mt-0.5">
              Además de la contraseña, al entrar se pide un número que genera tu teléfono. Aunque alguien sepa tu contraseña, sin tu teléfono no entra.
            </p>
          </div>
        </div>

        <div className="mt-5">
          {cuenta.dosPasos ? (
            <>
              <p className="text-sm text-body">
                {cuenta.codigosDeRecuperacion === 0
                  ? <span className="text-warning-700 dark:text-warning-300 font-semibold">No te quedan códigos de recuperación: generá nuevos.</span>
                  : <>Te {cuenta.codigosDeRecuperacion === 1 ? 'queda 1 código' : `quedan ${cuenta.codigosDeRecuperacion} códigos`} de recuperación para entrar sin el teléfono.</>}
              </p>
              <div className="flex flex-wrap gap-2 mt-4">
                <button type="button" onClick={() => setAccion('codigos')} className={BOTON_SECUNDARIO}>Generar códigos nuevos</button>
                {!cuenta.dosPasosObligatorios && (
                  <button type="button" onClick={() => setAccion('desactivar')}
                    className="px-4 py-2.5 rounded-xl border border-card text-danger-600 font-semibold hover-surface transition-colors cursor-pointer text-sm">
                    Desactivar
                  </button>
                )}
              </div>
              {cuenta.dosPasosObligatorios && (
                <p className="text-xs text-muted mt-3">
                  Tu rol la exige, así que no se puede desactivar. Si cambiás de teléfono, pedile a un administrador que te la reinicie.
                </p>
              )}
            </>
          ) : activando ? (
            <ActivarDosPasos
              onCancelar={() => setActivando(false)}
              onActivado={() => setRecienActivados(true)}
              onListo={(u) => { actualizarSesion(u); setActivando(false); setRecienActivados(false); cargar(); }}
            />
          ) : (
            <button type="button" onClick={() => setActivando(true)}
              className="px-5 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors cursor-pointer text-sm">
              Activar
            </button>
          )}
        </div>
      </section>
    </div>
  );

  return (
    <div className={volverA ? 'min-h-screen bg-page' : 'animate-fadeIn'}>
      <div className={volverA ? 'max-w-2xl mx-auto px-4 py-6' : ''}>
        {volverA && (
          <Link to={volverA} className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-500 hover:underline mb-4">
            <ArrowLeft size={16} /> Volver
          </Link>
        )}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-heading">Mi cuenta</h1>
          <p className="text-muted text-sm mt-0.5">Tu contraseña y la seguridad de tu ingreso</p>
        </div>
        {contenido}
      </div>

      {accion && (
        <PedirPassword
          accion={accion}
          onClose={() => setAccion(null)}
          onHecho={(resultado) => {
            setAccion(null);
            if (resultado.codigos) setCodigosNuevos(resultado.codigos);
            if (resultado.user) actualizarSesion(resultado.user);
            cargar();
          }}
        />
      )}

      {codigosNuevos && (
        <Modal open onClose={() => setCodigosNuevos(null)} title="Códigos de recuperación nuevos" maxWidth="max-w-md">
          <p className="text-sm text-muted mb-4">Los códigos anteriores dejaron de valer.</p>
          <CodigosDeRecuperacion codigos={codigosNuevos} />
          <button type="button" onClick={() => setCodigosNuevos(null)}
            className="mt-6 w-full py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors cursor-pointer text-sm">
            Ya los guardé
          </button>
        </Modal>
      )}
    </div>
  );
}

/** Las acciones delicadas piden la contraseña de nuevo: desactivar los dos pasos y generar códigos. */
function PedirPassword({ accion, onClose, onHecho }: {
  accion: Accion;
  onClose: () => void;
  onHecho: (resultado: { codigos?: string[]; user?: User }) => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const desactiva = accion === 'desactivar';

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enviando || !password) return;
    setEnviando(true);
    setError('');
    try {
      const { data } = await api.post(desactiva ? '/auth/2fa/desactivar' : '/auth/2fa/codigos', { password });
      if (desactiva) useToastStore.getState().success('Verificación en dos pasos desactivada');
      onHecho({ codigos: data.data?.codigos, user: data.user });
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudo completar.'));
      setPassword('');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={desactiva ? 'Desactivar la verificación en dos pasos' : 'Generar códigos nuevos'} maxWidth="max-w-md">
      <form onSubmit={enviar} noValidate>
        <p className="text-sm text-body mb-5">
          {desactiva
            ? 'Tu cuenta va a quedar protegida solo por la contraseña. Para confirmar que sos vos, escribila.'
            : 'Los códigos de recuperación que tenías dejan de valer y se generan ocho nuevos. Para confirmar que sos vos, escribí tu contraseña.'}
        </p>
        <label htmlFor="cuenta-confirmar-password" className={LABEL}>Tu contraseña</label>
        <input id="cuenta-confirmar-password" type="password" value={password} maxLength={100} autoComplete="current-password" autoFocus
          onChange={(e) => { setPassword(e.target.value); setError(''); }}
          aria-invalid={Boolean(error)}
          className={`${INPUT} ${error ? 'border-danger-400' : 'border-input'}`} />
        {error && <p role="alert" className="mt-1 text-xs text-danger-500">{error}</p>}
        <div className="flex gap-3 mt-7">
          <button type="button" onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
            Cancelar
          </button>
          <button type="submit" disabled={enviando || !password}
            className={`flex-1 py-2.5 rounded-xl text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm ${desactiva ? 'bg-danger-500 hover:bg-danger-600' : 'bg-accent-500 hover:bg-accent-600'}`}>
            {enviando ? 'Un momento...' : desactiva ? 'Desactivar' : 'Generar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
