/**
 * Claves de los permisos del sistema.
 *
 * Es un espejo del catálogo del backend (backend/src/shared/permisos/catalogo.ts), que es
 * el que manda. Acá solo sirven para tipar: mostrar u ocultar un botón es comodidad para
 * el usuario; quien decide si algo se puede hacer es siempre el servidor.
 *
 * La suite backend/scripts/api-check.mjs verifica que esta lista y el catálogo coincidan.
 */
export const PERMISOS = [
  'socios.ver', 'socios.gestionar', 'socios.importar',
  'actividades.ver', 'actividades.gestionar', 'actividades.inscribir',
  'personal.ver', 'personal.gestionar',
  'asistencia.ver', 'asistencia.tomar',
  'cuotas.ver', 'cuotas.cobrar', 'cuotas.anular_cobro', 'cuotas.ajustar', 'cuotas.configurar',
  'descuentos.ver', 'descuentos.asignar',
  'tesoreria.ver', 'tesoreria.cargar', 'tesoreria.anular', 'tesoreria.cuentas', 'tesoreria.exportar', 'tesoreria.verificar', 'tesoreria.cierres',
  'novedades.publicar', 'portal.accesos',
  'tablero.ver',
  'metricas.ver',
  'usuarios.ver', 'usuarios.gestionar', 'roles.gestionar',
  'datos.exportar',
  'auditoria.ver',
] as const;

export type Permiso = (typeof PERMISOS)[number];

/** "todo" = ve todo el club · "asignados" = ve solo sus talleres y sus alumnos. */
export type Alcance = 'todo' | 'asignados';
