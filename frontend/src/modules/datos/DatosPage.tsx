import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, CircleCheck } from 'lucide-react';
import api from '../../shared/api/client';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { hoyISO } from '../../shared/utils/format';

type Celda = string | number | null;
interface Hoja { nombre: string; columnas: string[]; filas: Celda[][] }

const QUE_TRAE = [
  ['Socios, familias y responsables', 'El padrón completo, con los datos de contacto. También los dados de baja.'],
  ['Actividades, inscripciones y asistencia', 'Los grupos con sus horarios, quién está en cada uno y la asistencia tomada.'],
  ['Cuotas, recibos y pagos', 'Cada cuota con su descuento y su estado, y cada recibo, también los anulados.'],
  ['Tesorería', 'Todos los movimientos, las cuentas, las cajas y lo que hay para pagar.'],
  ['Precios, descuentos y becas', 'Los precios con su vigencia y los descuentos asignados.'],
  ['Profesores y usuarios', 'Sin contraseñas ni nada que sirva para entrar al sistema.'],
];

/**
 * Descargar todos los datos del club en una planilla.
 *
 * Los datos son del club: los puede bajar completos cuando quiera, sin pedírselos a nadie.
 * La planilla se arma en el navegador con lo que manda el servidor, y cada descarga queda
 * registrada en la auditoría.
 */
export default function DatosPage() {
  const [bajando, setBajando] = useState(false);
  const [ultima, setUltima] = useState<{ archivo: string; hojas: { nombre: string; filas: number }[] } | null>(null);

  useEffect(() => {
    document.title = 'Descargar datos — Argentinos del Sud';
    return () => { document.title = 'Argentinos del Sud — Gestión'; };
  }, []);

  const descargar = async () => {
    if (bajando) return;
    setBajando(true);
    try {
      const { data } = await api.get('/datos/exportar');
      const hojas: Hoja[] = data.data.hojas;
      const { default: writeExcelFile } = await import('write-excel-file/browser');
      const archivo = `datos-del-club-${hoyISO()}.xlsx`;
      await writeExcelFile(hojas.map((h) => ({
        sheet: h.nombre,
        data: [
          h.columnas.map((c) => ({ value: c, fontWeight: 'bold' as const })),
          ...h.filas.map((fila) => fila.map((celda) => (celda === null ? null : typeof celda === 'number' ? { value: celda, type: Number } : { value: celda }))),
        ],
        columns: h.columnas.map(() => ({ width: 22 })),
        stickyRowsCount: 1,
      })), { worker: false }).toFile(archivo);
      setUltima({ archivo, hojas: hojas.map((h) => ({ nombre: h.nombre, filas: h.filas.length })) });
    } catch (err) {
      useToastStore.getState().error('No se pudieron descargar los datos', getErrorMessage(err, 'Probá de nuevo.'));
    } finally { setBajando(false); }
  };

  return (
    <div className="animate-fadeIn space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-heading">Descargar datos</h1>
        <p className="text-muted text-sm mt-0.5">Todos los datos del club en una planilla de Excel, para guardarlos o llevarlos a otro lado</p>
      </div>

      <div className="bg-card border border-card rounded-xl p-5">
        <div className="flex items-start gap-3">
          <FileSpreadsheet className="w-6 h-6 text-accent-500 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold text-heading">Una planilla con una hoja por tema</p>
            <p className="text-sm text-muted mt-0.5">Trae todo lo cargado hasta este momento. Nada se borra del sistema al descargarlo.</p>
          </div>
        </div>
        <ul className="mt-4 border-t border-card">
          {QUE_TRAE.map(([titulo, detalle]) => (
            <li key={titulo} className="py-2.5 border-b border-card">
              <p className="text-sm font-semibold text-heading">{titulo}</p>
              <p className="text-xs text-muted">{detalle}</p>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-3">
          <button onClick={descargar} disabled={bajando}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50">
            <Download className="w-4 h-4" /> {bajando ? 'Preparando la planilla...' : 'Descargar todo en Excel'}
          </button>
          <p className="text-xs text-muted">Tiene datos personales de los socios: guardala en un lugar seguro. Queda registrado quién la descargó y cuándo.</p>
        </div>
      </div>

      {ultima && (
        <div className="bg-card border border-card rounded-xl p-5">
          <div className="flex items-center gap-2.5">
            <CircleCheck className="w-5 h-5 text-success-500 shrink-0" />
            <p className="text-sm font-semibold text-heading">Se descargó {ultima.archivo}</p>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {ultima.hojas.map((h) => (
              <div key={h.nombre} className="flex items-center justify-between gap-3 py-1.5 border-b border-card text-sm">
                <span className="text-body">{h.nombre}</span>
                <span className="text-muted tabular-nums">{h.filas.toLocaleString('es-AR')} {h.filas === 1 ? 'fila' : 'filas'}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
