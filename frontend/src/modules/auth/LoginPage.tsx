import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../../shared/hooks/useAuthStore';
import { homeDeUsuario } from '../../shared/navegacion';
import { Mail, Lock, Eye, EyeOff, ChevronRight, ShieldCheck, KeyRound, ArrowLeft } from 'lucide-react';
import escudo from '../../assets/argdelsur.png';

export default function LoginPage() {
  const { login, verificarCodigo, cancelarDosPasos, desafio, isLoading, error, aviso, user, token, estado } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Segundo paso: el código de la app o, si no tiene el teléfono, uno de recuperación
  const [codigo, setCodigo] = useState('');
  const [conRecuperacion, setConRecuperacion] = useState(false);

  // Cada uno entra a la primera sección que puede ver: tablero, mis cursos, el portal…
  if (user) return <Navigate to={homeDeUsuario(user)} replace />;
  // Hay una sesión guardada que todavía se está verificando: la resuelve la ruta protegida
  if (token && estado !== 'lista') return <Navigate to="/" replace />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodigo('');
    setConRecuperacion(false);
    await login(email, password);
  };

  const handleCodigo = async (e: React.FormEvent) => {
    e.preventDefault();
    await verificarCodigo(codigo);
    setCodigo('');
  };

  const volver = () => {
    setPassword('');
    setCodigo('');
    cancelarDosPasos();
  };

  const spinner = (
    <svg className="login-spinner" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
    </svg>
  );

  return (
    <div className="login-scene">
      {/* ── Animated gradient background ── */}
      <div className="login-bg" />

      {/* ── Floating orbs ── */}
      <div className="login-orb login-orb--1" />
      <div className="login-orb login-orb--2" />
      <div className="login-orb login-orb--3" />
      <div className="login-orb login-orb--4" />

      {/* ── Content ── */}
      <div className="login-container">
        {/* Logo + Branding */}
        <div className="login-branding">
          <div className="login-logo-box">
            <img src={escudo} alt="Argentinos del Sud" className="login-logo-img" />
          </div>
          <h1 className="login-club-name">Argentinos del Sud</h1>
          <p className="login-club-sub">Sistema de Gestión</p>
        </div>

        {/* Form card */}
        <div className="login-card">
          <div className="login-card-header">
            <h2 className="login-card-title">{desafio ? 'Verificación en dos pasos' : 'Iniciar Sesión'}</h2>
            <p className="login-card-desc">
              {!desafio ? 'Ingresá tus credenciales para continuar'
                : conRecuperacion ? 'Escribí uno de los códigos de recuperación que guardaste al activarla'
                : 'Abrí la app de códigos en tu teléfono y escribí el número de seis dígitos'}
            </p>
          </div>

          {/* Aviso (ej: la sesión venció) */}
          {aviso && !error && (
            <div className="login-notice" role="status">{aviso}</div>
          )}

          {/* Error */}
          {error && (
            <div className="login-error" role="alert">
              <span className="login-error-dot" />
              {error}
            </div>
          )}

          {desafio ? (
            <form onSubmit={handleCodigo} className="login-form">
              <div className="login-field">
                <label htmlFor="login-codigo" className="login-label">{conRecuperacion ? 'Código de recuperación' : 'Código de la app'}</label>
                <div className="login-input-wrap">
                  {conRecuperacion ? <KeyRound className="login-input-icon" /> : <ShieldCheck className="login-input-icon" />}
                  {/* key: al cambiar de tipo de código el campo arranca vacío y con el foco */}
                  <input
                    key={conRecuperacion ? 'recuperacion' : 'app'}
                    id="login-codigo"
                    type="text"
                    inputMode={conRecuperacion ? 'text' : 'numeric'}
                    value={codigo}
                    onChange={(e) => setCodigo(conRecuperacion ? e.target.value.toUpperCase() : e.target.value.replace(/D/g, '').slice(0, 6))}
                    placeholder={conRecuperacion ? 'XXXX-XXXX-XX' : '000000'}
                    autoComplete="one-time-code"
                    maxLength={conRecuperacion ? 20 : 6}
                    autoFocus
                    required
                    className="login-input login-input--codigo"
                  />
                </div>
              </div>

              <div className="login-submit-wrap">
                <button id="login-codigo-submit" type="submit" disabled={isLoading || codigo.length < 6} className="login-btn">
                  {isLoading ? <>{spinner}<span>Verificando...</span></> : <><span>Ingresar</span><ChevronRight className="w-5 h-5 opacity-70" /></>}
                </button>
              </div>

              <div className="login-links">
                <button type="button" className="login-link" onClick={() => { setConRecuperacion(!conRecuperacion); setCodigo(''); }}>
                  {conRecuperacion ? 'Usar el código de la app' : 'No tengo el teléfono: usar un código de recuperación'}
                </button>
                <button type="button" className="login-link login-link--suave" onClick={volver}>
                  <ArrowLeft className="w-3.5 h-3.5" /> Volver
                </button>
              </div>
            </form>
          ) : (
          <form onSubmit={handleSubmit} className="login-form">
            {/* Email */}
            <div className="login-field">
              <label htmlFor="login-email" className="login-label">Email</label>
              <div className="login-input-wrap">
                <Mail className="login-input-icon" />
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nombre@argdelsud.com"
                  autoComplete="username"
                  autoFocus
                  required
                  className="login-input"
                />
              </div>
            </div>

            {/* Password */}
            <div className="login-field">
              <label htmlFor="login-password" className="login-label">Contraseña</label>
              <div className="login-input-wrap">
                <Lock className="login-input-icon" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                  className="login-input login-input--password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="login-eye-btn"
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                </button>
              </div>
            </div>

            {/* Submit */}
            <div className="login-submit-wrap">
              <button
                id="login-submit"
                type="submit"
                disabled={isLoading}
                className="login-btn"
              >
                {isLoading ? (
                  <>
                    {spinner}
                    <span>Ingresando...</span>
                  </>
                ) : (
                  <>
                    <span>Ingresar al Sistema</span>
                    <ChevronRight className="w-5 h-5 opacity-70" />
                  </>
                )}
              </button>
            </div>
          </form>
          )}
        </div>

        {/* Footer */}
        <p className="login-footer">
          Club Argentinos del Sud © {new Date().getFullYear()}
        </p>
      </div>
    </div>
  );
}
