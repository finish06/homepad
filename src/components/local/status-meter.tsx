import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration §5 — a LOCAL stand-in for the design
// system's v2.1 `status-meter` (DS spec §2.7.2, AC-SM01–SM07; design-system
// #16). The pinned registry tag (v2.1.0) doesn't ship it yet; when a tag does,
// this file is replaced by `shadcn add @homelab/status-meter` and its callers
// keep their props. Built on v2 tokens only: --danger / --warning / --success
// fills, a dashed --muted-foreground rim for "not monitored", --muted for "no
// check yet". Colour is never the only signal: the summary always has a legend
// with symbol, word and count, and both variants are role="img" with a label
// that states the counts.

export type MeterState = 'down' | 'slow' | 'ok' | 'unknown';

// AC-SM02 — the summary's order: worst first, in the inline direction.
export const METER_ORDER: readonly MeterState[] = ['down', 'slow', 'ok', 'unknown'];

// AC-T03 (d) — U+FE0E after each symbol so iOS doesn't draw an emoji.
export const METER_WORDS: Record<MeterState, { glyph: string; word: string; spoken: string }> = {
  down: { glyph: '✕︎', word: 'Down', spoken: 'down' },
  slow: { glyph: '▲︎', word: 'Slow', spoken: 'slow' },
  ok: { glyph: '✓︎', word: 'Online', spoken: 'online' },
  // Everything without a status: not monitored, no result yet (UNKNOWN), or a
  // status this app doesn't know. "Not monitored" alone would be wrong for the
  // last two (#872 review).
  unknown: { glyph: '?︎', word: 'No status', spoken: 'no status' },
};

// AC-SM05 — the fill per state; unknown has no fill, only a dashed rim.
// Every part carries the same 1px border (transparent under a fill, which
// paints beneath it), so the dashed rim doesn't make "not monitored" wider
// than its count (AC-SM02's ±1px).
const FILL: Record<MeterState, string> = {
  down: 'border border-transparent bg-danger',
  slow: 'border border-transparent bg-warning',
  ok: 'border border-transparent bg-success',
  unknown: 'border border-dashed border-muted-foreground',
};
// The legend symbol reads the state's text colour (a word, so ≥4.5:1).
const GLYPH: Record<MeterState, string> = {
  down: 'text-danger-text',
  slow: 'text-warning-text',
  ok: 'text-success-text',
  unknown: 'text-muted-foreground',
};

export type MeterCounts = Record<MeterState, number>;

/** AC-SM06 — "<label>: N down, N slow, N online, N no status", the counts in the bar's order. */
export function summaryLabel(label: string, counts: MeterCounts): string {
  return `${label}: ${METER_ORDER.map((s) => `${counts[s]} ${METER_WORDS[s].spoken}`).join(', ')}`;
}

/** AC-SM07 — counts only real checks, worst first, leaves out states at 0; never a trailing comma. When the strip
 * shows only the newest `shown` cells, the label describes those cells and no others (#872 review). */
export function historyLabel(label: string, cells: readonly (MeterState | null)[], shown = cells.length): string {
  const visible = shown < cells.length ? cells.slice(cells.length - shown) : cells;
  const real = visible.filter((c): c is MeterState => c !== null);
  if (real.length === 0) return `${label}: no checks yet`;
  const parts = METER_ORDER.filter((s) => real.some((c) => c === s)).map(
    (s) => `${real.filter((c) => c === s).length} ${METER_WORDS[s].spoken}`,
  );
  const latest = real[real.length - 1];
  const span = real.length === visible.length && visible.length >= 20 ? `last ${visible.length} checks` : `${real.length} check${real.length === 1 ? '' : 's'} so far`;
  // "last N checks shown" only when all N are real checks (#872 review).
  const head = shown < cells.length && real.length === visible.length ? `last ${shown} checks shown` : span;
  return `${label}: ${head}, ${parts.join(', ')}; latest ${METER_WORDS[latest].spoken}`;
}

type SummaryProps = {
  variant: 'summary';
  /** Required: the bar's accessible name starts with it (AC-SM06). */
  label: string;
  counts: MeterCounts;
  className?: string;
  /** Extra content at the end of the legend row (homepad: the freshness stamp). */
  legendEnd?: React.ReactNode;
  /** The bar repeats counts the page already says next to it (homepad's
   * health chips): hide the bar from the accessibility tree and let the
   * legend's text carry the counts, so a screen reader hears them once
   * (#872 review). */
  barHidden?: boolean;
  'data-testid'?: string;
  'data-stale'?: string;
};

