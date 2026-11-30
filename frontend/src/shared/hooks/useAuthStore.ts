import { create } from 'zustand';
import type { User } from '../types';
import api, { setOnSesionExpirada } from '../api/client';
import { getErrorMessage } from '../utils/apiError';
import { tienePermiso } from '../navegacion';
import type { Permiso } from '../permisos';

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

/**
 * ¿El usuario actual tiene este permiso? Sirve para mostrar u ocultar botones.
 * Es comodidad: quien decide si algo se puede hacer es siempre el servidor.
 */
export const usePuede = (permiso: Permiso) => useAuthStore((s) => tienePermiso(s.user, permiso));

/**
 * ¿El usuario ve solo sus grupos (como un profesor)? Cambia los textos de las pantallas:
 * "Mis alumnos", "Pasar lista", "tus cursos".
 */
export const useEsProfesor = () => useAuthStore((s) => s.user?.alcance === 'asignados');
