import { useContext } from 'react';
import { useLauncher } from './launcher';
import { WidgetsInfoContext } from '../widgets/context';
import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/local/kbd';

// v8 §4.2 — the on-screen launcher affordance, placed between the v7 wordmark
// and the avatar (D6). Touch/mouse users (no keyboard) open the launcher here;
// keyboard users still get ⌘K/Ctrl+K/`/` (LauncherProvider). Desktop renders a
// pill (search glyph + "Search…" + a ⌘K/Ctrl K hint); on <640px the label/hint
// collapse to an icon-only button (§9). It reflects open-state via aria-expanded
// and advertises the chord via aria-keyshortcuts.

// Detect macOS for the hint glyph; default to "Ctrl K" when unknown (§4.2).
// Prefer the modern `navigator.userAgentData.platform` ("macOS") — the deprecated
// `navigator.platform` is emptied/farbled by privacy-hardened browsers, which is
// why a real Mac could fall through to "Ctrl K" (#82). Keep the legacy regex as a
// fallback for browsers without User-Agent Client Hints.
function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaPlatform = (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform;
  if (uaPlatform) return /mac/i.test(uaPlatform);
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');
}

export default function LauncherTrigger() {
  const { open, openLauncher } = useLauncher();
  // SPEC-status-widgets UX §5 — while web search is on, the pill says so.
  const web = useContext(WidgetsInfoContext)?.search.enabled === true;
  // SPEC-design-system-v2-migration R3 (U-6) — an outline button: the search
  // glyph, the label, and the ⌘K hint as a decorative `kbd` (aria-hidden; the
  // button carries aria-keyshortcuts; hidden on touch, DS AC-KB02/KB03).
  return (
    <Button
      variant="outline"
      data-testid="launcher-trigger"
      onClick={openLauncher}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-keyshortcuts="Meta+K Control+K"
      aria-label="Open quick launcher"
      className="launcher-trigger h-11 min-w-[44px] rounded-full px-3 text-muted-foreground hover:text-foreground sm:px-4"
    >
      <svg
        data-testid="launcher-trigger-glyph"
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="launcher-trigger-glyph"
      >
        <path
          d="M9 3a6 6 0 104.47 10.03l3.25 3.24a1 1 0 001.41-1.41l-3.24-3.25A6 6 0 009 3zm0 2a4 4 0 110 8 4 4 0 010-8z"
          fill="currentColor"
        />
      </svg>
      {/* Label + chord hint: hidden on phones (icon-only), shown at ≥640px (§9).
          #774 — when the header is tight the label truncates; the pill never
          slides under its neighbours.
          #844 — below 700px the long web-search label was cut ("Search apps
          an…"), so there the pill says "Search…", as with web search off (CSS
          picks one, index.css). The button's name is its aria-label either way. */}
      <span data-testid="launcher-trigger-hint" className="launcher-trigger-hint hidden min-w-0 sm:flex">
        <span className="launcher-trigger-placeholder min-w-0 truncate">
          {web ? (
            <>
              <span className="launcher-trigger-label-short">Search…</span>
              <span className="launcher-trigger-label-long">Search apps and the web</span>
            </>
          ) : (
            'Search…'
          )}
        </span>
        <KbdGroup className="flex-none">
          <Kbd className="launcher-trigger-kbd">{isMac() ? '⌘K' : 'Ctrl K'}</Kbd>
        </KbdGroup>
      </span>
    </Button>
  );
}
