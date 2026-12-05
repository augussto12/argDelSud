import { useState } from 'react';
import api from '../../../shared/api/client';
import Modal from '../../../shared/components/Modal';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { getErrorMessage, getFieldErrors } from '../../../shared/utils/apiError';
import { BTN_PRIMARIO, BTN_SECUNDARIO, INPUT, LABEL, type FamiliaDetalle } from '../tipos';

/** Datos de la familia: cómo se la reconoce, el domicilio y una nota. */
export default function FamiliaFormModal({ familia, onClose, onSaved }: { familia: FamiliaDetalle; onClose: () => void; onSaved: () => void }) {
  const [nombre, setNombre] = useState(familia.nombre);
  const [direccion, setDireccion] = useState(familia.direccion ?? '');
  const [notas, setNotas] = useState(familia.notas ?? '');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    if (guardando) return;
    if (nombre.trim().length < 2) { setErrores({ nombre: 'Ingresá el apellido de la familia' }); return; }
    setGuardando(true);
    try {
      await api.put(`/familias/${familia.id}`, { nombre, direccion, notas });
      useToastStore.getState().success('Familia actualizada');
      onSaved();
      onClose();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) setErrores(porCampo);
      else useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  return (
    <Modal open onClose={onClose} title="Editar familia" maxWidth="max-w-md">
      <form onSubmit={(e) => { e.preventDefault(); guardar(); }} noValidate className="space-y-4">
        <div>
          <label htmlFor="fam-nombre" className={LABEL}>Apellido de la familia <span className="text-danger-500">*</span></label>
          <input id="fam-nombre" type="text" value={nombre} maxLength={120} onChange={(e) => { setNombre(e.target.value); setErrores({}); }}
            placeholder="Ej: Gómez" className={`${INPUT} ${errores.nombre ? 'border-danger-400' : ''}`} autoComplete="off" />
          {errores.nombre
            ? <p className="mt-1 text-xs text-danger-500">{errores.nombre}</p>
            : <p className="mt-1 text-xs text-muted">Es como se la busca y como se la ve: «Familia {nombre.trim() || '…'}».</p>}
        </div>
        <div>
          <label htmlFor="fam-direccion" className={LABEL}>Domicilio</label>
          <input id="fam-direccion" type="text" value={direccion} maxLength={300} onChange={(e) => setDireccion(e.target.value)}
            placeholder="Ej: Av. Colón 1234" className={INPUT} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="fam-notas" className={LABEL}>Notas</label>
          <textarea id="fam-notas" value={notas} maxLength={2000} rows={3} onChange={(e) => setNotas(e.target.value)}
            placeholder="Algo que convenga saber al cobrarle o al llamarla" className={`${INPUT} resize-none`} />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={`${BTN_PRIMARIO} flex-1`}>{guardando ? 'Guardando...' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}
