import { ChevronDown, PartyPopper, AlertTriangle, ChevronRight } from 'lucide-react';
import TableLoader from '../../../shared/components/TableLoader';
import TablePagination from '../../../shared/components/TablePagination';
import { fmtFechaDeTimestamp, redondear } from '../../../shared/utils/format';
import type { Deudor, TallerOption } from '../types';
import { fmtMoney } from '../types';

interface Props {
  deudores: Deudor[];
  paginatedDeudores: Deudor[];
  talleres: TallerOption[];
  filtroTallerDeudores: string;
  setFiltroTallerDeudores: (v: string) => void;
  loadingDeudores: boolean;
  errorDeudores: string;
  page: number;
  setPage: (v: number) => void;
  pageSize: number;
  setPageSize: (v: number) => void;
  onViewCuenta: (alumnoId: number) => void;
}

/** 0 = solo debe el mes en curso (todavía no es mora). */
function atrasoBadge(meses: number) {
  const estilo = meses >= 3 ? 'bg-danger-100 text-danger-700'
    : meses >= 1 ? 'bg-warning-100 text-warning-700'
    : 'bg-secondary-100 text-secondary-600';
  const texto = meses === 0 ? 'Mes en curso' : meses === 1 ? '1 mes' : `${meses} meses`;
  return <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${estilo}`}>{texto}</span>;
}

export default function DeudoresTab({
  deudores, paginatedDeudores, talleres,
  filtroTallerDeudores, setFiltroTallerDeudores,
  loadingDeudores, errorDeudores,
  page, setPage, pageSize, setPageSize,
  onViewCuenta,
}: Props) {
  const deudaTotal = redondear(deudores.reduce((s, d) => s + parseFloat(d.deudaTotal), 0));
  const enMora = deudores.filter(d => d.mesesAtraso >= 1).length;

  return (
    <>
      <div className="bg-card border border-card rounded-xl p-4 mb-4 flex flex-col sm:flex-row gap-4 sm:items-end">
        <div className="flex-1 sm:max-w-xs">
          <label htmlFor="deudores-taller" className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">Filtrar por Taller</label>
          <div className="relative">
            <select id="deudores-taller" value={filtroTallerDeudores} onChange={e => { setFiltroTallerDeudores(e.target.value); setPage(1); }}
              className="w-full py-2.5 pl-3 pr-8 rounded-lg border border-input bg-input text-body text-sm font-medium appearance-none cursor-pointer">
              <option value="">Todos</option>
              {talleres.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        </div>
        {deudores.length > 0 && !loadingDeudores && (
          <div className="flex gap-6 sm:ml-auto text-sm">
            <div>
              <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Deuda total</p>
              <p className="text-lg font-bold text-danger-600">{fmtMoney(deudaTotal)}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted font-semibold uppercase tracking-wider">Con atraso</p>
              <p className="text-lg font-bold text-heading">{enMora} <span className="text-sm font-medium text-muted">de {deudores.length}</span></p>
            </div>
          </div>
        )}
      </div>

      <div className="bg-card border border-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card bg-surface-alt">
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Alumno</th>
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Talleres</th>
                <th className="text-center px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Atraso</th>
                <th className="text-center px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Cuotas Pend.</th>
                <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Deuda Total</th>
                <th className="text-center px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Último Pago</th>
                <th className="px-4 py-3" aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {loadingDeudores ? (
                <TableLoader colSpan={7} text="Cargando deudores..." />
              ) : deudores.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-16 px-4">
                    {errorDeudores ? (
                      <>
                        <AlertTriangle className="w-12 h-12 text-secondary-300 mx-auto mb-3" />
                        <p className="text-danger-500 font-medium">{errorDeudores}</p>
                      </>
                    ) : (
                      <>
                        <PartyPopper className="w-12 h-12 text-success-400 mx-auto mb-3" />
                        <p className="text-body font-medium">No hay cuotas pendientes</p>
                        <p className="text-muted text-xs mt-1">Todos los alumnos están al día.</p>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedDeudores.map(d => (
                  <tr key={d.alumno.id} className="border-b border-card hover-row transition-colors">
                    <td className="px-4 py-3 font-medium text-heading whitespace-nowrap">
                      {d.alumno.apellido}, {d.alumno.nombre}
                      {d.alumno.activo === false && <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold chip">Inactivo</span>}
                      <span className="block text-xs text-muted font-normal">DNI {d.alumno.dni}</span>
                    </td>
                    <td className="px-4 py-3 text-body text-sm">{d.talleres.join(', ')}</td>
                    <td className="px-4 py-3 text-center">{atrasoBadge(d.mesesAtraso)}</td>
                    <td className="px-4 py-3 text-center font-medium text-body">{d.cuotasPendientes}</td>
                    <td className="px-4 py-3 text-right font-bold text-danger-600">{fmtMoney(d.deudaTotal)}</td>
                    <td className="px-4 py-3 text-center text-sm text-muted whitespace-nowrap">
                      {d.ultimoPago ? fmtFechaDeTimestamp(d.ultimoPago) : 'Sin pagos'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => onViewCuenta(d.alumno.id)}
                        className="inline-flex items-center gap-1 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-accent-600 dark:text-accent-300 hover-surface transition-colors cursor-pointer whitespace-nowrap">
                        Ver cuenta <ChevronRight className="w-3.5 h-3.5" />
                      </button>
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
    </>
  );
}
