// SPEC-health-widget — the health widget's body. WidgetArea draws it in the
// third widget slot (the `.widget` frame); everything below is unchanged
// except the reserved loading height (#745) and the prop name `showDetails`.
//
// v15 — Health summary panel (design spec §4.2). Rebuilds v14's count-strip
// StatusBar into a glass verdict panel: a status LED + a loud headline
// ("All systems operational" / "N services need attention" / "Checking…" /
// "No services yet") + a service·group·monitored sub-line on the left, and
// count chips + a per-service meter + a freshness legend on the right.
//
// It still derives purely from the already-loaded ServicesContext (no new
// fetch). Two v14 features are preserved verbatim: the five status states
// (UP/DOWN/DEGRADED/UNKNOWN/NOT_MONITORED) feed the aggregate, and the count
// chips remain quick-peek buttons — clicking one opens a popover listing that
// bucket's services as links (Escape / outside-click / re-click dismiss).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { safeHref } from '../lib/safeUrl';
import { useServicesContext } from '../services';
import type { Service, ServiceStatus } from '../api';
import { BAND_CLASS, bandOf, isDown } from '../lib/statusBands';
import { attentionLabel, attentionOrder, type AttentionItem } from './attention';
import { forgetOnRealBlur, useOnUnmountWithFocus } from '../lib/focusKeep';
import { readRowShown, readSubline, writeRowShown, writeSubline } from './healthAttentionCache';

// Which chip's popover is open (if any).
type PeekStatus = 'UP' | 'DOWN_DEGRADED' | 'NOT_MONITORED';
// SPEC-health-triage §4.1 — which element opened it: a count chip, or the
// attention row's "+N more". Kept apart from the bucket, since both open DOWN.
type PeekOpener = 'count' | 'more';

export type HealthVariant = 'loading' | 'not-monitored' | 'stale' | 'attention' | 'operational';
// App reads only the variant (§4.4 "Who decides"), so that is all that goes
// up: a new down or slow count with the same variant must not re-render Home.
export type HealthVerdict = { variant: HealthVariant };

// SPEC-health-triage §4.1 — the chip cap follows the width, so each named
// chip keeps room for its name (#816): 1 at 480px and below, 2 at 481–1023px,
// 3 from 1024px. Read during render, so the first paint has the right count;
// matchMedia is absent in jsdom and very old browsers, which count as wide.
const CAP_QUERIES = ['(max-width: 480px)', '(max-width: 1023px)'];
// One MediaQueryList per query, not new ones per render: the panel re-renders
// every second. Re-made only if window.matchMedia itself is replaced (tests do).
let capMql: { mm: typeof window.matchMedia | undefined; lists: (MediaQueryList | null)[] } | null = null;
function capLists(): (MediaQueryList | null)[] {
  const mm = window.matchMedia;
  if (!capMql || capMql.mm !== mm) capMql = { mm, lists: CAP_QUERIES.map((q) => mm?.(q) ?? null) };
  return capMql.lists;
}
// Changes come from the lists' own `change` and from window `resize`. A
// width query only changes when the viewport does, so `resize` still reaches
// the cap if the lists are re-made after subscribing (a test or a polyfill
// replacing matchMedia); readCap always reads the current lists.
function subscribeCap(cb: () => void) {
  const lists = capLists();
  lists.forEach((mq) => mq?.addEventListener?.('change', cb));
  window.addEventListener('resize', cb);
  return () => {
    lists.forEach((mq) => mq?.removeEventListener?.('change', cb));
    window.removeEventListener('resize', cb);
  };
}
function readCap() {
  const [phone, tablet] = capLists();
  return phone?.matches ? 1 : tablet?.matches ? 2 : 3;
}

// Status-dot color coding in the popover, matching the tiles (Catalog.tsx):
// UP green, DOWN/DEGRADED red, NOT_MONITORED dashed neutral ring.
const peekDot: Record<ServiceStatus, string> = {
  UP: 'bg-emerald-500',
  DOWN: 'bg-red-500',
  DEGRADED: 'bg-red-500',
  UNKNOWN: 'bg-neutral-300',
  NOT_MONITORED: 'bg-transparent border-2 border-dashed border-neutral-400 dark:border-neutral-500',
};

