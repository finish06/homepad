import type { Service } from '../api';
import type { MeterState } from '@/components/local/status-meter';
import { CHECK_RESULT, checkResult, fmtUptime, formatLatency, outageSpoken, tileStatusParts, type CheckResult, type TileTier } from './tileStatus';

// SPEC-tile-status-history §5.1 — what the status panel draws, worked out from
// the Service already in memory (D-3: no fetch). Pure, so every word of §6.2
// and every edge of §8 is unit-tested without a DOM. The panel only lays it
// out. It reuses the tile's own helpers (tileStatusParts, outageSince,
// outageDuration, formatLatency, fmtUptime), so the panel, the tile and the
// Health chip can't disagree.

export type PanelRole = 'admin' | 'member';

export type PanelCheck = {
  // Local, 24-hour; with the date when it isn't today; '' for a bad stamp.
  time: string;
  result: CheckResult;
  glyph: string;
  word: 'Passed' | 'Slow' | 'Failed';
  // The check's response time, or '—' when the API sent none.
  ms: string;
  // The row in words, for a screen reader: "13:39, Failed, no response time".
  label: string;
};

export type PanelWindow = { key: '24h' | '7d' | '30d'; label: string; value: string | null; spoken: string };

export type PanelModel = {
  tier: TileTier;
  glyph: string;
  word: string;
  detail: string | null;
  // Not monitored only: what this person can do about it (AC-019).
  hint: string | null;
  // Not monitored and Unknown: the copy panel, no empty boxes (AC-019, AC-020).
  empty: 'not-monitored' | 'unknown' | null;
  // Whether the uptime, response, strip and list sections are drawn.
  showHistory: boolean;
  windows: PanelWindow[];
  responseTime: string | null;
  lastCheck: { time: string; ago: string } | null;
  // Newest first (the list).
  checks: PanelCheck[];
  // Oldest first, one per check (the strip, newest on the right).
  stripCells: MeterState[];
  // "Last 20 checks: 19 passed, 1 failed; latest passed" (AC-015).
  stripLabel: string;
  // "Last 20 checks", or "4 checks so far".
  caption: string;
  // "12:04 → 13:39", or null when either end has no time.
  range: string | null;
};

export type PanelOptions = {
  nowMs: number;
  // statusDegradedMs, the "Slow" threshold (GET /api/system/config).
  degradedMs: number;
  role: PanelRole;
  // Tests only: the app shows local time.
  timeZone?: string;
};

const WINDOWS: { key: PanelWindow['key']; label: string }[] = [
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
];

// The Slow threshold in the detail's words: "1 s", "1.5 s", "800 ms".
function thresholdWords(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${Number((ms / 1000).toFixed(1))} s`;
}

// One formatter per model build (not per call: the model formats up to 40
// times), and none kept between builds, so a change of zone is never missed.
function formatter(timeZone?: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function parts(ms: number, f: Intl.DateTimeFormat) {
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, date: `${p.month} ${p.day}`, hm: `${p.hour}:${p.minute}` };
}

// AC-011 — "13:39" today, "Dec 4, 23:55" on another day, '' for a bad stamp.
function checkTime(ts: string, today: string, f: Intl.DateTimeFormat): string {
  const t = Date.parse(ts);
  if (Number.isNaN(t)) return '';
  const p = parts(t, f);
  return p.day === today ? p.hm : `${p.date}, ${p.hm}`;
}

export function clockTime(ms: number, timeZone?: string): string {
  return parts(ms, formatter(timeZone)).hm;
}

function ago(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ago`;
}

function detailFor(service: Service, o: PanelOptions): string | null {
  const ms = service.responseTimeMs;
  const latency = typeof ms === 'number' && Number.isFinite(ms) ? formatLatency(ms) : null;
  switch (service.status) {
    case 'UP':
      return latency ? `Answered in ${latency}` : null;
    case 'DEGRADED': {
      const rule = `Slow means over ${thresholdWords(o.degradedMs)}.`;
      return latency ? `Answered in ${latency}. ${rule}` : rule;
    }
    case 'DOWN': {
      const spoken = outageSpoken(service, o.nowMs);
      return spoken ? `Down for ${spoken}` : null;
    }
    case 'NOT_MONITORED':
      return "homepad doesn't check this app, so there's no history.";
    default:
      return "homepad has no result for this app yet. That's normal for a few minutes after a check is added. If it lasts, Gatus may not know this app's key.";
  }
}

