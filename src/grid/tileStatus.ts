import type { Service, UptimeCheck } from '../api';

// SPEC-tile-density §status-line — the compact/list tile's second line ("Online ·
// 41 ms", "Slow · 1.9 s", "Down · 6m", "Not monitored").
//
// The latency comes from Service.responseTimeMs, which GET /api/services sends
// whenever the latest check carried a duration (it is left out, never 0,
// otherwise). The line renders the state word always and appends the latency
// ONLY when the field is present: it never fabricates a value and never shows
// a placeholder like "-- ms" (AC-DEN-009/010).

// formatLatency — sub-second as "N ms"; ≥1s as one-decimal seconds ("1.9 s"),
// matching the v16 artboard (41 ms, 1.9 s, 2.4 s).
export function formatLatency(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

// SPEC-health-triage §5 — outageSince: when a DOWN service was last seen up,
// from the uptime checks we already have (there is no "down since" field).
// uptimeChecks is oldest-first, so scan from the end for the newest success.
// That is the start; it overstates by at most one check interval. With no
// success in the window, the oldest check is the start and it is an
// at-least ("down 20m+"): the window is 20 checks, and Homepad doesn't set the
// interval, so no window length is ever assumed. No checks or a bad
// timestamp: null. The tile's line and the health chip both call this, so they
// can't disagree (AC-005).
export type OutageSince = { since: number; atLeast: boolean };

export function outageSince(service: Service): OutageSince | null {
  const checks = service.uptimeChecks;
  if (!checks || checks.length === 0) return null;
  for (let i = checks.length - 1; i >= 0; i--) {
    if (checks[i].success) {
      const t = Date.parse(checks[i].timestamp);
      return Number.isNaN(t) ? null : { since: t, atLeast: false };
    }
  }
  const t = Date.parse(checks[0].timestamp);
  return Number.isNaN(t) ? null : { since: t, atLeast: true };
}

// Whole minutes since the outage started, floored, never below 0 (a clock a
// little behind the checks). The one count for the tile and the chip
// (AC-005): each only picks its own units.
export function outageMinutes(o: OutageSince, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - o.since) / 60_000));
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

// The outage time in the chip's words, for the tile and the chip alike
// (#821): outageMinutes rolled up and floored, never rounded up: minutes
// under an hour, hours under a day, then days. `short` is what they show
// ("6m", "2h", "1d"), `spoken` the same in words ("6 minutes", "1 day").
// Under a minute: null, so neither ever says "0m". It lives here, not in
// src/app/attention.ts, because attention.ts already imports this file.
export function outageDuration(m: number): { short: string; spoken: string } | null {
  if (m < 1) return null;
  if (m < 60) return { short: `${m}m`, spoken: plural(m, 'minute') };
  const h = Math.floor(m / 60);
  if (h < 24) return { short: `${h}h`, spoken: plural(h, 'hour') };
  const d = Math.floor(h / 24);
  return { short: `${d}d`, spoken: plural(d, 'day') };
}

// SPEC-design-system-v2-migration R5 (U-1, §3.1) — the line as its parts: the
// tier, its symbol (U+FE0E, so iOS draws text, not an emoji) and word, and the
// detail after the " · ". The tile draws the symbol and word in the tier's text
// colour; tileStatusLine is the same words as one string.
export type TileTier = 'ok' | 'slow' | 'down' | 'unknown' | 'none';

export type TileStatusParts = { tier: TileTier; glyph: string; word: string; detail: string | null };

export function tileStatusParts(service: Service, nowMs: number): TileStatusParts {
  const ms = service.responseTimeMs;
  const latency = typeof ms === 'number' && Number.isFinite(ms) ? formatLatency(ms) : null;
  switch (service.status) {
    case 'UP':
      return { tier: 'ok', glyph: '✓\uFE0E', word: 'Online', detail: latency };
    case 'DEGRADED':
      // OQ-8 — "Slow" is the tile's word ONLY; the status glyph's aria-label and
      // title keep "DEGRADED" (assistive output is unchanged).
      return { tier: 'slow', glyph: '▲\uFE0E', word: 'Slow', detail: latency };
    case 'DOWN': {
      // #821 — the chip's units: "6m / 2h / 1d", and "20m+" when the whole
      // window failed (OQ-7a). Same minutes (outageSince, AC-005), same rollup
      // (outageDuration), so tile and chip can't disagree. U-1: the word is
      // "Down", the meter's and the badge's word.
      const o = outageSince(service);
      const d = o ? outageDuration(outageMinutes(o, nowMs)) : null;
      return { tier: 'down', glyph: '✕\uFE0E', word: 'Down', detail: o && d ? `${d.short}${o.atLeast ? '+' : ''}` : null };
    }
    case 'NOT_MONITORED':
      return { tier: 'unknown', glyph: '?\uFE0E', word: 'Not monitored', detail: null };
    default:
      return { tier: 'none', glyph: '?\uFE0E', word: 'Unknown', detail: null };
  }
}

// fmtUptime renders a fraction (0..1) as a glanceable percentage (uptime-windows
// AC-U07): exactly 100% drops the decimal; everything else shows one decimal,
// rounded nearest. The tile's line and the status panel share it
// (SPEC-tile-status-history AC-010).
export function fmtUptime(v: number): string {
  const rounded = (v * 100).toFixed(1);
  // Round first, then check the boundary: a value like 0.9995 rounds to "100.0",
  // which should read "100%" (no decimal) — not "100.0%".
  return parseFloat(rounded) >= 100 ? '100%' : `${rounded}%`;
}

// SPEC-tile-status-history — one check's result: a failure, a pass the API
// marked slow (AC-037), or a pass. The tile's strip, its words and the status
// panel's list all read this, so they can't disagree.
export type CheckResult = 'passed' | 'slow' | 'failed';

export function checkResult(c: UptimeCheck): CheckResult {
  if (!c.success) return 'failed';
  return c.slow ? 'slow' : 'passed';
}

export const CHECK_RESULT: Record<CheckResult, { glyph: string; word: 'Passed' | 'Slow' | 'Failed'; meter: 'ok' | 'slow' | 'down' }> = {
  passed: { glyph: '✓\uFE0E', word: 'Passed', meter: 'ok' },
  slow: { glyph: '▲\uFE0E', word: 'Slow', meter: 'slow' },
  failed: { glyph: '✕\uFE0E', word: 'Failed', meter: 'down' },
};

// The outage in words for a DOWN service ("6 minutes", "at least 1 hour"),
// or null with no checks or under a minute. The status button's name and the
// panel's "Down for …" both say it this way (AC-003, AC-018).
export function outageSpoken(service: Service, nowMs: number): string | null {
  const o = outageSince(service);
  const d = o ? outageDuration(outageMinutes(o, nowMs)) : null;
  return o && d ? `${o.atLeast ? 'at least ' : ''}${d.spoken}` : null;
}

// SPEC-tile-status-history AC-003 — the status button's name: "Status for
// Sonarr: Down, 6 minutes". The detail in words (the tile's "6m" spoken, "20m+"
// as "at least 20 minutes"), so it still says the status when a widget line
// has taken the status line's place.
export function statusButtonName(service: Service, nowMs: number): string {
  const p = tileStatusParts(service, nowMs);
  const detail = service.status === 'DOWN' ? outageSpoken(service, nowMs) : p.detail;
  return `Status for ${service.name}: ${p.word}${detail ? `, ${detail}` : ''}`;
}

export function tileStatusLine(service: Service, nowMs: number): string {
  const p = tileStatusParts(service, nowMs);
  return p.detail ? `${p.word} · ${p.detail}` : p.word;
}
