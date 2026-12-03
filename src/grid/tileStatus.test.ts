// SPEC-tile-density §status-line — the compact/list tile's second line. These are
// the RED tests for the ONE real constraint (OQ-6): GET /api/services carries no
// response time today, so the line must DEGRADE GRACEFULLY — the state word always
// renders, the latency is appended only when the field is present, and no
// fabricated placeholder ("-- ms") is ever shown (AC-DEN-009/010). Pure function,
// clock injected, so every case is deterministic.
import { describe, expect, it } from 'vitest';
import type { Service } from '../api';
import { formatLatency, outageMinutes, outageSince, tileStatusLine, tileStatusParts } from './tileStatus';
import { attentionList } from '../app/attention';

// A minimal service; `over` overrides status / responseTimeMs / uptimeChecks.
function svc(over: Partial<Service>): Service {
  return {
    id: 's',
    slug: 's',
    name: 'Grafana',
    description: '',
    url: 'https://x.test',
    icon: '',
    status: 'UP',
    favorite: false,
    iconLight: false,
    iconDark: false,
    ...over,
  };
}

const NOW = Date.parse('2026-09-12T12:00:00Z');

describe('SPEC-tile-density — tileStatusLine', () => {
  it('AC-DEN-009 — UP with no response time renders the state word ALONE (no placeholder)', () => {
    const line = tileStatusLine(svc({ status: 'UP' }), NOW);
    expect(line).toBe('Online');
    // The forbidden fabrications never appear.
    expect(line).not.toContain('ms');
    expect(line).not.toContain('--');
  });

  it('AC-DEN-010 — UP with responseTimeMs present appends the latency, no other change', () => {
    expect(tileStatusLine(svc({ status: 'UP', responseTimeMs: 41 }), NOW)).toBe('Online · 41 ms');
    expect(tileStatusLine(svc({ status: 'UP', responseTimeMs: 63 }), NOW)).toBe('Online · 63 ms');
  });

  it('AC-DEN-011 — DEGRADED reads "Slow" on the line; latency appends when present', () => {
    expect(tileStatusLine(svc({ status: 'DEGRADED' }), NOW)).toBe('Slow');
    expect(tileStatusLine(svc({ status: 'DEGRADED', responseTimeMs: 1900 }), NOW)).toBe('Slow · 1.9 s');
    expect(tileStatusLine(svc({ status: 'DEGRADED', responseTimeMs: 2400 }), NOW)).toBe('Slow · 2.4 s');
  });

  it('AC-DEN-012 — DOWN reads "Down" and derives the outage duration from uptimeChecks', () => {
    // Newest successful check was 6 minutes before NOW → "Down · 6m" (#821).
    const sixMinAgo = new Date(NOW - 6 * 60_000).toISOString();
    const line = tileStatusLine(
      svc({ status: 'DOWN', uptimeChecks: [{ success: true, timestamp: sixMinAgo }, { success: false, timestamp: new Date(NOW).toISOString() }] }),
      NOW,
    );
    expect(line).toBe('Down · 6m');
  });

  it('AC-DEN-012 — DOWN with no successful check to measure from reads "Down" alone', () => {
    expect(tileStatusLine(svc({ status: 'DOWN' }), NOW)).toBe('Down');
    expect(
      tileStatusLine(svc({ status: 'DOWN', uptimeChecks: [{ success: false, timestamp: new Date(NOW).toISOString() }] }), NOW),
    ).toBe('Down');
  });

  it('AC-DEN-012 — NOT_MONITORED reads "Not monitored" and never shows a latency', () => {
    expect(tileStatusLine(svc({ status: 'NOT_MONITORED', responseTimeMs: 41 }), NOW)).toBe('Not monitored');
  });

  it('UNKNOWN degrades to the neutral "Unknown" word', () => {
    expect(tileStatusLine(svc({ status: 'UNKNOWN' }), NOW)).toBe('Unknown');
  });

  it('formatLatency renders sub-second as ms and ≥1s as one-decimal seconds', () => {
    expect(formatLatency(41)).toBe('41 ms');
    expect(formatLatency(999)).toBe('999 ms');
    expect(formatLatency(1000)).toBe('1.0 s');
    expect(formatLatency(1900)).toBe('1.9 s');
    expect(formatLatency(2449)).toBe('2.4 s');
  });
});

