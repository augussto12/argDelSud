import { useEffect } from 'react';
import Modal from '../../../shared/components/Modal';
import { UserPlus, Check, Search } from 'lucide-react';
import type { InscriptoInfo, TallerDetalle } from '../types';

interface Props {
  taller: TallerDetalle;
  alumnos: InscriptoInfo[];
  alumnoSearch: string;
  setAlumnoSearch: (v: string) => void;
  inscribiendoId: number | null;
  onClose: () => void;
  onInscribir: (alumnoId: number) => void;
  fetchAlumnos: (q: string) => void;
}

export default function InscribirAlumnoModal({ taller, alumnos, alumnoSearch, setAlumnoSearch, inscribiendoId, onClose, onInscribir, fetchAlumnos }: Props) {
  // Búsqueda con debounce (también carga la lista inicial al abrir)
  useEffect(() => {
    const timeout = setTimeout(() => fetchAlumnos(alumnoSearch), alumnoSearch ? 300 : 0);
    return () => clearTimeout(timeout);
  }, [alumnoSearch, fetchAlumnos]);

  const yaInscriptos = new Set((taller.inscripciones ?? []).map(i => i.alumno.id));
  const lugares = taller.cupo_maximo - yaInscriptos.size;
  const lleno = lugares <= 0;

  return (
    <Modal open onClose={onClose} title="Inscribir Alumno" maxWidth="max-w-md">
      <p className="text-sm text-muted mb-4 -mt-4">
        {taller.nombre} · {lleno
          ? <span className="text-danger-500 font-semibold">taller completo</span>
          : <span>{lugares} {lugares === 1 ? 'lugar disponible' : 'lugares disponibles'}</span>}
      </p>

      <div className="relative mb-3">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" />
        <input type="search" placeholder="Buscar por nombre, apellido o DNI..." aria-label="Buscar alumno" value={alumnoSearch}
          onChange={e => setAlumnoSearch(e.target.value)}
          className="w-full py-2.5 pl-9 pr-3 rounded-lg border border-card bg-input text-body text-sm font-medium" />
      </div>

      <div className="max-h-72 overflow-y-auto space-y-1">
        {alumnos.length === 0 ? (
          <p className="text-sm text-muted text-center py-6">No se encontraron alumnos activos</p>
        ) : (
          alumnos.map(a => {
            const inscripto = yaInscriptos.has(a.id);
            return (
              <button key={a.id} onClick={() => onInscribir(a.id)} disabled={inscripto || lleno || inscribiendoId !== null}
                className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg transition-colors text-left ${inscripto ? 'opacity-60' : 'hover-surface cursor-pointer'}`}>
                <div className="min-w-0">
                  <span className="text-sm font-medium text-heading">{a.apellido}, {a.nombre}</span>
                  <span className="text-xs text-muted ml-2 whitespace-nowrap">{a.dni ? `DNI ${a.dni}` : 'Sin documento'}</span>
                </div>
                {inscripto
                  ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-success-600 shrink-0"><Check size={14} /> Inscripto</span>
                  : <UserPlus className={`w-4 h-4 shrink-0 ${inscribiendoId === a.id ? 'text-muted animate-pulse' : 'text-success-500'}`} />}
              </button>
            );
          })
        )}
      </div>

      <button onClick={onClose} className="w-full mt-5 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
        Listo
      </button>
    </Modal>
  );
}
