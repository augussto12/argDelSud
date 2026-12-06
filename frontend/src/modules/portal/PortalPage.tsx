import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  Home, Receipt, ClipboardCheck, IdCard, LogOut, Moon, Sun, Check, X as XIcon, UserCog,
  Clock, CircleCheck, CircleAlert, Megaphone, RefreshCw, CreditCard,
} from 'lucide-react';
import api from '../../shared/api/client';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import { useUIStore } from '../../shared/hooks/useUIStore';
import PageLoader from '../../shared/components/PageLoader';
import Spinner from '../../shared/components/Spinner';
import { getErrorMessage } from '../../shared/utils/apiError';
import { MESES, capitalizar, diaDeLaSemana, fmtFecha, fmtFechaDeTimestamp, fmtMoney } from '../../shared/utils/format';
import escudo from '../../assets/argdelsur.png';
import type { AlumnoPortal, AsistenciaPortal, AsistenciaResumen, CuotaPortal, NovedadPortal, ResumenPortal, TabPortal } from './types';
import { numeroDeSocio } from './types';

const METODOS: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', debito: 'Débito' };

const TABS: { key: TabPortal; label: string; icon: typeof Home }[] = [
  { key: 'inicio', label: 'Inicio', icon: Home },
  { key: 'cuotas', label: 'Cuotas', icon: Receipt },
  { key: 'asistencia', label: 'Asistencia', icon: ClipboardCheck },
  { key: 'carnet', label: 'Carnet', icon: IdCard },
];

/** "Familia Figueroa" → "Hola, familia Figueroa"; "Laura Rodríguez" → "Hola, Laura". */
const saludo = (nombre?: string) => {
  if (!nombre) return 'Hola';
  return /^familia\s/i.test(nombre) ? `Hola, familia ${nombre.replace(/^familia\s+/i, '')}` : `Hola, ${nombre.split(' ')[0]}`;
};

/** Estado de cuenta en una etiqueta: es lo primero que una familia quiere saber. */
function EstadoCuenta({ alumno }: { alumno: AlumnoPortal }) {
  const base = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap';
  if (alumno.cuenta.cuotasPendientes === 0) {
    return <span className={`${base} bg-success-100 text-success-700`}><CircleCheck size={13} /> Al día</span>;
  }
  if (alumno.cuenta.alDia) {
    return <span className={`${base} bg-warning-100 text-warning-700`}><Clock size={13} /> Cuota del mes pendiente</span>;
  }
  return <span className={`${base} bg-danger-100 text-danger-700`}><CircleAlert size={13} /> Cuotas atrasadas</span>;
}

