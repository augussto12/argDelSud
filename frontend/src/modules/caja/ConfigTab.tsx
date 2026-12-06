import { useState } from 'react';
import { Plus, Pencil, Ban, RotateCcw, Lock } from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fechaParaInput, fmtFecha, fmtMoney, hoyISO } from '../../shared/utils/format';
import { BTN_PRIMARIO, BTN_SECUNDARIO, INPUT, LABEL, TIPO_CAJA, type Caja, type Config, type Cuenta } from './tipos';

/**
 * Cuentas, cajas, centros y a qué caja va cada medio de cobro.
 * Nada se borra: lo que no se usa más se da de baja y se puede reactivar.
 */

const avisar = (ok: string) => useToastStore.getState().success(ok);
const fallo = (err: unknown) => useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));

const BOTON_ICONO = 'tap-target rounded-lg hover-surface transition-colors cursor-pointer';

export default function ConfigTab({ config, onCambio }: { config: Config; onCambio: () => void }) {
  const [editandoCaja, setEditandoCaja] = useState<Caja | 'nueva' | null>(null);
  const [renombrando, setRenombrando] = useState<{ ruta: string; nombre: string; titulo: string } | null>(null);

  /** Guarda un cambio y refresca. `confirmar` se usa para las bajas. */
  const guardar = async (accion: () => Promise<unknown>, ok: string, confirmar?: string) => {
    if (confirmar) {
      const sigue = await showConfirm({ title: 'Dar de baja', message: confirmar, confirmText: 'Dar de baja', variant: 'danger' });
      if (!sigue) return;
    }
    try {
      await accion();
      avisar(ok);
      onCambio();
    } catch (err) {
      fallo(err);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Cuentas titulo="Cuentas de ingreso" tipo="ingreso" cuentas={config.cuentas} guardar={guardar} renombrar={setRenombrando} />
        <Cuentas titulo="Cuentas de egreso" tipo="egreso" cuentas={config.cuentas} guardar={guardar} renombrar={setRenombrando} />
      </div>

      {/* ── Cajas ── */}
      <div className="bg-card border border-card rounded-xl">
        <div className="flex items-center px-4 py-3 border-b border-card">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Cajas</p>
            <p className="text-xs text-muted mt-0.5">Dónde está la plata. El saldo se cuenta desde la fecha del saldo inicial.</p>
          </div>
          <button onClick={() => setEditandoCaja('nueva')} className={`${BTN_SECUNDARIO} ml-auto`}><Plus size={15} /> Caja</button>
        </div>
        {config.cajas.map((c) => (
          <div key={c.id} className={`flex items-center gap-3 px-4 py-3 border-b border-card last:border-b-0 ${c.activo ? '' : 'opacity-60'}`}>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-heading truncate">{c.nombre}{!c.activo && <span className="ml-2 chip px-2 py-0.5 rounded-full text-[10px] font-semibold">Baja</span>}</p>
              <p className="text-xs text-muted">{TIPO_CAJA[c.tipo]} · saldo inicial {fmtMoney(c.saldo_inicial)} al {fmtFecha(c.fecha_saldo_inicial)}</p>
            </div>
            <span className="text-sm font-bold text-heading">{fmtMoney(c.saldo)}</span>
            <button onClick={() => setEditandoCaja(c)} className={BOTON_ICONO} title="Editar" aria-label="Editar caja"><Pencil className="w-4 h-4 text-accent-400" /></button>
            {c.activo ? (
              <button onClick={() => guardar(() => api.put(`/tesoreria/cajas/${c.id}`, { activo: false }), 'Caja dada de baja', `¿Dar de baja la caja "${c.nombre}"? Sus movimientos quedan. La podés reactivar cuando quieras.`)}
                className={BOTON_ICONO} title="Dar de baja" aria-label="Dar de baja"><Ban className="w-4 h-4 text-danger-400" /></button>
            ) : (
              <button onClick={() => guardar(() => api.put(`/tesoreria/cajas/${c.id}`, { activo: true }), 'Caja reactivada')}
                className={BOTON_ICONO} title="Reactivar" aria-label="Reactivar"><RotateCcw className="w-4 h-4 text-success-600" /></button>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* ── Centros ── */}
        <div className="bg-card border border-card rounded-xl">
          <div className="px-4 py-3 border-b border-card">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Centros</p>
            <p className="text-xs text-muted mt-0.5">A qué actividad o área corresponde un movimiento: fútbol, combi, indumentaria. Sirve para ver si cada una deja resultado.</p>
          </div>
          {config.centros.map((c) => (
            <div key={c.id} className={`flex items-center gap-2 px-4 py-2.5 border-b border-card ${c.activo ? '' : 'opacity-60'}`}>
              <span className="flex-1 text-sm font-medium text-heading truncate">{c.nombre}</span>
              <button onClick={() => setRenombrando({ ruta: `/tesoreria/centros/${c.id}`, nombre: c.nombre, titulo: 'Cambiar el nombre del centro' })} className={BOTON_ICONO} title="Cambiar nombre" aria-label="Cambiar nombre"><Pencil className="w-4 h-4 text-accent-400" /></button>
              {c.activo ? (
                <button onClick={() => guardar(() => api.put(`/tesoreria/centros/${c.id}`, { activo: false }), 'Centro dado de baja', `¿Dar de baja el centro "${c.nombre}"? Lo ya cargado queda.`)} className={BOTON_ICONO} title="Dar de baja" aria-label="Dar de baja"><Ban className="w-4 h-4 text-danger-400" /></button>
              ) : (
                <button onClick={() => guardar(() => api.put(`/tesoreria/centros/${c.id}`, { activo: true }), 'Centro reactivado')} className={BOTON_ICONO} title="Reactivar" aria-label="Reactivar"><RotateCcw className="w-4 h-4 text-success-600" /></button>
              )}
            </div>
          ))}
          <Agregar placeholder="Nuevo centro" onAgregar={(nombre) => guardar(() => api.post('/tesoreria/centros', { nombre }), 'Centro creado')} />
        </div>

        {/* ── Medios de cobro ── */}
        <div className="bg-card border border-card rounded-xl">
          <div className="px-4 py-3 border-b border-card">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Cobros de cuotas</p>
            <p className="text-xs text-muted mt-0.5">A qué caja entra lo que se cobra con cada medio, y cuáles tiene que verificar tesorería contra el banco.</p>
          </div>
          {config.medios.map((m) => (
            <div key={m.clave} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 border-b border-card last:border-b-0">
              <span className="flex-1 min-w-[110px] text-sm font-medium text-heading">{m.nombre}</span>
              <label className="flex items-center gap-1.5 text-xs text-muted cursor-pointer whitespace-nowrap"
                title="Los cobros con este medio quedan «a verificar» hasta que tesorería los confirma contra el banco">
                <input type="checkbox" className="w-4 h-4 accent-accent-500" checked={m.requiere_verificacion}
                  onChange={(e) => guardar(() => api.put(`/tesoreria/medios/${m.clave}`, { requiere_verificacion: e.target.checked }), 'Listo')} />
                Se verifica
              </label>
              <span className="text-xs text-muted">va a</span>
              <select className={`${INPUT} w-44`} value={m.caja_id} aria-label={`Caja para ${m.nombre}`}
                onChange={(e) => guardar(() => api.put(`/tesoreria/medios/${m.clave}`, { caja_id: Number(e.target.value) }), 'Listo')}>
                {config.cajas.filter((c) => c.activo || c.id === m.caja_id).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </div>
          ))}
        </div>
      </div>

      {editandoCaja && <CajaModal caja={editandoCaja === 'nueva' ? null : editandoCaja} onClose={() => setEditandoCaja(null)} onGuardado={() => { setEditandoCaja(null); onCambio(); }} />}
      {renombrando && <NombreModal {...renombrando} onClose={() => setRenombrando(null)} onGuardado={() => { setRenombrando(null); onCambio(); }} />}
    </div>
  );
}

/* ─── Plan de cuentas (dos niveles) ─── */

type Guardar = (accion: () => Promise<unknown>, ok: string, confirmar?: string) => Promise<void>;

function Cuentas({ titulo, tipo, cuentas, guardar, renombrar }: {
  titulo: string; tipo: 'ingreso' | 'egreso'; cuentas: Cuenta[]; guardar: Guardar;
  renombrar: (r: { ruta: string; nombre: string; titulo: string }) => void;
}) {
  const [padre, setPadre] = useState('');
  const delTipo = cuentas.filter((c) => c.tipo === tipo);
  const madres = delTipo.filter((c) => !c.padre_id);

  const fila = (c: Cuenta, hija: boolean) => (
    <div key={c.id} className={`flex items-center gap-2 px-4 py-2.5 border-b border-card ${c.activo ? '' : 'opacity-60'} ${hija ? 'pl-9' : ''}`}>
      <span className={`flex-1 text-sm truncate ${hija ? 'text-body' : 'font-semibold text-heading'}`}>
        {c.nombre}
        {c.clave && <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-semibold text-muted align-middle" title="La usa el sistema para los cobros de cuotas"><Lock size={10} /> cobros de cuotas</span>}
        {!c.activo && <span className="ml-2 chip px-2 py-0.5 rounded-full text-[10px] font-semibold">Baja</span>}
      </span>
      <button onClick={() => renombrar({ ruta: `/tesoreria/cuentas/${c.id}`, nombre: c.nombre, titulo: 'Cambiar el nombre de la cuenta' })} className={BOTON_ICONO} title="Cambiar nombre" aria-label="Cambiar nombre"><Pencil className="w-4 h-4 text-accent-400" /></button>
      {c.clave ? <span className="w-9" /> : c.activo ? (
        <button onClick={() => guardar(() => api.put(`/tesoreria/cuentas/${c.id}`, { activo: false }), 'Cuenta dada de baja', `¿Dar de baja la cuenta "${c.nombre}"? Lo ya cargado queda y sigue saliendo en los reportes.`)} className={BOTON_ICONO} title="Dar de baja" aria-label="Dar de baja"><Ban className="w-4 h-4 text-danger-400" /></button>
      ) : (
        <button onClick={() => guardar(() => api.put(`/tesoreria/cuentas/${c.id}`, { activo: true }), 'Cuenta reactivada')} className={BOTON_ICONO} title="Reactivar" aria-label="Reactivar"><RotateCcw className="w-4 h-4 text-success-600" /></button>
      )}
    </div>
  );

  return (
    <div className="bg-card border border-card rounded-xl">
      <p className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted border-b border-card">{titulo}</p>
      {madres.map((m) => [fila(m, false), ...delTipo.filter((c) => c.padre_id === m.id).map((h) => fila(h, true))])}
      <Agregar placeholder="Nueva cuenta" onAgregar={(nombre) => guardar(() => api.post('/tesoreria/cuentas', { nombre, tipo, ...(padre ? { padre_id: Number(padre) } : {}) }), 'Cuenta creada')}>
        <select className={`${INPUT} sm:w-44`} value={padre} onChange={(e) => setPadre(e.target.value)} aria-label="Cuelga de">
          <option value="">Cuenta principal</option>
          {madres.filter((m) => m.activo).map((m) => <option key={m.id} value={m.id}>Dentro de {m.nombre}</option>)}
        </select>
      </Agregar>
    </div>
  );
}

/** Renglón para agregar algo con solo escribir el nombre. */
function Agregar({ placeholder, onAgregar, children }: { placeholder: string; onAgregar: (nombre: string) => Promise<void>; children?: React.ReactNode }) {
  const [nombre, setNombre] = useState('');
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nombre.trim().length < 2) return;
    await onAgregar(nombre.trim());
    setNombre('');
  };
  return (
    <form onSubmit={enviar} className="flex flex-col sm:flex-row gap-2 p-3">
      <input className={INPUT} placeholder={placeholder} maxLength={80} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      {children}
      <button type="submit" className={BTN_SECUNDARIO} disabled={nombre.trim().length < 2}><Plus size={15} /> Agregar</button>
    </form>
  );
}

function NombreModal({ ruta, nombre, titulo, onClose, onGuardado }: { ruta: string; nombre: string; titulo: string; onClose: () => void; onGuardado: () => void }) {
  const [valor, setValor] = useState(nombre);
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (valor.trim().length < 2) return;
    try {
      await api.put(ruta, { nombre: valor.trim() });
      avisar('Nombre cambiado');
      onGuardado();
    } catch (err) {
      fallo(err);
    }
  };
  return (
    <Modal open onClose={onClose} title={titulo} maxWidth="max-w-md">
      <form onSubmit={guardar} className="space-y-4">
        <div>
          <label className={LABEL}>Nombre</label>
          <input className={INPUT} autoFocus maxLength={80} value={valor} onChange={(e) => setValor(e.target.value)} />
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" className={`${BTN_PRIMARIO} flex-1`}>Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function CajaModal({ caja, onClose, onGuardado }: { caja: Caja | null; onClose: () => void; onGuardado: () => void }) {
  const [nombre, setNombre] = useState(caja?.nombre ?? '');
  const [tipo, setTipo] = useState<Caja['tipo']>(caja?.tipo ?? 'efectivo');
  const [saldo, setSaldo] = useState(caja ? String(Number(caja.saldo_inicial)) : '0');
  const [fecha, setFecha] = useState(caja ? fechaParaInput(caja.fecha_saldo_inicial) : hoyISO());
  const [guardando, setGuardando] = useState(false);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nombre.trim().length < 2) { useToastStore.getState().warning('Falta el nombre de la caja'); return; }
    const cuerpo = { nombre: nombre.trim(), tipo, saldo_inicial: Number(saldo.replace(',', '.')) || 0, fecha_saldo_inicial: fecha };
    setGuardando(true);
    try {
      if (caja) await api.put(`/tesoreria/cajas/${caja.id}`, cuerpo);
      else await api.post('/tesoreria/cajas', cuerpo);
      avisar(caja ? 'Caja actualizada' : 'Caja creada');
      onGuardado();
    } catch (err) {
      fallo(err);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={caja ? 'Editar caja' : 'Nueva caja'} maxWidth="max-w-md">
      <form onSubmit={guardar} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL}>Nombre</label>
            <input className={INPUT} autoFocus maxLength={60} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Banco Provincia" />
          </div>
          <div>
            <label className={LABEL}>Tipo</label>
            <select className={INPUT} value={tipo} onChange={(e) => setTipo(e.target.value as Caja['tipo'])}>
              {(Object.keys(TIPO_CAJA) as Caja['tipo'][]).map((t) => <option key={t} value={t}>{TIPO_CAJA[t]}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL}>Saldo inicial</label>
            <input className={INPUT} inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value.replace(/[^0-9.,-]/g, ''))} />
          </div>
          <div>
            <label className={LABEL}>Al día</label>
            <input type="date" className={INPUT} value={fecha} max={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted">Poné cuánta plata había en la caja ese día. El saldo se calcula desde ahí con todo lo que entra y sale.</p>
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={`${BTN_PRIMARIO} flex-1`}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}
