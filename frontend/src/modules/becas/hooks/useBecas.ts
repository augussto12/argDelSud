import { useState, useEffect, useCallback } from 'react';
import api from '../../../shared/api/client';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { showConfirm } from '../../../shared/hooks/useConfirmStore';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { getErrorMessage, getFieldErrors } from '../../../shared/utils/apiError';
import { fechaParaInput } from '../../../shared/utils/format';

export interface Beca {
  id: number;
  porcentaje_descuento: string;
  motivo: string | null;
  fecha_inicio: string;
  fecha_fin: string;
  activa: boolean;
  inscripcion: {
    alumno: { id: number; nombre: string; apellido: string; dni: string };
    taller: { id: number; nombre: string };
  };
}

export interface Inscripcion {
  id: number;
  alumno: { id: number; nombre: string; apellido: string; dni: string };
  taller: { id: number; nombre: string };
}

const EMPTY_FORM = { inscripcion_id: '', porcentaje_descuento: '', motivo: '', fecha_inicio: '', fecha_fin: '', aplicar_cuota_actual: true };

export function useBecas() {
  const [becas, setBecas] = useState<Beca[]>([]);
  const [inscripciones, setInscripciones] = useState<Inscripcion[]>([]);
  const [filtroActiva, setFiltroActiva] = useState('true');
  const [searchInsc, setSearchInsc] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingBeca, setEditingBeca] = useState<Beca | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [loadingPage, setLoadingPage] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const debouncedSearchInsc = useDebounce(searchInsc, 300);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const fetchBecas = useCallback(async () => {
    setErrorCarga('');
    try {
      const params: Record<string, string> = {};
      if (filtroActiva !== '') params.activa = filtroActiva;
      const { data } = await api.get('/becas', { params });
      setBecas(data.data || []);
    } catch (err) {
      setBecas([]);
      setErrorCarga(getErrorMessage(err, 'No se pudieron cargar las becas.'));
    }
    finally { setLoadingPage(false); }
  }, [filtroActiva]);

  const fetchInscripciones = useCallback(async () => {
    try {
      const params: Record<string, string> = {};
      if (debouncedSearchInsc.trim()) params.search = debouncedSearchInsc.trim();
      const { data } = await api.get('/becas/inscripciones', { params });
      setInscripciones(data.data || []);
    } catch { setInscripciones([]); }
  }, [debouncedSearchInsc]);

  useEffect(() => { setPage(1); fetchBecas(); }, [fetchBecas]);
  // Solo hace falta la lista de inscripciones al crear (al editar, la inscripción no se cambia)
  useEffect(() => { if (showModal && !editingBeca) fetchInscripciones(); }, [showModal, editingBeca, fetchInscripciones]);

  const paginatedBecas = becas.slice((page - 1) * pageSize, page * pageSize);

  const openCreate = () => {
    setEditingBeca(null);
    setForm({ ...EMPTY_FORM });
    setSearchInsc('');
    setFieldErrors({});
    setShowModal(true);
  };

  const openEdit = (beca: Beca) => {
    setEditingBeca(beca);
    setForm({
      inscripcion_id: '',
      porcentaje_descuento: String(parseFloat(beca.porcentaje_descuento)),
      motivo: beca.motivo || '',
      fecha_inicio: fechaParaInput(beca.fecha_inicio),
      fecha_fin: fechaParaInput(beca.fecha_fin),
      aplicar_cuota_actual: true,
    });
    setFieldErrors({});
    setShowModal(true);
  };

  const handleSubmit = async () => {
    if (loading) return;
    const errs: Record<string, string> = {};
    if (!editingBeca && !form.inscripcion_id) errs.inscripcion_id = 'Seleccioná un alumno inscripto';
    const pct = parseFloat(form.porcentaje_descuento);
    if (!form.porcentaje_descuento || isNaN(pct)) errs.porcentaje_descuento = 'Ingresá un porcentaje';
    else if (pct < 1 || pct > 100) errs.porcentaje_descuento = 'Debe ser entre 1 y 100';
    if (!form.fecha_inicio) errs.fecha_inicio = 'La fecha de inicio es obligatoria';
    if (!form.fecha_fin) errs.fecha_fin = 'La fecha de fin es obligatoria';
    else if (form.fecha_inicio && form.fecha_fin < form.fecha_inicio) errs.fecha_fin = 'No puede ser anterior al inicio';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      if (editingBeca) {
        const { data } = await api.patch(`/becas/${editingBeca.id}`, {
          porcentaje_descuento: pct,
          motivo: form.motivo || null,
          fecha_inicio: form.fecha_inicio,
          fecha_fin: form.fecha_fin,
          aplicar_cuota_actual: form.aplicar_cuota_actual,
        });
        useToastStore.getState().success('Beca actualizada', data.cuotaActualizada ? 'Se recalculó la cuota pendiente de este mes.' : undefined);
      } else {
        const { data } = await api.post('/becas', {
          inscripcion_id: parseInt(form.inscripcion_id),
          porcentaje_descuento: pct,
          motivo: form.motivo || null,
          fecha_inicio: form.fecha_inicio,
          fecha_fin: form.fecha_fin,
          aplicar_cuota_actual: form.aplicar_cuota_actual,
        });
        useToastStore.getState().success('Beca creada', data.cuotaActualizada ? 'Se recalculó la cuota pendiente de este mes.' : 'Se aplica a las cuotas que se generen dentro de su vigencia.');
      }
      setShowModal(false);
      fetchBecas();
    } catch (err) {
      const porCampo = getFieldErrors(err);
      if (porCampo) setFieldErrors(porCampo);
      else useToastStore.getState().error(getErrorMessage(err, 'Error al guardar beca'));
    } finally { setLoading(false); }
  };

  const handleDesactivar = async (id: number) => {
    const confirmed = await showConfirm({ title: 'Desactivar beca', message: '¿Seguro que querés desactivar esta beca? Las cuotas ya generadas no cambian; las próximas se generan sin descuento.', confirmText: 'Desactivar', variant: 'danger' });
    if (!confirmed) return;
    try {
      await api.patch(`/becas/${id}/desactivar`);
      useToastStore.getState().success('Beca desactivada');
      fetchBecas();
    } catch (err) {
      useToastStore.getState().error(getErrorMessage(err, 'Error al desactivar beca'));
    }
  };

  return {
    becas, paginatedBecas, inscripciones,
    filtroActiva, setFiltroActiva,
    searchInsc, setSearchInsc,
    showModal, setShowModal,
    editingBeca, form, setForm,
    loading, loadingPage, errorCarga,
    fieldErrors, setFieldErrors,
    page, setPage, pageSize, setPageSize,
    openCreate, openEdit, handleSubmit, handleDesactivar,
  };
}
