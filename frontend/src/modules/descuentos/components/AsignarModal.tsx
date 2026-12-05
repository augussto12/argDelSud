import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import api from '../../../shared/api/client';
import Modal from '../../../shared/components/Modal';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { getErrorMessage } from '../../../shared/utils/apiError';
import { fechaParaInput, hoyISO } from '../../../shared/utils/format';
import BuscadorDeFamilia from '../../familias/components/BuscadorDeFamilia';
import type { FamiliaResumen } from '../../familias/tipos';
import { BTN_PRIMARIO, BTN_SECUNDARIO, CAMPO, INPUT, LABEL, type DescuentoAsignado, type SocioParaAsignar, type TipoDescuento } from '../tipos';

interface Props {
  /** Los tipos que se pueden asignar: condiciones y becas activas */
  tipos: TipoDescuento[];
  /** Si viene, se edita ese descuento (solo valor, motivo y fechas) */
  editando: DescuentoAsignado | null;
  onClose: () => void;
  onGuardado: () => void;
}

const OPCION = (elegida: boolean) => `flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer transition-colors ${elegida ? 'border-accent-400' : 'border-card hover-surface'}`;

/** Busca un socio por nombre, apellido o documento. */
function BuscadorDeSocio({ onElegir }: { onElegir: (s: SocioParaAsignar) => void }) {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<SocioParaAsignar[]>([]);
  const [buscado, setBuscado] = useState('');
  const debounced = useDebounce(texto, 300);

  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) return;
    let cancelado = false;
    api.get('/descuentos/socios', { params: { search: q } })
      .then(({ data }) => { if (!cancelado) { setResultados(data.data ?? []); setBuscado(q); } })
      .catch(() => { if (!cancelado) { setResultados([]); setBuscado(q); } });
    return () => { cancelado = true; };
  }, [debounced]);

  const hayBusqueda = texto.trim().length >= 2 && buscado === texto.trim();

  return (
    <div>
      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" />
        <input type="search" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Nombre, apellido o documento del socio"
          aria-label="Buscar socio" className={`${INPUT} pl-9`} />
      </div>
      {hayBusqueda && (
        <div className="mt-1.5 border border-card rounded-xl max-h-48 overflow-y-auto">
          {resultados.length === 0 && <p className="px-3.5 py-3 text-sm text-muted">No hay socios activos que coincidan.</p>}
          {resultados.map((s) => (
            <button type="button" key={s.id} onClick={() => onElegir(s)}
              className="w-full text-left px-3.5 py-2 border-b border-card last:border-b-0 hover-surface cursor-pointer">
              <p className="text-sm font-semibold text-heading">{s.apellido}, {s.nombre} <span className="font-normal text-xs text-muted">· DNI {s.dni}</span></p>
              <p className="text-xs text-muted truncate">
                {s.familia ? `Familia ${s.familia.nombre} · ` : ''}{s.inscripciones.length === 0 ? 'sin actividades' : s.inscripciones.map(i => i.taller.nombre).join(', ')}
              </p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AsignarModal({ tipos, editando, onClose, onGuardado }: Props) {
  const [tipoId, setTipoId] = useState(editando ? String(editando.tipo.id) : tipos.length === 1 ? String(tipos[0].id) : '');
  const [aQuien, setAQuien] = useState<'familia' | 'socio'>('familia');
  const [familia, setFamilia] = useState<FamiliaResumen | null>(null);
  const [socio, setSocio] = useState<SocioParaAsignar | null>(null);
  /** '' = todas las actividades del socio · un id de inscripción */
  const [inscripcionId, setInscripcionId] = useState('');
  const [modo, setModo] = useState<'porcentaje' | 'monto'>(editando?.monto_fijo != null ? 'monto' : 'porcentaje');
  const [porcentaje, setPorcentaje] = useState(editando?.porcentaje != null && editando.tipo.clase === 'beca' ? String(editando.porcentaje) : '');
  const [monto, setMonto] = useState(editando?.monto_fijo != null ? String(editando.monto_fijo) : '');
  const [motivo, setMotivo] = useState(editando?.motivo ?? '');
  const [desde, setDesde] = useState(editando ? fechaParaInput(editando.fecha_inicio) : hoyISO());
  const [hasta, setHasta] = useState(editando ? fechaParaInput(editando.fecha_fin) : '');
  const [aplicar, setAplicar] = useState(true);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);

  const tipo = editando ? editando.tipo : tipos.find(t => String(t.id) === tipoId);
  const esBeca = tipo?.clase === 'beca';
  // El monto fijo es el precio de una actividad puntual
  const admiteMonto = editando ? editando.inscripcion_id !== null : inscripcionId !== '';
  const anio = Number(hoyISO().substring(0, 4));

  const elegirTipo = (id: string) => {
    setTipoId(id);
    const nuevo = tipos.find(t => String(t.id) === id);
    // Una beca es siempre de un socio; una condición arranca en "toda la familia"
    setAQuien(nuevo?.clase === 'beca' ? 'socio' : 'familia');
    setErrores({});
  };

  const guardar = async () => {
    if (guardando) return;
    const e: Record<string, string> = {};
    const p = parseFloat(porcentaje.replace(',', '.'));
    const m = parseFloat(monto.replace(/\./g, '').replace(',', '.'));

    if (!tipo) e.tipo = 'Elegí qué descuento es';
    if (!editando) {
      if ((esBeca || aQuien === 'socio') && !socio) e.destino = 'Buscá y elegí al socio';
      if (!esBeca && aQuien === 'familia' && !familia) e.destino = 'Buscá y elegí la familia';
    }
    if (esBeca) {
      if (modo === 'porcentaje' && (isNaN(p) || p < 1 || p > 100)) e.valor = 'El porcentaje va de 1 a 100';
      if (modo === 'monto' && (isNaN(m) || m < 0)) e.valor = 'Ingresá cuánto paga por mes';
      if (!motivo.trim()) e.motivo = 'Contá por qué se otorga: queda registrado';
    }
    if (!desde) e.desde = 'Indicá desde cuándo';
    if (!hasta) e.hasta = 'Indicá hasta cuándo: sin fecha de fin el descuento queda para siempre';
    else if (desde && hasta < desde) e.hasta = 'No puede ser anterior al inicio';

    setErrores(e);
    if (Object.keys(e).length > 0) return;

    const valores = esBeca
      ? (modo === 'porcentaje' ? { porcentaje: p, monto_fijo: null } : { porcentaje: null, monto_fijo: m })
      : {};
    setGuardando(true);
    try {
      const cuerpo = { ...valores, motivo: motivo.trim() || null, fecha_inicio: desde, fecha_fin: hasta, aplicar_cuota_actual: aplicar };
      const { data } = editando
        ? await api.patch(`/descuentos/${editando.id}`, cuerpo)
        : await api.post('/descuentos', {
          ...cuerpo,
          tipo_descuento_id: tipo!.id,
          ...(esBeca || aQuien === 'socio'
            ? (inscripcionId ? { inscripcion_id: Number(inscripcionId) } : { alumno_id: socio!.id })
            : { familia_id: familia!.id }),
        });
      const recalculadas = data.cuotasRecalculadas ?? 0;
      useToastStore.getState().success(editando ? 'Descuento actualizado' : 'Descuento asignado',
        recalculadas > 0 ? `${recalculadas === 1 ? 'Se recalculó 1 cuota' : `Se recalcularon ${recalculadas} cuotas`} de este mes.`
          : aplicar ? 'No había cuotas pendientes de este mes para cambiar.' : 'Rige para las cuotas que se generen desde ahora.');
      onGuardado();
      onClose();
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  const error = (campo: string) => errores[campo] && <p className="mt-1 text-xs text-danger-500">{errores[campo]}</p>;

  return (
    <Modal open onClose={onClose} title={editando ? `Editar · ${editando.tipo.nombre}` : 'Asignar un descuento'} maxWidth="max-w-xl">
      <form onSubmit={e => { e.preventDefault(); guardar(); }} noValidate>
        <div className="space-y-4">
          {editando ? (
            <p className="text-sm text-muted -mt-3">
              {editando.destino === 'familia' ? `Familia ${editando.familia?.nombre}`
                : `${editando.alumno?.nombre} ${editando.alumno?.apellido} · ${editando.taller?.nombre ?? 'todas sus actividades'}`}
            </p>
          ) : (
            <>
              <div>
                <label htmlFor="descuento-tipo" className={LABEL}>Qué descuento</label>
                <select id="descuento-tipo" value={tipoId} onChange={e => elegirTipo(e.target.value)} className={`${INPUT} cursor-pointer ${errores.tipo ? 'border-danger-400' : ''}`}>
                  <option value="">Elegir...</option>
                  {tipos.map(t => <option key={t.id} value={t.id}>{t.nombre}{t.clase === 'beca' ? ' (el porcentaje se escribe)' : ` · ${t.porcentaje ?? 0} %`}</option>)}
                </select>
                {error('tipo')}
                {tipo && !esBeca && 'porcentaje' in tipo && tipo.porcentaje === 0 && (
                  <p className="mt-1 text-xs text-warning-600">Este tipo todavía está en 0 %: no descuenta nada hasta que se le cargue el porcentaje en «Tipos y reglas».</p>
                )}
              </div>

              {tipo && (
                <div>
                  <span className={LABEL}>Para quién</span>
                  {!esBeca && (
                    <div className="grid grid-cols-2 gap-2 mb-2.5">
                      <label className={OPCION(aQuien === 'familia')}>
                        <input type="radio" name="aquien" checked={aQuien === 'familia'} onChange={() => { setAQuien('familia'); setSocio(null); }} className="mt-0.5 w-4 h-4 accent-accent-500" />
                        <span className="text-sm font-semibold text-body">Toda la familia</span>
                      </label>
                      <label className={OPCION(aQuien === 'socio')}>
                        <input type="radio" name="aquien" checked={aQuien === 'socio'} onChange={() => { setAQuien('socio'); setFamilia(null); }} className="mt-0.5 w-4 h-4 accent-accent-500" />
                        <span className="text-sm font-semibold text-body">Un socio</span>
                      </label>
                    </div>
                  )}

                  {!esBeca && aQuien === 'familia' ? (
                    familia ? (
                      <div className="flex items-center gap-2 border-2 border-accent-400 rounded-xl px-3.5 py-2.5">
                        <p className="flex-1 min-w-0 text-sm font-semibold text-heading truncate">Familia {familia.nombre}</p>
                        <button type="button" onClick={() => setFamilia(null)} className="p-1 rounded hover-surface cursor-pointer" aria-label="Elegir otra familia"><X className="w-4 h-4 text-muted" /></button>
                      </div>
                    ) : <BuscadorDeFamilia onElegir={setFamilia} id="descuento-familia" error={Boolean(errores.destino)} />
                  ) : socio ? (
                    <>
                      <div className="flex items-center gap-2 border-2 border-accent-400 rounded-xl px-3.5 py-2.5">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-heading truncate">{socio.apellido}, {socio.nombre}</p>
                          {socio.familia && <p className="text-xs text-muted truncate">Familia {socio.familia.nombre}</p>}
                        </div>
                        <button type="button" onClick={() => { setSocio(null); setInscripcionId(''); }} className="p-1 rounded hover-surface cursor-pointer" aria-label="Elegir otro socio"><X className="w-4 h-4 text-muted" /></button>
                      </div>
                      {esBeca && (
                        <select value={inscripcionId} aria-label="Sobre qué actividad"
                          onChange={e => { setInscripcionId(e.target.value); if (!e.target.value) setModo('porcentaje'); }}
                          className={`${INPUT} cursor-pointer mt-2`}>
                          <option value="">Sobre todas sus actividades</option>
                          {socio.inscripciones.map(i => <option key={i.id} value={i.id}>Solo {i.taller.nombre}</option>)}
                        </select>
                      )}
                    </>
                  ) : <BuscadorDeSocio onElegir={setSocio} />}
                  {error('destino')}
                </div>
              )}
            </>
          )}

          {esBeca && (
            <div>
              <span className={LABEL}>Cuánto</span>
              <div className="grid grid-cols-2 gap-2">
                <label className={OPCION(modo === 'porcentaje')}>
                  <input type="radio" name="modo" checked={modo === 'porcentaje'} onChange={() => setModo('porcentaje')} className="mt-2.5 w-4 h-4 accent-accent-500" />
                  <span className="flex-1 text-sm text-body">
                    <span className="font-semibold">Un porcentaje</span>
                    <span className="flex items-center gap-1.5 mt-1">
                      <input type="text" inputMode="decimal" value={porcentaje} disabled={modo !== 'porcentaje'} onChange={e => setPorcentaje(e.target.value)}
                        className={`${CAMPO} py-1.5 w-20 text-center disabled:opacity-60`} placeholder="50" aria-label="Porcentaje de descuento" /> %
                    </span>
                  </span>
                </label>
                <label className={`${OPCION(modo === 'monto')} ${admiteMonto ? '' : 'opacity-60'}`} title={admiteMonto ? '' : 'Elegí una actividad puntual para poder cargar un monto fijo'}>
                  <input type="radio" name="modo" checked={modo === 'monto'} disabled={!admiteMonto} onChange={() => setModo('monto')} className="mt-2.5 w-4 h-4 accent-accent-500" />
                  <span className="flex-1 text-sm text-body">
                    <span className="font-semibold">Paga un monto fijo</span>
                    <span className="flex items-center gap-1.5 mt-1">
                      $ <input type="text" inputMode="decimal" value={monto} disabled={modo !== 'monto'} onChange={e => setMonto(e.target.value)}
                        className={`${INPUT} py-1.5 disabled:opacity-60`} placeholder="15000" aria-label="Monto fijo por mes" />
                    </span>
                  </span>
                </label>
              </div>
              {error('valor')}
              {!errores.valor && (
                <p className="mt-1.5 text-xs text-muted">
                  {modo === 'monto' ? 'El monto fijo no se actualiza cuando suben los precios: por eso lleva fecha de fin.' : 'Pisa a los descuentos automáticos (hermano, segunda actividad), sea más o menos.'}
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="descuento-motivo" className={LABEL}>Motivo {esBeca && <span className="text-danger-500">*</span>}</label>
            <input id="descuento-motivo" type="text" value={motivo} maxLength={500} onChange={e => setMotivo(e.target.value)}
              className={`${INPUT} ${errores.motivo ? 'border-danger-400' : ''}`} placeholder={esBeca ? 'Ej: situación familiar, mérito deportivo' : 'Opcional'} />
            {error('motivo')}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="descuento-desde" className={LABEL}>Desde</label>
              <input id="descuento-desde" type="date" value={desde} onChange={e => setDesde(e.target.value)} className={`${INPUT} ${errores.desde ? 'border-danger-400' : ''}`} />
              {error('desde')}
            </div>
            <div>
              <label htmlFor="descuento-hasta" className={LABEL}>Hasta <span className="text-danger-500">*</span></label>
              <input id="descuento-hasta" type="date" value={hasta} min={desde || undefined} onChange={e => setHasta(e.target.value)} className={`${INPUT} ${errores.hasta ? 'border-danger-400' : ''}`} />
            </div>
            <div className="col-span-2 -mt-1.5">
              {error('hasta')}
              <div className="flex flex-wrap gap-2 mt-1">
                {[[`${anio}-12-31`, 'Fin de este año'], [`${anio + 1}-12-31`, 'Fin del año que viene']].map(([fecha, texto]) => (
                  <button type="button" key={fecha} onClick={() => setHasta(fecha)} className="chip px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer">{texto}</button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input type="checkbox" checked={aplicar} onChange={e => setAplicar(e.target.checked)} className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer" />
            <span className="text-sm text-body">
              <span className="font-semibold">Aplicarlo ya a las cuotas pendientes de este mes</span>
              <span className="block text-xs text-muted">Si no, rige desde las cuotas del mes que viene. Una cuota ya pagada no se toca.</span>
            </span>
          </label>
        </div>

        <div className="flex gap-3 mt-7 justify-end">
          <button type="button" onClick={onClose} className={BTN_SECUNDARIO}>Cancelar</button>
          <button type="submit" disabled={guardando} className={BTN_PRIMARIO}>{guardando ? 'Guardando...' : editando ? 'Guardar cambios' : 'Asignar'}</button>
        </div>
      </form>
    </Modal>
  );
}
