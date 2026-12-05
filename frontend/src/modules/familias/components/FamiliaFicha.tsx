import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, Pencil, Plus, Phone, MessageCircle, Mail, MapPin, Star, Ban, RotateCcw, Smartphone, StickyNote, UserX,
} from 'lucide-react';
import api from '../../../shared/api/client';
import Spinner from '../../../shared/components/Spinner';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { showConfirm } from '../../../shared/hooks/useConfirmStore';
import { usePuede } from '../../../shared/hooks/useAuthStore';
import { getErrorMessage } from '../../../shared/utils/apiError';
import { MESES, fmtMoney } from '../../../shared/utils/format';
import FamiliaFormModal from './FamiliaFormModal';
import ResponsableFormModal from './ResponsableFormModal';
import AjustesDeCuenta from './AjustesDeCuenta';
import RecibosDeFamilia from './RecibosDeFamilia';
import {
  BTN_SECUNDARIO, anioDe, fmtTelefono, linkWhatsApp,
  type CuotaDeFamilia, type FamiliaDetalle, type Responsable,
} from '../tipos';

const TITULO = 'text-xs font-bold uppercase tracking-wider text-muted';
const BOTON_ICONO = 'tap-target rounded-lg hover-surface transition-colors cursor-pointer';
const MESES_A_LA_VISTA = 4;

