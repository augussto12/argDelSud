interface Props {
  /** true = activos, false = inactivos */
  value: boolean;
  onChange: (activos: boolean) => void;
  labels?: [string, string];
}

/** Selector "Activos | Inactivos" para los listados con baja lógica. */
export default function EstadoFiltro({ value, onChange, labels = ['Activos', 'Inactivos'] }: Props) {
  const opciones: [boolean, string][] = [[true, labels[0]], [false, labels[1]]];
  return (
    <div className="inline-flex bg-card border border-card rounded-xl p-1 shrink-0" role="tablist" aria-label="Filtrar por estado">
      {opciones.map(([activos, label]) => (
        <button key={label} type="button" role="tab" aria-selected={value === activos}
          onClick={() => onChange(activos)}
          className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
            value === activos ? 'bg-accent-500 text-white shadow-sm' : 'text-muted hover:text-body'
          }`}>
          {label}
        </button>
      ))}
    </div>
  );
}
