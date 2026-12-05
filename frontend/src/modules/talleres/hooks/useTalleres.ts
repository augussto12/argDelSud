import { useState, useEffect, useCallback } from 'react';
import api from '../../../shared/api/client';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { showConfirm } from '../../../shared/hooks/useConfirmStore';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { getErrorMessage, getFieldErrors } from '../../../shared/utils/apiError';
import { fechaParaInput, fmtHora, hoyISO } from '../../../shared/utils/format';
import type { Taller, Dia, ApiResponse } from '../../../shared/types';
import type { Profesor, DiaForm, InscriptoInfo, TallerDetalle, Estructura, TallerForm } from '../types';
import { EMPTY_FORM, ESTRUCTURA_VACIA } from '../types';

export function useTalleres() {
  const [talleres, setTalleres] = useState<Taller[]>([]);
  const [profesores, setProfesores] = useState<Profesor[]>([]);
  const [dias, setDias] = useState<Dia[]>([]);
  const [estructura, setEstructura] = useState<Estructura>(ESTRUCTURA_VACIA);
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [search, setSearch] = useState('');
  const [verActivos, setVerActivos] = useState(true);
  /** '' = todas · 'sin' = grupos sin disciplina · un id */
  const [filtroDisciplina, setFiltroDisciplina] = useState('');
  const [savingLoad, setSavingLoad] = useState(false);
  const debouncedSearch = useDebounce(search, 300);

  // Form state
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Taller | null>(null);
  const [form, setForm] = useState<TallerForm>(EMPTY_FORM);
  const [diasForm, setDiasForm] = useState<DiaForm[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Detalle
  const [showDetalle, setShowDetalle] = useState(false);
  const [detalleTaller, setDetalleTaller] = useState<TallerDetalle | null>(null);

  // Inscribir
  const [showInscribir, setShowInscribir] = useState(false);
  const [inscribirTaller, setInscribirTaller] = useState<TallerDetalle | null>(null);
  const [alumnos, setAlumnos] = useState<InscriptoInfo[]>([]);
  const [alumnoSearch, setAlumnoSearch] = useState('');
  const [inscribiendoId, setInscribiendoId] = useState<number | null>(null);

  const fetchTalleres = useCallback(async () => {
    setLoading(true);
    setErrorCarga('');
    try {
      const params: Record<string, string> = { activo: String(verActivos) };
      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
      const res = await api.get<ApiResponse<Taller[]>>('/talleres', { params });
      setTalleres(res.data?.data ?? []);
    } catch (err) {
      setTalleres([]);
      setErrorCarga(getErrorMessage(err, 'No se pudieron cargar los grupos.'));
    } finally { setLoading(false); }
  }, [debouncedSearch, verActivos]);

  useEffect(() => { fetchTalleres(); }, [fetchTalleres]);

  const fetchEstructura = useCallback(async () => {
    try {
      const { data } = await api.get('/actividades/estructura');
      setEstructura(data.data ?? ESTRUCTURA_VACIA);
    } catch { /* la pantalla funciona igual: los grupos se ven sin agrupar */ }
  }, []);

  useEffect(() => {
    api.get('/profesores?activo=true').then(r => setProfesores(r.data.data || [])).catch(() => {});
    api.get('/talleres/dias').then(r => setDias(r.data.data || [])).catch(() => {});
    fetchEstructura();
  }, [fetchEstructura]);

  const talleresFiltrados = talleres.filter((t) =>
    filtroDisciplina === '' ? true
      : filtroDisciplina === 'sin' ? !t.disciplina_id
        : String(t.disciplina_id ?? '') === filtroDisciplina);

  // ─── Create / Edit ─────────────────────────────

  /** Primer día de la semana que todavía no está cargado en el formulario. */
  const primerDiaLibre = (usados: DiaForm[]) => {
    const ocupados = new Set(usados.map(d => d.dia_id));
    return dias.find(d => !ocupados.has(d.id))?.id ?? dias[0]?.id ?? 1;
  };

  const openCreate = () => {
    const activas = estructura.disciplinas.filter(d => d.activo);
    const preelegida = filtroDisciplina && filtroDisciplina !== 'sin' ? filtroDisciplina : activas.length === 1 ? String(activas[0].id) : '';
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      disciplina_id: preelegida,
      profesor_id: profesores.length === 1 ? String(profesores[0].id) : '',
      fecha_inicio: hoyISO(),
    });
    setDiasForm([{ dia_id: primerDiaLibre([]), hora_inicio: '17:00', hora_fin: '18:00' }]);
    setFieldErrors({});
    setShowModal(true);
  };

  const openEdit = (t: Taller) => {
    setEditing(t);
    setForm({
      nombre: t.nombre,
      disciplina_id: t.disciplina_id ? String(t.disciplina_id) : '',
      nivel_id: t.nivel_id ? String(t.nivel_id) : '',
      anio_desde: t.anio_desde ? String(t.anio_desde) : '',
      anio_hasta: t.anio_hasta && t.anio_hasta !== t.anio_desde ? String(t.anio_hasta) : '',
      sufijo: t.sufijo ?? '',
      sede_id: t.sede_id ? String(t.sede_id) : '',
      complementario: Boolean(t.complementario),
      precio: t.precio_propio != null ? String(t.precio_propio) : '',
      cupo_maximo: String(t.cupo_maximo),
      profesor_id: String(t.profesor_id),
      fecha_inicio: fechaParaInput(t.fecha_inicio),
      fecha_fin: fechaParaInput(t.fecha_fin),
    });
    setDiasForm(
      (t.tallerDias || []).map(td => ({
        dia_id: td.dia_id,
        hora_inicio: fmtHora(td.hora_inicio) || '17:00',
        hora_fin: fmtHora(td.hora_fin) || '18:00',
      }))
    );
    setFieldErrors({});
    setShowModal(true);
  };

  const limpiarErrorDias = () => { if (fieldErrors.dias) setFieldErrors({ ...fieldErrors, dias: '' }); };

  const addDia = () => {
    // Antes se agregaba siempre "Lunes": si no lo cambiabas, el taller quedaba con el día repetido y fallaba al guardar
    const ultimo = diasForm[diasForm.length - 1];
    setDiasForm([...diasForm, {
      dia_id: primerDiaLibre(diasForm),
      hora_inicio: ultimo?.hora_inicio ?? '17:00',
      hora_fin: ultimo?.hora_fin ?? '18:00',
    }]);
    limpiarErrorDias();
  };
  const removeDia = (i: number) => { setDiasForm(diasForm.filter((_, idx) => idx !== i)); limpiarErrorDias(); };
  const updateDia = (i: number, field: keyof DiaForm, value: string) => {
    setDiasForm(diasForm.map((d, idx) => idx === i ? { ...d, [field]: field === 'dia_id' ? parseInt(value) : value } : d));
    limpiarErrorDias();
  };

  /** `puedePrecios`: solo quien administra precios manda el precio propio del grupo. */
  const handleSubmit = async (puedePrecios: boolean) => {
    if (savingLoad) return;
    const errs: Record<string, string> = {};
    const cupo = Number(form.cupo_maximo);
    const precio = form.precio.trim() === '' ? null : parseFloat(form.precio.replace(',', '.'));
    const desde = form.anio_desde.trim() === '' ? null : Number(form.anio_desde);
    const hasta = form.anio_hasta.trim() === '' ? null : Number(form.anio_hasta);
    const anioValido = (a: number | null) => a === null || (Number.isInteger(a) && a >= 1930 && a <= 2100);

    if (!form.nombre.trim()) errs.nombre = 'El nombre es obligatorio';
    else if (form.nombre.trim().length < 2) errs.nombre = 'Mínimo 2 caracteres';
    if (precio !== null && (isNaN(precio) || precio < 0)) errs.precio = 'Ingresá un precio válido o dejalo vacío';
    if (!form.cupo_maximo || !Number.isInteger(cupo) || cupo <= 0) errs.cupo_maximo = 'Ingresá un cupo entero mayor a 0';
    else if (editing && cupo < (editing._count?.inscripciones ?? 0)) errs.cupo_maximo = `Ya hay ${editing._count?.inscripciones} inscriptos`;
    if (!form.profesor_id) errs.profesor_id = 'Elegí quién está a cargo';
    if (!form.fecha_inicio) errs.fecha_inicio = 'La fecha de inicio es obligatoria';
    if (form.fecha_fin && form.fecha_inicio && form.fecha_fin < form.fecha_inicio) errs.fecha_fin = 'No puede ser anterior al inicio';
    if (!anioValido(desde)) errs.anio_desde = 'Año inválido';
    if (!anioValido(hasta)) errs.anio_hasta = 'Año inválido';
    else if (desde !== null && hasta !== null && hasta < desde) errs.anio_hasta = 'No puede ser anterior al primero';
    else if (desde === null && hasta !== null) errs.anio_desde = 'Completá el primer año';

    if (diasForm.length === 0) errs.dias = 'Agregá al menos un día';
    else if (new Set(diasForm.map(d => d.dia_id)).size !== diasForm.length) errs.dias = 'Hay un día de la semana repetido';
    else if (diasForm.some(d => !d.hora_inicio || !d.hora_fin)) errs.dias = 'Completá el horario de todos los días';
    else if (diasForm.some(d => d.hora_fin <= d.hora_inicio)) errs.dias = 'La hora de fin debe ser posterior a la de inicio';

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingLoad(true);
    try {
      const precioAnterior = editing?.precio_propio ?? null;
      const payload: Record<string, unknown> = {
        nombre: form.nombre.trim(),
        disciplina_id: form.disciplina_id ? parseInt(form.disciplina_id) : null,
        nivel_id: form.nivel_id ? parseInt(form.nivel_id) : null,
        anio_desde: desde,
        anio_hasta: hasta ?? desde,
        sufijo: form.sufijo.trim() || null,
        sede_id: form.sede_id ? parseInt(form.sede_id) : null,
        complementario: form.complementario,
        cupo_maximo: cupo,
        profesor_id: parseInt(form.profesor_id),
        fecha_inicio: form.fecha_inicio,
        fecha_fin: form.fecha_fin || null,
        dias: diasForm,
      };
      // El precio se manda solo si cambió: cargarlo de nuevo crearía otra fila en el historial
      if (puedePrecios && precio !== precioAnterior && (editing || precio !== null)) payload.precio = precio;

      if (editing) {
        await api.put(`/talleres/${editing.id}`, payload);
        useToastStore.getState().success('Grupo actualizado');
      } else {
        await api.post('/talleres', payload);
        useToastStore.getState().success('Grupo creado');
      }
      setShowModal(false);
      fetchTalleres();
      fetchEstructura();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) setFieldErrors(porCampo);
      else useToastStore.getState().error(getErrorMessage(err, 'No se pudo guardar el grupo'));
    } finally { setSavingLoad(false); }
  };

  const handleDesactivar = async (t: Taller) => {
    const inscriptos = t._count?.inscripciones ?? 0;
    const confirmed = await showConfirm({
      title: 'Dar de baja el grupo',
      message: `¿Seguro que querés dar de baja "${t.nombre}"?${inscriptos > 0 ? ` Tiene ${inscriptos} ${inscriptos === 1 ? 'inscripto' : 'inscriptos'}.` : ''} No se le van a generar más cuotas.`,
      confirmText: 'Dar de baja', variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await api.delete(`/talleres/${t.id}`);
      useToastStore.getState().success('Grupo dado de baja', 'Lo encontrás en la pestaña "Inactivos".');
      fetchTalleres();
      fetchEstructura();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'No se pudo dar de baja'));
    }
  };

  const handleReactivar = async (t: Taller) => {
    try {
      await api.put(`/talleres/${t.id}`, { activo: true });
      useToastStore.getState().success('Grupo reactivado');
      fetchTalleres();
      fetchEstructura();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'No se pudo reactivar'));
    }
  };

  // ─── Detalle ───────────────────────────────────
  const fetchDetalle = async (id: number): Promise<TallerDetalle | null> => {
    try {
      const { data } = await api.get(`/talleres/${id}`);
      return data.data as TallerDetalle;
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'No se pudo cargar el grupo'));
      return null;
    }
  };

  const openDetalle = async (id: number) => {
    const detalle = await fetchDetalle(id);
    if (!detalle) return;
    setDetalleTaller(detalle);
    setShowDetalle(true);
  };

  // ─── Inscribir ─────────────────────────────────
  const fetchAlumnos = useCallback(async (q: string) => {
    try {
      const params: Record<string, string> = { activo: 'true' };
      if (q.trim()) params.search = q.trim();
      const { data } = await api.get('/alumnos', { params });
      setAlumnos((data.data || []).map((a: InscriptoInfo) => ({ id: a.id, nombre: a.nombre, apellido: a.apellido, dni: a.dni })));
    } catch { setAlumnos([]); }
  }, []);

  const openInscribir = async (tallerId: number) => {
    const detalle = await fetchDetalle(tallerId);
    if (!detalle) return;
    setShowDetalle(false);
    setInscribirTaller(detalle);
    setAlumnoSearch('');
    setAlumnos([]);
    setShowInscribir(true);
  };

  const handleInscribir = async (alumnoId: number) => {
    if (!inscribirTaller || inscribiendoId !== null) return;
    setInscribiendoId(alumnoId);
    try {
      const { data } = await api.post(`/talleres/${inscribirTaller.id}/inscribir`, { alumno_id: alumnoId });
      useToastStore.getState().success('Alumno inscripto', data.cuotasGeneradas > 0 ? 'Ya tiene generada su cuota de este mes.' : undefined);
      // El modal queda abierto para inscribir a varios seguidos; se refresca el cupo
      const actualizado = await fetchDetalle(inscribirTaller.id);
      if (actualizado) setInscribirTaller(actualizado);
      fetchTalleres();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'Error al inscribir'));
    } finally { setInscribiendoId(null); }
  };

  const handleDesinscribir = async (tallerId: number, alumno: InscriptoInfo) => {
    const confirmed = await showConfirm({
      title: 'Quitar del grupo',
      message: `¿Seguro que querés quitar a ${alumno.nombre} ${alumno.apellido} de este grupo? Las cuotas ya generadas se conservan.`,
      confirmText: 'Quitar', variant: 'warning',
    });
    if (!confirmed) return;
    try {
      await api.delete(`/talleres/${tallerId}/desinscribir/${alumno.id}`);
      useToastStore.getState().success('Alumno quitado del grupo');
      const actualizado = await fetchDetalle(tallerId);
      if (actualizado) setDetalleTaller(actualizado);
      fetchTalleres();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'Error al quitar al alumno'));
    }
  };

  return {
    talleres, talleresFiltrados, profesores, dias, estructura, fetchEstructura, fetchTalleres,
    loading, errorCarga, savingLoad, search, setSearch, debouncedSearch,
    verActivos, setVerActivos, filtroDisciplina, setFiltroDisciplina,
    // Form
    showModal, setShowModal, editing, form, setForm, diasForm, fieldErrors, setFieldErrors,
    openCreate, openEdit, addDia, removeDia, updateDia, handleSubmit,
    handleDesactivar, handleReactivar,
    // Detalle
    showDetalle, setShowDetalle, detalleTaller, openDetalle,
    // Inscribir
    showInscribir, setShowInscribir, alumnos, alumnoSearch, setAlumnoSearch,
    inscribirTaller, inscribiendoId, openInscribir, fetchAlumnos,
    handleInscribir, handleDesinscribir,
  };
}
