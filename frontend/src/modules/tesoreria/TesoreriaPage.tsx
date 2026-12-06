import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { DollarSign, AlertTriangle, User, Settings, HandCoins, ChartNoAxesColumn } from 'lucide-react';
import { usePuede } from '../../shared/hooks/useAuthStore';
import PageLoader from '../../shared/components/PageLoader';
import { useTesoreriaCuotas } from './hooks/useTesoreriaCuotas';
import { useTesoreriaDeudores } from './hooks/useTesoreriaDeudores';
import { useTesoreriaCuenta } from './hooks/useTesoreriaCuenta';
import CuotasTab from './components/CuotasTab';
import DeudoresTab from './components/DeudoresTab';
import CuentaAlumnoTab from './components/CuentaAlumnoTab';
import ConfiguracionTab from './components/ConfiguracionTab';
import CobranzaTab from './components/CobranzaTab';
import PagoModal from './components/PagoModal';
import DetalleCuotaModal from './components/DetalleCuotaModal';
import type { Tab, Cuota } from './types';

export default function TesoreriaPage() {
  const [activeTab, setActiveTab] = useState<Tab>('cuotas');
  // Vencimiento, combinación de descuentos y demás opciones: solo para quien administra precios y reglas
  const puedeConfigurar = usePuede('cuotas.configurar');
  const puedeCobrar = usePuede('cuotas.cobrar');

  // Modal state
  const [showPagoModal, setShowPagoModal] = useState(false);
  const [showDetalle, setShowDetalle] = useState(false);
  const [selectedCuota, setSelectedCuota] = useState<Cuota | null>(null);

  // Hooks
  const cuotasHook = useTesoreriaCuotas();
  const deudoresHook = useTesoreriaDeudores();
  const cuentaHook = useTesoreriaCuenta();

  const { fetchCuotas, setPage: setPageCuotas } = cuotasHook;
  const { fetchDeudores, setPage: setPageDeudores } = deudoresHook;

  // Fetch al entrar a cada pestaña y cuando cambian sus filtros
  useEffect(() => {
    if (activeTab === 'cuotas') { setPageCuotas(1); fetchCuotas(); }
  }, [fetchCuotas, setPageCuotas, activeTab]);

  useEffect(() => {
    if (activeTab === 'deudores') { setPageDeudores(1); fetchDeudores(); }
  }, [fetchDeudores, setPageDeudores, activeTab]);

  /** Después de cualquier movimiento de plata, refrescar lo que esté a la vista. */
  const refrescarTodo = () => {
    cuentaHook.refrescar();
    if (activeTab === 'deudores') fetchDeudores();
  };

  const abrirPago = (c: Cuota) => { setSelectedCuota(c); setShowDetalle(false); setShowPagoModal(true); };
  const abrirDetalle = (c: Cuota) => { setSelectedCuota(c); setShowPagoModal(false); setShowDetalle(true); };

  const tabs: { key: Tab; label: string; corto: string; icon: typeof DollarSign }[] = [
    { key: 'cuotas', label: 'Cuotas del Mes', corto: 'Cuotas', icon: DollarSign },
    { key: 'deudores', label: 'Deudores', corto: 'Deudores', icon: AlertTriangle },
    { key: 'cuenta', label: 'Cuenta Alumno', corto: 'Cuenta', icon: User },
    { key: 'cobranza', label: 'Cobranza', corto: 'Cobranza', icon: ChartNoAxesColumn },
    ...(puedeConfigurar ? [{ key: 'config' as Tab, label: 'Configuración', corto: 'Config.', icon: Settings }] : []),
  ];

  if (cuotasHook.loadingPage) return <PageLoader text="Cargando cuotas..." />;

  return (
    <div className="animate-fadeIn">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-heading">Cuotas</h1>
          <p className="text-muted text-sm mt-0.5">Lo que cada socio debe y paga, mes a mes</p>
        </div>
        {puedeCobrar && (
          <Link to="/cobrar"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-accent-500 to-accent-400 hover:from-accent-600 hover:to-accent-500 text-white font-semibold rounded-xl shadow-lg shadow-accent-500/20 transition-all hover:-translate-y-0.5 text-sm">
            <HandCoins className="w-4 h-4" /> Cobrar a una familia
          </Link>
        )}
      </div>

      {/* ═══ Tabs ═══ */}
      <div className="flex gap-1 bg-card border border-card rounded-xl p-1 mb-6" role="tablist">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)} role="tab" aria-selected={activeTab === t.key}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer min-h-[44px] ${activeTab === t.key
                ? 'bg-accent-500 text-white shadow-md shadow-accent-500/20'
                : 'text-muted hover:text-body hover-surface'
              }`}>
            <t.icon className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{t.label}</span>
            <span className="sm:hidden">{t.corto}</span>
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === 'cuotas' && (
        <CuotasTab
          {...cuotasHook}
          onActualizar={cuotasHook.handleActualizar}
          onOpenPago={abrirPago}
          onOpenDetalle={abrirDetalle}
          onAnular={cuotasHook.handleAnularCuota}
        />
      )}

      {activeTab === 'deudores' && (
        <DeudoresTab {...deudoresHook} />
      )}

      {activeTab === 'cuenta' && (
        <CuentaAlumnoTab
          {...cuentaHook}
          onSelectAlumno={cuentaHook.selectAlumno}
          onClearAlumno={cuentaHook.clearAlumno}
          onOpenPago={abrirPago}
          onOpenDetalle={abrirDetalle}
        />
      )}

      {activeTab === 'cobranza' && <CobranzaTab />}

      {activeTab === 'config' && puedeConfigurar && <ConfiguracionTab />}

      {/* Modals */}
      {showPagoModal && selectedCuota && (
        <PagoModal
          cuota={selectedCuota}
          loading={cuotasHook.loadingAction}
          onClose={() => setShowPagoModal(false)}
          onSubmit={async (cuotaId, form) => {
            const ok = await cuotasHook.handleRegistrarPago(cuotaId, form);
            if (ok) { setShowPagoModal(false); refrescarTodo(); }
          }}
        />
      )}

      {showDetalle && selectedCuota && (
        <DetalleCuotaModal
          cuota={selectedCuota}
          onClose={() => setShowDetalle(false)}
          onPagar={() => abrirPago(selectedCuota)}
          onAnularPago={async (pagoId) => {
            const ok = await cuotasHook.handleAnularPago(pagoId);
            if (ok) { setShowDetalle(false); refrescarTodo(); }
          }}
        />
      )}
    </div>
  );
}
