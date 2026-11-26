import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import api from '../../shared/api/client';
import type { Taller, ApiResponse } from '../../shared/types';
import { Check, X as XIcon, Loader2, ClipboardCheck, ChevronDown, Info, CheckCircle2, ArrowLeft } from 'lucide-react';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import SpinnerIcon from '../../shared/components/SpinnerIcon';
import { getErrorMessage } from '../../shared/utils/apiError';
import { hoyISO, diaDeLaSemana, fmtFecha } from '../../shared/utils/format';
import { useEsProfesor } from '../../shared/hooks/useAuthStore';

interface AsistenciaEntry {
  alumno: { id: number; nombre: string; apellido: string; dni: string };
  presente: boolean | null;
}

export default function AsistenciaPage() {
  const esProfesor = useEsProfesor();
  // Desde "Mis cursos" se llega con el curso (y a veces la fecha) ya elegidos: /asistencia?taller=3&fecha=2026-11-26
  const [params] = useSearchParams();
  const fechaPedida = params.get('fecha') ?? '';
  const [talleres, setTalleres] = useState<Taller[]>([]);
  const [talleresCargados, setTalleresCargados] = useState(false);
  const [selectedTaller, setSelectedTaller] = useState<number | null>(() => Number(params.get('taller')) || null);
  // Fecha LOCAL del dispositivo: con toISOString() (UTC), después de las 21:00 quedaba el día siguiente
  const [fecha, setFecha] = useState(() => (/^\d{4}-\d{2}-\d{2}$/.test(fechaPedida) && fechaPedida <= hoyISO() ? fechaPedida : hoyISO()));
  const [lista, setLista] = useState<AsistenciaEntry[]>([]);
  const [yaRegistrada, setYaRegistrada] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorLista, setErrorLista] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<ApiResponse<Taller[]>>('/talleres', { params: { activo: 'true' } })
      .then(res => {
        const lista = res.data?.data ?? [];
        setTalleres(lista);
        // Si vino un taller que no existe (o no es suyo) se descarta; con un solo curso, queda elegido
        setSelectedTaller(prev => (prev && lista.some(t => t.id === prev) ? prev : lista.length === 1 ? lista[0].id : null));
      })
      .catch(err => useToastStore.getState().error(getErrorMessage(err, 'No se pudieron cargar los talleres')))
      .finally(() => setTalleresCargados(true));
  }, []);

  const loadLista = useCallback(async () => {
    if (!selectedTaller || !fecha) return;
    setLoading(true);
    setErrorLista('');
    try {
      const res = await api.get(`/asistencias/taller/${selectedTaller}`, { params: { fecha } });
      setLista(res.data.data ?? []);
      setYaRegistrada(Boolean(res.data.yaRegistrada));
    } catch (err) {
      // Importante: vaciar la lista. Antes quedaba la del taller anterior y se podía guardar en el taller equivocado.
      setLista([]);
      setYaRegistrada(false);
      setErrorLista(getErrorMessage(err, 'No se pudo cargar la lista.'));
    } finally { setLoading(false); setDirty(false); }
  }, [selectedTaller, fecha]);

  useEffect(() => { loadLista(); }, [loadLista]);

  /** Cambiar de taller o de fecha descarta lo marcado sin guardar: se confirma antes. */
  const cambiarCon = async (aplicar: () => void) => {
    if (dirty) {
      const ok = await showConfirm({
        title: 'Cambios sin guardar',
        message: 'Marcaste asistencias que todavía no guardaste. Si cambiás de lista se pierden.',
        confirmText: 'Descartar cambios', cancelText: 'Seguir editando', variant: 'warning',
      });
      if (!ok) return;
    }
    aplicar();
  };

  const togglePresente = (alumnoId: number) => {
    setLista(prev => prev.map(item =>
      item.alumno.id === alumnoId ? { ...item, presente: item.presente !== true } : item
    ));
    setDirty(true);
  };

  const marcarTodos = (presente: boolean) => {
    setLista(prev => prev.map(item => ({ ...item, presente })));
    setDirty(true);
  };

  const presentes = lista.filter(i => i.presente === true).length;
  const ausentes = lista.filter(i => i.presente === false).length;
  const sinMarcar = lista.length - presentes - ausentes;

  const guardar = async () => {
    if (!selectedTaller || saving) return;
    if (sinMarcar > 0) {
      const ok = await showConfirm({
        title: 'Alumnos sin marcar',
        message: `${sinMarcar === 1 ? 'Hay 1 alumno sin marcar: se va a guardar como ausente' : `Hay ${sinMarcar} alumnos sin marcar: se van a guardar como ausentes`}. ¿Guardar igual?`,
        confirmText: 'Guardar', cancelText: 'Revisar', variant: 'warning',
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const asistencias = lista.map(item => ({ alumno_id: item.alumno.id, presente: item.presente === true }));
      await api.post('/asistencias', { taller_id: selectedTaller, fecha, asistencias });
      // Reflejar lo que quedó guardado: los "sin marcar" pasan a ausentes
      setLista(prev => prev.map(item => ({ ...item, presente: item.presente === true })));
      setYaRegistrada(true);
      setDirty(false);
      const faltaron = lista.length - presentes;
      useToastStore.getState().success('Asistencia guardada', `${presentes} ${presentes === 1 ? 'presente' : 'presentes'} · ${faltaron} ${faltaron === 1 ? 'ausente' : 'ausentes'}`);
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar la asistencia', getErrorMessage(err));
    } finally { setSaving(false); }
  };

  const taller = talleres.find(t => t.id === selectedTaller);
  const diaElegido = fecha ? diaDeLaSemana(fecha) : '';
  const diasDelTaller = (taller?.tallerDias ?? []).map(td => td.dia?.nombre).filter(Boolean) as string[];
  const fueraDeDia = Boolean(taller && diasDelTaller.length > 0 && !diasDelTaller.includes(diaElegido));
  const esHoy = fecha === hoyISO();

  return (
    <div className="animate-slideUp space-y-5">
      <div>
        {esProfesor && (
          <Link to="/mis-cursos" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-500 hover:text-accent-600 dark:text-accent-300 mb-2">
            <ArrowLeft size={15} /> Mis cursos
          </Link>
        )}
        <h1 className="text-2xl font-bold text-heading">Pasar Lista</h1>
        <p className="text-sm text-muted mt-0.5">{esProfesor ? 'Asistencia de tus cursos' : 'Control de asistencia por taller'}</p>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative sm:w-72">
          <select value={selectedTaller ?? ''} aria-label="Taller"
            onChange={(e) => { const v = Number(e.target.value) || null; cambiarCon(() => setSelectedTaller(v)); }}
            className="w-full appearance-none px-3.5 py-3 pr-10 rounded-xl border bg-input border-input text-sm text-heading cursor-pointer transition-colors min-h-[48px]">
            <option value="">{esProfesor ? 'Elegí un curso...' : 'Seleccionar taller...'}</option>
            {talleres.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
          <ChevronDown size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-secondary-400 pointer-events-none" />
        </div>
        <input type="date" value={fecha} max={hoyISO()} aria-label="Fecha"
          onChange={(e) => { const v = e.target.value; if (v) cambiarCon(() => setFecha(v)); }}
          className="sm:w-44 px-3.5 py-3 rounded-xl border bg-input border-input text-sm text-heading transition-colors min-h-[48px]" />
      </div>

      {!selectedTaller && (
        <div className="bg-card border border-card rounded-xl flex flex-col items-center justify-center py-16 text-muted text-center px-4">
          <ClipboardCheck size={36} className="mb-3 text-secondary-300" />
          {esProfesor && talleresCargados && talleres.length === 0 ? (
            <>
              <p className="font-medium text-body">Todavía no tenés cursos asignados</p>
              <p className="text-sm mt-1">La administración te los asigna desde Talleres.</p>
            </>
          ) : (
            <>
              <p className="font-medium text-body">Elegí {esProfesor ? 'un curso' : 'un taller'} para pasar lista</p>
              <p className="text-sm mt-1">Tocá cada alumno para marcarlo presente o ausente.</p>
            </>
          )}
        </div>
      )}

      {selectedTaller && (
        <div className="bg-card border border-card rounded-xl">
          {/* Aviso: el taller no se dicta ese día de la semana */}
          {fueraDeDia && !loading && (
            <div className="flex items-start gap-2 px-5 py-3 bg-warning-50 text-warning-700 text-sm border-b border-warning-200 rounded-t-xl">
              <Info size={16} className="shrink-0 mt-0.5" />
              <span>El {fmtFecha(fecha)} es <strong>{diaElegido.toLowerCase()}</strong> y este taller se dicta los {diasDelTaller.join(' y ').toLowerCase()}. Revisá la fecha antes de guardar.</span>
            </div>
          )}

          {/* Summary bar */}
          <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 bg-surface-alt border-b border-card ${fueraDeDia && !loading ? '' : 'rounded-t-xl'}`}>
            <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-sm">
              <span className="text-body font-medium">
                {diaElegido} {fmtFecha(fecha)}{esHoy ? ' (hoy)' : ''} · {lista.length} {lista.length === 1 ? 'inscripto' : 'inscriptos'}
              </span>
              {lista.length > 0 && (
                <>
                  <span className="flex items-center gap-1 text-xs font-semibold text-success-600">
                    <span className="w-2 h-2 rounded-full bg-success-500" /> {presentes} presentes
                  </span>
                  <span className="flex items-center gap-1 text-xs font-semibold text-danger-500">
                    <span className="w-2 h-2 rounded-full bg-danger-500" /> {ausentes} ausentes
                  </span>
                  {sinMarcar > 0 && (
                    <span className="flex items-center gap-1 text-xs font-semibold text-muted">
                      <span className="w-2 h-2 rounded-full bg-secondary-300" /> {sinMarcar} sin marcar
                    </span>
                  )}
                </>
              )}
            </div>
            {lista.length > 0 && (
              <div className="flex gap-2">
                <button onClick={() => marcarTodos(true)}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-semibold bg-success-50 text-success-700 hover:bg-success-100 transition-colors cursor-pointer min-h-[44px]">
                  <Check size={15} /> Todos presentes
                </button>
                <button onClick={() => marcarTodos(false)}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-semibold bg-danger-50 text-danger-700 hover:bg-danger-100 transition-colors cursor-pointer min-h-[44px]">
                  <XIcon size={15} /> Todos ausentes
                </button>
              </div>
            )}
          </div>

          {/* List */}
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16">
              <SpinnerIcon className="mb-3" />
              <p className="text-muted font-medium text-sm">Cargando lista...</p>
            </div>
          ) : errorLista ? (
            <div className="flex flex-col items-center justify-center py-16 text-center px-4">
              <p className="text-danger-500 font-medium text-sm mb-3">{errorLista}</p>
              <button onClick={loadLista} className="px-4 py-2 rounded-lg border border-card text-sm font-semibold text-body hover-surface cursor-pointer">Reintentar</button>
            </div>
          ) : lista.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted text-center px-4">
              <ClipboardCheck size={36} className="mb-2 text-secondary-300" />
              <p>Este taller todavía no tiene alumnos inscriptos</p>
              <p className="text-xs mt-1">{esProfesor ? 'Las inscripciones las carga la administración.' : 'Se inscriben desde la sección Talleres.'}</p>
            </div>
          ) : (
            <div className="divide-card">
              {lista.map((item) => (
                <button key={item.alumno.id} onClick={() => togglePresente(item.alumno.id)}
                  aria-pressed={item.presente === true}
                  className="w-full flex items-center justify-between gap-3 px-5 py-3.5 hover-row transition-colors cursor-pointer text-left">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 transition-colors ${
                      item.presente === true ? 'bg-success-500' :
                      item.presente === false ? 'bg-danger-500' :
                      'bg-secondary-400'
                    }`}>
                      {item.alumno.nombre.charAt(0)}{item.alumno.apellido.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-heading truncate">{item.alumno.apellido}, {item.alumno.nombre}</p>
                      <p className="text-xs text-muted font-mono">{item.alumno.dni}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className={`hidden sm:inline text-xs font-semibold ${
                      item.presente === true ? 'text-success-600' : item.presente === false ? 'text-danger-500' : 'text-muted'
                    }`}>
                      {item.presente === true ? 'Presente' : item.presente === false ? 'Ausente' : 'Sin marcar'}
                    </span>
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-all ${
                      item.presente === true ? 'bg-success-500 text-white' :
                      item.presente === false ? 'bg-danger-500 text-white' :
                      'text-secondary-400 border-2 border-dashed border-secondary-300'
                    }`}>
                      {item.presente === true ? <Check size={22} /> :
                       item.presente === false ? <XIcon size={22} /> : <span className="font-bold">?</span>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Save — sticky on mobile for reach */}
          {lista.length > 0 && !loading && (
            <div className="flex items-center justify-between gap-3 px-5 py-3 bg-surface-alt border-t border-card sticky-bottom-mobile rounded-b-xl">
              <span className="text-xs font-medium text-muted flex items-center gap-1.5 min-w-0">
                {dirty
                  ? <span className="text-warning-600">Cambios sin guardar</span>
                  : yaRegistrada
                    ? <><CheckCircle2 size={14} className="text-success-500 shrink-0" /> <span className="truncate">Asistencia registrada</span></>
                    : 'Todavía no se pasó lista este día'}
              </span>
              <button onClick={guardar} disabled={saving || (!dirty && yaRegistrada)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white text-sm font-semibold shadow-lg shadow-accent-500/20 disabled:opacity-50 disabled:shadow-none transition-all cursor-pointer min-h-[44px] shrink-0">
                {saving && <Loader2 size={14} className="animate-spin" />}
                {saving ? 'Guardando...' : 'Guardar Asistencia'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