const PEEK_META: Record<PeekStatus, { testId: string; label: string; match: (s: Service) => boolean }> = {
  UP: { testId: 'status-bar-up', label: 'UP', match: (s) => s.status === 'UP' },
  DOWN_DEGRADED: {
    testId: 'status-bar-down',
    label: 'DOWN',
    match: (s) => isDown(s.status),
  },
  NOT_MONITORED: {
    testId: 'status-bar-not-monitored',
    label: 'not monitored',
    match: (s) => s.status === 'NOT_MONITORED',
  },
};

// Meter banding (SPEC-v24 §3.2): BAND_CLASS[bandOf(status)] colours a tick and bandOf orders
// ticks into the green / gray / red bands, healthy-first; within a band, layout
// order is preserved (§3.4). Shared with the App Grid box header's status bar
// (SPEC-group-header-collapse AC-003), so the two never band a status apart.

// SPEC-v24 §12.2, AC-V24-NM3b — where "Connect a status source" sends people.
// OQ-4 resolved the CTA's target to documentation rather than an in-app setup
// flow; this is the setup page in the public repo, so it works from any install.
const MONITORING_DOCS_URL = 'https://github.com/finish06/homepad/blob/main/docs/monitoring.md';

// SPEC-health-widget (#771) — the longest common loaded headline and subline,
// held by the verdict's text cells in every state (see the JSX). The subline
// holds this user's last loaded subline instead when there is one (#819).
const HEADLINE_RESERVE = '00 services need attention';
const SUBLINE_RESERVE = '000 services across 00 groups · 000 monitored';

// §4.2 stale thresholds (§5.3): freshness label → amber past 5 min, red past 15.
function staleness(ageMs: number): 'fresh' | 'amber' | 'red' {
  if (ageMs > 15 * 60 * 1000) return 'red';
  if (ageMs > 5 * 60 * 1000) return 'amber';
  return 'fresh';
}

