import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, Plus, Pencil, Ban, ChevronDown, Clock, SlidersHorizontal } from 'lucide-react';
import api from '../../shared/api/client';
import PageLoader from '../../shared/components/PageLoader';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtFecha, fmtMoney } from '../../shared/utils/format';
import AsignarModal from './components/AsignarModal';
import TiposTab from './components/TiposTab';
import { BTN_PRIMARIO, esRegla, textoDelValor, type DescuentoAsignado, type TipoDescuento } from './tipos';

// Descuentos y becas. Hay dos clases: los que el sistema calcula solo por una regla (hermano,
// segunda actividad) y los que una persona asigna eligiendo de una lista, con motivo y fecha de fin.

type Estado = 'vigentes' | 'por_vencer' | 'vencidos' | 'inactivos';

const ESTADOS: [Estado, string][] = [['vigentes', 'Vigentes'], ['por_vencer', 'Vencen pronto'], ['vencidos', 'Vencidos'], ['inactivos', 'Dados de baja']];

const VACIO: Record<Estado, string> = {
  vigentes: 'No hay descuentos ni becas vigentes',
  por_vencer: 'Ninguno vence en los próximos 30 días',
  vencidos: 'No hay descuentos vencidos',
  inactivos: 'No hay descuentos dados de baja',
};

const TH = 'px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs';

function vigencia(d: DescuentoAsignado) {
  if (d.estado === 'inactivo') return <span className="chip px-2.5 py-1 rounded-full text-xs font-semibold">Dado de baja</span>;
  if (d.estado === 'vencido') return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-danger-100 text-danger-700">Venció el {fmtFecha(d.fecha_fin)}</span>;
  if (d.estado === 'futuro') return <span className="chip px-2.5 py-1 rounded-full text-xs font-semibold">Desde el {fmtFecha(d.fecha_inicio)}</span>;
  if (d.estado === 'por_vencer') {
    return (
      <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-warning-100 text-warning-700 whitespace-nowrap">
        {d.dias_para_vencer <= 0 ? 'Vence hoy' : d.dias_para_vencer === 1 ? 'Vence mañana' : `Vence en ${d.dias_para_vencer} días`}
      </span>
    );
  }
  return <span className="text-xs text-muted whitespace-nowrap">Hasta el {fmtFecha(d.fecha_fin)}</span>;
}

