// #977 — a failed FIRST /api/services load: an error, never the empty state.
// The words and the Retry live here once, so the health panel and the grid
// area can't drift apart. Only one of them shows it at a time (App decides:
// the panel when the health widget is shown, the grid area when it isn't).
import { useRef, useState } from 'react';
import { useServicesContext, type ReloadResult } from '../services';
import { Button } from '@/components/ui/button';

export const LOAD_ERROR_HEADLINE = "Couldn't load services";
export const LOAD_ERROR_SUBLINE = "The server didn't send the list. Try again in a moment.";

// Retry refetches /api/services (the provider's reload): a GET every role may
// send, so a kid gets it too. Success leaves the error by itself. Offered only
// when the provider has a reload to run.
export function useServicesRetry() {
  const ctx = useServicesContext();
  const [retrying, setRetrying] = useState(false);
  // What a Retry that failed again said, for the polite live region (#977 r2):
  // without it a press that changes nothing gives no feedback at all.
  const [said, setSaid] = useState('');
  // #977 r4 — the guard is a ref: two presses before a re-render read the
  // same `retrying`, so state alone let both through.
  const busy = useRef(false);
  const reload = ctx?.reload;
  async function retry() {
    if (!reload || busy.current) return;
    busy.current = true;
    setRetrying(true);
    setSaid('');
    let ok: ReloadResult | void;
    try {
      ok = await reload();
    } catch {
      ok = false;
    } finally {
      busy.current = false;
      setRetrying(false);
    }
    // #977 r4 — 'unauthorized' (the session ended) is not a load failure: the
    // provider has told the app's sign-in path, so nothing is announced here.
    if (ok === false) {
      const at = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      setSaid(`Still couldn't load services. Last tried at ${at}.`);
    }
  }
  return { canRetry: reload != null, retrying, retry, said };
}

// Mounted with the error (empty), so the words that land in it later are read.
export function LoadRetryLive({ said }: { said: string }) {
  return (
    <span data-testid="load-retry-live" role="status" aria-live="polite" className="sr-only">
      {said}
    </span>
  );
}

export function LoadRetryButton({
  retrying,
  onRetry,
  testId,
}: {
  retrying: boolean;
  onRetry: () => void;
  testId?: string;
}) {
  // min-h-11 — 44px on every pointer.
  return (
    <Button type="button" data-testid={testId} className="min-h-11" disabled={retrying} onClick={onRetry}>
      {retrying ? 'Retrying…' : 'Retry'}
    </Button>
  );
}

// The grid area's copy of the error, for when the health panel isn't there
// to carry it (a kid's hidden health, or an adult who hid the widget).
export default function ServicesLoadError({ className }: { className?: string }) {
  const { canRetry, retrying, retry, said } = useServicesRetry();
  return (
    <div data-testid="grid-load-error" className={className}>
      <LoadRetryLive said={said} />
      <p className="text-base font-semibold text-foreground">{LOAD_ERROR_HEADLINE}</p>
      <p className="text-sm text-muted-foreground">{LOAD_ERROR_SUBLINE}</p>
      {canRetry && (
        <div className="mt-3">
          <LoadRetryButton testId="grid-load-retry" retrying={retrying} onRetry={() => void retry()} />
        </div>
      )}
    </div>
  );
}
