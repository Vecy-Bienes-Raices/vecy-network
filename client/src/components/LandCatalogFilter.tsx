import { LAND_CATALOG_FILTER } from '@shared/colombiaCatalog';

export type LandCatalogType = typeof LAND_CATALOG_FILTER | 'land' | 'parking' | 'commercial_parking';

export default function LandCatalogFilter({ value, onChange }: {
  value: LandCatalogType;
  onChange: (value: LandCatalogType) => void;
}) {
  return (
    <label className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-white/10 bg-zinc-900 px-3 text-xs font-bold text-zinc-300">
      <span>Lotes y terrenos</span>
      <select
        value={value}
        onChange={event => onChange(event.target.value as LandCatalogType)}
        className="min-w-0 bg-zinc-900 py-2 text-zinc-100"
      >
        <option value={LAND_CATALOG_FILTER}>Todos</option>
        <option value="land">Lotes y terrenos</option>
        <option value="parking">Garajes y cupos individuales</option>
        <option value="commercial_parking">Parqueaderos comerciales</option>
      </select>
    </label>
  );
}
