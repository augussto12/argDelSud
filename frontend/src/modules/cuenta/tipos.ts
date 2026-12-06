/** El mínimo de una contraseña nueva. Quien lo decide es el servidor (shared/seguridad/password.ts). */
export const LARGO_MINIMO = 10;

export const INPUT = 'w-full py-2.5 px-3 rounded-lg border bg-input text-body text-sm font-medium';
export const LABEL = 'block text-xs font-bold text-muted uppercase tracking-wider mb-1.5';

/** Lo que devuelve GET /auth/cuenta. */
export interface MiCuenta {
  nombre: string;
  email: string;
  dosPasos: boolean;
  /** El rol los exige: no se pueden desactivar */
  dosPasosObligatorios: boolean;
  /** Cuántos códigos de recuperación le quedan sin usar */
  codigosDeRecuperacion: number;
  passwordCambiadaAt: string | null;
}
