import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, ArrowLeft, Plus, X, HandCoins, Phone } from 'lucide-react';
import api from '../../shared/api/client';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { useDebounce } from '../../shared/hooks/useDebounce';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtFecha, fmtMoney, hoyISO, redondear } from '../../shared/utils/format';
import { fmtTelefono, listaDeSocios, type FamiliaResumen } from '../familias/tipos';
import ReciboModal from './ReciboModal';
import { BTN_SECUNDARIO, INPUT, LABEL, periodoDe, type ParaCobrar, type Pendiente, type Recibo } from './tipos';

// Cobrar: se busca la familia, se confirma lo que debe (viene todo tildado) y sale el recibo.
// Las excepciones se resuelven acá mismo: destildar una cuota, cambiar el monto para un pago
// parcial o a cuenta, y sumar un segundo medio de pago.

interface MedioForm { medio: string; monto: string; numero_operacion: string }

const numero = (texto: string) => {
  const n = parseFloat(texto.replace(/\./g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
};

/** Un identificador por cobro: si el pedido llega dos veces (doble clic, reintento), se carga uno solo. */
const nuevoIdentificador = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

// ─── Paso 1: buscar la familia ───────────────────────────────

function BuscarFamilia({ onElegir }: { onElegir: (id: number) => void }) {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<FamiliaResumen[]>([]);
  const [buscado, setBuscado] = useState('');
  const debounced = useDebounce(texto, 300);

  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) return;
    let cancelado = false;
    api.get('/familias', { params: { search: q } })
      .then(({ data }) => { if (!cancelado) { setResultados(data.data ?? []); setBuscado(q); } })
      .catch(() => { if (!cancelado) { setResultados([]); setBuscado(q); } });
    return () => { cancelado = true; };
  }, [debounced]);

  const hayBusqueda = texto.trim().length >= 2 && buscado === texto.trim();

  return (
    <div className="max-w-2xl">
      <div className="relative">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-secondary-400" />
        <input type="search" autoFocus value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder="Apellido de la familia, nombre del chico, documento o teléfono" aria-label="Buscar familia"
          className="w-full pl-11 pr-4 py-3.5 rounded-xl border bg-input border-input text-base text-heading placeholder:text-secondary-400" />
      </div>

      {hayBusqueda && (
        <div className="mt-3 bg-card border border-card rounded-xl overflow-hidden">
          {resultados.length === 0 && <p className="px-4 py-6 text-sm text-muted text-center">No hay ninguna familia que coincida con «{buscado}».</p>}
          {resultados.map((f) => {
            const deuda = f.cuenta?.deuda ?? 0;
            const aFavor = f.cuenta?.saldoAFavor ?? 0;
            return (
              <button key={f.id} type="button" onClick={() => onElegir(f.id)}
                className="w-full text-left flex items-center gap-3 px-4 py-3 border-b border-card last:border-b-0 hover-surface cursor-pointer">
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-heading truncate">Familia {f.nombre}{!f.activo && <span className="font-normal text-xs text-muted"> · dada de baja</span>}</p>
                  <p className="text-sm text-muted truncate">{listaDeSocios(f.socios)}</p>
                </div>
                <div className="text-right shrink-0">
                  {deuda > 0
                    ? <p className={`font-bold ${f.cuenta?.alDia ? 'text-heading' : 'text-danger-500'}`}>Debe {fmtMoney(deuda)}</p>
                    : <p className="font-semibold text-success-600">Al día</p>}
                  {aFavor > 0 && <p className="text-xs text-success-600">{fmtMoney(aFavor)} a favor</p>}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {!hayBusqueda && (
        <p className="mt-3 text-sm text-muted">
          Escribí al menos dos letras. Aparece lo que debe toda la familia, con todo listo para cobrar.
        </p>
      )}
    </div>
  );
}

// ─── Paso 2: confirmar y cobrar ──────────────────────────────

function CobrarAFamilia({ familiaId, onVolver }: { familiaId: number; onVolver: () => void }) {
  const [datos, setDatos] = useState<ParaCobrar | null>(null);
  const [error, setError] = useState('');
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [medios, setMedios] = useState<MedioForm[]>([]);
  /** true = el monto lo escribió la persona: no se recalcula solo al tildar cuotas */
  const montoTocado = useRef(false);
  const identificador = useRef(nuevoIdentificador());
  const [cobrando, setCobrando] = useState(false);
  const [recibo, setRecibo] = useState<Recibo | null>(null);

  const cargar = useCallback(() => {
    setError('');
    api.get(`/cobros/familia/${familiaId}`)
      .then(({ data }) => {
        const d: ParaCobrar = data.data;
        setDatos(d);
        setElegidas(new Set(d.pendientes.map((p) => p.id)));
        const aPagar = Math.max(0, redondear(d.deuda - d.saldo_a_favor));
        const medio = d.medios.some((m) => m.clave === d.ultimo_medio) ? d.ultimo_medio! : d.medios[0]?.clave ?? 'efectivo';
        setMedios([{ medio, monto: aPagar > 0 ? String(aPagar) : '', numero_operacion: '' }]);
        montoTocado.current = false;
        identificador.current = nuevoIdentificador();
      })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar lo que debe la familia.')));
  }, [familiaId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Agrupado por mes, del más viejo al más nuevo (así llega del servidor)
  const meses = useMemo(() => {
    const grupos: { clave: string; titulo: string; cuotas: Pendiente[] }[] = [];
    for (const p of datos?.pendientes ?? []) {
      const clave = `${p.anio}-${p.mes}`;
      const grupo = grupos.find((g) => g.clave === clave);
      if (grupo) grupo.cuotas.push(p);
      else grupos.push({ clave, titulo: periodoDe(p), cuotas: [p] });
    }
    return grupos;
  }, [datos]);

  const volver = (
    <button onClick={onVolver} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-body transition-colors cursor-pointer mb-4">
      <ArrowLeft size={16} /> Cobrarle a otra familia
    </button>
  );

  if (error) return <div>{volver}<div className="bg-card border border-card rounded-xl py-16 text-center text-danger-500 font-medium px-4">{error}</div></div>;
  if (!datos) return <div>{volver}<Spinner text="Cargando lo que debe..." /></div>;

  const hoy = hoyISO();
  const seleccionado = redondear(datos.pendientes.filter((p) => elegidas.has(p.id)).reduce((s, p) => s + p.saldo, 0));
  // Lo que la familia ya tenía a favor se usa primero
  const delSaldo = Math.min(datos.saldo_a_favor, seleccionado);
  const aPagar = redondear(seleccionado - delSaldo);
  const entregado = redondear(medios.reduce((s, m) => s + numero(m.monto), 0));
  const diferencia = redondear(entregado - aPagar);
  const todas = elegidas.size === datos.pendientes.length;

  const sincronizarMonto = (nuevas: Set<number>) => {
    if (montoTocado.current || medios.length !== 1) return;
    const sel = redondear(datos.pendientes.filter((p) => nuevas.has(p.id)).reduce((s, p) => s + p.saldo, 0));
    const pagar = Math.max(0, redondear(sel - Math.min(datos.saldo_a_favor, sel)));
    setMedios([{ ...medios[0], monto: pagar > 0 ? String(pagar) : '' }]);
  };

  const alternar = (id: number) => {
    const nuevas = new Set(elegidas);
    if (nuevas.has(id)) nuevas.delete(id); else nuevas.add(id);
    setElegidas(nuevas);
    sincronizarMonto(nuevas);
  };

  const alternarTodas = () => {
    const nuevas = todas ? new Set<number>() : new Set(datos.pendientes.map((p) => p.id));
    setElegidas(nuevas);
    sincronizarMonto(nuevas);
  };

  const cambiarMedio = (i: number, campo: keyof MedioForm, valor: string) => {
    if (campo === 'monto') montoTocado.current = true;
    setMedios(medios.map((m, n) => (n === i ? { ...m, [campo]: valor } : m)));
  };

  const agregarMedio = () => {
    const usado = new Set(medios.map((m) => m.medio));
    const otro = datos.medios.find((m) => !usado.has(m.clave))?.clave ?? datos.medios[0]?.clave ?? 'efectivo';
    const falta = Math.max(0, redondear(aPagar - entregado));
    montoTocado.current = true;
    setMedios([...medios, { medio: otro, monto: falta > 0 ? String(falta) : '', numero_operacion: '' }]);
  };

  const soloSaldo = aPagar === 0 && delSaldo > 0 && entregado === 0;
  // Con deuda a la vista hay que elegir al menos una cuota; sin deuda, lo entregado queda a cuenta
  const sinElegir = datos.pendientes.length > 0 && elegidas.size === 0;
  const puedeCobrar = !cobrando && !sinElegir && (entregado > 0 || soloSaldo) && medios.every((m) => numero(m.monto) > 0 || medios.length === 1);

  const cobrar = async () => {
    if (!puedeCobrar) return;
    setCobrando(true);
    try {
      if (soloSaldo) {
        // No entra plata: se paga con lo que la familia tenía a favor
        const { data } = await api.post(`/cobros/familia/${familiaId}/aplicar-saldo`, {});
        useToastStore.getState().success('Saldo a favor aplicado', data.message);
        cargar();
        return;
      }
      const cobro = {
        familia_id: familiaId,
        // Con todo tildado no hace falta nombrar las cuotas: el servidor toma todas las pendientes
        ...(datos.pendientes.length > 0 && !todas ? { cuota_ids: [...elegidas] } : {}),
        medios: medios.filter((m) => numero(m.monto) > 0).map((m) => ({ medio: m.medio, monto: numero(m.monto), numero_operacion: m.numero_operacion.trim() || null })),
        idempotencia: identificador.current,
      };
      let respuesta;
      try {
        respuesta = await api.post('/cobros', cobro);
      } catch (err) {
        // El número de operación ya figura en otro recibo: puede ser el mismo comprobante presentado dos veces
        const r = (err as { response?: { status?: number; data?: { codigo?: string; message?: string } } }).response;
        if (r?.status !== 409 || r.data?.codigo !== 'operacion_repetida') throw err;
        const cobrarIgual = await showConfirm({
          title: 'Ese número de operación ya se usó',
          message: r.data.message ?? 'El número de operación ya figura en otro recibo.',
          confirmText: 'Cobrar igual', variant: 'danger',
        });
        if (!cobrarIgual) return;
        respuesta = await api.post('/cobros', { ...cobro, confirmar_operacion_repetida: true });
      }
      setRecibo(respuesta.data.data);
    } catch (err) {
      useToastStore.getState().error('No se pudo cobrar', getErrorMessage(err));
      // La deuda pudo haber cambiado (otra persona cobró recién): se vuelve a leer
      if ((err as { response?: { status?: number } })?.response?.status === 409) cargar();
    } finally { setCobrando(false); }
  };

  // La familia no debe nada y deja plata: queda toda a favor
  const aCuentaPuro = datos.pendientes.length === 0 && entregado > 0;

  return (
    <div>
      {volver}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-heading">
            <Link to={`/familias?id=${datos.familia.id}`} className="hover:text-accent-500">Familia {datos.familia.nombre}</Link>
          </h2>
          <p className="text-sm text-muted">{datos.socios.map((s) => s.nombre).join(', ') || 'Sin socios activos'}</p>
        </div>
        {datos.responsable?.telefono && (
          <a href={`tel:${datos.responsable.telefono}`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-body">
            <Phone size={14} /> {datos.responsable.nombre} · {fmtTelefono(datos.responsable.telefono)}
          </a>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
        {/* Lo que debe */}
        <section className="lg:col-span-3 bg-card border border-card rounded-xl">
          <div className="flex items-center gap-3 px-4 py-3 border-b border-card">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Lo que debe</p>
            {datos.pendientes.length > 1 && (
              <button type="button" onClick={alternarTodas} className="ml-auto text-xs font-semibold text-accent-500 hover:text-accent-600 cursor-pointer">
                {todas ? 'Destildar todo' : 'Tildar todo'}
              </button>
            )}
          </div>
          {datos.pendientes.length === 0 && (
            <p className="px-4 py-8 text-sm text-center text-muted">
              <span className="block text-lg font-bold text-success-600 mb-1">Está al día</span>
              No tiene cuotas pendientes. Si igual deja plata, queda a favor para las próximas.
            </p>
          )}
          {meses.map((m) => (
            <div key={m.clave} className="border-b border-card last:border-b-0">
              <p className="px-4 pt-3 pb-1 text-sm font-bold text-heading">{m.titulo}</p>
              {m.cuotas.map((p) => (
                <label key={p.id} className="flex items-center gap-3 px-4 py-2 cursor-pointer hover-surface last:pb-3">
                  <input type="checkbox" checked={elegidas.has(p.id)} onChange={() => alternar(p.id)} className="w-4 h-4 accent-accent-500 cursor-pointer shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-body truncate">{p.alumno.nombre} <span className="text-muted">· {p.descripcion}</span></span>
                    <span className={`block text-xs ${p.vencimiento.substring(0, 10) < hoy ? 'text-danger-500' : 'text-muted'}`}>
                      {p.vencimiento.substring(0, 10) < hoy ? 'Venció' : 'Vence'} el {fmtFecha(p.vencimiento)}
                      {p.abonado > 0 ? ` · ya pagó ${fmtMoney(p.abonado)} de ${fmtMoney(p.monto_final)}` : ''}
                    </span>
                  </span>
                  <span className={`font-semibold tabular-nums ${elegidas.has(p.id) ? 'text-heading' : 'text-muted'}`}>{fmtMoney(p.saldo)}</span>
                </label>
              ))}
            </div>
          ))}
        </section>

        {/* Cómo paga */}
        <section className="lg:col-span-2 bg-card border border-card rounded-xl p-4 lg:sticky lg:top-4">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-body"><span>Elegido</span><span className="tabular-nums">{fmtMoney(seleccionado)}</span></div>
            {datos.saldo_a_favor > 0 && (
              <div className="flex justify-between text-success-600">
                <span>Tenía a favor{delSaldo < datos.saldo_a_favor ? ` (${fmtMoney(datos.saldo_a_favor)})` : ''}</span>
                <span className="tabular-nums">−{fmtMoney(delSaldo)}</span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-2 border-t border-card">
              <span className="font-bold text-heading">A pagar</span>
              <span className="text-3xl font-bold text-heading tabular-nums">{fmtMoney(aPagar)}</span>
            </div>
          </div>

          {!soloSaldo && (
            <div className="mt-4 space-y-2.5">
              {medios.map((m, i) => (
                <div key={i} className="space-y-1.5">
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      {i === 0 && <label htmlFor="cobro-medio-0" className={LABEL}>Cómo paga</label>}
                      <select id={`cobro-medio-${i}`} value={m.medio} onChange={(e) => cambiarMedio(i, 'medio', e.target.value)} className={`${INPUT} cursor-pointer`} aria-label="Medio de pago">
                        {datos.medios.map((x) => <option key={x.clave} value={x.clave}>{x.nombre}</option>)}
                      </select>
                    </div>
                    <div className="w-32">
                      {i === 0 && <label htmlFor="cobro-monto-0" className={LABEL}>Monto</label>}
                      <input id={`cobro-monto-${i}`} type="text" inputMode="decimal" value={m.monto} onChange={(e) => cambiarMedio(i, 'monto', e.target.value)}
                        className={`${INPUT} text-right font-bold`} placeholder="0" aria-label="Monto" />
                    </div>
                    {medios.length > 1 && (
                      <button type="button" onClick={() => setMedios(medios.filter((_, n) => n !== i))} className="tap-target rounded-lg hover-surface cursor-pointer" aria-label="Quitar este medio">
                        <X className="w-4 h-4 text-danger-400" />
                      </button>
                    )}
                  </div>
                  {m.medio !== 'efectivo' && (
                    <input type="text" value={m.numero_operacion} maxLength={60} onChange={(e) => cambiarMedio(i, 'numero_operacion', e.target.value)}
                      className={INPUT} placeholder="Número de operación (opcional)" aria-label="Número de operación" />
                  )}
                  {datos.medios.find((x) => x.clave === m.medio)?.requiere_verificacion && (
                    <p className="text-xs text-muted">Queda «a verificar» hasta que tesorería confirme que llegó al banco.</p>
                  )}
                </div>
              ))}
              {medios.length < Math.min(4, datos.medios.length) && (
                <button type="button" onClick={agregarMedio} className="inline-flex items-center gap-1 text-xs text-accent-500 hover:text-accent-600 font-semibold cursor-pointer">
                  <Plus size={13} /> Paga una parte con otro medio
                </button>
              )}
            </div>
          )}

          <p className="mt-3 text-sm min-h-[2.5rem]">
            {soloSaldo ? <span className="text-success-600 font-semibold">Se paga con lo que la familia tenía a favor: no entra plata.</span>
              : sinElegir ? <span className="text-muted">Tildá al menos una cuota para cobrar.</span>
              : entregado === 0 ? <span className="text-muted">Indicá cuánto entrega.</span>
                : aCuentaPuro ? <span className="text-body">Los <span className="font-bold">{fmtMoney(entregado)}</span> quedan a favor de la familia.</span>
                  : diferencia < 0 ? <span className="text-body">Pago parcial: queda debiendo <span className="font-bold text-danger-500">{fmtMoney(-diferencia)}</span>. Se paga de la cuota más vieja a la más nueva.</span>
                    : diferencia > 0 ? <span className="text-body">Paga de más: <span className="font-bold text-success-600">{fmtMoney(diferencia)}</span> quedan a favor y se aplican solos a sus próximas cuotas.</span>
                      : <span className="text-muted">Cancela todo lo elegido.</span>}
          </p>

          <button type="button" onClick={cobrar} disabled={!puedeCobrar}
            className="mt-2 w-full inline-flex items-center justify-center gap-2 py-3.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white text-base font-bold rounded-xl shadow-lg shadow-accent-500/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
            <HandCoins className="w-5 h-5" />
            {cobrando ? 'Cobrando...' : soloSaldo ? 'Usar el saldo a favor' : `Cobrar ${entregado > 0 ? fmtMoney(entregado) : ''}`}
          </button>
          <p className="mt-2 text-xs text-muted text-center">Sale el recibo, que se puede imprimir o mandar por WhatsApp.</p>
        </section>
      </div>

      {recibo && (
        <ReciboModal recibo={recibo} recienEmitido
          onClose={() => { setRecibo(null); cargar(); }}
          onCambio={() => { /* si lo anulan desde acá, al cerrar se vuelve a leer la deuda */ }} />
      )}
    </div>
  );
}

// ─── La página ───────────────────────────────────────────────

export default function CobrarPage() {
  const puedeCobrar = usePuede('cuotas.cobrar');
  const [params, setParams] = useSearchParams();
  const familia = Number(params.get('familia')) || null;

  return (
    <div className="animate-slideUp space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-heading">Cobrar</h1>
        <p className="text-sm text-muted mt-0.5">Buscá la familia, confirmá lo que debe y sale el recibo</p>
      </div>

      {!puedeCobrar ? (
        <div className="bg-card border border-card rounded-xl py-12 text-center text-muted px-4 text-sm">Tu usuario puede ver las cuotas pero no cobrar.</div>
      ) : familia ? (
        <CobrarAFamilia key={familia} familiaId={familia} onVolver={() => setParams({}, { replace: false })} />
      ) : (
        <BuscarFamilia onElegir={(id) => setParams({ familia: String(id) })} />
      )}

      {puedeCobrar && !familia && (
        <p className="text-sm">
          <Link to="/cuotas" className={BTN_SECUNDARIO}>Ver quiénes deben</Link>
        </p>
      )}
    </div>
  );
}
