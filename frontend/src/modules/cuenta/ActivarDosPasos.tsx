import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../../shared/api/client';
import type { User } from '../../shared/types';
import { getErrorMessage } from '../../shared/utils/apiError';
import Spinner from '../../shared/components/Spinner';
import CodigosDeRecuperacion from './CodigosDeRecuperacion';
import { INPUT, LABEL } from './tipos';

interface Props {
  /** Se llama cuando la persona ya activó los dos pasos y confirmó que guardó los códigos. */
  onListo: (user: User) => void;
  /** Se llama apenas quedan activos, mientras todavía se muestran los códigos de recuperación. */
  onActivado?: () => void;
  onCancelar?: () => void;
}

const PASO = 'flex items-center justify-center w-6 h-6 rounded-full bg-accent-500 text-white text-xs font-bold shrink-0';

/**
 * Activa la verificación en dos pasos: escanear el código con la app del teléfono, confirmar
 * con el primer número que muestra y guardar los códigos de recuperación.
 */
export default function ActivarDosPasos({ onListo, onActivado, onCancelar }: Props) {
  const [clave, setClave] = useState<{ secreto: string; url: string } | null>(null);
  const [errorInicio, setErrorInicio] = useState('');
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  // Al activarse: los códigos de recuperación y el usuario ya sin el pendiente. No se avisa
  // hacia arriba hasta que confirme que los guardó, porque esta pantalla desaparece en ese momento.
  const [activado, setActivado] = useState<{ codigos: string[]; user: User } | null>(null);
  const [guardados, setGuardados] = useState(false);

  // Cada pedido genera una clave nueva en el servidor: se hace una sola vez (en desarrollo
  // React monta los efectos dos veces y la segunda dejaría sin valor el código ya mostrado).
  const pedido = useRef(false);
  const empezar = async () => {
    try {
      const res = await api.post('/auth/2fa/iniciar');
      setClave(res.data.data);
      setErrorInicio('');
    } catch (err) {
      setErrorInicio(getErrorMessage(err, 'No se pudo empezar la configuración.'));
    }
  };
  useEffect(() => {
    if (pedido.current) return;
    pedido.current = true;
    empezar();
  }, []);

  const activar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enviando || codigo.length !== 6) return;
    setEnviando(true);
    setError('');
    try {
      const { data } = await api.post('/auth/2fa/activar', { codigo });
      setActivado({ codigos: data.data.codigos, user: data.user });
      onActivado?.();
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudo activar.'));
      setCodigo('');
    } finally {
      setEnviando(false);
    }
  };

  if (activado) {
    return (
      <div>
        <p className="text-sm font-semibold text-success-700 dark:text-success-300 mb-3">La verificación en dos pasos quedó activa.</p>
        <CodigosDeRecuperacion codigos={activado.codigos} />
        <label className="flex items-start gap-2.5 mt-5 text-sm text-body cursor-pointer">
          <input type="checkbox" checked={guardados} onChange={(e) => setGuardados(e.target.checked)} className="mt-0.5 w-4 h-4 accent-accent-500" />
          Ya guardé los códigos de recuperación
        </label>
        <button type="button" disabled={!guardados} onClick={() => onListo(activado.user)}
          className="mt-4 w-full py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
          Listo
        </button>
      </div>
    );
  }

  if (errorInicio) {
    return (
      <div className="text-center py-4">
        <p role="alert" className="text-sm text-danger-600 mb-3">{errorInicio}</p>
        <button type="button" onClick={empezar} className="text-sm font-semibold text-accent-500 hover:underline cursor-pointer">Reintentar</button>
      </div>
    );
  }

  if (!clave) return <Spinner text="Preparando..." />;

  return (
    <form onSubmit={activar} noValidate className="space-y-5">
      <div className="flex gap-3">
        <span className={PASO}>1</span>
        <p className="text-sm text-body">
          Instalá en tu teléfono una app de códigos: <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong> o <strong>Authy</strong>. Son gratuitas.
        </p>
      </div>

      <div className="flex gap-3">
        <span className={PASO}>2</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-body">En la app elegí agregar una cuenta y escaneá este código:</p>
          <div className="mt-3 inline-block rounded-xl bg-white p-3 border border-card">
            <QRCodeSVG value={clave.url} size={168} level="M" />
          </div>
          <p className="mt-3 text-xs text-muted">¿No podés escanearlo? Escribí esta clave en la app:</p>
          <p className="mt-1 font-mono text-sm font-semibold text-heading break-all select-all">
            {clave.secreto.match(/.{1,4}/g)?.join(' ')}
          </p>
        </div>
      </div>

      <div className="flex gap-3">
        <span className={PASO}>3</span>
        <div className="min-w-0 flex-1">
          <label htmlFor="dos-pasos-codigo" className={LABEL}>El número de seis dígitos que muestra la app</label>
          <input id="dos-pasos-codigo" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000"
            value={codigo} onChange={(e) => { setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
            aria-invalid={Boolean(error)}
            className={`${INPUT} max-w-[11rem] text-lg font-bold tracking-[0.25em] tabular-nums ${error ? 'border-danger-400' : 'border-input'}`} />
          {error && <p role="alert" className="mt-1 text-xs text-danger-500">{error}</p>}
        </div>
      </div>

      <div className="flex gap-3 pt-1">
        {onCancelar && (
          <button type="button" onClick={onCancelar}
            className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
            Cancelar
          </button>
        )}
        <button type="submit" disabled={enviando || codigo.length !== 6}
          className="flex-1 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
          {enviando ? 'Verificando...' : 'Activar'}
        </button>
      </div>
    </form>
  );
}