function summary(head: string, results: CheckResult[]): string {
  const count = (r: CheckResult) => results.filter((x) => x === r).length;
  const said = (['passed', 'slow', 'failed'] as const).filter((r) => count(r) > 0).map((r) => `${count(r)} ${r}`);
  const latest = results[results.length - 1];
  return `${head}: ${said.join(', ')}; latest ${latest}`;
}

export function buildPanelModel(service: Service, o: PanelOptions): PanelModel {
  const fmt = formatter(o.timeZone);
  // Once per build, not once per check.
  const today = parts(o.nowMs, fmt).day;
  const tile = tileStatusParts(service, o.nowMs);
  const raw = service.uptimeChecks ?? [];
  const results = raw.map(checkResult);
  const empty = service.status === 'NOT_MONITORED' ? 'not-monitored' : service.status === 'UNKNOWN' ? 'unknown' : null;
  const n = raw.length;
  const caption = n >= 20 ? `Last ${n} checks` : `${n} check${n === 1 ? '' : 's'} so far`;
  const checks = raw
    .map((c, i): PanelCheck => {
      const result = results[i];
      const time = checkTime(c.timestamp, today, fmt);
      const ms = typeof c.durationMs === 'number' ? formatLatency(c.durationMs) : '—';
      const r = CHECK_RESULT[result];
      const label = [time, r.word, ms === '—' ? 'no response time' : ms].filter(Boolean).join(', ');
      return { time, result, glyph: r.glyph, word: r.word, ms, label };
    })
    .reverse();
  const newest = n ? Date.parse(raw[n - 1].timestamp) : NaN;
  const oldest = n ? Date.parse(raw[0].timestamp) : NaN;
  const windows = WINDOWS.map(({ key, label }): PanelWindow => {
    const v = service.uptimeWindows?.[key];
    const value = typeof v === 'number' && Number.isFinite(v) ? fmtUptime(v) : null;
    return { key, label, value, spoken: `${label}: ${value ?? 'no data yet'}` };
  });
  const rt = service.responseTimeMs;
  return {
    tier: tile.tier,
    glyph: tile.glyph,
    word: tile.word,
    detail: detailFor(service, o),
    hint:
      empty === 'not-monitored'
        ? o.role === 'admin'
          ? 'To start checking it, add a Gatus key when you edit the app.'
          : 'An admin can turn on checks for it.'
        : null,
    empty,
    // Not monitored never has history; Unknown shows any checks it has.
    showHistory: empty === 'not-monitored' ? false : empty === 'unknown' ? n > 0 : true,
    windows,
    responseTime: typeof rt === 'number' && Number.isFinite(rt) ? formatLatency(rt) : null,
    lastCheck: Number.isNaN(newest) ? null : { time: parts(newest, fmt).hm, ago: ago(o.nowMs - newest) },
    checks,
    stripCells: results.map((r) => CHECK_RESULT[r].meter),
    stripLabel: n ? summary(caption, results) : `${caption}`,
    caption,
    range: Number.isNaN(newest) || Number.isNaN(oldest) ? null : `${parts(oldest, fmt).hm} → ${parts(newest, fmt).hm}`,
  };
}

// The Health card's red threshold (StatusBar.tsx §4.2 staleness(): red past
// 15 min). Its verdict and this line go stale at the same moment.
export const STALE_AFTER_MS = 15 * 60_000;

// AC-014 — the panel's last line: when homepad last heard from the API, or
// the stale words in the same one line. Null before the first load.
export function updatedLine(lastUpdatedAt: number | null, nowMs: number, timeZone?: string): { stale: boolean; text: string } | null {
  if (lastUpdatedAt == null) return null;
  const age = nowMs - lastUpdatedAt;
  if (age > STALE_AFTER_MS) {
    return { stale: true, text: `◷︎ Status may be out of date (last updated ${Math.floor(age / 60_000)} min ago)` };
  }
  return { stale: false, text: `Updated ${clockTime(lastUpdatedAt, timeZone)}` };
}
