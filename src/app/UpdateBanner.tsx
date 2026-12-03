// "New release available" banner — the UI-facing half of release awareness.
//
// Renders nothing until useReleaseCheck sees a deployed sha newer than this
// bundle's, then shows a quiet bottom-left pill: refresh now, or dismiss.
// Dismissal is per-sha, so the banner stays gone for THIS release but returns
// if yet another release ships while the tab is still open. Informational and
// never blocking — the dashboard keeps working underneath.
// SPEC-design-system-v2-migration R10 — the registry `alert` (info), floated
// bottom-left. A polite status, not role="alert": it is news, not an error.
import { useState } from 'react';
import { XIcon } from 'lucide-react';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useReleaseCheck } from './useReleaseCheck';

export default function UpdateBanner({ currentSha = __GIT_SHA__ }: { currentSha?: string }) {
  const next = useReleaseCheck(currentSha);
  const [dismissedSha, setDismissedSha] = useState<string | null>(null);

  if (!next || next.sha === dismissedSha) return null;

  return (
    <Alert
      variant="info"
      role="status"
      aria-live="polite"
      data-testid="update-banner"
      className="fixed bottom-4 left-4 z-50 flex w-auto max-w-[calc(100vw-2rem)] items-center gap-3 py-2 pr-2 shadow-lg [&>svg]:translate-y-0"
    >
      <AlertTitle className="font-normal">homepad v{next.version} is available.</AlertTitle>
      <Button type="button" size="sm" data-testid="update-banner-refresh" onClick={() => window.location.reload()}>
        Refresh
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Dismiss update notice"
        data-testid="update-banner-dismiss"
        onClick={() => setDismissedSha(next.sha)}
        className="size-8 text-current"
      >
        <XIcon aria-hidden="true" />
      </Button>
    </Alert>
  );
}
