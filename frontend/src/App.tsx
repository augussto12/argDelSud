import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { WifiOff, RefreshCw, ShieldOff, LogOut } from 'lucide-react';
import { useAuthStore } from './shared/hooks/useAuthStore';
import { SECCIONES, ROL_SOCIO, RUTA_SIN_ACCESO, homeDeUsuario, puedeEntrar } from './shared/navegacion';
import MainLayout from './shared/components/layout/MainLayout';
import PageLoader from './shared/components/PageLoader';
import ErrorBoundary from './shared/components/ErrorBoundary';

// Lazy-loaded page modules (code-split per route)
const LoginPage = lazy(() => import('./modules/auth/LoginPage'));
const DashboardPage = lazy(() => import('./modules/dashboard/DashboardPage'));
const AlumnosPage = lazy(() => import('./modules/alumnos/AlumnosPage'));
const FamiliasPage = lazy(() => import('./modules/familias/FamiliasPage'));
const ProfesoresPage = lazy(() => import('./modules/profesores/ProfesoresPage'));
const TalleresPage = lazy(() => import('./modules/talleres/TalleresPage'));
const AsistenciaPage = lazy(() => import('./modules/asistencia/AsistenciaPage'));
// La carpeta se sigue llamando "tesoreria", pero es la pantalla de Cuotas (cuotas, pagos, deudores)
const CuotasPage = lazy(() => import('./modules/tesoreria/TesoreriaPage'));
const CajaPage = lazy(() => import('./modules/caja/CajaPage'));
const DescuentosPage = lazy(() => import('./modules/descuentos/DescuentosPage'));
const PreciosPage = lazy(() => import('./modules/precios/PreciosPage'));
const CobrarPage = lazy(() => import('./modules/cobros/CobrarPage'));
const ReciboPublicoPage = lazy(() => import('./modules/cobros/ReciboPublicoPage'));
const UsuariosPage = lazy(() => import('./modules/usuarios/UsuariosPage'));
const RolesPage = lazy(() => import('./modules/roles/RolesPage'));
const AuditoriaPage = lazy(() => import('./modules/auditoria/AuditoriaPage'));
const MetricasPage = lazy(() => import('./modules/metricas/MetricasPage'));
const PortalAdminPage = lazy(() => import('./modules/portalAdmin/PortalAdminPage'));
const MisCursosPage = lazy(() => import('./modules/profesor/MisCursosPage'));
const PortalPage = lazy(() => import('./modules/portal/PortalPage'));
const VerificarCarnetPage = lazy(() => import('./modules/portal/VerificarCarnetPage'));
const MiCuentaPage = lazy(() => import('./modules/cuenta/MiCuentaPage'));
const ImportarPage = lazy(() => import('./modules/importacion/ImportarPage'));
const DatosPage = lazy(() => import('./modules/datos/DatosPage'));
const CuentaPendientePage = lazy(() => import('./modules/cuenta/CuentaPendientePage'));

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

  // Con algo pendiente en la cuenta no se entra a ninguna pantalla: primero se resuelve.
  // (El servidor tampoco responde otra cosa mientras tanto.)
  if (user.debeCambiarPassword) return <CuentaPendientePage tipo="password" />;
  if (user.debeActivar2fa) return <CuentaPendientePage tipo="dos-pasos" />;

  return <>{children}</>;
}

/**
 * Restringe una ruta a quien puede entrar a esa sección (según los permisos y el alcance
 * de su rol; ver shared/navegacion.ts). Si no puede, lo manda a SU pantalla inicial.
 * Es comodidad: el servidor vuelve a verificar cada pedido.
 */
