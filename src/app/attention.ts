// SPEC-health-triage §4.1 — the attention chips: which services, in what order,
// and the short and spoken state for each. Pure (clock injected), so the order
// and the words are tested alone (TC-002, TC-003).
import type { Service } from '../api';
import { isDown } from '../lib/statusBands';
import { formatLatency, outageMinutes, outageSince } from '../grid/tileStatus';

export type AttentionItem = {
  service: Service;
  // What the chip shows after the name: "down 6m", "down 20m+", "slow 2.4 s".
  short: string;
  // The same in words, for the button's accessible name.
  spoken: string;
};

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

// The tile's minutes (outageMinutes), rolled up and floored, never rounded
// up: minutes under an hour, hours under a day, then days.
function duration(m: number): { short: string; spoken: string } | null {
  if (m < 1) return null;
  if (m < 60) return { short: `${m}m`, spoken: plural(m, 'minute') };
  const h = Math.floor(m / 60);
  if (h < 24) return { short: `${h}h`, spoken: plural(h, 'hour') };
  const d = Math.floor(h / 24);
  return { short: `${d}d`, spoken: plural(d, 'day') };
}

function spokenLatency(ms: number): string {
  const s = formatLatency(ms);
  return s.endsWith(' ms') ? s.replace(' ms', ' milliseconds') : s.replace(' s', ' seconds');
}

// DOWN order: newest outage first, by `since`. A failed window's `since` is
// its oldest check, so the outage is at least that old, and it sorts by that
// time like any other start: Gatus intervals are per endpoint, so "down 20m+"
// can be newer than "down 1h". On the same `since` a known start goes first.
// No checks at all goes last.
function downKey(o: ReturnType<typeof outageSince>): [number, number] {
  if (!o) return [Number.NEGATIVE_INFINITY, 0];
  return [o.since, o.atLeast ? 1 : 0];
}

// A latency the sort can trust: a missing one (an app added or edited this
// session, until the next poll, §2) or a non-finite one counts as 0.
const latencyKey = (s: Service) => (Number.isFinite(s.responseTimeMs) ? (s.responseTimeMs as number) : 0);

// The order alone, which doesn't depend on the clock, so the panel can keep it
// across its one-second tick and only redo the labels.
export function attentionOrder(items: readonly Service[]): Service[] {
  const rows = items
    .filter((s) => isDown(s.status))
    .map((service) => {
      const down = service.status === 'DOWN';
      return { service, down, o: down ? outageSince(service) : null };
    });
  rows.sort((a, b) => {
    if (a.down !== b.down) return a.down ? -1 : 1;
    if (a.down) {
      const [as, aa] = downKey(a.o);
      const [bs, ba] = downKey(b.o);
      if (as !== bs) return bs > as ? 1 : -1;
      if (aa !== ba) return aa - ba;
    } else {
      const t = latencyKey(b.service) - latencyKey(a.service);
      if (t !== 0) return t;
    }
    return a.service.name.localeCompare(b.service.name);
  });
  return rows.map((r) => r.service);
}

// One chip's short and spoken state at `now`.
export function attentionLabel(service: Service, now: number): AttentionItem {
  if (service.status !== 'DOWN') {
    const ms = service.responseTimeMs;
    const has = typeof ms === 'number' && Number.isFinite(ms);
    return {
      service,
      short: has ? `slow ${formatLatency(ms)}` : 'slow',
      spoken: has ? `slow, ${spokenLatency(ms)}` : 'slow',
    };
  }
  const o = outageSince(service);
  const d = o ? duration(outageMinutes(o, now)) : null;
  if (!o || !d) return { service, short: 'down', spoken: 'down' };
  return o.atLeast
    ? { service, short: `down ${d.short}+`, spoken: `down for at least ${d.spoken}` }
    : { service, short: `down ${d.short}`, spoken: `down for ${d.spoken}` };
}

export function attentionList(items: readonly Service[], now: number): AttentionItem[] {
  return attentionOrder(items).map((s) => attentionLabel(s, now));
}
