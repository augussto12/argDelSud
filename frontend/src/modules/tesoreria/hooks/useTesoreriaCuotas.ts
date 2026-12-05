import { useState, useEffect, useCallback } from 'react';
import api from '../../../shared/api/client';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { showConfirm } from '../../../shared/hooks/useConfirmStore';
import { getErrorMessage } from '../../../shared/utils/apiError';
import { MESES } from '../../../shared/utils/format';
import type { Cuota, ResumenMes, TallerOption } from '../types';

export interface PagoForm { monto_abonado: string; metodo_pago: string; observaciones: string }

export function useTesoreriaCuotas() {
  const [cuotas, setCuotas] = useState<Cuota[]>([]);
  const [resumen, setResumen] = useState<ResumenMes | null>(null);
  const [talleres, setTalleres] = useState<TallerOption[]>([]);
  const [filtroTaller, setFiltroTaller] = useState('');
  const [filtroMes, setFiltroMes] = useState(new Date().getMonth() + 1);
  const [filtroAnio, setFiltroAnio] = useState(new Date().getFullYear());
  const [filtroEstado, setFiltroEstado] = useState('');
  const [filtroConcepto, setFiltroConcepto] = useState('');
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadingCuotas, setLoadingCuotas] = useState(false);
  const [loadingAction, setLoadingAction] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    api.get('/talleres?activo=true').then(r => setTalleres(r.data.data || [])).catch(() => { });
  }, []);

  /** El panel del mes: cuánto se espera, cuánto entró y qué hay para revisar. */
  const fetchResumen = useCallback(async () => {
    try {
      const { data } = await api.get('/cuotas/mes', { params: { mes: filtroMes, anio: filtroAnio } });
      setResumen(data.data ?? null);
    } catch { setResumen(null); }
  }, [filtroMes, filtroAnio]);

  const fetchCuotas = useCallback(async () => {
    setLoadingCuotas(true);
    setErrorCarga('');
    fetchResumen();
    try {
      const params: Record<string, string | number> = { mes: filtroMes, anio: filtroAnio };
      if (filtroTaller) params.taller_id = filtroTaller;
      if (filtroEstado) params.estado = filtroEstado;
      if (filtroConcepto) params.concepto = filtroConcepto;
      const { data } = await api.get('/cuotas', { params });
      setCuotas(data.data || []);
    } catch (err) {
      setCuotas([]);
      setErrorCarga(getErrorMessage(err, 'No se pudieron cargar las cuotas.'));
    } finally { setLoadingPage(false); setLoadingCuotas(false); }
  }, [filtroTaller, filtroMes, filtroAnio, filtroEstado, filtroConcepto, fetchResumen]);

  const paginatedCuotas = cuotas.slice((page - 1) * pageSize, page * pageSize);

  /**
   * Las cuotas se generan solas (todos los días y al inscribir a alguien). Este botón genera
   * en el momento lo que falte: sirve si se cargaron inscripciones tarde o para adelantar el mes que viene.
   */
  const handleActualizar = async () => {
    const periodo = `${MESES[filtroMes]} ${filtroAnio}`;
    const confirmed = await showConfirm({
      title: `Actualizar las cuotas de ${periodo}`,
      message: `Se van a generar las cuotas de ${periodo} que todavía falten, con los precios y los descuentos de hoy. Las que ya existen no se modifican.`,
      confirmText: 'Actualizar',
    });
    if (!confirmed) return;

    setLoadingAction(true);
    try {
      const { data } = await api.post('/cuotas/mes/actualizar', { mes: filtroMes, anio: filtroAnio });
      const generadas = data.data?.generadas ?? 0;
      if (generadas > 0) useToastStore.getState().success('Cuotas generadas', data.message);
      else useToastStore.getState().info('Sin cuotas nuevas', data.message);
      setPage(1);
      fetchCuotas();
    } catch (err) {
      useToastStore.getState().error('No se pudieron generar las cuotas', getErrorMessage(err));
    } finally { setLoadingAction(false); }
  };

  /** Devuelve true si el pago se registró. */
  const handleRegistrarPago = async (cuotaId: number, pagoForm: PagoForm): Promise<boolean> => {
    const monto = parseFloat(pagoForm.monto_abonado.replace(',', '.'));
    if (!pagoForm.monto_abonado || isNaN(monto) || monto <= 0) {
      useToastStore.getState().error('Ingresá un monto válido mayor a 0');
      return false;
    }
    setLoadingAction(true);
    try {
      const { data } = await api.post('/cuotas/pagos', {
        cuota_id: cuotaId,
        monto_abonado: monto,
        metodo_pago: pagoForm.metodo_pago,
        observaciones: pagoForm.observaciones || null,
      });
      useToastStore.getState().success(data.cuotaPagada ? 'Pago registrado: cuota cancelada' : 'Pago parcial registrado');
      fetchCuotas();
      return true;
    } catch (err) {
      useToastStore.getState().error('No se pudo registrar el pago', getErrorMessage(err));
      return false;
    } finally { setLoadingAction(false); }
  };

  /**
   * Anula un pago (baja lógica): no se borra, queda visible como anulado y deja de contar.
   * Devuelve true si se anuló.
   */
  const handleAnularPago = async (pagoId: number): Promise<boolean> => {
    const confirmed = await showConfirm({
      title: 'Anular pago',
      message: '¿Seguro que querés anular este pago? La cuota vuelve a quedar con ese saldo pendiente. El pago no se borra: queda registrado como anulado, con quién y cuándo lo anuló.',
      confirmText: 'Anular pago', variant: 'danger',
    });
    if (!confirmed) return false;
    try {
      await api.patch(`/cuotas/pagos/${pagoId}/anular`);
      useToastStore.getState().success('Pago anulado');
      fetchCuotas();
      return true;
    } catch (err) {
      useToastStore.getState().error('No se pudo anular el pago', getErrorMessage(err));
      return false;
    }
  };

  /** Devuelve true si la cuota se anuló. */
  const handleAnularCuota = async (id: number): Promise<boolean> => {
    const confirmed = await showConfirm({ title: 'Anular cuota', message: '¿Seguro que querés anular esta cuota? Deja de contar como deuda y no se puede volver a activar.', confirmText: 'Anular', variant: 'danger' });
    if (!confirmed) return false;
    try {
      await api.patch(`/cuotas/${id}/anular`);
      useToastStore.getState().success('Cuota anulada');
      fetchCuotas();
      return true;
    } catch (err) {
      useToastStore.getState().error('No se pudo anular la cuota', getErrorMessage(err));
      return false;
    }
  };

  return {
    cuotas, paginatedCuotas, talleres, resumen,
    filtroTaller, setFiltroTaller,
    filtroMes, setFiltroMes,
    filtroAnio, setFiltroAnio,
    filtroEstado, setFiltroEstado,
    filtroConcepto, setFiltroConcepto,
    loadingPage, loadingCuotas, loadingAction, errorCarga,
    page, setPage, pageSize, setPageSize,
    fetchCuotas,
    handleActualizar, handleRegistrarPago, handleAnularPago, handleAnularCuota,
  };
}
