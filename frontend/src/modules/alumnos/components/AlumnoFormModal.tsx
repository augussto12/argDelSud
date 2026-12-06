import { useEffect, useState } from 'react';
import { Home, Check, X } from 'lucide-react';
import api from '../../../shared/api/client';
import type { Alumno } from '../../../shared/types';
import Modal from '../../../shared/components/Modal';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { fechaParaInput, hoyISO } from '../../../shared/utils/format';
import { getErrorMessage, getFieldErrors } from '../../../shared/utils/apiError';
import BuscadorDeFamilia from '../../familias/components/BuscadorDeFamilia';
import { listaDeSocios, type FamiliaResumen, type Sugerencia } from '../../familias/tipos';

interface Props {
  alumno: Alumno | null;
  onClose: () => void;
  onSaved: () => void;
}

const LABEL = 'block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5';

function FormField({ label, name, value, onChange, type = 'text', required = false, maxLength, inputMode, error, placeholder, max, soloDigitos, list }: {
  label: string; name: string; value: string; onChange: (name: string, value: string) => void;
  type?: string; required?: boolean; maxLength?: number; inputMode?: 'text' | 'numeric' | 'email' | 'tel';
  error?: string; placeholder?: string; max?: string; soloDigitos?: boolean; list?: string;
}) {
  return (
    <div>
      <label htmlFor={`alumno-${name}`} className={LABEL}>
        {label} {required && <span className="text-danger-500">*</span>}
      </label>
      <input id={`alumno-${name}`} name={name} type={type} value={value} maxLength={maxLength} list={list} autoComplete="off"
        onChange={(e) => onChange(name, soloDigitos ? e.target.value.replace(/\D/g, '') : e.target.value)}
        inputMode={inputMode} placeholder={placeholder} max={max}
        className={`w-full px-3.5 py-2.5 rounded-xl border bg-input text-sm text-heading placeholder:text-secondary-400 focus:outline-none focus:ring-2 transition-colors ${error ? 'border-danger-400 focus:ring-danger-400/30 focus:border-danger-400' : 'border-input focus:ring-accent-400/30 focus:border-accent-400'}`} />
      {error && <p className="mt-1 text-xs text-danger-500">{error}</p>}
    </div>
  );
}

const PARENTESCOS = ['Madre', 'Padre', 'Tutor', 'Abuela', 'Abuelo', 'Tía', 'Tío'];
const RESPONSABLE_VACIO = { nombre: '', parentesco: '', telefono: '', dni: '', email: '' };

/** "Familia Gómez: Santino (2014) y Felipe (2016). Responsable: Laura Gómez" */
function resumenDeFamilia(f: FamiliaResumen): string {
  const responsable = f.responsables[0]?.nombre;
  // De una familia dada de baja se nombra a los que estuvieron, para reconocerla
  const socios = f.activo ? listaDeSocios(f.socios) : f.socios.map((s) => s.nombre).join(', ') || 'Sin socios';
  return `${socios}${responsable ? `. Responsable: ${responsable}` : ''}`;
}

