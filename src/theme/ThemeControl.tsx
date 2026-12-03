import { useState } from 'react';
import type { ThemePref } from '../api';
import { MenuSegment } from '@/components/local/segment';
import { useTheme } from './theme';

// v3 theme control — System / Light / Dark for the account menu, for every
// signed-in user. "System" must be selectable, so it is a three-way choice, not
// a toggle. Selecting is optimistic: useTheme().setPref applies the surface at
// once, fires PATCH /api/me, and rolls back with an inline error on failure.
//
// SPEC-design-system-v2-migration R3: a segment of menuitemradio items inside
// the account dropdown (DS spec AC-SG09; src/components/local/segment.tsx).
// When System is chosen, what the OS resolves to is said beside the label, not
// inside the segment: a hint appearing inside the selected item made it grow
// (spec §3.1, AC-D03).

const OPTIONS: { value: ThemePref; label: string; testId: string }[] = [
  { value: 'system', label: 'System', testId: 'theme-system' },
  { value: 'light', label: 'Light', testId: 'theme-light' },
  { value: 'dark', label: 'Dark', testId: 'theme-dark' },
];

export default function ThemeControl() {
  const { pref, os, setPref } = useTheme();
  const [error, setError] = useState(false);
  const resolved = os === 'dark' ? 'Dark' : 'Light';

  async function choose(next: ThemePref) {
    setError(false);
    const ok = await setPref(next);
    if (!ok) setError(true); // setPref already rolled the surface back
  }

  return (
    <div data-testid="theme-control" className="flex flex-col gap-1">
      <MenuSegment
        label={`Theme${pref === 'system' ? ` (System · ${resolved})` : ''}`}
        value={pref}
        options={OPTIONS}
        onValueChange={(v) => void choose(v)}
      />
      {/* Always rendered, so the menu doesn't change height when System is
          picked; empty for Light and Dark. */}
      <span data-testid="theme-system-hint" className="min-h-4 px-1 text-xs text-muted-foreground">
        {pref === 'system' ? `System is ${resolved} now` : ''}
      </span>
      {error && (
        <span data-testid="theme-error" role="alert" className="px-1 text-xs text-danger-text">
          Couldn’t save
        </span>
      )}
    </div>
  );
}
