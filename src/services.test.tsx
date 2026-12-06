// cap5 — mergeStatuses now also surfaces the meaningful status transitions
// (StatusChange[]) that drive toast alerts. These cover the diff logic only:
// toastable states are UP/DOWN/DEGRADED; UNKNOWN and NOT_MONITORED are excluded
// (AC-004, AC-005). Behaviour-level toast rendering lives in Toasts.test.tsx.
import { describe, expect, it } from 'vitest';
import { mergeStatuses } from './services';
import type { Service, ServiceStatus } from './api';

function svc(id: string, status: ServiceStatus): Service {
  return {
    id,
    slug: id,
    name: `App ${id}`,
    description: '',
    url: `https://${id}.test`,
    icon: '',
    status,
    favorite: false,
    iconLight: false,
    iconDark: false,
  };
}

describe('mergeStatuses change detection (cap5)', () => {
  it('T-001: returns changes=[] when nothing changed', () => {
    const cur = [svc('a', 'UP'), svc('b', 'DOWN')];
    const fresh = [svc('a', 'UP'), svc('b', 'DOWN')];
    const { changes } = mergeStatuses(cur, fresh);
    expect(changes).toEqual([]);
  });

  it('T-002: returns a StatusChange for UP→DOWN', () => {
    const { changes } = mergeStatuses([svc('a', 'UP')], [svc('a', 'DOWN')]);
    expect(changes).toEqual([{ id: 'a', name: 'App a', from: 'UP', to: 'DOWN' }]);
  });

  it('T-003: returns a StatusChange for DOWN→UP', () => {
    const { changes } = mergeStatuses([svc('a', 'DOWN')], [svc('a', 'UP')]);
    expect(changes).toEqual([{ id: 'a', name: 'App a', from: 'DOWN', to: 'UP' }]);
  });

  it('T-004: no StatusChange for UNKNOWN↔UP (AC-004)', () => {
    // UP→UNKNOWN and UNKNOWN→UP are both monitoring-infra noise.
    expect(mergeStatuses([svc('a', 'UP')], [svc('a', 'UNKNOWN')]).changes).toEqual([]);
    expect(mergeStatuses([svc('a', 'UNKNOWN')], [svc('a', 'UP')]).changes).toEqual([]);
  });

  it('T-005: no StatusChange for NOT_MONITORED↔UP (AC-005)', () => {
    expect(mergeStatuses([svc('a', 'UP')], [svc('a', 'NOT_MONITORED')]).changes).toEqual([]);
    expect(mergeStatuses([svc('a', 'NOT_MONITORED')], [svc('a', 'UP')]).changes).toEqual([]);
  });

  // #172 / v17 AC-003 — the alert-history log records EVERY transition, including
  // those touching UNKNOWN / NOT_MONITORED, even though T-004/T-005 show they raise
  // no toast. cap5 filtered these out of `changes` (toasts) only; `transitions` is
  // pushed before the toastable filter (services.tsx). These pin that split, which
  // had no test: a refactor moving the push inside the filter would silently empty
  // the alert history of exactly the flips an operator most needs to see.
  it('T-006: UNKNOWN↔UP produces a transition but no toast (AC-003 vs AC-004)', () => {
    const up = mergeStatuses([svc('a', 'UNKNOWN')], [svc('a', 'UP')]);
    expect(up.changes).toEqual([]);
    expect(up.transitions).toHaveLength(1);
    expect(up.transitions[0]).toMatchObject({ id: 'a', from: 'UNKNOWN', to: 'UP' });

    const down = mergeStatuses([svc('a', 'UP')], [svc('a', 'UNKNOWN')]);
    expect(down.changes).toEqual([]);
    expect(down.transitions[0]).toMatchObject({ from: 'UP', to: 'UNKNOWN' });
  });

  it('T-007: NOT_MONITORED↔UP produces a transition but no toast (AC-003 vs AC-005)', () => {
    const on = mergeStatuses([svc('a', 'NOT_MONITORED')], [svc('a', 'UP')]);
    expect(on.changes).toEqual([]);
    expect(on.transitions).toHaveLength(1);
    expect(on.transitions[0]).toMatchObject({ from: 'NOT_MONITORED', to: 'UP' });

    const off = mergeStatuses([svc('a', 'UP')], [svc('a', 'NOT_MONITORED')]);
    expect(off.changes).toEqual([]);
    expect(off.transitions[0]).toMatchObject({ from: 'UP', to: 'NOT_MONITORED' });
  });

  it('T-008: an unchanged status produces no transition at all', () => {
    // The other half of the contract — "every transition" must not mean "every poll".
    expect(mergeStatuses([svc('a', 'UNKNOWN')], [svc('a', 'UNKNOWN')]).transitions).toEqual([]);
  });

  it('still merges status into next (regression: identity preserved)', () => {
    const cur = [svc('a', 'UP'), svc('b', 'DOWN')];
    const { next } = mergeStatuses(cur, [svc('a', 'DOWN'), svc('b', 'DOWN')]);
    expect(next.map((s) => s.status)).toEqual(['DOWN', 'DOWN']);
    expect(next[1]).toBe(cur[1]); // unchanged tile keeps its reference
  });
});

