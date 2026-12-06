import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ShieldCheck, ShieldAlert, ShieldX } from 'lucide-react';
import api from '../../shared/api/client';
import SpinnerIcon from '../../shared/components/SpinnerIcon';
import { fmtFechaDeTimestamp, fmtHoraDeTimestamp } from '../../shared/utils/format';
import escudo from '../../assets/argdelsur.png';

interface Verificacion {
  nombre: string;
  apellido: string;
  dniFinal: string | null;
  activo: boolean;
  alDia: boolean;
  actividades: string[];
  verificadoAt: string;
}

/**
 * Página pública que abre quien escanea el QR del carnet (la portería, un comercio adherido).
 * No pide login y muestra lo mínimo: quién es, y si está activo y al día.
 */
export default function VerificarCarnetPage() {
  const { token } = useParams();
  const [data, setData] = useState<Verificacion | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'invalido' | 'error'>('cargando');

  useEffect(() => {
    document.title = 'Verificación de carnet · Argentinos del Sud';
    let cancelado = false;
    api.get(`/portal/verificar/${token}`)
      .then(({ data: res }) => { if (!cancelado) { setData(res.data); setEstado('ok'); } })
      .catch(err => { if (!cancelado) setEstado(err.response?.status === 404 ? 'invalido' : 'error'); });
    return () => { cancelado = true; };
  }, [token]);

  const vigente = data?.activo && data.alDia;

  return (
    <div className="min-h-screen bg-page flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-sm bg-card border border-card rounded-3xl shadow-xl overflow-hidden">
        <div className="bg-sidebar text-white px-6 py-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white p-0.5 shrink-0">
            <img src={escudo} alt="" className="w-full h-full object-contain" />
          </div>
          <div>
            <p className="font-bold leading-tight">Club Argentinos del Sud</p>
            <p className="text-xs text-white/50">Verificación de carnet</p>
          </div>
        </div>

        <div className="p-6 text-center">
          {estado === 'cargando' && (
            <div className="py-10 flex flex-col items-center"><SpinnerIcon className="mb-3" /><p className="text-sm text-muted">Verificando...</p></div>
          )}

          {estado === 'invalido' && (
            <div className="py-6">
              <ShieldX className="w-16 h-16 text-danger-500 mx-auto mb-3" />
              <h1 className="text-xl font-bold text-heading">Carnet inválido</h1>
              <p className="text-sm text-muted mt-1">Este código no corresponde a un carnet del club.</p>
            </div>
          )}

          {estado === 'error' && (
            <div className="py-6">
              <ShieldAlert className="w-16 h-16 text-warning-500 mx-auto mb-3" />
              <h1 className="text-xl font-bold text-heading">No se pudo verificar</h1>
              <p className="text-sm text-muted mt-1">Revisá la conexión y volvé a escanear el código.</p>
            </div>
          )}

          {estado === 'ok' && data && (
            <>
              {vigente
                ? <ShieldCheck className="w-16 h-16 text-success-500 mx-auto mb-3" />
                : <ShieldAlert className="w-16 h-16 text-warning-500 mx-auto mb-3" />}
              <p className={`text-sm font-bold uppercase tracking-wider ${vigente ? 'text-success-600' : 'text-warning-600'}`}>
                {vigente ? 'Socio verificado' : !data.activo ? 'Socio inactivo' : 'Socio con cuota atrasada'}
              </p>
              <h1 className="text-2xl font-bold text-heading mt-1">{data.nombre} {data.apellido}</h1>
              {data.dniFinal && <p className="text-sm text-muted">DNI terminado en {data.dniFinal}</p>}

              <div className="grid grid-cols-2 gap-3 mt-5 text-left">
                <div className="bg-surface rounded-xl p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Condición</p>
                  <p className={`font-semibold ${data.activo ? 'text-success-600' : 'text-danger-600'}`}>{data.activo ? 'Activo' : 'Inactivo'}</p>
                </div>
                <div className="bg-surface rounded-xl p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Cuota</p>
                  <p className={`font-semibold ${data.alDia ? 'text-success-600' : 'text-warning-600'}`}>{data.alDia ? 'Al día' : 'Atrasada'}</p>
                </div>
              </div>

              {data.actividades.length > 0 && (
                <p className="text-sm text-body mt-4">{data.actividades.join(' · ')}</p>
              )}

              <p className="text-xs text-muted mt-5">Verificado el {fmtFechaDeTimestamp(data.verificadoAt)} a las {fmtHoraDeTimestamp(data.verificadoAt)} hs</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
