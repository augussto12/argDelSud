/** Tipos y lectura de la planilla de socios (lo que el navegador hace antes de mandar las filas). */

export interface Columna {
  /** El nombre con el que viaja la celda */
  clave: string;
  /** El título de la columna en la planilla */
  titulo: string;
  obligatoria: boolean;
  ejemplo: string;
}

export interface Plantilla {
  columnas: Columna[];
  /** Los nombres de actividad que se pueden escribir */
  actividades: string[];
  maximoDeFilas: number;
}

/** Una fila lista para mandar: su número en la planilla y cada celda por su clave. */
export type FilaParaEnviar = { fila: number } & Record<string, string | number | boolean | null>;

export interface FilaRevisada {
  fila: number;
  apellido: string;
  nombre: string;
  dni: string | null;
  estado: 'nuevo' | 'actualiza' | 'igual' | 'error';
  errores: string[];
  avisos: string[];
  cambios: string[];
}

export interface Resumen {
  filas: number;
  conError: number;
  nuevos: number;
  actualizan: number;
  iguales: number;
  sinDocumento: number;
  familiasNuevas: number;
  inscripciones: number;
  saldo: { socios: number; total: number };
}

/** Minúsculas, sin acentos, sin asteriscos ni signos: «Fecha de Nacimiento *» y «fecha de nacimiento» son lo mismo. */
const normalizar = (texto: string): string =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// Otras formas en que el club puede haber titulado cada columna en sus propias planillas
const OTROS_TITULOS: Record<string, string[]> = {
  apellido: ['apellidos'],
  nombre: ['nombres'],
  documento: ['dni', 'doc', 'nro documento', 'numero de documento', 'documento del socio', 'dni del socio'],
  nacimiento: ['nacimiento', 'fecha nacimiento', 'fecha nac', 'fecha de nac', 'fec nac'],
  actividad: ['actividades', 'grupo', 'categoria', 'disciplina'],
  responsable: ['tutor', 'madre padre', 'madre o padre', 'adulto responsable', 'nombre del responsable'],
  documento_responsable: ['dni del responsable', 'dni responsable', 'documento responsable', 'dni tutor', 'dni del tutor'],
  telefono_responsable: ['telefono', 'celular', 'tel', 'telefono responsable', 'telefono del tutor', 'whatsapp'],
  mail_responsable: ['mail', 'email', 'e mail', 'correo', 'correo electronico', 'mail responsable'],
  domicilio: ['direccion'],
  saldo_anterior: ['saldo', 'deuda', 'deuda anterior', 'debe'],
};

/**
 * Qué columna de la planilla es cada dato, según la fila de títulos. Devuelve, por posición,
 * la clave de la columna (o null si esa columna no se usa), y los títulos obligatorios que faltan.
 */
export function leerEncabezados(titulos: unknown[], columnas: Columna[]): { columnas: (string | null)[]; faltan: string[] } {
  const usadas = new Set<string>();
  const porPosicion = titulos.map((celda) => {
    const titulo = normalizar(String(celda ?? ''));
    if (!titulo) return null;
    const columna = columnas.find((c) => !usadas.has(c.clave)
      && (normalizar(c.titulo) === titulo || normalizar(c.clave) === titulo || (OTROS_TITULOS[c.clave] ?? []).includes(titulo)));
    if (!columna) return null;
    usadas.add(columna.clave);
    return columna.clave;
  });
  return { columnas: porPosicion, faltan: columnas.filter((c) => c.obligatoria && !usadas.has(c.clave)).map((c) => c.titulo) };
}

/** Una celda de Excel pasada a algo que se puede mandar: las fechas van como AAAA-MM-DD. */
export function celdaParaEnviar(valor: unknown): string | number | boolean | null {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString().slice(0, 10);
  if (typeof valor === 'number' || typeof valor === 'boolean') return valor;
  return String(valor).trim().slice(0, 500);
}
