import { Link } from 'react-router-dom';
import { usePuede } from '../../../shared/hooks/useAuthStore';
import { DollarSign, ChevronDown, RefreshCw, Eye, CreditCard, Ban, AlertTriangle } from 'lucide-react';
import TableLoader from '../../../shared/components/TableLoader';
import TablePagination from '../../../shared/components/TablePagination';
import { fmtFecha, fmtFechaDeTimestamp, fmtHoraDeTimestamp, redondear } from '../../../shared/utils/format';
import type { Cuota, ResumenMes, TallerOption } from '../types';
import { MESES, fmtMoney, estadoBadge, saldoDeCuota, pagosVigentes, CONCEPTO_LABELS } from '../types';

interface Props {
  cuotas: Cuota[];
  paginatedCuotas: Cuota[];
  talleres: TallerOption[];
  resumen: ResumenMes | null;
  filtroTaller: string;
  setFiltroTaller: (v: string) => void;
  filtroMes: number;
  setFiltroMes: (v: number) => void;
  filtroAnio: number;
  setFiltroAnio: (v: number) => void;
  filtroEstado: string;
  setFiltroEstado: (v: string) => void;
  filtroConcepto: string;
  setFiltroConcepto: (v: string) => void;
  loadingCuotas: boolean;
  loadingAction: boolean;
  errorCarga: string;
  page: number;
  setPage: (v: number) => void;
  pageSize: number;
  setPageSize: (v: number) => void;
  onActualizar: () => void;
  onOpenPago: (cuota: Cuota) => void;
  onOpenDetalle: (cuota: Cuota) => void;
  onAnular: (id: number) => void;
}

const SELECT = 'w-full py-2.5 pl-3 pr-8 rounded-lg border border-input bg-input text-body text-sm font-medium appearance-none cursor-pointer';
const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
const TH = 'px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs';

