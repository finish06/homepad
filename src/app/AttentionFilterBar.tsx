import { useRef } from 'react';
import { useOnUnmountWithFocus } from '../lib/focusKeep';
import { Button } from '@/components/ui/button';

// SPEC-health-triage §4.4 — the bar above a filtered grid. No number in it, so
// it can never disagree with the health headline. Not a live region: a region
// that mounts already holding its text is often not read, so App says
// "Showing only apps that need attention." in its announcer instead (§14a).
// It tells App when it unmounts with focus inside it,
// checked in a layout-effect cleanup, which React runs before it removes the
// DOM (AC-029a): App then puts focus somewhere real, never <body>.
export default function AttentionFilterBar({
  onShowAll,
  onUnmountWithFocus,
}: {
  onShowAll: () => void;
  onUnmountWithFocus: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useOnUnmountWithFocus(ref, onUnmountWithFocus);
  return (
    <div ref={ref} data-testid="attention-filter-banner" className="attention-filter-banner">
      <span className="attention-filter-banner-label">Showing only apps that need attention.</span>
      {/* SPEC-design-system-v2-migration R4 — the registry link button; 44px
          tall at every pointer, like the bar it sits in. */}
      <Button variant="link" className="attention-filter-banner-all min-h-11 shrink-0" onClick={onShowAll}>
        Show all apps
      </Button>
    </div>
  );
}