export default function PortalPage() {
  const { user, logout } = useAuthStore();
  const { theme, toggleTheme } = useUIStore();
  const [resumen, setResumen] = useState<ResumenPortal | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabPortal>('inicio');
  const [alumnoId, setAlumnoId] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/portal/resumen');
      const r: ResumenPortal = data.data;
      setResumen(r);
      setAlumnoId(prev => (prev && r.alumnos.some(a => a.id === prev) ? prev : r.alumnos[0]?.id ?? null));
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudo cargar el portal.'));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  useEffect(() => {
    document.title = 'Portal del Socio · Argentinos del Sud';
    return () => { document.title = 'Argentinos del Sud — Gestión'; };
  }, []);

  const alumnos = resumen?.alumnos ?? [];
  const alumno = alumnos.find(a => a.id === alumnoId) ?? null;

  return (
    <div className="min-h-screen bg-page pb-24">
      {/* Encabezado */}
      <header className="bg-sidebar text-white">
        <div className="max-w-2xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white p-0.5 shrink-0">
              <img src={escudo} alt="" className="w-full h-full object-contain" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight truncate">Argentinos del Sud</p>
              <p className="text-[11px] text-white/50 leading-tight">Portal del Socio</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={toggleTheme} aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer">
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <Link to="/portal/cuenta" aria-label="Mi cuenta" title="Mi cuenta: contraseña y seguridad"
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors">
              <UserCog size={18} />
            </Link>
            <button onClick={logout} aria-label="Cerrar sesión" title="Cerrar sesión"
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-5">
        {loading && !resumen ? (
          <PageLoader text="Cargando tu portal..." />
        ) : error && !resumen ? (
          <div className="text-center py-20">
            <p className="text-danger-500 font-medium text-sm mb-4">{error}</p>
            <button onClick={cargar} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-card text-sm font-semibold text-body hover-surface cursor-pointer">
              <RefreshCw size={15} /> Reintentar
            </button>
          </div>
        ) : alumnos.length === 0 ? (
          <div className="bg-card border border-card rounded-2xl p-8 text-center mt-6">
            <h1 className="text-lg font-bold text-heading mb-1">{saludo(user?.nombre)}</h1>
            <p className="text-sm text-muted">Tu usuario todavía no tiene socios vinculados. Acercate a la secretaría del club para que lo configuren.</p>
          </div>
        ) : (
          <>
            {/* Selector de integrante: solo si la familia tiene más de uno */}
            {alumnos.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-3 -mx-4 px-4" role="tablist" aria-label="Integrante">
                {alumnos.map(a => (
                  <button key={a.id} role="tab" aria-selected={a.id === alumnoId} onClick={() => setAlumnoId(a.id)}
                    className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold border transition-colors cursor-pointer ${
                      a.id === alumnoId ? 'bg-accent-500 border-accent-500 text-white' : 'bg-card border-card text-body'
                    }`}>
                    {a.nombre}
                  </button>
                ))}
              </div>
            )}

            {alumno && tab === 'inicio' && <Inicio nombreUsuario={user?.nombre} alumno={alumno} novedades={resumen?.novedades ?? []} irA={setTab} />}
            {alumno && tab === 'cuotas' && <Cuotas key={alumno.id} alumno={alumno} />}
            {alumno && tab === 'asistencia' && <Asistencia key={alumno.id} alumno={alumno} />}
            {alumno && tab === 'carnet' && <Carnet alumno={alumno} />}
          </>
        )}
      </main>

      {/* Navegación inferior, al alcance del pulgar */}
      {alumnos.length > 0 && (
        <nav className="fixed bottom-0 inset-x-0 bg-card border-t border-card z-20" aria-label="Secciones del portal">
          <div className="max-w-2xl mx-auto grid grid-cols-4">
            {TABS.map(t => (
              <button key={t.key} onClick={() => { setTab(t.key); window.scrollTo({ top: 0 }); }} aria-current={tab === t.key ? 'page' : undefined}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  tab === t.key ? 'text-accent-500 dark:text-accent-300' : 'text-muted'
                }`}>
                <t.icon size={21} />
                {t.label}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

/* ─────────────────────────── Inicio ─────────────────────────── */

function Inicio({ nombreUsuario, alumno, novedades, irA }: { nombreUsuario?: string; alumno: AlumnoPortal; novedades: NovedadPortal[]; irA: (t: TabPortal) => void }) {
  const deuda = parseFloat(alumno.cuenta.deuda);
  return (
    <div className="space-y-4 animate-fadeIn">
      <div>
        <h1 className="text-xl font-bold text-heading">{saludo(nombreUsuario)}</h1>
        <p className="text-sm text-muted">{alumno.nombre} {alumno.apellido} · Socio N.° {numeroDeSocio(alumno.id)}</p>
      </div>

      {/* Estado de cuenta */}
      <button onClick={() => irA('cuotas')} className="w-full text-left bg-card border border-card rounded-2xl p-5 cursor-pointer hover:shadow-md transition-shadow">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 mb-2">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Estado de cuenta</p>
          <EstadoCuenta alumno={alumno} />
        </div>
        {deuda > 0 ? (
          <>
            <p className="text-3xl font-bold text-heading">{fmtMoney(deuda)}</p>
            <p className="text-sm text-muted mt-0.5">
              {alumno.cuenta.cuotasPendientes === 1 ? '1 cuota pendiente' : `${alumno.cuenta.cuotasPendientes} cuotas pendientes`} · ver detalle
            </p>
          </>
        ) : (
          <>
            <p className="text-2xl font-bold text-heading">Sin deuda</p>
            <p className="text-sm text-muted mt-0.5">Todas las cuotas están pagas · ver historial</p>
          </>
        )}
      </button>

      {/* Actividades y horarios */}
      <section className="bg-card border border-card rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Actividades y horarios</p>
          {alumno.asistencia.porcentaje !== null && (
            <button onClick={() => irA('asistencia')} className="text-xs font-semibold text-accent-600 dark:text-accent-300 cursor-pointer">
              Asistencia {alumno.asistencia.porcentaje}%
            </button>
          )}
        </div>
        {alumno.talleres.length === 0 ? (
          <p className="text-sm text-muted">No está inscripto en ninguna actividad por ahora.</p>
        ) : (
          <div className="space-y-3">
            {alumno.talleres.map(t => (
              <div key={t.id} className="bg-surface rounded-xl p-3.5">
                <p className="font-semibold text-heading leading-tight">{t.nombre}</p>
                <p className="text-xs text-muted mt-0.5">Prof. {t.profesor}</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {t.dias.map(d => (
                    <span key={d.dia} className="chip inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs">
                      <Clock size={11} /> {d.dia} {d.hora_inicio}–{d.hora_fin}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Novedades */}
      <section className="bg-card border border-card rounded-2xl p-5">
        <p className="text-xs font-bold uppercase tracking-wider text-muted mb-3 flex items-center gap-1.5"><Megaphone size={13} /> Novedades del club</p>
        {novedades.length === 0 ? (
          <p className="text-sm text-muted">Todavía no hay novedades publicadas.</p>
        ) : (
          <div className="space-y-4">
            {novedades.map(n => (
              <article key={n.id} className="border-b border-card last:border-b-0 pb-4 last:pb-0">
                <p className="text-[11px] text-muted">{fmtFechaDeTimestamp(n.creado_at)}</p>
                <h3 className="font-semibold text-heading leading-snug">{n.titulo}</h3>
                <p className="text-sm text-body mt-1 whitespace-pre-line">{n.contenido}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ─────────────────────────── Cuotas ─────────────────────────── */

function Cuotas({ alumno }: { alumno: AlumnoPortal }) {
  const [cuotas, setCuotas] = useState<CuotaPortal[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelado = false;
    api.get(`/portal/alumnos/${alumno.id}/cuotas`)
      .then(({ data }) => { if (!cancelado) setCuotas(data.data ?? []); })
      .catch(err => { if (!cancelado) setError(getErrorMessage(err, 'No se pudieron cargar las cuotas.')); });
    return () => { cancelado = true; };
  }, [alumno.id]);

  const deuda = parseFloat(alumno.cuenta.deuda);

  return (
    <div className="space-y-4 animate-fadeIn">
      <div>
        <h1 className="text-xl font-bold text-heading">Cuotas</h1>
        <p className="text-sm text-muted">{alumno.nombre} {alumno.apellido}</p>
      </div>

      <div className="bg-card border border-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-muted mb-1">Saldo pendiente</p>
          <p className={`text-3xl font-bold ${deuda > 0 ? 'text-heading' : 'text-success-600'}`}>{fmtMoney(deuda)}</p>
        </div>
        <EstadoCuenta alumno={alumno} />
      </div>

      {/* El pago online depende de la cuenta de Mercado Pago del club: se muestra como próximo paso, sin simular nada */}
      <div className="flex items-start gap-3 bg-accent-50 border border-accent-200 text-accent-800 rounded-2xl p-4 text-sm">
        <CreditCard size={18} className="shrink-0 mt-0.5" />
        <p><strong>Pago online: próximamente.</strong> Por ahora las cuotas se abonan en la secretaría del club, en efectivo, por transferencia o con débito.</p>
      </div>

      {error ? (
        <p className="text-sm text-danger-500 text-center py-8">{error}</p>
      ) : cuotas === null ? (
        <Spinner text="Cargando cuotas..." />
      ) : cuotas.length === 0 ? (
        <p className="text-sm text-muted text-center py-10">Todavía no hay cuotas generadas.</p>
      ) : (
        <div className="space-y-3">
          {cuotas.map(c => {
            const pendiente = c.estado === 'pendiente';
            return (
              <div key={c.id} className="bg-card border border-card rounded-2xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-heading">{MESES[c.mes]} {c.anio}</p>
                    <p className="text-xs text-muted truncate">{c.taller}</p>
                  </div>
                  <span className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${pendiente ? 'bg-warning-100 text-warning-700' : 'bg-success-100 text-success-700'}`}>
                    {capitalizar(c.estado)}
                  </span>
                </div>
                <div className="flex items-end justify-between gap-3 mt-3">
                  <div className="text-xs text-muted">
                    {parseFloat(c.descuento_aplicado) > 0 && <p>Beca: -{fmtMoney(c.descuento_aplicado)} sobre {fmtMoney(c.monto_original)}</p>}
                    {c.pagos.map(p => (
                      <p key={p.id}>Pagó {fmtMoney(p.monto_abonado)} el {fmtFechaDeTimestamp(p.creado_at)} · {METODOS[p.metodo_pago] ?? p.metodo_pago}</p>
                    ))}
                    {pendiente && c.pagos.length === 0 && <p>Sin pagos registrados</p>}
                  </div>
                  <div className="text-right shrink-0">
                    {pendiente && c.saldo > 0 && c.abonado > 0 && <p className="text-[11px] text-muted">Saldo</p>}
                    <p className={`text-lg font-bold ${pendiente ? 'text-heading' : 'text-muted'}`}>{fmtMoney(pendiente ? c.saldo : c.monto_final)}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Asistencia ───────────────────────── */

function Asistencia({ alumno }: { alumno: AlumnoPortal }) {
  const [registros, setRegistros] = useState<AsistenciaPortal[] | null>(null);
  const [resumen, setResumen] = useState<AsistenciaResumen | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelado = false;
    api.get(`/portal/alumnos/${alumno.id}/asistencia`)
      .then(({ data }) => { if (!cancelado) { setRegistros(data.data ?? []); setResumen(data.resumen ?? null); } })
      .catch(err => { if (!cancelado) setError(getErrorMessage(err, 'No se pudo cargar la asistencia.')); });
    return () => { cancelado = true; };
  }, [alumno.id]);

  return (
    <div className="space-y-4 animate-fadeIn">
      <div>
        <h1 className="text-xl font-bold text-heading">Asistencia</h1>
        <p className="text-sm text-muted">{alumno.nombre} {alumno.apellido} · últimos 90 días</p>
      </div>

      {resumen && resumen.total > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-card border border-card rounded-2xl p-4 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1">Asistencia</p>
            <p className={`text-2xl font-bold ${(resumen.porcentaje ?? 0) >= 75 ? 'text-success-600' : (resumen.porcentaje ?? 0) >= 50 ? 'text-warning-600' : 'text-danger-600'}`}>{resumen.porcentaje}%</p>
          </div>
          <div className="bg-card border border-card rounded-2xl p-4 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1">Presentes</p>
            <p className="text-2xl font-bold text-heading">{resumen.presentes}</p>
          </div>
          <div className="bg-card border border-card rounded-2xl p-4 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1">Ausentes</p>
            <p className="text-2xl font-bold text-heading">{resumen.ausentes}</p>
          </div>
        </div>
      )}

      {error ? (
        <p className="text-sm text-danger-500 text-center py-8">{error}</p>
      ) : registros === null ? (
        <Spinner text="Cargando asistencia..." />
      ) : registros.length === 0 ? (
        <p className="text-sm text-muted text-center py-10">Todavía no hay asistencias registradas en este período.</p>
      ) : (
        <div className="bg-card border border-card rounded-2xl divide-card">
          {registros.map(r => (
            <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-heading">{diaDeLaSemana(r.fecha.substring(0, 10))} {fmtFecha(r.fecha)}</p>
                <p className="text-xs text-muted truncate">{r.taller.nombre}</p>
              </div>
              <span className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${r.presente ? 'bg-success-100 text-success-700' : 'bg-danger-100 text-danger-700'}`}>
                {r.presente ? <Check size={12} /> : <XIcon size={12} />}
                {r.presente ? 'Presente' : 'Ausente'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── Carnet ─────────────────────────── */

function Carnet({ alumno }: { alumno: AlumnoPortal }) {
  // El QR abre una página pública que confirma que el carnet es auténtico y si el socio está al día
  const urlVerificacion = `${window.location.origin}/verificar/${alumno.carnetToken}`;

  return (
    <div className="space-y-4 animate-fadeIn">
      <div>
        <h1 className="text-xl font-bold text-heading">Carnet digital</h1>
        <p className="text-sm text-muted">Mostralo en el club o en los comercios adheridos</p>
      </div>

      <div className="rounded-3xl overflow-hidden shadow-xl bg-sidebar text-white">
        <div className="p-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-white p-1 shrink-0">
              <img src={escudo} alt="" className="w-full h-full object-contain" />
            </div>
            <div>
              <p className="font-bold tracking-wide leading-tight">CLUB ARGENTINOS DEL SUD</p>
              <p className="text-xs text-white/50">Carnet de socio</p>
            </div>
          </div>

          <div className="mt-6">
            <p className="text-2xl font-bold leading-tight">{alumno.nombre} {alumno.apellido}</p>
            <div className="flex gap-6 mt-2 text-sm">
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Socio N.°</p><p className="font-mono font-semibold">{numeroDeSocio(alumno.id)}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">DNI</p><p className="font-mono font-semibold">{alumno.dni}</p></div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${alumno.activo ? 'bg-success-100 text-success-700' : 'bg-danger-100 text-danger-700'}`}>
              {alumno.activo ? <Check size={12} /> : <XIcon size={12} />} {alumno.activo ? 'Socio activo' : 'Socio inactivo'}
            </span>
            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${alumno.cuenta.alDia ? 'bg-success-100 text-success-700' : 'bg-warning-100 text-warning-700'}`}>
              {alumno.cuenta.alDia ? <Check size={12} /> : <Clock size={12} />} {alumno.cuenta.alDia ? 'Cuota al día' : 'Cuota atrasada'}
            </span>
          </div>
        </div>

        <div className="bg-white p-6 flex flex-col items-center">
          <QRCodeSVG value={urlVerificacion} size={190} level="M" marginSize={0} title="Código QR del carnet" />
          <p className="text-xs text-slate-500 mt-3 text-center">Escaneá el código para verificar el carnet</p>
        </div>
      </div>

      {alumno.talleres.length > 0 && (
        <p className="text-sm text-muted text-center">{alumno.talleres.map(t => t.nombre).join(' · ')}</p>
      )}
    </div>
  );
}
