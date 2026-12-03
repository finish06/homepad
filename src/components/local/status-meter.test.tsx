import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';
import { METER_ORDER, StatusMeter, historyLabel, summaryLabel, type MeterState } from './status-meter';

// SPEC-design-system-v2-migration §5 — the local status-meter, held to the DS
// spec's AC-SM01–SM07 (§2.7.2). Geometry (widths ∝ count, the 8px floor,
// 4px cells) is measured in the browser gate; jsdom has no layout.

expect.extend(toHaveNoViolations);

const parts = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('[data-slot="status-meter-part"]'));

describe('summary (AC-SM01–SM06)', () => {
  it('is a status-meter of variant summary, and its bar is role=img named with every count in order', () => {
    render(<StatusMeter variant="summary" label="Services" counts={{ down: 1, slow: 3, ok: 62, unknown: 4 }} data-testid="m" />);
    const m = screen.getByTestId('m');
    expect(m).toHaveAttribute('data-slot', 'status-meter');
    expect(m).toHaveAttribute('data-variant', 'summary');
    expect(screen.getByRole('img', { name: 'Services: 1 down, 3 slow, 62 online, 4 no status' })).toBeInTheDocument();
  });

  it('draws one part per state with a count, worst first, each growing by its count', () => {
    render(<StatusMeter variant="summary" label="S" counts={{ down: 0, slow: 2, ok: 5, unknown: 1 }} data-testid="m" />);
    const p = parts(screen.getByTestId('m'));
    expect(p.map((e) => e.dataset.state)).toEqual(['slow', 'ok', 'unknown']);
    expect(p.map((e) => e.style.flexGrow)).toEqual(['2', '5', '1']);
    expect(p.every((e) => e.className.includes('min-w-2'))).toBe(true);
  });

  it('paints from the status tokens; unknown has no fill and a dashed muted rim', () => {
    render(<StatusMeter variant="summary" label="S" counts={{ down: 1, slow: 1, ok: 1, unknown: 1 }} data-testid="m" />);
    const byState = Object.fromEntries(parts(screen.getByTestId('m')).map((e) => [e.dataset.state, e.className]));
    expect(byState.down).toContain('bg-danger');
    expect(byState.slow).toContain('bg-warning');
    expect(byState.ok).toContain('bg-success');
    expect(byState.unknown).toMatch(/border-dashed/);
    expect(byState.unknown).toMatch(/border-muted-foreground/);
    expect(byState.unknown).not.toMatch(/\bbg-/);
  });

  it('all zero is a plain muted track', () => {
    render(<StatusMeter variant="summary" label="S" counts={{ down: 0, slow: 0, ok: 0, unknown: 0 }} data-testid="m" />);
    const m = screen.getByTestId('m');
    expect(parts(m)).toHaveLength(0);
    expect(m.querySelector('[data-slot="status-meter-track"]')).toHaveClass('bg-muted');
  });

  it('always shows a four-item legend in the bar order, each with symbol (U+FE0E), word and count', () => {
    render(<StatusMeter variant="summary" label="S" counts={{ down: 0, slow: 0, ok: 26, unknown: 0 }} data-testid="m" />);
    const items = Array.from(screen.getByTestId('m').querySelectorAll<HTMLElement>('[data-slot="status-meter-legend-item"]'));
    expect(items.map((i) => i.dataset.state)).toEqual([...METER_ORDER]);
    expect(items.map((i) => i.textContent)).toEqual(['✕︎Down0', '▲︎Slow0', '✓︎Online26', '?︎No status0']);
    // The symbol is decoration next to its word.
    for (const i of items) expect(i.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('summaryLabel', () => {
    expect(summaryLabel('Health', { down: 2, slow: 0, ok: 23, unknown: 1 })).toBe('Health: 2 down, 0 slow, 23 online, 1 no status');
  });

  it('has no axe violations', async () => {
    const { container } = render(<StatusMeter variant="summary" label="S" counts={{ down: 1, slow: 1, ok: 1, unknown: 1 }} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('history (AC-SM07)', () => {
  const twenty = (bad: number[], state: MeterState = 'down') =>
    Array.from({ length: 20 }, (_, i): MeterState => (bad.includes(i) ? state : 'ok'));

  it('draws equal cells in time order, newest on the right, with the strip named', () => {
    render(<StatusMeter variant="history" label="Emby" cells={twenty([16, 17, 18, 19])} id="h" data-testid="h" />);
    const h = screen.getByTestId('h');
    expect(h).toHaveAttribute('role', 'img');
    expect(h).toHaveAttribute('id', 'h');
    expect(h).toHaveAccessibleName('Emby: last 20 checks, 4 down, 16 online; latest down');
    const cells = Array.from(h.querySelectorAll<HTMLElement>('[data-slot="status-meter-cell"]'));
    expect(cells).toHaveLength(20);
    expect(cells.map((c) => Number(c.dataset.index))).toEqual([...Array(20).keys()]);
    expect(cells.at(-1)!.dataset.state).toBe('down');
    expect(cells.every((c) => c.className.includes('flex-1') && c.className.includes('min-w-1'))).toBe(true);
  });

  it('a cell with no check yet is a plain muted cell, and the label counts only real checks', () => {
    const cells: (MeterState | null)[] = [null, null, 'ok', 'ok', 'slow', 'ok'];
    render(<StatusMeter variant="history" label="Plex" cells={cells} data-testid="h" />);
    const h = screen.getByTestId('h');
    expect(h.querySelector('[data-state="none"]')).toHaveClass('bg-muted');
    expect(h).toHaveAccessibleName('Plex: 4 checks so far, 1 slow, 3 online; latest online');
  });

  it('with no real check yet: "no checks yet", never a trailing comma', () => {
    expect(historyLabel('X', [null, null])).toBe('X: no checks yet');
    expect(historyLabel('X', [])).toBe('X: no checks yet');
  });

  it('an unknown check is a dashed cell', () => {
    render(<StatusMeter variant="history" label="N" cells={['unknown', 'ok']} data-testid="h" />);
    expect(screen.getByTestId('h').querySelector('[data-state="unknown"]')!.className).toMatch(/border-dashed/);
  });

  // #872 review: the counts describe the cells on screen, not the dropped ones.
  it('says how many it shows when it has to drop the oldest, and counts only those', () => {
    expect(historyLabel('Y', twenty([19]), 12)).toBe('Y: last 12 checks shown, 1 down, 11 online; latest down');
    expect(historyLabel('Y', twenty([0, 1]), 12)).toBe('Y: last 12 checks shown, 12 online; latest online');
  });
});

// #872 review: the strip follows its cells. Without a width to measure (jsdom
// has no ResizeObserver) every cell shows, and a strip that grows from 5 to 20
// checks shows all 20, not the first 5.
describe('history follows its cells', () => {
  it('shows every cell when no width is known, and keeps up when cells grow', () => {
    const { rerender } = render(<StatusMeter variant="history" label="H" cells={Array(5).fill('ok')} />);
    expect(screen.getAllByRole('img')[0].querySelectorAll('[data-slot="status-meter-cell"]')).toHaveLength(5);
    rerender(<StatusMeter variant="history" label="H" cells={Array(20).fill('ok')} />);
    const strip = screen.getAllByRole('img')[0];
    expect(strip.querySelectorAll('[data-slot="status-meter-cell"]')).toHaveLength(20);
    expect(strip).toHaveAccessibleName('H: last 20 checks, 20 online; latest online');
  });
});

describe('#872 review', () => {
  it('barHidden hides the bar from screen readers; the legend still says the counts', () => {
    render(<StatusMeter variant="summary" label="S" counts={{ down: 1, slow: 0, ok: 2, unknown: 0 }} barHidden data-testid="m" />);
    const m = screen.getByTestId('m');
    expect(m.querySelector('[data-slot="status-meter-bar"]')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img')).toBeNull();
    expect(m).toHaveTextContent('Down1');
  });
  it('a truncated strip with empty cells counts only real checks in its head', () => {
    const cells = [...Array(10).fill(null), ...Array(4).fill('ok')] as (MeterState | null)[];
    expect(historyLabel('H', cells, 12)).toBe('H: 4 checks so far, 4 online; latest online');
  });
});

// R5b — homepad's extensions for the tile strip (not in DS v2.1): the caller's
// words for the name, per-cell labels (which make the strip a group, since an
// img's children are presentational), and the words again as hidden text for
// a link's aria-describedby.
describe('history — homepad extensions (R5b)', () => {
  it('without them it is the DS strip: role="img", historyLabel words, no extra text', () => {
    render(<StatusMeter variant="history" label="Plex" cells={['ok', 'down']} data-testid="h" />);
    const h = screen.getByTestId('h');
    expect(h).toHaveAttribute('role', 'img');
    expect(h).toHaveAttribute('aria-label', historyLabel('Plex', ['ok', 'down']));
    expect(screen.queryByTestId('status-meter-description')).toBeNull();
  });

  it('cellProps label each cell, and the strip becomes a labelled group', async () => {
    const { container } = render(
      <StatusMeter
        variant="history"
        label="Plex"
        ariaLabel="Last 2 checks: 1 up, 1 down"
        cells={['ok', 'down']}
        data-testid="h"
        cellProps={(i) => ({ role: 'img', 'aria-label': i === 0 ? 'Passed' : 'Failed', 'data-testid': 'cell' })}
      />,
    );
    const h = screen.getByTestId('h');
    expect(h).toHaveAttribute('role', 'group');
    expect(h).toHaveAttribute('aria-label', 'Last 2 checks: 1 up, 1 down');
    const cells = screen.getAllByTestId('cell');
    expect(cells.map((c) => c.getAttribute('aria-label'))).toEqual(['Passed', 'Failed']);
    // The meter's own attributes win over a caller's.
    expect(cells.map((c) => c.getAttribute('data-state'))).toEqual(['ok', 'down']);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('describedById repeats the words as hidden text a link can point at', () => {
    render(
      <>
        <a href="#x" aria-label="Plex" aria-describedby="d">Plex</a>
        <StatusMeter variant="history" label="Plex" ariaLabel="Last 2 checks: 1 up, 1 down" cells={['ok', 'down']} describedById="d" />
      </>,
    );
    expect(screen.getByRole('link', { name: 'Plex' })).toHaveAccessibleDescription('Last 2 checks: 1 up, 1 down');
    expect(screen.getByTestId('status-meter-description')).toHaveClass('sr-only');
  });
});
