import { useCallback, useEffect, useState } from 'react';
import { TrendingUp, History, Pencil, Ban } from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import PageLoader from '../../shared/components/PageLoader';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { MESES, fmtFecha, fmtMoney } from '../../shared/utils/format';

// La tabla de precios: la cuota social arriba y, debajo, disciplina → nivel → grupo.
// Los grupos usan el precio de su nivel (o de su disciplina) y solo se carga aparte el que
// cuesta distinto. Un precio rige desde un mes: se puede dejar cargado un aumento a futuro.

interface Fila { id: number; monto: number; vigente_desde: string }
interface Celda { vigente: Fila | null; proximo: Fila | null }
interface Grupo { id: number; nombre: string; inscriptos: number; complementario: boolean; propio: Celda; efectivo: number | null; origen: 'grupo' | 'nivel' | 'disciplina' | null }
interface Nivel { id: number; nombre: string; precio: Celda; grupos: Grupo[] }
interface Disciplina { id: number; nombre: string; precio: Celda; niveles: Nivel[]; grupos: Grupo[] }
interface Tabla { hoy: string; redondeo: number; social: Celda; disciplinas: Disciplina[]; sin_disciplina: Grupo[] }

/** A qué se le está cambiando el precio */
interface Destino {
  tipo: 'social' | 'disciplina' | 'nivel' | 'grupo';
  id?: number;
  nombre: string;
  celda: Celda;
  /** En un grupo: el precio que usa hoy si no tiene uno propio */
  heredado?: number | null;
}

const INPUT = 'w-full py-2.5 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium';
const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';
const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50';
const BTN_SECUNDARIO = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm';
const ICONO = 'tap-target rounded-lg hover-surface transition-colors cursor-pointer';
const ORIGEN: Record<string, string> = { nivel: 'del nivel', disciplina: 'de la disciplina' };
const REDONDEOS: [number, string][] = [[1, 'Sin redondear'], [10, 'A $10'], [50, 'A $50'], [100, 'A $100'], [500, 'A $500'], [1000, 'A $1.000']];

/** "2027-01-01" → "enero 2027" */
const mesDe = (fecha: string) => `${MESES[Number(fecha.substring(5, 7))].toLowerCase()} ${fecha.substring(0, 4)}`;

/** Este mes y los once siguientes, para elegir desde cuándo rige un precio. */
function mesesParaElegir(hoy: string): { valor: string; texto: string }[] {
  const anio = Number(hoy.substring(0, 4));
  const mes = Number(hoy.substring(5, 7));
  return Array.from({ length: 12 }, (_, i) => {
    const f = new Date(Date.UTC(anio, mes - 1 + i, 1));
    const valor = `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}`;
    return { valor, texto: `${i === 0 ? 'Este mes' : i === 1 ? 'El mes que viene' : 'Desde'} (${MESES[f.getUTCMonth() + 1].toLowerCase()} ${f.getUTCFullYear()})` };
  });
}

const cuerpoDeDestino = (d: Destino) =>
  d.tipo === 'social' ? { concepto: 'social' }
    : { concepto: 'actividad', [d.tipo === 'grupo' ? 'taller_id' : `${d.tipo}_id`]: d.id };

const numero = (texto: string) => parseFloat(texto.replace(/\./g, '').replace(',', '.'));

// ─── Cambiar un precio ───────────────────────────────────────

