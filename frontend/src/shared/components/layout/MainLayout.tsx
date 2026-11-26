import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import ToastContainer from '../ToastContainer';
import ConfirmModal from '../ConfirmModal';
import PageLoader from '../PageLoader';
import ErrorBoundary from '../ErrorBoundary';
import { useUIStore } from '../../hooks/useUIStore';

export default function MainLayout() {
  const { sidebarOpen } = useUIStore();
  const location = useLocation();
  const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 1024);

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;
    const handler = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => setIsDesktop(window.innerWidth >= 1024), 150);
    };
    window.addEventListener('resize', handler);
    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener('resize', handler);
    };
  }, []);

  const marginLeft = isDesktop ? (sidebarOpen ? 256 : 72) : 0;

  return (
    <div className="min-h-screen bg-page">
      <Sidebar />
      <div
        className="flex flex-col min-h-screen transition-all duration-300"
        style={{ marginLeft }}
      >
        <Header />
        <main className="flex-1 p-4 lg:p-6 min-w-0">
          {/* Suspense y ErrorBoundary por página: al navegar (o si una pantalla falla)
              el menú y el encabezado quedan en su lugar. La key reinicia el boundary al cambiar de ruta. */}
          <ErrorBoundary key={location.pathname}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <ToastContainer />
      <ConfirmModal />
    </div>
  );
}
