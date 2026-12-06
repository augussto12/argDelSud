import { useCallback, useEffect, useState } from 'react';
import {
  Wallet, ListOrdered, TrendingUp, PieChart, Settings, ArrowDownCircle, ArrowUpCircle, ArrowLeftRight,
  Download, Undo2, Landmark, Banknote, Smartphone, Lock, CalendarClock,
} from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { MESES, fmtFecha, fmtMoney, hoyISO } from '../../shared/utils/format';
import MovimientoModal from './MovimientoModal';
import ConfigTab from './ConfigTab';
import CierresTab from './CierresTab';
import CompromisosTab from './CompromisosTab';
import {
  BTN_PRIMARIO, BTN_SECUNDARIO, INPUT, LABEL, TIPO_CAJA, cuentasEnOrden,
  type Caja, type Config, type Movimiento, type Proyeccion, type Resumen, type TipoMovimiento, type Totales,
} from './tipos';

/**
 * Tesorería: cuánta plata hay, qué entró y qué salió.
 *
 * Es lo percibido: las cuotas pendientes no figuran acá (se ven en Cuotas); entran solas
 * cuando se cobran. Un movimiento no se edita: si está mal, se anula y se carga de nuevo.
 */

type Tab = 'resumen' | 'movimientos' | 'compromisos' | 'flujo' | 'reporte' | 'cierres' | 'config';

const ICONO_CAJA: Record<Caja['tipo'], typeof Wallet> = { efectivo: Banknote, banco: Landmark, billetera: Smartphone };

