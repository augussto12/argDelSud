import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer, MessageCircle, Mail, ExternalLink, Ban, CheckCircle2 } from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtFecha, fmtFechaDeTimestamp, fmtHoraDeTimestamp, fmtMoney } from '../../shared/utils/format';
import { linkWhatsApp } from '../familias/tipos';
import { BTN_PRIMARIO, BTN_SECUNDARIO, INPUT, LABEL, linkMailDeRecibo, mensajeDeRecibo, numeroDeRecibo, periodoDe, urlDeRecibo, type Recibo } from './tipos';

interface Props {
  recibo: Recibo;
  /** true = se acaba de emitir: se muestra la confirmación del cobro */
  recienEmitido?: boolean;
  onClose: () => void;
  /** Se llama cuando el recibo cambió (se anuló) */
  onCambio?: (recibo: Recibo) => void;
}

/** Un recibo: qué se pagó, cómo, y qué se puede hacer con él (imprimir, mandarlo, anularlo). */
export default function ReciboModal({ recibo: inicial, recienEmitido = false, onClose, onCambio }: Props) {
  const puedeAnular = usePuede('cuotas.anular_cobro');
  const [recibo, setRecibo] = useState(inicial);
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const telefono = recibo.responsable?.telefono ?? null;
  const email = recibo.responsable?.email ?? null;

  const anular = async () => {
    if (motivo.trim().length < 5 || guardando) return;
    setGuardando(true);
    try {
      const { data } = await api.post(`/cobros/recibos/${recibo.id}/anular`, { motivo: motivo.trim() });
      useToastStore.getState().success('Recibo anulado', data.message);
      setRecibo(data.data);
      setAnulando(false);
      onCambio?.(data.data);
    } catch (err) {
      useToastStore.getState().error('No se pudo anular', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  return (
    <Modal open onClose={onClose} title={`Recibo ${numeroDeRecibo(recibo.numero)}`} maxWidth="max-w-lg">
      {recienEmitido && !recibo.anulado && (
        <div className="flex items-center gap-2.5 border-2 border-success-400 rounded-xl px-4 py-3 -mt-2 mb-4">
          <CheckCircle2 className="w-5 h-5 text-success-500 shrink-0" />
          <p className="text-sm font-semibold text-body">Cobro registrado. Ya entró a tesorería.</p>
        </div>
      )}
      {recibo.anulado && (
        <div className="border-2 border-danger-400 rounded-xl px-4 py-3 -mt-2 mb-4">
          <p className="text-sm font-bold text-danger-500">Recibo anulado</p>
          <p className="text-sm text-body mt-0.5">{recibo.motivo_anulacion}</p>
          <p className="text-xs text-muted mt-0.5">
            {recibo.anulado_por?.nombre ? `Lo anuló ${recibo.anulado_por.nombre}` : 'Anulado'}
            {recibo.anulado_at ? ` el ${fmtFechaDeTimestamp(recibo.anulado_at)} a las ${fmtHoraDeTimestamp(recibo.anulado_at)}` : ''}. Su número no se vuelve a usar.
          </p>
        </div>
      )}

      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <Link to={`/familias?id=${recibo.familia.id}`} className="font-bold text-heading hover:text-accent-500">Familia {recibo.familia.nombre}</Link>
          <p className="text-xs text-muted">
            {fmtFecha(recibo.fecha)}{recibo.registrado_por ? ` · lo cobró ${recibo.registrado_por.nombre}` : ''}
          </p>
        </div>
        <p className={`text-2xl font-bold shrink-0 ${recibo.anulado ? 'text-muted line-through' : 'text-heading'}`}>{fmtMoney(recibo.total)}</p>
      </div>

      <div className="border border-card rounded-xl">
        {recibo.items.length === 0 && <p className="px-3.5 py-3 text-sm text-muted">Todo lo entregado quedó a cuenta.</p>}
        {recibo.items.map((i) => (
          <div key={i.cuota_id} className="flex items-center gap-3 px-3.5 py-2 border-b border-card last:border-b-0 text-sm">
            <div className="flex-1 min-w-0">
              <p className="text-body truncate">{i.alumno.split(' ')[0]} <span className="text-muted">· {i.descripcion}</span></p>
              <p className="text-xs text-muted">{periodoDe(i)}</p>
            </div>
            <p className="font-semibold text-heading tabular-nums">{fmtMoney(i.monto)}</p>
          </div>
        ))}
        {recibo.a_cuenta > 0 && (
          <div className="flex items-center gap-3 px-3.5 py-2 border-t border-card text-sm">
            <div className="flex-1 min-w-0">
              <p className="text-body">Pago a cuenta</p>
              <p className="text-xs text-muted">
                {recibo.aplicaciones.length > 0
                  ? `Ya se usó en ${recibo.aplicaciones.map((a) => `${a.alumno.split(' ')[0]} · ${a.descripcion} (${fmtMoney(a.monto)})`).join(', ')}.`
                  : 'Queda a favor de la familia: se aplica solo a sus próximas cuotas.'}
                {recibo.aplicaciones.length > 0 && recibo.saldo_disponible > 0 ? ` Quedan ${fmtMoney(recibo.saldo_disponible)} a favor.` : ''}
              </p>
            </div>
            <p className="font-semibold text-heading tabular-nums">{fmtMoney(recibo.a_cuenta)}</p>
          </div>
        )}
      </div>

      <p className="text-xs text-muted mt-2.5">
        Pagó con {recibo.medios.map((m) => `${m.nombre.toLowerCase()} (${fmtMoney(m.monto)}${m.numero_operacion ? `, operación ${m.numero_operacion}` : ''})`).join(' y ')}.
        {recibo.observaciones ? ` ${recibo.observaciones}` : ''}
      </p>
      {!recibo.anulado && recibo.medios.some((m) => m.a_verificar) && (
        <p className="text-xs font-semibold text-warning-600 mt-1">Transferencia a verificar: tesorería todavía no confirmó que llegó al banco.</p>
      )}

      {anulando ? (
        <form onSubmit={(e) => { e.preventDefault(); anular(); }} className="mt-5 border border-card rounded-xl p-3.5">
          <label htmlFor="recibo-motivo" className={LABEL}>Por qué se anula</label>
          <input id="recibo-motivo" type="text" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} className={INPUT}
            placeholder="Ej: se cargó a otra familia, transferencia rechazada" />
          <p className="text-xs text-muted mt-1.5">
            Las cuotas de este recibo vuelven a quedar pendientes y la plata sale de tesorería con un movimiento de anulación. El recibo no se borra.
          </p>
          <div className="flex gap-2 mt-3 justify-end">
            <button type="button" onClick={() => setAnulando(false)} className={BTN_SECUNDARIO}>No anular</button>
            <button type="submit" disabled={motivo.trim().length < 5 || guardando}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-danger-500 hover:bg-danger-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50">
              {guardando ? 'Anulando...' : 'Anular el recibo'}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2 mt-6">
          <a href={`${urlDeRecibo(recibo.codigo)}?imprimir=1`} target="_blank" rel="noreferrer" className={BTN_PRIMARIO}><Printer className="w-4 h-4" /> Imprimir</a>
          {telefono ? (
            <a href={linkWhatsApp(telefono, mensajeDeRecibo(recibo))} target="_blank" rel="noreferrer" className={BTN_SECUNDARIO} title={`Se abre tu WhatsApp con el recibo listo para mandarle a ${recibo.responsable?.nombre}`}>
              <MessageCircle className="w-4 h-4 text-success-500" /> WhatsApp
            </a>
          ) : (
            <span className={`${BTN_SECUNDARIO} opacity-50 cursor-not-allowed`} title="La familia no tiene un teléfono cargado"><MessageCircle className="w-4 h-4" /> WhatsApp</span>
          )}
          {email ? (
            <a href={linkMailDeRecibo(email, recibo)} className={BTN_SECUNDARIO} title={`Se abre tu correo con el recibo listo para mandarle a ${email}`}>
              <Mail className="w-4 h-4 text-accent-500" /> Mail
            </a>
          ) : (
            <span className={`${BTN_SECUNDARIO} opacity-50 cursor-not-allowed`} title="La familia no tiene un mail cargado"><Mail className="w-4 h-4" /> Mail</span>
          )}
          <a href={urlDeRecibo(recibo.codigo)} target="_blank" rel="noreferrer" className={BTN_SECUNDARIO}><ExternalLink className="w-4 h-4" /> Ver</a>
          {puedeAnular && !recibo.anulado && (
            <button onClick={() => setAnulando(true)} className="ml-auto inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-semibold text-danger-500 hover:text-danger-600 cursor-pointer">
              <Ban className="w-4 h-4" /> Anular
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
