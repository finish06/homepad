// SPEC-health-triage §4.4 — "Show only these" in the grid: only down and
// slow tiles, boxes open with no chevron, no Favorites box or add buttons,
// nothing saved, and no skeleton shape written (TC-010, AC-013).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import AppGrid from './AppGrid';
import * as api from '../api';
import { SHAPE_KEY } from './gridShapeCache';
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

beforeEach(() => {
  window.innerWidth = 1920;
  localStorage.clear();
  const { cats, svcs } = triageFixture();
  vi.mocked(api.categories).mockResolvedValue(cats);
  // Plex (UP) is a favorite, so the Favorites box shows when not filtered.
  vi.mocked(api.services).mockResolvedValue(svcs.map((x) => (x.id === 'plex' ? { ...x, favorite: true } : x)));
  // Tools is folded: a filtered view draws boxes open anyway.
  vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c3']);
  vi.mocked(api.setCollapsedCategories).mockResolvedValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

type Props = Partial<React.ComponentProps<typeof AppGrid>>;
function renderGrid(props: Props = {}) {
  const all = { isAdmin: true, editMode: false, showUptimeDisplay: false, userId: 'u1', onAddToBox: vi.fn(), ...props };
  const r = render(<AppGrid {...all} />);
  return { ...r, rerender: (next: Props) => r.rerender(<AppGrid {...all} {...next} />) };
}
const tileIds = () =>
  Array.from(document.querySelectorAll('[data-testid="app-grid"] .app-grid-tool-wrap:not([data-favorite-copy])')).map((el) => (el as HTMLElement).dataset.serviceId);
const boxTitles = () => screen.getAllByTestId('box-title').map((h) => h.textContent);

describe('filter on (AC-011, AC-012, TC-010)', () => {
  it('only isDown tiles; boxes without any gone; boxes open with no chevron; no Favorites box, no add buttons', async () => {
    renderGrid({ attentionOnly: true });
    await screen.findByTestId('app-grid');
    expect(tileIds().sort()).toEqual(['immich', 'loose', 'sonarr']);
    expect(boxTitles()).toEqual(['Media', 'Tools', 'Uncategorized']);
    expect(screen.queryAllByTestId('box-chevron')).toEqual([]);
    // SPEC-favorites-recents AC-007 — hidden, so a down app shows once.
    expect(screen.queryByTestId('favorites-box')).toBeNull();
    expect(document.querySelectorAll('[data-favorite-copy]')).toHaveLength(0);
    // SPEC-edit-mode-controls: the grid's Add box row is gone for everyone; the
    // box menu is an arranging-only control.
    expect(screen.queryByTestId('box-menu')).toBeNull();
    expect(screen.queryByTestId('box-add-from-library')).toBeNull();
    expect(screen.getByTestId('app-grid')).toHaveAttribute('data-attention-only', 'true');
    // Tools is folded in the saved set, but draws open.
    const tools = document.querySelector('[data-box-id="c3"]') as HTMLElement;
    expect(within(tools).getByTestId('box-tools')).toBeInTheDocument();
  });

  it('turning it on and off saves nothing (no collapse PUT, no width or order write)', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    rerender({ attentionOnly: true });
    rerender({ attentionOnly: false });
    expect(api.setCollapsedCategories).not.toHaveBeenCalled();
    expect(api.saveCategoryWidth).not.toHaveBeenCalled();
    expect(api.setCategoryOrder).not.toHaveBeenCalled();
    // The saved fold comes back.
    const tools = document.querySelector('[data-box-id="c3"]') as HTMLElement;
    expect(within(tools).queryByTestId('box-tools')).toBeNull();
    expect(screen.getAllByTestId('box-chevron').length).toBeGreaterThan(0);
  });
});

describe('no skeleton shape while filtered (AC-013)', () => {
  it('writes no shape while on; the full grid shape after it turns off', async () => {
    const { rerender } = renderGrid({ attentionOnly: true });
    await screen.findByTestId('app-grid');
    await new Promise((r) => setTimeout(r, 800));
    expect(localStorage.getItem(SHAPE_KEY)).toBeNull();
    rerender({ attentionOnly: false });
    await waitFor(() => expect(localStorage.getItem(SHAPE_KEY)).not.toBeNull());
    // Favorites (Plex), Media, Games, Tools, Empty and Uncategorized: the full
    // grid, with the saved fold back on Tools.
    const shape = JSON.parse(localStorage.getItem(SHAPE_KEY)!);
    expect(shape.boxes).toHaveLength(6);
    expect(shape.boxes[0]).toEqual({ span: 6, count: 1, collapsed: false, favorites: true });
    expect(shape.boxes.map((b: { collapsed: boolean }) => b.collapsed)).toEqual([false, false, false, true, false, false]);
  });
});

// Review of #797: the grid recorded the focused tile only once filtering was
// already on. In Safari a click on "Show only these" leaves focus on the tile
// the keyboard was on; if that tile is UP the filter removes it, and focus
// must go to the first tile left, never <body> (AC-029a).
describe('focus on a tile the filter hides (AC-029a)', () => {
  const linkOf = (id: string) =>
    // The app's own tile, never its Favorites copy.
    document.querySelector(`[data-testid="app-grid"] [data-service-id="${id}"]:not([data-favorite-copy]) [data-testid="tool-link"]`) as HTMLElement | null;

  it('an UP tile focused as the filter turns on: focus goes to the first tile left', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    linkOf('plex')!.focus();
    rerender({ attentionOnly: true });
    expect(linkOf('plex')).toBeNull();
    expect(linkOf('sonarr')).toHaveFocus();
  });

  it('a down tile focused as the filter turns on keeps focus', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    linkOf('sonarr')!.focus();
    rerender({ attentionOnly: true });
    expect(linkOf('sonarr')).toHaveFocus();
  });

  it('a tile the user left before the filter turned on: focus is not moved', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    const link = linkOf('plex')!;
    link.focus();
    link.blur();
    await new Promise((r) => setTimeout(r, 0));
    rerender({ attentionOnly: true });
    expect(document.body).toHaveFocus();
  });

  // Review of #802: a record whose tile went away before the filter turned
  // on (arranging redrew the grid) must not move focus later.
  it('a tile record gone stale before the filter turns on: focus is not moved', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    linkOf('plex')!.focus();
    rerender({ editMode: true });
    rerender({ editMode: false });
    expect(document.body).toHaveFocus();
    rerender({ attentionOnly: true });
    expect(document.body).toHaveFocus();
  });

  // Review of #802: arranging redraws an admin's tiles as drag items; the
  // filtered-focus restore must not focus a link inside one.
  it('an admin starts arranging with focus on a filtered tile: no restore into a drag item', async () => {
    const { rerender } = renderGrid({ attentionOnly: true });
    await screen.findByTestId('app-grid');
    linkOf('sonarr')!.focus();
    rerender({ attentionOnly: false, editMode: true });
    expect(linkOf('sonarr')).not.toBeNull();
    expect(linkOf('sonarr')).not.toHaveFocus();
  });
});

