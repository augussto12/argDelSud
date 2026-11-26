import Modal from '../../../shared/components/Modal';
import type { Taller, Dia } from '../../../shared/types';
import type { Profesor, DiaForm, TallerForm } from '../types';
import { CATEGORIAS } from '../types';
import { ChevronDown, X, Plus } from 'lucide-react';

interface Props {
  editing: Taller | null;
  form: TallerForm;
  setForm: (f: TallerForm) => void;
  diasForm: DiaForm[];
  dias: Dia[];
  profesores: Profesor[];
  fieldErrors: Record<string, string>;
  setFieldErrors: (f: Record<string, string>) => void;
  savingLoad: boolean;
  onClose: () => void;
  onSubmit: () => void;
  onAddDia: () => void;
  onRemoveDia: (i: number) => void;
  onUpdateDia: (i: number, field: keyof DiaForm, value: string) => void;
}

const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
const inputClass = (error?: string) =>
  `w-full py-2.5 px-3 rounded-lg border bg-input text-body text-sm font-medium ${error ? 'border-danger-400' : 'border-input'}`;

export default function TallerFormModal({
  editing, form, setForm, diasForm, dias, profesores,
  fieldErrors, setFieldErrors, savingLoad,
  onClose, onSubmit, onAddDia, onRemoveDia, onUpdateDia,
}: Props) {
  const set = (campo: keyof TallerForm, valor: string) => {
    setForm({ ...form, [campo]: valor });
    if (fieldErrors[campo]) setFieldErrors({ ...fieldErrors, [campo]: '' });
  };

  const error = (campo: string) => fieldErrors[campo] && <p className="mt-1 text-xs text-danger-500">{fieldErrors[campo]}</p>;

  // El profesor actual puede estar desactivado: igual tiene que verse seleccionado al editar
  const profesorActualFaltante = editing?.profesor && !profesores.some(p => p.id === editing.profesor_id)
    ? editing.profesor : null;

  return (
    <Modal open onClose={onClose} title={editing ? 'Editar Taller' : 'Nuevo Taller'}>
      <form onSubmit={e => { e.preventDefault(); onSubmit(); }} noValidate>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="taller-nombre" className={LABEL}>Nombre <span className="text-danger-500">*</span></label>
              <input id="taller-nombre" type="text" value={form.nombre} maxLength={100}
                onChange={e => set('nombre', e.target.value)}
                className={inputClass(fieldErrors.nombre)} placeholder="Ej: Fútbol Sub-12" />
              {error('nombre')}
            </div>
            <div>
              <label htmlFor="taller-categoria" className={LABEL}>Categoría</label>
              <div className="relative">
                <select id="taller-categoria" value={form.categoria} onChange={e => set('categoria', e.target.value)}
                  className={`${inputClass()} pr-8 appearance-none cursor-pointer`}>
                  {/* Conserva una categoría cargada a mano que no esté en la lista */}
                  {!CATEGORIAS.includes(form.categoria) && form.categoria && <option value={form.categoria}>{form.categoria}</option>}
                  {CATEGORIAS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
              </div>
            </div>
            <div>
              <label htmlFor="taller-profesor" className={LABEL}>Profesor <span className="text-danger-500">*</span></label>
              <div className="relative">
                <select id="taller-profesor" value={form.profesor_id} onChange={e => set('profesor_id', e.target.value)}
                  className={`${inputClass(fieldErrors.profesor_id)} pr-8 appearance-none cursor-pointer`}>
                  <option value="">Seleccionar...</option>
                  {profesorActualFaltante && (
                    <option value={profesorActualFaltante.id}>{profesorActualFaltante.nombre} {profesorActualFaltante.apellido} (inactivo)</option>
                  )}
                  {profesores.map(p => <option key={p.id} value={p.id}>{p.nombre} {p.apellido}</option>)}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
              </div>
              {error('profesor_id')}
              {profesores.length === 0 && !profesorActualFaltante && (
                <p className="mt-1 text-xs text-warning-600">Primero cargá un profesor en la sección Profesores.</p>
              )}
            </div>
            <div>
              <label htmlFor="taller-precio" className={LABEL}>Precio Mensual ($) <span className="text-danger-500">*</span></label>
              <input id="taller-precio" type="number" inputMode="decimal" min="0" step="0.01" value={form.precio_mensual}
                onChange={e => set('precio_mensual', e.target.value)}
                className={inputClass(fieldErrors.precio_mensual)} placeholder="10000" />
              {error('precio_mensual')}
            </div>
            <div>
              <label htmlFor="taller-cupo" className={LABEL}>Cupo Máximo <span className="text-danger-500">*</span></label>
              <input id="taller-cupo" type="number" inputMode="numeric" min="1" step="1" value={form.cupo_maximo}
                onChange={e => set('cupo_maximo', e.target.value)}
                className={inputClass(fieldErrors.cupo_maximo)} />
              {error('cupo_maximo')}
            </div>
            <div>
              <label htmlFor="taller-inicio" className={LABEL}>Fecha Inicio <span className="text-danger-500">*</span></label>
              <input id="taller-inicio" type="date" value={form.fecha_inicio}
                onChange={e => set('fecha_inicio', e.target.value)}
                className={inputClass(fieldErrors.fecha_inicio)} />
              {error('fecha_inicio')}
            </div>
            <div>
              <label htmlFor="taller-fin" className={LABEL}>Fecha Fin <span className="text-danger-500">*</span></label>
              <input id="taller-fin" type="date" value={form.fecha_fin} min={form.fecha_inicio || undefined}
                onChange={e => set('fecha_fin', e.target.value)}
                className={inputClass(fieldErrors.fecha_fin)} />
              {error('fecha_fin')}
            </div>
          </div>

          {/* Días y horarios */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className={`${LABEL} mb-0`}>Días y Horarios <span className="text-danger-500">*</span></span>
              {diasForm.length < dias.length && (
                <button type="button" onClick={onAddDia} className="inline-flex items-center gap-1 text-xs text-accent-500 hover:text-accent-600 font-semibold cursor-pointer py-1">
                  <Plus size={13} /> Agregar día
                </button>
              )}
            </div>
            <div className="space-y-2">
              {diasForm.map((d, i) => (
                <div key={i} className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-surface rounded-lg p-2.5">
                  <div className="relative basis-full sm:basis-0 sm:flex-1 min-w-0">
                    <select value={d.dia_id} onChange={e => onUpdateDia(i, 'dia_id', e.target.value)} aria-label="Día de la semana"
                      className="w-full py-2 pl-2.5 pr-6 rounded-md border border-input bg-input text-body text-sm font-medium appearance-none cursor-pointer">
                      {dias.map(dia => <option key={dia.id} value={dia.id}>{dia.nombre}</option>)}
                    </select>
                    <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-muted pointer-events-none" />
                  </div>
                  {/* Ancho holgado: según el idioma del navegador la hora se muestra como "05:00 p. m." y antes el "p. m." quedaba cortado */}
                  <input type="time" value={d.hora_inicio} onChange={e => onUpdateDia(i, 'hora_inicio', e.target.value)} aria-label="Hora de inicio"
                    className="py-2 px-2 rounded-md border border-input bg-input text-body text-sm font-medium flex-1 sm:flex-none sm:w-[8.25rem] min-w-0" />
                  <span className="text-xs text-muted">a</span>
                  <input type="time" value={d.hora_fin} onChange={e => onUpdateDia(i, 'hora_fin', e.target.value)} aria-label="Hora de fin"
                    className="py-2 px-2 rounded-md border border-input bg-input text-body text-sm font-medium flex-1 sm:flex-none sm:w-[8.25rem] min-w-0" />
                  <button type="button" onClick={() => onRemoveDia(i)} disabled={diasForm.length === 1}
                    className="p-1 rounded hover-surface cursor-pointer disabled:opacity-0" aria-label="Quitar día">
                    <X className="w-3.5 h-3.5 text-danger-400" />
                  </button>
                </div>
              ))}
            </div>
            {error('dias')}
          </div>
        </div>

        <div className="flex gap-3 mt-8">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
            Cancelar
          </button>
          <button type="submit" disabled={savingLoad}
            className="flex-1 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer text-sm">
            {savingLoad ? 'Guardando...' : editing ? 'Guardar Cambios' : 'Crear Taller'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