type HistoryProps = {
  variant: 'history';
  label: string;
  /** Oldest first; null = no check yet. */
  cells: readonly (MeterState | null)[];
  /** The strip's id, so a tile link can point aria-describedby at it (AC-SM07). */
  id?: string;
  className?: string;
  'data-testid'?: string;
  /**
   * homepad extension (not in DS v2.1, design-system issue to follow): the
   * strip's accessible name in the caller's words, instead of historyLabel().
   */
  ariaLabel?: string;
  /**
   * homepad extension: per-cell attributes (a label naming result and time,
   * hover handlers for a tooltip, test ids). With it the strip is a labelled
   * role="group" rather than role="img", because an img's children are
   * presentational and the cells' own labels would be hidden.
   */
  /**
   * homepad extension: render the strip's words a second time as hidden TEXT
   * with this id, for a tile link's aria-describedby. A describedby target's
   * aria-label is not used by every description computation (jsdom's
   * dom-accessibility-api skips it), text content always is.
   */
  describedById?: string;
  cellProps?: (index: number) => React.HTMLAttributes<HTMLSpanElement> & Record<`data-${string}`, string | boolean | undefined>;
};

export function StatusMeter(props: SummaryProps | HistoryProps) {
  return props.variant === 'summary' ? <Summary {...props} /> : <History {...props} />;
}

function Summary({ label, counts, className, legendEnd, barHidden = false, 'data-testid': testId, 'data-stale': stale }: SummaryProps) {
  const shown = METER_ORDER.filter((s) => counts[s] > 0);
  return (
    <div data-slot="status-meter" data-variant="summary" data-testid={testId} data-stale={stale} className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div
        {...(barHidden ? { 'aria-hidden': true } : { role: 'img', 'aria-label': summaryLabel(label, counts) })}
        data-slot="status-meter-bar"
        className="flex h-2 w-full gap-1"
      >
        {shown.length === 0 ? (
          <span data-slot="status-meter-track" className="h-full w-full rounded-full bg-muted" />
        ) : (
          shown.map((s) => (
            <span
              key={s}
              data-slot="status-meter-part"
              data-state={s}
              data-count={counts[s]}
              // AC-SM02/SM03 — width ∝ count, never under 8px. Set through the
              // CSSOM (React's style prop), which the CSP allows.
              style={{ flexGrow: counts[s], flexBasis: 0 }}
              className={cn('h-full min-w-2 rounded-full', FILL[s])}
            />
          ))
        )}
      </div>
      <div data-slot="status-meter-legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {METER_ORDER.map((s) => (
          <span key={s} data-slot="status-meter-legend-item" data-state={s} className="inline-flex items-center gap-1 whitespace-nowrap">
            <span aria-hidden="true" className={GLYPH[s]}>
              {METER_WORDS[s].glyph}
            </span>
            <span>{METER_WORDS[s].word}</span>
            <span className={cn('tabular-nums', counts[s] > 0 && s !== 'unknown' && 'font-semibold text-foreground')}>{counts[s]}</span>
          </span>
        ))}
        {legendEnd}
      </div>
    </div>
  );
}

// AC-SM07 — a cell is never narrower than 4px; the 1px hairline is the gap.
const MIN_CELL = 4;
const GAP = 1;

function History({ label, cells, id, className, 'data-testid': testId, ariaLabel, cellProps, describedById }: HistoryProps) {
  const ref = useRef<HTMLDivElement>(null);
  // How many cells fit; until a width is known (no ResizeObserver, or a
  // zero-width first layout) every cell shows. Re-measured when the cell
  // count changes too, not only on resize (#872 review).
  const [fit, setFit] = useState(Number.POSITIVE_INFINITY);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      setFit(w > 0 ? Math.max(1, Math.floor((w + GAP) / (MIN_CELL + GAP))) : Number.POSITIVE_INFINITY);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [cells.length]);
  const shown = Math.min(cells.length, fit);
  const visible = cells.slice(cells.length - shown);
  const words = ariaLabel ?? historyLabel(label, cells, shown);
  const strip = (
    <div
      ref={ref}
      id={id}
      role={cellProps ? 'group' : 'img'}
      aria-label={words}
      data-slot="status-meter"
      data-variant="history"
      data-testid={testId}
      className={cn('flex h-2 w-full gap-px', className)}
    >
      {visible.map((c, i) => {
        const index = cells.length - shown + i;
        return (
          <span
            key={index}
            {...cellProps?.(index)}
            data-slot="status-meter-cell"
            data-index={index}
            data-state={c ?? 'none'}
            className={cn('h-full min-w-1 flex-1 rounded-[2px]', c === null ? 'bg-muted' : FILL[c])}
          />
        );
      })}
    </div>
  );
  if (!describedById) return strip;
  return (
    <>
      {strip}
      <span id={describedById} className="sr-only" data-testid="status-meter-description">
        {words}
      </span>
    </>
  );
}
