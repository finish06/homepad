import { Segment } from '@/components/local/segment';
import { TILE_DENSITIES, type TileDensity } from './tileDensity';

// SPEC-tile-density §switch — the density control in My settings. A radiogroup
// of three options (Large · Compact · List). Controlled: App owns the persisted
// value (useTileDensity) and this reports changes up.
//
// SPEC-design-system-v2-migration R7 — the local non-menu Segment (DS AC-SG01–
// SG08). Base UI's RadioGroup gives the standard radio-group keyboard model: one
// Tab stop, and an arrow press moves physical focus AND selection, wrapping
// (#437: focus must follow, not just aria-checked). The glyphs are gone: one
// shape per control (spec §3.1), the text is the whole label.
const LABELS: Record<TileDensity, string> = {
  large: 'Large',
  compact: 'Compact',
  list: 'List',
};

export default function TileDensityToggle({
  density,
  onChange,
}: {
  density: TileDensity;
  onChange: (d: TileDensity) => void;
}) {
  return (
    <Segment
      label="Tile density"
      testId="density-toggle"
      value={density}
      onValueChange={onChange}
      options={TILE_DENSITIES.map((d) => ({ value: d, label: LABELS[d], testId: `density-${d}` }))}
    />
  );
}
