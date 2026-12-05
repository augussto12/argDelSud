import { usePuede } from '../../../shared/hooks/useAuthStore';
import Modal from '../../../shared/components/Modal';
import type { Cuota } from '../types';
import { MESES, METODO_ICONS, METODO_LABELS, fmtMoney, estadoBadge, saldoDeCuota } from '../types';
import { fmtFecha, fmtFechaDeTimestamp, fmtHoraDeTimestamp } from '../../../shared/utils/format';
import { CreditCard, Undo2 } from 'lucide-react';

interface Props {
  cuota: Cuota;
  onClose: () => void;
  onPagar: () => void;
  onAnularPago: (pagoId: number) => void;
}

export default function DetalleCuotaModal({ cuota, onClose, onPagar, onAnularPago }: Props) {
  const puedeCobrar = usePuede('cuotas.cobrar');
  const puedeAnular = usePuede('cuotas.anular_cobro');
  const { abonado, saldo } = saldoDeCuota(cuota);
  const tieneDescuento = parseFloat(cuota.descuento_aplicado) > 0;

  return (
    <Modal open onClose={onClose} title="Detalle de Cuota">
      <div className="flex items-start justify-between gap-3 mb-5 -mt-4">
        <p className="text-muted text-sm">
          {cuota.alumno.apellido}, {cuota.alumno.nombre} · {cuota.descripcion}<br />
          <span className="font-semibold text-body">{MESES[cuota.mes]} {cuota.anio}</span>
          {cuota.vencimiento && <span> · vence el {fmtFecha(cuota.vencimiento)}</span>}
        </p>
        {estadoBadge(cuota.estado)}
      </div>

      <div className="grid grid-cols-3 gap-3 mb-3">
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">Original</p>
          <p className="text-lg font-bold text-heading">{fmtMoney(cuota.monto_original)}</p>
        </div>
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">Descuento</p>
          <p className={`text-lg font-bold ${tieneDescuento ? 'text-success-600' : 'text-muted'}`}>{tieneDescuento ? `-${fmtMoney(cuota.descuento_aplicado)}` : '—'}</p>
        </div>
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">A pagar</p>
          <p className="text-lg font-bold text-heading">{fmtMoney(cuota.monto_final)}</p>
        </div>
      </div>
      {cuota.descuento_detalle && (
        <p className="text-sm text-body bg-surface rounded-xl px-3.5 py-2.5 mb-3">
          <span className="text-xs text-muted font-semibold uppercase block mb-0.5">Por qué paga esto</span>
          {cuota.descuento_detalle}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 mb-6">
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">Abonado</p>
          <p className="text-lg font-bold text-success-600">{fmtMoney(abonado)}</p>
        </div>
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">Saldo</p>
          <p className={`text-lg font-bold ${saldo > 0 ? 'text-danger-600' : 'text-heading'}`}>{fmtMoney(saldo)}</p>
        </div>
      </div>

      <h4 className="text-sm font-bold text-heading mb-3">Pagos registrados</h4>
      {cuota.pagos.length === 0 ? (
        <p className="text-sm text-muted py-2">Todavía no se registraron pagos para esta cuota.</p>
      ) : (
        <div className="space-y-2">
          {cuota.pagos.map(p => {
            const Icon = METODO_ICONS[p.metodo_pago] || CreditCard;
            return (
              <div key={p.id} className={`flex items-center justify-between gap-3 bg-surface rounded-lg px-4 py-2.5 ${p.anulado ? 'opacity-70' : ''}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${p.anulado ? 'text-muted' : 'text-success-500'}`} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-heading">
                      <span className={p.anulado ? 'line-through' : ''}>{fmtMoney(p.monto_abonado)}</span>{' '}
                      <span className="text-xs font-normal text-muted">· {METODO_LABELS[p.metodo_pago] ?? p.metodo_pago}</span>
                    </p>
                    <p className="text-xs text-muted truncate">
                      {fmtFechaDeTimestamp(p.creado_at)} {fmtHoraDeTimestamp(p.creado_at)} hs{p.observaciones ? ` · ${p.observaciones}` : ''}
                    </p>
                  </div>
                </div>
                {/* Baja lógica: el pago anulado sigue a la vista, pero ya no cuenta en el saldo */}
                {p.anulado ? (
                  <span className="shrink-0 text-right">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-danger-100 text-danger-700">Anulado</span>
                    {p.anulado_at && <span className="block text-[11px] text-muted mt-0.5">{fmtFechaDeTimestamp(p.anulado_at)}</span>}
                  </span>
                ) : puedeAnular && cuota.estado !== 'anulada' && (
                  <button onClick={() => onAnularPago(p.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg text-xs font-semibold text-danger-500 hover-surface transition-colors cursor-pointer shrink-0" title="Anular este pago (si se cargó por error)">
                    <Undo2 className="w-4 h-4" /> Anular
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex gap-3 mt-6">
        {puedeCobrar && cuota.estado === 'pendiente' && (
          <button onClick={onPagar} className="flex-1 py-2.5 rounded-xl bg-success-500 hover:bg-success-600 text-white font-semibold transition-colors cursor-pointer text-sm">
            Registrar Pago
          </button>
        )}
        <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
          Cerrar
        </button>
      </div>
    </Modal>
  );
}