// SPEC-health-triage §5 — one helper, `outageSince`, for the tile's
// "Down · 6m" and the health chip's "down 6m" (the two-surfaces rule).
describe('SPEC-health-triage — outageSince (TC-005)', () => {
  const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
  const checks = (...c: [boolean, number][]) => c.map(([success, min]) => ({ success, timestamp: at(min) }));

  it('the newest success is the start; not an at-least', () => {
    const s = svc({ status: 'DOWN', uptimeChecks: checks([true, 20], [true, 6], [false, 5], [false, 0]) });
    expect(outageSince(s)).toEqual({ since: NOW - 6 * 60_000, atLeast: false });
  });

  it('no success in the window: the oldest check, as an at-least', () => {
    const s = svc({ status: 'DOWN', uptimeChecks: checks([false, 20], [false, 10], [false, 0]) });
    expect(outageSince(s)).toEqual({ since: NOW - 20 * 60_000, atLeast: true });
  });

  it('no checks, or a bad timestamp: null', () => {
    expect(outageSince(svc({ status: 'DOWN' }))).toBeNull();
    expect(outageSince(svc({ status: 'DOWN', uptimeChecks: [] }))).toBeNull();
    expect(outageSince(svc({ status: 'DOWN', uptimeChecks: [{ success: true, timestamp: 'nope' }] }))).toBeNull();
    expect(outageSince(svc({ status: 'DOWN', uptimeChecks: [{ success: false, timestamp: 'nope' }] }))).toBeNull();
  });

  it('window failed: the tile says the oldest check\'s age with "+" (OQ-7a), never a fixed window', () => {
    const oneMin = svc({ status: 'DOWN', uptimeChecks: checks([false, 20], [false, 0]) });
    expect(tileStatusLine(oneMin, NOW)).toBe('Down · 20m+');
    const demo = svc({ status: 'DOWN', uptimeChecks: checks([false, 100], [false, 0]) });
    expect(tileStatusLine(demo, NOW)).toBe('Down · 1h+');
    const fresh = svc({ status: 'DOWN', uptimeChecks: [{ success: false, timestamp: new Date(NOW - 30_000).toISOString() }] });
    expect(tileStatusLine(fresh, NOW)).toBe('Down');
  });

  it('tile and chip say the same time in the same words for the same service and clock (AC-005, #821)', () => {
    for (const s of [
      svc({ name: 'A', status: 'DOWN', uptimeChecks: checks([true, 6], [false, 0]) }),
      svc({ name: 'B', status: 'DOWN', uptimeChecks: checks([false, 20], [false, 0]) }),
      svc({ name: 'C', status: 'DOWN', uptimeChecks: checks([true, 45], [false, 0]) }),
      svc({ name: 'D', status: 'DOWN', uptimeChecks: checks([true, 125], [false, 0]) }),
      svc({ name: 'E', status: 'DOWN', uptimeChecks: checks([true, 1560], [false, 0]) }),
      svc({ name: 'F', status: 'DOWN', uptimeChecks: checks([false, 100], [false, 0]) }),
    ]) {
      const tile = tileStatusLine(s, NOW).replace(/^Down · /, '');
      const chip = attentionList([s], NOW)[0].short.replace(/^down /, '');
      expect(tile).toBe(chip);
    }
  });
});

// #821 (Kare) — the tile rolls the outage up like the chip: floored minutes,
// then hours, then days, with "+" when the whole window failed. "Down ·
// 1560 min" made you do arithmetic, and next to "down 1d" read as a second
// number.
describe('SPEC-health-triage — the tile\'s outage rolls up like the chip (#821)', () => {
  const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
  const down = (min: number, failed = false) =>
    svc({
      status: 'DOWN',
      uptimeChecks: failed
        ? [{ success: false, timestamp: at(min) }, { success: false, timestamp: at(0) }]
        : [{ success: true, timestamp: at(min) }, { success: false, timestamp: at(0) }],
    });

  it('minutes under an hour: 6m', () => {
    expect(tileStatusLine(down(6), NOW)).toBe('Down · 6m');
    expect(tileStatusLine(down(59), NOW)).toBe('Down · 59m');
  });
  it('hours under a day, floored: 2h', () => {
    expect(tileStatusLine(down(60), NOW)).toBe('Down · 1h');
    expect(tileStatusLine(down(125), NOW)).toBe('Down · 2h');
    expect(tileStatusLine(down(24 * 60 - 1), NOW)).toBe('Down · 23h');
  });
  it('then days, floored: 1560 min is 1d', () => {
    expect(tileStatusLine(down(1560), NOW)).toBe('Down · 1d');
    expect(tileStatusLine(down(3 * 24 * 60 + 600), NOW)).toBe('Down · 3d');
  });
  it('a failed window: the oldest check\'s age, rolled up, plus "+"', () => {
    expect(tileStatusLine(down(20, true), NOW)).toBe('Down · 20m+');
    expect(tileStatusLine(down(100, true), NOW)).toBe('Down · 1h+');
    expect(tileStatusLine(down(1560, true), NOW)).toBe('Down · 1d+');
  });
  it('under a minute: just "Down", never "0m"', () => {
    expect(tileStatusLine(down(0), NOW)).toBe('Down');
  });
});

// Review of #797: the tile and the chip count minutes with one helper, so a
// later rounding or clamping change can't land in only one of them (AC-005).
describe('SPEC-health-triage — outageMinutes (AC-005)', () => {
  const since = Date.parse('2026-11-29T10:00:00Z');
  it('floors whole minutes since the start, never below 0', () => {
    expect(outageMinutes({ since, atLeast: false }, since + 59_999)).toBe(0);
    expect(outageMinutes({ since, atLeast: false }, since + 6 * 60_000 + 59_000)).toBe(6);
    expect(outageMinutes({ since, atLeast: true }, since + 1560 * 60_000)).toBe(1560);
    expect(outageMinutes({ since, atLeast: false }, since - 5 * 60_000)).toBe(0);
  });
});

// SPEC-design-system-v2-migration R5 (U-1, §3.1) — the line's parts: the tier,
// its symbol (with U+FE0E) and word, the detail after the " · ".
describe('R5 — tileStatusParts', () => {
  it('names the tier, symbol and word for each status', () => {
    const p = (status: Service['status'], extra: Partial<Service> = {}) => tileStatusParts(svc({ status, ...extra }), NOW);
    expect(p('UP', { responseTimeMs: 84 })).toEqual({ tier: 'ok', glyph: '✓︎', word: 'Online', detail: '84 ms' });
    expect(p('DEGRADED', { responseTimeMs: 2380 })).toEqual({ tier: 'slow', glyph: '▲︎', word: 'Slow', detail: '2.4 s' });
    expect(p('DOWN')).toEqual({ tier: 'down', glyph: '✕︎', word: 'Down', detail: null });
    expect(p('NOT_MONITORED', { responseTimeMs: 41 })).toEqual({ tier: 'unknown', glyph: '?︎', word: 'Not monitored', detail: null });
    expect(p('UNKNOWN')).toEqual({ tier: 'none', glyph: '?︎', word: 'Unknown', detail: null });
  });
});