export default function DescuentosPage() {
  const puedeAsignar = usePuede('descuentos.asignar');
  const puedeConfigurar = usePuede('cuotas.configurar');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'tipos' ? 'tipos' : 'asignados';

  const [tipos, setTipos] = useState<TipoDescuento[] | null>(null);
  const [descuentos, setDescuentos] = useState<DescuentoAsignado[]>([]);
  const [porVencer, setPorVencer] = useState(0);
  const [estado, setEstado] = useState<Estado>('vigentes');
  const [filtroTipo, setFiltroTipo] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [asignando, setAsignando] = useState(false);
  const [editando, setEditando] = useState<DescuentoAsignado | null>(null);

  const cargarTipos = useCallback(() => {
    api.get('/descuentos/tipos')
      .then(({ data }) => setTipos(data.data ?? []))
      .catch((err) => { setTipos([]); setError(getErrorMessage(err, 'No se pudieron cargar los tipos de descuento.')); });
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const [lista, pronto] = await Promise.all([
        api.get('/descuentos', { params: { estado, ...(filtroTipo ? { tipo_id: filtroTipo } : {}) } }),
        api.get('/descuentos', { params: { estado: 'por_vencer' } }),
      ]);
      setDescuentos(lista.data.data ?? []);
      setPorVencer((pronto.data.data ?? []).length);
    } catch (err) {
      setDescuentos([]);
      setError(getErrorMessage(err, 'No se pudieron cargar los descuentos.'));
    } finally { setCargando(false); }
  }, [estado, filtroTipo]);

  useEffect(() => { cargarTipos(); }, [cargarTipos]);
  useEffect(() => { cargar(); }, [cargar]);

  const recargarTodo = () => { cargarTipos(); cargar(); };

  const darDeBaja = async (d: DescuentoAsignado) => {
    const quien = d.destino === 'familia' ? `la familia ${d.familia?.nombre}` : `${d.alumno?.nombre} ${d.alumno?.apellido}`;
    const ok = await showConfirm({
      title: 'Dar de baja el descuento',
      message: `¿Seguro que querés dar de baja «${d.tipo.nombre}» de ${quien}? No se borra: queda en «Dados de baja». Las cuotas pendientes de este mes se recalculan sin el descuento.`,
      confirmText: 'Dar de baja', variant: 'danger',
    });
    if (!ok) return;
    try {
      const { data } = await api.patch(`/descuentos/${d.id}/desactivar`, { aplicar_cuota_actual: true });
      const n = data.cuotasRecalculadas ?? 0;
      useToastStore.getState().success('Descuento dado de baja', n > 0 ? `${n === 1 ? 'Se recalculó 1 cuota' : `Se recalcularon ${n} cuotas`} de este mes.` : undefined);
      recargarTodo();
    } catch (err) {
      useToastStore.getState().error('No se pudo dar de baja', getErrorMessage(err));
    }
  };

  if (tipos === null) return <PageLoader text="Cargando descuentos..." />;

  const asignables = tipos.filter(t => t.activo && !esRegla(t.clase));
  const elegirTab = (t: 'asignados' | 'tipos') => setParams(t === 'tipos' ? { tab: 'tipos' } : {}, { replace: true });

  return (
    <div className="animate-slideUp space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-heading">Descuentos y becas</h1>
          <p className="text-sm text-muted mt-0.5">Lo que se le descuenta a cada familia, por qué y hasta cuándo</p>
        </div>
        {puedeAsignar && tab === 'asignados' && (
          <button onClick={() => setAsignando(true)} disabled={asignables.length === 0} className={`${BTN_PRIMARIO} shrink-0`}><Plus className="w-4 h-4" /> Asignar descuento</button>
        )}
      </div>

      <div className="flex gap-1 bg-card border border-card rounded-xl p-1" role="tablist">
        {([['asignados', 'Asignados', Award], ['tipos', 'Tipos y reglas', SlidersHorizontal]] as const).map(([clave, texto, Icono]) => (
          <button key={clave} onClick={() => elegirTab(clave)} role="tab" aria-selected={tab === clave}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer min-h-[44px] ${tab === clave ? 'bg-accent-500 text-white shadow-md shadow-accent-500/20' : 'text-muted hover:text-body hover-surface'}`}>
            <Icono className="w-4 h-4 shrink-0" /> {texto}
          </button>
        ))}
      </div>

      {tab === 'tipos' ? (
        <TiposTab tipos={tipos} puedeEditar={puedeConfigurar} onCambio={recargarTodo} />
      ) : (
        <>
          {porVencer > 0 && estado !== 'por_vencer' && (
            <button onClick={() => setEstado('por_vencer')}
              className="w-full flex items-center gap-2.5 bg-card border-2 border-warning-400 rounded-xl px-4 py-3 text-sm text-left cursor-pointer hover-surface">
              <Clock className="w-4 h-4 text-warning-600 shrink-0" />
              <span className="text-body"><span className="font-bold">{porVencer === 1 ? '1 descuento vence' : `${porVencer} descuentos vencen`}</span> en los próximos 30 días. Cuando vencen dejan de aplicarse solos.</span>
              <span className="ml-auto text-xs font-semibold text-accent-500 shrink-0">Ver</span>
            </button>
          )}

          <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
            <div className="inline-flex bg-card border border-card rounded-xl p-1 overflow-x-auto" role="tablist" aria-label="Filtrar por estado">
              {ESTADOS.map(([clave, texto]) => (
                <button key={clave} type="button" role="tab" aria-selected={estado === clave} onClick={() => setEstado(clave)}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${estado === clave ? 'bg-accent-500 text-white shadow-sm' : 'text-muted hover:text-body'}`}>
                  {texto}
                </button>
              ))}
            </div>
            <div className="relative sm:w-56">
              <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)} aria-label="Filtrar por tipo"
                className="w-full py-2.5 pl-3 pr-8 rounded-xl border border-input bg-input text-body text-sm font-medium appearance-none cursor-pointer">
                <option value="">Todos los tipos</option>
                {tipos.filter(t => !esRegla(t.clase)).map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
            </div>
          </div>

          <div className="bg-card border border-card rounded-xl overflow-hidden">
            {cargando ? <Spinner text="Cargando descuentos..." /> : descuentos.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-4">
                <Award size={36} className="mb-2 text-secondary-300" />
                <p className={error ? 'text-danger-500 font-medium' : 'text-muted'}>{error || `${VACIO[estado]}${filtroTipo ? ' de ese tipo' : ''}`}</p>
                {!error && estado === 'vigentes' && !filtroTipo && (
                  <p className="text-muted text-xs mt-1 max-w-md">Los descuentos por hermano y por segunda actividad no aparecen acá: el sistema los aplica solo. Se ajustan en «Tipos y reglas».</p>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-card bg-surface-alt">
                      <th className={`text-left ${TH}`}>Para quién</th>
                      <th className={`text-left ${TH}`}>Descuento</th>
                      <th className={`text-left ${TH} hidden md:table-cell`}>Motivo</th>
                      <th className={`text-left ${TH} hidden sm:table-cell`}>Vigencia</th>
                      {puedeAsignar && <th className={`text-right ${TH}`}>Acciones</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {descuentos.map(d => (
                      <tr key={d.id} className="border-b border-card last:border-b-0 hover-row transition-colors">
                        <td className="px-4 py-3">
                          {d.destino === 'familia' ? (
                            <>
                              <Link to={`/familias?id=${d.familia?.id}`} className="font-semibold text-heading hover:text-accent-500">Familia {d.familia?.nombre}</Link>
                              <span className="block text-xs text-muted">Todos sus socios</span>
                            </>
                          ) : (
                            <>
                              <span className="font-semibold text-heading whitespace-nowrap">{d.alumno?.apellido}, {d.alumno?.nombre}</span>
                              <span className="block text-xs text-muted">
                                {d.taller ? d.taller.nombre : 'Todas sus actividades'}
                                {d.familia && <> · <Link to={`/familias?id=${d.familia.id}`} className="hover:text-accent-500">Familia {d.familia.nombre}</Link></>}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="font-semibold text-body">{d.tipo.nombre}</span>
                          <span className="block text-xs text-success-600 font-semibold">{textoDelValor(d, fmtMoney)}</span>
                          {/* En el celular la vigencia va acá: la columna no entra */}
                          <span className="block mt-1.5 sm:hidden">{vigencia(d)}</span>
                        </td>
                        <td className="px-4 py-3 text-body hidden md:table-cell max-w-[18rem]">
                          <span className="line-clamp-2">{d.motivo || <span className="text-muted">—</span>}</span>
                          {d.creado_por && <span className="block text-xs text-muted">Lo cargó {d.creado_por.nombre}</span>}
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">{vigencia(d)}</td>
                        {puedeAsignar && (
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1">
                              {d.activo && (
                                <>
                                  <button onClick={() => setEditando(d)} className="tap-target rounded-lg hover-surface cursor-pointer" title="Editar" aria-label="Editar"><Pencil className="w-4 h-4 text-accent-400" /></button>
                                  <button onClick={() => darDeBaja(d)} className="tap-target rounded-lg hover-surface cursor-pointer" title="Dar de baja" aria-label="Dar de baja"><Ban className="w-4 h-4 text-danger-400" /></button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {(asignando || editando) && (
        <AsignarModal tipos={asignables} editando={editando} onClose={() => { setAsignando(false); setEditando(null); }} onGuardado={recargarTodo} />
      )}
    </div>
  );
}
