import { useState } from 'react';
import api from '../../../shared/api/client';
import Modal from '../../../shared/components/Modal';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { getErrorMessage, getFieldErrors } from '../../../shared/utils/apiError';
import { BTN_PRIMARIO, BTN_SECUNDARIO, INPUT, LABEL, type Responsable } from '../tipos';

interface Props {
  familiaId: number;
  responsable: Responsable | null;
  /** Si la familia todavía no tiene responsables, el que se carga queda como titular. */
  esElPrimero: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const PARENTESCOS = ['Madre', 'Padre', 'Tutor', 'Abuela', 'Abuelo', 'Tía', 'Tío', 'El propio socio'];

export default function ResponsableFormModal({ familiaId, responsable, esElPrimero, onClose, onSaved }: Props) {
  const [form, setForm] = useState({
    nombre: responsable?.nombre ?? '',
    parentesco: responsable?.parentesco ?? '',
    dni: responsable?.dni ?? '',
    telefono: responsable?.telefono ?? '',
    email: responsable?.email ?? '',
  });
  const [titular, setTitular] = useState(responsable?.es_titular ?? esElPrimero);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);

  const cambiar = (campo: keyof typeof form, valor: string) => {
    setForm({ ...form, [campo]: valor });
    if (errores[campo]) setErrores({ ...errores, [campo]: '' });
  };
  const soloDigitos = (v: string) => v.replace(/\D/g, '');

  const guardar = async () => {
    if (guardando) return;
    const errs: Record<string, string> = {};
    if (form.nombre.trim().length < 2) errs.nombre = 'Ingresá el nombre y el apellido';
    if (form.dni && !/^\d{7,9}$/.test(form.dni)) errs.dni = 'Entre 7 y 9 dígitos, sin puntos';
    if (form.telefono && form.telefono.length < 6) errs.telefono = 'El teléfono es demasiado corto';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = 'Ingresá un email válido';
    setErrores(errs);
    if (Object.keys(errs).length > 0) return;

    setGuardando(true);
    try {
      const payload = { ...form, es_titular: titular };
      if (responsable) await api.put(`/familias/${familiaId}/responsables/${responsable.id}`, payload);
      else await api.post(`/familias/${familiaId}/responsables`, payload);
      useToastStore.getState().success(responsable ? 'Responsable actualizado' : 'Responsable agregado');
      onSaved();
      onClose();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) setErrores(porCampo);
      else useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  const error = (campo: string) => errores[campo] && <p className="mt-1 text-xs text-danger-500">{errores[campo]}</p>;
  const clase = (campo: string) => `${INPUT} ${errores[campo] ? 'border-danger-400' : ''}`;

  return (
    <Modal open onClose={onClose} title={responsable ? 'Editar responsable' : 'Agregar responsable'} maxWidth="max-w-md">
      <form onSubmit={(e) => { e.preventDefault(); guardar(); }} noValidate className="space-y-4">
        <div>
          <label htmlFor="resp-nombre" className={LABEL}>Nombre y apellido <span className="text-danger-500">*</span></label>
          <input id="resp-nombre" type="text" value={form.nombre} maxLength={200} onChange={(e) => cambiar('nombre', e.target.value)}
            placeholder="Ej: Laura Gómez" className={clase('nombre')} autoComplete="off" />
          {error('nombre')}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="resp-telefono" className={LABEL}>Teléfono</label>
            <input id="resp-telefono" type="text" inputMode="numeric" value={form.telefono} maxLength={15}
              onChange={(e) => cambiar('telefono', soloDigitos(e.target.value))} placeholder="Ej: 2236001234" className={clase('telefono')} autoComplete="off" />
            {error('telefono')}
          </div>
          <div>
            <label htmlFor="resp-parentesco" className={LABEL}>Parentesco</label>
            <input id="resp-parentesco" type="text" list="resp-parentescos" value={form.parentesco} maxLength={40}
              onChange={(e) => cambiar('parentesco', e.target.value)} placeholder="Ej: Madre" className={clase('parentesco')} autoComplete="off" />
            <datalist id="resp-parentescos">{PARENTESCOS.map((p) => <option key={p} value={p} />)}</datalist>
          </div>
          <div>
            <label htmlFor="resp-dni" className={LABEL}>DNI</label>
            <input id="resp-dni" type="text" inputMode="numeric" value={form.dni} maxLength={9}
              onChange={(e) => cambiar('dni', soloDigitos(e.target.value))} placeholder="Ej: 28123456" className={clase('dni')} autoComplete="off" />
            {error('dni')}
          </div>
          <div>
            <label htmlFor="resp-email" className={LABEL}>Email</label>
            <input id="resp-email" type="email" value={form.email} maxLength={100} onChange={(e) => cambiar('email', e.target.value)}
              placeholder="Ej: laura@email.com" className={clase('email')} autoComplete="off" />
            {error('email')}
          </div>
        </div>
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" checked={titular} onChange={(e) => setTitular(e.target.checked)}
            disabled={esElPrimero || Boolean(responsable?.es_titular)} className="mt-0.5 w-4 h-4 accent-[var(--color-accent-500)]" />
          <span className="text-sm text-body">
            Es el titular
            <span className="block text-xs text-muted">
              {responsable?.es_titular ? 'Para cambiarlo, marcá como titular a otro responsable.' : 'A quien se llama primero y a nombre de quien sale el recibo.'}
            </span>
          </span>
        </label>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={`${BTN_PRIMARIO} flex-1`}>{guardando ? 'Guardando...' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}