function Seccion({ to, children }: { to: string; children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <PageLoader />;
  const seccion = SECCIONES.find((s) => s.to === to);
  if (!seccion || !puedeEntrar(user, seccion)) return <Navigate to={homeDeUsuario(user)} replace />;
  return <>{children}</>;
}

/** El portal es solo para las familias (rol del sistema "socio"). */
function SoloSocio({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <PageLoader />;
  if (user.rol !== ROL_SOCIO) return <Navigate to={homeDeUsuario(user)} replace />;
  return <>{children}</>;
}

/** "Mi cuenta" del personal va dentro del menú; las familias tienen la suya en el portal. */
function MiCuentaDelPersonal() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <PageLoader />;
  if (user.rol === ROL_SOCIO) return <Navigate to="/portal/cuenta" replace />;
  return <MiCuentaPage />;
}

/** Usuario con sesión pero con un rol sin permisos (o dado de baja). */
function SinAcceso() {
  const { user, logout } = useAuthStore();
  if (user && homeDeUsuario(user) !== RUTA_SIN_ACCESO) return <Navigate to={homeDeUsuario(user)} replace />;
  return (
    <PantallaCompleta>
      <div className="text-center max-w-sm">
        <div className="w-14 h-14 rounded-full bg-warning-100 text-warning-600 flex items-center justify-center mx-auto mb-4">
          <ShieldOff size={26} />
        </div>
        <h2 className="text-lg font-bold text-heading mb-1">Tu usuario todavía no tiene permisos</h2>
        <p className="text-sm text-muted mb-5">Pedile a la administración del club que te asigne un rol con acceso.</p>
        <button onClick={logout}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm">
          <LogOut size={16} /> Cerrar sesión
        </button>
      </div>
    </PantallaCompleta>
  );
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
          {/* Pública: el recibo, tal como lo abre el QR o el enlace que se manda por WhatsApp */}
          <Route path="/recibo/:codigo" element={<ReciboPublicoPage />} />

          {/* Portal del socio: pantalla propia, sin el menú de administración */}
          <Route path="/portal" element={
            <ProtectedRoute>
              <ErrorBoundary>
                <SoloSocio><PortalPage /></SoloSocio>
              </ErrorBoundary>
            </ProtectedRoute>
          } />

          <Route path="/portal/cuenta" element={
            <ProtectedRoute>
              <ErrorBoundary>
                <SoloSocio><MiCuentaPage volverA="/portal" /></SoloSocio>
              </ErrorBoundary>
            </ProtectedRoute>
          } />

          <Route path={RUTA_SIN_ACCESO} element={<ProtectedRoute><SinAcceso /></ProtectedRoute>} />

          <Route
            element={
              <ProtectedRoute>
                <ErrorBoundary>
                  <MainLayout />
                </ErrorBoundary>
              </ProtectedRoute>
            }
          >
            {/* Qué hace falta para entrar a cada una está en shared/navegacion.ts */}
            <Route path="/" element={<Seccion to="/"><DashboardPage /></Seccion>} />
            <Route path="/mis-cursos" element={<Seccion to="/mis-cursos"><MisCursosPage /></Seccion>} />
            <Route path="/alumnos" element={<Seccion to="/alumnos"><AlumnosPage /></Seccion>} />
            <Route path="/familias" element={<Seccion to="/familias"><FamiliasPage /></Seccion>} />
            <Route path="/profesores" element={<Seccion to="/profesores"><ProfesoresPage /></Seccion>} />
            <Route path="/talleres" element={<Seccion to="/talleres"><TalleresPage /></Seccion>} />
            <Route path="/asistencia" element={<Seccion to="/asistencia"><AsistenciaPage /></Seccion>} />
            <Route path="/cobrar" element={<Seccion to="/cobrar"><CobrarPage /></Seccion>} />
            <Route path="/cuotas" element={<Seccion to="/cuotas"><CuotasPage /></Seccion>} />
            <Route path="/tesoreria" element={<Seccion to="/tesoreria"><CajaPage /></Seccion>} />
            <Route path="/precios" element={<Seccion to="/precios"><PreciosPage /></Seccion>} />
            <Route path="/descuentos" element={<Seccion to="/descuentos"><DescuentosPage /></Seccion>} />
            {/* La pantalla se llamaba "Becas": los enlaces viejos siguen andando */}
            <Route path="/becas" element={<Navigate to="/descuentos" replace />} />
            <Route path="/metricas" element={<Seccion to="/metricas"><MetricasPage /></Seccion>} />
            <Route path="/portal-admin" element={<Seccion to="/portal-admin"><PortalAdminPage /></Seccion>} />
            <Route path="/importar" element={<Seccion to="/importar"><ImportarPage /></Seccion>} />
            <Route path="/datos" element={<Seccion to="/datos"><DatosPage /></Seccion>} />
            <Route path="/auditoria" element={<Seccion to="/auditoria"><AuditoriaPage /></Seccion>} />
            <Route path="/usuarios" element={<Seccion to="/usuarios"><UsuariosPage /></Seccion>} />
            <Route path="/roles" element={<Seccion to="/roles"><RolesPage /></Seccion>} />
            {/* De cualquiera que tenga sesión: no depende de permisos */}
            <Route path="/mi-cuenta" element={<MiCuentaDelPersonal />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
