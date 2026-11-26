import { useState, useEffect, useCallback } from 'react';
import api from '../../../shared/api/client';
import { getErrorMessage } from '../../../shared/utils/apiError';
import type { CuentaAlumno, AlumnoSearch } from '../types';

export function useTesoreriaCuenta() {
  const [searchAlumno, setSearchAlumno] = useState('');
  const [alumnosResults, setAlumnosResults] = useState<AlumnoSearch[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [cuentaData, setCuentaData] = useState<CuentaAlumno | null>(null);
  const [selectedAlumnoId, setSelectedAlumnoId] = useState<number | null>(null);
  const [loadingCuenta, setLoadingCuenta] = useState(false);
  const [errorCuenta, setErrorCuenta] = useState('');

  // Búsqueda de alumnos con debounce. Incluye inactivos: un ex-alumno puede tener deuda.
  useEffect(() => {
    const q = searchAlumno.trim();
    if (q.length < 2) return;
    let cancelado = false;
    const timer = setTimeout(async () => {
      setBuscando(true);
      try {
        const { data } = await api.get('/alumnos', { params: { search: q } });
        if (!cancelado) setAlumnosResults((data.data || []).slice(0, 10));
      } catch {
        if (!cancelado) setAlumnosResults([]);
      } finally { if (!cancelado) setBuscando(false); }
    }, 300);
    return () => { cancelado = true; clearTimeout(timer); };
  }, [searchAlumno]);

  const fetchCuenta = useCallback(async (alumnoId: number) => {
    setLoadingCuenta(true);
    setErrorCuenta('');
    try {
      const { data } = await api.get(`/cuotas/cuenta/${alumnoId}`);
      setCuentaData(data.data);
    } catch (err) {
      setCuentaData(null);
      setErrorCuenta(getErrorMessage(err, 'No se pudo cargar la cuenta del alumno.'));
    } finally { setLoadingCuenta(false); }
  }, []);

  useEffect(() => { if (selectedAlumnoId) fetchCuenta(selectedAlumnoId); }, [selectedAlumnoId, fetchCuenta]);

  /** Refresca la cuenta abierta (después de registrar o eliminar un pago). */
  const refrescar = useCallback(() => { if (selectedAlumnoId) fetchCuenta(selectedAlumnoId); }, [selectedAlumnoId, fetchCuenta]);

  const selectAlumno = (id: number) => {
    if (id !== selectedAlumnoId) setCuentaData(null);
    setSelectedAlumnoId(id);
    setSearchAlumno('');
    setAlumnosResults([]);
  };

  const clearAlumno = () => {
    setSelectedAlumnoId(null);
    setCuentaData(null);
    setErrorCuenta('');
    setSearchAlumno('');
    setAlumnosResults([]);
  };

  // Con menos de 2 letras no hay resultados que mostrar
  const resultados = searchAlumno.trim().length < 2 ? [] : alumnosResults;

  return {
    searchAlumno, setSearchAlumno,
    alumnosResults: resultados, buscando,
    cuentaData, loadingCuenta, errorCuenta,
    selectedAlumnoId,
    selectAlumno, clearAlumno,
    fetchCuenta, refrescar,
  };
}
