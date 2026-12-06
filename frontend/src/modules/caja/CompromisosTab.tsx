import { useEffect, useState } from 'react';
import { CalendarClock, Pencil, Plus, Repeat, Trash2 } from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage, getFieldErrors } from '../../shared/utils/apiError';
import { fechaParaInput, fmtFecha, fmtMoney, hoyISO } from '../../shared/utils/format';
import {
  BTN_PRIMARIO, BTN_SECUNDARIO, INPUT, LABEL, cuentasEnOrden, nombreDeMes, primerDiaAbierto,
  type Compromiso, type Compromisos, type Config,
} from './tipos';

/**
 * A pagar: lo que el club sabe que tiene que pagar (alquiler, profesores, servicios).
 * «Pagar» carga el egreso en tesorería; uno mensual pasa solo al mes siguiente.
 */

const DIA_MS = 24 * 60 * 60 * 1000;

/** Cómo se lee el vencimiento de un compromiso respecto de hoy. */
function textoDeVencimiento(c: Compromiso, hoy: string): { texto: string; clase: string } {
  const dias = Math.round((new Date(`${c.vencimiento.slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${hoy}T00:00:00Z`).getTime()) / DIA_MS);
  if (dias < 0) return { texto: `Venció hace ${dias === -1 ? '1 día' : `${-dias} días`}`, clase: 'text-danger-500' };
  if (dias === 0) return { texto: 'Vence hoy', clase: 'text-warning-600' };
  if (dias === 1) return { texto: 'Vence mañana', clase: 'text-warning-600' };
  if (c.tramo === 'semana') return { texto: `Vence en ${dias} días`, clase: 'text-warning-600' };
  return { texto: `Vence el ${fmtFecha(c.vencimiento)}`, clase: 'text-muted' };
}

