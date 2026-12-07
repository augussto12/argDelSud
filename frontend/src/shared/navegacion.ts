import {
  LayoutDashboard, Users, GraduationCap, Building2, ClipboardCheck, DollarSign, Award,
  Shield, ScrollText, BarChart3, Smartphone, BookOpen, KeyRound, Wallet, Home, Tag, HandCoins, FileSpreadsheet, DatabaseBackup,
} from 'lucide-react';
import type { User } from './types';
import type { Alcance, Permiso } from './permisos';

/** Usuarios del portal del socio (familias): no usan el menú, tienen su propia pantalla. */
export const ROL_SOCIO = 'socio';

/**
 * Las secciones del sistema y qué hace falta para entrar a cada una.
 * Es la única lista: la usan el menú, las rutas y el cálculo de la pantalla inicial.
 */
export interface Seccion {
  to: string;
  label: string;
  /** Cómo se llama para quien ve solo sus grupos (un profesor). */
  labelAsignado?: string;
  icon: typeof LayoutDashboard;
  /** Alcanza con tener uno de estos permisos. */
  permisos: Permiso[];
  /** Si está definido, la sección es solo para quien tiene ese alcance. */
  alcance?: Alcance;
}

export const SECCIONES: Seccion[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, permisos: ['tablero.ver'] },
  // Quien ve solo sus grupos trabaja desde "Mis cursos"; quien ve todo el club, desde "Actividades"
  { to: '/mis-cursos', label: 'Mis cursos', icon: BookOpen, permisos: ['actividades.ver'], alcance: 'asignados' },
  { to: '/alumnos', label: 'Alumnos', labelAsignado: 'Mis alumnos', icon: Users, permisos: ['socios.ver'] },
  // La familia es el grupo que se cobra junto: responsables, socios y cuenta. No es para quien ve solo sus grupos.
  { to: '/familias', label: 'Familias', icon: Home, permisos: ['socios.ver'], alcance: 'todo' },
  { to: '/profesores', label: 'Profesores', icon: GraduationCap, permisos: ['personal.ver'] },
  // Los grupos, ordenados por disciplina y nivel (la ruta se sigue llamando /talleres)
  { to: '/talleres', label: 'Actividades', icon: Building2, permisos: ['actividades.ver'], alcance: 'todo' },
  { to: '/asistencia', label: 'Asistencia', labelAsignado: 'Pasar lista', icon: ClipboardCheck, permisos: ['asistencia.ver'] },
  // Cobrar: se busca la familia, se confirma lo que debe y sale el recibo. Es la pantalla del día a día.
  { to: '/cobrar', label: 'Cobrar', icon: HandCoins, permisos: ['cuotas.cobrar'], alcance: 'todo' },
  // Cuotas: lo que cada alumno debe y paga. Tesorería: la plata real del club, por cuenta y por caja.
  { to: '/cuotas', label: 'Cuotas', icon: DollarSign, permisos: ['cuotas.ver'] },
  // Cuánto se cobra (cuota social y cada actividad) y qué se descuenta, a quién y hasta cuándo
  { to: '/precios', label: 'Precios', icon: Tag, permisos: ['cuotas.ver'] },
  { to: '/descuentos', label: 'Descuentos y becas', icon: Award, permisos: ['descuentos.ver'] },
  { to: '/tesoreria', label: 'Tesorería', icon: Wallet, permisos: ['tesoreria.ver'] },
  { to: '/metricas', label: 'Métricas', icon: BarChart3, permisos: ['metricas.ver'] },
  { to: '/portal-admin', label: 'Portal del Socio', icon: Smartphone, permisos: ['novedades.publicar', 'portal.accesos'] },
  // La carga inicial de socios, familias e inscripciones desde la planilla del club
  { to: '/importar', label: 'Importar', icon: FileSpreadsheet, permisos: ['socios.importar'], alcance: 'todo' },
  { to: '/datos', label: 'Descargar datos', icon: DatabaseBackup, permisos: ['datos.exportar'], alcance: 'todo' },
  { to: '/auditoria', label: 'Auditoría', icon: ScrollText, permisos: ['auditoria.ver'] },
  { to: '/usuarios', label: 'Usuarios', icon: Shield, permisos: ['usuarios.ver'] },
  { to: '/roles', label: 'Roles y permisos', icon: KeyRound, permisos: ['roles.gestionar'] },
];

export const tienePermiso = (user: User | null | undefined, permiso: Permiso): boolean =>
  Boolean(user?.permisos?.includes(permiso));

export function puedeEntrar(user: User | null | undefined, seccion: Seccion): boolean {
  if (!user) return false;
  if (seccion.alcance && seccion.alcance !== user.alcance) return false;
  return seccion.permisos.some((p) => tienePermiso(user, p));
}

/** Las secciones que le aparecen en el menú a este usuario, con el nombre que le corresponde. */
export function seccionesDe(user: User | null | undefined): Seccion[] {
  return SECCIONES
    .filter((s) => puedeEntrar(user, s))
    .map((s) => (user?.alcance === 'asignados' && s.labelAsignado ? { ...s, label: s.labelAsignado } : s));
}

/** Ruta que se muestra cuando el usuario no puede entrar a ninguna sección. */
export const RUTA_SIN_ACCESO = '/sin-acceso';

/** Secciones de trabajo diario: si el usuario puede entrar a alguna, arranca ahí (en este orden). */
const INICIO_PREFERIDO = ['/', '/mis-cursos', '/tesoreria', '/cobrar', '/cuotas', '/asistencia'];

/**
 * Pantalla inicial: el portal para las familias y, para el resto, su sección de trabajo
 * (tablero, mis cursos, tesorería, cuotas, asistencia) o, si no tiene ninguna de esas, la primera
 * del menú a la que puede entrar.
 */
export function homeDeUsuario(user: User | null | undefined): string {
  if (user?.rol === ROL_SOCIO) return '/portal';
  const disponibles = seccionesDe(user).map((s) => s.to);
  return INICIO_PREFERIDO.find((ruta) => disponibles.includes(ruta)) ?? disponibles[0] ?? RUTA_SIN_ACCESO;
}
