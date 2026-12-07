import Modal from '../../../shared/components/Modal';
import { Clock } from 'lucide-react';
import { fmtHora, fmtMoney } from '../../../shared/utils/format';
import type { InscriptoInfo, TallerDetalle } from '../types';

interface Props {
  taller: TallerDetalle;
  esAdmin: boolean;
  onClose: () => void;
  onInscribir: (tallerId: number) => void;
  onDesinscribir: (tallerId: number, alumno: InscriptoInfo) => void;
}

export default function TallerDetalleModal({ taller, esAdmin, onClose, onInscribir, onDesinscribir }: Props) {
  const inscriptos = taller.inscripciones ?? [];
  const lleno = inscriptos.length >= taller.cupo_maximo;

  return (
    <Modal open onClose={onClose} title={taller.nombre}>
      <p className="text-sm text-muted mb-5 -mt-4">{taller.categoria} · {taller.profesor?.nombre} {taller.profesor?.apellido}</p>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">Precio</p>
          <p className="text-lg font-bold text-heading">{fmtMoney(taller.precio_mensual)}</p>
        </div>
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">Cupo</p>
          <p className={`text-lg font-bold ${lleno ? 'text-danger-500' : 'text-heading'}`}>{inscriptos.length}/{taller.cupo_maximo}</p>
        </div>
        <div className="bg-surface rounded-xl p-3 text-center">
          <p className="text-xs text-muted font-semibold uppercase mb-1">Días</p>
          <p className="text-lg font-bold text-heading">{taller.tallerDias?.length ?? 0}</p>
        </div>
      </div>

      {/* Schedule pills */}
      {taller.tallerDias && taller.tallerDias.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-5">
          {taller.tallerDias.map((td) => (
            <span key={td.dia_id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-accent-50 text-accent-600 font-medium">
              <Clock size={11} />
              {td.dia?.nombre} {fmtHora(td.hora_inicio)}–{fmtHora(td.hora_fin)}
            </span>
          ))}
        </div>
      )}

      <h4 className="text-sm font-bold text-heading mb-3">Alumnos inscriptos ({inscriptos.length})</h4>
      {inscriptos.length > 0 ? (
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
          {inscriptos.map((insc) => (
            <div key={insc.alumno.id} className="flex items-center justify-between gap-3 bg-surface rounded-lg px-4 py-2.5">
              <div className="min-w-0">
                <span className="text-sm font-medium text-heading">{insc.alumno.apellido}, {insc.alumno.nombre}</span>
                <span className="text-xs text-muted ml-2 whitespace-nowrap">{insc.alumno.dni ? `DNI ${insc.alumno.dni}` : 'Sin documento'}</span>
              </div>
              {esAdmin && (
                <button onClick={() => onDesinscribir(taller.id, insc.alumno)}
                  className="text-xs text-danger-500 hover:text-danger-600 font-semibold cursor-pointer shrink-0 px-2 py-1 -mr-2">
                  Quitar
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted py-3 text-center">Todavía no hay alumnos inscriptos</p>
      )}

      <div className="flex gap-3 mt-6">
        {esAdmin && taller.activo && (
          <button onClick={() => onInscribir(taller.id)} disabled={lleno} title={lleno ? 'El taller está completo' : undefined}
            className="flex-1 py-2.5 rounded-xl bg-success-500 hover:bg-success-600 text-white font-semibold transition-colors cursor-pointer text-sm disabled:opacity-50">
            {lleno ? 'Taller completo' : 'Inscribir Alumno'}
          </button>
        )}
        <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
          Cerrar
        </button>
      </div>
    </Modal>
  );
}
