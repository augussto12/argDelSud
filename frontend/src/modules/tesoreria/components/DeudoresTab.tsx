import { Link } from 'react-router-dom';
import { PartyPopper, AlertTriangle, HandCoins, MessageCircle, Phone } from 'lucide-react';
import TableLoader from '../../../shared/components/TableLoader';
import TablePagination from '../../../shared/components/TablePagination';
import { usePuede } from '../../../shared/hooks/useAuthStore';
import { fmtFecha, fmtFechaDeTimestamp, redondear } from '../../../shared/utils/format';
import { fmtTelefono, linkWhatsApp } from '../../familias/tipos';
import { listaDeNombres, mensajeDeDeuda, type DeudorFamilia } from '../../cobros/tipos';
import { fmtMoney } from '../types';

interface Props {
  deudores: DeudorFamilia[];
  paginatedDeudores: DeudorFamilia[];
  /** El texto del aviso por WhatsApp (se edita en Configuración) */
  mensaje: string;
  loadingDeudores: boolean;
  errorDeudores: string;
  page: number;
  setPage: (v: number) => void;
  pageSize: number;
  setPageSize: (v: number) => void;
}

const TH = 'px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs';

/** Cuánto hace que debe: lo que todavía no venció no es atraso. */
function atrasoBadge(d: DeudorFamilia) {
  if (d.cuotasVencidas === 0) return <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap bg-secondary-100 text-secondary-600">Todavía no venció</span>;
  const estilo = d.mesesAtraso >= 2 ? 'bg-danger-100 text-danger-700' : 'bg-warning-100 text-warning-700';
  const texto = d.mesesAtraso === 0 ? 'Venció este mes' : d.mesesAtraso === 1 ? 'Hace 1 mes' : `Hace ${d.mesesAtraso} meses`;
  return <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${estilo}`}>{texto}</span>;
}

/** Las familias que deben, de la más atrasada a la menos, con a quién llamar y dos botones: cobrar y avisar. */
export default function DeudoresTab({
  deudores, paginatedDeudores, mensaje,
  loadingDeudores, errorDeudores,
  page, setPage, pageSize, setPageSize,
}: Props) {
  const puedeCobrar = usePuede('cuotas.cobrar');
  const deudaTotal = redondear(deudores.reduce((s, d) => s + d.deuda, 0));
  const atrasadas = deudores.filter((d) => d.cuotasVencidas > 0).length;

  return (
    <>
      {deudores.length > 0 && !loadingDeudores && (
        <div className="grid grid-cols-3 gap-3 mb-4">
          <div className="bg-card border border-card rounded-xl px-4 py-3">
            <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Deuda total</p>
            <p className="text-lg font-bold text-danger-600">{fmtMoney(deudaTotal)}</p>
          </div>
          <div className="bg-card border border-card rounded-xl px-4 py-3">
            <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Familias que deben</p>
            <p className="text-lg font-bold text-heading">{deudores.length}</p>
          </div>
          <div className="bg-card border border-card rounded-xl px-4 py-3">
            <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Con cuotas vencidas</p>
            <p className={`text-lg font-bold ${atrasadas > 0 ? 'text-warning-600' : 'text-heading'}`}>{atrasadas}</p>
          </div>
        </div>
      )}

      <div className="bg-card border border-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card bg-surface-alt">
                <th className={`text-left ${TH}`}>Familia</th>
                <th className={`text-left ${TH} hidden md:table-cell`}>A quién llamar</th>
                <th className={`text-left ${TH}`}>Atraso</th>
                <th className={`text-right ${TH}`}>Debe</th>
                <th className={`text-right ${TH}`}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loadingDeudores ? (
                <TableLoader colSpan={5} text="Cargando deudores..." />
              ) : deudores.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-16 px-4">
                    {errorDeudores ? (
                      <>
                        <AlertTriangle className="w-12 h-12 text-danger-300 mx-auto mb-3" />
                        <p className="text-danger-500 font-medium">{errorDeudores}</p>
                      </>
                    ) : (
                      <>
                        <PartyPopper className="w-12 h-12 text-success-400 mx-auto mb-3" />
                        <p className="text-muted font-medium">Ninguna familia debe nada</p>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedDeudores.map((d) => (
                  <tr key={d.familia.id} className="border-b border-card last:border-b-0 hover-row transition-colors">
                    <td className="px-4 py-3">
                      <Link to={`/familias?id=${d.familia.id}`} className="font-semibold text-heading hover:text-accent-500">
                        Familia {d.familia.nombre}
                      </Link>
                      <span className="block text-xs text-muted">
                        {listaDeNombres(d.socios)}{!d.familia.activo ? ' · dada de baja' : ''}
                      </span>
                      {/* En el celular el teléfono va acá: la columna no entra */}
                      {d.responsable?.telefono && (
                        <a href={`tel:${d.responsable.telefono}`} className="md:hidden inline-flex items-center gap-1 text-xs text-accent-500 mt-0.5">
                          <Phone size={11} /> {fmtTelefono(d.responsable.telefono)}
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell">
                      {d.responsable ? (
                        <>
                          <span className="text-body">{d.responsable.nombre}</span>
                          {d.responsable.telefono
                            ? <a href={`tel:${d.responsable.telefono}`} className="block text-xs text-accent-500 hover:underline">{fmtTelefono(d.responsable.telefono)}</a>
                            : <span className="block text-xs text-muted">Sin teléfono cargado</span>}
                        </>
                      ) : <span className="text-xs text-muted">Sin responsable cargado</span>}
                    </td>
                    <td className="px-4 py-3">
                      {atrasoBadge(d)}
                      {d.venceDesde && <span className="block text-xs text-muted mt-1 whitespace-nowrap">desde el {fmtFecha(d.venceDesde)}</span>}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <span className="font-bold text-danger-600">{fmtMoney(d.deuda)}</span>
                      <span className="block text-xs text-muted">
                        {d.cuotasPendientes === 1 ? '1 cuota' : `${d.cuotasPendientes} cuotas`}
                        {d.ultimoPago ? ` · último pago ${fmtFechaDeTimestamp(d.ultimoPago)}` : ''}
                      </span>
                      {d.saldoAFavor > 0 && <span className="block text-xs text-success-600">Tiene {fmtMoney(d.saldoAFavor)} a favor sin usar</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {d.responsable?.telefono && mensaje && (
                          <a href={linkWhatsApp(d.responsable.telefono, mensajeDeDeuda(mensaje, d))} target="_blank" rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-card text-body hover-surface text-xs font-semibold transition-colors"
                            title={`Abre tu WhatsApp con el aviso ya escrito para ${d.responsable.nombre}`}>
                            <MessageCircle className="w-4 h-4 text-success-500" /> Avisar
                          </a>
                        )}
                        {puedeCobrar && (
                          <Link to={`/cobrar?familia=${d.familia.id}`}
                            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg bg-success-50 text-success-700 hover:bg-success-100 text-xs font-semibold transition-colors">
                            <HandCoins className="w-4 h-4" /> Cobrar
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {deudores.length > 0 && (
          <TablePagination
            currentPage={page}
            totalItems={deudores.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>
      {deudores.length > 0 && !loadingDeudores && (
        <p className="text-xs text-muted mt-2.5">
          «Avisar» abre tu WhatsApp con el mensaje ya escrito: lo mandás vos, desde tu teléfono. El texto se cambia en Configuración.
        </p>
      )}
    </>
  );
}
