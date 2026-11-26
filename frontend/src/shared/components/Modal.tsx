import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useConfirmStore } from '../hooks/useConfirmStore';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}

export default function Modal({ open, onClose, title, children, maxWidth = 'max-w-lg' }: ModalProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  // Siempre la última versión de onClose, sin re-suscribir el listener en cada render
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  // Cerrar con Escape + bloquear el scroll de la página de fondo
  useEffect(() => {
    if (!open) return;
    const handleEscape = (e: KeyboardEvent) => {
      // Si hay una confirmación abierta encima, Escape cierra solo esa
      if (e.key === 'Escape' && !useConfirmStore.getState().isOpen) onCloseRef.current();
    };
    document.addEventListener('keydown', handleEscape);
    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = overflowPrevio;
    };
  }, [open]);

  // Auto-focus al abrir: el primer campo del formulario (no el botón de cerrar,
  // que antes recibía el foco y un Enter cerraba el modal sin querer)
  useEffect(() => {
    if (!open || !contentRef.current) return;
    const campo = contentRef.current.querySelector<HTMLElement>(
      'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
    );
    (campo ?? contentRef.current).focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-fadeIn" onClick={onClose} />
      <div ref={contentRef} tabIndex={-1}
        className={`relative bg-card shadow-2xl w-full ${maxWidth} p-5 sm:p-8 animate-slideUp border border-card rounded-t-2xl sm:rounded-2xl max-h-[92dvh] overflow-y-auto outline-none`}>
        <div className="flex items-start justify-between gap-4 mb-6">
          <h3 className="text-xl font-bold text-heading leading-tight">{title}</h3>
          <button onClick={onClose} className="p-1.5 -mr-1.5 rounded-lg text-secondary-400 hover:text-secondary-500 hover-surface transition-colors cursor-pointer shrink-0" aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
