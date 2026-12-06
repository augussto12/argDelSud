import { useEffect, useState } from 'react';
import { Lock, LockOpen, Scale, Undo2 } from 'lucide-react';
import api from '../../shared/api/client';
import Modal from '../../shared/components/Modal';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { capitalizar, fmtFechaDeTimestamp, fmtHoraDeTimestamp, fmtMoney, redondear } from '../../shared/utils/format';
import {
  BTN_PRIMARIO, BTN_SECUNDARIO, INPUT, LABEL, TIPO_CAJA, nombreDeMes,
  type Arqueo, type Cierres, type MesDeTesoreria,
} from './tipos';

/**
 * Cierres de tesorería:
 *  - Arqueo de caja: se cuenta la plata y se compara con lo que dice el sistema.
 *  - Cierre de mes: el mes queda fijo; lo que haya que corregir se carga con fecha de hoy.
 */

type CajaConArqueo = Cierres['cajas'][number];

const BTN_PELIGRO = 'flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-danger-500 hover:bg-danger-600 text-white font-semibold transition-colors cursor-pointer text-sm disabled:opacity-50';
const TITULO = 'text-lg font-bold text-heading';
const TH = 'text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs whitespace-nowrap';

/** Cómo se lee una diferencia de arqueo (contado − sistema). */
function textoDeDiferencia(diferencia: number): { texto: string; clase: string } {
  if (diferencia === 0) return { texto: 'Coincide', clase: 'text-success-600' };
  return diferencia > 0
    ? { texto: `Sobran ${fmtMoney(diferencia)}`, clase: 'text-warning-600' }
    : { texto: `Faltan ${fmtMoney(-diferencia)}`, clase: 'text-danger-500' };
}

