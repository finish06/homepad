// v8 §3/A12 — a tiny shared owner for the catalog's Service[] so the launcher
// filters the SAME already-loaded array the grid renders, with NO second fetch.
// The provider performs the one /api/services load; Catalog reads from it when
// present (falling back to its own fetch when rendered without a provider, e.g.
// isolated tests — the same optional-context shape as useResolvedTheme).
//
// v13: the provider also keeps that array LIVE — it re-polls /api/services every
// ~60s while the tab is visible and merges only the changed status fields back in
// (preserving tile identity/order), exposing `lastUpdatedAt` so the header can
// show data freshness.

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { refreshStatus, servicesWithStatus, type Service, type ServiceStatus, type TileWidget } from './api';
import { useAlertHistory } from './alerts/alerts';

// How often to re-poll while visible (AC-001, ±10s tolerance).
export const POLL_MS = 60_000;
// SPEC-household-basics AC-033 (#548) — the kid shell polls faster, so an
// admin's allow-list change shows within 30 seconds. Adults keep POLL_MS.
export const KID_POLL_MS = 20_000;

// cap5 — a meaningful status transition between two polls, worth a toast alert.
export type StatusChange = {
  id: string;
  name: string;
  from: ServiceStatus;
  to: ServiceStatus;
};

// v17 — a single status transition for the alert-history log. Like StatusChange
// but carries the service URL (the panel's "Visit" link) and covers ALL flips,
// not just toastable ones.
export type Transition = {
  id: string;
  name: string;
  url: string;
  from: ServiceStatus;
  to: ServiceStatus;
};

// cap5 — the only states worth toasting. UNKNOWN/NOT_MONITORED are monitoring
// infra, not real flips, so transitions touching them are dropped (AC-004, AC-005).
const TOASTABLE: ReadonlySet<ServiceStatus> = new Set(['UP', 'DOWN', 'DEGRADED']);

export type ServicesContextValue = {
  items: Service[] | null;
  setItems: React.Dispatch<React.SetStateAction<Service[] | null>>;
  // v13: epoch-ms of the last successful load/refresh, or null before the first
  // load resolves. Drives the header's "Updated X ago" indicator.
  lastUpdatedAt: number | null;
  // cap5: status flips detected by the most-recent poll. Empty on initial load
  // (baseline only, AC-003); set whenever a non-initial poll detects changes.
  recentChanges: StatusChange[];
  // cap5/AC-015: reset recentChanges to [] once ToastContainer has consumed it, so
  // a fresh ToastContainer mount can't replay a prior poll's flips as ghost toasts.
  clearRecentChanges: () => void;
  // SPEC-v24 §12.3 (OQ-5) — "Retry now" on the STALE health panel. Prods the
  // BACKEND poller (POST /api/status/refresh); on genuinely new evidence the
  // list is reloaded and lastUpdatedAt resets. The three outcomes the panel must
  // tell apart are decided here from what the backend said:
  //   'refreshed'   Gatus answered with a newer as_of → reloaded, counter reset
  //   'unreachable' 503 (or 404 from an older backend) → nothing changed
  //   'still-stale' Gatus answered but as_of did not move → nothing changed
  // The counter is NEVER reset for the last two (AC-V24-ST5).
  refresh: () => Promise<RefreshOutcome>;
  // SPEC-kid-accounts AC-002 — bumped each time a syncMembership poll adopted a
  // served list with different members, so a consumer that caches derived data
  // (the grid's sections) knows to re-read it. Optional: 0/absent = never.
  membershipVersion?: number;
  // SPEC-backup-import — reload the list as a fresh baseline after a restore or
  // an import rewrote the catalog (no status-change toasts for the reload).
  // Optional so test doubles of this context need not provide it. #977 r2 —
  // resolves true when it applied a fresh list, false when it failed or was
  // superseded (a Retry that failed again says so); a double may resolve void.
  // #977 r4 — ONE baseline out at a time: a reload asked for while one is out
  // joins it (its result is the caller's). `changed` says the catalog changed
  // on the server after that baseline was sent (an import): the provider then
  // reloads once more after it lands, and every joined caller gets that
  // result. Resolves 'unauthorized' when the session has ended (the app's
  // sign-in path was told), not a load failure.
  reload?: (opts?: { changed?: boolean }) => Promise<ReloadResult | void>;
  // #977 r4 — add an app the server just created. Appended to a loaded list
  // at once; with no list yet, a baseline is loaded (or the one out is joined).
  // Either way it survives any baseline sent BEFORE the add: that snapshot
  // can't hold it, so it is re-applied when it lands. Optional for doubles.
  addItem?: (added: Service) => void;
  // #977 r2 — THE load state, the one answer every consumer reads instead of
  // re-deriving it from items: 'loading' before the first load
  // answers, 'error' while the first load has failed (no list to show),
  // 'ready' once a list is in. Later failed polls keep 'ready' (AC-008). An
  // error is not the empty state: the health panel shows "Couldn't load
  // services" with Retry and the grid shows nothing.
  // Optional for test doubles; read it through loadStatusOf (loadStatus.ts).
  status?: LoadStatus;
};

