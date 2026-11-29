// SPEC-tile-density §status-line — the compact/list tile's second line. These are
// the RED tests for the ONE real constraint (OQ-6): GET /api/services carries no
// response time today, so the line must DEGRADE GRACEFULLY — the state word always
// renders, the latency is appended only when the field is present, and no
// fabricated placeholder ("-- ms") is ever shown (AC-DEN-009/010). Pure function,
// clock injected, so every case is deterministic.
import { describe, expect, it } from 'vitest';
import type { Service } from '../api';
import { formatLatency, outageMinutes, outageSince, tileStatusLine } from './tileStatus';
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

  it('AC-DEN-012 — DOWN reads "Offline" and derives the outage duration from uptimeChecks', () => {
    // Newest successful check was 6 minutes before NOW → "Offline · 6 min".
    const sixMinAgo = new Date(NOW - 6 * 60_000).toISOString();
    const line = tileStatusLine(
      svc({ status: 'DOWN', uptimeChecks: [{ success: true, timestamp: sixMinAgo }, { success: false, timestamp: new Date(NOW).toISOString() }] }),
      NOW,
    );
    expect(line).toBe('Offline · 6 min');
  });

  it('AC-DEN-012 — DOWN with no successful check to measure from reads "Offline" alone', () => {
    expect(tileStatusLine(svc({ status: 'DOWN' }), NOW)).toBe('Offline');
    expect(
      tileStatusLine(svc({ status: 'DOWN', uptimeChecks: [{ success: false, timestamp: new Date(NOW).toISOString() }] }), NOW),
    ).toBe('Offline');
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
// "Offline · N min" and the health chip's "down 6m" (the two-surfaces rule).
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
    expect(tileStatusLine(oneMin, NOW)).toBe('Offline · 20+ min');
    const demo = svc({ status: 'DOWN', uptimeChecks: checks([false, 100], [false, 0]) });
    expect(tileStatusLine(demo, NOW)).toBe('Offline · 100+ min');
    const fresh = svc({ status: 'DOWN', uptimeChecks: [{ success: false, timestamp: new Date(NOW - 30_000).toISOString() }] });
    expect(tileStatusLine(fresh, NOW)).toBe('Offline');
  });

  it('tile and chip give the same minutes for the same service and clock (AC-005)', () => {
    for (const s of [
      svc({ name: 'A', status: 'DOWN', uptimeChecks: checks([true, 6], [false, 0]) }),
      svc({ name: 'B', status: 'DOWN', uptimeChecks: checks([false, 20], [false, 0]) }),
      svc({ name: 'C', status: 'DOWN', uptimeChecks: checks([true, 45], [false, 0]) }),
    ]) {
      const tileMin = tileStatusLine(s, NOW).match(/(\d+)\+? min/)![1];
      const chip = attentionList([s], NOW)[0].short;
      expect(chip).toBe(`down ${tileMin}m${s.name === 'B' ? '+' : ''}`);
    }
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
