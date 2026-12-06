import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import api from '../../shared/api/client';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { getErrorMessage, getFieldErrors } from '../../shared/utils/apiError';
import { INPUT, LABEL, LARGO_MINIMO } from './tipos';

interface Props {
  /** Cómo se le dice a la contraseña con la que entró ("Contraseña actual" o, en el primer ingreso, la provisoria). */
  etiquetaActual?: string;
  textoBoton?: string;
  onListo?: () => void;
}

/**
 * Cambio de la propia contraseña. Pide la actual; al cambiarla el servidor cierra las demás
 * sesiones y devuelve una nueva para seguir trabajando en esta.
 */
export default function CambiarPasswordForm({ etiquetaActual = 'Contraseña actual', textoBoton = 'Cambiar contraseña', onListo }: Props) {
  const actualizarSesion = useAuthStore((s) => s.actualizarSesion);
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [ver, setVer] = useState(false);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);

  const limpiar = (campo: string) => { if (errores[campo] || errores.general) setErrores({ ...errores, [campo]: '', general: '' }); };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    const errs: Record<string, string> = {};
    if (!actual) errs.actual = 'Escribí la contraseña con la que entraste';
    if (nueva.length < LARGO_MINIMO) errs.nueva = `Tiene que tener al menos ${LARGO_MINIMO} caracteres`;
    else if (nueva === actual) errs.nueva = 'Tiene que ser distinta de la actual';
    if (!errs.nueva && repetida !== nueva) errs.repetida = 'No coincide con la de arriba';
    setErrores(errs);
    if (Object.keys(errs).length > 0) return;

    setGuardando(true);
    try {
      const { data } = await api.post('/auth/cambiar-password', { actual, nueva });
      setActual(''); setNueva(''); setRepetida('');
      useToastStore.getState().success('Contraseña cambiada', 'Las demás sesiones que tenías abiertas se cerraron.');
      actualizarSesion(data.user, data.token);
      onListo?.();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      const mensaje = getErrorMessage(err, 'No se pudo cambiar la contraseña.');
      if (porCampo?.nueva) setErrores({ nueva: porCampo.nueva });
      else if (/actual/i.test(mensaje) && !/distinta/i.test(mensaje)) setErrores({ actual: mensaje });
      else setErrores({ general: mensaje });
    } finally {
      setGuardando(false);
    }
  };

  const campo = (id: string, etiqueta: string, valor: string, cambiar: (v: string) => void, autoComplete: string, clave: string) => (
    <div>
      <label htmlFor={id} className={LABEL}>{etiqueta}</label>
      <input id={id} type={ver ? 'text' : 'password'} value={valor} maxLength={100} autoComplete={autoComplete}
        onChange={(e) => { cambiar(e.target.value); limpiar(clave); }}
        aria-invalid={Boolean(errores[clave])}
        className={`${INPUT} ${errores[clave] ? 'border-danger-400' : 'border-input'}`} />
      {errores[clave] && <p className="mt-1 text-xs text-danger-500">{errores[clave]}</p>}
    </div>
  );

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
      {campo('cuenta-actual', etiquetaActual, actual, setActual, 'current-password', 'actual')}
      {campo('cuenta-nueva', 'Contraseña nueva', nueva, setNueva, 'new-password', 'nueva')}
      {!errores.nueva && (
        <p className="-mt-2 text-xs text-muted">
          Al menos {LARGO_MINIMO} caracteres. Lo que importa es que sea larga: sirve una frase que te acuerdes y que no uses en otro lado.
        </p>
      )}
      {campo('cuenta-repetida', 'Repetí la contraseña nueva', repetida, setRepetida, 'new-password', 'repetida')}

      {errores.general && (
        <p role="alert" className="text-sm rounded-lg bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300 px-3 py-2">{errores.general}</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button type="button" onClick={() => setVer(!ver)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-body cursor-pointer">
          {ver ? <EyeOff size={15} /> : <Eye size={15} />} {ver ? 'Ocultar lo que escribo' : 'Ver lo que escribo'}
        </button>
        <button type="submit" disabled={guardando}
          className="px-5 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
          {guardando ? 'Guardando...' : textoBoton}
        </button>
      </div>
    </form>
  );
}
