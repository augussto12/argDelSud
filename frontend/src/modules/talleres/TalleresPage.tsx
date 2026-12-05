import { useState } from 'react';
import { Search, Building2, Clock, User, Plus, Pencil, Ban, Eye, UserPlus, RotateCcw, MapPin, ChevronDown, Settings2 } from 'lucide-react';
import Spinner from '../../shared/components/Spinner';
import EstadoFiltro from '../../shared/components/EstadoFiltro';
import { usePuede } from '../../shared/hooks/useAuthStore';
import { fmtHora, fmtMoney } from '../../shared/utils/format';
import type { Taller } from '../../shared/types';
import { useTalleres } from './hooks/useTalleres';
import { textoCategoria } from './types';
import TallerFormModal from './components/TallerFormModal';
import TallerDetalleModal from './components/TallerDetalleModal';
import InscribirAlumnoModal from './components/InscribirAlumnoModal';
import EstructuraModal from './components/EstructuraModal';

const ORIGEN_PRECIO: Record<string, string> = { nivel: 'del nivel', disciplina: 'de la disciplina', grupo: 'propio' };

/** Los grupos de una disciplina, en el orden del club: por nivel, después por categoría. */
function ordenar(grupos: Taller[]): Taller[] {
  return [...grupos].sort((a, b) =>
    (a.nivel?.orden ?? 999) - (b.nivel?.orden ?? 999)
    || Number(a.complementario ?? false) - Number(b.complementario ?? false)
    || (a.anio_desde ?? 9999) - (b.anio_desde ?? 9999)
    || a.nombre.localeCompare(b.nombre, 'es'));
}

