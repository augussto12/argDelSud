import Modal from '../../../shared/components/Modal';
import type { Taller, Dia } from '../../../shared/types';
import type { Profesor, DiaForm, TallerForm, Estructura } from '../types';
import { nombreSugerido } from '../types';
import { fmtMoney } from '../../../shared/utils/format';
import { ChevronDown, X, Plus } from 'lucide-react';

interface Props {
  editing: Taller | null;
  form: TallerForm;
  setForm: (f: TallerForm) => void;
  diasForm: DiaForm[];
  dias: Dia[];
  profesores: Profesor[];
  estructura: Estructura;
  /** Solo quien administra precios ve y carga el precio propio del grupo */
  puedePrecios: boolean;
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

const ORIGEN: Record<string, string> = { nivel: 'el de su nivel', disciplina: 'el de su disciplina' };

export default function TallerFormModal({
  editing, form, setForm, diasForm, dias, profesores, estructura, puedePrecios,
  fieldErrors, setFieldErrors, savingLoad,
  onClose, onSubmit, onAddDia, onRemoveDia, onUpdateDia,
}: Props) {
  // Disciplinas y sedes activas, más la que el grupo ya tiene aunque esté dada de baja
  const disciplinas = estructura.disciplinas.filter(d => d.activo || String(d.id) === form.disciplina_id);
  const disciplina = estructura.disciplinas.find(d => String(d.id) === form.disciplina_id);
  const niveles = (disciplina?.niveles ?? []).filter(n => n.activo || String(n.id) === form.nivel_id);
  const sedes = estructura.sedes.filter(s => s.activo || String(s.id) === form.sede_id);

  const sugerenciaDe = (f: TallerForm) => {
    const d = estructura.disciplinas.find(x => String(x.id) === f.disciplina_id);
    const n = d?.niveles.find(x => String(x.id) === f.nivel_id);
    return nombreSugerido(f, n?.nombre, d?.nombre);
  };

  const limpiar = (campo: string) => { if (fieldErrors[campo]) setFieldErrors({ ...fieldErrors, [campo]: '' }); };

  const set = (campo: keyof TallerForm, valor: string | boolean) => {
    setForm({ ...form, [campo]: valor });
    limpiar(campo);
  };

  /**
   * Cambia un dato de la estructura (disciplina, nivel, categoría, sufijo). El nombre se
   * arma solo ("Liga 2012 B") mientras nadie lo haya escrito a mano.
   */
  const setEstructura = (cambios: Partial<TallerForm>) => {
    const siguiente = { ...form, ...cambios };
    const nombreEraAutomatico = !form.nombre.trim() || form.nombre === sugerenciaDe(form);
    if (nombreEraAutomatico) siguiente.nombre = sugerenciaDe(siguiente);
    setForm(siguiente);
    Object.keys(cambios).forEach(limpiar);
  };

  const error = (campo: string) => fieldErrors[campo] && <p className="mt-1 text-xs text-danger-500">{fieldErrors[campo]}</p>;

  // El profesor actual puede estar desactivado: igual tiene que verse seleccionado al editar
  const profesorActualFaltante = editing?.profesor && !profesores.some(p => p.id === editing.profesor_id)
    ? editing.profesor : null;

  const sugerido = sugerenciaDe(form);

  return (
    <Modal open onClose={onClose} title={editing ? 'Editar grupo' : 'Nuevo grupo'} maxWidth="max-w-2xl">
      <form onSubmit={e => { e.preventDefault(); onSubmit(); }} noValidate>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="taller-disciplina" className={LABEL}>Disciplina</label>
              <div className="relative">
                <select id="taller-disciplina" value={form.disciplina_id}
                  onChange={e => setEstructura({ disciplina_id: e.target.value, nivel_id: '' })}
                  className={`${inputClass(fieldErrors.disciplina_id)} pr-8 appearance-none cursor-pointer`}>
                  <option value="">Sin disciplina</option>
                  {disciplinas.map(d => <option key={d.id} value={d.id}>{d.nombre}{d.activo ? '' : ' (dada de baja)'}</option>)}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
              </div>
              {error('disciplina_id')}
              {estructura.disciplinas.length === 0 && (
                <p className="mt-1 text-xs text-muted">Las disciplinas se cargan con el botón «Disciplinas y sedes».</p>
              )}
            </div>
            <div>
              <label htmlFor="taller-nivel" className={LABEL}>Nivel</label>
              <div className="relative">
                <select id="taller-nivel" value={form.nivel_id} disabled={niveles.length === 0}
                  onChange={e => setEstructura({ nivel_id: e.target.value })}
                  className={`${inputClass(fieldErrors.nivel_id)} pr-8 appearance-none cursor-pointer disabled:opacity-60`}>
                  <option value="">{niveles.length === 0 ? 'Esta disciplina no tiene niveles' : 'Sin nivel'}</option>
                  {niveles.map(n => <option key={n.id} value={n.id}>{n.nombre}{n.activo ? '' : ' (dado de baja)'}</option>)}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
              </div>
              {error('nivel_id')}
            </div>

            <div>
              <span className={LABEL}>Categoría (año de nacimiento)</span>
              <div className="flex items-center gap-2">
                <input type="number" inputMode="numeric" min="1930" max="2100" value={form.anio_desde} aria-label="Año de nacimiento desde"
                  onChange={e => setEstructura({ anio_desde: e.target.value })}
                  className={inputClass(fieldErrors.anio_desde)} placeholder="2012" />
                <span className="text-xs text-muted shrink-0">a</span>
                <input type="number" inputMode="numeric" min="1930" max="2100" value={form.anio_hasta} aria-label="Año de nacimiento hasta"
                  onChange={e => setEstructura({ anio_hasta: e.target.value })}
                  className={inputClass(fieldErrors.anio_hasta)} placeholder="opcional" />
              </div>
              {error('anio_desde')}
              {error('anio_hasta')}
              {!fieldErrors.anio_desde && !fieldErrors.anio_hasta && (
                <p className="mt-1 text-xs text-muted">Un solo año, o dos si junta categorías. Vacío si no va por edad.</p>
              )}
            </div>
            <div>
              <label htmlFor="taller-sufijo" className={LABEL}>Sufijo</label>
              <input id="taller-sufijo" type="text" value={form.sufijo} maxLength={30}
                onChange={e => setEstructura({ sufijo: e.target.value })}
                className={inputClass(fieldErrors.sufijo)} placeholder="A, B, turno mañana…" />
              {error('sufijo')}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="taller-nombre" className={LABEL}>Nombre del grupo <span className="text-danger-500">*</span></label>
              <input id="taller-nombre" type="text" value={form.nombre} maxLength={100}
                onChange={e => set('nombre', e.target.value)}
                className={inputClass(fieldErrors.nombre)} placeholder="Ej: Liga 2012" />
              {error('nombre')}
              {sugerido && form.nombre.trim() !== sugerido && (
                <button type="button" onClick={() => set('nombre', sugerido)}
                  className="mt-1 text-xs text-accent-500 hover:text-accent-600 font-semibold cursor-pointer">
                  Usar «{sugerido}»
                </button>
              )}
            </div>

            <div>
              <label htmlFor="taller-profesor" className={LABEL}>A cargo <span className="text-danger-500">*</span></label>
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
              <label htmlFor="taller-sede" className={LABEL}>Sede</label>
              <div className="relative">
                <select id="taller-sede" value={form.sede_id} onChange={e => set('sede_id', e.target.value)}
                  className={`${inputClass(fieldErrors.sede_id)} pr-8 appearance-none cursor-pointer`}>
                  <option value="">Sin sede</option>
                  {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}{s.activo ? '' : ' (dada de baja)'}</option>)}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
              </div>
              {error('sede_id')}
            </div>

