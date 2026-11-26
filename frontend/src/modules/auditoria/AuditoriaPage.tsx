import { useState, useEffect, useCallback } from 'react';
import { ScrollText, ChevronDown } from 'lucide-react';
import api from '../../shared/api/client';
import TableLoader from '../../shared/components/TableLoader';
import TablePagination from '../../shared/components/TablePagination';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtFechaDeTimestamp, fmtHoraDeTimestamp, fmtMoney, hoyISO, MESES } from '../../shared/utils/format';

interface AuditLog {
  id: number;
  accion: string;
  entidad: string;
  entidad_id: number | null;
  detalle: Record<string, unknown> | string | null;
  ip: string | null;
  creado_at: string;
  usuario: { id: number; nombre: string; email: string } | null;
}

// Acciones que registra el backend → etiqueta y color.
// (Antes faltaban varias y otras no coincidían con el nombre real, así que se veían en crudo
//  —"generar_cuotas_masivo"— y algunos filtros no devolvían nada.)
const ACCIONES: Record<string, { label: string; style: string }> = {
  login: { label: 'Inicio de sesión', style: 'bg-primary-100 text-primary-700' },
  crear: { label: 'Crear', style: 'bg-success-100 text-success-700' },
  editar: { label: 'Editar', style: 'bg-accent-100 text-accent-700' },
  desactivar: { label: 'Desactivar', style: 'bg-danger-100 text-danger-700' },
  reactivar: { label: 'Reactivar', style: 'bg-success-100 text-success-700' },
  inscribir_alumno: { label: 'Inscribir', style: 'bg-success-100 text-success-700' },
  desinscribir_alumno: { label: 'Quitar de taller', style: 'bg-warning-100 text-warning-700' },
  generar_cuotas: { label: 'Generar cuotas', style: 'bg-warning-100 text-warning-700' },
  generar_cuotas_masivo: { label: 'Generar cuotas', style: 'bg-warning-100 text-warning-700' },
  anular_cuota: { label: 'Anular cuota', style: 'bg-danger-100 text-danger-700' },
  registrar_pago: { label: 'Registrar pago', style: 'bg-success-100 text-success-700' },
  anular_pago: { label: 'Anular pago', style: 'bg-danger-100 text-danger-700' },
  eliminar_pago: { label: 'Eliminar pago', style: 'bg-danger-100 text-danger-700' }, // registros anteriores a la baja lógica
  registrar_asistencia: { label: 'Pasar lista', style: 'bg-accent-100 text-accent-700' },
};

// Opciones del filtro: el backend filtra por prefijo ("generar_cuotas" incluye la masiva)
const FILTRO_ACCIONES: [string, string][] = [
  ['login', 'Inicio de sesión'],
  ['crear', 'Crear'],
  ['editar', 'Editar'],
  ['desactivar', 'Desactivar'],
  ['reactivar', 'Reactivar'],
  ['inscribir_alumno', 'Inscribir alumno'],
  ['desinscribir_alumno', 'Quitar de taller'],
  ['generar_cuotas', 'Generar cuotas'],
  ['registrar_pago', 'Registrar pago'],
  ['anular_pago', 'Anular pago'],
  ['anular_cuota', 'Anular cuota'],
  ['registrar_asistencia', 'Pasar lista'],
];

const ENTIDADES: [string, string][] = [
  ['alumno', 'Alumno'], ['profesor', 'Profesor'], ['taller', 'Taller'], ['inscripcion', 'Inscripción'],
  ['cuota', 'Cuota'], ['pago', 'Pago'], ['beca', 'Beca'], ['asistencia', 'Asistencia'], ['usuario', 'Usuario'],
  ['acceso_portal', 'Acceso al portal'], ['novedad', 'Novedad'],
];
const ENTIDAD_LABEL = Object.fromEntries(ENTIDADES);