export default function TalleresPage() {
  const t = useTalleres();
  // Alta, edición y baja de grupos; inscribir alumnos y cargar precios son permisos aparte
  const esAdmin = usePuede('actividades.gestionar');
  const puedeInscribir = usePuede('actividades.inscribir');
  const puedePrecios = usePuede('cuotas.configurar');
  const [showEstructura, setShowEstructura] = useState(false);

  const vacio = t.errorCarga
    ? t.errorCarga
    : t.debouncedSearch.trim()
      ? `No hay grupos ${t.verActivos ? 'activos' : 'inactivos'} que coincidan con "${t.debouncedSearch.trim()}"`
      : t.filtroDisciplina
        ? 'No hay grupos en esa disciplina'
        : t.verActivos ? 'Todavía no hay grupos cargados' : 'No hay grupos inactivos';

  // Una sección por disciplina, en orden alfabético; al final, los grupos que no tienen una
  const porDisciplina = new Map<string, { nombre: string; grupos: Taller[] }>();
  for (const g of t.talleresFiltrados) {
    const clave = g.disciplina ? String(g.disciplina.id) : 'sin';
    const seccion = porDisciplina.get(clave) ?? { nombre: g.disciplina?.nombre ?? 'Sin disciplina', grupos: [] };
    seccion.grupos.push(g);
    porDisciplina.set(clave, seccion);
  }
  const secciones = [...porDisciplina.entries()]
    .sort(([a, x], [b, y]) => Number(a === 'sin') - Number(b === 'sin') || x.nombre.localeCompare(y.nombre, 'es'));
  const haySinDisciplina = t.talleres.some(g => !g.disciplina_id);

  const tarjeta = (taller: Taller) => {
    const inscritos = taller._count?.inscripciones ?? 0;
    const pct = Math.min(100, (inscritos / taller.cupo_maximo) * 100);
    const lleno = inscritos >= taller.cupo_maximo;
    const casiLleno = !lleno && pct >= 90;
    const categoria = textoCategoria(taller.anio_desde, taller.anio_hasta);

    return (
      <div key={taller.id} className={`bg-card border border-card rounded-xl overflow-hidden hover:shadow-md transition-shadow flex flex-col ${taller.activo ? '' : 'opacity-75'}`}>
        <div className="h-1 bg-gradient-to-r from-accent-400 to-warning-400" />
        <div className="p-5 space-y-3 flex-1 flex flex-col">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-bold text-lg text-heading leading-tight">{taller.nombre}</h3>
              <div className="flex flex-wrap gap-1 mt-1.5">
                {taller.nivel && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border border-accent-400 text-accent-500">{taller.nivel.nombre}</span>}
                {categoria && <span className="chip px-2 py-0.5 rounded-full text-[10px] font-semibold">Cat. {categoria}</span>}
                {taller.complementario && <span className="chip px-2 py-0.5 rounded-full text-[10px] font-semibold">Complementario</span>}
              </div>
            </div>
            <div className="text-right shrink-0">
              {taller.complementario ? (
                <p className="text-xs font-semibold text-muted max-w-[7rem]">No genera cuota</p>
              ) : taller.precio_vigente != null ? (
                <>
                  <p className="text-xl font-bold text-warning-500">{fmtMoney(taller.precio_vigente)}</p>
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted">/ mes{taller.precio_origen ? ` · ${ORIGEN_PRECIO[taller.precio_origen]}` : ''}</p>
                </>
              ) : (
                <p className="text-xs font-bold text-danger-500 max-w-[7rem]" title="Cargalo en Precios: sin precio no se le generan cuotas">Sin precio</p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            {taller.profesor && (
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-accent-400 to-warning-400 flex items-center justify-center shrink-0">
                  <User size={12} className="text-white" />
                </div>
                <span className="text-sm text-body truncate">{taller.profesor.nombre} {taller.profesor.apellido}</span>
              </div>
            )}
            {taller.sede && (
              <div className="flex items-center gap-2 text-sm text-muted">
                <span className="w-6 flex justify-center shrink-0"><MapPin size={14} /></span>
                <span className="truncate">{taller.sede.nombre}</span>
              </div>
            )}
          </div>

          {taller.tallerDias && taller.tallerDias.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {taller.tallerDias.map((td) => (
                <span key={td.dia_id} className="chip inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs">
                  <Clock size={11} />
                  {td.dia?.nombre} {fmtHora(td.hora_inicio)}–{fmtHora(td.hora_fin)}
                </span>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-card mt-auto">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-muted">Inscriptos</span>
              <span className={`text-xs font-bold ${lleno ? 'text-danger-500' : casiLleno ? 'text-warning-500' : 'text-body'}`}>
                {inscritos}/{taller.cupo_maximo}{lleno ? ' · Completo' : ''}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-track overflow-hidden">
              <div className={`h-full rounded-full transition-all duration-500 ${lleno ? 'bg-danger-500' : casiLleno ? 'bg-warning-400' : 'bg-gradient-to-r from-accent-400 to-success-400'}`}
                style={{ width: `${pct}%` }} />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1 pt-1">
            <button onClick={() => t.openDetalle(taller.id)} className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg text-xs font-semibold text-body hover-surface transition-colors cursor-pointer" title="Ver alumnos inscriptos">
              <Eye className="w-4 h-4 text-muted" /> Ver inscriptos
            </button>
            {puedeInscribir && taller.activo && (
              <button onClick={() => t.openInscribir(taller.id)} disabled={lleno}
                className="p-2 rounded-lg hover-surface transition-colors cursor-pointer disabled:opacity-40" title={lleno ? 'El grupo está completo' : 'Inscribir alumno'} aria-label="Inscribir alumno">
                <UserPlus className="w-4 h-4 text-success-500" />
              </button>
            )}
            {esAdmin && taller.activo && (
              <>
                <button onClick={() => t.openEdit(taller)} className="p-2 rounded-lg hover-surface transition-colors cursor-pointer ml-auto" title="Editar" aria-label="Editar">
                  <Pencil className="w-4 h-4 text-accent-400" />
                </button>
                <button onClick={() => t.handleDesactivar(taller)} className="p-2 rounded-lg hover-surface transition-colors cursor-pointer" title="Dar de baja" aria-label="Dar de baja">
                  <Ban className="w-4 h-4 text-danger-400" />
                </button>
              </>
            )}
            {esAdmin && !taller.activo && (
              <button onClick={() => t.handleReactivar(taller)}
                className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold text-success-600 hover-surface transition-colors cursor-pointer ml-auto">
                <RotateCcw size={14} /> Reactivar
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="animate-slideUp space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-heading">Actividades</h1>
          <p className="text-sm text-muted mt-0.5">Los grupos del club, por disciplina y nivel</p>
        </div>
        {esAdmin && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setShowEstructura(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm">
              <Settings2 className="w-4 h-4" />
              Disciplinas y sedes
            </button>
            <button onClick={t.openCreate}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 cursor-pointer text-sm">
              <Plus className="w-4 h-4" />
              Nuevo grupo
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary-400" />
          <input type="search" placeholder="Buscar grupo..." aria-label="Buscar grupos" value={t.search} onChange={(e) => t.setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border bg-input border-input text-sm text-heading placeholder:text-secondary-400 transition-colors" />
        </div>
        {(t.estructura.disciplinas.length > 0 || haySinDisciplina) && (
          <div className="relative sm:w-52">
            <select value={t.filtroDisciplina} onChange={(e) => t.setFiltroDisciplina(e.target.value)} aria-label="Filtrar por disciplina"
              className="w-full py-2.5 pl-3 pr-8 rounded-xl border border-input bg-input text-body text-sm font-medium appearance-none cursor-pointer">
              <option value="">Todas las disciplinas</option>
              {t.estructura.disciplinas.filter(d => d.activo || t.talleres.some(g => g.disciplina_id === d.id)).map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
              {haySinDisciplina && <option value="sin">Sin disciplina</option>}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        )}
        <EstadoFiltro value={t.verActivos} onChange={t.setVerActivos} />
      </div>

      {t.loading ? (
        <Spinner text="Cargando grupos..." />
      ) : t.talleresFiltrados.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-muted text-center px-4">
          <Building2 size={36} className="mb-2 text-secondary-300" />
          {vacio}
        </div>
      ) : (
        secciones.map(([clave, seccion]) => {
          const inscriptos = seccion.grupos.reduce((s, g) => s + (g._count?.inscripciones ?? 0), 0);
          return (
            <section key={clave}>
              <div className="flex items-baseline gap-2.5 mb-3">
                <h2 className="text-lg font-bold text-heading">{seccion.nombre}</h2>
                <span className="text-xs text-muted">
                  {seccion.grupos.length === 1 ? '1 grupo' : `${seccion.grupos.length} grupos`} · {inscriptos === 1 ? '1 inscripto' : `${inscriptos} inscriptos`}
                </span>
              </div>
              {clave === 'sin' && esAdmin && t.estructura.disciplinas.some(d => d.activo) && (
                <p className="text-xs text-muted -mt-2 mb-3">Estos grupos se cobran cada uno por separado. Editalos para ponerles su disciplina.</p>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {ordenar(seccion.grupos).map(tarjeta)}
              </div>
            </section>
          );
        })
      )}

      {/* Modals */}
      {t.showModal && (
        <TallerFormModal
          editing={t.editing}
          form={t.form}
          setForm={t.setForm}
          diasForm={t.diasForm}
          dias={t.dias}
          profesores={t.profesores}
          estructura={t.estructura}
          puedePrecios={puedePrecios}
          fieldErrors={t.fieldErrors}
          setFieldErrors={t.setFieldErrors}
          savingLoad={t.savingLoad}
          onClose={() => t.setShowModal(false)}
          onSubmit={() => t.handleSubmit(puedePrecios)}
          onAddDia={t.addDia}
          onRemoveDia={t.removeDia}
          onUpdateDia={t.updateDia}
        />
      )}

      {showEstructura && (
        <EstructuraModal
          estructura={t.estructura}
          onClose={() => setShowEstructura(false)}
          onCambio={() => { t.fetchEstructura(); t.fetchTalleres(); }}
        />
      )}

      {t.showDetalle && t.detalleTaller && (
        <TallerDetalleModal
          taller={t.detalleTaller}
          esAdmin={puedeInscribir}
          onClose={() => t.setShowDetalle(false)}
          onInscribir={t.openInscribir}
          onDesinscribir={t.handleDesinscribir}
        />
      )}

      {t.showInscribir && t.inscribirTaller && (
        <InscribirAlumnoModal
          taller={t.inscribirTaller}
          alumnos={t.alumnos}
          alumnoSearch={t.alumnoSearch}
          setAlumnoSearch={t.setAlumnoSearch}
          inscribiendoId={t.inscribiendoId}
          onClose={() => t.setShowInscribir(false)}
          onInscribir={t.handleInscribir}
          fetchAlumnos={t.fetchAlumnos}
        />
      )}
    </div>
  );
}