/** La ficha de una familia: a quién llamar, quiénes son, cuánto debe y cómo entra al portal. */
export default function FamiliaFicha({ id, onVolver }: { id: number; onVolver: () => void }) {
  const puedeEditar = usePuede('socios.gestionar');
  const puedeVerPortal = usePuede('portal.accesos');
  const puedeCobrar = usePuede('cuotas.cobrar');
  const [familia, setFamilia] = useState<FamiliaDetalle | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState(false);
  const [responsable, setResponsable] = useState<Responsable | 'nuevo' | null>(null);
  const [verTodo, setVerTodo] = useState(false);

  const cargar = useCallback(() => {
    api.get(`/familias/${id}`)
      .then(({ data }) => { setFamilia(data.data); setError(''); })
      .catch((err) => { setFamilia(null); setError(getErrorMessage(err, 'No se pudo cargar la familia.')); });
  }, [id]);

  useEffect(() => { cargar(); }, [cargar]);

  const volver = (
    <button onClick={onVolver} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-body transition-colors cursor-pointer mb-4">
      <ArrowLeft size={16} /> Familias
    </button>
  );

  if (error) return <div>{volver}<div className="bg-card border border-card rounded-xl py-16 text-center text-danger-500 font-medium px-4">{error}</div></div>;
  if (!familia) return <div>{volver}<Spinner text="Cargando familia..." /></div>;

  const cambiarEstado = async (activo: boolean) => {
    if (!activo) {
      const ok = await showConfirm({ title: 'Dar de baja la familia', message: `¿Seguro que querés dar de baja a la familia ${familia.nombre}? No se borra nada: queda en «Inactivas» y se puede reactivar.`, confirmText: 'Dar de baja', variant: 'danger' });
      if (!ok) return;
    }
    try {
      await api.put(`/familias/${familia.id}`, { activo });
      useToastStore.getState().success(activo ? 'Familia reactivada' : 'Familia dada de baja');
      cargar();
    } catch (err) {
      useToastStore.getState().error('No se pudo cambiar', getErrorMessage(err));
    }
  };

  const cambiarResponsable = async (r: Responsable, cambios: Partial<Responsable>, ok: string, confirmar?: string) => {
    if (confirmar) {
      const sigue = await showConfirm({ title: 'Dar de baja', message: confirmar, confirmText: 'Dar de baja', variant: 'danger' });
      if (!sigue) return;
    }
    try {
      await api.put(`/familias/${familia.id}/responsables/${r.id}`, cambios);
      useToastStore.getState().success(ok);
      cargar();
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    }
  };

  const vigentes = familia.responsables.filter((r) => r.activo);
  const sociosActivos = familia.socios.filter((s) => s.activo).length;

  // Cuotas por mes, del más nuevo al más viejo
  const meses: { clave: string; mes: number; anio: number; cuotas: CuotaDeFamilia[] }[] = [];
  for (const c of familia.cuotas ?? []) {
    const clave = `${c.anio}-${c.mes}`;
    const grupo = meses.find((m) => m.clave === clave);
    if (grupo) grupo.cuotas.push(c);
    else meses.push({ clave, mes: c.mes, anio: c.anio, cuotas: [c] });
  }
  // A la vista: los últimos meses y, siempre, cualquier mes con algo sin pagar
  const mesesVisibles = verTodo ? meses : meses.filter((m, i) => i < MESES_A_LA_VISTA || m.cuotas.some((c) => c.saldo > 0));

  return (
    <div className="animate-fadeIn">
      {volver}

      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-heading truncate">
            Familia {familia.nombre}
            {!familia.activo && <span className="ml-3 align-middle chip px-2.5 py-1 rounded-full text-xs font-semibold">Dada de baja</span>}
          </h1>
          {familia.direccion && <p className="text-sm text-muted mt-1 flex items-center gap-1.5"><MapPin size={14} /> {familia.direccion}</p>}
          {familia.notas && <p className="text-sm text-body mt-1 flex items-start gap-1.5"><StickyNote size={14} className="text-muted mt-0.5 shrink-0" /> {familia.notas}</p>}
        </div>
        {puedeEditar && (
          <div className="flex gap-2 shrink-0">
            <button onClick={() => setEditando(true)} className={BTN_SECUNDARIO}><Pencil size={15} /> Editar</button>
            {familia.activo
              ? sociosActivos === 0 && <button onClick={() => cambiarEstado(false)} className={`${BTN_SECUNDARIO} text-danger-500`}><Ban size={15} /> Dar de baja</button>
              : <button onClick={() => cambiarEstado(true)} className={`${BTN_SECUNDARIO} text-success-600`}><RotateCcw size={15} /> Reactivar</button>}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* ── Responsables ── */}
        <section className="bg-card border border-card rounded-xl">
          <div className="flex items-center px-4 py-3 border-b border-card">
            <p className={TITULO}>Responsables</p>
            {puedeEditar && <button onClick={() => setResponsable('nuevo')} className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-accent-500 hover:text-accent-600 cursor-pointer"><Plus size={14} /> Agregar</button>}
          </div>
          {familia.responsables.length === 0 && (
            <p className="px-4 py-6 text-sm text-warning-600">Todavía no tiene un adulto responsable cargado.</p>
          )}
          {familia.responsables.map((r) => (
            <div key={r.id} className={`px-4 py-3 border-b border-card last:border-b-0 ${r.activo ? '' : 'opacity-60'}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-heading">
                    {r.nombre}
                    {r.es_titular && <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-accent-50 text-accent-600 align-middle"><Star size={10} /> Titular</span>}
                    {!r.activo && <span className="ml-2 chip px-2 py-0.5 rounded-full text-[10px] font-semibold align-middle">Baja</span>}
                  </p>
                  <p className="text-xs text-muted mt-0.5">{[r.parentesco, r.dni && `DNI ${r.dni}`].filter(Boolean).join(' · ') || 'Sin más datos'}</p>
                </div>
                {puedeEditar && (
                  <div className="flex gap-0.5 shrink-0">
                    {r.activo && !r.es_titular && vigentes.length > 1 && (
                      <button onClick={() => cambiarResponsable(r, { es_titular: true }, `${r.nombre} es ahora el titular`)} className={`${BOTON_ICONO} text-secondary-400`} title="Marcar como titular" aria-label="Marcar como titular"><Star size={15} /></button>
                    )}
                    {r.activo && <button onClick={() => setResponsable(r)} className={`${BOTON_ICONO} text-accent-400`} title="Editar" aria-label="Editar"><Pencil size={15} /></button>}
                    {r.activo
                      ? <button onClick={() => cambiarResponsable(r, { activo: false }, 'Responsable dado de baja', `¿Dar de baja a ${r.nombre} como responsable de esta familia? No se borra: se puede reactivar.`)} className={`${BOTON_ICONO} text-danger-400`} title="Dar de baja" aria-label="Dar de baja"><UserX size={15} /></button>
                      : <button onClick={() => cambiarResponsable(r, { activo: true }, 'Responsable reactivado')} className={`${BOTON_ICONO} text-success-600`} title="Reactivar" aria-label="Reactivar"><RotateCcw size={15} /></button>}
                  </div>
                )}
              </div>
              {r.activo && (r.telefono || r.email) && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {r.telefono && <a href={`tel:${r.telefono}`} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-card text-xs font-semibold text-body hover-surface"><Phone size={13} /> {fmtTelefono(r.telefono)}</a>}
                  {r.telefono && <a href={linkWhatsApp(r.telefono)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-card text-xs font-semibold text-success-600 hover-surface"><MessageCircle size={13} /> WhatsApp</a>}
                  {r.email && <a href={`mailto:${r.email}`} className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-card text-xs font-semibold text-body hover-surface max-w-full"><Mail size={13} className="shrink-0" /> <span className="truncate">{r.email}</span></a>}
                </div>
              )}
            </div>
          ))}
        </section>

        {/* ── Socios ── */}
        <section className="bg-card border border-card rounded-xl">
          <div className="px-4 py-3 border-b border-card"><p className={TITULO}>Socios de la familia</p></div>
          {familia.socios.length === 0 && <p className="px-4 py-6 text-sm text-muted">No tiene socios. Se le suman desde Alumnos, al cargar o editar a uno.</p>}
          {familia.socios.map((s) => (
            <div key={s.id} className={`px-4 py-3 border-b border-card last:border-b-0 ${s.activo ? '' : 'opacity-60'}`}>
              <p className="text-sm font-semibold text-heading">
                {s.nombre} {s.apellido} <span className="font-normal text-muted">· {anioDe(s.fecha_nacimiento)}</span>
                {!s.activo && <span className="ml-2 chip px-2 py-0.5 rounded-full text-[10px] font-semibold align-middle">Baja</span>}
              </p>
              <div className="flex flex-wrap gap-1 mt-1.5">
                {s.talleres.length === 0 && <span className="text-xs text-muted">Sin actividades</span>}
                {s.talleres.map((t) => <span key={t.id} className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-accent-50 text-accent-600">{t.nombre}</span>)}
              </div>
            </div>
          ))}
        </section>
      </div>

      {/* ── Cuotas para recalcular y descuentos vigentes: van antes de la cuenta, para que se vean ── */}
      {familia.cuenta && <AjustesDeCuenta familiaId={familia.id} onCambio={cargar} />}

      {/* ── Cuenta ── */}
      {familia.cuenta && (
        <section className="bg-card border border-card rounded-xl mt-4">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-card">
            <div>
              <p className={TITULO}>Cuenta</p>
              {familia.cuenta.deuda > 0 ? (
                <p className="mt-1">
                  <span className="text-2xl font-bold text-heading">{fmtMoney(familia.cuenta.deuda)}</span>
                  <span className={`ml-2 text-sm font-semibold ${familia.cuenta.alDia ? 'text-muted' : 'text-danger-500'}`}>
                    {familia.cuenta.alDia ? 'todavía sin vencer' : `${familia.cuenta.cuotasVencidas} ${familia.cuenta.cuotasVencidas === 1 ? 'cuota vencida' : 'cuotas vencidas'}`}
                  </span>
                </p>
              ) : <p className="mt-1 text-lg font-bold text-success-600">Al día</p>}
              {(familia.cuenta.saldoAFavor ?? 0) > 0 && (
                <p className="text-sm text-success-600 font-semibold mt-0.5">Tiene {fmtMoney(familia.cuenta.saldoAFavor ?? 0)} a favor: se usa solo en sus próximas cuotas</p>
              )}
            </div>
            {puedeCobrar
              ? <Link to={`/cobrar?familia=${familia.id}`} className="ml-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors text-sm">Cobrar</Link>
              : <Link to="/cuotas" className={`${BTN_SECUNDARIO} ml-auto`}>Ir a Cuotas</Link>}
          </div>
          {meses.length === 0 && <p className="px-4 py-6 text-sm text-muted">Todavía no tiene cuotas generadas.</p>}
          {mesesVisibles.map((m) => {
            const saldo = m.cuotas.reduce((s, c) => s + c.saldo, 0);
            return (
              <div key={m.clave} className="border-b border-card last:border-b-0">
                <div className="flex items-center justify-between px-4 pt-3 pb-1">
                  <p className="text-sm font-bold text-heading">{MESES[m.mes]} {m.anio}</p>
                  <p className={`text-xs font-semibold ${saldo > 0 ? 'text-danger-500' : 'text-success-600'}`}>{saldo > 0 ? `Falta ${fmtMoney(saldo)}` : 'Pagado'}</p>
                </div>
                {m.cuotas.map((c) => (
                  <div key={c.id} className="flex items-center gap-3 px-4 py-1.5 text-sm last:pb-3">
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-body">{c.alumno.nombre} <span className="text-muted">· {c.descripcion}</span></p>
                      {/* La frase que explica por qué paga eso: "Hermano 50 %. Paga completo: Santino" */}
                      {c.descuento_detalle && <p className="text-xs text-muted truncate">{c.descuento_detalle}</p>}
                    </div>
                    {Number(c.descuento_aplicado) > 0 && <span className="hidden sm:inline text-xs text-muted whitespace-nowrap">{fmtMoney(c.monto_original)} − {fmtMoney(c.descuento_aplicado)}</span>}
                    {c.saldo > 0 && (
                      <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-danger-50 text-danger-600">
                        {c.abonado > 0 ? `Falta ${fmtMoney(c.saldo)}` : 'Sin pagar'}
                      </span>
                    )}
                    <p className={`font-semibold tabular-nums ${c.saldo > 0 ? 'text-heading' : 'text-muted'}`}>{fmtMoney(c.monto_final)}</p>
                  </div>
                ))}
              </div>
            );
          })}
          {mesesVisibles.length < meses.length && (
            <button onClick={() => setVerTodo(true)} className="w-full py-2.5 text-xs font-semibold text-accent-500 hover-surface cursor-pointer rounded-b-xl">Ver los meses anteriores</button>
          )}
        </section>
      )}

      {/* ── Recibos emitidos ── */}
      {familia.cuenta && <RecibosDeFamilia familiaId={familia.id} onCambio={cargar} />}

      {/* ── Portal ── */}
      {familia.accesos && (
        <section className="bg-card border border-card rounded-xl mt-4">
          <div className="flex items-center px-4 py-3 border-b border-card">
            <p className={TITULO}>Acceso al portal</p>
            {puedeVerPortal && <Link to="/portal-admin" className="ml-auto text-xs font-semibold text-accent-500 hover:text-accent-600">Administrar accesos</Link>}
          </div>
          {familia.accesos.length === 0 && <p className="px-4 py-5 text-sm text-muted">Esta familia todavía no tiene usuario para entrar al portal.</p>}
          {familia.accesos.map((a) => (
            <div key={a.id} className={`flex items-center gap-3 px-4 py-3 border-b border-card last:border-b-0 ${a.activo ? '' : 'opacity-60'}`}>
              <Smartphone size={16} className="text-muted shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-heading truncate">{a.nombre}</p>
                <p className="text-xs text-muted truncate">{a.email}</p>
              </div>
              <span className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold ${a.activo ? 'bg-success-100 text-success-700' : 'chip'}`}>{a.activo ? 'Activo' : 'Inactivo'}</span>
            </div>
          ))}
        </section>
      )}

      {editando && <FamiliaFormModal familia={familia} onClose={() => setEditando(false)} onSaved={cargar} />}
      {responsable && (
        <ResponsableFormModal familiaId={familia.id} responsable={responsable === 'nuevo' ? null : responsable}
          esElPrimero={vigentes.length === 0} onClose={() => setResponsable(null)} onSaved={cargar} />
      )}
    </div>
  );
}