export default function CierresTab({ version, onCambio }: { version: number; onCambio: () => void }) {
  const puedeCargar = usePuede('tesoreria.cargar');
  const puedeCerrar = usePuede('tesoreria.cierres');

  const [datos, setDatos] = useState<Cierres | null>(null);
  const [error, setError] = useState('');
  const [aArquear, setAArquear] = useState<CajaConArqueo | null>(null);
  const [arqueoAAnular, setArqueoAAnular] = useState<Arqueo | null>(null);
  const [aCerrar, setACerrar] = useState<MesDeTesoreria | null>(null);
  const [aReabrir, setAReabrir] = useState<MesDeTesoreria | null>(null);

  useEffect(() => {
    api.get('/tesoreria/cierres')
      .then((r) => { setDatos(r.data.data); setError(''); })
      .catch((err) => setError(getErrorMessage(err, 'No se pudieron cargar los cierres')));
  }, [version]);

  if (error) return <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{error}</div>;
  if (!datos) return <Spinner text="Cargando cierres..." />;

  const hecho = () => { setAArquear(null); setArqueoAAnular(null); setACerrar(null); setAReabrir(null); onCambio(); };
  // Los meses se cierran en orden. La primera vez se puede empezar por cualquier mes terminado:
  // los anteriores quedan cerrados con él.
  const sePuedeCerrar = (m: MesDeTesoreria) => m.estado === 'abierto'
    && (datos.ultimoCerrado ? datos.proximo?.anio === m.anio && datos.proximo?.mes === m.mes : true);

  return (
    <div className="space-y-10">
      {/* ── Arqueo de caja ── */}
      <section aria-labelledby="titulo-arqueo">
        <h2 id="titulo-arqueo" className={TITULO}>Arqueo de caja</h2>
        <p className="text-sm text-muted mt-0.5 mb-4 max-w-2xl">
          Contá la plata de la caja y cargá cuánto hay. Queda guardado lo que decía el sistema, lo que contaste y la diferencia.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {datos.cajas.map((c) => {
            const ultimo = c.ultimoArqueo;
            const dif = ultimo ? textoDeDiferencia(Number(ultimo.diferencia)) : null;
            return (
              <div key={c.id} className="bg-card border border-card rounded-xl p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-heading truncate">{c.nombre}</p>
                    <p className="text-xs text-muted">{TIPO_CAJA[c.tipo]}</p>
                  </div>
                  <p className="text-lg font-bold text-heading tabular-nums whitespace-nowrap">{fmtMoney(c.saldo)}</p>
                </div>
                <p className="text-xs text-muted">
                  {ultimo && dif
                    ? <>Último arqueo: {fmtFechaDeTimestamp(ultimo.creado_at)} · <span className={`font-semibold ${dif.clase}`}>{dif.texto}</span></>
                    : 'Todavía no se hizo ningún arqueo.'}
                </p>
                {puedeCargar && (
                  <button type="button" onClick={() => setAArquear(c)} className={`${BTN_SECUNDARIO} w-full`}>
                    <Scale size={16} /> Hacer arqueo
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {datos.arqueos.length > 0 && (
          <div className="bg-card border border-card rounded-xl overflow-hidden mt-4">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-card bg-surface-alt">
                    <th className={TH}>Cuándo</th>
                    <th className={TH}>Caja</th>
                    <th className={`${TH} text-right`}>Sistema</th>
                    <th className={`${TH} text-right`}>Contado</th>
                    <th className={TH}>Diferencia</th>
                    <th className={TH}>Quién</th>
                    <th className={TH}><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {datos.arqueos.map((a) => {
                    const dif = textoDeDiferencia(Number(a.diferencia));
                    return (
                      <tr key={a.id} className={`border-b border-card last:border-b-0 ${a.activo ? '' : 'opacity-60'}`}>
                        <td className="px-4 py-3 whitespace-nowrap text-body">{fmtFechaDeTimestamp(a.creado_at)} <span className="text-muted">{fmtHoraDeTimestamp(a.creado_at)}</span></td>
                        <td className="px-4 py-3 font-medium text-heading whitespace-nowrap">{a.caja.nombre}</td>
                        <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{fmtMoney(a.saldo_sistema)}</td>
                        <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{fmtMoney(a.saldo_contado)}</td>
                        <td className="px-4 py-3 min-w-[200px]">
                          <span className={`font-semibold ${dif.clase}`}>{dif.texto}</span>
                          {Number(a.diferencia) !== 0 && (
                            <span className="block text-xs text-muted">{a.movimiento_id ? 'Registrada en tesorería' : 'Anotada, sin registrar'}</span>
                          )}
                          {a.observaciones && <span className="block text-xs text-muted">{a.observaciones}</span>}
                          {!a.activo && <span className="block text-xs text-danger-500">Anulado{a.motivo_anulacion ? `: ${a.motivo_anulacion}` : ''}</span>}
                        </td>
                        <td className="px-4 py-3 text-muted whitespace-nowrap">{a.cerrado_por?.nombre ?? '—'}</td>
                        <td className="px-4 py-3 text-right">
                          {puedeCerrar && a.activo && (
                            <button type="button" onClick={() => setArqueoAAnular(a)} title="Anular este arqueo" aria-label="Anular este arqueo"
                              className="tap-target rounded-lg hover-surface transition-colors cursor-pointer">
                              <Undo2 className="w-4 h-4 text-danger-400" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* ── Cierre de mes ── */}
      <section aria-labelledby="titulo-meses">
        <h2 id="titulo-meses" className={TITULO}>Cierre de mes</h2>
        <p className="text-sm text-muted mt-0.5 mb-4 max-w-2xl">
          Al cerrar un mes, ese mes y los anteriores quedan fijos: no se cargan movimientos con esa fecha.
          Lo que haya que corregir se carga con fecha de hoy, así un reporte ya presentado no cambia.
          {!datos.ultimoCerrado && ' La primera vez podés empezar por el mes que quieras; después se cierran de a uno, en orden.'}
        </p>

        <div className="bg-card border border-card rounded-xl">
          {datos.meses.map((m) => {
            const resultado = redondear(Number(m.ingresos) - Number(m.egresos));
            return (
              <div key={`${m.anio}-${m.mes}`} className="p-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-card last:border-b-0">
                <div className="min-w-[170px] flex-1">
                  <p className="font-semibold text-heading">{capitalizar(nombreDeMes(m))}</p>
                  <EstadoDelMes mes={m} />
                </div>
                <dl className="flex gap-6 text-sm tabular-nums">
                  <div><dt className="text-xs text-muted">Entró</dt><dd className="font-semibold text-success-600">{fmtMoney(m.ingresos)}</dd></div>
                  <div><dt className="text-xs text-muted">Salió</dt><dd className="font-semibold text-danger-500">{fmtMoney(m.egresos)}</dd></div>
                  <div><dt className="text-xs text-muted">Resultado</dt><dd className={`font-semibold ${resultado < 0 ? 'text-danger-500' : 'text-heading'}`}>{fmtMoney(resultado)}</dd></div>
                </dl>
                <div className="w-full sm:w-auto sm:min-w-[150px] flex sm:justify-end">
                  {puedeCerrar && sePuedeCerrar(m) && (
                    <button type="button" onClick={() => setACerrar(m)} className={datos.ultimoCerrado ? BTN_PRIMARIO : BTN_SECUNDARIO}><Lock size={15} /> Cerrar mes</button>
                  )}
                  {puedeCerrar && m.cierre?.sePuedeReabrir && (
                    <button type="button" onClick={() => setAReabrir(m)} className={BTN_SECUNDARIO}><LockOpen size={15} /> Reabrir</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {aArquear && <ArqueoModal caja={aArquear} onClose={() => setAArquear(null)} onHecho={hecho} />}
      {arqueoAAnular && (
        <MotivoModal
          titulo="Anular arqueo"
          texto={<>Se anula el arqueo de <strong>{arqueoAAnular.caja.nombre}</strong> del {fmtFechaDeTimestamp(arqueoAAnular.creado_at)}.{arqueoAAnular.movimiento_id ? ' La diferencia que había registrado se revierte y el saldo vuelve a ser el de antes.' : ''} No se borra: queda en el listado como anulado.</>}
          ejemplo="Ej.: conté mal los billetes"
          boton="Anular" minimo={3}
          enviar={(motivo) => api.post(`/tesoreria/arqueos/${arqueoAAnular.id}/anular`, { motivo })}
          exito="Arqueo anulado" onClose={() => setArqueoAAnular(null)} onHecho={hecho}
        />
      )}
      {aCerrar && <CerrarMesModal mes={aCerrar} onClose={() => setACerrar(null)} onHecho={hecho} />}
      {aReabrir?.cierre && (
        <MotivoModal
          titulo={`Reabrir ${nombreDeMes(aReabrir)}`}
          texto={<>{capitalizar(nombreDeMes(aReabrir))} vuelve a admitir movimientos con su fecha, y los reportes de ese mes pueden cambiar. Queda registrado quién lo reabrió y por qué.</>}
          ejemplo="Ej.: faltó cargar la factura de la luz"
          boton="Reabrir" minimo={5}
          enviar={(motivo) => api.post(`/tesoreria/cierres/mes/${aReabrir.cierre!.id}/reabrir`, { motivo })}
          exito={`Se reabrió ${nombreDeMes(aReabrir)}`} onClose={() => setAReabrir(null)} onHecho={hecho}
        />
      )}
    </div>
  );
}

function EstadoDelMes({ mes }: { mes: MesDeTesoreria }) {
  if (mes.estado === 'en_curso') return <p className="text-xs text-muted">En curso: se puede cerrar cuando termine.</p>;
  if (mes.estado === 'cerrado') {
    return (
      <p className="text-xs text-success-600 font-medium inline-flex items-center gap-1 flex-wrap">
        <Lock size={12} /> Cerrado
        <span className="text-muted font-normal">
          {mes.cierre ? `el ${fmtFechaDeTimestamp(mes.cierre.cerrado_at)}${mes.cierre.cerrado_por ? ` por ${mes.cierre.cerrado_por}` : ''}` : 'junto con un mes posterior'}
        </span>
      </p>
    );
  }
  return (
    <p className="text-xs text-warning-600 font-medium">
      Abierto
      {mes.reapertura && (
        <span className="block text-muted font-normal">
          Reabierto{mes.reapertura.reabierto_at ? ` el ${fmtFechaDeTimestamp(mes.reapertura.reabierto_at)}` : ''}{mes.reapertura.reabierto_por ? ` por ${mes.reapertura.reabierto_por}` : ''}{mes.reapertura.motivo ? `: ${mes.reapertura.motivo}` : ''}
        </span>
      )}
    </p>
  );
}

function ArqueoModal({ caja, onClose, onHecho }: { caja: CajaConArqueo; onClose: () => void; onHecho: () => void }) {
  const [contado, setContado] = useState('');
  const [registrar, setRegistrar] = useState(true);
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);

  const sistema = Number(caja.saldo);
  const valor = contado.trim() === '' ? null : Number(contado.replace(',', '.'));
  const valido = valor !== null && Number.isFinite(valor);
  const diferencia = valido ? redondear(valor - sistema) : null;
  const lectura = diferencia !== null ? textoDeDiferencia(diferencia) : null;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valido) { useToastStore.getState().warning('Cargá cuánto contaste'); return; }
    setGuardando(true);
    try {
      await api.post('/tesoreria/arqueos', {
        caja_id: caja.id, saldo_contado: valor, registrar_diferencia: registrar, observaciones: observaciones.trim() || null,
      });
      useToastStore.getState().success('Arqueo guardado', diferencia === 0 ? 'La caja coincide con el sistema.' : registrar ? 'La diferencia quedó registrada en tesorería.' : 'La diferencia quedó anotada.');
      onHecho();
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar el arqueo', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Arqueo de ${caja.nombre}`} maxWidth="max-w-md">
      <form onSubmit={guardar} className="space-y-4" noValidate>
        <div className="rounded-lg bg-surface-alt border border-card px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-sm text-muted">Según el sistema hay</span>
          <span className="text-lg font-bold text-heading tabular-nums">{fmtMoney(sistema)}</span>
        </div>
        <div>
          <label htmlFor="arqueo-contado" className={LABEL}>Cuánto contaste</label>
          <input id="arqueo-contado" className={INPUT} inputMode="decimal" autoFocus value={contado} placeholder="0"
            onChange={(e) => setContado(e.target.value.replace(/[^0-9.,-]/g, ''))} />
          {lectura && <p className={`mt-1.5 text-sm font-semibold ${lectura.clase}`} role="status">{lectura.texto}{diferencia === 0 ? ' con el sistema.' : '.'}</p>}
        </div>
        {diferencia !== null && diferencia !== 0 && (
          <label className="flex items-start gap-2.5 rounded-lg border border-card p-3 cursor-pointer hover-surface">
            <input type="checkbox" className="mt-0.5 w-4 h-4 accent-accent-500 shrink-0" checked={registrar} onChange={(e) => setRegistrar(e.target.checked)} />
            <span className="text-sm text-body">
              Registrar la diferencia como {diferencia > 0 ? 'sobrante' : 'faltante'} de caja.
              <span className="block text-xs text-muted mt-0.5">
                {registrar ? `El saldo del sistema pasa a ser ${fmtMoney(valor ?? 0)}, lo que contaste.` : 'Queda anotada, pero el saldo del sistema no cambia.'}
              </span>
            </span>
          </label>
        )}
        <div>
          <label htmlFor="arqueo-observaciones" className={LABEL}>Observaciones</label>
          <input id="arqueo-observaciones" className={INPUT} maxLength={300} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Opcional" />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando || !valido} className={`${BTN_PRIMARIO} flex-1`}>{guardando ? 'Guardando…' : 'Guardar arqueo'}</button>
        </div>
      </form>
    </Modal>
  );
}

function CerrarMesModal({ mes, onClose, onHecho }: { mes: MesDeTesoreria; onClose: () => void; onHecho: () => void }) {
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);
  const resultado = redondear(Number(mes.ingresos) - Number(mes.egresos));

  const cerrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    try {
      await api.post('/tesoreria/cierres/mes', { anio: mes.anio, mes: mes.mes, observaciones: observaciones.trim() || null });
      useToastStore.getState().success(`Quedó cerrado ${nombreDeMes(mes)}`);
      onHecho();
    } catch (err) {
      useToastStore.getState().error('No se pudo cerrar el mes', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Cerrar ${nombreDeMes(mes)}`} maxWidth="max-w-md">
      <form onSubmit={cerrar} className="space-y-4">
        <p className="text-sm text-body">
          Desde ahora no se van a poder cargar movimientos con fecha de {nombreDeMes(mes)} ni de meses anteriores.
          Si después aparece algo para corregir, se carga con fecha de hoy.
        </p>
        <dl className="rounded-lg bg-surface-alt border border-card px-4 py-3 grid grid-cols-3 gap-3 text-sm tabular-nums">
          <div><dt className="text-xs text-muted">Entró</dt><dd className="font-semibold text-success-600">{fmtMoney(mes.ingresos)}</dd></div>
          <div><dt className="text-xs text-muted">Salió</dt><dd className="font-semibold text-danger-500">{fmtMoney(mes.egresos)}</dd></div>
          <div><dt className="text-xs text-muted">Resultado</dt><dd className="font-semibold text-heading">{fmtMoney(resultado)}</dd></div>
        </dl>
        <div>
          <label htmlFor="cierre-observaciones" className={LABEL}>Observaciones</label>
          <input id="cierre-observaciones" className={INPUT} maxLength={500} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Opcional" />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={`${BTN_PRIMARIO} flex-1`}><Lock size={15} /> {guardando ? 'Cerrando…' : 'Cerrar el mes'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Confirmación que pide un motivo: anular un arqueo o reabrir un mes. */
function MotivoModal({ titulo, texto, ejemplo, boton, minimo, enviar, exito, onClose, onHecho }: {
  titulo: string; texto: React.ReactNode; ejemplo: string; boton: string; minimo: number;
  enviar: (motivo: string) => Promise<unknown>; exito: string; onClose: () => void; onHecho: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (motivo.trim().length < minimo) { useToastStore.getState().warning('Contá el motivo'); return; }
    setGuardando(true);
    try {
      await enviar(motivo.trim());
      useToastStore.getState().success(exito, 'Queda registrado, con el motivo y quién lo hizo.');
      onHecho();
    } catch (err) {
      useToastStore.getState().error('No se pudo completar', getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={capitalizar(titulo)} maxWidth="max-w-md">
      <form onSubmit={confirmar} className="space-y-4">
        <p className="text-sm text-body">{texto}</p>
        <div>
          <label htmlFor="motivo-cierre" className={LABEL}>Motivo</label>
          <input id="motivo-cierre" className={INPUT} autoFocus maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={ejemplo} />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className={`${BTN_SECUNDARIO} flex-1`}>Cancelar</button>
          <button type="submit" disabled={guardando} className={BTN_PELIGRO}>{guardando ? 'Un momento…' : boton}</button>
        </div>
      </form>
    </Modal>
  );
}
