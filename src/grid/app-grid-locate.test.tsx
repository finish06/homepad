// SPEC-health-triage §4.3 — a chip press finds the tile: unfold its box if
// needed (saved and announced, like the chevron), scroll it to the middle,
// focus its link and mark it for 2 s (TC-007, TC-008).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import AppGrid from './AppGrid';
import * as api from '../api';
import { RECENT_KEY } from '../lib/recentlyOpened';
import { triageFixture } from './app-grid-triage-fixture';

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  saveCategoryWidth: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  setFavorite: vi.fn(),
  setLayout: vi.fn(),
  getCollapsedCategories: vi.fn(),
  setCollapsedCategories: vi.fn(),
}));

let scrolled: { el: Element; opts: unknown }[] = [];
beforeEach(() => {
  window.innerWidth = 1920;
  localStorage.clear();
  const { cats, svcs } = triageFixture();
  vi.mocked(api.categories).mockResolvedValue(cats);
  vi.mocked(api.services).mockResolvedValue(svcs);
  vi.mocked(api.getCollapsedCategories).mockResolvedValue([]);
  vi.mocked(api.setCollapsedCategories).mockResolvedValue(true);
  scrolled = [];
  Element.prototype.scrollIntoView = vi.fn(function (this: Element, opts?: unknown) {
    scrolled.push({ el: this, opts });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

type Props = Partial<React.ComponentProps<typeof AppGrid>>;
function renderGrid(props: Props = {}) {
  const all = { isAdmin: false, editMode: false, showUptimeDisplay: false, ...props };
  const r = render(<AppGrid {...all} />);
  return { ...r, rerender: (next: Props) => r.rerender(<AppGrid {...all} {...next} />) };
}
const wrapOf = (id: string) =>
  document.querySelector(`[data-testid="app-grid"] .app-grid-tool-wrap[data-service-id="${id}"]`) as HTMLElement | null;
const linkOf = (id: string) => wrapOf(id)?.querySelector('[data-testid="tool-link"]') as HTMLElement | null;

describe('locate (AC-007, AC-010, TC-007)', () => {
  it('scrolls the grid tile to the centre, focuses its link and marks it for 2 s', async () => {
    // Sonarr is in Recently opened too; that copy is never the target.
    localStorage.setItem(RECENT_KEY, JSON.stringify(['sonarr']));
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    await screen.findByTestId('recently-opened-row');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    const wrap = wrapOf('sonarr')!;
    expect(linkOf('sonarr')).toHaveFocus();
    expect(wrap).toHaveClass('is-located');
    expect(scrolled.at(-1)!.el).toBe(wrap);
    expect(scrolled.at(-1)!.opts).toEqual({ block: 'center', behavior: 'smooth' });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(wrap).not.toHaveClass('is-located');
  });

  it('the same service again (a new seq) locates again', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    (document.activeElement as HTMLElement).blur();
    rerender({ locate: { serviceId: 'sonarr', seq: 2 } });
    expect(linkOf('sonarr')).toHaveFocus();
  });

  it('under reduced motion the scroll is instant (AC-009)', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((q: string) => ({ matches: q === '(prefers-reduced-motion: reduce)', addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    expect(scrolled.at(-1)!.opts).toEqual({ block: 'center', behavior: 'auto' });
  });

  it('a tile not on the page: nothing happens, focus stays where it was (AC-010)', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    const chip = document.createElement('button');
    document.body.appendChild(chip);
    chip.focus();
    rerender({ locate: { serviceId: 'gone', seq: 1 } });
    expect(chip).toHaveFocus();
    expect(scrolled).toEqual([]);
    chip.remove();
  });
});

describe('locate edge cases (review of #797)', () => {
  it('a remounted grid does not replay a press the last one handled', async () => {
    const all = { isAdmin: false, editMode: false, showUptimeDisplay: false, locate: { serviceId: 'sonarr', seq: 3 } };
    const { rerender } = render(<AppGrid key="a" {...all} locate={null} />);
    await screen.findByTestId('app-grid');
    rerender(<AppGrid key="a" {...all} />);
    expect(linkOf('sonarr')).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    const before = scrolled.length;
    rerender(<AppGrid key="b" {...all} />);
    await screen.findByTestId('app-grid');
    await new Promise((r) => setTimeout(r, 50));
    expect(scrolled.length).toBe(before);
    expect(document.body).toHaveFocus();
  });

  it('a press while the grid loads runs once it has loaded', async () => {
    const { rerender } = renderGrid();
    // Pressed after the (re)mount, before the grid has loaded.
    expect(screen.queryByTestId('app-grid')).toBeNull();
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    await screen.findByTestId('app-grid');
    await waitFor(() => expect(linkOf('sonarr')).toHaveFocus());
  });

  it('an unfold whose save fails drops the request; a later unfold by hand does not take focus', async () => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c1']);
    vi.mocked(api.setCollapsedCategories).mockResolvedValue(false);
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    await waitFor(() => expect(wrapOf('sonarr')).toBeNull());
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    // The PUT fails and the fold comes back.
    await waitFor(() => expect(screen.getByTestId('tile-toast')).toBeInTheDocument());
    await waitFor(() => expect(wrapOf('sonarr')).toBeNull());
    const before = scrolled.length;
    vi.mocked(api.setCollapsedCategories).mockResolvedValue(true);
    const chevron = screen.getByRole('button', { name: 'Media apps' });
    chevron.focus();
    chevron.click();
    await waitFor(() => expect(wrapOf('sonarr')).not.toBeNull());
    expect(chevron).toHaveFocus();
    expect(scrolled.length).toBe(before);
  });
});

describe('locate in a folded box (AC-008, TC-008)', () => {
  it('opens the box through the chevron path (one PUT, announced), then focuses the tile', async () => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c1']);
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    await waitFor(() => expect(wrapOf('sonarr')).toBeNull());
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    await waitFor(() => expect(linkOf('sonarr')).toHaveFocus());
    expect(wrapOf('sonarr')).toHaveClass('is-located');
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent('Media expanded.');
    await waitFor(() => expect(api.setCollapsedCategories).toHaveBeenCalledTimes(1));
    expect(api.setCollapsedCategories).toHaveBeenCalledWith([]);
  });

  it('with the filter on, the fold step is skipped: no PUT, no announcement (AC-008)', async () => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c1']);
    const { rerender } = renderGrid({ attentionOnly: true });
    await screen.findByTestId('app-grid');
    await waitFor(() => expect(wrapOf('sonarr')).not.toBeNull());
    rerender({ attentionOnly: true, locate: { serviceId: 'sonarr', seq: 1 } });
    expect(linkOf('sonarr')).toHaveFocus();
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent('');
    await new Promise((r) => setTimeout(r, 50));
    expect(api.setCollapsedCategories).not.toHaveBeenCalled();
  });
});
