interface ApiErrorShape {
  code?: string;
  response?: {
    status?: number;
    data?: { message?: string; errors?: { campo: string; mensaje: string }[] };
  };
}

/** Mensaje entendible para el usuario a partir de un error de axios. */
export function getErrorMessage(err: unknown, fallback = 'Ocurrió un error. Intentá de nuevo.'): string {
  const e = err as ApiErrorShape;

  if (!e?.response) {
    if (e?.code === 'ECONNABORTED') return 'El servidor tardó demasiado en responder. Intentá de nuevo.';
    return 'No se pudo conectar con el servidor. Revisá tu conexión.';
  }

  const { status, data } = e.response;
  if (data?.message) return data.message;
  if (status === 403) return 'No tenés permisos para realizar esta acción.';
  if (status === 429) return 'Demasiadas peticiones. Esperá unos minutos e intentá de nuevo.';
  return fallback;
}

/** Errores de validación por campo que devuelve el backend ({ campo, mensaje }). */
export function getFieldErrors(err: unknown): Record<string, string> | null {
  const errors = (err as ApiErrorShape)?.response?.data?.errors;
  if (!errors?.length) return null;
  const map: Record<string, string> = {};
  for (const e of errors) {
    // "dias.0.hora_fin" → también se expone como "dias" para mostrarlo junto al bloque
    const raiz = e.campo.split('.')[0];
    if (!map[e.campo]) map[e.campo] = e.mensaje;
    if (raiz && !map[raiz]) map[raiz] = e.mensaje;
  }
  return map;
}
