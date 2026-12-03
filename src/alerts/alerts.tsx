// v17 §3 — Status Alert History. A session-persistent, in-memory ledger of the
// status transitions the v13 poller already detects, surfaced via a header bell
// with an unread badge. No backend, no localStorage: the log lives only for the
// current page session (AC-013) and resets on reload/logout.
//
// AlertHistoryProvider wraps Home (outside ServicesProvider, so the poller can
// call pushEvent via useAlertHistory). The hook is nullable on purpose — like
// useServicesContext — so AppHeader/the panel render in isolated tests without
// a provider.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import type { ServiceStatus } from '../api';

// One captured status-change event (§3 data model).
export interface AlertEvent {
  id: string;
  serviceId: string;
  serviceName: string;
  serviceUrl: string;
  prevStatus: ServiceStatus;
  newStatus: ServiceStatus;
  ts: number; // epoch-ms when the detecting poll completed
}

// AC-005 — the in-memory log holds at most this many events; the oldest is
// dropped when a newer one would overflow it.
export const MAX_EVENTS = 50;

export type AlertHistoryContextValue = {
  events: AlertEvent[]; // newest-first, ≤ MAX_EVENTS
  unreadCount: number; // events since the last clearBadge()
  pushEvent: (e: AlertEvent) => void;
  clearBadge: () => void;
};

const AlertHistoryContext = createContext<AlertHistoryContextValue | null>(null);

// §7 — the shared status→dot-class helper: the panel's transition dots and
// (since R10) the ⌘K launcher row's status dot.
// SPEC-design-system-v2-migration R10 — the status dot of the ⌘K launcher row
// and the alert history, on v2 tokens: the --success / --danger / --warning
// fills (3:1 graphics on --popover), --muted-foreground for "no check yet", and
// a dashed --muted-foreground rim with no fill for "not monitored". No glow.
// DOWN and DEGRADED differ by shape as well as colour, like the tile's pip
// (SPEC-ui-quick-wins AC-012): DOWN a diamond, DEGRADED a rounded square.
// Every state is the same 9px box with the same 1.5px border, so a row never
// moves when a status changes.
const DOT: Record<ServiceStatus, string> = {
  UP: 'rounded-full border-transparent bg-success',
  DOWN: 'rotate-45 rounded-[1.5px] border-transparent bg-danger',
  DEGRADED: 'rounded-[2px] border-transparent bg-warning',
  UNKNOWN: 'rounded-full border-transparent bg-muted-foreground',
  NOT_MONITORED: 'rounded-full border-dashed border-muted-foreground bg-transparent',
};

const DOT_BOX = 'inline-block size-[9px] shrink-0 border-[1.5px]';

export function statusDotClass(status: ServiceStatus): string {
  return `${DOT_BOX} ${DOT[status] ?? DOT.UNKNOWN}`;
}

export function AlertHistoryProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Prepend newest-first and apply the ring-buffer cap; bump the unread counter
  // (uncapped — the badge display clamps to "99+", AC-002).
  const pushEvent = useCallback((e: AlertEvent) => {
    setEvents((prev) => [e, ...prev].slice(0, MAX_EVENTS));
    setUnreadCount((n) => n + 1);
  }, []);

  // AC-007 — opening the panel marks everything read; the list is untouched.
  const clearBadge = useCallback(() => setUnreadCount(0), []);

  return (
    <AlertHistoryContext.Provider value={{ events, unreadCount, pushEvent, clearBadge }}>
      {children}
    </AlertHistoryContext.Provider>
  );
}

export function useAlertHistory(): AlertHistoryContextValue | null {
  return useContext(AlertHistoryContext);
}
