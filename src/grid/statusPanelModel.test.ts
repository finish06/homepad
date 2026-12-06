import { describe, expect, it } from 'vitest';
import type { Service, UptimeCheck } from '../api';
import { buildPanelModel, STALE_AFTER_MS, updatedLine } from './statusPanelModel';
import { statusButtonName } from './tileStatus';

// SPEC-tile-status-history §5.1 — the pure model behind the status panel:
// copy per state (§6.2, AC-016–020), windows (AC-010), checks newest first
// with slow marks (AC-011, AC-037), the strip's summary (AC-015) and the
// "Updated" line (AC-014). The DOM never works any of this out itself.
// The model takes the zone for tests only (the app passes none: local time),
// so these times are the same on every machine.

const NOW = Date.parse('2026-12-05T13:40:00Z');
const at = (min: number) => new Date(NOW - 58_000 - min * 60_000).toISOString();

function checks(results: ('ok' | 'slow' | 'fail')[], ms = 41): UptimeCheck[] {
  return results.map((r, i) => {
    const c: UptimeCheck = { success: r !== 'fail', timestamp: at((results.length - 1 - i) * 5) };
    if (r === 'ok') c.durationMs = ms;
    if (r === 'slow') {
      c.durationMs = 1930;
      c.slow = true;
    }
    return c;
  });
}

function svc(over: Partial<Service>): Service {
  return {
    id: 's',
    slug: 's',
    name: 'Sonarr',
    description: '',
    url: 'https://sonarr.test',
    icon: '',
    status: 'UP',
    favorite: false,
    iconLight: false,
    iconDark: false,
    gatus_key: 'media_sonarr',
    ...over,
  };
}

const opts = { nowMs: NOW, degradedMs: 1000, role: 'admin' as const, timeZone: 'UTC' };
const down6 = [...Array<'ok'>(14).fill('ok'), ...Array<'fail'>(6).fill('fail')];

describe('buildPanelModel — copy per state', () => {
  it('Online: "✓︎ Online", "Answered in 41 ms"', () => {
    const m = buildPanelModel(svc({ status: 'UP', responseTimeMs: 41, uptimeChecks: checks(['ok']) }), opts);
    expect([m.tier, m.glyph, m.word, m.detail]).toEqual(['ok', '✓︎', 'Online', 'Answered in 41 ms']);
    expect(m.empty).toBeNull();
  });

  it('Online without a response time has no detail', () => {
    expect(buildPanelModel(svc({ status: 'UP' }), opts).detail).toBeNull();
  });

  it('Slow: the detail names the threshold from statusDegradedMs', () => {
    const m = buildPanelModel(svc({ status: 'DEGRADED', responseTimeMs: 1930 }), opts);
    expect([m.glyph, m.word, m.detail]).toEqual(['▲︎', 'Slow', 'Answered in 1.9 s. Slow means over 1 s.']);
    expect(buildPanelModel(svc({ status: 'DEGRADED', responseTimeMs: 2400 }), { ...opts, degradedMs: 1500 }).detail).toBe(
      'Answered in 2.4 s. Slow means over 1.5 s.',
    );
    expect(buildPanelModel(svc({ status: 'DEGRADED', responseTimeMs: 900 }), { ...opts, degradedMs: 800 }).detail).toBe(
      'Answered in 900 ms. Slow means over 800 ms.',
    );
    expect(buildPanelModel(svc({ status: 'DEGRADED' }), opts).detail).toBe('Slow means over 1 s.');
  });

  it('Down: the same minutes as the tile, in words', () => {
    // 14 passes then 6 failures: the newest pass is 6 checks (30 min) back.
    const m = buildPanelModel(svc({ status: 'DOWN', uptimeChecks: checks(down6) }), opts);
    expect([m.glyph, m.word, m.detail]).toEqual(['✕︎', 'Down', 'Down for 30 minutes']);
  });

  it('Down for the whole window is an at-least', () => {
    const m = buildPanelModel(svc({ status: 'DOWN', uptimeChecks: checks(Array<'fail'>(20).fill('fail')) }), opts);
    expect(m.detail).toBe('Down for at least 1 hour');
  });

  it('Down with no checks has no detail', () => {
    expect(buildPanelModel(svc({ status: 'DOWN', uptimeChecks: [] }), opts).detail).toBeNull();
  });

  it('Not monitored: copy and a hint for an admin', () => {
    const m = buildPanelModel(svc({ status: 'NOT_MONITORED', gatus_key: '' }), opts);
    expect([m.glyph, m.word, m.empty]).toEqual(['?︎', 'Not monitored', 'not-monitored']);
    expect(m.detail).toBe("homepad doesn't check this app, so there's no history.");
    expect(m.hint).toBe('To start checking it, add a Gatus key when you edit the app.');
    expect(m.showHistory).toBe(false);
  });

  it('Not monitored: a member is told an admin can do it', () => {
    const m = buildPanelModel(svc({ status: 'NOT_MONITORED', gatus_key: '' }), { ...opts, role: 'member' });
    expect(m.hint).toBe('An admin can turn on checks for it.');
  });

  it('Unknown: honest copy; any checks it has are still shown', () => {
    const m = buildPanelModel(svc({ status: 'UNKNOWN' }), opts);
    expect([m.glyph, m.word, m.empty]).toEqual(['?︎', 'Unknown', 'unknown']);
    expect(m.detail).toBe(
      "homepad has no result for this app yet. That's normal for a few minutes after a check is added. If it lasts, Gatus may not know this app's key.",
    );
    expect(m.showHistory).toBe(false);
    const withChecks = buildPanelModel(svc({ status: 'UNKNOWN', uptimeChecks: checks(['ok', 'fail']) }), opts);
    expect(withChecks.showHistory).toBe(true);
    expect(withChecks.checks).toHaveLength(2);
  });

  it('every state has a symbol and a word (never colour alone)', () => {
    for (const status of ['UP', 'DEGRADED', 'DOWN', 'NOT_MONITORED', 'UNKNOWN'] as const) {
      const m = buildPanelModel(svc({ status }), opts);
      expect(m.glyph).toMatch(/︎$/);
      expect(m.word.length).toBeGreaterThan(0);
    }
  });
});