// Nombres de campo del detalle → texto legible
const CAMPOS: Record<string, string> = {
  nombre: 'Nombre', apellido: 'Apellido', dni: 'DNI', email: 'Email', rol: 'Rol', activo: 'Activo',
  mes: 'Mes', anio: 'Año', generadas: 'Generadas', ya_existian: 'Ya existían', ya_existentes: 'Ya existían',
  total_inscriptos: 'Inscriptos', talleres_fuera_de_periodo: 'Talleres fuera de período',
  monto_abonado: 'Monto', metodo_pago: 'Método', cuota_id: 'Cuota', taller_id: 'Taller', alumno_id: 'Alumno',
  inscripcion_id: 'Inscripción', porcentaje: 'Descuento %', porcentaje_descuento: 'Descuento %',
  fecha: 'Fecha', fecha_inicio: 'Desde', fecha_fin: 'Hasta', fecha_nacimiento: 'Nacimiento',
  presentes: 'Presentes', ausentes: 'Ausentes', estado_anterior: 'Estado anterior', motivo: 'Motivo',
  precio_mensual: 'Precio', cupo_maximo: 'Cupo', categoria: 'Categoría', profesor_id: 'Profesor',
  telefono: 'Teléfono', telefono_tutor: 'Tel. tutor', nombre_tutor: 'Tutor', direccion: 'Dirección',
  especialidad: 'Especialidad', cambio_password: 'Cambió la contraseña',
  cuota_actual_recalculada: 'Recalculó la cuota del mes', inscripciones_dadas_de_baja: 'Bajas de talleres',
  titulo: 'Título', alumnos: 'Alumnos vinculados',
};

function formatValor(campo: string, v: unknown): string {
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (campo === 'mes' && typeof v === 'number') return MESES[v] ?? String(v);
  if ((campo === 'monto_abonado' || campo === 'precio_mensual') && v !== '' && !isNaN(Number(v))) return fmtMoney(Number(v));
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return `${v.substring(8, 10)}/${v.substring(5, 7)}/${v.substring(0, 4)}`;
  return String(v);
}

/** Resumen legible del detalle. Omite listas y objetos anidados (antes salían como "[object Object]"). */
function formatDetalle(detalle: AuditLog['detalle']): string {
  if (!detalle) return '—';
  if (typeof detalle === 'string') return detalle;
  const partes = Object.entries(detalle)
    .filter(([, v]) => v !== null && v !== undefined && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `${CAMPOS[k] ?? k}: ${formatValor(k, v)}`);
  return partes.length ? partes.join(' · ') : '—';
}

const SELECT = 'w-full py-2.5 pl-3 pr-8 rounded-lg border border-input bg-input text-body text-sm font-medium appearance-none cursor-pointer';
const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';

