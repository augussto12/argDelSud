import { useState } from 'react';
import { Plus, Pencil, Ban, RotateCcw, Save } from 'lucide-react';
import api from '../../../shared/api/client';
import Modal from '../../../shared/components/Modal';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { getErrorMessage } from '../../../shared/utils/apiError';
import { BTN_PRIMARIO, BTN_SECUNDARIO, CAMPO, INPUT, LABEL, esRegla, type TipoDescuento } from '../tipos';

interface Props {
  tipos: TipoDescuento[];
  /** Cambiar porcentajes y tipos es de quien administra precios y reglas */
  puedeEditar: boolean;
  onCambio: () => void;
}

const TARJETA = 'bg-card border border-card rounded-xl p-5';
const numero = (texto: string) => parseFloat(texto.replace(',', '.'));
const porcentajeValido = (n: number) => !isNaN(n) && n >= 0 && n <= 100;

const REGLAS: Record<string, { titulo: string; explicacion: string; segundo: string; tercero: string }> = {
  regla_hermano: {
    titulo: 'Hermanos',
    explicacion: 'Cada mes el sistema mira, dentro de la familia, a los socios que pagan alguna actividad. Uno paga completo y los demás tienen este descuento en todas sus actividades.',
    segundo: 'Segundo hermano',
    tercero: 'Del tercero en adelante',
  },
  regla_segunda_actividad: {
    titulo: 'Segunda actividad',
    explicacion: 'Cuando un mismo socio hace dos disciplinas, la más cara se paga completa y la otra tiene este descuento. En 0 % no descuenta nada.',
    segundo: 'Segunda actividad',
    tercero: 'De la tercera en adelante',
  },
};

