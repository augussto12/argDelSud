import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, ShieldCheck, ShieldX } from 'lucide-react';
import api from '../../shared/api/client';
import SpinnerIcon from '../../shared/components/SpinnerIcon';
import { MESES, fmtFecha, fmtFechaDeTimestamp, fmtHoraDeTimestamp, fmtMoney } from '../../shared/utils/format';
import escudo from '../../assets/argdelsur.png';
import { numeroDeRecibo } from './tipos';

interface ReciboPublico {
  numero: number;
  fecha: string;
  total: number;
  familia: string;
  anulado: boolean;
  items: { alumno: string; descripcion: string; mes: number; anio: number; monto: number }[];
  medios: { nombre: string; monto: number }[];
  /** Hay una transferencia que el club todavía no confirmó contra el banco */
  a_verificar?: boolean;
  a_cuenta: number;
  verificadoAt: string;
}

/**
 * El recibo, en una página pública: es lo que abre el QR, lo que se manda por WhatsApp y lo
 * que se imprime. No pide login y muestra lo mínimo (nombres de pila, sin documentos).
 * Va siempre en claro, sobre blanco: tiene que salir bien en papel.
 */
export default function ReciboPublicoPage() {
  const { codigo } = useParams();
  const [params] = useSearchParams();
  const [recibo, setRecibo] = useState<ReciboPublico | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'invalido' | 'error'>('cargando');

  useEffect(() => {
    document.title = 'Recibo · Argentinos del Sud';
    let cancelado = false;
    api.get(`/cobros/verificar/${codigo}`)
      .then(({ data }) => { if (!cancelado) { setRecibo(data.data); setEstado('ok'); } })
      .catch((err) => { if (!cancelado) setEstado(err?.response?.status === 404 ? 'invalido' : 'error'); });
    return () => { cancelado = true; };
  }, [codigo]);

  // Con ?imprimir=1 se abre directo el diálogo de impresión (desde el botón "Imprimir" del sistema)
  useEffect(() => {
    if (estado !== 'ok' || params.get('imprimir') !== '1') return;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [estado, params]);

  if (estado === 'cargando') {
    return <div className="min-h-screen bg-slate-100 flex items-center justify-center text-slate-500"><SpinnerIcon className="w-6 h-6" /></div>;
  }

  if (estado !== 'ok' || !recibo) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-8 max-w-sm text-center">
          <ShieldX className="w-12 h-12 text-red-500 mx-auto mb-3" />
          <h1 className="text-lg font-bold text-slate-900">{estado === 'invalido' ? 'Recibo inválido' : 'No se pudo verificar'}</h1>
          <p className="text-sm text-slate-600 mt-1">
            {estado === 'invalido'
              ? 'Este código no corresponde a ningún recibo del club. Si te lo dieron como comprobante de pago, consultá en la secretaría.'
              : 'Revisá tu conexión y volvé a intentar.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4 print:bg-white print:p-0">
      <div className="bg-white text-slate-900 rounded-2xl shadow max-w-md mx-auto p-6 print:shadow-none print:rounded-none print:max-w-none">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-200">
          <img src={escudo} alt="" className="w-12 h-12 object-contain" />
          <div className="flex-1 min-w-0">
            <p className="font-bold leading-tight">Club Argentinos del Sud</p>
            <p className="text-xs text-slate-500">Recibo de pago</p>
          </div>
          <div className="text-right">
            <p className="font-bold tabular-nums">{numeroDeRecibo(recibo.numero)}</p>
            <p className="text-xs text-slate-500">{fmtFecha(recibo.fecha)}</p>
          </div>
        </div>

        {recibo.anulado && (
          <p className="mt-4 border-2 border-red-500 text-red-600 font-bold text-center rounded-lg py-2 uppercase tracking-wider">Recibo anulado</p>
        )}

        <p className="text-sm mt-4">Recibimos de la <span className="font-bold">familia {recibo.familia}</span>:</p>

        <table className="w-full text-sm mt-2">
          <tbody>
            {recibo.items.map((i, n) => (
              <tr key={n} className="border-b border-slate-100">
                <td className="py-2 pr-2">
                  {i.alumno} · {i.descripcion}
                  <span className="block text-xs text-slate-500">{MESES[i.mes]} {i.anio}</span>
                </td>
                <td className="py-2 text-right font-semibold tabular-nums whitespace-nowrap">{fmtMoney(i.monto)}</td>
              </tr>
            ))}
            {recibo.a_cuenta > 0 && (
              <tr className="border-b border-slate-100">
                <td className="py-2 pr-2">Pago a cuenta<span className="block text-xs text-slate-500">Queda a favor para las próximas cuotas</span></td>
                <td className="py-2 text-right font-semibold tabular-nums whitespace-nowrap">{fmtMoney(recibo.a_cuenta)}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td className="pt-3 font-bold">Total</td>
              <td className={`pt-3 text-right text-xl font-bold tabular-nums ${recibo.anulado ? 'line-through text-slate-400' : ''}`}>{fmtMoney(recibo.total)}</td>
            </tr>
          </tfoot>
        </table>

        <p className="text-xs text-slate-500 mt-2">
          {recibo.medios.map((m) => `${m.nombre}: ${fmtMoney(m.monto)}`).join(' · ')}
        </p>
        {recibo.a_verificar && !recibo.anulado && (
          <p className="text-xs text-slate-500 mt-1">El pago por transferencia queda sujeto a que el club verifique su acreditación.</p>
        )}

        <div className="flex items-center gap-4 mt-5 pt-4 border-t border-slate-200">
          <QRCodeSVG value={window.location.origin + window.location.pathname} size={84} level="M" marginSize={0} title="Código QR del recibo" />
          <div className="text-xs text-slate-600 min-w-0">
            <p className={`flex items-center gap-1 font-bold ${recibo.anulado ? 'text-red-600' : 'text-emerald-700'}`}>
              {recibo.anulado ? <ShieldX className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
              {recibo.anulado ? 'Anulado: no vale como comprobante' : 'Recibo válido'}
            </p>
            <p className="mt-1">Escaneá el código para verificarlo en el sitio del club.</p>
            <p className="mt-1 text-slate-400">Verificado el {fmtFechaDeTimestamp(recibo.verificadoAt)} a las {fmtHoraDeTimestamp(recibo.verificadoAt)}.</p>
          </div>
        </div>

        <p className="text-[11px] text-slate-400 text-center mt-4">Comprobante de uso interno. No válido como factura.</p>
      </div>

      <div className="max-w-md mx-auto mt-4 flex justify-center print:hidden">
        <button onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl cursor-pointer text-sm">
          <Printer className="w-4 h-4" /> Imprimir o guardar como PDF
        </button>
      </div>
    </div>
  );
}
