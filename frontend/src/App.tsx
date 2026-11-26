import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { WifiOff, RefreshCw } from 'lucide-react';
import { useAuthStore, homeDelRol, ROLES_ADMIN, ROLES_STAFF, ROL_SOCIO, ROL_PROFESOR } from './shared/hooks/useAuthStore';
import MainLayout from './shared/components/layout/MainLayout';
import PageLoader from './shared/components/PageLoader';
import ErrorBoundary from './shared/components/ErrorBoundary';

// Lazy-loaded page modules (code-split per route)
const LoginPage = lazy(() => import('./modules/auth/LoginPage'));
const DashboardPage = lazy(() => import('./modules/dashboard/DashboardPage'));
const AlumnosPage = lazy(() => import('./modules/alumnos/AlumnosPage'));
const ProfesoresPage = lazy(() => import('./modules/profesores/ProfesoresPage'));
const TalleresPage = lazy(() => import('./modules/talleres/TalleresPage'));
const AsistenciaPage = lazy(() => import('./modules/asistencia/AsistenciaPage'));
const TesoreriaPage = lazy(() => import('./modules/tesoreria/TesoreriaPage'));
const BecasPage = lazy(() => import('./modules/becas/BecasPage'));
const UsuariosPage = lazy(() => import('./modules/usuarios/UsuariosPage'));
const AuditoriaPage = lazy(() => import('./modules/auditoria/AuditoriaPage'));
const MetricasPage = lazy(() => import('./modules/metricas/MetricasPage'));
const PortalAdminPage = lazy(() => import('./modules/portalAdmin/PortalAdminPage'));
const MisCursosPage = lazy(() => import('./modules/profesor/MisCursosPage'));
const PortalPage = lazy(() => import('./modules/portal/PortalPage'));
const VerificarCarnetPage = lazy(() => import('./modules/portal/VerificarCarnetPage'));

function PantallaCompleta({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-page flex items-center justify-center p-6">{children}</div>;
}

/**
 * Exige sesión. Mientras se verifica el token guardado (recarga de página) muestra un
 * loader en vez de redirigir: antes, recargar en /tesoreria te mandaba al Dashboard.
 */
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { token, user, estado, checkAuth } = useAuthStore();

  if (!token) return <Navigate to="/login" replace />;

  if (estado === 'sin-conexion') {
    return (
      <PantallaCompleta>
        <div className="text-center max-w-sm">
          <div className="w-14 h-14 rounded-full bg-warning-100 text-warning-600 flex items-center justify-center mx-auto mb-4">
            <WifiOff size={26} />
          </div>
          <h2 className="text-lg font-bold text-heading mb-1">No se pudo conectar con el servidor</h2>
          <p className="text-sm text-muted mb-5">Revisá tu conexión a internet. Tu sesión sigue abierta.</p>
          <button onClick={checkAuth}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm">
            <RefreshCw size={16} /> Reintentar
          </button>
        </div>
      </PantallaCompleta>
    );
  }

  if (!user) return <PantallaCompleta><PageLoader text="Cargando..." /></PantallaCompleta>;

  return <>{children}</>;
}

/** Restringe una ruta por rol. Si el rol no alcanza, manda a la pantalla inicial de ESE rol. */
function RoleRoute({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <PageLoader />;
  if (!roles.includes(user.rol)) return <Navigate to={homeDelRol(user.rol)} replace />;
  return <>{children}</>;
}

export default function App() {
  const checkAuth = useAuthStore((s) => s.checkAuth);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return (
    <BrowserRouter>
      <Suspense fallback={<PantallaCompleta><PageLoader /></PantallaCompleta>}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Pública: la abre quien escanea el QR de un carnet */}
          <Route path="/verificar/:token" element={<VerificarCarnetPage />} />

          {/* Portal del socio: pantalla propia, sin el menú de administración */}
          <Route path="/portal" element={
            <ProtectedRoute>
              <ErrorBoundary>
                <RoleRoute roles={[ROL_SOCIO]}><PortalPage /></RoleRoute>
              </ErrorBoundary>
            </ProtectedRoute>
          } />
          <Route
            element={
              <ProtectedRoute>
                <ErrorBoundary>
                  <MainLayout />
                </ErrorBoundary>
              </ProtectedRoute>
            }
          >
            {/* Acceso: admin + superadmin (un profesor arranca en Mis cursos) */}
            <Route path="/" element={<RoleRoute roles={ROLES_ADMIN}><DashboardPage /></RoleRoute>} />
            <Route path="/tesoreria" element={<RoleRoute roles={ROLES_ADMIN}><TesoreriaPage /></RoleRoute>} />
            <Route path="/becas" element={<RoleRoute roles={ROLES_ADMIN}><BecasPage /></RoleRoute>} />
            <Route path="/metricas" element={<RoleRoute roles={ROLES_ADMIN}><MetricasPage /></RoleRoute>} />
            <Route path="/portal-admin" element={<RoleRoute roles={ROLES_ADMIN}><PortalAdminPage /></RoleRoute>} />
            <Route path="/profesores" element={<RoleRoute roles={ROLES_ADMIN}><ProfesoresPage /></RoleRoute>} />
            <Route path="/talleres" element={<RoleRoute roles={ROLES_ADMIN}><TalleresPage /></RoleRoute>} />

            {/* Acceso: solo profesores (su pantalla de inicio) */}
            <Route path="/mis-cursos" element={<RoleRoute roles={[ROL_PROFESOR]}><MisCursosPage /></RoleRoute>} />

            {/* Acceso: todo el personal del club (un socio no entra acá).
                A un profesor el servidor le muestra solo sus cursos y sus alumnos. */}
            <Route path="/alumnos" element={<RoleRoute roles={ROLES_STAFF}><AlumnosPage /></RoleRoute>} />
            <Route path="/asistencia" element={<RoleRoute roles={ROLES_STAFF}><AsistenciaPage /></RoleRoute>} />

            {/* Acceso: solo superadmin */}
            <Route path="/auditoria" element={<RoleRoute roles={['superadmin']}><AuditoriaPage /></RoleRoute>} />
            <Route path="/usuarios" element={<RoleRoute roles={['superadmin']}><UsuariosPage /></RoleRoute>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