/** Una regla automática: su porcentaje, la escala opcional y si alcanza a la cuota social. */
function Regla({ tipo, puedeEditar, onCambio }: { tipo: TipoDescuento; puedeEditar: boolean; onCambio: () => void }) {
  const textos = REGLAS[tipo.clase];
  const escalaInicial = tipo.escalas.find(e => e.posicion_desde === 3);
  const [segundo, setSegundo] = useState(String(tipo.porcentaje ?? 0));
  const [tercero, setTercero] = useState(escalaInicial ? String(escalaInicial.porcentaje) : '');
  const [alcanzaSocial, setAlcanzaSocial] = useState(tipo.alcanza_social);
  const [activo, setActivo] = useState(tipo.activo);
  const [guardando, setGuardando] = useState(false);

  const hayCambios = numero(segundo) !== (tipo.porcentaje ?? 0)
    || (tercero.trim() === '' ? Boolean(escalaInicial) : numero(tercero) !== escalaInicial?.porcentaje)
    || alcanzaSocial !== tipo.alcanza_social || activo !== tipo.activo;

  const guardar = async () => {
    const p2 = numero(segundo);
    const p3 = tercero.trim() === '' ? null : numero(tercero);
    if (!porcentajeValido(p2) || (p3 !== null && !porcentajeValido(p3))) {
      useToastStore.getState().error('Los porcentajes van de 0 a 100');
      return;
    }
    setGuardando(true);
    try {
      await api.put(`/descuentos/tipos/${tipo.id}`, {
        porcentaje: p2, alcanza_social: alcanzaSocial, activo,
        escalas: p3 === null ? [] : [{ posicion_desde: 3, porcentaje: p3 }],
      });
      useToastStore.getState().success('Regla guardada', 'Rige para las cuotas que se generen desde ahora. Las ya generadas no cambian.');
      onCambio();
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  return (
    <div className={`${TARJETA} ${activo ? '' : 'opacity-80'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-heading">{textos.titulo} <span className="text-xs font-semibold text-muted">· automático</span></h3>
          <p className="text-sm text-muted mt-0.5">{textos.explicacion}</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold text-body shrink-0 cursor-pointer select-none">
          <input type="checkbox" checked={activo} disabled={!puedeEditar} onChange={e => setActivo(e.target.checked)} className="w-4 h-4 accent-accent-500 cursor-pointer" />
          Activa
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-x-5 gap-y-3 mt-4">
        <label className="text-sm text-body">
          <span className={LABEL}>{textos.segundo}</span>
          <span className="flex items-center gap-1.5">
            <input type="text" inputMode="decimal" value={segundo} disabled={!puedeEditar} onChange={e => setSegundo(e.target.value)} className={`${CAMPO} w-20 text-center disabled:opacity-70`} /> %
          </span>
        </label>
        <label className="text-sm text-body">
          <span className={LABEL}>{textos.tercero}</span>
          <span className="flex items-center gap-1.5">
            <input type="text" inputMode="decimal" value={tercero} disabled={!puedeEditar} onChange={e => setTercero(e.target.value)} className={`${CAMPO} w-20 text-center disabled:opacity-70`} placeholder="igual" /> %
          </span>
        </label>
        {tipo.clase === 'regla_hermano' && (
          <label className="flex items-center gap-2 text-sm text-body cursor-pointer select-none pb-2.5">
            <input type="checkbox" checked={alcanzaSocial} disabled={!puedeEditar} onChange={e => setAlcanzaSocial(e.target.checked)} className="w-4 h-4 accent-accent-500 cursor-pointer" />
            También descuenta la cuota social
          </label>
        )}
        {puedeEditar && (
          <button onClick={guardar} disabled={!hayCambios || guardando} className={`${BTN_PRIMARIO} ml-auto`}><Save className="w-4 h-4" /> {guardando ? 'Guardando...' : 'Guardar'}</button>
        )}
      </div>
    </div>
  );
}

/** Alta o edición de una condición o un tipo de beca. */
function TipoModal({ tipo, onClose, onGuardado }: { tipo: TipoDescuento | null; onClose: () => void; onGuardado: () => void }) {
  const [nombre, setNombre] = useState(tipo?.nombre ?? '');
  const [clase, setClase] = useState<'condicion' | 'beca'>(tipo?.clase === 'beca' ? 'beca' : 'condicion');
  const [porcentaje, setPorcentaje] = useState(tipo?.porcentaje != null ? String(tipo.porcentaje) : '');
  const [alcanzaSocial, setAlcanzaSocial] = useState(tipo?.alcanza_social ?? false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    const p = numero(porcentaje);
    if (nombre.trim().length < 2) { setError('Ponele un nombre'); return; }
    if (clase === 'condicion' && !porcentajeValido(p)) { setError('El porcentaje va de 0 a 100'); return; }
    setGuardando(true);
    try {
      const cuerpo = { nombre: nombre.trim(), alcanza_social: alcanzaSocial, ...(clase === 'condicion' ? { porcentaje: p } : {}) };
      if (tipo) await api.put(`/descuentos/tipos/${tipo.id}`, cuerpo);
      else await api.post('/descuentos/tipos', { ...cuerpo, clase });
      useToastStore.getState().success(tipo ? 'Tipo actualizado' : 'Tipo creado');
      onGuardado();
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudo guardar'));
    } finally { setGuardando(false); }
  };

  return (
    <Modal open onClose={onClose} title={tipo ? `Editar · ${tipo.nombre}` : 'Nuevo tipo de descuento'} maxWidth="max-w-md">
      <form onSubmit={e => { e.preventDefault(); guardar(); }}>
        <div className="space-y-4">
          <div>
            <label htmlFor="tipo-nombre" className={LABEL}>Nombre</label>
            <input id="tipo-nombre" type="text" value={nombre} maxLength={80} onChange={e => { setNombre(e.target.value); setError(''); }} className={INPUT} placeholder="Ej: Convenio con la escuela" />
          </div>
          {!tipo && (
            <div className="space-y-2">
              <span className={LABEL}>Cómo funciona</span>
              <label className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer ${clase === 'condicion' ? 'border-accent-400' : 'border-card hover-surface'}`}>
                <input type="radio" name="clase" checked={clase === 'condicion'} onChange={() => setClase('condicion')} className="mt-0.5 w-4 h-4 accent-accent-500" />
                <span className="text-sm text-body"><span className="font-semibold">Siempre el mismo porcentaje</span><span className="block text-xs text-muted">Se le asigna a una familia o a un socio. Si después cambia el porcentaje, cambia para todos.</span></span>
              </label>
              <label className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer ${clase === 'beca' ? 'border-accent-400' : 'border-card hover-surface'}`}>
                <input type="radio" name="clase" checked={clase === 'beca'} onChange={() => setClase('beca')} className="mt-0.5 w-4 h-4 accent-accent-500" />
                <span className="text-sm text-body"><span className="font-semibold">El porcentaje se decide cada vez</span><span className="block text-xs text-muted">Como una beca: quien la otorga escribe el porcentaje o un monto fijo, con su motivo.</span></span>
              </label>
            </div>
          )}
          {clase === 'condicion' && (
            <label className="block text-sm text-body">
              <span className={LABEL}>Descuento</span>
              <span className="flex items-center gap-1.5">
                <input type="text" inputMode="decimal" value={porcentaje} onChange={e => { setPorcentaje(e.target.value); setError(''); }} className={`${CAMPO} w-24 text-center`} placeholder="50" /> %
              </span>
            </label>
          )}
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input type="checkbox" checked={alcanzaSocial} onChange={e => setAlcanzaSocial(e.target.checked)} className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer" />
            <span className="text-sm text-body"><span className="font-semibold">También descuenta la cuota social</span><span className="block text-xs text-muted">Si no, vale solo para la cuota de la actividad.</span></span>
          </label>
          {error && <p className="text-xs text-danger-500">{error}</p>}
        </div>
        <div className="flex gap-3 mt-7 justify-end">
          <button type="button" onClick={onClose} className={BTN_SECUNDARIO}>Cancelar</button>
          <button type="submit" disabled={guardando} className={BTN_PRIMARIO}>{guardando ? 'Guardando...' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function TiposTab({ tipos, puedeEditar, onCambio }: Props) {
  const [editando, setEditando] = useState<TipoDescuento | 'nuevo' | null>(null);
  const reglas = tipos.filter(t => esRegla(t.clase));
  const asignables = tipos.filter(t => !esRegla(t.clase));

  const cambiarEstado = async (t: TipoDescuento) => {
    try {
      await api.put(`/descuentos/tipos/${t.id}`, { activo: !t.activo });
      useToastStore.getState().success(t.activo ? 'Tipo dado de baja' : 'Tipo reactivado',
        t.activo && t.asignados > 0 ? 'Los que ya estaban asignados dejan de descontar desde las próximas cuotas.' : undefined);
      onCambio();
    } catch (err) {
      useToastStore.getState().error('No se pudo cambiar', getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4 max-w-3xl">
      {!puedeEditar && <p className="text-sm text-muted">Estos valores los cambia quien administra los precios y las reglas.</p>}

      {/* key: si otro cambio recarga la lista, la tarjeta toma los valores guardados */}
      {reglas.map(t => <Regla key={`${t.id}-${t.porcentaje}-${t.activo}-${t.alcanza_social}-${JSON.stringify(t.escalas)}`} tipo={t} puedeEditar={puedeEditar} onCambio={onCambio} />)}

      <div className={TARJETA}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-heading">Los que se asignan</h3>
            <p className="text-sm text-muted mt-0.5">Una persona los otorga desde «Asignados», eligiendo de esta lista. Al cobrar nadie escribe un porcentaje.</p>
          </div>
          {puedeEditar && <button onClick={() => setEditando('nuevo')} className={`${BTN_SECUNDARIO} shrink-0`}><Plus className="w-4 h-4" /> Nuevo tipo</button>}
        </div>
        <div className="mt-3 border border-card rounded-xl">
          {asignables.map(t => (
            <div key={t.id} className={`flex items-center gap-3 px-3.5 py-2.5 border-b border-card last:border-b-0 ${t.activo ? '' : 'opacity-60'}`}>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-heading truncate">{t.nombre}{!t.activo && <span className="font-normal text-xs text-muted"> · dado de baja</span>}</p>
                <p className="text-xs text-muted truncate">
                  {t.clase === 'beca' ? 'El porcentaje se escribe al otorgarla' : `${t.porcentaje ?? 0} % de descuento`}
                  {t.alcanza_social ? ' · también la cuota social' : ''}
                  {' · '}{t.asignados === 1 ? '1 asignado' : `${t.asignados} asignados`}
                </p>
              </div>
              {t.clase === 'condicion' && t.porcentaje === 0 && t.activo && <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warning-100 text-warning-700">Falta el porcentaje</span>}
              {puedeEditar && (
                <>
                  {t.activo && <button onClick={() => setEditando(t)} className="tap-target rounded-lg hover-surface cursor-pointer" title="Editar" aria-label={`Editar ${t.nombre}`}><Pencil className="w-4 h-4 text-accent-400" /></button>}
                  <button onClick={() => cambiarEstado(t)} className="tap-target rounded-lg hover-surface cursor-pointer" title={t.activo ? 'Dar de baja' : 'Reactivar'} aria-label={`${t.activo ? 'Dar de baja' : 'Reactivar'} ${t.nombre}`}>
                    {t.activo ? <Ban className="w-4 h-4 text-danger-400" /> : <RotateCcw className="w-4 h-4 text-success-500" />}
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {editando && <TipoModal tipo={editando === 'nuevo' ? null : editando} onClose={() => setEditando(null)} onGuardado={onCambio} />}
    </div>
  );
}
