import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileSpreadsheet, Upload, CircleCheck, CircleAlert, TriangleAlert } from 'lucide-react';
import api from '../../shared/api/client';
import Spinner from '../../shared/components/Spinner';
import { useToastStore } from '../../shared/hooks/useToastStore';
import { showConfirm } from '../../shared/hooks/useConfirmStore';
import { getErrorMessage } from '../../shared/utils/apiError';
import { fmtMoney } from '../../shared/utils/format';
import {
  celdaParaEnviar, leerEncabezados, type Columna, type FilaParaEnviar, type FilaRevisada, type Plantilla, type Resumen,
} from './planilla';

/**
 * Importar socios desde la planilla del club.
 *
 * El archivo se lee acá, en el navegador: al servidor viajan las filas, no el archivo.
 * Primero se muestra qué pasaría (vista previa) y recién con «Importar» se graba. Las filas
 * con errores se saltean: se corrigen en la planilla y se vuelve a subir, sin duplicar a nadie.
 */

const BTN_PRIMARIO = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all cursor-pointer text-sm disabled:opacity-50 disabled:cursor-default';
const BTN_SECUNDARIO = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-card bg-card text-body font-semibold hover-surface transition-colors cursor-pointer text-sm disabled:opacity-50';
const PASO = 'flex items-center justify-center w-7 h-7 rounded-full bg-accent-500 text-white text-sm font-bold shrink-0';

type Filtro = 'todas' | 'error' | 'aviso';

const ESTADO: Record<FilaRevisada['estado'], { texto: string; clase: string }> = {
  nuevo: { texto: 'Nuevo', clase: 'bg-success-100 text-success-700' },
  actualiza: { texto: 'Se actualiza', clase: 'bg-accent-100 text-accent-700' },
  igual: { texto: 'Sin cambios', clase: 'chip' },
  error: { texto: 'Con error', clase: 'bg-danger-100 text-danger-700' },
};