export default function CompromisosTab({ config, version, onCambio }: { config: Config; version: number; onCambio: () => void }) {
  const puedeCargar = usePuede('tesoreria.cargar');
  const [datos, setDatos] = useState<Compromisos | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<Compromiso | 'nuevo' | null>(null);
  const [pagando, setPagando] = useState<Compromiso | null>(null);

  useEffect(() => {
    api.get('/tesoreria/compromisos')
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudieron cargar los compromisos')));
  }, [version]);

  if (error) return <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>;
  if (!datos) return <Spinner text="Cargando lo que hay que pagar..." />;

  const hecho = () => { setEditando(null); setPagando(null); onCambio(); };

  const darDeBaja = async (c: Compromiso) => {
    const ok = await showConfirm({
      title: 'Dar de baja el compromiso',
      message: `"${c.concepto}" deja de figurar entre lo que hay que pagar. Lo que ya se pagó queda en tesorería.`,
      confirmText: 'Dar de baja', variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.put(`/tesoreria/compromisos/${c.id}`, { activo: false });
      useToastStore.getState().success('Compromiso dado de baja');
      onCambio();
    } catch (err) {
      useToastStore.getState().error('No se pudo dar de baja', getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {([
          ['Ya vencido', datos.totales.vencido, Number(datos.totales.vencido) > 0 ? 'text-danger-500' : 'text-heading'],
          ['Hasta dentro de 7 días', datos.totales.semana, 'text-heading'],
          ['Hasta dentro de 30 días', datos.totales.mes, 'text-heading'],
        ] as const).map(([titulo, total, clase]) => (
          <div key={titulo} className="bg-card border border-card rounded-xl p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">{titulo}</p>
            <p className={`text-xl font-bold tabular-nums mt-1 ${clase}`}>{fmtMoney(total)}</p>
          </div>
        ))}
      </div>

      <section className="bg-card border border-card rounded-xl">
        <div className="px-4 py-3 border-b border-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-heading">Lo que hay que pagar</h2>
            <p className="text-xs text-muted mt-0.5">Al pagarlo queda cargado el egreso. Uno mensual pasa solo al mes siguiente.</p>
          </div>
          {puedeCargar && (
            <button type="button" onClick={() => setEditando('nuevo')} className={BTN_SECUNDARIO}><Plus size={15} /> Nuevo compromiso</button>
          )}
        </div>

        {datos.pendientes.length === 0 ? (
          <div className="p-8 text-center">
            <CalendarClock className="w-10 h-10 text-secondary-300 mx-auto mb-2" />
            <p className="text-sm text-muted">No hay nada cargado para pagar.</p>
            <p className="text-xs text-muted mt-1">Cargá el alquiler, los servicios o los sueldos para ver cuánta plata va a hacer falta.</p>
          </div>
        ) : datos.pendientes.map((c) => {
          const vence = textoDeVencimiento(c, datos.hoy);
          return (
            <div key={c.id} className="px-4 py-3 border-b border-card last:border-b-0 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-[200px] flex-1">
                <p className="font-semibold text-heading">
                  {c.concepto}{c.proveedor && <span className="font-normal text-muted"> · {c.proveedor}</span>}
                </p>
                <p className="text-xs mt-0.5">
                  <span className={`font-semibold ${vence.clase}`}>{vence.texto}</span>
                  <span className="text-muted"> · {c.cuenta.nombre}{c.centro ? ` · ${c.centro.nombre}` : ''}</span>
                  {c.repeticion === 'mensual' && (
                    <span className="inline-flex items-center gap-1 ml-2 px-1.5 py-0.5 rounded-full bg-accent-100 text-accent-700 text-[10px] font-semibold align-middle">
                      <Repeat size={10} /> Todos los meses
                    </span>
                  )}
                </p>
                {c.observaciones && <p className="text-xs text-muted mt-0.5">{c.observaciones}</p>}
              </div>
              <p className="text-base font-bold text-heading tabular-nums whitespace-nowrap">{fmtMoney(c.monto)}</p>
              {puedeCargar && (
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => setPagando(c)} className={`${BTN_PRIMARIO} !px-4 !py-2`}>Pagar</button>
                  <button type="button" onClick={() => setEditando(c)} title="Editar" aria-label={`Editar ${c.concepto}`}
                    className="tap-target rounded-lg hover-surface transition-colors cursor-pointer"><Pencil className="w-4 h-4 text-accent-400" /></button>
                  <button type="button" onClick={() => darDeBaja(c)} title="Dar de baja" aria-label={`Dar de baja ${c.concepto}`}
                    className="tap-target rounded-lg hover-surface transition-colors cursor-pointer"><Trash2 className="w-4 h-4 text-danger-400" /></button>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {datos.pagos.length > 0 && (
        <section className="bg-card border border-card rounded-xl">
          <p className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted border-b border-card">Últimos pagos</p>
          {datos.pagos.map((p) => (
            <div key={p.id} className={`px-4 py-2.5 border-b border-card last:border-b-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm ${p.anulado ? 'opacity-60' : ''}`}>
              <span className="text-muted whitespace-nowrap tabular-nums">{fmtFecha(p.fecha)}</span>
              <span className="flex-1 min-w-[160px] text-body">
                {p.compromiso?.concepto ?? 'Compromiso'}{p.compromiso?.proveedor ? ` · ${p.compromiso.proveedor}` : ''}
                {p.anulado && <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-danger-100 text-danger-700 align-middle">Anulado</span>}
              </span>
              <span className="text-muted whitespace-nowrap">{p.caja.nombre}</span>
              <span className={`font-semibold tabular-nums whitespace-nowrap ${p.anulado ? 'line-through text-muted' : 'text-heading'}`}>{fmtMoney(p.monto)}</span>
            </div>
          ))}
          <p className="px-4 py-2.5 text-xs text-muted border-t border-card">Un pago mal cargado se anula desde Movimientos: el compromiso vuelve a quedar pendiente.</p>
        </section>
      )}

      {editando && <CompromisoModal config={config} compromiso={editando === 'nuevo' ? null : editando} onClose={() => setEditando(null)} onGuardado={hecho} />}
      {pagando && <PagarModal config={config} compromiso={pagando} hoy={datos.hoy} onClose={() => setPagando(null)} onPagado={hecho} />}
    </div>
  );
}

function CompromisoModal({ config, compromiso, onClose, onGuardado }: { config: Config; compromiso: Compromiso | null; onClose: () => void; onGuardado: () => void }) {
  const [concepto, setConcepto] = useState(compromiso?.concepto ?? '');
  const [proveedor, setProveedor] = useState(compromiso?.proveedor ?? '');
  const [monto, setMonto] = useState(compromiso ? String(Number(compromiso.monto)) : '');
  const [cuentaId, setCuentaId] = useState(compromiso ? String(compromiso.cuenta.id) : '');
  const [centroId, setCentroId] = useState(compromiso?.centro ? String(compromiso.centro.id) : '');
  const [vencimiento, setVencimiento] = useState(compromiso ? fechaParaInput(compromiso.vencimiento) : hoyISO());
  const [mensual, setMensual] = useState(compromiso?.repeticion === 'mensual');
  const [observaciones, setObservaciones] = useState(compromiso?.observaciones ?? '');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);

  const cuentas = cuentasEnOrden(config.cuentas, 'egreso');
  const centros = config.centros.filter((c) => c.activo || String(c.id) === centroId);
  const error = (campo: string) => errores[campo] && <p className="text-xs text-danger-500 mt-1">{errores[campo]}</p>;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    const importe = Number(monto.replace(',', '.'));
    const errs: Record<string, string> = {};
    if (concepto.trim().length < 2) errs.concepto = 'Contá qué hay que pagar';
    if (!Number.isFinite(importe) || importe <= 0) errs.monto = 'Ingresá el monto';
    if (!cuentaId) errs.cuenta_id = 'Elegí la cuenta';
    if (!vencimiento) errs.vencimiento = 'Indicá cuándo vence';
    setErrores(errs);
    if (Object.keys(errs).length > 0) return;

    const cuerpo = {
      concepto: concepto.trim(), proveedor: proveedor.trim() || null, monto: importe, cuenta_id: Number(cuentaId),
      centro_id: centroId ? Number(centroId) : null, vencimiento, repeticion: mensual ? 'mensual' : 'ninguna',
      observaciones: observaciones.trim() || null,
    };
    setGuardando(true);
    try {
      if (compromiso) await api.put(`/tesoreria/compromisos/${compromiso.id}`, cuerpo);
      else await api.post('/tesoreria/compromisos', cuerpo);
      useToastStore.getState().success(compromiso ? 'Compromiso actualizado' : 'Compromiso cargado');
      onGuardado();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) setErrores(porCampo);
      else useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={compromiso ? 'Editar compromiso' : 'Nuevo compromiso'} maxWidth="max-w-md">
      <form onSubmit={guardar} className="space-y-4" noValidate>
        <div>
          <label htmlFor="compromiso-concepto" className={LABEL}>Qué hay que pagar</label>
          <input id="compromiso-concepto" className={INPUT} autoFocus maxLength={120} value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder="Ej.: Alquiler de la cancha" />
          {error('concepto')}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="compromiso-monto" className={LABEL}>Monto</label>
            <input id="compromiso-monto" className={INPUT} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value.replace(/[^0-9.,]/g, ''))} placeholder="0" />
            {error('monto')}
          </div>
          <div>
            <label htmlFor="compromiso-vencimiento" className={LABEL}>Vence el</label>
            <input id="compromiso-vencimiento" type="date" className={INPUT} value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} />
            {error('vencimiento')}
          </div>
        </div>
        <label className="flex items-start gap-2.5 rounded-lg border border-card p-3 cursor-pointer hover-surface">
          <input type="checkbox" className="mt-0.5 w-4 h-4 accent-accent-500 shrink-0" checked={mensual} onChange={(e) => setMensual(e.target.checked)} />
          <span className="text-sm text-body">
            Se repite todos los meses
            <span className="block text-xs text-muted mt-0.5">Cada vez que lo pagues pasa al mes siguiente, el mismo día.</span>
          </span>
        </label>
        <div>
          <label htmlFor="compromiso-cuenta" className={LABEL}>Cuenta</label>
          <select id="compromiso-cuenta" className={`${INPUT} cursor-pointer`} value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
            <option value="">Elegí la cuenta...</option>
            {cuentas.map(({ cuenta, nivel }) => <option key={cuenta.id} value={cuenta.id}>{nivel === 1 ? '   ' : ''}{cuenta.nombre}</option>)}
          </select>
          {error('cuenta_id')}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="compromiso-proveedor" className={LABEL}>A quién se le paga</label>
            <input id="compromiso-proveedor" className={INPUT} maxLength={120} value={proveedor} onChange={(e) => setProveedor(e.target.value)} placeholder="Opcional" />
          </div>
          <div>
            <label htmlFor="compromiso-centro" className={LABEL}>Centro</label>
            <select id="compromiso-centro" className={`${INPUT} cursor-pointer`} value={centroId} onChange={(e) => setCentroId(e.target.value)}>
              <option value="">Generales</option>
              {centros.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="compromiso-observaciones" className={LABEL}>Observaciones</label>
          <input id="compromiso-observaciones" className={INPUT} maxLength={300} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Opcional" />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={`${BTN_PRIMARIO} flex-1`}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}

function PagarModal({ config, compromiso, hoy, onClose, onPagado }: { config: Config; compromiso: Compromiso; hoy: string; onClose: () => void; onPagado: () => void }) {
  const cajas = config.cajas.filter((c) => c.activo);
  const [cajaId, setCajaId] = useState(cajas[0] ? String(cajas[0].id) : '');
  const [monto, setMonto] = useState(String(Number(compromiso.monto)));
  const [fecha, setFecha] = useState(hoy);
  const [guardando, setGuardando] = useState(false);

  const importe = Number(monto.replace(',', '.'));
  const caja = cajas.find((c) => String(c.id) === cajaId);
  const noAlcanza = caja && Number.isFinite(importe) && importe > Number(caja.saldo);

  const pagar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cajaId) { useToastStore.getState().warning('Elegí de qué caja sale'); return; }
    if (!Number.isFinite(importe) || importe <= 0) { useToastStore.getState().warning('Ingresá el monto'); return; }
    setGuardando(true);
    try {
      await api.post(`/tesoreria/compromisos/${compromiso.id}/pagar`, { caja_id: Number(cajaId), monto: importe, fecha });
      useToastStore.getState().success('Pago cargado', compromiso.repeticion === 'mensual' ? 'El compromiso pasó al mes siguiente.' : 'El compromiso quedó pagado.');
      onPagado();
    } catch (err) {
      useToastStore.getState().error('No se pudo cargar el pago', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Pagar" maxWidth="max-w-md">
      <form onSubmit={pagar} className="space-y-4" noValidate>
        <div className="rounded-lg bg-surface-alt border border-card px-4 py-3">
          <p className="font-semibold text-heading">{compromiso.concepto}{compromiso.proveedor ? ` · ${compromiso.proveedor}` : ''}</p>
          <p className="text-xs text-muted mt-0.5">Vencimiento: {fmtFecha(compromiso.vencimiento)} · {compromiso.cuenta.nombre}</p>
        </div>
        <div>
          <label htmlFor="pago-caja" className={LABEL}>De qué caja sale</label>
          <select id="pago-caja" className={`${INPUT} cursor-pointer`} value={cajaId} onChange={(e) => setCajaId(e.target.value)}>
            {cajas.map((c) => <option key={c.id} value={c.id}>{c.nombre} · hay {fmtMoney(c.saldo)}</option>)}
          </select>
          {noAlcanza && <p className="text-xs text-warning-600 mt-1">En esa caja hay menos que lo que se va a pagar.</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="pago-monto" className={LABEL}>Monto</label>
            <input id="pago-monto" className={INPUT} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value.replace(/[^0-9.,]/g, ''))} />
          </div>
          <div>
            <label htmlFor="pago-fecha" className={LABEL}>Fecha del pago</label>
            <input id="pago-fecha" type="date" className={INPUT} value={fecha} min={primerDiaAbierto(config.cerradoHasta)} max={hoy} onChange={(e) => setFecha(e.target.value)} />
          </div>
        </div>
        {config.cerradoHasta && <p className="text-xs text-muted">Tesorería está cerrada hasta {nombreDeMes(config.cerradoHasta)}.</p>}
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={`${BTN_PRIMARIO} flex-1`}>{guardando ? 'Cargando…' : `Pagar ${Number.isFinite(importe) && importe > 0 ? fmtMoney(importe) : ''}`}</button>
        </div>
      </form>
    </Modal>
  );
}
