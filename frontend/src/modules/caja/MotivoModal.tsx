import { useState } from 'react';
import Modal from '../../shared/components/Modal';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { capitalizar } from '../../shared/utils/format';
import { BTN_SECUNDARIO, INPUT, LABEL } from './tipos';

const BTN_PELIGRO = 'flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-danger-500 hover:bg-danger-600 text-white font-semibold transition-colors cursor-pointer text-sm disabled:opacity-50';

interface Props {
  titulo: string;
  texto: React.ReactNode;
  /** Ejemplo que se muestra dentro del campo */
  ejemplo: string;
  boton: string;
  /** Largo mínimo del motivo */
  minimo: number;
  enviar: (motivo: string) => Promise<unknown>;
  /** Título del aviso cuando sale bien */
  exito: string;
  onClose: () => void;
  onHecho: () => void;
}

/** Confirmación que pide un motivo: anular un arqueo, reabrir un mes, anular el recibo de una transferencia que no llegó. */
export default function MotivoModal({ titulo, texto, ejemplo, boton, minimo, enviar, exito, onClose, onHecho }: Props) {
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (motivo.trim().length < minimo) { useToastStore.getState().warning('Contá el motivo'); return; }
    setGuardando(true);
    try {
      await enviar(motivo.trim());
      useToastStore.getState().success(exito, 'Queda registrado, con el motivo y quién lo hizo.');
      onHecho();
    } catch (err) {
      useToastStore.getState().error('No se pudo completar', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={capitalizar(titulo)} maxWidth="max-w-md">
      <form onSubmit={confirmar} className="space-y-4">
        <p className="text-sm text-body">{texto}</p>
        <div>
          <label htmlFor="motivo-de-la-accion" className={LABEL}>Motivo</label>
          <input id="motivo-de-la-accion" className={INPUT} autoFocus maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={ejemplo} />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={BTN_PELIGRO}>{guardando ? 'Un momento…' : boton}</button>
        </div>
      </form>
    </Modal>
  );
}
