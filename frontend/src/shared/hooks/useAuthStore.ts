import { create } from 'zustand';
import type { User } from '../types';
import api, { setOnSesionExpirada } from '../api/client';
import { getErrorMessage } from '../utils/apiError';

/**
 * Estado de la sesión:
 *  - 'verificando': hay token guardado y todavía no sabemos si sirve (recarga de página).
 *  - 'lista':       ya se resolvió (con o sin usuario).
 *  - 'sin-conexion': hay token pero el servidor no respondió; NO se cierra la sesión.
 */
type EstadoSesion = 'verificando' | 'lista' | 'sin-conexion';

interface AuthState {
  user: User | null;
  token: string | null;
  estado: EstadoSesion;
  isLoading: boolean;
  error: string | null;
  /** Aviso para mostrar en el login (ej: "tu sesión venció"). */
  aviso: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  checkAuth: () => Promise<void>;
}

const tokenInicial = localStorage.getItem('token');

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: tokenInicial,
  estado: tokenInicial ? 'verificando' : 'lista',
  isLoading: false,
  error: null,
  aviso: null,

  login: async (email, password) => {
    set({ isLoading: true, error: null, aviso: null });

    try {
      const res = await api.post('/auth/login', { email: email.trim(), password });
      const { token, user } = res.data;
      localStorage.setItem('token', token);
      set({ user, token, estado: 'lista', isLoading: false });
    } catch (err) {
      set({ error: getErrorMessage(err, 'Error al iniciar sesión'), isLoading: false });
    }
  },

  logout: () => {
    localStorage.removeItem('token');
    set({ user: null, token: null, estado: 'lista', error: null, aviso: null });
  },

  checkAuth: async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      set({ user: null, token: null, estado: 'lista' });
      return;
    }

    set({ estado: 'verificando' });
    try {
      const res = await api.get('/auth/me');
      set({ user: res.data.user, token, estado: 'lista' });
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 401) {
        // El interceptor ya limpió el token y disparó el cierre de sesión
        return;
      }
      // Servidor caído, sin internet o rate limit: la sesión sigue siendo válida,
      // solo que ahora no se pudo verificar. Antes esto deslogueaba al usuario.
      if (get().token) set({ estado: 'sin-conexion' });
    }
  },
}));

// Cualquier 401 de la API (token vencido, usuario desactivado) cierra la sesión y avisa en el login
setOnSesionExpirada(() => {
  // Cuando vence el token suelen fallar varias peticiones a la vez: solo la primera cierra
  // la sesión (las siguientes no deben pisar el aviso).
  if (!useAuthStore.getState().token) return;
  useAuthStore.setState({
    user: null,
    token: null,
    estado: 'lista',
    aviso: 'Tu sesión venció. Volvé a iniciar sesión.',
  });
});

/** Roles con acceso a administración (alta/baja/edición, tesorería, métricas). */
export const ROLES_ADMIN = ['superadmin', 'admin'];

/** Personal del club. El rol "socio" queda afuera: solo usa el portal. */
export const ROLES_STAFF = ['superadmin', 'admin', 'profesor'];

/** Usuarios del portal del socio (familias). */
export const ROL_SOCIO = 'socio';

/** Un usuario con este rol ES un profesor: ve solo sus cursos y sus alumnos. */
export const ROL_PROFESOR = 'profesor';

/** ¿El usuario actual puede crear/editar/desactivar registros? (un profesor solo consulta y pasa lista) */
export const useEsAdmin = () => useAuthStore((s) => Boolean(s.user && ROLES_ADMIN.includes(s.user.rol)));

export const useEsProfesor = () => useAuthStore((s) => s.user?.rol === ROL_PROFESOR);

/** Pantalla inicial según el rol: admin al Dashboard, profesor a sus cursos, socio a su portal. */
export const homeDelRol = (rol?: string) => {
  if (rol === ROL_SOCIO) return '/portal';
  if (rol === ROL_PROFESOR) return '/mis-cursos';
  return rol && ROLES_ADMIN.includes(rol) ? '/' : '/asistencia';
};
