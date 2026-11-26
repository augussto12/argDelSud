import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, GraduationCap, Building2, ClipboardCheck,
  TrendingUp, Calendar, Percent, RefreshCw,
} from 'lucide-react';
import api from '../../shared/api/client';
import PageLoader from '../../shared/components/PageLoader';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { DIAS_SEMANA, MESES, fmtMoney } from '../../shared/utils/format';

interface Stats {
  alumnos_activos: number;
  profesores: number;
  talleres_activos: number;
  asistencia_hoy: number;
}

interface PeriodoRecaudacion { periodo: string; mes: number; anio: number; total: number }

interface RecaudacionData {
  recaudacion: PeriodoRecaudacion[];
  talleres: string[];
  cobrabilidad: number;
  cuotas_total: number;
  cuotas_pagadas: number;
}

interface CalendarioEntry {
  taller_id: number;
  nombre: string;
  categoria: string;
  profesor: string;
  hora_inicio: string;
  hora_fin: string;
  inscriptos: number;
  cupo_maximo: number;
}

const CATEGORIA_COLORS: Record<string, string> = {
  Deportes: 'bg-accent-100 text-accent-800 border-accent-200',
  Arte: 'bg-warning-100 text-warning-700 border-warning-200',
  Música: 'bg-success-100 text-success-700 border-success-200',
  Educación: 'bg-primary-100 text-primary-500 border-primary-200',
};

const DEFAULT_CAT_COLOR = 'bg-secondary-100 text-secondary-700 border-secondary-200';

