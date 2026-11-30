// SPEC-health-triage §4.3 — a chip press finds the tile: unfold its box if
// needed (saved and announced, like the chevron), scroll it to the middle,
// focus its link and mark it for 2 s (TC-007, TC-008).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import AppGrid from './AppGrid';
import * as api from '../api';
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
  document.querySelector(`[data-testid="app-grid"] .app-grid-tool-wrap[data-service-id="${id}"]:not([data-favorite-copy])`) as HTMLElement | null;
const linkOf = (id: string) => wrapOf(id)?.querySelector('[data-testid="tool-link"]') as HTMLElement | null;

describe('locate (AC-007, AC-010, TC-007)', () => {
  it('scrolls the grid tile to the centre, focuses its link and marks it for 2 s', async () => {
    // SPEC-favorites-recents AC-024 — Sonarr is a favorite too, so a copy of
    // its tile sits first on the page, in the Favorites box; that copy is
    // never the target.
    const { cats, svcs } = triageFixture();
    vi.mocked(api.categories).mockResolvedValue(cats);
    vi.mocked(api.services).mockResolvedValue(svcs.map((x) => (x.id === 'sonarr' ? { ...x, favorite: true } : x)));
    const { rerender } = renderGrid();
    await screen.findByTestId('favorites-box');
    const copy = document.querySelector('[data-favorite-copy][data-service-id="sonarr"]')!;
    expect(copy).not.toBeNull();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    const wrap = wrapOf('sonarr')!;
    expect(linkOf('sonarr')).toHaveFocus();
    expect(wrap).toHaveClass('is-located');
    expect(scrolled.at(-1)!.el).toBe(wrap);
    expect(scrolled.at(-1)!.opts).toEqual({ block: 'center', behavior: 'smooth' });
    expect(wrap).not.toBe(copy);
    expect(copy).not.toHaveClass('is-located');
    expect(copy.contains(document.activeElement)).toBe(false);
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
  // App holds the request until the grid says it is handled, then clears it,
  // so a remounted grid never sees a handled press again.
  it('reports each request once it is handled', async () => {
    const onLocated = vi.fn();
    const { rerender } = renderGrid({ onLocated });
    await screen.findByTestId('app-grid');
    rerender({ onLocated, locate: { serviceId: 'sonarr', seq: 4 } });
    expect(onLocated).toHaveBeenCalledTimes(1);
    expect(onLocated).toHaveBeenCalledWith(4);
    rerender({ onLocated, locate: { serviceId: 'gone', seq: 5 } });
    expect(onLocated).toHaveBeenLastCalledWith(5);
  });

  // Review of #797: a press made while the previous grid was still loading,
  // just before a remount by key (after an import), was dropped: the new grid
  // took the request in hand as already handled.
  it('a press the last grid never handled runs in the remounted grid', async () => {
    const all = { isAdmin: false, editMode: false, showUptimeDisplay: false };
    const pending = new Promise<never>(() => {});
    vi.mocked(api.services).mockReturnValueOnce(pending);
    const onLocated = vi.fn();
    const { rerender } = render(<AppGrid key="a" {...all} onLocated={onLocated} />);
    rerender(<AppGrid key="a" {...all} onLocated={onLocated} locate={{ serviceId: 'sonarr', seq: 1 }} />);
    expect(screen.queryByTestId('app-grid')).toBeNull();
    expect(onLocated).not.toHaveBeenCalled();
    rerender(<AppGrid key="b" {...all} onLocated={onLocated} locate={{ serviceId: 'sonarr', seq: 1 }} />);
    await screen.findByTestId('app-grid');
    await waitFor(() => expect(linkOf('sonarr')).toHaveFocus());
    expect(onLocated).toHaveBeenCalledWith(1);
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

// Review of #797: while arranging, tiles are drag items. Focusing a link
// inside one, or marking a wrapper whose className the drag rewrites, does not
// hold. So a chip press there only scrolls the tile into view: focus stays on
// the chip and nothing is marked.
describe('locate in a folded box, reported handled (review of #802)', () => {
  // Reported only once the tile is located, so a grid that remounts while
  // the box is still unfolding gets the request again instead of losing it.
  it('onLocated comes after the unfold, with the tile already focused', async () => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c1']);
    let focusedWhenTold: boolean | null = null;
    const onLocated = vi.fn(() => {
      focusedWhenTold = linkOf('sonarr') !== null && document.activeElement === linkOf('sonarr');
    });
    const { rerender } = renderGrid({ onLocated });
    await screen.findByTestId('app-grid');
    await waitFor(() => expect(wrapOf('sonarr')).toBeNull());
    rerender({ onLocated, locate: { serviceId: 'sonarr', seq: 1 } });
    await waitFor(() => expect(linkOf('sonarr')).toHaveFocus());
    expect(onLocated).toHaveBeenCalledTimes(1);
    expect(focusedWhenTold).toBe(true);
  });
});

describe('locate while arranging', () => {
  it('an admin (tiles are drag items): scrolls to the tile; no focus move, no mark', async () => {
    const { rerender } = renderGrid({ isAdmin: true, editMode: true });
    await screen.findByTestId('app-grid');
    const chip = document.createElement('button');
    document.body.appendChild(chip);
    chip.focus();
    const onLocated = vi.fn();
    rerender({ isAdmin: true, editMode: true, onLocated, locate: { serviceId: 'sonarr', seq: 1 } });
    expect(scrolled.at(-1)!.el).toBe(wrapOf('sonarr'));
    expect(chip).toHaveFocus();
    expect(wrapOf('sonarr')).not.toHaveClass('is-located');
    expect(onLocated).toHaveBeenCalledWith(1);
    chip.remove();
  });

  // Review of #802: a member arranging (to star favourites) gets plain tiles,
  // not drag items, so locate's focus and mark still hold (AC-007).
  it('a member: the full locate, focus and mark', async () => {
    const { rerender } = renderGrid({ editMode: true });
    await screen.findByTestId('app-grid');
    rerender({ editMode: true, locate: { serviceId: 'sonarr', seq: 1 } });
    expect(linkOf('sonarr')).toHaveFocus();
    expect(wrapOf('sonarr')).toHaveClass('is-located');
  });
});

// Review of #802: a newer press replaces an older one still waiting on its
// unfold, so the older one can't take focus from it later.
describe('a newer press wins over a pending one', () => {
  it('the older pending locate is dropped', async () => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c1']);
    let release!: (ok: boolean) => void;
    vi.mocked(api.setCollapsedCategories).mockReturnValue(new Promise((r) => (release = r)));
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    await waitFor(() => expect(wrapOf('sonarr')).toBeNull());
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    rerender({ locate: { serviceId: 'loose', seq: 2 } });
    expect(linkOf('loose')).toHaveFocus();
    await act(async () => release(true));
    expect(linkOf('loose')).toHaveFocus();
  });
});

describe('locate never shows the "saved groups not loaded" notice', () => {
  // Review of #797: the unfold used the chevron's path, and with it the
  // notice that folds won't be saved. The user didn't fold anything.
  it('after a failed GET, a locate that unfolds a box says only "expanded"', async () => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(null);
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    // Fold Media by hand (that fold is told), then let the toast go.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => screen.getByRole('button', { name: 'Media apps' }).click());
    expect(screen.getByTestId('tile-toast')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByTestId('tile-toast')).toBeNull();
    vi.useRealTimers();
    rerender({ locate: { serviceId: 'sonarr', seq: 1 } });
    await waitFor(() => expect(linkOf('sonarr')).toHaveFocus());
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent(/^Media expanded\.$/);
    expect(screen.queryByTestId('tile-toast')).toBeNull();
    expect(api.setCollapsedCategories).not.toHaveBeenCalled();
  });
});