describe('buildPanelModel — uptime windows', () => {
  it('the tile format; a missing window is "—" and "no data yet"', () => {
    const m = buildPanelModel(svc({ uptimeWindows: { '24h': 1, '7d': 0.99123 } }), opts);
    expect(m.windows).toEqual([
      { key: '24h', label: '24 hours', value: '100%', spoken: '24 hours: 100%' },
      { key: '7d', label: '7 days', value: '99.1%', spoken: '7 days: 99.1%' },
      { key: '30d', label: '30 days', value: null, spoken: '30 days: no data yet' },
    ]);
  });

  it('no windows at all: three "no data yet"', () => {
    expect(buildPanelModel(svc({}), opts).windows.map((w) => w.value)).toEqual([null, null, null]);
  });
});

describe('buildPanelModel — the checks', () => {
  it('newest first, with result and response time', () => {
    const m = buildPanelModel(svc({ uptimeChecks: checks(['ok', 'slow', 'fail']) }), opts);
    expect(m.checks.map((c) => [c.time, c.result, c.word, c.ms])).toEqual([
      ['13:39', 'failed', 'Failed', '—'],
      ['13:34', 'slow', 'Slow', '1.9 s'],
      ['13:29', 'passed', 'Passed', '41 ms'],
    ]);
    expect(m.checks[1].glyph).toBe('▲︎');
    expect(m.checks[0].label).toBe('13:39, Failed, no response time');
    expect(m.checks[1].label).toBe('13:34, Slow, 1.9 s');
  });

  it('a check from another day carries its date', () => {
    const m = buildPanelModel(svc({ uptimeChecks: [{ success: true, timestamp: '2026-12-04T23:55:00Z' }] }), opts);
    expect(m.checks[0].time).toBe('Dec 4, 23:55');
  });

  it('a bad timestamp gives no time, never "Invalid Date"', () => {
    const m = buildPanelModel(svc({ uptimeChecks: [{ success: true, timestamp: 'nope' }] }), opts);
    expect(m.checks[0].time).toBe('');
    expect(m.checks[0].label).toBe('Passed, no response time');
    expect(m.lastCheck).toBeNull();
    expect(m.range).toBeNull();
  });

  it('the strip is oldest first, one cell per check, slow passes amber', () => {
    const m = buildPanelModel(svc({ uptimeChecks: checks(['ok', 'slow', 'fail']) }), opts);
    expect(m.stripCells).toEqual(['ok', 'slow', 'down']);
  });

  it('20 checks: "Last 20 checks" and its summary', () => {
    const m = buildPanelModel(svc({ status: 'DOWN', uptimeChecks: checks([...Array<'ok'>(19).fill('ok'), 'fail']) }), opts);
    expect(m.caption).toBe('Last 20 checks');
    expect(m.stripLabel).toBe('Last 20 checks: 19 passed, 1 failed; latest failed');
    expect(m.range).toBe('12:04 → 13:39');
  });

  it('under 20 checks: "4 checks so far"', () => {
    const m = buildPanelModel(svc({ uptimeChecks: checks(['ok', 'slow', 'ok', 'ok']) }), opts);
    expect(m.caption).toBe('4 checks so far');
    expect(m.stripLabel).toBe('4 checks so far: 3 passed, 1 slow; latest passed');
    expect(buildPanelModel(svc({ uptimeChecks: checks(['ok']) }), opts).caption).toBe('1 check so far');
  });

  it('the last check: its time and how long ago', () => {
    const m = buildPanelModel(svc({ uptimeChecks: checks(['ok']) }), opts);
    expect(m.lastCheck).toEqual({ time: '13:39', ago: 'just now' });
    const older = buildPanelModel(svc({ uptimeChecks: [{ success: true, timestamp: new Date(NOW - 7 * 60_000).toISOString() }] }), opts);
    expect(older.lastCheck).toEqual({ time: '13:33', ago: '7 min ago' });
    const hours = buildPanelModel(svc({ uptimeChecks: [{ success: true, timestamp: new Date(NOW - 3 * 3_600_000).toISOString() }] }), opts);
    expect(hours.lastCheck?.ago).toBe('3 h ago');
  });

  it('the response time is the latest one, or nothing', () => {
    expect(buildPanelModel(svc({ responseTimeMs: 1930 }), opts).responseTime).toBe('1.9 s');
    expect(buildPanelModel(svc({}), opts).responseTime).toBeNull();
  });
});