export default function DashboardPage() {
  const nombre = useAuthStore((s) => s.user?.nombre);
  const [stats, setStats] = useState<Stats | null>(null);
  const [recaudacion, setRecaudacion] = useState<RecaudacionData | null>(null);
  const [calendario, setCalendario] = useState<Record<string, CalendarioEntry[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    const resultados = await Promise.allSettled([
      api.get('/dashboard/stats').then(r => setStats(r.data.data)),
      api.get('/dashboard/recaudacion').then(r => setRecaudacion(r.data.data)),
      api.get('/dashboard/calendario').then(r => setCalendario(r.data.data || {})),
    ]);
    const fallo = resultados.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (fallo) setError(getErrorMessage(fallo.reason, 'No se pudieron cargar algunos datos.'));
    setLoading(false);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const hoy = new Date();
  const diaHoy = DIAS_SEMANA[hoy.getDay()];
  const fechaLarga = `${diaHoy} ${hoy.getDate()} de ${MESES[hoy.getMonth() + 1].toLowerCase()}`;

  const statCards = [
    { label: 'Alumnos Activos', value: stats?.alumnos_activos, icon: Users, color: 'bg-accent-50 text-accent-500', to: '/alumnos' },
    { label: 'Profesores', value: stats?.profesores, icon: GraduationCap, color: 'bg-warning-50 text-warning-500', to: '/profesores' },
    { label: 'Talleres Activos', value: stats?.talleres_activos, icon: Building2, color: 'bg-success-50 text-success-500', to: '/talleres' },
    { label: 'Presentes Hoy', value: stats?.asistencia_hoy, icon: ClipboardCheck, color: 'bg-primary-50 text-primary-400', to: '/asistencia' },
  ];

  const periodos = recaudacion?.recaudacion ?? [];
  const maxTotal = useMemo(() => Math.max(...periodos.map(r => r.total), 1), [periodos]);
  const hayRecaudacion = periodos.some(r => r.total > 0);

  // Lunes a sábado siempre; domingo solo si hay algún taller ese día
  const diasSemana = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado',
    ...((calendario['Domingo'] ?? []).length > 0 ? ['Domingo'] : [])];

  if (loading) return <PageLoader text="Cargando dashboard..." />;

  const cobrabilidad = recaudacion?.cobrabilidad ?? 0;
  const colorCobrabilidad = cobrabilidad >= 70 ? 'text-success-500' : cobrabilidad >= 40 ? 'text-warning-500' : 'text-danger-500';
  const mesActual = MESES[hoy.getMonth() + 1].toLowerCase();

  return (
    <div className="animate-slideUp space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-heading">{nombre ? `Hola, ${nombre.split(' ')[0]}` : 'Dashboard'}</h1>
        <p className="text-sm text-muted mt-0.5">{fechaLarga} · Vista general del club</p>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-danger-50 border border-danger-200 text-danger-700 text-sm">
          <span>{error}</span>
          <button onClick={cargar} className="inline-flex items-center gap-1.5 font-semibold cursor-pointer shrink-0">
            <RefreshCw size={14} /> Reintentar
          </button>
        </div>
      )}

      {/* ═══ Stat Cards ═══ */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link key={stat.label} to={stat.to} className="bg-card border border-card rounded-xl p-4 sm:p-5 hover:shadow-md transition-shadow">
              <div className="flex items-center gap-3 sm:gap-4">
                <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center shrink-0 ${stat.color}`}>
                  <Icon size={22} />
                </div>
                <div className="min-w-0">
                  <p className="text-2xl font-bold text-heading leading-tight">{stat.value ?? '—'}</p>
                  <p className="text-xs text-muted font-medium truncate">{stat.label}</p>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* ═══ Recaudación + Cobrabilidad ═══ */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart */}
        <div className="lg:col-span-2 bg-card border border-card rounded-xl p-5 sm:p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-9 h-9 rounded-lg bg-accent-50 text-accent-500 flex items-center justify-center shrink-0">
              <TrendingUp size={18} />
            </div>
            <div>
              <h3 className="font-semibold text-heading leading-tight">Recaudación Mensual</h3>
              <p className="text-xs text-muted">Cobrado por las cuotas de cada mes</p>
            </div>
          </div>
          {hayRecaudacion ? (
            <div className="space-y-3">
              {periodos.map((r) => {
                const pct = (r.total / maxTotal) * 100;
                return (
                  <div key={r.periodo} className="flex items-center gap-3">
                    <span className="text-xs font-medium text-muted w-16 sm:w-20 shrink-0 text-right">{r.periodo}</span>
                    <div className="flex-1 bg-surface rounded-full h-7 overflow-hidden flex items-center">
                      {r.total > 0 && (
                        <div className="h-full bg-gradient-to-r from-accent-400 to-accent-500 rounded-full transition-all duration-700 ease-out flex items-center justify-end min-w-[6px]"
                          style={{ width: `${pct}%` }}>
                          {pct >= 30 && <span className="text-[11px] font-bold text-white px-2.5 whitespace-nowrap">{fmtMoney(r.total)}</span>}
                        </div>
                      )}
                      {/* Si la barra es muy corta (o no hubo cobros), el monto va afuera */}
                      {pct < 30 && (
                        <span className="text-[11px] font-semibold text-muted px-2.5 whitespace-nowrap">{r.total > 0 ? fmtMoney(r.total) : 'Sin cobros'}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center">
              <p className="text-sm text-muted">Todavía no hay cobros registrados en los últimos meses.</p>
              <Link to="/tesoreria" className="inline-block mt-2 text-sm font-semibold text-accent-600 dark:text-accent-300 hover:text-accent-700">Ir a Tesorería →</Link>
            </div>
          )}
        </div>

        {/* Cobrabilidad */}
        <div className="bg-card border border-card rounded-xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-9 h-9 rounded-lg bg-success-50 text-success-500 flex items-center justify-center shrink-0">
              <Percent size={18} />
            </div>
            <div>
              <h3 className="font-semibold text-heading leading-tight">Cobrabilidad</h3>
              <p className="text-xs text-muted">Cuotas de {mesActual}</p>
            </div>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center">
            <div className="relative w-32 h-32 mb-4">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36" role="img" aria-label={`Cobrabilidad ${cobrabilidad}%`}>
                <circle cx="18" cy="18" r="15.915" fill="none" className="stroke-track" strokeWidth="3" />
                {cobrabilidad > 0 && (
                  <circle
                    cx="18" cy="18" r="15.915" fill="none" stroke="currentColor"
                    className={colorCobrabilidad}
                    strokeWidth="3" strokeLinecap="round"
                    strokeDasharray={`${cobrabilidad}, 100`}
                  />
                )}
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-2xl font-bold text-heading">
                {cobrabilidad}%
              </span>
            </div>
            <p className="text-xs text-muted text-center">
              {(recaudacion?.cuotas_total ?? 0) === 0
                ? `Todavía no se generaron las cuotas de ${mesActual}`
                : `${recaudacion?.cuotas_pagadas ?? 0} de ${recaudacion?.cuotas_total ?? 0} cuotas pagadas`}
            </p>
          </div>
        </div>
      </div>

      {/* ═══ Calendario Semanal ═══ */}
      <div className="bg-card border border-card rounded-xl p-5 sm:p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-9 h-9 rounded-lg bg-warning-50 text-warning-500 flex items-center justify-center shrink-0">
            <Calendar size={18} />
          </div>
          <h3 className="font-semibold text-heading">Calendario Semanal</h3>
        </div>
        <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 ${diasSemana.length === 7 ? 'xl:grid-cols-7' : 'xl:grid-cols-6'}`}>
          {diasSemana.map(dia => {
            const esHoy = dia === diaHoy;
            const entradas = calendario[dia] || [];
            return (
              <div key={dia} className={`bg-surface rounded-xl p-3 ${esHoy ? 'ring-2 ring-accent-400' : ''}`}>
                <h4 className={`text-xs font-bold uppercase tracking-wider mb-2.5 text-center border-b border-card pb-2 ${esHoy ? 'text-accent-600 dark:text-accent-300' : 'text-heading'}`}>
                  {dia}{esHoy ? ' · hoy' : ''}
                </h4>
                <div className="space-y-2 min-h-[60px]">
                  {entradas.length === 0 ? (
                    <p className="text-[11px] text-muted text-center py-3">Sin talleres</p>
                  ) : (
                    entradas.map((entry) => (
                      <div key={`${entry.taller_id}-${entry.hora_inicio}`} className={`rounded-lg border p-2 text-[11px] ${CATEGORIA_COLORS[entry.categoria] || DEFAULT_CAT_COLOR}`}>
                        <p className="font-bold leading-tight">{entry.nombre}</p>
                        <p className="opacity-80 mt-0.5">{entry.hora_inicio} – {entry.hora_fin}</p>
                        <p className="opacity-70 mt-0.5 truncate">{entry.profesor}</p>
                        <p className="opacity-70 mt-0.5">{entry.inscriptos}/{entry.cupo_maximo} inscriptos</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
