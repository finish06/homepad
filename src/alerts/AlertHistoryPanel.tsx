// v17 §4 — the Alert History overlay. Lists captured status transitions
// newest-first with a from→to dot pair, a timestamp, and a new-tab Visit link.
// In-memory only; the event list is passed in from AlertHistoryProvider via Home.
// SPEC-design-system-v2-migration R10 — the registry `dialog` (Base UI: focus
// trap, scroll lock, Escape and outside press) with the `empty` state.
import { useRef } from 'react';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Empty, EmptyDescription } from '@/components/ui/empty';
import { safeHref } from '../lib/safeUrl';
import type { AlertEvent } from './alerts';
import { statusDotClass } from './alerts';
import type { ServiceStatus } from '../api';

// A relative "x ago" label for the row timestamp (AC-008c); the absolute
// HH:MM:SS rides along as the title so hover/long-press reveals the exact time.
function relativeTime(ts: number, now: number): string {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.floor(h / 24)} d ago`;
}

function StatusDot({ status }: { status: ServiceStatus }) {
  return (
    <span
      data-testid="alert-dot"
      data-status={status}
      aria-hidden="true"
      className={statusDotClass(status)}
    />
  );
}

function AlertRow({ event }: { event: AlertEvent }) {
  const now = Date.now();
  const abs = new Date(event.ts).toLocaleTimeString();
  return (
    <li data-testid="alert-row" className="flex min-h-12 items-center justify-between gap-3 rounded-md px-2.5 py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="max-w-[42vw] truncate font-medium text-popover-foreground sm:max-w-none">{event.serviceName}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5" aria-hidden="true">
          <StatusDot status={event.prevStatus} />
          <span className="text-xs text-muted-foreground">→</span>
          <StatusDot status={event.newStatus} />
        </span>
        {/* Status folded into accessible text — never colour alone. */}
        <span className="sr-only">
          {event.serviceName}: {event.prevStatus.toLowerCase()} to {event.newStatus.toLowerCase()}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <time
          data-testid="alert-time"
          className="text-xs whitespace-nowrap text-muted-foreground"
          dateTime={new Date(event.ts).toISOString()}
          title={abs}
        >
          {relativeTime(event.ts, now)}
        </time>
        <a
          className="text-xs font-medium whitespace-nowrap text-link underline-offset-4 hover:underline"
          href={safeHref(event.serviceUrl)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Visit ${event.serviceName}`}
        >
          Visit ↗
        </a>
      </div>
    </li>
  );
}

export default function AlertHistoryPanel({
  open,
  events,
  onClose,
}: {
  open: boolean;
  events: AlertEvent[];
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  if (!open) return null;

  // App unmounts the dialog on close (open=false renders nothing), so there is
  // no exit transition to wait for and the caller's onClose owns where focus
  // goes (the bell, AC-009).
  return (
    <Dialog
      open
      onOpenChange={(next, details) => {
        if (next) return;
        // The bell toggles the panel itself (AC-006): a press on it is not an
        // outside press, or the panel would close and the bell reopen it.
        const target = details.event?.target;
        if (target instanceof Element && target.closest('[data-testid="alert-bell"]')) return;
        onClose();
      }}
    >
      <DialogContent
        ref={panelRef}
        // AC-009 — focus lands on the panel itself, so keyboard users start
        // inside and Tab cycles its controls.
        initialFocus={panelRef}
        finalFocus={false}
        showCloseButton={false}
        aria-modal="true"
        aria-label="Alert History"
        className="flex max-h-[clamp(320px,75vh,560px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[640px]"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border py-2 pr-2 pl-4">
          <DialogTitle className="text-base leading-6">Alert History</DialogTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="alert-panel-close"
            aria-label="Close alert history"
            className="text-muted-foreground"
            onClick={onClose}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </header>

        {events.length === 0 ? (
          <Empty className="p-8 md:p-9">
            <EmptyDescription data-testid="alert-empty">
              No alerts yet. Status changes will appear here while this page is open.
            </EmptyDescription>
          </Empty>
        ) : (
          <ul role="list" className="m-0 list-none overflow-y-auto p-1.5">
            {events.map((e) => (
              <AlertRow key={e.id} event={e} />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
