import { usePuede } from '../../../shared/hooks/useAuthStore';
import { Search, User, CreditCard, Eye, X } from 'lucide-react';
import Spinner from '../../../shared/components/Spinner';
import type { CuentaAlumno, AlumnoSearch, Cuota } from '../types';
import { MESES, fmtMoney, estadoBadge, cuotaDesdeCuenta } from '../types';

interface Props {
  searchAlumno: string;
  setSearchAlumno: (v: string) => void;
  alumnosResults: AlumnoSearch[];
  buscando: boolean;
  cuentaData: CuentaAlumno | null;
  loadingCuenta: boolean;
  errorCuenta: string;
  selectedAlumnoId: number | null;
  onSelectAlumno: (id: number) => void;
  onClearAlumno: () => void;
  onOpenPago: (cuota: Cuota) => void;
  onOpenDetalle: (cuota: Cuota) => void;
}

export default function CuentaAlumnoTab({
  searchAlumno, setSearchAlumno,
  alumnosResults, buscando,
  cuentaData, loadingCuenta, errorCuenta,
  selectedAlumnoId,
  onSelectAlumno, onClearAlumno,
  onOpenPago, onOpenDetalle,
}: Props) {
  const puedeCobrar = usePuede('cuotas.cobrar');
  const sinResultados = searchAlumno.trim().length >= 2 && !buscando && alumnosResults.length === 0;

  return (
    <>
      {/* Buscador */}
      <div className="bg-card border border-card rounded-xl p-4 mb-6">
        <label htmlFor="cuenta-buscar" className="block text-xs font-bold text-muted uppercase tracking-wider mb-1.5">Alumno</label>
        {selectedAlumnoId && cuentaData ? (
          <div className="flex items-center gap-2 py-2.5 px-3 rounded-lg border border-accent-300 bg-accent-50 text-accent-700 text-sm font-semibold">
            <User className="w-4 h-4 shrink-0" />
            <span className="flex-1 min-w-0 truncate">
              {cuentaData.alumno.apellido}, {cuentaData.alumno.nombre} · {cuentaData.alumno.dni ? `DNI ${cuentaData.alumno.dni}` : 'sin documento'}
              {cuentaData.alumno.activo === false && ' · Inactivo'}
            </span>
            <button type="button" onClick={onClearAlumno} aria-label="Elegir otro alumno" title="Elegir otro alumno"
              className="text-accent-500 hover:text-accent-700 cursor-pointer p-1 -mr-1 shrink-0"><X size={16} /></button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
              <input id="cuenta-buscar" type="search" value={searchAlumno} onChange={e => setSearchAlumno(e.target.value)}
                placeholder="Buscar por nombre, apellido o DNI..." autoComplete="off"
                className="w-full py-2.5 pl-10 pr-3 rounded-lg border border-input bg-input text-body text-sm font-medium placeholder:text-secondary-400" />
            </div>
            {alumnosResults.length > 0 && (
              <div className="mt-2 rounded-lg border border-card max-h-52 overflow-y-auto">
                {alumnosResults.map(a => (
                  <button key={a.id} type="button" onClick={() => onSelectAlumno(a.id)}
                    className="w-full text-left px-3 py-2.5 text-sm border-b border-card last:border-b-0 hover-surface text-body cursor-pointer">
                    {a.apellido}, {a.nombre} <span className="text-muted">· {a.dni ? `DNI ${a.dni}` : 'sin documento'}</span>
                    {a.activo === false && <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold chip">Inactivo</span>}
                  </button>
                ))}
              </div>
            )}
            {sinResultados && <p className="mt-2 text-sm text-muted">No se encontró ningún alumno con "{searchAlumno.trim()}".</p>}
          </>
        )}
      </div>

      {loadingCuenta && !cuentaData && <Spinner text="Cargando cuenta..." />}

      {errorCuenta && !cuentaData && (
        <div className="text-center py-12">
          <p className="text-danger-500 font-medium text-sm mb-3">{errorCuenta}</p>
          <button onClick={onClearAlumno} className="px-4 py-2 rounded-lg border border-card text-sm font-semibold text-body hover-surface cursor-pointer">Buscar otro alumno</button>
        </div>
      )}

      {cuentaData && (
        <>
          {/* Resumen cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
            <div className="bg-card border border-card rounded-xl p-4 text-center">
              <p className="text-xs text-muted font-semibold uppercase mb-1">Total Adeudado</p>
              <p className={`text-xl font-bold ${parseFloat(cuentaData.resumen.totalAdeudado) > 0 ? 'text-danger-600' : 'text-heading'}`}>{fmtMoney(cuentaData.resumen.totalAdeudado)}</p>
            </div>
            <div className="bg-card border border-card rounded-xl p-4 text-center">
              <p className="text-xs text-muted font-semibold uppercase mb-1">Total Pagado</p>
              <p className="text-xl font-bold text-success-600">{fmtMoney(cuentaData.resumen.totalPagado)}</p>
            </div>
            <div className="bg-card border border-card rounded-xl p-4 text-center">
              <p className="text-xs text-muted font-semibold uppercase mb-1">Cuotas Pendientes</p>
              <p className={`text-xl font-bold ${cuentaData.resumen.cuotasPendientes > 0 ? 'text-warning-600' : 'text-heading'}`}>{cuentaData.resumen.cuotasPendientes}</p>
            </div>
            <div className="bg-card border border-card rounded-xl p-4 text-center">
              <p className="text-xs text-muted font-semibold uppercase mb-1">Cuotas Pagadas</p>
              <p className="text-xl font-bold text-heading">{cuentaData.resumen.cuotasPagadas}</p>
            </div>
          </div>

          {/* Tabla historial */}
          <div className="bg-card border border-card rounded-xl overflow-hidden">
            {cuentaData.cuotas.length === 0 ? (
              <p className="text-center text-muted text-sm py-12 px-4">Este alumno todavía no tiene cuotas generadas.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-card bg-surface-alt">
                      <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Período</th>
                      <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Taller</th>
                      <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Original</th>
                      <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Desc.</th>
                      <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Final</th>
                      <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Abonado</th>
                      <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Saldo</th>
                      <th className="text-center px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Estado</th>
                      <th className="text-right px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cuentaData.cuotas.map(c => {
                      const saldo = parseFloat(c.saldo);
                      const comoCuota = cuotaDesdeCuenta(c, cuentaData.alumno);
                      return (
                        <tr key={c.id} className="border-b border-card last:border-b-0 hover-row transition-colors">
                          <td className="px-4 py-3 font-medium text-heading whitespace-nowrap">{MESES[c.mes]} {c.anio}</td>
                          <td className="px-4 py-3 text-body whitespace-nowrap">{c.taller.nombre}</td>
                          <td className="px-4 py-3 text-right text-body">{fmtMoney(c.monto_original)}</td>
                          <td className="px-4 py-3 text-right">
                            {parseFloat(c.descuento_aplicado) > 0
                              ? <span className="text-success-600 font-medium">-{fmtMoney(c.descuento_aplicado)}</span>
                              : <span className="text-muted">—</span>}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-heading">{fmtMoney(c.monto_final)}</td>
                          <td className="px-4 py-3 text-right">
                            {parseFloat(c.abonado) > 0
                              ? <span className="text-success-600 font-medium">{fmtMoney(c.abonado)}</span>
                              : <span className="text-muted">—</span>}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {c.estado === 'pendiente' && saldo > 0
                              ? <span className="text-danger-600 font-bold">{fmtMoney(saldo)}</span>
                              : <span className="text-muted">—</span>}
                          </td>
                          <td className="px-4 py-3 text-center">{estadoBadge(c.estado)}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {/* Cobrar desde la cuenta: antes había que volver a "Cuotas del mes" y buscar el período */}
                              {puedeCobrar && c.estado === 'pendiente' && (
                                <button onClick={() => onOpenPago(comoCuota)}
                                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg bg-success-50 text-success-700 hover:bg-success-100 text-xs font-semibold transition-colors cursor-pointer">
                                  <CreditCard className="w-4 h-4" /> Cobrar
                                </button>
                              )}
                              <button onClick={() => onOpenDetalle(comoCuota)}
                                className="tap-target rounded-lg hover-surface transition-colors cursor-pointer" title="Ver detalle y pagos" aria-label="Ver detalle">
                                <Eye className="w-4 h-4 text-muted" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {!cuentaData && !selectedAlumnoId && (
        <div className="text-center py-16">
          <User className="w-12 h-12 text-secondary-300 mx-auto mb-3" />
          <p className="text-muted font-medium">Buscá un alumno para ver su cuenta corriente</p>
          <p className="text-muted text-xs mt-1">Vas a poder ver todas sus cuotas y cobrarle desde acá.</p>
        </div>
      )}
    </>
  );
}