export default function AuditoriaPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [filtroEntidad, setFiltroEntidad] = useState('');
  const [filtroAccion, setFiltroAccion] = useState('');
  const [filtroDesde, setFiltroDesde] = useState('');
  const [filtroHasta, setFiltroHasta] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setErrorCarga('');
    try {
      const params: Record<string, string | number> = { page, limit: pageSize };
      if (filtroEntidad) params.entidad = filtroEntidad;
      if (filtroAccion) params.accion = filtroAccion;
      if (filtroDesde) params.desde = filtroDesde;
      if (filtroHasta) params.hasta = filtroHasta;
      const { data } = await api.get('/auditoria', { params });
      setLogs(data.data || []);
      setTotal(data.pagination?.total ?? 0);
    } catch (err) {
      setLogs([]);
      setTotal(0);
      setErrorCarga(getErrorMessage(err, 'No se pudo cargar la auditoría.'));
    } finally { setLoading(false); }
  }, [page, pageSize, filtroEntidad, filtroAccion, filtroDesde, filtroHasta]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  const hayFiltros = Boolean(filtroEntidad || filtroAccion || filtroDesde || filtroHasta);
  const limpiar = () => { setFiltroEntidad(''); setFiltroAccion(''); setFiltroDesde(''); setFiltroHasta(''); setPage(1); };

  const accionBadge = (accion: string) => {
    const def = ACCIONES[accion] ?? { label: accion.replace(/_/g, ' '), style: 'chip' };
    return (
      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${def.style}`}>
        {def.label}
      </span>
    );
  };

  return (
    <div className="animate-fadeIn">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-heading">Auditoría</h1>
        <p className="text-muted text-sm mt-0.5">Quién hizo qué y cuándo en el sistema</p>
      </div>

      {/* Filtros */}
      <div className="bg-card border border-card rounded-xl p-4 mb-6 grid grid-cols-2 sm:flex sm:flex-row gap-3 items-end">
        <div className="col-span-1 sm:w-40">
          <label htmlFor="aud-entidad" className={LABEL}>Sobre</label>
          <div className="relative">
            <select id="aud-entidad" value={filtroEntidad} onChange={e => { setFiltroEntidad(e.target.value); setPage(1); }} className={SELECT}>
              <option value="">Todo</option>
              {ENTIDADES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        </div>
        <div className="col-span-1 sm:w-48">
          <label htmlFor="aud-accion" className={LABEL}>Acción</label>
          <div className="relative">
            <select id="aud-accion" value={filtroAccion} onChange={e => { setFiltroAccion(e.target.value); setPage(1); }} className={SELECT}>
              <option value="">Todas</option>
              {FILTRO_ACCIONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          </div>
        </div>
        <div className="col-span-1 sm:w-40">
          <label htmlFor="aud-desde" className={LABEL}>Desde</label>
          <input id="aud-desde" type="date" value={filtroDesde} max={filtroHasta || hoyISO()} onChange={e => { setFiltroDesde(e.target.value); setPage(1); }}
            className="w-full py-2.5 px-3 rounded-lg border border-input bg-input text-body text-sm font-medium" />
        </div>
        <div className="col-span-1 sm:w-40">
          <label htmlFor="aud-hasta" className={LABEL}>Hasta</label>
          <input id="aud-hasta" type="date" value={filtroHasta} min={filtroDesde || undefined} max={hoyISO()} onChange={e => { setFiltroHasta(e.target.value); setPage(1); }}
            className="w-full py-2.5 px-3 rounded-lg border border-input bg-input text-body text-sm font-medium" />
        </div>
        {hayFiltros && (
          <button onClick={limpiar} className="col-span-2 sm:col-span-1 py-2.5 px-4 rounded-lg text-sm font-semibold text-accent-600 dark:text-accent-300 hover-surface cursor-pointer">
            Limpiar filtros
          </button>
        )}
      </div>

      {/* Tabla */}
      <div className="bg-card border border-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card bg-surface-alt">
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Fecha / Hora</th>
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Usuario</th>
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Acción</th>
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Sobre</th>
                <th className="text-left px-4 py-3 font-semibold text-muted uppercase tracking-wider text-xs">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableLoader colSpan={5} text="Cargando auditoría..." />
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-16 px-4">
                    <ScrollText className="w-12 h-12 text-secondary-300 mx-auto mb-3" />
                    <p className={`font-medium ${errorCarga ? 'text-danger-500' : 'text-muted'}`}>
                      {errorCarga || (hayFiltros ? 'No hay registros con esos filtros' : 'Todavía no hay registros de auditoría')}
                    </p>
                  </td>
                </tr>
              ) : (
                logs.map(log => {
                  const detalle = formatDetalle(log.detalle);
                  return (
                    <tr key={log.id} className="border-b border-card hover-row transition-colors align-top">
                      <td className="px-4 py-3 text-body text-sm whitespace-nowrap">
                        {fmtFechaDeTimestamp(log.creado_at)}
                        <span className="block text-xs text-muted">{fmtHoraDeTimestamp(log.creado_at)} hs</span>
                      </td>
                      <td className="px-4 py-3 font-medium text-heading whitespace-nowrap">
                        {log.usuario?.nombre || 'Sistema'}
                      </td>
                      <td className="px-4 py-3">{accionBadge(log.accion)}</td>
                      <td className="px-4 py-3 text-body whitespace-nowrap">
                        {ENTIDAD_LABEL[log.entidad] ?? log.entidad}
                        {log.entidad_id && <span className="text-xs text-muted ml-1">#{log.entidad_id}</span>}
                      </td>
                      <td className="px-4 py-3 text-sm text-muted max-w-md">
                        <span className="line-clamp-2" title={detalle}>{detalle}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {total > 0 && (
          <TablePagination
            currentPage={page}
            totalItems={total}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>
    </div>
  );
}
