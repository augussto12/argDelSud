import { useState } from 'react';
import { Plus, Pencil, Check, X, Ban, RotateCcw } from 'lucide-react';
import Modal from '../../../shared/components/Modal';
import api from '../../../shared/api/client';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { getErrorMessage } from '../../../shared/utils/apiError';
import type { Disciplina, Estructura, Sede } from '../types';

interface Props {
  estructura: Estructura;
  onClose: () => void;
  /** Se llama después de cada cambio, para volver a leer la estructura */
  onCambio: () => void;
}

const CAMPO = 'py-2 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium';
const INPUT = `w-full ${CAMPO}`;
const LABEL = 'block text-[11px] font-bold text-muted uppercase tracking-wider mb-1';
const BTN = 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-lg transition-colors cursor-pointer text-sm disabled:opacity-50 shrink-0';
const ICONO = 'p-1.5 rounded-lg hover-surface transition-colors cursor-pointer disabled:opacity-40';

/** Un nombre que se edita en el lugar: lápiz → campo → tilde. */
function NombreEditable({ valor, onGuardar, className = '' }: { valor: string; onGuardar: (nuevo: string) => Promise<boolean>; className?: string }) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(valor);

  const guardar = async () => {
    const limpio = texto.trim();
    if (!limpio || limpio === valor) { setEditando(false); setTexto(valor); return; }
    if (await onGuardar(limpio)) setEditando(false);
  };

  if (!editando) {
    return (
      <span className={`inline-flex items-center gap-1 min-w-0 ${className}`}>
        <span className="truncate">{valor}</span>
        <button type="button" onClick={() => { setTexto(valor); setEditando(true); }} className={ICONO} title="Cambiar el nombre" aria-label={`Cambiar el nombre de ${valor}`}>
          <Pencil className="w-3.5 h-3.5 text-muted" />
        </button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 min-w-0 flex-1">
      <input autoFocus value={texto} maxLength={80} onChange={e => setTexto(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); guardar(); } if (e.key === 'Escape') { e.stopPropagation(); setEditando(false); } }}
        className={`${INPUT} py-1.5`} aria-label="Nombre" />
      <button type="button" onClick={guardar} className={ICONO} title="Guardar" aria-label="Guardar"><Check className="w-4 h-4 text-success-500" /></button>
      <button type="button" onClick={() => setEditando(false)} className={ICONO} title="Cancelar" aria-label="Cancelar"><X className="w-4 h-4 text-muted" /></button>
    </span>
  );
}

