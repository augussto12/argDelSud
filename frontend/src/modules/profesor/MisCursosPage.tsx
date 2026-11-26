import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CalendarClock, CheckCircle2, ChevronDown, ClipboardCheck, Clock, Phone, Users,
} from 'lucide-react';
import api from '../../shared/api/client';
import Spinner from '../../shared/components/Spinner';
import AlumnoAsistenciaModal, { type AlumnoParaHistorial } from '../alumnos/components/AlumnoAsistenciaModal';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { diaDeLaSemana, fmtFecha } from '../../shared/utils/format';

interface AlumnoDelCurso {
  id: number;
  nombre: string;
  apellido: string;
  edad: number;
  telefono: string | null;
  nombre_tutor: string | null;
  telefono_tutor: string | null;
  asistencia: { total: number; presentes: number; porcentaje: number | null };
  faltasSeguidas: number;
}

interface Curso {
  id: number;
  nombre: string;
  categoria: string;
  cupo_maximo: number;
  inscriptos: number;
  horarios: { dia: string; hora_inicio: string; hora_fin: string }[];
  claseDeHoy: { hora_inicio: string; hora_fin: string; listaTomada: boolean } | null;
  listasPendientes: string[];
  ultimaClase: { fecha: string; presentes: number; total: number } | null;
  clasesDictadas: number;
  asistenciaPromedio: number | null;
  alumnos: AlumnoDelCurso[];
}

interface MisCursos {
  profesor: { id: number; nombre: string; apellido: string; especialidad: string | null } | null;
  hoy: string;
  diaHoy: string;
  resumen: { cursos: number; alumnos: number; clasesHoy: number; listasPendientes: number };
  cursos: Curso[];
}

const colorAsistencia = (pct: number | null) =>
  pct === null ? 'text-muted' : pct >= 75 ? 'text-success-600' : pct >= 50 ? 'text-warning-600' : 'text-danger-600';

/** "2026-11-26" → "jueves 26/11" */
const fechaCorta = (iso: string) => `${diaDeLaSemana(iso).toLowerCase()} ${fmtFecha(iso).substring(0, 5)}`;

