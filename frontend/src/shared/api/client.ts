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

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const isLoginRequest = error.config?.url?.includes('/auth/login');

    if (status === 401 && !isLoginRequest) {
      localStorage.removeItem('token');
      onSesionExpirada?.();
    }

    return Promise.reject(error);
  }
);

export default api;