export default function AlumnoFormModal({ alumno, onClose, onSaved }: Props) {
  const isEdit = alumno !== null;
  const [form, setForm] = useState({
    nombre: alumno?.nombre || '', apellido: alumno?.apellido || '', dni: alumno?.dni || '',
    fecha_nacimiento: fechaParaInput(alumno?.fecha_nacimiento), telefono: alumno?.telefono || '',
    notas: alumno?.notas || '',
  });
  // Familia: una que ya existe (elegida) o una nueva, que se arma con el responsable y el domicilio
  const [elegida, setElegida] = useState<FamiliaResumen | null>(null);
  const [responsable, setResponsable] = useState(RESPONSABLE_VACIO);
  const [direccion, setDireccion] = useState('');
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [buscandoOtra, setBuscandoOtra] = useState(false);

  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');

  const cambiar = (name: string, value: string) => {
    setForm((f) => ({ ...f, [name]: value }));
    if (fieldErrors[name]) setFieldErrors((e) => ({ ...e, [name]: '' }));
  };
  const cambiarResponsable = (name: string, value: string) => {
    const campo = name.replace('resp_', '');
    setResponsable((r) => ({ ...r, [campo]: value }));
    if (fieldErrors[name]) setFieldErrors((e) => ({ ...e, [name]: '' }));
  };

  // Al escribir el apellido (o el documento o teléfono del adulto) aparecen las familias que coinciden
  const pistas = useDebounce(`${form.apellido.trim()}|${responsable.dni}|${responsable.telefono}|${direccion.trim()}`, 350);
  useEffect(() => {
    if (isEdit || elegida) return;
    const [apellido, dni, telefono, dir] = pistas.split('|');
    if (apellido.length < 2 && dni.length < 7 && telefono.length < 6) return;
    let cancelado = false;
    api.get('/familias/sugerir', { params: { apellido, dni, telefono, direccion: dir } })
      .then(({ data }) => { if (!cancelado) setSugerencias(data.data ?? []); })
      .catch(() => { if (!cancelado) setSugerencias([]); });
    return () => { cancelado = true; };
  }, [pistas, isEdit, elegida]);

  const elegir = (f: FamiliaResumen) => {
    setElegida(f);
    setBuscandoOtra(false);
    setFieldErrors((e) => ({ ...e, resp_nombre: '', familia_id: '' }));
  };

  const hayPistas = form.apellido.trim().length >= 2 || responsable.dni.length >= 7 || responsable.telefono.length >= 6;
  const sugeridas = isEdit || elegida || !hayPistas ? [] : sugerencias;
  const esMenor = form.fecha_nacimiento ? Number(hoyISO().slice(0, 4)) - Number(form.fecha_nacimiento.slice(0, 4)) < 18 : true;
  const cargoAlgoDelResponsable = Object.entries(responsable).some(([k, v]) => k !== 'nombre' && v.trim());

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!form.nombre.trim()) errs.nombre = 'El nombre es obligatorio';
    else if (form.nombre.trim().length < 2) errs.nombre = 'Mínimo 2 caracteres';
    if (!form.apellido.trim()) errs.apellido = 'El apellido es obligatorio';
    else if (form.apellido.trim().length < 2) errs.apellido = 'Mínimo 2 caracteres';
    // Un socio importado sin documento se puede seguir editando sin cargárselo
    const puedeFaltar = isEdit && !alumno?.dni;
    if (!form.dni.trim()) { if (!puedeFaltar) errs.dni = 'El DNI es obligatorio'; }
    else if (form.dni.trim().length < 7) errs.dni = 'El DNI debe tener al menos 7 dígitos';
    if (!form.fecha_nacimiento) errs.fecha_nacimiento = 'La fecha de nacimiento es obligatoria';
    else if (form.fecha_nacimiento > hoyISO()) errs.fecha_nacimiento = 'No puede ser una fecha futura';
    if (!isEdit && !elegida) {
      if (responsable.nombre.trim().length < 2 && cargoAlgoDelResponsable) errs.resp_nombre = 'Falta el nombre del responsable';
      if (responsable.dni && !/^\d{7,9}$/.test(responsable.dni)) errs.resp_dni = 'Entre 7 y 9 dígitos';
      if (responsable.telefono && responsable.telefono.length < 6) errs.resp_telefono = 'Demasiado corto';
      if (responsable.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(responsable.email.trim())) errs.resp_email = 'Email inválido';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setServerError('');
    if (saving || !validate()) return;
    setSaving(true);
    try {
      if (isEdit) {
        // Sin documento escrito no se manda el campo: el servidor no acepta uno vacío
        const { dni, ...resto } = form;
        await api.put(`/alumnos/${alumno!.id}`, { ...resto, ...(dni.trim() ? { dni } : {}), ...(elegida ? { familia_id: elegida.id } : {}) });
      } else {
        const familia = elegida
          ? { familia_id: elegida.id }
          : { familia_nueva: { direccion, ...(responsable.nombre.trim() ? { responsable } : {}) } };
        await api.post('/alumnos', { ...form, ...familia });
      }
      useToastStore.getState().success(isEdit ? 'Alumno actualizado' : 'Alumno creado');
      onSaved(); onClose();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) {
        // Los errores del responsable llegan como "familia_nueva.responsable.telefono"
        const propios: Record<string, string> = {};
        for (const [campo, mensaje] of Object.entries(porCampo)) {
          propios[campo.startsWith('familia_nueva.responsable.') ? `resp_${campo.split('.')[2]}` : campo] = mensaje;
        }
        setFieldErrors(propios);
      } else setServerError(getErrorMessage(err, 'Error al guardar. Verificá los datos.'));
    }
    finally { setSaving(false); }
  };

  const tarjetaElegida = (f: FamiliaResumen, accion: React.ReactNode) => (
    <div className="flex items-start gap-3 px-3.5 py-3 rounded-xl border-2 border-accent-400">
      <Check size={18} className="text-accent-500 mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-heading">Familia {f.nombre}</p>
        <p className="text-xs text-body">{resumenDeFamilia(f)}</p>
      </div>
      {accion}
    </div>
  );

  return (
    <Modal open onClose={onClose} title={isEdit ? 'Editar Alumno' : 'Nuevo Alumno'} maxWidth="max-w-2xl">
      {serverError && (
        <div className="mb-4 px-4 py-3 rounded-xl text-sm bg-danger-50 text-danger-600 border border-danger-100">{serverError}</div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Nombre" name="nombre" value={form.nombre} onChange={cambiar} required maxLength={100} error={fieldErrors.nombre} placeholder="Ej: Juan" />
          <FormField label="Apellido" name="apellido" value={form.apellido} onChange={cambiar} required maxLength={100} error={fieldErrors.apellido} placeholder="Ej: Pérez" />
          <FormField label="DNI" name="dni" value={form.dni} onChange={cambiar} required={!(isEdit && !alumno?.dni)} maxLength={9} inputMode="numeric" soloDigitos error={fieldErrors.dni} placeholder="Ej: 42567890" />
          <FormField label="Fecha Nacimiento" name="fecha_nacimiento" type="date" value={form.fecha_nacimiento} onChange={cambiar} required error={fieldErrors.fecha_nacimiento} max={hoyISO()} />
          <FormField label="Teléfono del alumno" name="telefono" value={form.telefono} onChange={cambiar} maxLength={15} inputMode="numeric" soloDigitos error={fieldErrors.telefono} placeholder="Si tiene uno propio" />
        </div>

        {/* ── Familia ── */}
        <div className="rounded-xl border border-card p-4 space-y-3">
          <p className="flex items-center gap-2 text-sm font-bold text-heading"><Home size={16} className="text-accent-400" /> Familia</p>

          {isEdit ? (
            <>
              {elegida
                ? tarjetaElegida(elegida, <button type="button" onClick={() => setElegida(null)} className="tap-target rounded-lg text-muted hover-surface cursor-pointer" aria-label="Deshacer el cambio de familia" title="Deshacer"><X size={16} /></button>)
                : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="text-sm text-body">{alumno!.familia ? <>Está en la familia <span className="font-semibold text-heading">{alumno!.familia.nombre}</span>.</> : 'Todavía no tiene familia.'}</p>
                    {!buscandoOtra && <button type="button" onClick={() => setBuscandoOtra(true)} className="text-sm font-semibold text-accent-500 hover:text-accent-600 cursor-pointer">Cambiar de familia</button>}
                  </div>
                )}
              {buscandoOtra && !elegida && (
                <div>
                  <BuscadorDeFamilia onElegir={elegir} excluirId={alumno!.familia?.id} incluirInactivas />
                  <p className="mt-1.5 text-xs text-muted">Las cuotas y los pagos que ya tiene quedan con él.</p>
                </div>
              )}
              {elegida && <p className="text-xs text-muted">Al guardar pasa a esta familia. Las cuotas y los pagos que ya tiene quedan con él.</p>}
            </>
          ) : elegida ? (
            tarjetaElegida(elegida, <button type="button" onClick={() => setElegida(null)} className="text-xs font-semibold text-accent-500 hover:text-accent-600 cursor-pointer shrink-0 mt-0.5">Cambiar</button>)
          ) : (
            <>
              {sugeridas.length > 0 && (
                <div>
                  <p className="text-xs text-muted mb-2">¿Es de alguna de estas familias? Si es hermano de alguien que ya está cargado, elegila.</p>
                  <div className="space-y-2">
                    {sugeridas.map((s) => (
                      <div key={s.id} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-card">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-heading">
                            Familia {s.nombre}
                            <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-semibold align-middle ${s.motivo === 'apellido' ? 'chip' : 'bg-success-100 text-success-700'}`}>{s.etiqueta}</span>
                            {!s.activo && <span className="ml-1.5 chip px-2 py-0.5 rounded-full text-[10px] font-semibold align-middle">Dada de baja</span>}
                          </p>
                          <p className="text-xs text-body truncate">{resumenDeFamilia(s)}</p>
                        </div>
                        <button type="button" onClick={() => elegir(s)}
                          className="shrink-0 px-3 min-h-[36px] rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold cursor-pointer transition-colors">Es esta</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs text-muted mb-2">
                  {sugeridas.length > 0 ? 'Si no es ninguna, es una familia nueva. Cargá al adulto responsable:' : 'Es una familia nueva. Cargá al adulto responsable:'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField label="Responsable" name="resp_nombre" value={responsable.nombre} onChange={cambiarResponsable} maxLength={200} error={fieldErrors.resp_nombre} placeholder="Ej: Laura Gómez" />
                  <FormField label="Teléfono" name="resp_telefono" value={responsable.telefono} onChange={cambiarResponsable} maxLength={15} inputMode="numeric" soloDigitos error={fieldErrors.resp_telefono} placeholder="Ej: 2236001234" />
                  <FormField label="Parentesco" name="resp_parentesco" value={responsable.parentesco} onChange={cambiarResponsable} maxLength={40} list="alumno-parentescos" placeholder="Ej: Madre" />
                  <FormField label="DNI del responsable" name="resp_dni" value={responsable.dni} onChange={cambiarResponsable} maxLength={9} inputMode="numeric" soloDigitos error={fieldErrors.resp_dni} placeholder="Opcional" />
                  <FormField label="Email" name="resp_email" type="email" value={responsable.email} onChange={cambiarResponsable} maxLength={100} error={fieldErrors.resp_email} placeholder="Opcional" />
                  <FormField label="Domicilio" name="direccion" value={direccion} onChange={(_, v) => setDireccion(v)} maxLength={300} placeholder="Ej: Av. Colón 1234" />
                </div>
                <datalist id="alumno-parentescos">{PARENTESCOS.map((p) => <option key={p} value={p} />)}</datalist>
                <p className="mt-2 text-xs text-muted">
                  {esMenor
                    ? 'Si todavía no tenés los datos del adulto, dejalo vacío: se completa después en la ficha de la familia.'
                    : 'Si es un adulto que viene solo, dejalo vacío: queda como su propio responsable.'}
                </p>
              </div>

              {buscandoOtra
                ? <BuscadorDeFamilia onElegir={elegir} incluirInactivas />
                : <button type="button" onClick={() => setBuscandoOtra(true)} className="text-xs font-semibold text-accent-500 hover:text-accent-600 cursor-pointer">Buscar una familia que ya existe</button>}
            </>
          )}
          {fieldErrors.familia_id && <p className="text-xs text-danger-500">{fieldErrors.familia_id}</p>}
        </div>

        <div>
          <label htmlFor="alumno-notas" className={LABEL}>Notas</label>
          <textarea id="alumno-notas" name="notas" value={form.notas} onChange={(e) => cambiar('notas', e.target.value)} rows={2}
            className="w-full px-3.5 py-2.5 rounded-xl border bg-input border-input text-sm text-heading placeholder:text-secondary-400 focus:outline-none focus:ring-2 focus:ring-accent-400/30 focus:border-accent-400 transition-colors resize-none" placeholder="Observaciones opcionales..." />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-card text-sm font-medium text-body hover-surface transition-colors cursor-pointer">
            Cancelar
          </button>
          <button type="submit" disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-accent-500 text-white text-sm font-semibold hover:bg-accent-600 disabled:opacity-50 transition-colors cursor-pointer">
            {saving ? 'Guardando...' : isEdit ? 'Guardar Cambios' : 'Crear Alumno'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