export type LoadStatus = 'loading' | 'error' | 'ready';

// true: a fresh list applied; false: it failed; 'unauthorized': the session ended.
export type ReloadResult = boolean | 'unauthorized';

export type RefreshOutcome = 'refreshed' | 'unreachable' | 'still-stale';

const ServicesContext = createContext<ServicesContextValue | null>(null);

// mergeStatuses folds a freshly-polled list into the current one WITHOUT replacing
// the array: it updates only `status`, `uptimeChecks`, `uptimeWindows`, `widget` and `responseTimeMs` on each existing tile,
// keyed by id, so tile identity and the user's personal order are preserved and
// only the tiles that actually changed get a new object reference (so only those
// re-render — AC-009). Returns the SAME array reference when nothing changed, so a
// no-op poll triggers no render at all. Tiles absent from `fresh` are left as-is.
//
// cap5: it also collects the toastable status flips it sees (UP/DOWN/DEGRADED
// only) into `changes`, returning both so the provider can fire alerts.
//
// v17: separately, it collects EVERY status transition (any non-equal flip,
// including ones touching UNKNOWN/NOT_MONITORED) into `transitions` for the
// alert-history log, which records the full picture rather than just toastable
// flips (AC-003). `changes` stays the toastable subset that drives toasts.
export function mergeStatuses(
  current: Service[],
  fresh: Service[],
): { next: Service[]; changes: StatusChange[]; transitions: Transition[] } {
  const byId = new Map(fresh.map((s) => [s.id, s]));
  const changes: StatusChange[] = [];
  const transitions: Transition[] = [];
  let changed = false;
  const next = current.map((s) => {
    const f = byId.get(s.id);
    if (!f) return s;
    if (
      f.status === s.status &&
      f.responseTimeMs === s.responseTimeMs &&
      sameChecks(s.uptimeChecks, f.uptimeChecks) &&
      sameWindows(s.uptimeWindows, f.uptimeWindows) &&
      sameWidget(s.widget, f.widget)
    ) {
      return s;
    }
    changed = true;
    if (s.status !== f.status) {
      // v17 — every transition goes to the alert-history log (AC-003).
      transitions.push({ id: s.id, name: s.name, url: s.url, from: s.status, to: f.status });
      // Only surface transitions between toastable states as toasts (AC-004, AC-005).
      if (TOASTABLE.has(s.status) && TOASTABLE.has(f.status)) {
        changes.push({ id: s.id, name: s.name, from: s.status, to: f.status });
      }
    }
    const merged: Service = { ...s, status: f.status, uptimeChecks: f.uptimeChecks };
    // SPEC-status-widgets AC-011 — the widget rides on the same poll. A widget
    // the server stopped sending is removed, not left at its last values.
    if (f.widget) merged.widget = f.widget;
    else delete merged.widget;
    // SPEC-health-triage AC-005a — the latency is the latest check's too, or
    // the chip and the tile's "Slow · 2.4 s" keep the first load's number.
    if (f.responseTimeMs !== undefined) merged.responseTimeMs = f.responseTimeMs;
    else delete merged.responseTimeMs;
    // SPEC-tile-status-history AC-012 — and the 24h / 7d / 30d numbers, or the
    // tile line and the status panel keep the first load's values.
    if (f.uptimeWindows !== undefined) merged.uptimeWindows = f.uptimeWindows;
    else delete merged.uptimeWindows;
    return merged;
  });
  return { next: changed ? next : current, changes, transitions };
}