function formatAgo(ageMs: number): string {
  const s = Math.max(0, Math.floor(ageMs / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `updated ${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `updated ${m}m ago`;
  return `updated ${Math.floor(m / 60)}h ago`;
}

// SPEC-health-bar-visibility-toggle / SPEC-health-widget — `showDetails` is
// whether this person sees the counts and meter (their list doesn't hide
// `healthDetails`). It hides the DISTRIBUTION block and nothing else: the
// verdict (LED, headline, subline) and the freshness label always render
// (AC-003/AC-013). Hiding the whole widget is WidgetArea's job, not this one's.
// Defaults to true so an omitted prop keeps today's behaviour (AC-001).
//
// SPEC-kid-accounts — `canRetry` (default true) gates "Retry now". The re-poll
// it sends (POST /api/status/refresh) is refused to a kid session, so the kid
// shell passes false: the stale verdict still reports, but offers no action
// that could only 403.
// SPEC-health-triage — the attention row's props, all optional so an isolated
// render is today's panel: `userId` keys the loading reserve's cache,
// `onLocate` is a chip press, `canFilter` shows "Show only these" (adults
// outside arranging; App decides), `attentionOnly`/`onAttentionOnly` are the
// switch's state and its request, and `onVariant` reports the verdict up so
// App never works out staleness or attention itself (§4.4).
export default function StatusBar({
  showDetails = true,
  canRetry = true,
  userId,
  onLocate,
  canFilter = false,
  attentionOnly = false,
  onAttentionOnly,
  onVariant,
}: {
  showDetails?: boolean;
  canRetry?: boolean;
  userId?: string;
  onLocate?: (serviceId: string) => void;
  canFilter?: boolean;
  attentionOnly?: boolean;
  onAttentionOnly?: (on: boolean) => void;
  // null once this panel unmounts, so a filter can't outlive it.
  onVariant?: (v: HealthVerdict | null) => void;
} = {}) {
  const ctx = useServicesContext();
  const [peek, setPeek] = useState<PeekStatus | null>(null);
  const [peekOpener, setPeekOpener] = useState<PeekOpener>('count');
  // SPEC-v24 §12.2 — "Not now" on the NOT MONITORED state. Deliberately component
  // state and nothing more: the dismiss is session-scoped (OQ-4b), so it holds
  // while the panel stays mounted and is gone on the next load. Persisting it
  // would need both a storage decision and a way to undo it, and would let a
  // stray click permanently hide the fact that nothing is being checked.
  const [monitoringNoticeDismissed, setMonitoringNoticeDismissed] = useState(false);
  // SPEC-v24 §12.3 — "Retry now" state. `retrying` disables the button while the
  // backend re-polls; `retryNote` is the honest outcome when the retry did NOT
  // produce fresh evidence (unreachable / nothing newer). A successful retry
  // needs no note: the context reloads and the panel leaves STALE on its own.
  const [retrying, setRetrying] = useState(false);
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Partial<Record<PeekStatus, HTMLButtonElement | null>>>({});
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const headlineRef = useRef<HTMLHeadingElement>(null);
  // AC-029a — set by the row as it unmounts with focus inside it; the layout
  // effect below then moves focus to the headline, never <body>.
  const rowHadFocus = useRef(false);
  const cap = useSyncExternalStore(subscribeCap, readCap, () => 3);
  // §4.2 — read once: did the row show after this user's last load?
  const [reserveRow] = useState(() => readRowShown(userId));
  // #819 — read once and held for the visit, loading and loaded, so the
  // card is as tall loaded as it was loading.
  const [sublineReserve] = useState(() => readSubline(userId) ?? SUBLINE_RESERVE);

  // Freshness self-tick — recompute the "updated Xs ago" label each second so it
  // counts up (and crosses the stale thresholds) without a new fetch.
  const lastUpdatedAt = ctx?.lastUpdatedAt ?? null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lastUpdatedAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [lastUpdatedAt]);

  // Outside-click dismiss for the quick-peek popover (v14 behavior preserved).
  useEffect(() => {
    if (!peek) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      const onTrigger =
        Object.values(triggerRefs.current).some((b) => b?.contains(target)) || !!moreRef.current?.contains(target);
      if (!onTrigger && !popoverRef.current?.contains(target)) setPeek(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [peek]);

  // Escape dismiss — closes and returns focus to the triggering chip.
  useEffect(() => {
    if (!peek) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const trigger = peekOpener === 'more' ? moreRef.current : triggerRefs.current[peek];
        setPeek(null);
        trigger?.focus();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [peek, peekOpener]);

  const items = ctx?.items ?? null;
  const loading = items === null;
  const empty = !loading && items.length === 0;

  // Aggregate derivation (§4.2). idle (NOT_MONITORED) and UNKNOWN never promote
  // the LED — only DOWN → red, else DEGRADED → amber, else operational green.
  const up = loading || empty ? 0 : items.filter(PEEK_META.UP.match).length;
  const down = loading || empty ? 0 : items.filter((s) => s.status === 'DOWN').length;
  const degraded = loading || empty ? 0 : items.filter((s) => s.status === 'DEGRADED').length;
  const notMonitored = loading || empty ? 0 : items.filter(PEEK_META.NOT_MONITORED.match).length;
  const total = loading || empty ? 0 : items.length;
  const monitored = loading || empty ? 0 : items.filter((s) => s.status !== 'NOT_MONITORED').length;
  const groups = loading || empty ? 0 : new Set((items ?? []).map((s) => s.categoryName ?? '·uncategorized')).size;

  const attention = down + degraded;

  // SPEC-v24 §12.2 — the fleet is present but nothing is being checked. Trigger is
  // the monitored count reaching zero (OQ-10), not "some service is unmonitored":
  // one monitored service means the panel still has evidence to report on.
  //
  // Note this can only be true when `attention` is 0 — DOWN and DEGRADED are
  // monitored statuses, so any attention at all implies monitored > 0. The
  // ordering below is still explicit so the precedence does not rest on that.
  const fleetUnmonitored = !loading && !empty && monitored === 0;
  const ageMs = lastUpdatedAt == null ? null : now - lastUpdatedAt;
  // SPEC-v24 §12.3 — past the red freshness threshold the verdict stands down:
  // the data cannot support a green or red claim any more, so the panel reports
  // the age instead. Same threshold the freshness label already uses (no new
  // magic number). The not-monitored state is exempt — there is no verdict there
  // to stand down, and "not being checked" is the more specific truth.
  const stale = !loading && !empty && !fleetUnmonitored && ageMs != null && staleness(ageMs) === 'red';

  // SPEC-ui-cleanup-18.3.0 AC-006 (#451) — a retry note belongs to the stale
  // period it was earned in. Leaving STALE drops it, so a later stale period
  // starts clean until the user retries again. (React's "adjust state during
  // render" pattern: no effect, no extra paint of the old note.)
  const [wasStale, setWasStale] = useState(stale);
  if (stale !== wasStale) {
    setWasStale(stale);
    if (!stale) setRetryNote(null);
  }

  async function retryNow() {
    if (!ctx || retrying) return;
    setRetrying(true);
    setRetryNote(null);
    const outcome = await ctx.refresh();
    setRetrying(false);
    if (outcome === 'unreachable') setRetryNote('Could not reach the status source — still showing the last confirmed state.');
    else if (outcome === 'still-stale') setRetryNote('Re-checked, but the status source has nothing newer yet.');
  }
  // "Not now" collapses the action row ONLY. The verdict itself keeps standing
  // down, because dismissing a notice does not start monitoring anything — and
  // a panel that answered the dismiss with a green "All systems operational"
  // would re-introduce the exact false claim this state exists to remove.
  const showMonitoringActions = fleetUnmonitored && !monitoringNoticeDismissed;

  const variant = loading
    ? 'loading'
    : fleetUnmonitored
      ? 'not-monitored'
      : stale
        ? 'stale'
        : attention > 0
          ? 'attention'
          : 'operational';
  const severity = down > 0 ? 'down' : degraded > 0 ? 'degraded' : 'none';

  // SPEC-health-triage §4.5 — the attention row shows only in the attention
  // verdict: never loading, STALE or not monitored (the guard, AC-025).
  const rowShown = variant === 'attention';
  // The order is kept across the one-second tick; only the shown labels are
  // redone each second.
  const ordered = useMemo(() => (rowShown ? attentionOrder(items ?? []) : []), [rowShown, items]);
  const named = (ordered.length > cap ? ordered.slice(0, cap) : ordered).map((sv) => attentionLabel(sv, now));
  const moreCount = ordered.length - named.length;

  // §4.4 — report the verdict up, once per change.
  const onVariantRef = useRef(onVariant);
  onVariantRef.current = onVariant;
  useEffect(() => {
    onVariantRef.current?.({ variant });
  }, [variant]);
  useEffect(() => () => onVariantRef.current?.(null), []);

  // §4.2, AC-024 — once loaded, whether the row was drawn, for the next
  // load's reserve. Written when it changes, not on every poll.
  const written = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;
    const key = `${userId}|${rowShown}`;
    if (written.current === key) return;
    written.current = key;
    writeRowShown(userId, rowShown);
  }, [loading, rowShown, userId]);

  // AC-029a — the row unmounted with focus inside it.
  useLayoutEffect(() => {
    if (rowShown || !rowHadFocus.current) return;
    rowHadFocus.current = false;
    headlineRef.current?.focus();
  }, [rowShown]);

  let headline: string;
  let subline: string;
  if (loading) {
    headline = 'Checking services…';
    subline = 'Reading the latest status…';
  } else if (empty) {
    headline = 'No services yet';
    subline = 'Add your first service to get started';
  } else if (fleetUnmonitored) {
    // The panel has no evidence, so it states that instead of a verdict. The
    // sub-line is careful to say what still works: the tiles are not broken,
    // they simply cannot report.
    headline = 'Status is not being checked';
    subline = `${total} service${total === 1 ? '' : 's'}, none of them monitored · tiles will launch, but they cannot report`;
  } else if (stale) {
    // Whole minutes, so the number matches what the freshness label implies and
    // ticks with it. The sub-line says exactly what is on screen: the last
    // state that was confirmed, not the current one.
    const minutes = Math.round((ageMs ?? 0) / 60_000);
    const at = new Date(lastUpdatedAt ?? 0).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    headline = `Status is ${minutes} minute${minutes === 1 ? '' : 's'} old`;
    subline = `Last successful check ${at} · showing the last state that was confirmed`;
  } else if (attention > 0) {
    headline = `${attention} service${attention === 1 ? '' : 's'} need${attention === 1 ? 's' : ''} attention`;
    subline = `${total} service${total === 1 ? '' : 's'} across ${groups} group${groups === 1 ? '' : 's'} · ${monitored} monitored`;
  } else {
    headline = 'All systems operational';
    subline = `${total} service${total === 1 ? '' : 's'} across ${groups} group${groups === 1 ? '' : 's'} · ${monitored} monitored`;
  }

  // #819 — the loaded subline, for the next load's reserve. Written when it
  // changes, not on every poll.
  const writtenSubline = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;
    const key = `${userId}|${subline}`;
    if (writtenSubline.current === key) return;
    writtenSubline.current = key;
    writeSubline(userId, subline);
  }, [loading, subline, userId]);

  // AC-003 — the preference gates exactly this block (chips + meter + legend).
  // Falsy means the block is UNMOUNTED, not visually hidden: the chips are real
  // buttons, so they must leave the a11y tree rather than linger in it (AC-015).
  const showMetrics = !loading && !empty && showDetails;

  // Quick-peek chips (v14). Down chip carries down+degraded; its number takes the
  // severity color when >0 (AC-V15-017). Rendered only when their count > 0.
  const chips: { peekId: PeekStatus; count: number; label: string; sev: 'up' | 'down' | 'degraded' | 'idle' }[] = [];
  if (up > 0) chips.push({ peekId: 'UP', count: up, label: `${up} UP`, sev: 'up' });
  if (attention > 0)
    chips.push({
      peekId: 'DOWN_DEGRADED',
      count: attention,
      label: `${attention} DOWN`,
      sev: down > 0 ? 'down' : 'degraded',
    });
  if (notMonitored > 0)
    chips.push({ peekId: 'NOT_MONITORED', count: notMonitored, label: `${notMonitored} not monitored`, sev: 'idle' });

  // AC-016 — with the distribution hidden, fold the counts it would have carried
  // into the subline so the breakdown is not lost outright. Gated on the same
  // conditions as the chips above, so the two can never disagree about what is
  // worth reporting. Untouched while the bar is visible: this preference must
  // not change the default view for anyone.
  //
  // SPEC-health-widget §4.5 (#745) — the counts get a line of their own, so the
  // subline above them can't wrap differently once they arrive; while services
  // load that line is held empty.
  let counts: string | null = null;
  if (!showDetails && !loading && !empty) {
    const parts = [`${up} online`];
    if (attention > 0) parts.push(`${attention} down`);
    if (notMonitored > 0) parts.push(`${notMonitored} not monitored`);
    counts = parts.join(' · ');
  }

  // If a poll empties the open bucket, drop its stale popover.
  // A popover "+N more" opened closes when "+N more" goes (the list fell to
  // the cap, or the row went): cleared, not just hidden, so it can't come back
  // by itself when the list grows again.
  const moreGone = peekOpener === 'more' && moreCount === 0;
  useEffect(() => {
    if (peek && moreGone) setPeek(null);
  }, [peek, moreGone]);
  const openSegment = peek && !moreGone ? chips.find((s) => s.peekId === peek) : undefined;
  const peekServices = openSegment
    ? (items ?? []).filter(PEEK_META[peek!].match).slice().sort((a, b) => a.name.localeCompare(b.name))
    : [];

  return (
    <div data-testid="status-bar" role="status" aria-label="Service status summary" className="relative">
      {/* SPEC-health-widget — the widget area holds the shared width now, so
          the panel's left edge still aligns with the header wordmark and the
          grid below (#196); this wrapper no longer adds its own. */}
      <div data-testid="status-bar-content">
        <div className="health" data-variant={variant} data-severity={severity}>
          <div className="health-verdict">
            <span
              data-testid="health-led"
              className="health-led"
              data-variant={variant}
              data-severity={severity}
              aria-hidden="true"
            />
            {/* SPEC-health-widget §4.5 (#745, #771) — the headline and the
                subline each hold the height of a typical loaded line
                (data-reserve, drawn hidden by CSS in the same grid cell), so
                how a font wraps "Checking services…" against "All systems
                operational" can't move the page when services arrive. The
                reserve is a pseudo-element: it is not in the text or the
                a11y tree. */}
            {/* tabIndex -1: focus lands here when the attention row unmounts
                with focus inside it (SPEC-health-triage AC-029a). */}
            <h2
              ref={headlineRef}
              data-testid="health-headline"
              className="health-headline"
              data-reserve={HEADLINE_RESERVE}
              tabIndex={-1}
            >
              <span>{headline}</span>
            </h2>
            <p data-testid="health-subline" className="health-subline" data-reserve={sublineReserve}>
              <span>{subline}</span>
              {counts && (
                <span className="health-subline-counts">
                  <span className="sr-only"> · </span>
                  {counts}
                </span>
              )}
              {!showDetails && loading && (
                <span className="health-subline-counts health-reserve" aria-hidden="true">
                  0 online
                </span>
              )}
            </p>
            {/* AC-003 / OQ-3 — the freshness stamp normally rides in the legend
                row, which lives inside the distribution block. With that block
                hidden the stamp would vanish with it, and "when was this last
                read" is exactly what must survive. Re-home it on the verdict
                while hidden; the visible layout is untouched. */}
            {!showDetails && ageMs != null && (
              <span
                data-testid="health-updated"
                className="health-updated health-updated--verdict"
                data-stale={staleness(ageMs)}
              >
                {formatAgo(ageMs)}
              </span>
            )}
            {/* SPEC-health-widget §4.5 (#745) — while services load, hold the
                stamp's row so the loaded verdict-only panel is the same height. */}
            {!showDetails && loading && (
              <span className="health-updated health-updated--verdict health-reserve" aria-hidden="true">
                just now
              </span>
            )}
            {stale && canRetry && (
              <div className="health-notice-actions">
                {/* AC-V24-ST4 — prods the backend poller via the context; the
                    words for a non-fresh outcome live in retryNote (ST5). */}
                <button
                  type="button"
                  data-testid="health-retry"
                  className="health-notice-cta health-notice-cta--button"
                  disabled={retrying}
                  onClick={() => void retryNow()}
                >
                  {retrying ? 'Retrying…' : 'Retry now'}
                </button>
                {retryNote && (
                  <span data-testid="health-retry-note" className="health-retry-note" role="status">
                    {retryNote}
                  </span>
                )}
              </div>
            )}
            {showMonitoringActions && (
              <div className="health-notice-actions">
                {/* SPEC-v24 §12.2. AC-V24-NM3b — the primary CTA opens the
                    monitoring setup page (OQ-4: link to documentation). It is a
                    real link, not a button, so it works with middle-click and
                    reads as navigation to assistive tech. AC-V24-NM3a — "Not
                    now" collapses this whole row. */}
                <a
                  data-testid="health-connect-cta"
                  className="health-notice-cta"
                  href={MONITORING_DOCS_URL}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Connect a status source
                </a>
                <button
                  type="button"
                  data-testid="health-dismiss"
                  className="health-notice-dismiss"
                  onClick={() => setMonitoringNoticeDismissed(true)}
                >
                  Not now
                </button>
              </div>
            )}
          </div>

          {/* SPEC-health-widget §4.5 (#745) — while services load, the
              details area is held at its loaded size and left empty: the same
              chip, meter and legend boxes, invisible and out of the a11y tree.
              No spinner, no shimmer (AC-025). */}
          {loading && showDetails && (
            <div className="health-metrics health-reserve" data-testid="health-reserve" aria-hidden="true">
              <div className="health-chips">
                <span className="health-chip">
                  <span className="health-chip-n">0</span>
                  <span className="health-chip-label">UP</span>
                </span>
              </div>
              <div className="health-meter" />
              <div className="health-legend">
                <span className="health-legend-item">
                  <span className="health-legend-sw" /> Online
                </span>
                <span className="health-legend-item">
                  <span className="health-legend-sw" /> Offline
                </span>
                <span className="health-legend-item">
                  <span className="health-legend-sw" /> Not monitored
                </span>
                <span className="health-updated">just now</span>
              </div>
            </div>
          )}

          {showMetrics && (
            <div className="health-metrics">
              <div className="health-chips">
                {chips.map((seg) => (
                  <button
                    key={seg.peekId}
                    type="button"
                    data-testid={PEEK_META[seg.peekId].testId}
                    ref={(el) => {
                      triggerRefs.current[seg.peekId] = el;
                    }}
                    aria-haspopup="dialog"
                    aria-expanded={!!openSegment && peek === seg.peekId && peekOpener === 'count'}
                    aria-label={`Show ${seg.count} service${seg.count === 1 ? '' : 's'} that are ${PEEK_META[seg.peekId].label}`}
                    onClick={() => {
                      if (openSegment && peek === seg.peekId && peekOpener === 'count') setPeek(null);
                      else {
                        setPeek(seg.peekId);
                        setPeekOpener('count');
                      }
                    }}
                    className="health-chip"
                    data-sev={seg.sev}
                  >
                    <span className="health-chip-n">{seg.count}</span>
                    <span className="health-chip-label">{PEEK_META[seg.peekId].label}</span>
                  </button>
                ))}
              </div>

              {/* One tick per service, grouped into three status bands
                  (GREEN → GRAY → RED, healthy-first; SPEC-v24). Ticks keep their
                  layout order within a band — sort by band, then layout index.
                  Decorative — the chips carry the accessible numbers, so the
                  meter is aria-hidden. */}
              {/* AC-V24-NM2 — every tick would be gray in the not-monitored
                  state, so the meter is omitted rather than drawn empty. The
                  chips stay; only the meter goes. */}
              {!fleetUnmonitored && (
                <div
                  data-testid="health-meter"
                  className="health-meter"
                  data-stale={stale ? 'true' : undefined}
                  aria-hidden="true"
                >
                  {(items ?? [])
                    .map((s, i) => ({ s, i }))
                    .sort((a, b) => bandOf(a.s.status) - bandOf(b.s.status) || a.i - b.i)
                    .map(({ s }) => (
                      <span
                        key={s.id}
                        data-tick
                        data-status={s.status}
                        className={`health-tick ${BAND_CLASS[bandOf(s.status)]}`}
                      />
                    ))}
                </div>
              )}

              <div className="health-legend">
                {/* The swatches are a key for the meter. With the meter gone in
                    the not-monitored state they would be explaining something
                    that is not on screen, so they go with it. The freshness
                    label stays — when the status was last read still matters. */}
                {!fleetUnmonitored && (
                  <>
                    <span className="health-legend-item">
                      <span className="health-legend-sw health-tick-up" /> Online
                    </span>
                    <span className="health-legend-item">
                      <span className="health-legend-sw health-tick-down" /> Offline
                    </span>
                    <span className="health-legend-item">
                      <span className="health-legend-sw health-tick-idle" /> Not monitored
                    </span>
                  </>
                )}
                {ageMs != null && (
                  <span
                    data-testid="health-updated"
                    className="health-updated"
                    data-stale={staleness(ageMs)}
                  >
                    {formatAgo(ageMs)}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* SPEC-health-triage §4.2 — while services load, hold the row when
              it showed after the last load: invisible, out of the a11y tree. */}
          {loading && reserveRow && (
            <div
              className={`health-attention health-reserve${canFilter ? ' health-attention-reserve-filter' : ''}`}
              data-testid="health-attention-reserve"
              aria-hidden="true"
            >
              <ul className="health-attention-list">
                <li className="health-attention-item">
                  <span className="health-attention-chip">
                    <span className="health-attention-pill">
                      <span className="health-attention-name">Service</span>
                    </span>
                  </span>
                </li>
              </ul>
              {canFilter && <span className="health-attention-only">Show only these</span>}
            </div>
          )}

          {rowShown && (
            <AttentionRow
              items={named}
              moreCount={moreCount}
              moreRef={moreRef}
              moreExpanded={!!openSegment && peekOpener === 'more'}
              onMore={() => {
                if (openSegment && peekOpener === 'more') setPeek(null);
                else {
                  setPeek('DOWN_DEGRADED');
                  setPeekOpener('more');
                }
              }}
              onLocate={onLocate}
              canFilter={canFilter}
              attentionOnly={attentionOnly}
              onAttentionOnly={onAttentionOnly}
              onUnmountWithFocus={() => {
                rowHadFocus.current = true;
              }}
            />
          )}
        </div>
      </div>

      {openSegment && <StatusPeekPopover services={peekServices} popoverRef={popoverRef} />}
    </div>
  );
}

// SPEC-health-triage §4.1, §4.4 — the attention row: one chip per service
// that is down or slow (up to the cap), "+N more", and "Show only these".
// aria-live off, so the ticking durations aren't read out inside the panel's
// role=status (AC-027). Its own component so that, as it unmounts, it can tell
// whether focus was inside it before the DOM goes (AC-029a): React runs a
// function component's layout-effect cleanup before removing its host nodes.
function AttentionRow({
  items,
  moreCount,
  moreRef,
  moreExpanded,
  onMore,
  onLocate,
  canFilter,
  attentionOnly,
  onAttentionOnly,
  onUnmountWithFocus,
}: {
  items: AttentionItem[];
  moreCount: number;
  moreRef: React.MutableRefObject<HTMLButtonElement | null>;
  moreExpanded: boolean;
  onMore: () => void;
  onLocate?: (serviceId: string) => void;
  canFilter: boolean;
  attentionOnly: boolean;
  onAttentionOnly?: (on: boolean) => void;
  onUnmountWithFocus: () => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  useOnUnmountWithFocus(rowRef, onUnmountWithFocus);
  // §4.4 — a poll removed the chip (or "+N more") that held focus while the
  // row stays: focus goes to the first chip, never <body>. Checked after every
  // commit. Focus that really left (to another element or blank space)
  // forgets the record; a blur caused by the chip's removal doesn't.
  const lastFocused = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const last = lastFocused.current;
    if (!last || last.isConnected) return;
    lastFocused.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    rowRef.current?.querySelector<HTMLElement>('button')?.focus();
  });
  return (
    <div
      ref={rowRef}
      className="health-attention"
      data-testid="health-attention"
      aria-live="off"
      data-filter={canFilter || undefined}
      onFocus={(e) => {
        lastFocused.current = e.target as HTMLElement;
      }}
      onBlur={forgetOnRealBlur(lastFocused)}
    >
      <ul className="health-attention-list" aria-label="Services that need attention">
        {items.map((a) => (
          <li key={a.service.id} className="health-attention-item">
            <button
              type="button"
              className="health-attention-chip"
              data-testid="health-attention-chip"
              data-service-id={a.service.id}
              data-status={a.service.status}
              title={a.service.name}
              // AC-026 — the name in words. An aria-label rather than sr-only
              // pieces, so no browser can put a space before the comma; it
              // starts with the visible name, so voice control still matches.
              aria-label={`Go to ${a.service.name}, ${a.spoken}`}
              onClick={() => onLocate?.(a.service.id)}
            >
              <span className="health-attention-pill">
                <span className="health-attention-dot" aria-hidden="true" />
                <span className="health-attention-name">{a.service.name}</span>
                <span className="health-attention-state" aria-hidden="true">
                  {a.short}
                </span>
              </span>
            </button>
          </li>
        ))}
        {moreCount > 0 && (
          <li className="health-attention-item health-attention-item--more">
            <button
              type="button"
              ref={moreRef}
              className="health-attention-chip"
              data-testid="health-attention-more"
              aria-haspopup="dialog"
              aria-expanded={moreExpanded}
              aria-label={`and ${moreCount} more`}
              onClick={onMore}
            >
              <span className="health-attention-pill">+{moreCount} more</span>
            </button>
          </li>
        )}
      </ul>
      {canFilter && (
        <button
          type="button"
          className="health-attention-only"
          data-testid="health-attention-only"
          aria-pressed={attentionOnly}
          onClick={() => onAttentionOnly?.(!attentionOnly)}
        >
          Show only these
        </button>
      )}
    </div>
  );
}

// Quick-peek popover (v14, unchanged): a positioned overlay listing the bucket's
// services as new-tab links. z-30 sits above tiles (z-10), below the launcher.
function StatusPeekPopover({
  services,
  popoverRef,
}: {
  services: Service[];
  popoverRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={popoverRef}
      data-testid="status-peek-popover"
      role="dialog"
      aria-label="Services in this status"
      className="absolute left-1/2 top-full z-30 mt-1 -translate-x-1/2 w-72 max-w-[calc(100vw-1rem)]
                 overflow-y-auto max-h-[clamp(180px,40vh,320px)]
                 rounded-xl border border-neutral-200 bg-white text-left shadow-lg
                 dark:border-neutral-700 dark:bg-neutral-900"
    >
      {services.map((s) => (
        <a
          key={s.id}
          href={safeHref(s.url)}
          target="_blank"
          rel="noreferrer noopener"
          className="flex items-center gap-2 px-3 py-2 text-sm text-neutral-800 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${peekDot[s.status] ?? peekDot.UNKNOWN}`} />
          <span className="truncate">{s.name}</span>
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="ml-auto h-3 w-3 shrink-0 text-neutral-400"
          >
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
        </a>
      ))}
    </div>
  );
}
