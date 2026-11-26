import { useState } from 'react';
import Modal from '../../../shared/components/Modal';
import type { Cuota } from '../types';
import type { PagoForm } from '../hooks/useTesoreriaCuotas';
import { MESES, METODO_ICONS, METODO_LABELS, METODOS_PAGO, fmtMoney, saldoDeCuota } from '../types';
import { Banknote } from 'lucide-react';

interface Props {
  cuota: Cuota;
  loading: boolean;
  onClose: () => void;
  onSubmit: (cuotaId: number, form: PagoForm) => void;
}

export default function PagoModal({ cuota, loading, onClose, onSubmit }: Props) {
  const { abonado, saldo } = saldoDeCuota(cuota);

  const [form, setForm] = useState<PagoForm>({
    monto_abonado: String(saldo),
    metodo_pago: 'efectivo',
    observaciones: '',
  });

  const monto = parseFloat(form.monto_abonado.replace(',', '.'));
  const error = !form.monto_abonado ? ''
    : isNaN(monto) || monto <= 0 ? 'Ingresá un monto mayor a 0'
    : monto > saldo ? `No puede superar el saldo pendiente (${fmtMoney(saldo)})`
    : '';
  const esParcial = !error && !isNaN(monto) && monto > 0 && monto < saldo;

  return (
    <Modal open onClose={onClose} title="Registrar Pago" maxWidth="max-w-md">
      <form onSubmit={e => { e.preventDefault(); if (!error && form.monto_abonado && !loading) onSubmit(cuota.id, form); }}>
        <p className="text-muted text-sm mb-4 -mt-4">
          {cuota.inscripcion.alumno.apellido}, {cuota.inscripcion.alumno.nombre} · {cuota.inscripcion.taller.nombre} · {MESES[cuota.mes]} {cuota.anio}
        </p>

        <div className="bg-surface rounded-xl px-4 py-3 mb-5 flex items-center justify-between gap-3 text-sm">
          <div>
            <p className="text-xs text-muted font-semibold uppercase">Saldo pendiente</p>
            <p className="text-xl font-bold text-heading">{fmtMoney(saldo)}</p>
          </div>
          {abonado > 0 && (
            <p className="text-xs text-muted text-right">Cuota {fmtMoney(cuota.monto_final)}<br />ya abonó {fmtMoney(abonado)}</p>
          )}
        </div>

        <div className="space-y-5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="pago-monto" className="block text-xs font-bold text-muted uppercase tracking-wider">Monto a abonar ($)</label>
              {monto !== saldo && (
                <button type="button" onClick={() => setForm({ ...form, monto_abonado: String(saldo) })}
                  className="text-xs font-semibold text-accent-500 hover:text-accent-600 cursor-pointer">Pagar el total</button>
              )}
            </div>
            <input id="pago-monto" type="number" inputMode="decimal" step="0.01" min="0" max={saldo} value={form.monto_abonado}
              onChange={e => setForm({ ...form, monto_abonado: e.target.value })}
              className={`w-full py-2.5 px-3 rounded-lg border bg-input text-body text-base font-semibold ${error ? 'border-danger-400' : 'border-input'}`} />
            {error && <p className="mt-1 text-xs text-danger-500">{error}</p>}
            {esParcial && <p className="mt-1 text-xs text-warning-600">Pago parcial: quedan {fmtMoney(saldo - monto)} pendientes.</p>}
          </div>
          <div>
            <span className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">Método de pago</span>
            <div className="flex gap-2" role="radiogroup" aria-label="Método de pago">
              {METODOS_PAGO.map(m => {
                const Icon = METODO_ICONS[m] || Banknote;
                const activo = form.metodo_pago === m;
                return (
                  <button key={m} type="button" role="radio" aria-checked={activo} onClick={() => setForm({ ...form, metodo_pago: m })}
                    className={`flex-1 flex flex-col items-center gap-1.5 py-3 rounded-xl border font-medium text-xs transition-all cursor-pointer ${activo
                        ? 'border-accent-400 bg-accent-50 text-accent-700'
                        : 'border-card text-muted hover-surface'
                      }`}>
                    <Icon className="w-5 h-5" />
                    {METODO_LABELS[m]}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label htmlFor="pago-obs" className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">Observaciones (opcional)</label>
            <textarea id="pago-obs" value={form.observaciones} onChange={e => setForm({ ...form, observaciones: e.target.value })}
              rows={2} maxLength={500} placeholder="Ej: N° de comprobante de la transferencia"
              className="w-full py-2.5 px-3 rounded-lg border border-input bg-input text-body text-sm font-medium resize-none placeholder:text-secondary-400" />
          </div>
        </div>
        <div className="flex gap-3 mt-8">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
            Cancelar
          </button>
          <button type="submit" disabled={loading || !form.monto_abonado || Boolean(error)}
            className="flex-1 py-2.5 rounded-xl bg-success-500 hover:bg-success-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
            {loading ? 'Registrando...' : 'Registrar Pago'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
