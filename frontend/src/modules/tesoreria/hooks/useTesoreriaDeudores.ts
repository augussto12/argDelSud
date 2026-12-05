import { useState, useCallback } from 'react';
import api from '../../../shared/api/client';
import { getErrorMessage } from '../../../shared/utils/apiError';
import type { DeudorFamilia } from '../../cobros/tipos';

/** Las familias que deben, de la más atrasada a la menos (GET /cobros/deudores). */
export function useTesoreriaDeudores() {
  const [deudores, setDeudores] = useState<DeudorFamilia[]>([]);
  /** El texto del aviso por WhatsApp, tal como está en Configuración */
  const [mensaje, setMensaje] = useState('');
  const [loadingDeudores, setLoadingDeudores] = useState(false);
  const [errorDeudores, setErrorDeudores] = useState('');

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const fetchDeudores = useCallback(async () => {
    setLoadingDeudores(true);
    setErrorDeudores('');
    try {
      const { data } = await api.get('/cobros/deudores');
      setDeudores(data.data || []);
      setMensaje(data.mensaje || '');
    } catch (err) {
      setDeudores([]);
      setErrorDeudores(getErrorMessage(err, 'No se pudieron cargar los deudores.'));
    } finally { setLoadingDeudores(false); }
  }, []);

  const paginatedDeudores = deudores.slice((page - 1) * pageSize, page * pageSize);

  return {
    deudores, paginatedDeudores, mensaje,
    loadingDeudores, errorDeudores,
    page, setPage, pageSize, setPageSize,
    fetchDeudores,
  };
}
