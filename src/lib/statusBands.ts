import type { ServiceStatus } from '../api';

// The status banding behind the health panel's and the grid's "down" rule
// (SPEC-group-header-collapse §3.3, SPEC-health-triage §4.4). The group header's
// status bar and its band widths went in SPEC-design-system-v2-migration R5: a
// status badge replaced it (U-2).
//
// Three bands only, healthy-first (SPEC-v24 §3.2, §8.B): 0 GREEN (UP), 1 GRAY
// (NOT_MONITORED + UNKNOWN: unobservable, not known-down), 2 RED (DOWN +
// DEGRADED). DEGRADED reads red, not amber: amber is the LED's and the tile
// pip's. Status hue never takes the service or category hue (#352).

export type Band = 0 | 1 | 2;

export const statusBand: Record<ServiceStatus, Band> = {
  UP: 0,
  NOT_MONITORED: 1,
  UNKNOWN: 1,
  DOWN: 2,
  DEGRADED: 2,
};

// bandOf maps any status string to its band. A status the client does not know
// (a newer server) is gray: unobservable, never claimed up or down.
export function bandOf(status: string): Band {
  return Object.prototype.hasOwnProperty.call(statusBand, status) ? statusBand[status as ServiceStatus] : 1;
}

// isDown is the health panel's "N down" rule: DOWN and DEGRADED both count
// (StatusBar's down chip, SPEC-group-header-collapse §3.3).
export function isDown(status: string): boolean {
  return bandOf(status) === 2;
}

// SPEC-242 §5 — the per-tile status mark's human labels (AppGrid's aria-label
// "status: {label}" and title). NOT_MONITORED is "not monitored" (absence of
// monitoring, not a failure — D-6); the rest are the raw state.
export const STATUS_LABEL: Record<ServiceStatus, string> = {
  UP: 'UP',
  DOWN: 'DOWN',
  DEGRADED: 'DEGRADED',
  UNKNOWN: 'UNKNOWN',
  NOT_MONITORED: 'not monitored',
};

// The status words, in the order the hidden status line reads them (AC-004):
// the tile pips' labels, lower-cased, so UNKNOWN is never called "not
// monitored" and DEGRADED never "down".
const STATUS_WORDS: readonly [ServiceStatus, string][] = (
  ['UP', 'DOWN', 'DEGRADED', 'UNKNOWN', 'NOT_MONITORED'] as const
).map((s) => [s, STATUS_LABEL[s].toLowerCase()]);

// statusLine — "2 up, 1 down, 1 degraded, 1 unknown, 1 not monitored". Zero
// counts are left out; an empty box gives "". A status the client does not know
// is read as "unknown", like its gray band.
export function statusLine(statuses: readonly string[]): string {
  const n = new Map<string, number>();
  for (const s of statuses) {
    const k = Object.prototype.hasOwnProperty.call(STATUS_LABEL, s) ? s : 'UNKNOWN';
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return STATUS_WORDS.filter(([s]) => n.get(s))
    .map(([s, word]) => `${n.get(s)} ${word}`)
    .join(', ');
}

// countPhrase — "1 app", "0 apps", "6 apps" (§3.2): the pill's accessible text
// and the announcement's count.
export function countPhrase(n: number): string {
  return n === 1 ? '1 app' : `${n} apps`;
}

// SPEC-design-system-v2-migration R5 (U-2) — the group header's one status
// badge: the worst state wins. "N down" counts DOWN only and "N slow" DEGRADED
// only (the badge names the tier its variant draws); "N up" when all is well;
// "N not monitored" (or "N unknown") for a group with nothing up, down or
// slow. Null for an empty box.
export type GroupBadge = { variant: 'down' | 'warn' | 'ok' | 'unknown'; text: string };

export function groupBadge(statuses: readonly string[]): GroupBadge | null {
  if (statuses.length === 0) return null;
  const n = (s: string) => statuses.filter((x) => x === s).length;
  const down = n('DOWN');
  const slow = n('DEGRADED');
  const up = n('UP');
  if (down > 0) return { variant: 'down', text: `${down} down` };
  if (slow > 0) return { variant: 'warn', text: `${slow} slow` };
  if (up > 0) return { variant: 'ok', text: `${up} up` };
  // Nothing up, down or slow: all not monitored, or still unknown.
  const all = statuses.length;
  return { variant: 'unknown', text: n('NOT_MONITORED') === all ? `${all} not monitored` : `${all} unknown` };
}
