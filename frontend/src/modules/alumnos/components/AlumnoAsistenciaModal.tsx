import { useEffect, useState } from 'react';
import { Check, X as XIcon, ClipboardCheck } from 'lucide-react';
import api from '../../../shared/api/client';
import Modal from '../../../shared/components/Modal';
import Spinner from '../../../shared/components/Spinner';
import { fmtFecha, diaDeLaSemana } from '../../../shared/utils/format';
import { getErrorMessage } from '../../../shared/utils/apiError';

interface Registro {
  id: number;
  fecha: string;
  presente: boolean;
  taller: { id: number; nombre: string };
}

interface Resumen { total: number; presentes: number; ausentes: number; porcentaje: number }

/** Lo mínimo que hace falta para mostrar el historial (lo usan Alumnos y Mis cursos). */
export interface AlumnoParaHistorial {
  id: number;
  nombre: string;
  apellido: string;
  dni?: string | null;
  inscripciones?: { taller?: { id: number; nombre: string } }[];
}

/** Historial de asistencia de un alumno, con filtro por taller. */
export default function AlumnoAsistenciaModal({ alumno, onClose }: { alumno: AlumnoParaHistorial; onClose: () => void }) {
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [tallerId, setTallerId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Talleres para el filtro: los que tiene hoy + los que aparezcan en el historial
  const [talleres, setTalleres] = useState<{ id: number; nombre: string }[]>(
    () => (alumno.inscripciones ?? []).flatMap(i => (i.taller ? [{ id: i.taller.id, nombre: i.taller.nombre }] : []))
  );

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    setError('');
    api.get(`/asistencias/alumno/${alumno.id}`, { params: tallerId ? { taller_id: tallerId } : {} })
      .then(({ data }) => {
        if (cancelado) return;
        const lista: Registro[] = data.data ?? [];
        setRegistros(lista);
        setResumen(data.resumen ?? null);
        if (!tallerId) {
          setTalleres(prev => {
            const mapa = new Map(prev.map(t => [t.id, t]));
            lista.forEach(r => mapa.set(r.taller.id, r.taller));
            return Array.from(mapa.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
          });
        }
      })
      .catch(err => { if (!cancelado) setError(getErrorMessage(err, 'No se pudo cargar el historial.')); })
      .finally(() => { if (!cancelado) setLoading(false); });
    return () => { cancelado = true; };
  }, [alumno.id, tallerId]);

  return (
    <Modal open onClose={onClose} title="Historial de asistencia">
      <p className="text-sm text-muted mb-5 -mt-4">{alumno.apellido}, {alumno.nombre}{alumno.dni ? ` · DNI ${alumno.dni}` : ''}</p>

      {talleres.length > 1 && (
        <select value={tallerId} onChange={e => setTallerId(e.target.value)} aria-label="Filtrar por taller"
          className="w-full mb-4 py-2.5 px-3 rounded-lg border border-card bg-input text-body text-sm font-medium cursor-pointer">
          <option value="">Todos los talleres</option>
          {talleres.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      )}

      {resumen && resumen.total > 0 && (
        <div className="grid grid-cols-3 gap-3 mb-5">
          <div className="bg-surface rounded-xl p-3 text-center">
            <p className="text-xs text-muted font-semibold uppercase mb-1">Asistencia</p>
            <p className={`text-lg font-bold ${resumen.porcentaje >= 75 ? 'text-success-600' : resumen.porcentaje >= 50 ? 'text-warning-600' : 'text-danger-600'}`}>{resumen.porcentaje}%</p>
          </div>
          <div className="bg-surface rounded-xl p-3 text-center">
            <p className="text-xs text-muted font-semibold uppercase mb-1">Presentes</p>
            <p className="text-lg font-bold text-heading">{resumen.presentes}</p>
          </div>
          <div className="bg-surface rounded-xl p-3 text-center">
            <p className="text-xs text-muted font-semibold uppercase mb-1">Ausentes</p>
            <p className="text-lg font-bold text-heading">{resumen.ausentes}</p>
          </div>
        </div>
      )}

      {loading ? (
        <Spinner text="Cargando historial..." />
      ) : error ? (
        <p className="text-sm text-danger-500 text-center py-8">{error}</p>
      ) : registros.length === 0 ? (
        <div className="flex flex-col items-center py-10 text-muted text-sm">
          <ClipboardCheck size={32} className="mb-2 text-secondary-300" />
          Todavía no hay asistencias registradas
        </div>
      ) : (
        <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
          {registros.map(r => (
            <div key={r.id} className="flex items-center justify-between gap-3 bg-surface rounded-lg px-4 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-heading">{diaDeLaSemana(r.fecha.substring(0, 10))} {fmtFecha(r.fecha)}</p>
                <p className="text-xs text-muted truncate">{r.taller.nombre}</p>
              </div>
              <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 ${r.presente ? 'bg-success-100 text-success-700' : 'bg-danger-100 text-danger-700'}`}>
                {r.presente ? <Check size={12} /> : <XIcon size={12} />}
                {r.presente ? 'Presente' : 'Ausente'}
              </span>
            </div>
          ))}
        </div>
      )}

      <button onClick={onClose} className="w-full mt-6 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
        Cerrar
      </button>
    </Modal>
  );
}
