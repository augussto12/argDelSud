import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useUIStore } from '../../hooks/useUIStore';
import { useAuthStore } from '../../hooks/useAuthStore';
import { Menu, Moon, Sun, ChevronRight } from 'lucide-react';
import { SECCIONES, seccionesDe } from '../../navegacion';

export default function Header() {
  const { toggleMobileSidebar, theme, toggleTheme } = useUIStore();
  const { user } = useAuthStore();
  const location = useLocation();

  // El nombre de la sección sale de la misma lista que arma el menú (shared/navegacion.ts)
  const esEsta = (s: { to: string }) => s.to === location.pathname;
  const currentLabel = location.pathname === '/mi-cuenta' ? 'Mi cuenta'
    : (seccionesDe(user).find(esEsta) ?? SECCIONES.find(esEsta))?.label ?? 'Página';

  // Título de la pestaña según la sección
  useEffect(() => {
    document.title = `${currentLabel} · Argentinos del Sud`;
    return () => { document.title = 'Argentinos del Sud — Gestión'; };
  }, [currentLabel]);

  return (
    <header className="sticky top-0 z-20 h-16 bg-card border-b border-card flex items-center justify-between px-4 lg:px-6 shrink-0">
      {/* Left: hamburger (mobile only) + breadcrumb */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <button onClick={toggleMobileSidebar} aria-label="Abrir menú"
          className="lg:hidden p-2 -ml-2 rounded-lg text-secondary-400 hover:text-secondary-500 hover-surface transition-colors cursor-pointer shrink-0">
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-1.5 min-w-0">
          <ChevronRight size={14} className="text-secondary-300 shrink-0 hidden sm:block" />
          <h2 className="text-sm font-semibold text-heading truncate">{currentLabel}</h2>
        </div>
      </div>

      {/* Right: theme toggle + user */}
      <div className="flex items-center gap-2">
        <button onClick={toggleTheme}
          className="p-2 rounded-lg text-secondary-400 hover:text-secondary-500 hover-surface transition-colors cursor-pointer"
          title={theme === 'light' ? 'Modo oscuro' : 'Modo claro'}
          aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}>
          {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
        </button>
        {/* El usuario: lleva a "Mi cuenta" (contraseña y verificación en dos pasos) */}
        <Link to="/mi-cuenta" title="Mi cuenta" aria-label={`Mi cuenta (${user?.nombre ?? ''})`}
          className="flex items-center gap-2.5 sm:pl-3 sm:ml-1 sm:border-l border-card rounded-lg sm:rounded-none hover:opacity-80 transition-opacity">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-accent-400 to-primary-400 flex items-center justify-center text-[11px] font-bold text-white">
            {user?.nombre?.charAt(0).toUpperCase() || 'A'}
          </div>
          <div className="hidden sm:block text-xs">
            <p className="text-heading font-medium leading-tight">{user?.nombre}</p>
            <p className="text-muted capitalize">{user?.rol}</p>
          </div>
        </Link>
      </div>
    </header>
  );
}
