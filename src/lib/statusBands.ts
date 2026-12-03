import type { ServiceStatus } from '../api';

// Each App Grid box header's status bar banding (SPEC-group-header-collapse
// §3.2, AC-003). SPEC-design-system-v2-migration R4 moved the health panel to
// the design system's status meter (Down / Slow / Online / No status, slow in
// amber), so this module now serves only the header bar, and R5 replaces that
// bar with one status badge per group. Until R5 the bar still bands DEGRADED
// red.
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

// The colour class per status (`.health-tick-*`, index.css), semantic only and
// accent-independent.
export const tickClass: Record<ServiceStatus, string> = {
  UP: 'health-tick-up',
  DOWN: 'health-tick-down',
  DEGRADED: 'health-tick-down',
  UNKNOWN: 'health-tick-idle',
  NOT_MONITORED: 'health-tick-idle',
};

// The class for each band, in band order, taken from tickClass so the two can
// never drift.
export const BAND_CLASS: readonly [string, string, string] = [tickClass.UP, tickClass.UNKNOWN, tickClass.DOWN];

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

// bandCounts counts apps per band: [green, gray, red].
export function bandCounts(statuses: readonly string[]): [number, number, number] {
  const c: [number, number, number] = [0, 0, 0];
  for (const s of statuses) c[bandOf(s)] += 1;
  return c;
}

export const BAR_WIDTH_PX = 64;
export const MIN_BAND_PX = 4;

// bandWidths — §3.2's formula. Each non-empty band gets MIN_BAND_PX, so one red
// app always shows; the rest of the bar is shared among the non-empty bands by
// app count: width = 4 + (64 − 4 × bands) × count / total. An empty band is 0.
// The widths always sum to exactly `total` (when any band is non-empty), so the
// bar never overflows or clips (AC-002).
export function bandWidths(
  counts: readonly [number, number, number],
  total: number = BAR_WIDTH_PX,
): [number, number, number] {
  const apps = counts[0] + counts[1] + counts[2];
  if (apps === 0) return [0, 0, 0];
  const bands = counts.filter((n) => n > 0).length;
  const share = total - MIN_BAND_PX * bands;
  return counts.map((n) => (n > 0 ? MIN_BAND_PX + (share * n) / apps : 0)) as [number, number, number];
}

// SPEC-242 §5 — the per-tile status pip's human labels (AppGrid's aria-label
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
