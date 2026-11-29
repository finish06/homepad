import type { Service } from '../api';

// SPEC-tile-density §status-line — the compact/list tile's second line ("Online ·
// 41 ms", "Slow · 1.9 s", "Offline · 6 min", "Not monitored").
//
// THE ONE REAL CONSTRAINT (OQ-6): GET /api/services carries no response time today
// (Service.responseTimeMs is optional and currently absent). So the line DEGRADES
// GRACEFULLY — it renders the state word always and appends the latency ONLY when
// the field is present. It never fabricates a value and never shows a placeholder
// like "-- ms". When the API later starts returning responseTimeMs, the latency
// simply appears with no other frontend change (AC-DEN-009/010).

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

export function tileStatusLine(service: Service, nowMs: number): string {
  const ms = service.responseTimeMs;
  const latency = typeof ms === 'number' && Number.isFinite(ms) ? formatLatency(ms) : null;
  switch (service.status) {
    case 'UP':
      return latency ? `Online · ${latency}` : 'Online';
    case 'DEGRADED':
      // OQ-8 — "Slow" is the tile status-line label ONLY; the pip's aria-label and
      // title keep "DEGRADED" (assistive output is unchanged).
      return latency ? `Slow · ${latency}` : 'Slow';
    case 'DOWN': {
      // Minutes on the tile at any length ("Offline · 1560 min"), the chip
      // rolls up to hours and days ("down 1d"): both are the same minutes
      // from outageSince (AC-005); the units are the two specs' own
      // (SPEC-tile-density's line, SPEC-health-triage §4.1 and OQ-7a).
      const o = outageSince(service);
      const mins = o ? outageMinutes(o, nowMs) : 0;
      return o && mins >= 1 ? `Offline · ${mins}${o.atLeast ? '+' : ''} min` : 'Offline';
    }
    case 'NOT_MONITORED':
      return 'Not monitored';
    default:
      return 'Unknown';
  }
}