export default function CuotasTab({
  cuotas, paginatedCuotas, talleres, resumen,
  filtroTaller, setFiltroTaller,
  filtroMes, setFiltroMes,
  filtroAnio, setFiltroAnio,
  filtroEstado, setFiltroEstado,
  filtroConcepto, setFiltroConcepto,
  loadingCuotas, loadingAction, errorCarga,
  page, setPage, pageSize, setPageSize,
  onActualizar, onOpenPago, onOpenDetalle, onAnular,
}: Props) {
  const puedeCobrar = usePuede('cuotas.cobrar');
  const puedeAjustar = usePuede('cuotas.ajustar'); // actualizar las cuotas del mes y anular una cuota

  // Años disponibles: desde 2 atrás hasta el próximo (un campo libre permitía escribir "2" o dejarlo vacío)
  const anioActual = new Date().getFullYear();
  const anios = Array.from(new Set([anioActual - 2, anioActual - 1, anioActual, anioActual + 1, filtroAnio])).sort();

  // Totales de lo que está a la vista (las anuladas no cuentan)
  const vigentes = cuotas.filter(c => c.estado !== 'anulada');
  const facturado = redondear(vigentes.reduce((s, c) => s + parseFloat(c.monto_final), 0));
  const cobrado = redondear(vigentes.reduce((s, c) => s + saldoDeCuota(c).abonado, 0));
  const pendiente = redondear(vigentes.reduce((s, c) => s + saldoDeCuota(c).saldo, 0));
  const pagadas = vigentes.filter(c => c.estado === 'pagada').length;
  const hayFiltros = Boolean(filtroTaller || filtroEstado || filtroConcepto);
  const haySocial = Boolean(resumen?.por_concepto.some(c => c.concepto === 'social'));

  return (
    <>
      {/* Filtros + botón actualizar */}
      <div className="bg-card border border-card rounded-xl p-4 mb-4 grid grid-cols-2 sm:flex sm:flex-row sm:flex-wrap gap-3 items-end">
        <div className="col-span-1 sm:w-36">
          <label htmlFor="cuotas-mes" className={LABEL}>Mes</label>
          <div className="relative">
            <select id="cuotas-mes" value={filtroMes} onChange={e => { setFiltroMes(parseInt(e.target.value)); setPage(1); }} className={SELECT}>
              {MESES.slice(1).map((m, i) => <option key={i + 1} value={i + 1}>{m}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        </div>
        <div className="col-span-1 sm:w-28">
          <label htmlFor="cuotas-anio" className={LABEL}>Año</label>
          <div className="relative">
            <select id="cuotas-anio" value={filtroAnio} onChange={e => { setFiltroAnio(parseInt(e.target.value)); setPage(1); }} className={SELECT}>
              {anios.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        </div>
        <div className="col-span-2 sm:flex-1 sm:min-w-[150px]">
          <label htmlFor="cuotas-taller" className={LABEL}>Grupo</label>
          <div className="relative">
            <select id="cuotas-taller" value={filtroTaller} onChange={e => { setFiltroTaller(e.target.value); setPage(1); }} className={SELECT}>
              <option value="">Todos</option>
              {talleres.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        </div>
        {haySocial && (
          <div className="col-span-1 sm:w-40">
            <label htmlFor="cuotas-concepto" className={LABEL}>Concepto</label>
            <div className="relative">
              <select id="cuotas-concepto" value={filtroConcepto} onChange={e => { setFiltroConcepto(e.target.value); setPage(1); }} className={SELECT}>
                <option value="">Todos</option>
                <option value="social">Cuota social</option>
                <option value="actividad">Actividades</option>
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
            </div>
          </div>
        )}
        <div className={`${haySocial ? 'col-span-1' : 'col-span-2'} sm:w-36`}>
          <label htmlFor="cuotas-estado" className={LABEL}>Estado</label>
          <div className="relative">
            <select id="cuotas-estado" value={filtroEstado} onChange={e => { setFiltroEstado(e.target.value); setPage(1); }} className={SELECT}>
              <option value="">Todos</option>
              <option value="pendiente">Pendiente</option>
              <option value="pagada">Pagada</option>
              <option value="anulada">Anulada</option>
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        </div>
        {puedeAjustar && <button onClick={onActualizar} disabled={loadingAction}
          className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm whitespace-nowrap disabled:opacity-50"
          title="Genera en el momento las cuotas que falten. Las que ya existen no se modifican.">
          <RefreshCw className={`w-4 h-4 ${loadingAction ? 'animate-spin' : ''}`} />
          {loadingAction ? 'Actualizando...' : 'Actualizar'}
        </button>}
      </div>

      {/* El mes: no hay un paso de "generar cuotas", se generan solas */}
      {resumen && !loadingCuotas && (
        <div className="bg-card border border-card rounded-xl px-4 py-3 mb-4 text-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
            <p className="text-body">
              {resumen.generacion_automatica
                ? <>Las cuotas se generan solas, todos los días y al inscribir a alguien.</>
                : <span className="text-warning-600 font-semibold">La generación automática está apagada: las cuotas se generan solo con «Actualizar».</span>}
              {resumen.ultima_generacion && (
                <span className="text-muted"> Última revisión: {fmtFechaDeTimestamp(resumen.ultima_generacion)} a las {fmtHoraDeTimestamp(resumen.ultima_generacion)}.</span>
              )}
            </p>
            {resumen.familias > 0 && (
              <p className="text-muted shrink-0">
                <span className={`font-bold ${resumen.familias_sin_pagar > 0 ? 'text-danger-600' : 'text-success-600'}`}>{resumen.familias_sin_pagar}</span> de {resumen.familias} familias con saldo de {MESES[resumen.mes]}
              </p>
            )}
          </div>
          {resumen.por_concepto.length > 1 && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 pt-2 border-t border-card text-xs text-muted">
              {resumen.por_concepto.map(c => (
                <span key={c.concepto}>
                  <span className="font-semibold text-body">{CONCEPTO_LABELS[c.concepto] ?? c.concepto}:</span> {fmtMoney(c.cobrado)} cobrados de {fmtMoney(c.esperado)} ({c.cuotas} {c.cuotas === 1 ? 'cuota' : 'cuotas'})
                </span>
              ))}
            </div>
          )}
          {resumen.para_revisar.length > 0 && (
            <div className="mt-2.5 pt-2.5 border-t border-card">
              <p className="flex items-center gap-1.5 font-semibold text-warning-600 text-xs uppercase tracking-wider mb-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> {resumen.para_revisar.length === 1 ? '1 familia para revisar' : `${resumen.para_revisar.length} familias para revisar`}
              </p>
              <ul className="space-y-1">
                {resumen.para_revisar.slice(0, 6).map(f => (
                  <li key={f.familia_id} className="text-xs text-body">
                    <Link to={`/familias?id=${f.familia_id}`} className="font-semibold text-accent-500 hover:underline">Familia {f.familia}</Link>: {f.motivo}
                  </li>
                ))}
                {resumen.para_revisar.length > 6 && <li className="text-xs text-muted">y {resumen.para_revisar.length - 6} más.</li>}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Resumen de lo que está a la vista */}
      {vigentes.length > 0 && !loadingCuotas && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <div className="bg-card border border-card rounded-xl px-4 py-3">
            <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">A cobrar</p>
            <p className="text-lg font-bold text-heading">{fmtMoney(facturado)}</p>
          </div>
          <div className="bg-card border border-card rounded-xl px-4 py-3">
            <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Cobrado</p>
            <p className="text-lg font-bold text-success-600">{fmtMoney(cobrado)}</p>
          </div>
          <div className="bg-card border border-card rounded-xl px-4 py-3">
            <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Pendiente</p>
            <p className={`text-lg font-bold ${pendiente > 0 ? 'text-danger-600' : 'text-heading'}`}>{fmtMoney(pendiente)}</p>
          </div>
          <div className="bg-card border border-card rounded-xl px-4 py-3">
            <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Cuotas pagadas</p>
            <p className="text-lg font-bold text-heading">{pagadas} <span className="text-sm font-medium text-muted">de {vigentes.length}</span></p>
          </div>
        </div>
      )}

      {/* Tabla cuotas */}
      <div className="bg-card border border-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card bg-surface-alt">
                <th className={`text-left ${TH}`}>Socio</th>
                <th className={`text-left ${TH}`}>Cuota</th>
                <th className={`text-right ${TH}`}>Precio</th>
                <th className={`text-right ${TH}`}>Descuento</th>
                <th className={`text-right ${TH}`}>A pagar</th>
                <th className={`text-right ${TH}`}>Abonado</th>
                <th className={`text-right ${TH}`}>Saldo</th>
                <th className={`text-center ${TH}`}>Estado</th>
                <th className={`text-right ${TH}`}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loadingCuotas ? (
                <TableLoader colSpan={9} text="Cargando cuotas..." />
              ) : cuotas.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-16 px-4">
                    <DollarSign className="w-12 h-12 text-secondary-300 mx-auto mb-3" />
                    {errorCarga ? (
                      <p className="text-danger-500 font-medium">{errorCarga}</p>
                    ) : (
                      <>
                        <p className="text-muted font-medium">No hay cuotas de {MESES[filtroMes]} {filtroAnio}{hayFiltros ? ' con esos filtros' : ''}</p>
                        {!hayFiltros && puedeAjustar && (
                          <p className="text-muted text-xs mt-1">Si ya hay socios inscriptos, tocá «Actualizar» para generarlas ahora</p>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedCuotas.map(c => {
                  const { abonado, saldo } = saldoDeCuota(c);
                  return (
                    <tr key={c.id} className="border-b border-card hover-row transition-colors">
                      <td className="px-4 py-3 font-medium text-heading whitespace-nowrap">
                        {c.alumno.apellido}, {c.alumno.nombre}
                        <span className="block text-xs text-muted font-normal">{c.alumno.dni ? `DNI ${c.alumno.dni}` : 'Sin documento'}</span>
                      </td>
                      <td className="px-4 py-3 text-body">
                        <span className="whitespace-nowrap">{c.descripcion}</span>
                        {/* La frase que explica el descuento: "Hermano 50 %. Paga completo: Santino" */}
                        {c.descuento_detalle && <span className="block text-xs text-success-600 whitespace-nowrap">{c.descuento_detalle}</span>}
                        {c.vencimiento && c.estado === 'pendiente' && (
                          <span className="block text-xs text-muted whitespace-nowrap">Vence el {fmtFecha(c.vencimiento)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-body">{fmtMoney(c.monto_original)}</td>
                      <td className="px-4 py-3 text-right">
                        {parseFloat(c.descuento_aplicado) > 0
                          ? <span className="text-success-600 font-medium whitespace-nowrap">-{fmtMoney(c.descuento_aplicado)}</span>
                          : <span className="text-muted">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-heading">{fmtMoney(c.monto_final)}</td>
                      <td className="px-4 py-3 text-right">
                        {abonado > 0
                          ? <span className="text-success-600 font-medium">{fmtMoney(abonado)}</span>
                          : <span className="text-muted">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {saldo > 0
                          ? <span className="text-danger-600 font-bold">{fmtMoney(saldo)}</span>
                          : <span className="text-muted">—</span>}
                      </td>
                      <td className="px-4 py-3 text-center">{estadoBadge(c.estado)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {puedeCobrar && c.estado === 'pendiente' && (
                            <button onClick={() => onOpenPago(c)}
                              className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg bg-success-50 text-success-700 hover:bg-success-100 text-xs font-semibold transition-colors cursor-pointer" title="Registrar pago">
                              <CreditCard className="w-4 h-4" /> Cobrar
                            </button>
                          )}
                          <button onClick={() => onOpenDetalle(c)}
                            className="tap-target rounded-lg hover-surface transition-colors cursor-pointer" title="Ver detalle y pagos" aria-label="Ver detalle">
                            <Eye className="w-4 h-4 text-muted" />
                          </button>
                          {/* Una cuota con pagos no se puede anular: primero hay que anular los pagos desde el detalle */}
                          {puedeAjustar && c.estado === 'pendiente' && pagosVigentes(c.pagos).length === 0 && (
                            <button onClick={() => onAnular(c.id)}
                              className="tap-target rounded-lg hover-surface transition-colors cursor-pointer" title="Anular cuota" aria-label="Anular cuota">
                              <Ban className="w-4 h-4 text-danger-400" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {cuotas.length > 0 && (
          <TablePagination
            currentPage={page}
            totalItems={cuotas.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>
    </>
  );
}