// #812 — the same gap for what isn't a tile. While filtered no box draws its
// fold chevron, boxes with nothing down go with their titles, and the
// Favorites box goes. Focus left on one of those as the filter turns on (the Safari
// click again) goes to the box's first tile left, else the first tile left;
// never <body>.
describe('focus on a chevron, box title or Favorites copy the filter hides (#812, AC-029a)', () => {
  const linkOf = (id: string) =>
    // The app's own tile, never its Favorites copy.
    document.querySelector(`[data-testid="app-grid"] [data-service-id="${id}"]:not([data-favorite-copy]) [data-testid="tool-link"]`) as HTMLElement | null;
  const boxPart = (boxId: string, testId: string) =>
    document.querySelector(`[data-box-id="${boxId}"] [data-testid="${testId}"]`) as HTMLElement | null;

  it("a box's chevron: focus goes to that box's first tile left", async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    // Tools (folded): its first tile left is Immich, not the grid's first (Sonarr).
    boxPart('c3', 'box-chevron')!.focus();
    rerender({ attentionOnly: true });
    expect(screen.queryAllByTestId('box-chevron')).toEqual([]);
    expect(linkOf('immich')).toHaveFocus();
  });

  it("the chevron of a box the filter removes: focus goes to the first tile left", async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    boxPart('c2', 'box-chevron')!.focus();
    rerender({ attentionOnly: true });
    expect(document.querySelector('[data-box-id="c2"]')).toBeNull();
    expect(linkOf('sonarr')).toHaveFocus();
  });

  it('the title of a box the filter removes: focus goes to the first tile left', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    boxPart('c2', 'box-title')!.focus();
    rerender({ attentionOnly: true });
    expect(linkOf('sonarr')).toHaveFocus();
  });

  const copyLink = (id: string) =>
    document.querySelector(`[data-favorite-copy][data-service-id="${id}"] [data-testid="tool-link"]`) as HTMLElement | null;

  it('a Favorites copy: focus goes to the first tile left', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('favorites-box');
    copyLink('plex')!.focus();
    rerender({ attentionOnly: true });
    expect(screen.queryByTestId('favorites-box')).toBeNull();
    expect(linkOf('sonarr')).toHaveFocus();
  });

  it('a chevron the user left before the filter turned on: focus is not moved', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    const chev = boxPart('c1', 'box-chevron')!;
    chev.focus();
    chev.blur();
    await new Promise((r) => setTimeout(r, 0));
    rerender({ attentionOnly: true });
    expect(document.body).toHaveFocus();
  });

  it('a box title that stays: focus is not moved', async () => {
    const { rerender } = renderGrid();
    await screen.findByTestId('app-grid');
    boxPart('c1', 'box-title')!.focus();
    rerender({ attentionOnly: true });
    expect(boxPart('c1', 'box-title')).toHaveFocus();
  });

  // #814 review — the filter turns off and the tile's box is folded again:
  // focus goes to that box's chevron, never <body>.
  it("a tile whose box is folded again as the filter turns off: focus goes to the box's chevron", async () => {
    const { rerender } = renderGrid({ attentionOnly: true });
    await screen.findByTestId('app-grid');
    linkOf('immich')!.focus();
    rerender({ attentionOnly: false });
    expect(linkOf('immich')).toBeNull();
    expect(boxPart('c3', 'box-chevron')).toHaveFocus();
  });

  // #814 review — focus on a Favorites copy as the filter turns on with
  // nothing down: it waits, then goes back to the same copy.
  it('a Favorites copy, with no tile left while filtered: focus goes back to that copy', async () => {
    const { cats, svcs } = triageFixture();
    vi.mocked(api.services).mockResolvedValue(svcs.map((x) => ({ ...x, status: 'UP' as const, favorite: x.id === 'plex' })));
    vi.mocked(api.categories).mockResolvedValue(cats);
    const { rerender } = renderGrid();
    await screen.findByTestId('favorites-box');
    copyLink('plex')!.focus();
    rerender({ attentionOnly: true });
    expect(screen.queryByTestId('favorites-box')).toBeNull();
    expect(screen.queryAllByTestId('tool-link')).toEqual([]);
    rerender({ attentionOnly: false });
    expect(copyLink('plex')).toHaveFocus();
  });
});