            <div>
              <label htmlFor="taller-cupo" className={LABEL}>Cupo <span className="text-danger-500">*</span></label>
              <input id="taller-cupo" type="number" inputMode="numeric" min="1" step="1" value={form.cupo_maximo}
                onChange={e => set('cupo_maximo', e.target.value)}
                className={inputClass(fieldErrors.cupo_maximo)} />
              {error('cupo_maximo')}
            </div>
            {puedePrecios && (
              <div>
                <label htmlFor="taller-precio" className={LABEL}>Precio propio ($)</label>
                <input id="taller-precio" type="number" inputMode="decimal" min="0" step="0.01" value={form.precio}
                  disabled={form.complementario}
                  onChange={e => set('precio', e.target.value)}
                  className={`${inputClass(fieldErrors.precio)} disabled:opacity-60`} placeholder="Vacío: usa el de su nivel" />
                {error('precio')}
                {!fieldErrors.precio && (
                  <p className="mt-1 text-xs text-muted">
                    {form.complementario ? 'Un grupo complementario no genera cuota.'
                      : editing?.precio_vigente != null && editing.precio_origen && editing.precio_origen !== 'grupo'
                        ? `Hoy usa ${ORIGEN[editing.precio_origen]}: ${fmtMoney(editing.precio_vigente)}. Cargalo solo si este grupo cuesta distinto.`
                        : 'Solo si este grupo cuesta distinto. Los precios se cargan en Precios.'}
                  </p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="taller-inicio" className={LABEL}>Empieza <span className="text-danger-500">*</span></label>
              <input id="taller-inicio" type="date" value={form.fecha_inicio}
                onChange={e => set('fecha_inicio', e.target.value)}
                className={inputClass(fieldErrors.fecha_inicio)} />
              {error('fecha_inicio')}
            </div>
            <div>
              <label htmlFor="taller-fin" className={LABEL}>Termina</label>
              <input id="taller-fin" type="date" value={form.fecha_fin} min={form.fecha_inicio || undefined}
                onChange={e => set('fecha_fin', e.target.value)}
                className={inputClass(fieldErrors.fecha_fin)} />
              {error('fecha_fin')}
              {!fieldErrors.fecha_fin && <p className="mt-1 text-xs text-muted">Vacío si el grupo sigue año tras año.</p>}
            </div>

            <label className="sm:col-span-2 flex items-start gap-2.5 cursor-pointer select-none">
              <input type="checkbox" checked={form.complementario} onChange={e => set('complementario', e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer" />
              <span className="text-sm text-body">
                <span className="font-semibold">Es complementario</span>
                <span className="block text-xs text-muted">Arqueros, preparación física: acompaña a otro grupo de la misma disciplina y no genera otra cuota.</span>
              </span>
            </label>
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
            {savingLoad ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear grupo'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
