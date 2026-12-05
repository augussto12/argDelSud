import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save } from 'lucide-react';
import api from '../../../shared/api/client';
import Spinner from '../../../shared/components/Spinner';
import { useToastStore } from '../../../shared/hooks/useToastStore';
import { getErrorMessage } from '../../../shared/utils/apiError';

/** Las opciones del club para las cuotas (GET/PUT /cuotas/configuracion). */
interface Configuracion {
  dia_vencimiento: number;
  combinacion: 'mayor' | 'encadenar' | 'sumar';
  redondeo: number;
  hermano_paga_completo: 'mayor_cuota' | 'mas_antiguo' | 'mayor_edad';
  social_por: 'socio' | 'familia';
  mostrar_social_familias: boolean;
  alta_dia_corte: number | null;
  alta_porcentaje: number;
  generacion_automatica: boolean;
  /** El texto del aviso de deuda por WhatsApp. Admite {responsable}, {socios} y {monto} */
  mensaje_deuda: string;
}

const INPUT = 'py-2 px-3 rounded-lg border bg-input border-input text-body text-sm font-medium';
const TARJETA = 'bg-card border border-card rounded-xl p-5';
const TITULO = 'text-base font-bold text-heading';
const AYUDA = 'text-sm text-muted mt-0.5 mb-3';

interface OpcionProps<T extends string> { nombre: string; valor: T; actual: T; onChange: (v: T) => void; titulo: string; detalle?: string }

