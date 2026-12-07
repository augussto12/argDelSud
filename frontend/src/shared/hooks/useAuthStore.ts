import { create } from 'zustand';
import type { User } from '../types';
import api, { setOnSesionExpirada, setOnCuentaPendiente } from '../api/client';
import { useToastStore } from './useToastStore';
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
  /**
   * Con verificación en dos pasos, la contraseña sola no abre la sesión: el servidor entrega
   * este "desafío", que se manda de vuelta junto con el código de la app. Vence a los 5 minutos.
   */
  desafio: string | null;
  login: (email: string, password: string) => Promise<void>;
  /** Segundo paso del ingreso: el código de la app o uno de recuperación. */
  verificarCodigo: (codigo: string) => Promise<void>;
  /** Vuelve del segundo paso a la pantalla de email y contraseña. */
  cancelarDosPasos: () => void;
  /** Actualiza los datos del usuario; al cambiar la contraseña llega además una sesión nueva. */
  actualizarSesion: (user: User, token?: string) => void;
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
  desafio: null,

  login: async (email, password) => {
    set({ isLoading: true, error: null, aviso: null });

    try {
      const res = await api.post('/auth/login', { email: email.trim(), password });
      if (res.data.requiere2fa) {
        // Falta el código de la app: todavía no hay sesión
        set({ desafio: res.data.desafio, isLoading: false });
        return;
      }
      const { token, user } = res.data;
      localStorage.setItem('token', token);
      set({ user, token, estado: 'lista', isLoading: false });
    } catch (err) {
      set({ error: getErrorMessage(err, 'Error al iniciar sesión'), isLoading: false });
    }
  },

  verificarCodigo: async (codigo) => {
    set({ isLoading: true, error: null, aviso: null });

    try {
      const res = await api.post('/auth/2fa/verificar', { desafio: get().desafio, codigo: codigo.trim() });
      const { token, user, codigosRestantes } = res.data;
      localStorage.setItem('token', token);
      set({ user, token, estado: 'lista', isLoading: false, desafio: null });
      if (typeof codigosRestantes === 'number') {
        useToastStore.getState().addToast({
          type: 'warning', duration: 12000,
          title: 'Entraste con un código de recuperación',
          message: codigosRestantes === 0
            ? 'Era el último. Generá códigos nuevos desde "Mi cuenta".'
            : `Ese código ya no sirve. Te ${codigosRestantes === 1 ? 'queda 1' : `quedan ${codigosRestantes}`}: podés generar nuevos desde "Mi cuenta".`,
        });
      }
    } catch (err) {
      const motivo = (err as { response?: { data?: { codigo?: string } } }).response?.data?.codigo;
      // Si pasó demasiado tiempo o la cuenta se bloqueó, hay que empezar de nuevo con la contraseña
      const hayQueVolver = motivo === 'desafio_vencido' || motivo === 'cuenta_bloqueada';
      set({ error: getErrorMessage(err, 'No se pudo verificar el código'), isLoading: false, ...(hayQueVolver ? { desafio: null } : {}) });
    }
  },

  cancelarDosPasos: () => set({ desafio: null, error: null }),

  actualizarSesion: (user, token) => {
    if (token) localStorage.setItem('token', token);
    set({ user, ...(token ? { token } : {}) });
  },

  logout: () => {
    // Se le avisa al servidor: así el acceso deja de valer aunque alguien lo haya copiado.
    // El encabezado va a mano porque el token se borra antes de que salga el pedido.
    const token = localStorage.getItem('token');
    if (token) api.post('/auth/logout', {}, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    localStorage.removeItem('token');
    set({ user: null, token: null, estado: 'lista', error: null, aviso: null, desafio: null });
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

// La cuenta quedó con algo pendiente (contraseña nueva o dos pasos) con la sesión abierta:
// se vuelve a leer el usuario y la ruta protegida muestra la pantalla que corresponde.
let leyendoPendiente = false;
setOnCuentaPendiente(() => {
  const { user } = useAuthStore.getState();
  if (leyendoPendiente || !user || user.debeCambiarPassword || user.debeActivar2fa) return;
  leyendoPendiente = true;
  api.get('/auth/me')
    .then((res) => useAuthStore.setState({ user: res.data.user }))
    .catch(() => {})
    .finally(() => { leyendoPendiente = false; });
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
