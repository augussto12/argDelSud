import { useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, ArrowLeftRight, ChevronDown } from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { getErrorMessage, getFieldErrors } from '../../shared/utils/apiError';
import { hoyISO } from '../../shared/utils/format';
import { BTN_PRIMARIO, BTN_SECUNDARIO, COMPROBANTES, INPUT, LABEL, cuentasEnOrden, nombreDeMes, primerDiaAbierto, type Config, type TipoMovimiento } from './tipos';

interface Props {
  tipoInicial: TipoMovimiento;
  config: Config;
  onClose: () => void;
  onGuardado: () => void;
}

const TIPOS: { clave: TipoMovimiento; texto: string; icono: typeof ArrowDownCircle; color: string }[] = [
  { clave: 'ingreso', texto: 'Ingreso', icono: ArrowDownCircle, color: 'text-success-600' },
  { clave: 'egreso', texto: 'Egreso', icono: ArrowUpCircle, color: 'text-danger-500' },
  { clave: 'transferencia', texto: 'Entre cajas', icono: ArrowLeftRight, color: 'text-accent-500' },
];

// Lo último que se usó: la próxima carga arranca con la misma caja
const CLAVE_CAJA = 'tesoreria.ultima_caja';

/**
 * Carga de un movimiento. Lo indispensable son tres datos: monto, cuenta y caja.
 * Lo demás (fecha, centro, comprobante, detalle) está plegado y tiene valor por defecto.
 */
