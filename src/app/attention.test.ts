// SPEC-health-triage §4.1 — which services get a chip, in what order, and what
// each says. Pure, clock injected (TC-002, TC-003).
import { describe, expect, it } from 'vitest';
import type { Service, ServiceStatus } from '../api';
import { attentionList } from './attention';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();

function svc(name: string, status: ServiceStatus, over: Partial<Service> = {}): Service {
  return {
    id: name.toLowerCase(),
    slug: name.toLowerCase(),
    name,
    description: '',
    url: 'https://x.test',
    icon: '',
    status,
    favorite: false,
    iconLight: false,
    iconDark: false,
    ...over,
  };
}
// DOWN since `min` minutes ago (the newest success then).
const downFor = (name: string, min: number) =>
  svc(name, 'DOWN', { uptimeChecks: [{ success: true, timestamp: at(min) }, { success: false, timestamp: at(0) }] });
const windowFailed = (name: string, oldest: number) =>
  svc(name, 'DOWN', { uptimeChecks: [{ success: false, timestamp: at(oldest) }, { success: false, timestamp: at(0) }] });

describe('attentionList — membership (AC-001)', () => {
  it('is exactly the DOWN and DEGRADED services', () => {
    const list = attentionList(
      [
        svc('Up', 'UP'),
        downFor('Down', 3),
        svc('Slow', 'DEGRADED', { responseTimeMs: 1500 }),
        svc('Unknown', 'UNKNOWN'),
        svc('Idle', 'NOT_MONITORED'),
      ],
      NOW,
    );
    expect(list.map((a) => a.service.name)).toEqual(['Down', 'Slow']);
  });
});

describe('attentionList — order (AC-002, TC-002)', () => {
  it('one fixed order from any shuffle', () => {
    const items = [
      svc('Slow-b', 'DEGRADED', { responseTimeMs: 1200 }),
      windowFailed('Failed', 40),
      svc('NoChecks', 'DOWN'),
      downFor('Old', 60),
      svc('Fresh-added', 'DEGRADED'),
      downFor('New', 2),
      svc('Slow-a', 'DEGRADED', { responseTimeMs: 1200 }),
      svc('Slowest', 'DEGRADED', { responseTimeMs: 4000 }),
      downFor('Also-new', 2),
      downFor('Tie', 40),
    ];
    // A failed window 40 min old sorts by that time: after a known start at
    // the same time (Tie), before the one 60 min old (per-endpoint intervals).
    const want = ['Also-new', 'New', 'Tie', 'Failed', 'Old', 'NoChecks', 'Slowest', 'Slow-a', 'Slow-b', 'Fresh-added'];
    for (let i = 0; i < 5; i++) {
      const shuffled = items.slice().sort(() => Math.random() - 0.5);
      expect(attentionList(shuffled, NOW).map((a) => a.service.name)).toEqual(want);
    }
  });
});

describe('attentionList — labels (AC-003, TC-003)', () => {
  const one = (s: Service) => attentionList([s], NOW)[0];
  const down = (secs: number) =>
    one(svc('S', 'DOWN', { uptimeChecks: [{ success: true, timestamp: new Date(NOW - secs * 1000).toISOString() }, { success: false, timestamp: at(0) }] }));

  it('durations floor to minutes, hours, days', () => {
    expect(down(30).short).toBe('down');
    expect(down(30).spoken).toBe('down');
    expect(down(6 * 60).short).toBe('down 6m');
    expect(down(6 * 60).spoken).toBe('down for 6 minutes');
    expect(down(60).spoken).toBe('down for 1 minute');
    expect(down(125 * 60).short).toBe('down 2h');
    expect(down(125 * 60).spoken).toBe('down for 2 hours');
    expect(down(3 * 24 * 60 * 60 + 600).short).toBe('down 3d');
    expect(down(3 * 24 * 60 * 60 + 600).spoken).toBe('down for 3 days');
  });

  it('a failed window shows the oldest check\'s age with "+"', () => {
    expect(one(windowFailed('S', 20)).short).toBe('down 20m+');
    expect(one(windowFailed('S', 20)).spoken).toBe('down for at least 20 minutes');
    expect(one(windowFailed('S', 100)).short).toBe('down 1h+');
    expect(one(windowFailed('S', 100)).spoken).toBe('down for at least 1 hour');
  });

  it('a failed window under 1 minute: just "down", never "0m+"', () => {
    const s = svc('S', 'DOWN', { uptimeChecks: [{ success: false, timestamp: new Date(NOW - 30_000).toISOString() }] });
    expect(one(s).short).toBe('down');
  });

  it('no checks: just "down"', () => {
    expect(one(svc('S', 'DOWN')).short).toBe('down');
  });

  it('slow shows the latency with formatLatency', () => {
    expect(one(svc('S', 'DEGRADED', { responseTimeMs: 2400 })).short).toBe('slow 2.4 s');
    expect(one(svc('S', 'DEGRADED', { responseTimeMs: 2400 })).spoken).toBe('slow, 2.4 seconds');
    expect(one(svc('S', 'DEGRADED', { responseTimeMs: 800 })).spoken).toBe('slow, 800 milliseconds');
    // Added or edited this session, before the next poll (§2): the word alone.
    expect(one(svc('S', 'DEGRADED')).short).toBe('slow');
  });
});
