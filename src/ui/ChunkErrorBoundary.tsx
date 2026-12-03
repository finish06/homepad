import { AuthAction, AuthCard, AuthMain, AuthSubtitle } from '../app/authCard';
import { Component, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import Modal from './Modal';
import { trapTab } from './trapTab';
import { reloadPage } from '../lib/reload';

// SPEC-ui-cleanup-18.3.0 AC-004 (#341) — the boundary around each lazy chunk.
//
// Every overlay and link screen is a React.lazy chunk behind <Suspense>. If the
// chunk fails to load (network drop, a deploy swapped the asset names mid
// session), the import rejects and React throws to the nearest error boundary.
// Without one, the whole app unmounts. This boundary catches it and shows a
// small dialog instead, so the dashboard behind it keeps working.
//
// Retry means a reload: React.lazy caches the rejected promise, so rendering
// the same lazy component again would fail again without a new fetch.
//
//   onClose  — an overlay: the dialog offers Close (the overlay's own exit) and Reload.
//   (none)   — a full screen (Join, reset link): the message and Reload only.
//   silent   — decoration (the glance strip): render nothing.
//   fallback — a control in place (the header menus): render this instead,
//              for a chunk that failed to load only; any other error goes on
//              to the next boundary up, as it would without this one.

type Props = { children: ReactNode; onClose?: () => void; silent?: boolean; fallback?: ReactNode };

// A dynamic import() that failed, as Chromium, Firefox and Safari word it.
export function isChunkLoadError(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(m);
}

export default class ChunkErrorBoundary extends Component<Props, { failed: boolean; error?: unknown }> {
  state: { failed: boolean; error?: unknown } = { failed: false };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.silent) return null;
    if (this.props.fallback !== undefined) {
      if (!isChunkLoadError(this.state.error)) throw this.state.error;
      return this.props.fallback;
    }
    if (this.props.onClose) return <LoadFailedDialog onClose={this.props.onClose} />;
    return (
      <AuthMain footer={false}>
        <AuthCard className="auth-card" role="alert" data-testid="chunk-error">
          <p className="auth-title text-base font-semibold text-card-foreground">{TITLE}</p>
          <AuthSubtitle className="mt-1">{BODY}</AuthSubtitle>
          <AuthAction onClick={reloadPage}>Reload</AuthAction>
        </AuthCard>
      </AuthMain>
    );
  }
}

const TITLE = "Couldn't load this";
const BODY = 'Check your connection, then reload the page.';

// The small alertdialog card: focus starts on Close, Tab stays inside, Escape
// closes. SPEC-design-system-v2-migration R10 — drawn like the registry
// `dialog` (the --background veil, a --popover card with a --border edge,
// registry buttons), but on homepad's Modal shell, not Base UI's Dialog: this
// boundary is in the entry, and it is what shows when a chunk could not be
// fetched, so it cannot wait on a chunk itself. With Base UI's dialog in the
// entry (this card and the then-eager alert history), R10's draft measured the
// entry at 162,889 B gzip against 143,010 B without it.
function LoadFailedDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return createPortal(
    <Modal onDismiss={onClose} overlayClassName="fixed inset-0 z-80 flex items-center justify-center bg-background/80 p-4">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        data-testid="chunk-error"
        className="grid w-full max-w-sm gap-4 rounded-xl border border-border bg-popover p-6 text-sm text-popover-foreground shadow-lg"
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.stopPropagation();
            trapTab(e, dialogRef.current);
          }
        }}
      >
        <div className="flex flex-col gap-2">
          <h3 id={titleId} className="font-display text-lg leading-7 font-semibold">
            {TITLE}
          </h3>
          <p id={bodyId} className="text-muted-foreground">
            {BODY}
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button ref={closeRef} type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="button" onClick={reloadPage}>
            Reload
          </Button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