// #977 r4 — a list with the given added apps appended where missing.
function withAdds(list: Service[], adds: { service: Service }[]): Service[] {
  let next = list;
  for (const { service } of adds) if (!next.some((s) => s.id === service.id)) next = [...next, service];
  return next;
}

function sameMembers(a: Service[], b: Service[]): boolean {
  if (a.length !== b.length) return false;
  const ids = new Set(a.map((s) => s.id));
  return b.every((s) => ids.has(s.id));
}

// AC-011 — a field-by-field compare, so a poll whose widget numbers didn't move
// keeps the tile's object (and the whole array) and causes no render. asOf
// moves on every successful server fetch but only a stale line shows it, so
// it counts only when the state isn't ok.
function sameWidget(a?: TileWidget, b?: TileWidget): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind || a.state !== b.state) return false;
  if (a.state !== 'ok' && a.asOf !== b.asOf) return false;
  if (a.fields.length !== b.fields.length) return false;
  return a.fields.every((x, i) => {
    const y = b.fields[i];
    return x.key === y.key && x.label === y.label && x.unit === y.unit && x.value === y.value && x.total === y.total;
  });
}

// SPEC-tile-status-history §5.2 — a change in a check's duration or slow mark
// alone is a change: the panel's list and the strip's amber cells show them.
function sameChecks(a?: Service['uptimeChecks'], b?: Service['uptimeChecks']): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    (c, i) =>
      c.success === b[i].success && c.timestamp === b[i].timestamp && c.durationMs === b[i].durationMs && c.slow === b[i].slow,
  );
}

// AC-012 — compared by value, so a poll whose numbers didn't move keeps the
// tile's object and causes no render (the plan's re-render risk).
function sameWindows(a?: Service['uptimeWindows'], b?: Service['uptimeWindows']): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