/** Pantalla de inicio de un profesor: sus cursos, qué tiene hoy y qué listas le faltan. */
export default function MisCursosPage() {
  const user = useAuthStore((s) => s.user);
  const [datos, setDatos] = useState<MisCursos | null>(null);
  const [error, setError] = useState('');
  const [abierto, setAbierto] = useState<number | null>(null);
  const [historial, setHistorial] = useState<AlumnoParaHistorial | null>(null);

  const cargar = useCallback(() => {
    api.get('/mis-cursos')
      .then(({ data }) => { setDatos(data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudieron cargar tus cursos.')));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  if (error) {
    return (
      <div className="bg-card border border-card rounded-2xl p-8 text-center">
        <p className="text-danger-500 font-medium text-sm mb-3">{error}</p>
        <button onClick={() => { setError(''); cargar(); }} className="px-4 py-2 rounded-lg border border-card text-sm font-semibold text-body hover-surface cursor-pointer">Reintentar</button>
      </div>
    );
  }

  if (!datos) return <Spinner text="Cargando tus cursos..." />;

  const { resumen, cursos } = datos;
  const nombre = datos.profesor?.nombre ?? user?.nombre?.split(' ')[0] ?? '';

  return (
    <div className="animate-slideUp space-y-5 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-heading">Hola, {nombre}</h1>
        <p className="text-sm text-muted mt-0.5">
          {datos.diaHoy} {fmtFecha(datos.hoy)}
          {cursos.length > 0 && (
            <> · {resumen.clasesHoy === 0 ? 'hoy no tenés clases' : resumen.clasesHoy === 1 ? 'hoy tenés 1 clase' : `hoy tenés ${resumen.clasesHoy} clases`}</>
          )}
        </p>
      </div>

      {cursos.length === 0 ? (
        <div className="bg-card border border-card rounded-2xl flex flex-col items-center justify-center py-14 px-6 text-center">
          <BookOpen size={36} className="mb-3 text-secondary-300" />
          <p className="font-semibold text-heading">Todavía no tenés cursos asignados</p>
          <p className="text-sm text-muted mt-1 max-w-sm">
            Cuando la administración te asigne un taller, lo vas a ver acá con sus horarios y sus alumnos.
          </p>
        </div>
      ) : (
        <>
          {/* Resumen */}
          <div className="grid grid-cols-3 gap-3">
            <Dato valor={resumen.cursos} etiqueta={resumen.cursos === 1 ? 'Curso' : 'Cursos'} />
            <Dato valor={resumen.alumnos} etiqueta={resumen.alumnos === 1 ? 'Alumno' : 'Alumnos'} />
            <Dato valor={resumen.listasPendientes} etiqueta={resumen.listasPendientes === 1 ? 'Lista pendiente' : 'Listas pendientes'}
              color={resumen.listasPendientes > 0 ? 'text-warning-600' : 'text-success-600'} />
          </div>

          <div className="space-y-4">
            {cursos.map((c) => (
              <TarjetaDeCurso key={c.id} curso={c} diaHoy={datos.diaHoy}
                abierto={abierto === c.id}
                onToggle={() => setAbierto(abierto === c.id ? null : c.id)}
                onHistorial={(a) => setHistorial({
                  id: a.id, nombre: a.nombre, apellido: a.apellido,
                  inscripciones: [{ taller: { id: c.id, nombre: c.nombre } }],
                })} />
            ))}
          </div>
        </>
      )}

      {historial && <AlumnoAsistenciaModal alumno={historial} onClose={() => setHistorial(null)} />}
    </div>
  );
}

function Dato({ valor, etiqueta, color = 'text-heading' }: { valor: number; etiqueta: string; color?: string }) {
  return (
    <div className="bg-card border border-card rounded-2xl p-3 sm:p-4 text-center">
      <p className={`text-2xl font-bold ${color}`}>{valor}</p>
      <p className="text-[11px] sm:text-xs text-muted font-semibold uppercase tracking-wide mt-0.5 leading-tight">{etiqueta}</p>
    </div>
  );
}

function TarjetaDeCurso({ curso: c, diaHoy, abierto, onToggle, onHistorial }: {
  curso: Curso; diaHoy: string; abierto: boolean; onToggle: () => void; onHistorial: (a: AlumnoDelCurso) => void;
}) {
  const hoy = c.claseDeHoy;
  const faltaLaDeHoy = Boolean(hoy && !hoy.listaTomada && c.inscriptos > 0);

  return (
    <section className={`bg-card border rounded-2xl overflow-hidden ${hoy ? 'border-accent-300 dark:border-accent-500/60' : 'border-card'}`}>
      {/* Clase de hoy */}
      {hoy && (
        <div className="flex items-center justify-between gap-3 px-5 py-2.5 bg-accent-50 text-accent-800 dark:bg-accent-500/15 dark:text-accent-200 text-sm font-semibold">
          <span className="flex items-center gap-2"><Clock size={15} /> Hoy de {hoy.hora_inicio} a {hoy.hora_fin}</span>
          {hoy.listaTomada && <span className="flex items-center gap-1 text-success-700 dark:text-success-400"><CheckCircle2 size={15} /> Lista tomada</span>}
        </div>
      )}

      <div className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-heading leading-tight">{c.nombre}</h2>
            <p className="text-xs text-muted mt-0.5">{c.categoria} · {c.inscriptos} de {c.cupo_maximo} lugares</p>
          </div>
          {c.asistenciaPromedio !== null && (
            <div className="text-right shrink-0">
              <p className={`text-xl font-bold leading-none ${colorAsistencia(c.asistenciaPromedio)}`}>{c.asistenciaPromedio}%</p>
              <p className="text-[10px] text-muted font-semibold uppercase tracking-wide mt-1">Asistencia</p>
            </div>
          )}
        </div>

        {/* Horarios */}
        <div className="flex flex-wrap gap-1.5">
          {c.horarios.map((h) => (
            <span key={h.dia} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${h.dia === diaHoy ? 'bg-accent-500 text-white' : 'chip'}`}>
              <CalendarClock size={12} /> {h.dia} {h.hora_inicio}–{h.hora_fin}
            </span>
          ))}
          {c.horarios.length === 0 && <span className="text-xs text-muted">Sin horarios cargados</span>}
        </div>

        {c.ultimaClase && (
          <p className="text-xs text-muted">
            Última clase con lista: {fechaCorta(c.ultimaClase.fecha)} · {c.ultimaClase.presentes} de {c.ultimaClase.total} presentes
          </p>
        )}

        {/* Listas que quedaron sin pasar */}
        {c.listasPendientes.length > 0 && (
          <div className="rounded-xl bg-warning-50 border border-warning-200 dark:bg-warning-400/10 dark:border-warning-400/30 p-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-warning-700 dark:text-warning-300 mb-2">
              <AlertTriangle size={15} /> {c.listasPendientes.length === 1 ? 'Quedó una clase sin lista' : `Quedaron ${c.listasPendientes.length} clases sin lista`}
            </p>
            <div className="flex flex-wrap gap-2">
              {c.listasPendientes.map((f) => (
                <Link key={f} to={`/asistencia?taller=${c.id}&fecha=${f}`}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg bg-card border border-warning-200 text-sm font-semibold text-warning-700 hover:bg-warning-100 dark:border-warning-400/30 dark:text-warning-300 dark:hover:bg-warning-400/20 transition-colors">
                  <ClipboardCheck size={14} /> Pasar la del {fechaCorta(f)}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Acciones */}
        <div className="flex flex-col sm:flex-row gap-2">
          <Link to={`/asistencia?taller=${c.id}`}
            className={`flex-1 inline-flex items-center justify-center gap-2 px-4 min-h-[48px] rounded-xl text-sm font-semibold transition-colors ${
              faltaLaDeHoy
                ? 'bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white shadow-lg shadow-accent-500/20'
                : 'border border-card text-body hover-surface'
            }`}>
            <ClipboardCheck size={17} /> {faltaLaDeHoy ? 'Pasar lista de hoy' : hoy?.listaTomada ? 'Ver o corregir la lista de hoy' : 'Pasar lista'}
          </Link>
          <button onClick={onToggle} aria-expanded={abierto}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 min-h-[48px] rounded-xl border border-card text-body text-sm font-semibold hover-surface transition-colors cursor-pointer">
            <Users size={17} /> {abierto ? 'Ocultar alumnos' : `Ver alumnos (${c.inscriptos})`}
            <ChevronDown size={15} className={`transition-transform ${abierto ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* Alumnos del curso */}
      {abierto && (
        <div className="border-t border-card">
          {c.alumnos.length === 0 ? (
            <p className="text-sm text-muted text-center py-8 px-4">Este curso todavía no tiene alumnos inscriptos.</p>
          ) : (
            <div className="divide-card">
              {c.alumnos.map((a) => {
                const tel = a.telefono_tutor || a.telefono;
                return (
                  <div key={a.id} className="flex items-center gap-3 px-5 py-3">
                    <button onClick={() => onHistorial(a)} title="Ver historial de asistencia"
                      className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer">
                      <span className="w-10 h-10 rounded-full bg-secondary-400 flex items-center justify-center text-xs font-bold text-white shrink-0">
                        {a.nombre.charAt(0)}{a.apellido.charAt(0)}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium text-sm text-heading truncate">{a.apellido}, {a.nombre}</span>
                        <span className="block text-xs text-muted truncate">
                          {a.edad} años{a.nombre_tutor ? ` · Tutor: ${a.nombre_tutor}` : ''}
                        </span>
                        {a.faltasSeguidas >= 2 && (
                          <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-danger-100 text-danger-700">
                            <AlertTriangle size={10} /> Faltó las últimas {a.faltasSeguidas} clases
                          </span>
                        )}
                      </span>
                    </button>
                    <span className="text-right shrink-0">
                      <span className={`block text-sm font-bold ${colorAsistencia(a.asistencia.porcentaje)}`}>
                        {a.asistencia.porcentaje === null ? '—' : `${a.asistencia.porcentaje}%`}
                      </span>
                      <span className="block text-[10px] text-muted">{a.asistencia.presentes}/{a.asistencia.total}</span>
                    </span>
                    {tel && (
                      <a href={`tel:${tel}`} title={`Llamar al ${tel}`} aria-label={`Llamar al ${tel}`}
                        className="tap-target rounded-lg text-accent-500 hover-surface transition-colors shrink-0">
                        <Phone size={17} />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {c.alumnos.length > 0 && (
            <p className="text-[11px] text-muted px-5 py-2.5 border-t border-card bg-surface-alt">
              Asistencia de las últimas 5 semanas. Tocá un alumno para ver su historial.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