describe('updatedLine (AC-014)', () => {
  it('says when homepad last heard from the API', () => {
    expect(updatedLine(NOW - 30_000, NOW, 'UTC')).toEqual({ stale: false, text: 'Updated 13:39' });
  });
  it('past the Health card threshold it says the status may be out of date', () => {
    expect(updatedLine(NOW - 16 * 60_000, NOW)).toEqual({ stale: true, text: '◷︎ Status may be out of date (last updated 16 min ago)' });
    expect(updatedLine(NOW - STALE_AFTER_MS, NOW)?.stale).toBe(false);
  });
  it('nothing loaded yet: no line', () => {
    expect(updatedLine(null, NOW)).toBeNull();
  });
});

describe('statusButtonName (AC-003)', () => {
  it('"Status for {app}: {word}" plus the detail in words', () => {
    expect(statusButtonName(svc({ status: 'DOWN', uptimeChecks: checks(down6) }), NOW - 24 * 60_000)).toBe('Status for Sonarr: Down, 6 minutes');
    expect(statusButtonName(svc({ status: 'DOWN', uptimeChecks: checks(Array<'fail'>(20).fill('fail')) }), NOW)).toBe(
      'Status for Sonarr: Down, at least 1 hour',
    );
    expect(statusButtonName(svc({ status: 'UP', responseTimeMs: 41 }), NOW)).toBe('Status for Sonarr: Online, 41 ms');
    expect(statusButtonName(svc({ status: 'DEGRADED', responseTimeMs: 1930 }), NOW)).toBe('Status for Sonarr: Slow, 1.9 s');
    expect(statusButtonName(svc({ status: 'NOT_MONITORED' }), NOW)).toBe('Status for Sonarr: Not monitored');
    expect(statusButtonName(svc({ status: 'UNKNOWN' }), NOW)).toBe('Status for Sonarr: Unknown');
  });
});