function Opcion<T extends string>({ nombre, valor, actual, onChange, titulo, detalle }: OpcionProps<T>) {
  return (
    <label className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer transition-colors ${actual === valor ? 'border-accent-400' : 'border-card hover-surface'}`}>
      <input type="radio" name={nombre} checked={actual === valor} onChange={() => onChange(valor)} className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer" />
      <span className="text-sm text-body">
        <span className="font-semibold">{titulo}</span>
        {detalle && <span className="block text-xs text-muted">{detalle}</span>}
      </span>
    </label>
  );
}

export default function ConfiguracionTab() {
  const [config, setConfig] = useState<Configuracion | null>(null);
  const [original, setOriginal] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  /** El campo de texto del día de corte, mientras se escribe */
  const [conCorte, setConCorte] = useState(false);

  useEffect(() => {
    api.get('/cuotas/configuracion')
      .then(({ data }) => {
        setConfig(data.data);
        setOriginal(JSON.stringify(data.data));
        setConCorte(data.data.alta_dia_corte !== null);
      })
      .catch((err) => setError(getErrorMessage(err, 'No se pudo cargar la configuración.')));
  }, []);

  if (error) return <p className="text-danger-500 text-sm py-8 text-center">{error}</p>;
  if (!config) return <Spinner text="Cargando configuración..." />;

  const set = <K extends keyof Configuracion>(campo: K, valor: Configuracion[K]) => setConfig({ ...config, [campo]: valor });
  const aGuardar: Configuracion = { ...config, alta_dia_corte: conCorte ? (config.alta_dia_corte ?? 15) : null };
  const hayCambios = JSON.stringify(aGuardar) !== original;

  const guardar = async () => {
    if (guardando) return;
    if (!Number.isInteger(aGuardar.dia_vencimiento) || aGuardar.dia_vencimiento < 1 || aGuardar.dia_vencimiento > 28) {
      useToastStore.getState().error('El día de vencimiento va del 1 al 28', 'Así existe en todos los meses.');
      return;
    }
    setGuardando(true);
    try {
      const { data } = await api.put('/cuotas/configuracion', aGuardar);
      setConfig(data.data);
      setOriginal(JSON.stringify(data.data));
      setConCorte(data.data.alta_dia_corte !== null);
      useToastStore.getState().success('Configuración guardada', 'Rige para las cuotas que se generen desde ahora.');
    } catch (err) {
      useToastStore.getState().error('No se pudo guardar', getErrorMessage(err));
    } finally { setGuardando(false); }
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-sm text-muted">
        Estas opciones valen para las cuotas que se generen de acá en adelante: las ya generadas no cambian.
        Los importes se cargan en <Link to="/precios" className="text-accent-500 font-semibold hover:underline">Precios</Link> y
        los porcentajes de cada descuento en <Link to="/descuentos?tab=tipos" className="text-accent-500 font-semibold hover:underline">Descuentos y becas</Link>.
      </p>

      <div className={TARJETA}>
        <h3 className={TITULO}>Vencimiento</h3>
        <p className={AYUDA}>Pasado ese día, la cuota impaga cuenta como atraso y la familia deja de figurar al día.</p>
        <label className="flex items-center gap-2 text-sm text-body">
          Las cuotas vencen el día
          <input type="number" inputMode="numeric" min={1} max={28} value={config.dia_vencimiento} aria-label="Día de vencimiento"
            onChange={e => set('dia_vencimiento', Number(e.target.value))} className={`${INPUT} w-20 text-center`} />
          de cada mes.
        </label>
      </div>

      <div className={TARJETA}>
        <h3 className={TITULO}>Entre hermanos, quién paga completo</h3>
        <p className={AYUDA}>Los demás reciben el descuento por hermano.</p>
        <div className="space-y-2">
          <Opcion nombre="hermano" valor="mayor_cuota" actual={config.hermano_paga_completo} onChange={v => set('hermano_paga_completo', v)}
            titulo="El de la cuota más alta" detalle="Protege el ingreso del club y no cambia de un mes a otro. Si empatan, el que se inscribió primero." />
          <Opcion nombre="hermano" valor="mas_antiguo" actual={config.hermano_paga_completo} onChange={v => set('hermano_paga_completo', v)}
            titulo="El que se inscribió primero" />
          <Opcion nombre="hermano" valor="mayor_edad" actual={config.hermano_paga_completo} onChange={v => set('hermano_paga_completo', v)}
            titulo="El mayor de edad" />
        </div>
      </div>

      <div className={TARJETA}>
        <h3 className={TITULO}>Cuando a una cuota le tocan dos descuentos</h3>
        <p className={AYUDA}>Ejemplo: un segundo hermano (50 %) con una segunda actividad (20 %) de $70.000. Una beca cargada a mano va siempre primero.</p>
        <div className="space-y-2">
          <Opcion nombre="combinacion" valor="mayor" actual={config.combinacion} onChange={v => set('combinacion', v)}
            titulo="Vale solo el mayor" detalle="Paga $35.000. Se explica en una frase y nunca pasa del 100 %." />
          <Opcion nombre="combinacion" valor="encadenar" actual={config.combinacion} onChange={v => set('combinacion', v)}
            titulo="Se aplican uno sobre el otro" detalle="Paga $28.000: el 50 % y, sobre lo que queda, el 20 %." />
          <Opcion nombre="combinacion" valor="sumar" actual={config.combinacion} onChange={v => set('combinacion', v)}
            titulo="Se suman" detalle="Paga $21.000: 70 % de descuento. Es la más cara para el club." />
        </div>
        <label className="flex flex-wrap items-center gap-2 text-sm text-body mt-4">
          Una cuota con descuento se redondea
          <select value={config.redondeo} onChange={e => set('redondeo', Number(e.target.value))} className={`${INPUT} cursor-pointer`} aria-label="Redondeo">
            <option value={1}>al peso (sin redondear)</option>
            <option value={10}>a $10</option>
            <option value={50}>a $50</option>
            <option value={100}>a $100</option>
            <option value={500}>a $500</option>
            <option value={1000}>a $1.000</option>
          </select>
        </label>
      </div>

      <div className={TARJETA}>
        <h3 className={TITULO}>Cuota social</h3>
        <p className={AYUDA}>Se cobra aparte de la actividad, como pide el estatuto. Si su precio es $0 no se genera.</p>
        <div className="space-y-2">
          <Opcion nombre="social" valor="socio" actual={config.social_por} onChange={v => set('social_por', v)}
            titulo="Una por socio" detalle="Cada hijo paga la suya." />
          <Opcion nombre="social" valor="familia" actual={config.social_por} onChange={v => set('social_por', v)}
            titulo="Una por familia" detalle="Una sola para todos los socios de la familia." />
        </div>
        <label className="flex items-start gap-2.5 mt-4 cursor-pointer select-none">
          <input type="checkbox" checked={config.mostrar_social_familias} onChange={e => set('mostrar_social_familias', e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer" />
          <span className="text-sm text-body">
            <span className="font-semibold">Mostrarle la cuota social aparte a las familias</span>
            <span className="block text-xs text-muted">Si no, en el portal ven un solo importe por mes, con la social sumada a la actividad. Tesorería las ve siempre separadas.</span>
          </span>
        </label>
      </div>

      <div className={TARJETA}>
        <h3 className={TITULO}>Alta a mitad de mes</h3>
        <p className={AYUDA}>Qué paga del primer mes alguien que se inscribe con el mes empezado.</p>
        <div className="space-y-2">
          <label className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer transition-colors ${!conCorte ? 'border-accent-400' : 'border-card hover-surface'}`}>
            <input type="radio" name="alta" checked={!conCorte} onChange={() => setConCorte(false)} className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer" />
            <span className="text-sm text-body font-semibold">Paga el mes entero, se inscriba el día que se inscriba</span>
          </label>
          <label className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer transition-colors ${conCorte ? 'border-accent-400' : 'border-card hover-surface'}`}>
            {/* "Paga el 100 %" no cambia nada: al elegir esta opción se propone la mitad */}
            <input type="radio" name="alta" checked={conCorte} className="mt-2 w-4 h-4 accent-accent-500 cursor-pointer"
              onChange={() => { setConCorte(true); if (config.alta_porcentaje >= 100) set('alta_porcentaje', 50); }} />
            <span className="flex flex-wrap items-center gap-2 text-sm text-body">
              <span className="font-semibold">Quien se inscribe después del día</span>
              <input type="number" inputMode="numeric" min={1} max={31} disabled={!conCorte} value={config.alta_dia_corte ?? 15} aria-label="Día de corte"
                onChange={e => set('alta_dia_corte', Number(e.target.value))} className={`${INPUT} w-20 text-center disabled:opacity-60`} />
              <span className="font-semibold">paga ese mes el</span>
              <input type="number" inputMode="numeric" min={0} max={100} disabled={!conCorte} value={config.alta_porcentaje} aria-label="Porcentaje del mes"
                onChange={e => set('alta_porcentaje', Number(e.target.value))} className={`${INPUT} w-20 text-center disabled:opacity-60`} />
              <span className="font-semibold">%</span>
            </span>
          </label>
        </div>
      </div>

      <div className={TARJETA}>
        <h3 className={TITULO}>Generación de las cuotas</h3>
        <label className="flex items-start gap-2.5 mt-3 cursor-pointer select-none">
          <input type="checkbox" checked={config.generacion_automatica} onChange={e => set('generacion_automatica', e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer" />
          <span className="text-sm text-body">
            <span className="font-semibold">Generar las cuotas del mes automáticamente</span>
            <span className="block text-xs text-muted">Una vez por día y al inscribir a alguien. Si se apaga, las cuotas se generan solo con el botón «Actualizar».</span>
          </span>
        </label>
      </div>

      <div className={TARJETA}>
        <h3 className={TITULO}>Aviso de deuda por WhatsApp</h3>
        <p className={AYUDA}>
          Es el mensaje que queda escrito al tocar «Avisar» en Deudores. Lo manda cada persona desde su propio WhatsApp.
          Donde dice <code>{'{responsable}'}</code>, <code>{'{socios}'}</code> y <code>{'{monto}'}</code> van los datos de cada familia.
        </p>
        <textarea value={config.mensaje_deuda} rows={4} maxLength={600} aria-label="Mensaje de aviso de deuda"
          onChange={e => set('mensaje_deuda', e.target.value)} className={`${INPUT} w-full resize-y`} />
        <p className="text-xs text-muted mt-1.5">
          Así lo recibe una familia: «{config.mensaje_deuda.split('{responsable}').join('Laura').split('{socios}').join('Santino y Felipe').split('{monto}').join('$45.000')}»
        </p>
      </div>

      <div className="flex items-center gap-3 pb-2">
        <button onClick={guardar} disabled={!hayCambios || guardando}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white font-semibold rounded-xl transition-colors cursor-pointer text-sm disabled:opacity-50">
          <Save className="w-4 h-4" />
          {guardando ? 'Guardando...' : 'Guardar cambios'}
        </button>
        {!hayCambios && <span className="text-xs text-muted">No hay cambios sin guardar.</span>}
      </div>
    </div>
  );
}
