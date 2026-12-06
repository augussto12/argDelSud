import { useState } from 'react';
import { Copy, Download, Check } from 'lucide-react';

/**
 * Los códigos de recuperación recién generados. Se muestran una sola vez: el servidor guarda
 * solo su huella, así que si la persona no los anota hay que generarlos de nuevo.
 */
export default function CodigosDeRecuperacion({ codigos }: { codigos: string[] }) {
  const [copiado, setCopiado] = useState(false);

  const texto = [
    'Argentinos del Sud - códigos de recuperación',
    'Cada código sirve una sola vez para entrar al sistema sin el teléfono.',
    '',
    ...codigos,
  ].join('\n');

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigos.join('\n'));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // Sin permiso para el portapapeles: quedan a la vista y está la descarga
    }
  };

  const descargar = () => {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = 'codigos-de-recuperacion.txt';
    enlace.click();
    URL.revokeObjectURL(url);
  };

  const BOTON = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-card text-body text-xs font-semibold hover-surface transition-colors cursor-pointer';

  return (
    <div>
      <p className="text-sm text-body">
        Si un día no tenés el teléfono, con uno de estos códigos entrás igual. <strong>Cada uno sirve una sola vez</strong> y
        no se vuelven a mostrar: guardalos ahora en un lugar seguro.
      </p>
      <ul className="grid grid-cols-2 gap-2 mt-4" aria-label="Códigos de recuperación">
        {codigos.map((c) => (
          <li key={c} className="rounded-lg bg-surface-alt border border-card px-3 py-2 text-center font-mono text-sm font-semibold text-heading tracking-wider select-all">
            {c}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 mt-3">
        <button type="button" onClick={copiar} className={BOTON}>
          {copiado ? <Check size={14} className="text-success-600" /> : <Copy size={14} />} {copiado ? 'Copiados' : 'Copiar'}
        </button>
        <button type="button" onClick={descargar} className={BOTON}>
          <Download size={14} /> Descargar
        </button>
      </div>
    </div>
  );
}
