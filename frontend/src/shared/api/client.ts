import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000, // 15 segundos — evita requests colgados
});

// Interceptor: agrega token de auth
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * El backend responde 401 cuando no hay sesión válida (token vencido o inválido,
 * usuario desactivado). useAuthStore registra acá cómo cerrar la sesión; así se
 * vuelve al login sin recargar la página a la fuerza.
 */
let onSesionExpirada: (() => void) | null = null;
export const setOnSesionExpirada = (handler: () => void) => { onSesionExpirada = handler; };

/**
 * El backend responde 403 con `codigo` cuando la cuenta tiene algo pendiente antes de poder
 * usar el sistema: elegir una contraseña nueva ("cambiar_password") o activar la verificación
 * en dos pasos ("activar_2fa"). Puede pasar con la sesión abierta (un administrador le puso
 * otra contraseña, o al rol se le empezó a exigir los dos pasos): useAuthStore registra acá
 * cómo volver a leer el usuario, y con eso aparece la pantalla que corresponde.
 */
const PENDIENTES = ['cambiar_password', 'activar_2fa'];
let onCuentaPendiente: (() => void) | null = null;
export const setOnCuentaPendiente = (handler: () => void) => { onCuentaPendiente = handler; };

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url: string = error.config?.url ?? '';
    // En el ingreso (contraseña o código) un 401 es "dato incorrecto", no una sesión vencida
    const esIngreso = url.includes('/auth/login') || url.includes('/auth/2fa/verificar');

    if (status === 401 && !esIngreso) {
      localStorage.removeItem('token');
      onSesionExpirada?.();
    }
    if (status === 403 && PENDIENTES.includes(error.response?.data?.codigo)) onCuentaPendiente?.();

    return Promise.reject(error);
  }
);

export default api;