function PrecioModal({ destino, tabla, onClose, onGuardado }: { destino: Destino; tabla: Tabla; onClose: () => void; onGuardado: () => void }) {
  const social = tabla.social.vigente?.monto ?? 0;
  const esSocial = destino.tipo === 'social';
  // En una actividad se carga lo que paga la familia; la parte de actividad es eso menos la social
  const conSocial = !esSocial && social > 0;
  const actual = destino.celda.vigente?.monto ?? (destino.tipo === 'grupo' ? destino.heredado ?? null : null);
  const meses = mesesParaElegir(tabla.hoy);

  const [monto, setMonto] = useState(actual !== null ? String(actual + (conSocial ? social : 0)) : '');
  const [desde, setDesde] = useState(meses[0].valor);
  const [mantener, setMantener] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const valor = numero(monto);
  const actividad = conSocial ? valor - social : valor;
  const error = !monto.trim() ? ''
    : isNaN(valor) || valor < 0 ? 'Ingresá un importe válido'
      : conSocial && actividad < 0 ? `No puede ser menos que la cuota social (${fmtMoney(social)})` : '';

  const guardar = async () => {
    if (guardando || error || !monto.trim()) return;
    setGuardando(true);
    try {
      const { data } = await api.post('/precios', {
        ...cuerpoDeDestino(destino),
        monto: Math.round(actividad * 100) / 100,
        vigente_desde: desde,
        ...(esSocial ? { mantener_precio_publico: mantener } : {}),
      });
      useToastStore.getState().success('Precio guardado',
        data.actividadesAjustadas > 0 ? `Se ajustaron ${data.actividadesAjustadas} precios de actividad para que las familias paguen lo mismo.` : `Rige desde ${mesDe(`${desde}-01`)}. Las cuotas ya generadas no cambian.`);
      onGuardado();
      onClose();
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  const quitarPropio = async () => {
    const filas = [destino.celda.vigente, destino.celda.proximo].filter((f): f is Fila => f !== null);
    const ok = await showConfirm({
      title: 'Quitar el precio propio',
      message: `${destino.nombre} vuelve a usar el precio de su nivel o de su disciplina${destino.heredado != null ? '' : ' (hoy no hay ninguno cargado: quedaría sin precio)'}. Las cuotas ya generadas no cambian.`,
      confirmText: 'Quitar', variant: 'warning',
    });
    if (!ok) return;
    setGuardando(true);
    try {
      for (const f of filas) await api.patch(`/precios/${f.id}/anular`);
      useToastStore.getState().success('Precio propio quitado');
      onGuardado();
      onClose();
    } catch (err) {
      useToastStore.getState().error('No se pudo quitar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  return (
    <Modal open onClose={onClose} title={esSocial ? 'Cuota social' : `Precio de ${destino.nombre}`} maxWidth="max-w-md">
      <form onSubmit={e => { e.preventDefault(); guardar(); }}>
        <div className="space-y-4">
          <div>
            <label htmlFor="precio-monto" className={LABEL}>{conSocial ? 'Lo que paga la familia por mes ($)' : 'Importe por mes ($)'}</label>
            <input id="precio-monto" type="text" inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value)}
              className={`${INPUT} text-lg font-bold ${error ? 'border-danger-400' : ''}`} placeholder="0" />
            {error ? <p className="mt-1 text-xs text-danger-500">{error}</p>
              : conSocial && monto.trim() && !isNaN(valor) ? (
                <p className="mt-1.5 text-xs text-muted">De eso, {fmtMoney(social)} son la cuota social y <span className="font-semibold text-body">{fmtMoney(actividad)}</span> la actividad.</p>
              ) : destino.tipo === 'grupo' ? (
                <p className="mt-1.5 text-xs text-muted">Solo si este grupo cuesta distinto que su nivel.</p>
              ) : null}
          </div>

          <div>
            <label htmlFor="precio-desde" className={LABEL}>Rige desde</label>
            <select id="precio-desde" value={desde} onChange={e => setDesde(e.target.value)} className={`${INPUT} cursor-pointer`}>
              {meses.map(m => <option key={m.valor} value={m.valor}>{m.texto}</option>)}
            </select>
            <p className="mt-1.5 text-xs text-muted">
              {desde === meses[0].valor ? 'Las cuotas de este mes que ya están generadas no cambian: rige para las que se generen desde ahora.' : 'Queda cargado y empieza a regir solo ese mes.'}
            </p>
          </div>

          {esSocial && social > 0 && (
            <div className="space-y-2">
              <span className={LABEL}>Y las familias…</span>
              <label className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer ${!mantener ? 'border-accent-400' : 'border-card hover-surface'}`}>
                <input type="radio" name="mantener" checked={!mantener} onChange={() => setMantener(false)} className="mt-0.5 w-4 h-4 accent-accent-500" />
                <span className="text-sm text-body"><span className="font-semibold">Pagan la diferencia</span><span className="block text-xs text-muted">La actividad sigue costando lo mismo y el total sube.</span></span>
              </label>
              <label className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer ${mantener ? 'border-accent-400' : 'border-card hover-surface'}`}>
                <input type="radio" name="mantener" checked={mantener} onChange={() => setMantener(true)} className="mt-0.5 w-4 h-4 accent-accent-500" />
                <span className="text-sm text-body"><span className="font-semibold">Siguen pagando lo mismo</span><span className="block text-xs text-muted">Lo que sube la cuota social baja en la parte de cada actividad.</span></span>
              </label>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-3 mt-7">
          {destino.tipo === 'grupo' && (destino.celda.vigente || destino.celda.proximo) && (
            <button type="button" onClick={quitarPropio} disabled={guardando} className="text-sm font-semibold text-danger-500 hover:text-danger-600 cursor-pointer mr-auto">Quitar el precio propio</button>
          )}
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} ml-auto`}>Cancelar</button>
          <button type="submit" disabled={guardando || !!error || !monto.trim()} className={BTN_PRIMARIO}>{guardando ? 'Guardando...' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Historial ───────────────────────────────────────────────

interface FilaHistorial { id: number; monto: string; vigente_desde: string; activo: boolean; creado_at: string }

function HistorialModal({ destino, hoy, puedeEditar, onClose, onCambio }: { destino: Destino; hoy: string; puedeEditar: boolean; onClose: () => void; onCambio: () => void }) {
  const [filas, setFilas] = useState<FilaHistorial[] | null>(null);

  const cargar = useCallback(() => {
    const params = destino.tipo === 'social' ? { concepto: 'social' } : { [destino.tipo === 'grupo' ? 'taller_id' : `${destino.tipo}_id`]: destino.id };
    api.get('/precios/historial', { params }).then(({ data }) => setFilas(data.data ?? [])).catch(() => setFilas([]));
  }, [destino]);

  useEffect(() => { cargar(); }, [cargar]);

  const anular = async (f: FilaHistorial) => {
    const ok = await showConfirm({
      title: 'Anular este precio',
      message: `Se anula el precio de ${fmtMoney(f.monto)} que rige desde ${mesDe(f.vigente_desde)}. Vuelve a valer el anterior. Las cuotas ya generadas no cambian.`,
      confirmText: 'Anular', variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.patch(`/precios/${f.id}/anular`);
      useToastStore.getState().success('Precio anulado');
      cargar();
      onCambio();
    } catch (err) {
      useToastStore.getState().error('No se pudo anular', getErrorMessage(err));
    }
  };

  return (
    <Modal open onClose={onClose} title={`Historial · ${destino.nombre}`} maxWidth="max-w-md">
      {filas === null ? <p className="text-sm text-muted py-4">Cargando…</p>
        : filas.length === 0 ? <p className="text-sm text-muted py-4">Todavía no se le cargó ningún precio.</p>
          : (
            <div className="space-y-1.5">
              {filas.map((f) => {
                const futuro = f.vigente_desde.substring(0, 10) > hoy;
                return (
                  <div key={f.id} className={`flex items-center gap-3 border border-card rounded-xl px-3.5 py-2.5 ${f.activo ? '' : 'opacity-60'}`}>
                    <div className="flex-1 min-w-0">
                      <p className={`font-bold text-heading ${f.activo ? '' : 'line-through'}`}>{fmtMoney(f.monto)}</p>
                      <p className="text-xs text-muted">Desde {mesDe(f.vigente_desde)}{!f.activo ? ' · anulado' : futuro ? ' · todavía no rige' : ''}</p>
                    </div>
                    {puedeEditar && f.activo && (
                      <button onClick={() => anular(f)} className={ICONO} title="Anular este precio" aria-label="Anular este precio"><Ban className="w-4 h-4 text-danger-400" /></button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
      <div className="flex justify-end mt-6"><button onClick={onClose} className={BTN_SECUNDARIO}>Cerrar</button></div>
    </Modal>
  );
}

// ─── Aumentar todo un X % ────────────────────────────────────

interface Cambio { nombre: string; tipo: string; actual: number; nuevo: number }

function AumentoModal({ tabla, onClose, onAplicado }: { tabla: Tabla; onClose: () => void; onAplicado: () => void }) {
  const meses = mesesParaElegir(tabla.hoy);
  const [porcentaje, setPorcentaje] = useState('');
  const [desde, setDesde] = useState(meses[1].valor);
  const [redondeo, setRedondeo] = useState(tabla.redondeo > 1 ? tabla.redondeo : 100);
  /** 'todo' · 'sin_social' · id de una disciplina */
  const [alcance, setAlcance] = useState('todo');
  const [cambios, setCambios] = useState<Cambio[] | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  const valor = numero(porcentaje);
  const valido = porcentaje.trim() !== '' && !isNaN(valor) && valor !== 0 && valor >= -90 && valor <= 500;

  const pedir = async (aplicar: boolean) => {
    if (!valido || trabajando) return;
    setTrabajando(true);
    try {
      const { data } = await api.post('/precios/aumento', {
        porcentaje: valor, vigente_desde: desde, redondeo, aplicar,
        incluir_social: alcance === 'todo',
        ...(alcance !== 'todo' && alcance !== 'sin_social' ? { disciplina_id: Number(alcance) } : {}),
      });
      if (aplicar) {
        useToastStore.getState().success('Aumento cargado', `${data.data.cambios.length} precios nuevos rigen desde ${mesDe(`${desde}-01`)}.`);
        onAplicado();
        onClose();
      } else {
        setCambios(data.data.cambios);
      }
    } catch (err) {
      useToastStore.getState().error(aplicar ? 'No se pudo aplicar' : 'No se pudo calcular', getErrorMessage(err));
    } finally { setTrabajando(false); }
  };

  // Si cambia algo del formulario, la vista previa ya no vale
  const cambiar = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); setCambios(null); };

  return (
    <Modal open onClose={onClose} title="Aumentar precios" maxWidth="max-w-xl">
      <form onSubmit={e => { e.preventDefault(); pedir(false); }}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="aumento-porcentaje" className={LABEL}>Aumento (%)</label>
            <input id="aumento-porcentaje" type="text" inputMode="decimal" value={porcentaje} onChange={e => cambiar(setPorcentaje)(e.target.value)}
              className={`${INPUT} text-lg font-bold`} placeholder="10" />
          </div>
          <div>
            <label htmlFor="aumento-desde" className={LABEL}>Rige desde</label>
            <select id="aumento-desde" value={desde} onChange={e => cambiar(setDesde)(e.target.value)} className={`${INPUT} cursor-pointer`}>
              {meses.map(m => <option key={m.valor} value={m.valor}>{m.texto}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="aumento-alcance" className={LABEL}>A qué precios</label>
            <select id="aumento-alcance" value={alcance} onChange={e => cambiar(setAlcance)(e.target.value)} className={`${INPUT} cursor-pointer`}>
              <option value="todo">Todos, con la cuota social</option>
              <option value="sin_social">Todas las actividades (sin la social)</option>
              {tabla.disciplinas.map(d => <option key={d.id} value={d.id}>Solo {d.nombre}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="aumento-redondeo" className={LABEL}>Redondeo</label>
            <select id="aumento-redondeo" value={redondeo} onChange={e => cambiar(setRedondeo)(Number(e.target.value))} className={`${INPUT} cursor-pointer`}>
              {REDONDEOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </div>
        </div>

        {cambios !== null && (
          <div className="mt-5">
            {cambios.length === 0 ? <p className="text-sm text-muted">No hay precios cargados para aumentar.</p> : (
              <>
                <p className={LABEL}>Así quedan desde {mesDe(`${desde}-01`)}</p>
                <div className="border border-card rounded-xl max-h-64 overflow-y-auto">
                  {cambios.map((c, i) => (
                    <div key={i} className="flex items-center gap-3 px-3.5 py-2 border-b border-card last:border-b-0 text-sm">
                      <p className="flex-1 min-w-0 truncate text-body">{c.nombre}{c.tipo === 'grupo' && <span className="text-xs text-muted"> · precio propio</span>}</p>
                      <p className="tabular-nums whitespace-nowrap"><span className="text-muted">{fmtMoney(c.actual)}</span><span className="mx-1.5 text-muted">→</span><span className="font-bold text-heading">{fmtMoney(c.nuevo)}</span></p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted">Las cuotas ya generadas no cambian. Si después querés corregirlo, repetí el aumento para el mismo mes: reemplaza al anterior.</p>
              </>
            )}
          </div>
        )}

        <div className="flex gap-3 mt-7 justify-end">
          <button type="button" onClick={onClose} className={BTN_SECUNDARIO}>Cancelar</button>
          {cambios === null || cambios.length === 0
            ? <button type="submit" disabled={!valido || trabajando} className={BTN_PRIMARIO}>{trabajando ? 'Calculando...' : 'Ver cómo queda'}</button>
            : <button type="button" onClick={() => pedir(true)} disabled={trabajando} className={BTN_PRIMARIO}>{trabajando ? 'Aplicando...' : 'Aplicar el aumento'}</button>}
        </div>
      </form>
    </Modal>
  );
}

// ─── La página ───────────────────────────────────────────────

export default function PreciosPage() {
  const puedeEditar = usePuede('cuotas.configurar');
  const [tabla, setTabla] = useState<Tabla | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<Destino | null>(null);
  const [historial, setHistorial] = useState<Destino | null>(null);
  const [aumentando, setAumentando] = useState(false);

  const cargar = useCallback(() => {
    api.get('/precios')
      .then(({ data }) => { setTabla(data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudieron cargar los precios.')));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  if (error) return <div className="bg-card border border-card rounded-xl py-16 text-center text-danger-500 font-medium px-4">{error}</div>;
  if (!tabla) return <PageLoader text="Cargando precios..." />;

  const social = tabla.social.vigente?.monto ?? 0;
  const sinNada = tabla.disciplinas.length === 0 && tabla.sin_disciplina.length === 0;

  const acciones = (d: Destino) => (
    <div className="flex items-center justify-end gap-0.5">
      <button onClick={() => setHistorial(d)} className={ICONO} title="Ver el historial" aria-label={`Historial de ${d.nombre}`}><History className="w-4 h-4 text-muted" /></button>
      {puedeEditar && <button onClick={() => setEditando(d)} className={ICONO} title="Cambiar el precio" aria-label={`Cambiar el precio de ${d.nombre}`}><Pencil className="w-4 h-4 text-accent-400" /></button>}
    </div>
  );

  const proximo = (c: Celda, sumaSocial: boolean) => c.proximo && (
    <span className="text-xs text-muted whitespace-nowrap">
      <span className="font-semibold text-body">{fmtMoney(c.proximo.monto + (sumaSocial ? social : 0))}</span> desde {mesDe(c.proximo.vigente_desde)}
    </span>
  );

  /** Una fila de disciplina o de nivel: un precio que heredan los grupos de abajo. */
  const filaDePrecio = (d: Destino, sangria: string, destacada: boolean) => (
    <tr key={`${d.tipo}-${d.id}`} className="border-b border-card">
      <td className={`${sangria} py-2.5 pr-3 ${destacada ? 'font-bold text-heading' : 'font-semibold text-body'}`}>{d.nombre}</td>
      <td className="px-3 py-2.5 text-right whitespace-nowrap">
        {d.celda.vigente ? <span className="font-bold text-heading">{fmtMoney(d.celda.vigente.monto + social)}</span> : <span className="text-muted text-xs">—</span>}
      </td>
      <td className="px-3 py-2.5 text-right hidden sm:table-cell whitespace-nowrap text-muted">{d.celda.vigente ? fmtMoney(d.celda.vigente.monto) : ''}</td>
      <td className="px-3 py-2.5 text-right hidden md:table-cell">{proximo(d.celda, true)}</td>
      <td className="pl-3 pr-3 py-1.5">{acciones(d)}</td>
    </tr>
  );

  const filaDeGrupo = (g: Grupo, sangria: string) => {
    const d: Destino = { tipo: 'grupo', id: g.id, nombre: g.nombre, celda: g.propio, heredado: g.origen !== 'grupo' ? g.efectivo : null };
    return (
      <tr key={`grupo-${g.id}`} className="border-b border-card last:border-b-0">
        <td className={`${sangria} py-2 pr-3 text-body`}>
          {g.nombre}
          <span className="block text-xs text-muted">{g.inscriptos === 1 ? '1 inscripto' : `${g.inscriptos} inscriptos`}</span>
        </td>
        <td className="px-3 py-2 text-right whitespace-nowrap">
          {g.complementario ? <span className="text-xs text-muted">No genera cuota</span>
            : g.efectivo === null ? <span className="text-xs font-bold text-danger-500">Sin precio</span>
              : <>
                <span className={g.origen === 'grupo' ? 'font-bold text-heading' : 'text-body'}>{fmtMoney(g.efectivo + social)}</span>
                <span className="block text-[11px] text-muted">{g.origen === 'grupo' ? 'precio propio' : ORIGEN[g.origen ?? ''] ?? ''}</span>
              </>}
        </td>
        <td className="px-3 py-2 text-right hidden sm:table-cell whitespace-nowrap text-muted">{!g.complementario && g.efectivo !== null ? fmtMoney(g.efectivo) : ''}</td>
        <td className="px-3 py-2 text-right hidden md:table-cell">{proximo(g.propio, true)}</td>
        <td className="pl-3 pr-3 py-1.5">{!g.complementario && acciones(d)}</td>
      </tr>
    );
  };

  const cabecera = (
    <thead>
      <tr className="border-b border-card bg-surface-alt text-xs font-semibold text-muted uppercase tracking-wider">
        <th className="text-left pl-4 pr-3 py-2.5 font-semibold">Grupo</th>
        {/* Anchos fijos: así las columnas quedan alineadas entre una disciplina y otra */}
        <th className="text-right px-3 py-2.5 font-semibold w-32 sm:w-40">{social > 0 ? 'Paga la familia' : 'Precio'}</th>
        <th className="text-right px-3 py-2.5 font-semibold hidden sm:table-cell w-32">{social > 0 ? 'Actividad' : ''}</th>
        <th className="text-right px-3 py-2.5 font-semibold hidden md:table-cell w-60">Próximo cambio</th>
        <th className="w-24" />
      </tr>
    </thead>
  );

  const destinoSocial: Destino = { tipo: 'social', nombre: 'Cuota social', celda: tabla.social };

  return (
    <div className="animate-slideUp space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-heading">Precios</h1>
          <p className="text-sm text-muted mt-0.5">Lo que se cobra por mes. Un grupo usa el precio de su nivel o de su disciplina, salvo que tenga uno propio.</p>
        </div>
        {puedeEditar && !sinNada && (
          <button onClick={() => setAumentando(true)} className={`${BTN_PRIMARIO} shrink-0`}><TrendingUp className="w-4 h-4" /> Aumentar precios</button>
        )}
      </div>

      {/* Cuota social */}
      <div className="bg-card border border-card rounded-xl px-5 py-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex-1 min-w-[12rem]">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Cuota social</p>
          <p className="mt-1">
            <span className="text-2xl font-bold text-heading">{social > 0 ? fmtMoney(social) : 'No se cobra'}</span>
            {tabla.social.vigente && social > 0 && <span className="ml-2 text-sm text-muted">por socio, desde {mesDe(tabla.social.vigente.vigente_desde)}</span>}
          </p>
          <p className="text-xs text-muted mt-1">
            {social > 0
              ? 'Va aparte de la actividad, como pide el estatuto. La familia ve un solo importe; tesorería las ve separadas.'
              : 'Si el club cobra una cuota social además de la actividad, cargala acá: se genera una por socio todos los meses.'}
          </p>
        </div>
        {tabla.social.proximo && <p className="text-sm text-body"><span className="font-bold">{fmtMoney(tabla.social.proximo.monto)}</span> desde {mesDe(tabla.social.proximo.vigente_desde)}</p>}
        {acciones(destinoSocial)}
      </div>

      {sinNada && (
        <div className="bg-card border border-card rounded-xl py-14 text-center text-muted px-4 text-sm">
          Todavía no hay grupos cargados. Los precios aparecen acá cuando se crean las disciplinas y los grupos en Actividades.
        </div>
      )}

      {tabla.disciplinas.map((d) => (
        <div key={d.id} className="bg-card border border-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-fixed">
              {cabecera}
              <tbody>
                {filaDePrecio({ tipo: 'disciplina', id: d.id, nombre: d.nombre, celda: d.precio }, 'pl-4', true)}
                {d.niveles.map((n) => [
                  filaDePrecio({ tipo: 'nivel', id: n.id, nombre: n.nombre, celda: n.precio }, 'pl-8', false),
                  ...n.grupos.map((g) => filaDeGrupo(g, 'pl-12')),
                ])}
                {d.grupos.map((g) => filaDeGrupo(g, 'pl-8'))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {tabla.sin_disciplina.length > 0 && (
        <div className="bg-card border border-card rounded-xl overflow-hidden">
          <p className="px-4 pt-3 pb-2 text-sm font-bold text-heading">Grupos sin disciplina <span className="font-normal text-xs text-muted">· cada uno tiene su propio precio</span></p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-fixed">
              {cabecera}
              <tbody>{tabla.sin_disciplina.map((g) => filaDeGrupo(g, 'pl-4'))}</tbody>
            </table>
          </div>
        </div>
      )}

      <p className="text-xs text-muted">Hoy es {fmtFecha(tabla.hoy)}. Cada cuota guarda el precio con el que se generó: cambiar un precio no modifica cuotas ya generadas.</p>

      {editando && <PrecioModal destino={editando} tabla={tabla} onClose={() => setEditando(null)} onGuardado={cargar} />}
      {historial && <HistorialModal destino={historial} hoy={tabla.hoy} puedeEditar={puedeEditar} onClose={() => setHistorial(null)} onCambio={cargar} />}
      {aumentando && <AumentoModal tabla={tabla} onClose={() => setAumentando(false)} onAplicado={cargar} />}
    </div>
  );
}