export default function ImportarPage() {
  const [plantilla, setPlantilla] = useState<Plantilla | null>(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [archivo, setArchivo] = useState('');
  const [filas, setFilas] = useState<FilaParaEnviar[] | null>(null);
  const [revision, setRevision] = useState<{ resumen: Resumen; filas: FilaRevisada[] } | null>(null);
  const [resultado, setResultado] = useState<{ resumen: Resumen; fallidas: number; cuotasGeneradas: number } | null>(null);
  const [errorArchivo, setErrorArchivo] = useState('');
  const [ocupado, setOcupado] = useState<'' | 'leyendo' | 'importando'>('');
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.get('/importacion/socios/plantilla')
      .then((r) => { setPlantilla(r.data.data); setErrorCarga(''); })
      .catch((err) => setErrorCarga(getErrorMessage(err, 'No se pudo preparar la importación')));
  }, []);

  useEffect(() => {
    document.title = 'Importar · Argentinos del Sud';
    return () => { document.title = 'Argentinos del Sud — Gestión'; };
  }, []);

  if (errorCarga) return <div className="bg-card border border-card rounded-xl p-4 text-sm text-danger-500 font-medium">{errorCarga}</div>;
  if (!plantilla) return <Spinner text="Preparando la importación..." />;

  /** La planilla modelo: los títulos, una fila de ejemplo y las actividades que se pueden nombrar. */
  const bajarModelo = async () => {
    try {
      const { default: writeExcelFile } = await import('write-excel-file/browser');
      const titulo = (c: Columna) => ({ value: c.obligatoria ? `${c.titulo} *` : c.titulo, fontWeight: 'bold' as const });
      const ejemplo = plantilla.columnas.map((c) => (c.clave === 'actividad' ? plantilla.actividades[0] ?? '' : c.ejemplo));
      await writeExcelFile([
        { sheet: 'Socios', data: [plantilla.columnas.map(titulo), ejemplo], columns: plantilla.columnas.map(() => ({ width: 26 })), stickyRowsCount: 1 },
        {
          sheet: 'Actividades',
          data: [[{ value: 'Actividades que se pueden escribir en la columna «Actividad»', fontWeight: 'bold' as const }], ...plantilla.actividades.map((a) => [a])],
          columns: [{ width: 60 }],
        },
        {
          sheet: 'Cómo completarla',
          data: [
            [{ value: 'Cómo completar la planilla', fontWeight: 'bold' as const }],
            ['Una fila por socio, en la hoja «Socios». La fila de ejemplo se borra.'],
            ['Las columnas con asterisco son obligatorias: apellido, nombre y fecha de nacimiento.'],
            ['El documento puede faltar: el socio se carga igual y queda marcado para completarlo.'],
            ['La fecha de nacimiento va como 15/03/2014.'],
            ['En «Actividad» va el nombre tal como figura en la hoja «Actividades». Si hace más de una, separalas con punto y coma.'],
            ['Los hermanos se juntan en una familia cuando tienen el mismo documento del responsable (o el mismo teléfono y apellido).'],
            ['«Saldo anterior» es lo que el socio debía al empezar a usar el sistema. Si no debía nada, queda vacío.'],
            ['Se puede subir la planilla más de una vez: reconoce a cada socio por su documento y no lo duplica.'],
            [`Hasta ${plantilla.maximoDeFilas} filas por planilla.`],
          ],
          columns: [{ width: 110 }],
        },
      ], { worker: false }).toFile('planilla-de-socios.xlsx');
    } catch {
      useToastStore.getState().error('No se pudo armar la planilla modelo');
    }
  };

  const leerArchivo = async (file: File) => {
    setOcupado('leyendo');
    setErrorArchivo(''); setRevision(null); setResultado(null); setFilas(null); setArchivo(file.name); setFiltro('todas');
    try {
      const { default: readExcelFile } = await import('read-excel-file/browser');
      const hojas = await readExcelFile(file, { worker: false });
      // La hoja «Socios» si existe; si no, la primera
      const hoja = hojas.find((h) => h.sheet.trim().toLowerCase() === 'socios') ?? hojas[0];
      const datos = hoja?.data ?? [];
      if (datos.length < 2) throw new Error('La planilla no tiene filas con datos.');

      const { columnas, faltan } = leerEncabezados(datos[0], plantilla.columnas);
      if (faltan.length > 0) throw new Error(`A la planilla le ${faltan.length === 1 ? 'falta la columna' : 'faltan las columnas'} ${faltan.map((f) => `«${f}»`).join(', ')}. Usá la planilla modelo.`);

      const leidas: FilaParaEnviar[] = [];
      datos.slice(1).forEach((fila, i) => {
        const objeto: FilaParaEnviar = { fila: i + 2 };
        columnas.forEach((clave, n) => { if (clave) objeto[clave] = celdaParaEnviar(fila[n]); });
        // Las filas en blanco no se mandan
        if (Object.entries(objeto).some(([k, v]) => k !== 'fila' && v !== null && v !== '')) leidas.push(objeto);
      });
      if (leidas.length === 0) throw new Error('La planilla no tiene filas con datos.');
      if (leidas.length > plantilla.maximoDeFilas) throw new Error(`La planilla tiene ${leidas.length} filas y el máximo es ${plantilla.maximoDeFilas}: partila en dos.`);

      const { data } = await api.post('/importacion/socios/revisar', { filas: leidas });
      setFilas(leidas);
      setRevision(data.data);
    } catch (err) {
      const deLaApi = (err as { response?: unknown }).response !== undefined;
      setErrorArchivo(deLaApi ? getErrorMessage(err, 'No se pudo revisar la planilla.') : (err as Error).message || 'No se pudo leer el archivo. Tiene que ser un Excel (.xlsx).');
    } finally {
      setOcupado('');
      if (entrada.current) entrada.current.value = '';
    }
  };

  const importar = async () => {
    if (!filas || !revision) return;
    const r = revision.resumen;
    const ok = await showConfirm({
      title: 'Importar la planilla',
      message: `Se van a cargar ${r.nuevos === 1 ? '1 socio nuevo' : `${r.nuevos} socios nuevos`} y actualizar ${r.actualizan}.${r.conError > 0 ? ` Las ${r.conError} filas con error no se importan.` : ''}`,
      confirmText: 'Importar',
    });
    if (!ok) return;
    setOcupado('importando');
    try {
      const { data } = await api.post('/importacion/socios/aplicar', { filas }, { timeout: 180000 });
      setResultado(data.data);
      setRevision({ resumen: data.data.resumen, filas: data.data.filas });
      setFiltro(data.data.resumen.conError > 0 ? 'error' : 'todas');
    } catch (err) {
      useToastStore.getState().error('No se pudo importar', getErrorMessage(err));
    } finally {
      setOcupado('');
    }
  };

  /** Las filas con error, en un Excel con lo que hay que corregir en cada una. */
  const bajarErrores = async () => {
    if (!revision || !filas) return;
    try {
      const { default: writeExcelFile } = await import('write-excel-file/browser');
      const original = new Map(filas.map((f) => [f.fila, f]));
      const conError = revision.filas.filter((f) => f.estado === 'error');
      const negrita = (value: string) => ({ value, fontWeight: 'bold' as const });
      await writeExcelFile([
        [...plantilla.columnas.map((c) => negrita(c.titulo)), negrita('Qué corregir'), negrita('Fila en la planilla original')],
        ...conError.map((f) => [
          ...plantilla.columnas.map((c) => { const v = original.get(f.fila)?.[c.clave]; return v === null || v === undefined ? '' : v; }),
          f.errores.join(' '), f.fila,
        ]),
      ], { sheet: 'Socios', columns: [...plantilla.columnas.map(() => ({ width: 24 })), { width: 80 }, { width: 14 }], stickyRowsCount: 1 }, { worker: false }).toFile('filas-para-corregir.xlsx');
    } catch {
      useToastStore.getState().error('No se pudo armar el archivo');
    }
  };

  const r = revision?.resumen;
  const conAviso = revision?.filas.filter((f) => f.estado !== 'error' && f.avisos.length > 0).length ?? 0;
  const visibles = (revision?.filas ?? []).filter((f) => filtro === 'todas' || (filtro === 'error' ? f.estado === 'error' : f.estado !== 'error' && f.avisos.length > 0));
  const hayParaImportar = Boolean(r && r.nuevos + r.actualizan > 0);

  return (
    <div className="animate-fadeIn space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-heading">Importar socios</h1>
        <p className="text-muted text-sm mt-0.5">Cargá de una vez los socios, sus familias, las inscripciones y lo que debía cada uno, desde una planilla de Excel</p>
      </div>

      {/* Paso 1 y 2 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-card border border-card rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-center gap-3"><span className={PASO}>1</span><h2 className="font-bold text-heading">Bajá la planilla modelo</h2></div>
          <p className="text-sm text-muted">Trae las columnas listas, una fila de ejemplo y la lista de actividades que se pueden nombrar. Copiá ahí los datos que hoy tienen en sus planillas.</p>
          <button type="button" onClick={bajarModelo} className={`${BTN_SECUNDARIO} mt-auto self-start`}><Download size={16} /> Planilla modelo</button>
        </section>
        <section className="bg-card border border-card rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-center gap-3"><span className={PASO}>2</span><h2 className="font-bold text-heading">Subí la planilla completa</h2></div>
          <p className="text-sm text-muted">Primero se muestra qué va a pasar, sin grabar nada. Se puede subir más de una vez: no duplica a nadie.</p>
          <input ref={entrada} id="importar-archivo" type="file" accept=".xlsx" className="sr-only" disabled={ocupado !== ''}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) leerArchivo(f); }} />
          <label htmlFor="importar-archivo" className={`${BTN_PRIMARIO} mt-auto self-start ${ocupado ? 'opacity-50 pointer-events-none' : ''}`}>
            <Upload size={16} /> {ocupado === 'leyendo' ? 'Leyendo…' : archivo ? 'Subir otra planilla' : 'Elegir el archivo'}
          </label>
        </section>
      </div>

      {errorArchivo && (
        <div role="alert" className="bg-card border border-danger-400/60 rounded-xl p-4 text-sm text-danger-600 font-medium flex items-start gap-2">
          <CircleAlert size={18} className="shrink-0 mt-0.5" /> <span>{archivo ? `${archivo}: ` : ''}{errorArchivo}</span>
        </div>
      )}

      {resultado && r && (
        <div role="status" className="bg-card border border-success-500/60 rounded-xl p-5 flex items-start gap-3">
          <CircleCheck size={22} className="text-success-600 shrink-0 mt-0.5" />
          <div className="text-sm text-body">
            <p className="font-bold text-heading text-base">Importación terminada</p>
            <p className="mt-1">
              {r.nuevos === 1 ? 'Se cargó 1 socio nuevo' : `Se cargaron ${r.nuevos} socios nuevos`}
              {r.familiasNuevas > 0 ? ` en ${r.familiasNuevas === 1 ? '1 familia nueva' : `${r.familiasNuevas} familias nuevas`}` : ''}
              {r.actualizan > 0 ? ` y se ${r.actualizan === 1 ? 'actualizó 1' : `actualizaron ${r.actualizan}`}` : ''}.
              {resultado.cuotasGeneradas > 0 ? ` Se generaron ${resultado.cuotasGeneradas} cuotas de este mes.` : ''}
            </p>
            {(r.conError > 0 || resultado.fallidas > 0) && (
              <p className="mt-1 text-warning-700 dark:text-warning-300 font-medium">
                Quedaron {r.conError} filas sin importar. Bajalas, corregilas y volvé a subirlas.
              </p>
            )}
            <p className="mt-2"><Link to="/familias" className="font-semibold text-accent-500 hover:underline">Ver las familias</Link> · <Link to="/alumnos" className="font-semibold text-accent-500 hover:underline">Ver los socios</Link></p>
          </div>
        </div>
      )}

      {revision && r && (
        <section className="space-y-4" aria-labelledby="titulo-revision">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {!resultado && <span className={PASO}>3</span>}
              <h2 id="titulo-revision" className="font-bold text-heading">{resultado ? 'Detalle de la planilla' : 'Revisá y confirmá'}</h2>
              <span className="text-sm text-muted inline-flex items-center gap-1.5"><FileSpreadsheet size={15} /> {archivo} · {r.filas} filas</span>
            </div>
            {!resultado && (
              <button type="button" onClick={importar} disabled={!hayParaImportar || ocupado !== ''} className={BTN_PRIMARIO}>
                {ocupado === 'importando' ? 'Importando…' : hayParaImportar ? `Importar ${r.nuevos + r.actualizan} ${r.nuevos + r.actualizan === 1 ? 'socio' : 'socios'}` : 'No hay nada para importar'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {([
              ['Socios nuevos', r.nuevos, 'text-success-600', r.sinDocumento > 0 ? `${r.sinDocumento} sin documento` : ''],
              ['Se actualizan', r.actualizan, 'text-accent-600', ''],
              ['Sin cambios', r.iguales, 'text-heading', ''],
              ['Con error', r.conError, r.conError > 0 ? 'text-danger-500' : 'text-heading', r.conError > 0 ? 'no se importan' : ''],
            ] as const).map(([titulo, valor, clase, detalle]) => (
              <div key={titulo} className="bg-card border border-card rounded-xl p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">{titulo}</p>
                <p className={`text-2xl font-bold tabular-nums mt-1 ${clase}`}>{valor}</p>
                {detalle && <p className="text-xs text-muted mt-0.5">{detalle}</p>}
              </div>
            ))}
          </div>
          <p className="text-sm text-body">
            {r.familiasNuevas === 1 ? '1 familia nueva' : `${r.familiasNuevas} familias nuevas`}
            {' · '}{r.inscripciones === 1 ? '1 inscripción' : `${r.inscripciones} inscripciones`}
            {r.saldo.socios > 0 && <> · saldo anterior de {r.saldo.socios === 1 ? '1 socio' : `${r.saldo.socios} socios`}: <strong>{fmtMoney(r.saldo.total)}</strong></>}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {([['todas', `Todas (${r.filas})`], ['error', `Con error (${r.conError})`], ['aviso', `Con avisos (${conAviso})`]] as const).map(([clave, texto]) => (
              <button key={clave} type="button" onClick={() => setFiltro(clave)} aria-pressed={filtro === clave}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${filtro === clave ? 'bg-accent-500 border-accent-500 text-white' : 'border-card bg-card text-body hover-surface'}`}>
                {texto}
              </button>
            ))}
            {r.conError > 0 && (
              <button type="button" onClick={bajarErrores} className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-500 hover:underline cursor-pointer ml-auto">
                <Download size={14} /> Bajar las filas con error para corregirlas
              </button>
            )}
          </div>

          <div className="bg-card border border-card rounded-xl overflow-hidden">
            {visibles.length === 0 ? (
              <p className="p-6 text-sm text-muted text-center">No hay filas para mostrar.</p>
            ) : visibles.slice(0, 300).map((f) => (
              <div key={f.fila} className="px-4 py-3 border-b border-card last:border-b-0 flex flex-wrap items-start gap-x-4 gap-y-1.5">
                <span className="text-xs text-muted tabular-nums w-16 shrink-0 pt-0.5">Fila {f.fila}</span>
                <div className="min-w-[180px] w-56 shrink-0">
                  <p className="font-semibold text-heading text-sm">{[f.apellido, f.nombre].filter(Boolean).join(', ') || 'Sin nombre'}</p>
                  <p className="text-xs text-muted">{f.dni ? `DNI ${f.dni}` : 'Sin documento'}</p>
                </div>
                <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 ${ESTADO[f.estado].clase}`}>{ESTADO[f.estado].texto}</span>
                <div className="flex-1 min-w-[220px] text-sm space-y-0.5">
                  {f.errores.map((e) => <p key={e} className="text-danger-600 flex items-start gap-1.5"><CircleAlert size={14} className="shrink-0 mt-0.5" /> {e}</p>)}
                  {f.estado !== 'error' && f.avisos.map((a) => <p key={a} className="text-warning-700 dark:text-warning-300 flex items-start gap-1.5"><TriangleAlert size={14} className="shrink-0 mt-0.5" /> {a}</p>)}
                  {f.cambios.map((c) => <p key={c} className="text-muted">{c}</p>)}
                </div>
              </div>
            ))}
            {visibles.length > 300 && <p className="px-4 py-3 text-xs text-muted border-t border-card">Se muestran las primeras 300 filas de {visibles.length}.</p>}
          </div>
        </section>
      )}
    </div>
  );
}
