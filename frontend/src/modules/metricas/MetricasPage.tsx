import { useState, useEffect, useCallback } from 'react';
import { BarChart3, TrendingUp, TrendingDown, DollarSign, Users, Award, Building2, RefreshCw } from 'lucide-react';
import api from '../../shared/api/client';
import PageLoader from '../../shared/components/PageLoader';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtMoney } from '../../shared/utils/format';

interface Resumen {
  recaudadoMesActual: number;
  facturadoMesActual: number;
  cobrabilidadMesActual: number;
  proyeccionMensual: number;
  deudaTotal: number;
  totalBecasDescuento: number;
  alumnosActivos: number;
  inscripcionesActivas: number;
}

interface CashFlowEntry {
  periodo: string;
  facturado: number;
  cobrado: number;
  pendiente: number;
  cobrabilidad: number;
  cuotasTotal: number;
  cuotasPagadas: number;
}

interface TallerRanking {
  id: number;
  nombre: string;
  precio_mensual: number;
  recaudado: number;
  inscriptos: number;
  cuotasPendientes: number;
  proyeccion_mensual: number;
}

export default function MetricasPage() {
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlowEntry[]>([]);
  const [rankingTalleres, setRankingTalleres] = useState<TallerRanking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/metricas', { params: { meses: 12 } });
      setResumen(data.data.resumen);
      setCashFlow(data.data.cashFlow);
      setRankingTalleres(data.data.rankingTalleres);
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudieron calcular las métricas.'));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  if (loading) return <PageLoader text="Calculando métricas..." />;

  // Antes, si la consulta fallaba, la página quedaba completamente en blanco
  if (!resumen) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <BarChart3 className="w-12 h-12 text-secondary-300 mb-3" />
        <p className="text-danger-500 font-medium text-sm mb-4">{error || 'No se pudieron calcular las métricas.'}</p>
        <button onClick={fetchData} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-card text-sm font-semibold text-body hover-surface cursor-pointer">
          <RefreshCw size={14} /> Reintentar
        </button>
      </div>
    );
  }

  const totalRecaudado = rankingTalleres.reduce((s, x) => s + x.recaudado, 0);
  const hayMovimientos = cashFlow.some(c => c.facturado > 0 || c.cobrado > 0);

  // Calcular max para barras
  const maxCobrado = Math.max(...cashFlow.map(c => c.facturado), 1);

  return (
    <div className="animate-fadeIn">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-heading">Métricas</h1>
        <p className="text-muted text-sm mt-0.5">Análisis financiero del club · las cuotas anuladas no se cuentan</p>
      </div>

      {/* ═══ Cards resumen ═══ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-card border border-card rounded-xl p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-success-100 flex items-center justify-center">
              <DollarSign className="w-5 h-5 text-success-600" />
            </div>
            <p className="text-xs text-muted font-bold uppercase tracking-wider">Cobrado del Mes</p>
          </div>
          <p className="text-2xl font-bold text-success-600">{fmtMoney(resumen.recaudadoMesActual)}</p>
          <p className="text-xs text-muted mt-1">de {fmtMoney(resumen.facturadoMesActual)} en cuotas de este mes</p>
        </div>

        <div className="bg-card border border-card rounded-xl p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-accent-100 flex items-center justify-center">
              <TrendingUp className="w-5 h-5 text-accent-600" />
            </div>
            <p className="text-xs text-muted font-bold uppercase tracking-wider">Proyección Mensual</p>
          </div>
          <p className="text-2xl font-bold text-accent-600 dark:text-accent-300">{fmtMoney(resumen.proyeccionMensual)}</p>
          <p className="text-xs text-muted mt-1">si todos los inscriptos pagan la cuota completa</p>
        </div>

        <div className="bg-card border border-card rounded-xl p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-danger-100 flex items-center justify-center">
              <TrendingDown className="w-5 h-5 text-danger-600" />
            </div>
            <p className="text-xs text-muted font-bold uppercase tracking-wider">Deuda Total</p>
          </div>
          <p className="text-2xl font-bold text-danger-600">{fmtMoney(resumen.deudaTotal)}</p>
          <p className="text-xs text-muted mt-1">saldo de todas las cuotas pendientes</p>
        </div>

        <div className="bg-card border border-card rounded-xl p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-warning-100 flex items-center justify-center">
              <BarChart3 className="w-5 h-5 text-warning-600" />
            </div>
            <p className="text-xs text-muted font-bold uppercase tracking-wider">Cobrabilidad</p>
          </div>
          <p className="text-2xl font-bold text-heading">{resumen.cobrabilidadMesActual}%</p>
          <div className="mt-2 w-full bg-track rounded-full h-2">
            <div className="h-2 rounded-full transition-all duration-500" style={{
              width: `${resumen.cobrabilidadMesActual}%`,
              backgroundColor: resumen.cobrabilidadMesActual >= 80 ? 'var(--color-success-500)' :
                               resumen.cobrabilidadMesActual >= 50 ? 'var(--color-warning-500)' : 'var(--color-danger-500)',
            }} />
          </div>
        </div>
      </div>

      {/* ═══ Cards secundarias ═══ */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-card border border-card rounded-xl p-4 flex items-center gap-3 sm:gap-4">
          <div className="w-10 h-10 rounded-xl bg-primary-100 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 text-primary-600" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted font-bold uppercase tracking-wider">Alumnos / Inscripciones</p>
            <p className="text-base sm:text-lg font-bold text-heading truncate">{resumen.alumnosActivos} <span className="text-sm text-muted font-normal">/ {resumen.inscripcionesActivas} insc.</span></p>
          </div>
        </div>
        <div className="bg-card border border-card rounded-xl p-4 flex items-center gap-3 sm:gap-4">
          <div className="w-10 h-10 rounded-xl bg-accent-100 flex items-center justify-center shrink-0">
            <Award className="w-5 h-5 text-accent-600" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted font-bold uppercase tracking-wider">Becas otorgadas</p>
            <p className="text-base sm:text-lg font-bold text-heading truncate">{fmtMoney(resumen.totalBecasDescuento)} <span className="text-sm text-muted font-normal">en descuentos</span></p>
          </div>
        </div>
        <div className="bg-card border border-card rounded-xl p-4 flex items-center gap-3 sm:gap-4">
          <div className="w-10 h-10 rounded-xl bg-success-100 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5 text-success-600" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted font-bold uppercase tracking-wider">Talleres activos</p>
            <p className="text-base sm:text-lg font-bold text-heading">{rankingTalleres.length}</p>
          </div>
        </div>
      </div>

      {/* ═══ Cash Flow chart (CSS bars) ═══ */}
      <div className="bg-card border border-card rounded-xl p-5 sm:p-6 mb-6">
        <h2 className="text-lg font-bold text-heading mb-1">Facturado vs. Cobrado — Últimos 12 Meses</h2>
        <p className="text-xs text-muted mb-6">Por mes de la cuota. Pasá el mouse (o tocá) una barra para ver el detalle.</p>

        {!hayMovimientos && (
          <p className="text-sm text-muted text-center py-10">Todavía no hay cuotas generadas en los últimos 12 meses.</p>
        )}

        <div className={`flex items-end gap-1 sm:gap-2 ${hayMovimientos ? '' : 'hidden'}`} style={{ height: '240px' }}>
          {cashFlow.map((entry, i) => {
            const facturadoPct = maxCobrado > 0 ? (entry.facturado / maxCobrado) * 100 : 0;
            const cobradoPct = maxCobrado > 0 ? (entry.cobrado / maxCobrado) * 100 : 0;
            return (
              <div key={i} tabIndex={0} className="flex-1 min-w-0 flex flex-col items-center gap-1 group relative outline-none" style={{ height: '100%' }}>
                {/* Tooltip */}
                <div className={`absolute top-0 bg-tooltip text-xs rounded-lg px-3 py-2 opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-10 shadow-lg ${i < 2 ? 'left-0' : i > cashFlow.length - 3 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}>
                  <p className="font-bold mb-1">{entry.periodo}</p>
                  <p>Facturado: {fmtMoney(entry.facturado)}</p>
                  <p>Cobrado: {fmtMoney(entry.cobrado)}</p>
                  <p>Cobrabilidad: {entry.cobrabilidad}%</p>
                </div>

                {/* Bars container */}
                <div className="w-full flex-1 flex items-end justify-center gap-0.5">
                  {/* Facturado bar */}
                  <div className="w-[45%] rounded-t-md bg-secondary-300 transition-all duration-500"
                    style={{ height: `${entry.facturado > 0 ? Math.max(facturadoPct, 2) : 0}%` }} />
                  {/* Cobrado bar */}
                  <div className="w-[45%] rounded-t-md bg-success-400 transition-all duration-500"
                    style={{ height: `${entry.cobrado > 0 ? Math.max(cobradoPct, 2) : 0}%` }} />
                </div>

                {/* Label */}
                <span className="text-[10px] text-muted font-medium whitespace-nowrap border-t border-card w-full text-center pt-1">{entry.periodo.split(' ')[0]}</span>
              </div>
            );
          })}
        </div>

        {/* Legend */}
        <div className={`flex items-center justify-center gap-6 mt-4 ${hayMovimientos ? '' : 'hidden'}`}>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-secondary-300" />
            <span className="text-xs text-muted font-medium">Facturado</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-success-400" />
            <span className="text-xs text-muted font-medium">Cobrado</span>
          </div>
        </div>
      </div>

      {/* ═══ Ranking talleres ═══ */}
      <div className="bg-card border border-card rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-card">
          <h2 className="text-lg font-bold text-heading">Ranking de Talleres por Recaudación</h2>
          <p className="text-xs text-muted mt-0.5">Talleres activos, ordenados por lo cobrado históricamente</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card bg-surface-alt">
                <th className="text-center px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs w-12">#</th>
                <th className="text-left px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs">Taller</th>
                <th className="text-right px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs">Precio</th>
                <th className="text-center px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs">Inscr.</th>
                <th className="text-right px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs">Recaudado Total</th>
                <th className="text-right px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs">Proyección/Mes</th>
                <th className="text-center px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs">Cuotas Pend.</th>
                <th className="text-left px-4 py-3 font-bold text-muted uppercase tracking-wider text-xs" style={{ minWidth: '200px' }}>% del Total</th>
              </tr>
            </thead>
            <tbody>
              {rankingTalleres.length === 0 && (
                <tr><td colSpan={8} className="text-center py-12 text-muted">No hay talleres activos</td></tr>
              )}
              {rankingTalleres.map((t, i) => {
                const pct = totalRecaudado > 0 ? (t.recaudado / totalRecaudado) * 100 : 0;
                return (
                  <tr key={t.id} className="border-b border-card hover-row transition-colors">
                    <td className="px-4 py-3 text-center">
                      <span className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-bold ${
                        i === 0 ? 'bg-warning-100 text-warning-700' :
                        i === 1 ? 'chip' :
                        i === 2 ? 'bg-amber-100 text-amber-700' :
                        'bg-surface text-muted'
                      }`}>
                        {i + 1}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold text-heading whitespace-nowrap">{t.nombre}</td>
                    <td className="px-4 py-3 text-right text-body">{fmtMoney(t.precio_mensual)}</td>
                    <td className="px-4 py-3 text-center font-medium text-body">{t.inscriptos}</td>
                    <td className="px-4 py-3 text-right font-bold text-success-600">{fmtMoney(t.recaudado)}</td>
                    <td className="px-4 py-3 text-right text-accent-600 dark:text-accent-300 font-medium">{fmtMoney(t.proyeccion_mensual)}</td>
                    <td className="px-4 py-3 text-center">
                      {t.cuotasPendientes > 0
                        ? <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-warning-100 text-warning-700">{t.cuotasPendientes}</span>
                        : <span className="text-success-500 text-xs font-medium">0</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-track rounded-full h-2">
                          <div className="h-2 rounded-full bg-accent-400 transition-all duration-700"
                            style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-xs text-muted font-medium w-10 text-right">{pct.toFixed(0)}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {rankingTalleres.length > 0 && (
                <tr className="bg-surface font-bold">
                  <td className="px-4 py-3" />
                  <td className="px-4 py-3 text-heading">TOTAL</td>
                  <td className="px-4 py-3" />
                  <td className="px-4 py-3 text-center text-heading">{rankingTalleres.reduce((s, t) => s + t.inscriptos, 0)}</td>
                  <td className="px-4 py-3 text-right text-success-600">{fmtMoney(totalRecaudado)}</td>
                  <td className="px-4 py-3 text-right text-accent-600 dark:text-accent-300">{fmtMoney(rankingTalleres.reduce((s, t) => s + t.proyeccion_mensual, 0))}</td>
                  <td className="px-4 py-3 text-center text-heading">{rankingTalleres.reduce((s, t) => s + t.cuotasPendientes, 0)}</td>
                  <td className="px-4 py-3" />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