export default function CajaPage() {
  const puedeCargar = usePuede('tesoreria.cargar');
  const puedeConfigurar = usePuede('tesoreria.cuentas');

  const [tab, setTab] = useState<Tab>('resumen');
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState('');
  const [nuevo, setNuevo] = useState<TipoMovimiento | null>(null);
  /** Cambia cada vez que hay algo nuevo para que las pestañas vuelvan a pedir sus datos. */
  const [version, setVersion] = useState(0);

  // Cuentas, cajas (con su saldo) y centros: se vuelven a pedir cada vez que cambia algo
  useEffect(() => {
    api.get('/tesoreria/config')
      .then((r) => { setConfig(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar tesorería')));
  }, [version]);

  const refrescar = () => setVersion((v) => v + 1);

  const tabs: { key: Tab; label: string; icon: typeof Wallet }[] = [
    { key: 'resumen', label: 'Resumen', icon: Wallet },
    { key: 'movimientos', label: 'Movimientos', icon: ListOrdered },
    { key: 'compromisos', label: 'A pagar', icon: CalendarClock },
    { key: 'flujo', label: 'Flujo', icon: TrendingUp },
    { key: 'reporte', label: 'Por cuenta', icon: PieChart },
    { key: 'cierres', label: 'Controles', icon: Lock },
    ...(puedeConfigurar ? [{ key: 'config' as Tab, label: 'Cuentas y cajas', icon: Settings }] : []),
  ];

  return (
    <div className="animate-fadeIn">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-heading">Tesorería</h1>
          <p className="text-muted text-sm mt-0.5">Cuánta plata hay, qué entró y qué salió</p>
        </div>
        {puedeCargar && config && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setNuevo('ingreso')} className={BTN_PRIMARIO}><ArrowDownCircle size={16} /> Ingreso</button>
            <button onClick={() => setNuevo('egreso')} className={BTN_SECUNDARIO}><ArrowUpCircle size={16} className="text-danger-500" /> Egreso</button>
            <button onClick={() => setNuevo('transferencia')} className={BTN_SECUNDARIO}><ArrowLeftRight size={16} className="text-accent-500" /> Entre cajas</button>
          </div>
        )}
      </div>

      {error && <div className="bg-card border border-card rounded-xl p-4 mb-4 text-sm text-danger-500 font-medium">{error}</div>}

      <div className="flex gap-1 bg-card border border-card rounded-xl p-1 mb-6 overflow-x-auto" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} role="tab" aria-selected={tab === t.key}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer min-h-[44px] whitespace-nowrap ${tab === t.key
              ? 'bg-accent-500 text-white shadow-md shadow-accent-500/20' : 'text-muted hover-surface'}`}>
            <t.icon className="w-4 h-4 shrink-0" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'resumen' && <ResumenTab version={version} onVerControles={() => setTab('cierres')} onVerCompromisos={() => setTab('compromisos')} />}
      {tab === 'compromisos' && config && <CompromisosTab config={config} version={version} onCambio={refrescar} />}
      {tab === 'movimientos' && config && <MovimientosTab config={config} version={version} onCambio={refrescar} />}
      {tab === 'flujo' && <FlujoTab version={version} />}
      {tab === 'reporte' && <ReporteTab version={version} />}
      {tab === 'cierres' && <CierresTab version={version} onCambio={refrescar} />}
      {tab === 'config' && config && <ConfigTab config={config} onCambio={refrescar} />}

      {nuevo && config && (
        <MovimientoModal tipoInicial={nuevo} config={config} onClose={() => setNuevo(null)}
          onGuardado={() => { setNuevo(null); refrescar(); }} />
      )}
    </div>
  );
}

/* ─────────────────────────── Piezas compartidas ─────────────────────────── */

function Cifra({ titulo, valor, tono = 'neutro', nota }: { titulo: string; valor: string | number; tono?: 'neutro' | 'bien' | 'mal'; nota?: string }) {
  const color = tono === 'bien' ? 'text-success-600' : tono === 'mal' ? 'text-danger-500' : 'text-heading';
  return (
    <div className="bg-card border border-card rounded-xl p-4">
      <p className="text-xs font-bold uppercase tracking-wider text-muted">{titulo}</p>
      <p className={`text-xl font-bold mt-1 ${color}`}>{fmtMoney(valor)}</p>
      {nota && <p className="text-xs text-muted mt-1">{nota}</p>}
    </div>
  );
}

/** El monto con su signo: lo que entra en verde, lo que sale en rojo, lo que se mueve entre cajas neutro. */
function Monto({ m }: { m: Movimiento }) {
  const tachado = m.anulado ? 'line-through opacity-60' : '';
  if (m.tipo === 'transferencia') return <span className={`font-semibold text-body ${tachado}`}>{fmtMoney(m.monto)}</span>;
  const entra = m.tipo === 'ingreso';
  return <span className={`font-bold ${entra ? 'text-success-600' : 'text-danger-500'} ${tachado}`}>{entra ? '+' : '−'}{fmtMoney(m.monto)}</span>;
}

function Detalle({ m }: { m: Movimiento }) {
  const titulo = m.tipo === 'transferencia' ? `${m.caja.nombre} → ${m.cajaDestino?.nombre ?? ''}` : m.cuenta?.nombre ?? '';
  return (
    <div className="min-w-0">
      <p className="font-semibold text-heading text-sm truncate">
        {titulo}
        {m.origen === 'cuota' && <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-accent-100 text-accent-700 align-middle">Cuota</span>}
        {m.origen === 'arqueo' && <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warning-100 text-warning-700 align-middle">Arqueo</span>}
        {m.anulado && <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-danger-100 text-danger-700 align-middle">Anulado</span>}
      </p>
      {m.descripcion && <p className="text-xs text-muted truncate">{m.descripcion}</p>}
      {m.anulado && m.revertidoPor?.motivo && <p className="text-xs text-danger-500 truncate">Motivo: {m.revertidoPor.motivo}</p>}
    </div>
  );
}

function SelectorPeriodo({ mes, anio, onMes, onAnio, conTodoElAnio }: { mes: number | ''; anio: number; onMes: (m: number | '') => void; onAnio: (a: number) => void; conTodoElAnio?: boolean }) {
  const actual = new Date().getFullYear();
  return (
    <div className="flex gap-2">
      <select className={INPUT} value={mes} onChange={(e) => onMes(e.target.value ? Number(e.target.value) : '')} aria-label="Mes">
        {conTodoElAnio && <option value="">Todo el año</option>}
        {MESES.slice(1).map((nombre, i) => <option key={nombre} value={i + 1}>{nombre}</option>)}
      </select>
      <select className={INPUT} value={anio} onChange={(e) => onAnio(Number(e.target.value))} aria-label="Año">
        {[actual - 2, actual - 1, actual].map((a) => <option key={a} value={a}>{a}</option>)}
      </select>
    </div>
  );
}

/* ─────────────────────────── Resumen ─────────────────────────── */

function ResumenTab({ version, onVerControles, onVerCompromisos }: { version: number; onVerControles: () => void; onVerCompromisos: () => void }) {
  const [proyeccion, setProyeccion] = useState<Proyeccion | null>(null);
  // La proyección es un agregado aparte: si falla, el resumen se muestra igual
  useEffect(() => {
    api.get('/tesoreria/proyeccion').then((r) => setProyeccion(r.data.data)).catch(() => setProyeccion(null));
  }, [version]);

  const [datos, setDatos] = useState<Resumen | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/tesoreria/resumen')
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar el resumen')));
  }, [version]);

  if (error) return <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>;
  if (!datos) return <Spinner text="Cargando resumen..." />;

  const resultado = Number(datos.mes.resultado);
  const mesNombre = MESES[datos.mes.mes].toLowerCase();

  return (
    <div className="space-y-6">
      {/* Lo primero que ve tesorería: cuánta plata hay y dónde */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-gradient-to-br from-accent-500 to-accent-400 text-white rounded-xl p-4 shadow-lg shadow-accent-500/20">
          <p className="text-xs font-bold uppercase tracking-wider opacity-80">Disponible hoy</p>
          <p className="text-2xl font-bold mt-1">{fmtMoney(datos.total)}</p>
          <p className="text-xs opacity-80 mt-1">Suma de todas las cajas</p>
        </div>
        {datos.cajas.map((c) => {
          const Icono = ICONO_CAJA[c.tipo] ?? Wallet;
          return (
            <div key={c.id} className="bg-card border border-card rounded-xl p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted"><Icono size={14} /> {c.nombre}</p>
              <p className={`text-xl font-bold mt-1 ${Number(c.saldo) < 0 ? 'text-danger-500' : 'text-heading'}`}>{fmtMoney(c.saldo)}</p>
              <p className="text-xs text-muted mt-1">{TIPO_CAJA[c.tipo]}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Cifra titulo="Entró hoy" valor={datos.hoy.ingresos} tono="bien" />
        <Cifra titulo="Salió hoy" valor={datos.hoy.egresos} tono="mal" />
        <Cifra titulo={`Entró en ${mesNombre}`} valor={datos.mes.ingresos} tono="bien" />
        <Cifra titulo={`Salió en ${mesNombre}`} valor={datos.mes.egresos} tono="mal" />
        <Cifra titulo="Resultado del mes" valor={datos.mes.resultado} tono={resultado >= 0 ? 'bien' : 'mal'} />
      </div>

      {datos.aVerificar && datos.aVerificar.cantidad > 0 && (
        <div className="bg-card border border-warning-400/60 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
          <p className="text-sm text-body">
            {datos.aVerificar.cantidad === 1 ? 'Hay 1 transferencia' : `Hay ${datos.aVerificar.cantidad} transferencias`} sin verificar contra el banco:
          </p>
          <p className="text-lg font-bold text-warning-600 tabular-nums">{fmtMoney(datos.aVerificar.total)}</p>
          <button type="button" onClick={onVerControles} className="text-sm font-semibold text-accent-500 hover:underline cursor-pointer sm:ml-auto text-left">Verificarlas</button>
        </div>
      )}

      <div className="bg-card border border-card rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
        <p className="text-sm text-body">Falta cobrar de las cuotas de {mesNombre}:</p>
        <p className="text-lg font-bold text-warning-600">{fmtMoney(datos.porCobrarMes)}</p>
        <p className="text-xs text-muted sm:ml-auto">No es plata que haya entrado: entra cuando se cobra.</p>
      </div>

      {proyeccion && <ProyeccionCard proyeccion={proyeccion} onVerCompromisos={onVerCompromisos} />}

      <div className="bg-card border border-card rounded-xl">
        <p className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted border-b border-card">Últimos movimientos</p>
        {datos.ultimos.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">Todavía no hay movimientos. Cargá el primero con los botones de arriba.</p>
        ) : datos.ultimos.map((m) => (
          <div key={m.id} className="flex items-center gap-3 px-4 py-3 border-b border-card last:border-b-0">
            <span className="text-xs text-muted w-20 shrink-0">{fmtFecha(m.fecha)}</span>
            <div className="flex-1 min-w-0"><Detalle m={m} /></div>
            <span className="text-xs text-muted hidden sm:block shrink-0">{m.tipo === 'transferencia' ? '' : m.caja.nombre}</span>
            <span className="shrink-0 text-sm"><Monto m={m} /></span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────── Movimientos ─────────────────────────── */

function MovimientosTab({ config, version, onCambio }: { config: Config; version: number; onCambio: () => void }) {
  const puedeAnular = usePuede('tesoreria.anular');
  const puedeExportar = usePuede('tesoreria.exportar');

  const hoy = hoyISO();
  const [desde, setDesde] = useState(hoy.slice(0, 8) + '01');
  const [hasta, setHasta] = useState(hoy);
  const [tipo, setTipo] = useState('');
  const [cuentaId, setCuentaId] = useState('');
  const [cajaId, setCajaId] = useState('');
  const [movimientos, setMovimientos] = useState<Movimiento[] | null>(null);
  const [totales, setTotales] = useState<Totales | null>(null);
  const [error, setError] = useState('');
  const [aAnular, setAAnular] = useState<Movimiento | null>(null);

  const params = useCallback(() => ({
    desde, hasta,
    ...(tipo ? { tipo } : {}),
    ...(cuentaId ? { cuenta_id: cuentaId } : {}),
    ...(cajaId ? { caja_id: cajaId } : {}),
  }), [desde, hasta, tipo, cuentaId, cajaId]);

  useEffect(() => {
    if (!desde || !hasta) return;
    api.get('/tesoreria/movimientos', { params: params() })
      .then((r) => { setMovimientos(r.data.data); setTotales(r.data.totales); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudieron cargar los movimientos')));
  }, [params, desde, hasta, version]);

  const descargar = async () => {
    try {
      const res = await api.get('/tesoreria/exportar', { params: params(), responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `movimientos_${desde}_${hasta}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      useToastStore.getState().error('No se pudo descargar', getErrorMessage(err));
    }
  };

  const cuentas = [...cuentasEnOrden(config.cuentas, 'ingreso', false), ...cuentasEnOrden(config.cuentas, 'egreso', false)];

  return (
    <>
      <div className="bg-card border border-card rounded-xl p-4 mb-4 grid grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div><label className={LABEL}>Desde</label><input type="date" className={INPUT} value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} /></div>
        <div><label className={LABEL}>Hasta</label><input type="date" className={INPUT} value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} /></div>
        <div>
          <label className={LABEL}>Tipo</label>
          <select className={INPUT} value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option><option value="ingreso">Ingresos</option><option value="egreso">Egresos</option><option value="transferencia">Entre cajas</option>
          </select>
        </div>
        <div>
          <label className={LABEL}>Cuenta</label>
          <select className={INPUT} value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
            <option value="">Todas</option>
            {cuentas.map(({ cuenta, nivel }) => <option key={cuenta.id} value={cuenta.id}>{nivel ? '— ' : ''}{cuenta.nombre}</option>)}
          </select>
        </div>
        <div>
          <label className={LABEL}>Caja</label>
          <select className={INPUT} value={cajaId} onChange={(e) => setCajaId(e.target.value)}>
            <option value="">Todas</option>
            {config.cajas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        {puedeExportar && <button onClick={descargar} className={BTN_SECUNDARIO}><Download size={16} /> Excel</button>}
      </div>

      {totales && (
        <div className="grid grid-cols-3 gap-3 mb-4">
          <Cifra titulo="Ingresos" valor={totales.ingresos} tono="bien" />
          <Cifra titulo="Egresos" valor={totales.egresos} tono="mal" />
          <Cifra titulo="Resultado" valor={totales.resultado} tono={Number(totales.resultado) >= 0 ? 'bien' : 'mal'} />
        </div>
      )}

      {error ? (
        <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>
      ) : !movimientos ? (
        <Spinner text="Cargando movimientos..." />
      ) : movimientos.length === 0 ? (
        <div className="bg-card border border-card rounded-xl py-14 text-center px-4">
          <ListOrdered size={34} className="mx-auto mb-3 text-secondary-300" />
          <p className="font-medium text-body">No hay movimientos en ese período</p>
        </div>
      ) : (
        <div className="bg-card border border-card rounded-xl">
          {movimientos.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3 border-b border-card last:border-b-0">
              <span className="text-xs text-muted w-20 shrink-0">{fmtFecha(m.fecha)}</span>
              <div className="flex-1 min-w-0"><Detalle m={m} /></div>
              <div className="hidden md:block text-right shrink-0 w-36">
                <p className="text-xs text-body truncate">{m.tipo === 'transferencia' ? '' : m.caja.nombre}{m.centro ? ` · ${m.centro.nombre}` : ''}</p>
                <p className="text-[11px] text-muted truncate">{m.comprobante_tipo ? `${m.comprobante_tipo.replace('_', ' ')}${m.comprobante_numero ? ' ' + m.comprobante_numero : ''}` : m.registrado_por?.nombre ?? ''}</p>
              </div>
              <span className="shrink-0 text-sm w-28 text-right"><Monto m={m} /></span>
              <span className="w-9 shrink-0 text-right">
                {puedeAnular && m.origen === 'manual' && !m.anulado && (
                  <button onClick={() => setAAnular(m)} className="tap-target rounded-lg hover-surface transition-colors cursor-pointer" title="Anular (si se cargó por error)" aria-label="Anular movimiento">
                    <Undo2 className="w-4 h-4 text-danger-400" />
                  </button>
                )}
              </span>
            </div>
          ))}
          {movimientos.length === 500 && <p className="px-4 py-3 text-xs text-muted">Se muestran los primeros 500. Achicá el período o descargalos para ver todos.</p>}
        </div>
      )}

      {aAnular && <AnularModal movimiento={aAnular} onClose={() => setAAnular(null)} onAnulado={() => { setAAnular(null); onCambio(); }} />}
    </>
  );
}