// SPEC-health-triage §5, AC-005a — the latency must be the latest poll's, or
// the chip and the tile show the first load's number all session (TC-005a).
describe('mergeStatuses carries responseTimeMs (SPEC-health-triage AC-005a)', () => {
  it('UP at 41 ms then DEGRADED at 2400 ms carries 2400', () => {
    const { next } = mergeStatuses([{ ...svc('a', 'UP'), responseTimeMs: 41 }], [{ ...svc('a', 'DEGRADED'), responseTimeMs: 2400 }]);
    expect(next[0].responseTimeMs).toBe(2400);
  });

  it('a latency change alone is a change', () => {
    const cur = [{ ...svc('a', 'UP'), responseTimeMs: 41 }];
    const { next } = mergeStatuses(cur, [{ ...svc('a', 'UP'), responseTimeMs: 63 }]);
    expect(next).not.toBe(cur);
    expect(next[0].responseTimeMs).toBe(63);
  });

  it('a poll without it removes it', () => {
    const { next } = mergeStatuses([{ ...svc('a', 'DOWN'), responseTimeMs: 41 }], [svc('a', 'DOWN')]);
    expect('responseTimeMs' in next[0]).toBe(false);
  });

  it('nothing changed (latency included): the same array', () => {
    const cur = [{ ...svc('a', 'UP'), responseTimeMs: 41 }];
    expect(mergeStatuses(cur, [{ ...svc('a', 'UP'), responseTimeMs: 41 }]).next).toBe(cur);
  });
});

// SPEC-tile-status-history AC-012, TC-008 — the 24h / 7d / 30d numbers ride
// on every poll too. Before 18.16.0 they kept the first load's values until
// the page reloaded.
describe('mergeStatuses copies uptimeWindows (SPEC-tile-status-history AC-012)', () => {
  const checks = [{ success: true, timestamp: '2026-12-05T13:39:02Z', durationMs: 41 }];
  it('mergeStatuses copies uptimeWindows', () => {
    const cur = [{ ...svc('a', 'UP'), uptimeChecks: checks, uptimeWindows: { '24h': 1, '7d': 0.99 } }];
    const { next } = mergeStatuses(cur, [{ ...svc('a', 'UP'), uptimeChecks: checks, uptimeWindows: { '24h': 0.98, '7d': 0.99, '30d': 0.995 } }]);
    expect(next).not.toBe(cur);
    expect(next[0].uptimeWindows).toEqual({ '24h': 0.98, '7d': 0.99, '30d': 0.995 });
  });
  it('a window the server stopped sending is dropped, not kept at its old value', () => {
    const cur = [{ ...svc('a', 'UP'), uptimeWindows: { '24h': 1, '7d': 0.99 } }];
    const { next } = mergeStatuses(cur, [{ ...svc('a', 'UP'), uptimeWindows: { '24h': 1 } }]);
    expect(next[0].uptimeWindows).toEqual({ '24h': 1 });
  });
  it('equal windows keep the tile object and the array (no render)', () => {
    const cur = [{ ...svc('a', 'UP'), uptimeChecks: checks, uptimeWindows: { '24h': 1, '7d': 0.99 } }];
    const fresh = [{ ...svc('a', 'UP'), uptimeChecks: [...checks.map((c) => ({ ...c }))], uptimeWindows: { '7d': 0.99, '24h': 1 } }];
    expect(mergeStatuses(cur, fresh).next).toBe(cur);
  });
  it('sameChecks sees a duration change', () => {
    const cur = [{ ...svc('a', 'UP'), uptimeChecks: checks }];
    const { next } = mergeStatuses(cur, [{ ...svc('a', 'UP'), uptimeChecks: [{ ...checks[0], durationMs: 1930, slow: true as const }] }]);
    expect(next).not.toBe(cur);
    expect(next[0].uptimeChecks?.[0]).toEqual({ success: true, timestamp: '2026-12-05T13:39:02Z', durationMs: 1930, slow: true });
  });
  it('sameChecks sees a slow mark change alone', () => {
    const cur = [{ ...svc('a', 'UP'), uptimeChecks: [{ ...checks[0], slow: true as const }] }];
    expect(mergeStatuses(cur, [{ ...svc('a', 'UP'), uptimeChecks: checks }]).next).not.toBe(cur);
  });
});