export function ServicesProvider({
  children,
  onUnauthorized,
  syncMembership = false,
  pollMs = POLL_MS,
}: {
  children: ReactNode;
  // SPEC-kid-accounts AC-012 — told when a poll answers 401 (the session was
  // ended elsewhere, e.g. an admin signed this device out), so the app can show
  // the login screen. Optional: without it a 401 just stops polling (AC-011).
  onUnauthorized?: () => void;
  // SPEC-kid-accounts AC-002 / TC-003 — when the served list's MEMBERS change
  // (an admin ticked or unticked a kid's app), adopt it on this poll instead of
  // merging status into the old set. Kid shell only: for everyone else the
  // v13 contract (status-only merge, identity and order kept) is unchanged.
  syncMembership?: boolean;
  // How often to re-poll while visible. Defaults to v13's 60s; the kid shell
  // passes KID_POLL_MS. The role never changes within a session, so neither does this.
  pollMs?: number;
}) {
  const [items, setItems] = useState<Service[] | null>(null);
  // #977 — a FIRST load failed and there is still no list (internal: consumers
  // read `status`).
  const [firstLoadFailed, setFirstLoadFailed] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  // cap5 — flips from the most-recent poll; empty until a non-initial poll sees one.
  const [recentChanges, setRecentChanges] = useState<StatusChange[]>([]);
  // Set once a refresh returns 401 (session expired) — polling then stops for good
  // (AC-011). A ref so flipping it doesn't trigger a render and the running poll
  // reads the latest value.
  const stopped = useRef(false);
  // cap5 — mirror the latest committed items so a poll merges against the array
  // the grid actually shows (incl. user reorders), not a stale closure capture.
  const itemsRef = useRef<Service[] | null>(null);
  itemsRef.current = items;
  // v17 — the alert-history sink (nullable: isolated tests render this provider
  // without an AlertHistoryProvider). Mirrored in a ref so the once-mounted poll
  // effect always reads the current sink without re-subscribing.
  const alerts = useAlertHistory();
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;
  const onUnauthorizedRef = useRef(onUnauthorized);
  onUnauthorizedRef.current = onUnauthorized;
  const syncRef = useRef(syncMembership);
  syncRef.current = syncMembership;
  const [membershipVersion, setMembershipVersion] = useState(0);

  // The poll body lives in a ref so refresh() below can trigger the same load
  // path the interval uses, without re-subscribing the effect.
  const loadRef = useRef<(initial: boolean) => Promise<boolean>>(async () => false);
  // as_of the backend reported on the last manual refresh — the baseline for
  // telling "newer evidence" from "same snapshot" on the next one.
  const lastAsOf = useRef<string | null>(null);
  // #977 r3 — load ordering by KIND. A baseline load (the initial load, a
  // Retry, the reload after an import) replaces the list; a status poll only
  // merges statuses into the current membership, so a poll must never win over
  // a baseline. Every load gets a number when it is sent:
  //   - a poll asked for while a baseline is out waits for it, then runs (one
  //     deferred poll, however many were asked for);
  //   - an answer is dropped only when it is older than the last APPLIED
  //     answer of the same or a stronger kind (a baseline is stronger), or —
  //     for a poll — when a baseline was sent after it.
  const loadSeq = useRef(0);
  const appliedSeq = useRef(0); // the last applied answer, any kind
  const appliedBaselineSeq = useRef(0); // the last applied baseline answer
  const baselineOut = useRef<{ seq: number; done: Promise<boolean> } | null>(null);
  const deferredPoll = useRef<Promise<boolean> | null>(null);
  // #977 r4 — the baseline reload cycle out now (every reload joins it), and
  // whether the catalog changed while it was out (one more baseline after it).
  const cycle = useRef<Promise<boolean> | null>(null);
  const againAfter = useRef(false);
  // #977 r4 — apps added while a load that may replace the list was out, with
  // the last load number sent before each add. An answer to a load sent no
  // later than that can't hold the app, so the app is re-applied to it; an
  // applied answer sent after the add has it (or the server dropped it).
  const pendingAdds = useRef<{ service: Service; seq: number }[]>([]);
  const reloadRef = useRef<(opts?: { changed?: boolean }) => Promise<ReloadResult>>(async () => false);
  const addRef = useRef<(added: Service) => void>(() => {});

  useEffect(() => {
    let cancelled = false;

    // Resolves true when it applied a fresh list (and reset lastUpdatedAt),
    // false when it skipped or failed: refresh() reports on that.
    function load(initial: boolean): Promise<boolean> {
      if (stopped.current) return Promise.resolve(false);
      // While hidden, polling is suspended (AC-002); the initial load still runs.
      if (!initial && document.visibilityState === 'hidden') return Promise.resolve(false);
      // #977 r3 — a poll never goes out while a baseline is out: it waits for
      // the baseline, then runs against the list the baseline brought.
      const out = baselineOut.current;
      if (!initial && out) {
        if (!deferredPoll.current) {
          const chain: Promise<boolean> = out.done
            .catch(() => false)
            .then(() => {
              if (deferredPoll.current === chain) deferredPoll.current = null;
              // #977 r4 — the CURRENT run's load: after an effect re-run this
              // run's closure is cancelled and would answer false.
              return loadRef.current(false);
            });
          deferredPoll.current = chain;
        }
        return deferredPoll.current;
      }
      const seq = ++loadSeq.current;
      const done = fetchAndApply(seq, initial);
      if (initial) baselineOut.current = { seq, done };
      return done;
    }

    async function fetchAndApply(seq: number, initial: boolean): Promise<boolean> {
      try {
        return await apply(seq, initial, await servicesWithStatus());
      } finally {
        if (baselineOut.current?.seq === seq) baselineOut.current = null;
      }
    }

    async function apply(
      seq: number,
      initial: boolean,
      { status, services: fresh }: { status: number; services: Service[] },
    ): Promise<boolean> {
      if (cancelled) return false;
      if (status === 401) {
        stopped.current = true; // AC-011 — stop silently
        onUnauthorizedRef.current?.();
        return false;
      }
      // #977 r3 — superseded: a poll a baseline was sent after, or an answer
      // older than the last applied one of the same or a stronger kind. Its
      // answer is dropped, and the caller gets the outcome of the load that
      // won (the header's refresh, a Retry), not a false "failed".
      const newerBaseline = baselineOut.current;
      if (!initial && newerBaseline && newerBaseline.seq > seq) return newerBaseline.done;
      if (seq < (initial ? appliedBaselineSeq.current : appliedSeq.current)) return true;
      // AC-008 — a transient failure is ignored: keep the last good data and the
      // existing freshness counter (don't bump lastUpdatedAt). #977 — a failed
      // load with no list yet is NOT an empty catalog: items stays null and the
      // failure is kept, so the panel can say so and offer Retry.
      if (status !== 200) {
        // #977 r3 — a failed baseline with a newer baseline still out is not
        // the final word: that newer load decides, and its outcome is this
        // call's too (a Retry announces only a real failure).
        const newer = baselineOut.current;
        if (initial && newer && newer.seq > seq) return newer.done;
        if (itemsRef.current === null) setFirstLoadFailed(true);
        return false;
      }
      setFirstLoadFailed(false);
      appliedSeq.current = Math.max(appliedSeq.current, seq);
      if (initial) appliedBaselineSeq.current = Math.max(appliedBaselineSeq.current, seq);
      // #977 r4 — adds made after this load was sent still need re-applying to
      // a list it replaces; older ones are in what the server sent.
      const adds = pendingAdds.current.filter((a) => a.seq >= seq);
      pendingAdds.current = adds;
      const cur = itemsRef.current;
      // Initial load (or nothing to merge against) just sets the baseline — no
      // recentChanges, so no toasts fire on first paint (AC-003).
      if (initial || !cur) {
        setItems(withAdds(fresh, adds));
        setLastUpdatedAt(Date.now());
        return true;
      }
      if (syncRef.current && !sameMembers(cur, fresh)) {
        setItems(fresh);
        setLastUpdatedAt(Date.now());
        setMembershipVersion((v) => v + 1);
        return true;
      }
      const { next, changes, transitions } = mergeStatuses(cur, fresh);
      const now = Date.now();
      setItems(next);
      setLastUpdatedAt(now);
      if (changes.length) setRecentChanges(changes);
      // v17 — record every transition in the alert-history log (AC-003). Only
      // poll-to-poll flips reach here; the initial baseline returns above, so no
      // events fire on first paint (AC-004).
      if (transitions.length) {
        const sink = alertsRef.current;
        transitions.forEach((t, i) =>
          sink?.pushEvent({
            id: `${t.id}-${now}-${i}`,
            serviceId: t.id,
            serviceName: t.name,
            serviceUrl: t.url,
            prevStatus: t.from,
            newStatus: t.to,
            ts: now,
          }),
        );
      }
      return true;
    }

    // #977 r4 — a baseline reload: join the one out, or send one (and once
    // more after it for each round in which the catalog changed meanwhile).
    function baseline(): Promise<boolean> {
      if (cycle.current) return cycle.current;
      const run = async () => {
        let ok: boolean;
        do {
          againAfter.current = false;
          ok = await load(true);
        } while (againAfter.current && !cancelled && !stopped.current);
        return ok;
      };
      const p = run().finally(() => {
        if (cycle.current === p) cycle.current = null;
      });
      cycle.current = p;
      return p;
    }

    async function reload(opts?: { changed?: boolean }): Promise<ReloadResult> {
      // AC-011 — polling stopped on a 401: the session is over. Say so on the
      // app's sign-in path again (no GET), never as a load failure.
      if (stopped.current) {
        onUnauthorizedRef.current?.();
        return 'unauthorized';
      }
      if (cycle.current && opts?.changed) againAfter.current = true;
      const ok = await baseline();
      return stopped.current ? 'unauthorized' : ok;
    }

    function addItem(added: Service) {
      pendingAdds.current.push({ service: added, seq: loadSeq.current });
      if (itemsRef.current !== null) {
        setItems((cur) => (cur ? withAdds(cur, [{ service: added }]) : cur));
        return;
      }
      // No list to add to: load one. A baseline already out was sent before
      // the add, so the add is re-applied to what it brings.
      void baseline();
    }

    loadRef.current = load;
    reloadRef.current = reload;
    addRef.current = addItem;
    void baseline();
    const id = setInterval(() => void load(false), pollMs);

    // AC-002 — on returning to the tab, re-poll immediately (well within 5s)
    // rather than waiting for the next interval tick.
    function onVisibility() {
      if (document.visibilityState === 'visible') void load(false);
    }
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      // #977 r4 — this run's baseline cycle ends with it: the next run's loads
      // must not join a cancelled one.
      cycle.current = null;
      againAfter.current = false;
      // Nor wait behind this run's baseline or its deferred poll: the next run
      // rebuilds both from its own loads.
      baselineOut.current = null;
      deferredPoll.current = null;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pollMs]);

  // SPEC-ui-quick-wins AC-005 — ONE refresh in flight at a time. The header's
  // freshness button and the health panel's "Retry now" both call this; while a
  // POST is pending every caller gets the same promise, so no second POST is
  // sent and all callers see the same outcome. Cleared once it settles.
  const inflight = useRef<Promise<RefreshOutcome> | null>(null);
  function refresh(): Promise<RefreshOutcome> {
    if (inflight.current) return inflight.current;
    const p = refreshOnce().finally(() => {
      inflight.current = null;
    });
    inflight.current = p;
    return p;
  }

  async function refreshOnce(): Promise<RefreshOutcome> {
    const r = await refreshStatus();
    if (!r.ok) return 'unreachable';
    // A 200 with the same as_of as last time means the poller answered but had
    // nothing newer. Reloading would reset the age over identical evidence —
    // the exact misleading behaviour OQ-5 rejected — so it is reported, not hidden.
    if (r.asOf !== undefined && r.asOf === lastAsOf.current) return 'still-stale';
    // SPEC-ui-quick-wins (#725 review) — "refreshed" only when the list really
    // reloaded. If the follow-up GET failed (or was skipped), nothing on screen
    // changed and the counter was not reset, so it is reported as unreachable,
    // and the new as_of is NOT kept: the next try must still reload.
    if (!(await loadRef.current(false))) return 'unreachable';
    if (r.asOf !== undefined) lastAsOf.current = r.asOf;
    return 'refreshed';
  }

  return (
    <ServicesContext.Provider
      value={{
        items,
        setItems,
        lastUpdatedAt,
        recentChanges,
        // AC-015 — let the consumer drain the queue after enqueuing.
        clearRecentChanges: () => setRecentChanges([]),
        refresh,
        membershipVersion,
        reload: (opts) => reloadRef.current(opts),
        addItem: (added) => addRef.current(added),
        status: items !== null ? 'ready' : firstLoadFailed ? 'error' : 'loading',
      }}
    >
      {children}
    </ServicesContext.Provider>
  );
}

// Nullable on purpose: Catalog and the launcher both call it and branch on
// whether a provider is present.
export function useServicesContext(): ServicesContextValue | null {
  return useContext(ServicesContext);
}