/** Cuánta plata va a haber dentro de 30 días: responde «¿hay plata para aprobar este gasto?». */
function ProyeccionCard({ proyeccion, onVerCompromisos }: { proyeccion: Proyeccion; onVerCompromisos: () => void }) {
  const estaSemana = proyeccion.compromisos.filter((c) => c.tramo === 'vencido' || c.tramo === 'semana');
  const linea = (titulo: string, detalle: string, valor: number) => (
    <div className="rounded-lg bg-surface-alt border border-card px-4 py-3">
      <p className="text-xs font-bold uppercase tracking-wider text-muted">{titulo}</p>
      <p className={`text-xl font-bold tabular-nums mt-1 ${valor < 0 ? 'text-danger-500' : 'text-heading'}`}>{fmtMoney(valor)}</p>
      <p className="text-xs text-muted mt-0.5">{detalle}</p>
    </div>
  );
  return (
    <div className="bg-card border border-card rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-xs font-bold uppercase tracking-wider text-muted">Dentro de 30 días, al {fmtFecha(proyeccion.hasta)}</p>
        <p className="text-xs text-muted tabular-nums">
          Hoy hay {fmtMoney(proyeccion.saldo)} · falta cobrar {fmtMoney(proyeccion.porCobrar)} · hay que pagar {fmtMoney(proyeccion.aPagar)}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {linea('Si cobran todos', 'Entra todo lo que falta cobrar y se paga todo lo comprometido.', proyeccion.siCobranTodos)}
        {proyeccion.mesesDelRitmo > 0
          ? linea(
            `Al ritmo de ${proyeccion.mesesDelRitmo === 1 ? 'el último mes' : `los últimos ${proyeccion.mesesDelRitmo} meses`}`,
            `Entra lo que vino entrando por cuotas: ${fmtMoney(proyeccion.ritmoMensual)} por mes.`,
            proyeccion.alRitmo)
          : (
            <div className="rounded-lg bg-surface-alt border border-card px-4 py-3">
              <p className="text-xs font-bold uppercase tracking-wider text-muted">Al ritmo de los últimos meses</p>
              <p className="text-sm text-muted mt-2">Todavía no hay un mes completo de cobros para calcularlo.</p>
            </div>
          )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {estaSemana.length === 0
          ? <span className="text-muted">No hay nada para pagar en los próximos 7 días.</span>
          : <span className="text-body">Para pagar en los próximos 7 días: <strong>{estaSemana.map((c) => `${c.concepto} (${fmtMoney(c.monto)})`).join(' · ')}</strong></span>}
        <button type="button" onClick={onVerCompromisos} className="font-semibold text-accent-500 hover:underline cursor-pointer sm:ml-auto">Ver lo que hay que pagar</button>
      </div>
    </div>
  );
}

function AnularModal({ movimiento, onClose, onAnulado }: { movimiento: Movimiento; onClose: () => void; onAnulado: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const anular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (motivo.trim().length < 3) { useToastStore.getState().warning('Contá por qué se anula'); return; }
    setGuardando(true);
    try {
      await api.post(`/tesoreria/movimientos/${movimiento.id}/anular`, { motivo: motivo.trim() });
      useToastStore.getState().success('Movimiento anulado', 'Queda registrado, con el motivo y quién lo anuló.');
      onAnulado();
    } catch (err) {
      useToastStore.getState().error('No se pudo anular', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Anular movimiento">
      <form onSubmit={anular} className="space-y-4">
        <p className="text-sm text-body">
          Se anula el {movimiento.tipo === 'transferencia' ? 'movimiento entre cajas' : movimiento.tipo} de <strong>{fmtMoney(movimiento.monto)}</strong> del {fmtFecha(movimiento.fecha)}.
          No se borra: queda en el listado marcado como anulado.
        </p>
        <div>
          <label className={LABEL}>Motivo</label>
          <input className={INPUT} autoFocus maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: se cargó dos veces" />
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-danger-500 hover:bg-danger-600 text-white font-semibold transition-colors cursor-pointer text-sm disabled:opacity-50">
            {guardando ? 'Anulando…' : 'Anular'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ─────────────────────────── Flujo ─────────────────────────── */

interface FilaFlujo { periodo: string; ingresos: string; egresos: string; neto: string; acumulado: string }

function FlujoTab({ version }: { version: number }) {
  const ahora = new Date();
  const [mes, setMes] = useState<number | ''>(ahora.getMonth() + 1);
  const [anio, setAnio] = useState(ahora.getFullYear());
  const [datos, setDatos] = useState<{ detalle: FilaFlujo[]; totales: Totales } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/tesoreria/flujo', { params: { anio, ...(mes ? { mes } : {}) } })
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar el flujo')));
  }, [mes, anio, version]);

  // "2026-11-05" → "05/11" · "2026-11" → "noviembre"
  const etiqueta = (p: string) => (p.length === 10 ? `${p.slice(8)}/${p.slice(5, 7)}` : MESES[Number(p.slice(5, 7))]);
  const mayor = Math.max(1, ...(datos?.detalle ?? []).map((f) => Math.max(Number(f.ingresos), Number(f.egresos))));

  return (
    <>
      <div className="bg-card border border-card rounded-xl p-4 mb-4 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="sm:w-72"><label className={LABEL}>Período</label><SelectorPeriodo mes={mes} anio={anio} onMes={setMes} onAnio={setAnio} conTodoElAnio /></div>
        <p className="text-xs text-muted sm:ml-auto">Lo que entró y lo que salió, {mes ? 'día por día' : 'mes por mes'}. No incluye movimientos entre cajas.</p>
      </div>

      {error ? (
        <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>
      ) : !datos ? (
        <Spinner text="Cargando flujo..." />
      ) : datos.detalle.length === 0 ? (
        <div className="bg-card border border-card rounded-xl py-14 text-center px-4">
          <TrendingUp size={34} className="mx-auto mb-3 text-secondary-300" />
          <p className="font-medium text-body">No hubo movimientos en ese período</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <Cifra titulo="Ingresos" valor={datos.totales.ingresos} tono="bien" />
            <Cifra titulo="Egresos" valor={datos.totales.egresos} tono="mal" />
            <Cifra titulo="Resultado" valor={datos.totales.resultado} tono={Number(datos.totales.resultado) >= 0 ? 'bien' : 'mal'} />
          </div>
          <div className="bg-card border border-card rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs font-semibold uppercase tracking-wider text-muted border-b border-card">
                  <th className="text-left px-4 py-3">{mes ? 'Día' : 'Mes'}</th>
                  <th className="text-right px-4 py-3">Ingresos</th>
                  <th className="text-right px-4 py-3">Egresos</th>
                  <th className="text-right px-4 py-3">Neto</th>
                  <th className="text-right px-4 py-3">Acumulado</th>
                  <th className="px-4 py-3 w-40 hidden md:table-cell" />
                </tr>
              </thead>
              <tbody>
                {datos.detalle.map((f) => (
                  <tr key={f.periodo} className="border-b border-card last:border-b-0">
                    <td className="px-4 py-2.5 font-medium text-heading capitalize">{etiqueta(f.periodo)}</td>
                    <td className="px-4 py-2.5 text-right text-success-600">{fmtMoney(f.ingresos)}</td>
                    <td className="px-4 py-2.5 text-right text-danger-500">{fmtMoney(f.egresos)}</td>
                    <td className={`px-4 py-2.5 text-right font-semibold ${Number(f.neto) >= 0 ? 'text-success-600' : 'text-danger-500'}`}>{fmtMoney(f.neto)}</td>
                    <td className={`px-4 py-2.5 text-right font-bold ${Number(f.acumulado) >= 0 ? 'text-heading' : 'text-danger-500'}`}>{fmtMoney(f.acumulado)}</td>
                    <td className="px-4 py-2.5 hidden md:table-cell">
                      <div className="h-1.5 rounded-full bg-success-500/70 mb-1" style={{ width: `${(Number(f.ingresos) / mayor) * 100}%` }} />
                      <div className="h-1.5 rounded-full bg-danger-500/70" style={{ width: `${(Number(f.egresos) / mayor) * 100}%` }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/* ─────────────────────────── Reporte por cuenta ─────────────────────────── */

interface FilaCuenta { id: number; nombre: string; tipo: 'ingreso' | 'egreso'; total: string; anterior: string }
interface FilaCentro { id: number | null; nombre: string; ingresos: string; egresos: string; resultado: string }

function ReporteTab({ version }: { version: number }) {
  const ahora = new Date();
  const [mes, setMes] = useState<number | ''>(ahora.getMonth() + 1);
  const [anio, setAnio] = useState(ahora.getFullYear());
  const [datos, setDatos] = useState<{ cuentas: FilaCuenta[]; centros: FilaCentro[]; totales: Totales } | null>(null);
  const [error, setError] = useState('');
  const puedeExportar = usePuede('tesoreria.exportar');

  /** El reporte del mes en una planilla: una hoja por cuenta y otra por centro, con los importes como números. */
  const descargar = async () => {
    if (!datos) return;
    try {
      const { default: writeExcelFile } = await import('write-excel-file/browser');
      const mesElegido = mes || ahora.getMonth() + 1;
      const negrita = (value: string) => ({ value, fontWeight: 'bold' as const });
      const plata = (valor: string | number, fuerte = false) => ({ value: Number(valor), type: Number, format: '#,##0.00', ...(fuerte ? { fontWeight: 'bold' as const } : {}) });
      const deTipo = (tipo: 'ingreso' | 'egreso') => datos.cuentas.filter((c) => c.tipo === tipo);
      const suma = (filas: FilaCuenta[]) => filas.reduce((s, c) => s + Number(c.anterior), 0);
      const bloque = (titulo: string, filas: FilaCuenta[], total: string) => [
        ...filas.map((c) => [{ value: titulo }, { value: c.nombre }, plata(c.total), plata(c.anterior)]),
        [negrita(`Total de ${titulo.toLowerCase()}s`), null, plata(total, true), plata(suma(filas), true)],
      ];
      await writeExcelFile([
        {
          sheet: 'Por cuenta',
          data: [
            [negrita(`Ingresos y egresos por cuenta · ${MESES[mesElegido].toLowerCase()} de ${anio}`)],
            [negrita('Tipo'), negrita('Cuenta'), negrita('Mes'), negrita('Mes anterior')],
            ...bloque('Ingreso', deTipo('ingreso'), datos.totales.ingresos),
            ...bloque('Egreso', deTipo('egreso'), datos.totales.egresos),
            [negrita('Resultado del mes'), null, plata(datos.totales.resultado, true), plata(suma(deTipo('ingreso')) - suma(deTipo('egreso')), true)],
          ],
          columns: [{ width: 28 }, { width: 34 }, { width: 18 }, { width: 18 }],
        },
        {
          sheet: 'Por centro',
          data: [
            [negrita('Centro'), negrita('Ingresos'), negrita('Egresos'), negrita('Resultado')],
            ...datos.centros.map((c) => [{ value: c.nombre }, plata(c.ingresos), plata(c.egresos), plata(c.resultado)]),
          ],
          columns: [{ width: 34 }, { width: 18 }, { width: 18 }, { width: 18 }],
        },
      ], { worker: false }).toFile(`reporte-por-cuenta-${anio}-${String(mesElegido).padStart(2, '0')}.xlsx`);
    } catch (err) {
      useToastStore.getState().error('No se pudo armar la planilla', getErrorMessage(err, 'Probá de nuevo.'));
    }
  };

  useEffect(() => {
    api.get('/tesoreria/reporte', { params: { anio, mes: mes || ahora.getMonth() + 1 } })
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar el reporte')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mes, anio, version]);

  const tabla = (titulo: string, tipo: 'ingreso' | 'egreso', total: string) => {
    const filas = (datos?.cuentas ?? []).filter((c) => c.tipo === tipo);
    return (
      <div className="bg-card border border-card rounded-xl">
        <p className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted border-b border-card">{titulo}</p>
        {filas.length === 0 ? <p className="p-5 text-sm text-muted text-center">Sin movimientos</p> : filas.map((c) => (
          <div key={c.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-card">
            <span className="flex-1 text-sm font-medium text-heading truncate">{c.nombre}</span>
            <span className="text-xs text-muted hidden sm:block">mes anterior {fmtMoney(c.anterior)}</span>
            <span className={`text-sm font-bold w-28 text-right ${tipo === 'ingreso' ? 'text-success-600' : 'text-danger-500'}`}>{fmtMoney(c.total)}</span>
          </div>
        ))}
        <div className="flex items-center px-4 py-3">
          <span className="flex-1 text-sm font-bold text-heading">Total</span>
          <span className="text-sm font-bold text-heading">{fmtMoney(total)}</span>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="bg-card border border-card rounded-xl p-4 mb-4 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="sm:w-72"><label className={LABEL}>Mes</label><SelectorPeriodo mes={mes} anio={anio} onMes={setMes} onAnio={setAnio} /></div>
        <p className="text-xs text-muted sm:ml-auto">Ingresos y egresos por cuenta, y el resultado de cada centro.</p>
        {puedeExportar && <button onClick={descargar} disabled={!datos} className={`${BTN_SECUNDARIO} disabled:opacity-50`}><Download size={16} /> Excel</button>}
      </div>

      {error ? (
        <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>
      ) : !datos ? (
        <Spinner text="Cargando reporte..." />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {tabla('Ingresos por cuenta', 'ingreso', datos.totales.ingresos)}
            {tabla('Egresos por cuenta', 'egreso', datos.totales.egresos)}
          </div>
          <Cifra titulo="Resultado del mes" valor={datos.totales.resultado} tono={Number(datos.totales.resultado) >= 0 ? 'bien' : 'mal'} />

          <div className="bg-card border border-card rounded-xl overflow-x-auto">
            <p className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted border-b border-card">Resultado por centro</p>
            {datos.centros.length === 0 ? <p className="p-5 text-sm text-muted text-center">Sin movimientos</p> : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider text-muted border-b border-card">
                    <th className="text-left px-4 py-2.5">Centro</th>
                    <th className="text-right px-4 py-2.5">Ingresos</th>
                    <th className="text-right px-4 py-2.5">Egresos</th>
                    <th className="text-right px-4 py-2.5">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.centros.map((c) => (
                    <tr key={c.id ?? 'sin'} className="border-b border-card last:border-b-0">
                      <td className="px-4 py-2.5 font-medium text-heading">{c.nombre}</td>
                      <td className="px-4 py-2.5 text-right text-success-600">{fmtMoney(c.ingresos)}</td>
                      <td className="px-4 py-2.5 text-right text-danger-500">{fmtMoney(c.egresos)}</td>
                      <td className={`px-4 py-2.5 text-right font-bold ${Number(c.resultado) >= 0 ? 'text-success-600' : 'text-danger-500'}`}>{fmtMoney(c.resultado)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </>
  );
}