export default function MovimientoModal({ tipoInicial, config, onClose, onGuardado }: Props) {
  const cajas = config.cajas.filter((c) => c.activo);
  const centros = config.centros.filter((c) => c.activo);
  const cajaRecordada = Number(localStorage.getItem(CLAVE_CAJA));

  const [tipo, setTipo] = useState<TipoMovimiento>(tipoInicial);
  const [monto, setMonto] = useState('');
  const [cuentaId, setCuentaId] = useState('');
  const [cajaId, setCajaId] = useState(String(cajas.find((c) => c.id === cajaRecordada)?.id ?? cajas[0]?.id ?? ''));
  const [destinoId, setDestinoId] = useState('');
  const [fecha, setFecha] = useState(hoyISO());
  const [centroId, setCentroId] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [comprobante, setComprobante] = useState('');
  const [numero, setNumero] = useState('');
  const [verMas, setVerMas] = useState(false);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);

  const esTransferencia = tipo === 'transferencia';
  const cuentas = esTransferencia ? [] : cuentasEnOrden(config.cuentas, tipo);

  const cambiarTipo = (t: TipoMovimiento) => { setTipo(t); setCuentaId(''); setErrores({}); };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    const valor = Number(monto.replace(',', '.'));
    const faltan: Record<string, string> = {};
    if (!valor || valor <= 0) faltan.monto = 'Ingresá un monto mayor a cero';
    if (!cajaId) faltan.caja_id = 'Elegí la caja';
    if (esTransferencia && !destinoId) faltan.caja_destino_id = 'Elegí a qué caja va';
    if (!esTransferencia && !cuentaId) faltan.cuenta_id = 'Elegí la cuenta';
    if (Object.keys(faltan).length) { setErrores(faltan); return; }

    setGuardando(true);
    try {
      await api.post('/tesoreria/movimientos', {
        tipo,
        monto: valor,
        caja_id: Number(cajaId),
        fecha,
        ...(esTransferencia ? { caja_destino_id: Number(destinoId) } : { cuenta_id: Number(cuentaId) }),
        ...(centroId ? { centro_id: Number(centroId) } : {}),
        ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
        ...(!esTransferencia && comprobante ? { comprobante_tipo: comprobante, comprobante_numero: numero.trim() } : {}),
      });
      localStorage.setItem(CLAVE_CAJA, cajaId);
      useToastStore.getState().success(esTransferencia ? 'Transferencia registrada' : tipo === 'ingreso' ? 'Ingreso registrado' : 'Egreso registrado');
      onGuardado();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) setErrores(porCampo);
      else useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  const error = (campo: string) => errores[campo] && <p className="text-xs text-danger-500 mt-1">{errores[campo]}</p>;

  // El saldo de una caja se cuenta desde la fecha de su saldo inicial: lo anterior queda registrado pero no lo mueve
  const anteriorAlSaldo = [cajaId, esTransferencia ? destinoId : '']
    .map((id) => cajas.find((c) => String(c.id) === id))
    .some((c) => c && fecha < c.fecha_saldo_inicial.slice(0, 10));

  return (
    <Modal open onClose={onClose} title="Nuevo movimiento">
      <form onSubmit={guardar} className="space-y-4">
        <div className="grid grid-cols-3 gap-1 bg-card border border-card rounded-xl p-1">
          {TIPOS.map((t) => (
            <button key={t.clave} type="button" onClick={() => cambiarTipo(t.clave)}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${tipo === t.clave ? 'bg-accent-500 text-white' : 'text-muted hover-surface'}`}>
              <t.icono size={16} className={tipo === t.clave ? '' : t.color} /> {t.texto}
            </button>
          ))}
        </div>

        <div>
          <label className={LABEL}>Monto</label>
          <input className={`${INPUT} text-lg`} inputMode="decimal" autoFocus placeholder="0" value={monto}
            onChange={(e) => setMonto(e.target.value.replace(/[^0-9.,]/g, ''))} />
          {error('monto')}
        </div>

        {!esTransferencia && (
          <div>
            <label className={LABEL}>Cuenta</label>
            <select className={INPUT} value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
              <option value="">Elegí la cuenta…</option>
              {cuentas.map(({ cuenta, nivel }) => (
                <option key={cuenta.id} value={cuenta.id}>{nivel ? '— ' : ''}{cuenta.nombre}</option>
              ))}
            </select>
            {error('cuenta_id')}
          </div>
        )}

        <div className={esTransferencia ? 'grid grid-cols-2 gap-3' : ''}>
          <div>
            <label className={LABEL}>{esTransferencia ? 'Sale de' : tipo === 'ingreso' ? 'Entra a la caja' : 'Sale de la caja'}</label>
            <select className={INPUT} value={cajaId} onChange={(e) => setCajaId(e.target.value)}>
              {cajas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            {error('caja_id')}
          </div>
          {esTransferencia && (
            <div>
              <label className={LABEL}>Va a</label>
              <select className={INPUT} value={destinoId} onChange={(e) => setDestinoId(e.target.value)}>
                <option value="">Elegí la caja…</option>
                {cajas.filter((c) => String(c.id) !== cajaId).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
              {error('caja_destino_id')}
            </div>
          )}
        </div>

        <button type="button" onClick={() => setVerMas(!verMas)} className="inline-flex items-center gap-1 text-sm font-semibold text-accent-500 cursor-pointer">
          <ChevronDown size={16} className={`transition-transform ${verMas ? 'rotate-180' : ''}`} /> {verMas ? 'Menos datos' : 'Más datos: fecha, detalle, comprobante'}
        </button>

        {verMas && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL}>Fecha</label>
                <input type="date" className={INPUT} value={fecha} min={primerDiaAbierto(config.cerradoHasta)} max={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
                {error('fecha')}
                {config.cerradoHasta && <p className="text-xs text-muted mt-1">Tesorería está cerrada hasta {nombreDeMes(config.cerradoHasta)}.</p>}
                {anteriorAlSaldo && <p className="text-xs text-warning-600 mt-1">Es anterior al saldo inicial de la caja: queda registrado, pero no cambia el saldo.</p>}
              </div>
              <div>
                <label className={LABEL}>Centro</label>
                <select className={INPUT} value={centroId} onChange={(e) => setCentroId(e.target.value)}>
                  <option value="">Sin centro</option>
                  {centros.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className={LABEL}>Detalle</label>
              <input className={INPUT} maxLength={300} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej.: alquiler de cancha de noviembre" />
            </div>
            {!esTransferencia && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL}>Comprobante</label>
                  <select className={INPUT} value={comprobante} onChange={(e) => setComprobante(e.target.value)}>
                    <option value="">No indicar</option>
                    {COMPROBANTES.map(([clave, texto]) => <option key={clave} value={clave}>{texto}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL}>Número</label>
                  <input className={INPUT} maxLength={40} value={numero} disabled={!comprobante || comprobante === 'sin_comprobante'} onChange={(e) => setNumero(e.target.value)} />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={`${BTN_PRIMARIO} flex-1`}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}