export default function EstructuraModal({ estructura, onClose, onCambio }: Props) {
  const [nuevaDisciplina, setNuevaDisciplina] = useState('');
  const [nivelesNuevos, setNivelesNuevos] = useState('');
  const [nuevaSede, setNuevaSede] = useState('');
  const [nuevoNivel, setNuevoNivel] = useState<Record<number, string>>({});
  const [guardando, setGuardando] = useState(false);

  /** Hace el pedido y avisa si salió mal. Devuelve true si se guardó. */
  const pedir = async (accion: () => Promise<unknown>, ok?: string): Promise<boolean> => {
    setGuardando(true);
    try {
      await accion();
      if (ok) useToastStore.getState().success(ok);
      onCambio();
      return true;
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'No se pudo guardar'));
      return false;
    } finally { setGuardando(false); }
  };

  const crearDisciplina = async () => {
    const nombre = nuevaDisciplina.trim();
    if (nombre.length < 2) return;
    const niveles = nivelesNuevos.split(',').map(n => n.trim()).filter(Boolean);
    if (await pedir(() => api.post('/actividades/disciplinas', { nombre, niveles }), 'Disciplina creada')) {
      setNuevaDisciplina('');
      setNivelesNuevos('');
    }
  };

  const agregarNivel = async (d: Disciplina) => {
    const nombre = (nuevoNivel[d.id] ?? '').trim();
    if (!nombre) return;
    if (await pedir(() => api.post(`/actividades/disciplinas/${d.id}/niveles`, { nombre }))) setNuevoNivel({ ...nuevoNivel, [d.id]: '' });
  };

  const crearSede = async () => {
    const nombre = nuevaSede.trim();
    if (nombre.length < 2) return;
    if (await pedir(() => api.post('/actividades/sedes', { nombre }), 'Sede creada')) setNuevaSede('');
  };

  const editarDisciplina = (d: Disciplina, datos: Record<string, unknown>, ok?: string) => pedir(() => api.put(`/actividades/disciplinas/${d.id}`, datos), ok);
  const editarSede = (s: Sede, datos: Record<string, unknown>, ok?: string) => pedir(() => api.put(`/actividades/sedes/${s.id}`, datos), ok);

  return (
    <Modal open onClose={onClose} title="Disciplinas y sedes" maxWidth="max-w-2xl">
      <p className="text-sm text-muted -mt-3 mb-5">
        La disciplina es el deporte o la actividad. Los niveles son opcionales (Liga, Preliga, Academia). Los grupos se crean aparte y se ordenan con estos datos.
      </p>

      {/* ─── Disciplinas ─── */}
      <h3 className="text-sm font-bold text-heading mb-2">Disciplinas</h3>
      <div className="space-y-3">
        {estructura.disciplinas.length === 0 && <p className="text-sm text-muted">Todavía no hay ninguna. Cargá la primera acá abajo.</p>}
        {estructura.disciplinas.map(d => (
          <div key={d.id} className={`border border-card rounded-xl p-3.5 ${d.activo ? '' : 'opacity-70'}`}>
            <div className="flex items-center gap-2">
              <NombreEditable valor={d.nombre} className="font-bold text-heading flex-1" onGuardar={nombre => editarDisciplina(d, { nombre })} />
              <span className="text-xs text-muted shrink-0">{d.grupos === 1 ? '1 grupo' : `${d.grupos} grupos`}</span>
              {d.activo ? (
                <button type="button" disabled={guardando} onClick={() => editarDisciplina(d, { activo: false }, 'Disciplina dada de baja')} className={ICONO} title="Dar de baja" aria-label={`Dar de baja ${d.nombre}`}>
                  <Ban className="w-4 h-4 text-danger-400" />
                </button>
              ) : (
                <button type="button" disabled={guardando} onClick={() => editarDisciplina(d, { activo: true }, 'Disciplina reactivada')} className={ICONO} title="Reactivar" aria-label={`Reactivar ${d.nombre}`}>
                  <RotateCcw className="w-4 h-4 text-success-500" />
                </button>
              )}
            </div>

            {d.activo && (
              <>
                <div className="mt-2.5">
                  <span className={LABEL}>Niveles</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {d.niveles.filter(n => n.activo).map(n => (
                      <span key={n.id} className="chip inline-flex items-center gap-0.5 pl-2.5 pr-1 py-0.5 rounded-lg text-xs">
                        <NombreEditable valor={n.nombre} onGuardar={nombre => pedir(() => api.put(`/actividades/niveles/${n.id}`, { nombre }))} />
                        <button type="button" disabled={guardando} onClick={() => pedir(() => api.put(`/actividades/niveles/${n.id}`, { activo: false }))}
                          className={ICONO} title="Dar de baja el nivel" aria-label={`Dar de baja el nivel ${n.nombre}`}>
                          <X className="w-3.5 h-3.5 text-danger-400" />
                        </button>
                      </span>
                    ))}
                    {d.niveles.filter(n => n.activo).length === 0 && <span className="text-xs text-muted">Sin niveles.</span>}
                    <span className="inline-flex items-center gap-1">
                      <input value={nuevoNivel[d.id] ?? ''} maxLength={60} placeholder="Agregar nivel"
                        onChange={e => setNuevoNivel({ ...nuevoNivel, [d.id]: e.target.value })}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); agregarNivel(d); } }}
                        className={`${CAMPO} py-1 w-36`} aria-label={`Nuevo nivel de ${d.nombre}`} />
                      <button type="button" disabled={guardando || !(nuevoNivel[d.id] ?? '').trim()} onClick={() => agregarNivel(d)} className={ICONO} title="Agregar nivel" aria-label="Agregar nivel">
                        <Plus className="w-4 h-4 text-accent-500" />
                      </button>
                    </span>
                  </div>
                </div>

                {estructura.cuentas.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                    <div>
                      <label htmlFor={`cuenta-${d.id}`} className={LABEL}>Sus cuotas entran a la cuenta</label>
                      <select id={`cuenta-${d.id}`} value={d.cuenta_id ?? ''} disabled={guardando}
                        onChange={e => editarDisciplina(d, { cuenta_id: e.target.value ? Number(e.target.value) : null })}
                        className={`${INPUT} cursor-pointer`}>
                        <option value="">Cuotas (la general)</option>
                        {estructura.cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`centro-${d.id}`} className={LABEL}>Centro de tesorería</label>
                      <select id={`centro-${d.id}`} value={d.centro_id ?? ''} disabled={guardando}
                        onChange={e => editarDisciplina(d, { centro_id: e.target.value ? Number(e.target.value) : null })}
                        className={`${INPUT} cursor-pointer`}>
                        <option value="">Ninguno</option>
                        {estructura.centros.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                      </select>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={e => { e.preventDefault(); crearDisciplina(); }} className="mt-3 bg-surface rounded-xl p-3.5">
        <span className={LABEL}>Nueva disciplina</span>
        <div className="flex flex-col sm:flex-row gap-2">
          <input value={nuevaDisciplina} maxLength={80} onChange={e => setNuevaDisciplina(e.target.value)} placeholder="Fútbol, Boxeo…" className={INPUT} aria-label="Nombre de la disciplina" />
          <input value={nivelesNuevos} onChange={e => setNivelesNuevos(e.target.value)} placeholder="Niveles, separados por coma (opcional)" className={INPUT} aria-label="Niveles" />
          <button type="submit" disabled={guardando || nuevaDisciplina.trim().length < 2} className={BTN}><Plus className="w-4 h-4" /> Agregar</button>
        </div>
      </form>

      {/* ─── Sedes ─── */}
      <h3 className="text-sm font-bold text-heading mt-7 mb-2">Sedes</h3>
      <div className="space-y-1.5">
        {estructura.sedes.length === 0 && <p className="text-sm text-muted">Todavía no hay ninguna.</p>}
        {estructura.sedes.map(s => (
          <div key={s.id} className={`flex items-center gap-2 border border-card rounded-xl px-3.5 py-2 ${s.activo ? '' : 'opacity-70'}`}>
            <NombreEditable valor={s.nombre} className="font-semibold text-heading text-sm flex-1" onGuardar={nombre => editarSede(s, { nombre })} />
            <span className="text-xs text-muted shrink-0">{s.grupos === 1 ? '1 grupo' : `${s.grupos} grupos`}</span>
            {s.activo ? (
              <button type="button" disabled={guardando} onClick={() => editarSede(s, { activo: false }, 'Sede dada de baja')} className={ICONO} title="Dar de baja" aria-label={`Dar de baja ${s.nombre}`}>
                <Ban className="w-4 h-4 text-danger-400" />
              </button>
            ) : (
              <button type="button" disabled={guardando} onClick={() => editarSede(s, { activo: true }, 'Sede reactivada')} className={ICONO} title="Reactivar" aria-label={`Reactivar ${s.nombre}`}>
                <RotateCcw className="w-4 h-4 text-success-500" />
              </button>
            )}
          </div>
        ))}
      </div>
      <form onSubmit={e => { e.preventDefault(); crearSede(); }} className="mt-3 flex gap-2">
        <input value={nuevaSede} maxLength={80} onChange={e => setNuevaSede(e.target.value)} placeholder="Nueva sede" className={INPUT} aria-label="Nombre de la sede" />
        <button type="submit" disabled={guardando || nuevaSede.trim().length < 2} className={BTN}><Plus className="w-4 h-4" /> Agregar</button>
      </form>

      <div className="flex justify-end mt-7">
        <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">Listo</button>
      </div>
    </Modal>
  );
}
