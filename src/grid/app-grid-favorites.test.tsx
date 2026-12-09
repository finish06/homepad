// SPEC-favorites-recents — the Favorites box (TC-001, TC-002, TC-004, TC-005,
// TC-006, TC-007, TC-009, TC-010, TC-014, TC-015). Web only: the box is
// worked out from the served list; nothing here may write the shared catalog.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import AppGrid, { FAVORITE_SAVE_FAILED } from './AppGrid';
import * as api from '../api';
import type { Category, Service } from '../api';
import { closestTileWrap, findCopyWrap, findTileWrap, firstTileLink, focusFallback } from '../lib/focusKeep';
import * as services from '../services';

expect.extend(toHaveNoViolations);

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  saveTilesAcross: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  deleteService: vi.fn(),
  setFavorite: vi.fn(),
  setLayout: vi.fn(),
  getCollapsedCategories: vi.fn(),
  setCollapsedCategories: vi.fn(),
}));

const cat = (id: string, name: string, sortIndex: number): Category => ({ id, name, sortIndex, gridWidth: 4 });
const svc = (id: string, categoryId: string | null, favorite = false): Service =>
  ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
    categoryId,
    slug: id,
    description: '',
    url: `https://${id}.test`,
    icon: '',
    status: 'UP',
    favorite,
    iconLight: false,
    iconDark: false,
  }) as Service;

// Three boxes; favorites in Tools (box 3), Media (box 1) and Uncategorized.
// Served order puts Tools' apps first, so page order is not served order.
function fixture() {
  const cats = [cat('c1', 'Media', 0), cat('c2', 'Games', 1), cat('c3', 'Tools', 2)];
  const svcs = [
    svc('immich', 'c3', true),
    svc('grafana', 'c3'),
    svc('paperless', 'c3', true),
    svc('plex', 'c1'),
    svc('sonarr', 'c1', true),
    svc('steam', 'c2'),
    svc('loose', null, true),
  ];
  return { cats, svcs };
}

const CATALOG_WRITES = [
  api.setCategoryOrder,
  api.saveTilesAcross,
  api.renameCategory,
  api.deleteCategory,
  api.createCategory,
  api.setLayout,
  api.setCollapsedCategories,
] as const;

beforeEach(() => {
  window.innerWidth = 1920;
  localStorage.clear();
  const { cats, svcs } = fixture();
  vi.mocked(api.categories).mockResolvedValue(cats);
  vi.mocked(api.services).mockResolvedValue(svcs);
  vi.mocked(api.setFavorite).mockResolvedValue(true);
  vi.mocked(api.getCollapsedCategories).mockResolvedValue([]);
  for (const w of CATALOG_WRITES) vi.mocked(w).mockResolvedValue(true as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

type Props = Partial<React.ComponentProps<typeof AppGrid>>;
async function renderGrid(props: Props = {}) {
  const all = { isAdmin: false, editMode: false, showUptimeDisplay: false, ...props };
  const r = render(<AppGrid {...all} />);
  await screen.findByTestId('app-grid');
  return { ...r, rerender: (next: Props) => r.rerender(<AppGrid {...all} {...next} />) };
}
const favBox = () => screen.queryByTestId('favorites-box');
const copyIds = () =>
  Array.from(favBox()?.querySelectorAll<HTMLElement>('.app-grid-tool-wrap') ?? []).map((el) => el.dataset.serviceId);
const copyWrap = (id: string) => favBox()?.querySelector<HTMLElement>(`[data-service-id="${id}"]`) ?? null;
const ownWrap = (id: string) => findTileWrap(screen.getByTestId('app-grid'), id)!;
const announced = () => screen.getByTestId('app-grid-announce').textContent;

const MODES: { label: string; props: Props }[] = [
  { label: 'normal, admin', props: { isAdmin: true } },
  { label: 'normal, member', props: {} },
  { label: 'admin arranging', props: { isAdmin: true, editMode: true } },
  { label: 'member arranging', props: { editMode: true } },
  { label: 'kid, normal', props: { isKid: true } },
  { label: 'kid, "Pick favorites"', props: { isKid: true, editMode: true } },
];

describe('the box (AC-001, AC-002, AC-003, TC-001)', () => {
  it('is the first box in app-grid, titled "Favorites", in page order', async () => {
    await renderGrid();
    const grid = screen.getByTestId('app-grid');
    expect(grid.firstElementChild).toBe(favBox());
    expect(within(favBox()!).getByRole('heading', { level: 2 })).toHaveTextContent(/^Favorites$/);
    // Media (box 1), then Tools (box 3) in its own order, Uncategorized last.
    expect(copyIds()).toEqual(['sonarr', 'immich', 'paperless', 'loose']);
  });

  it('each app also stays in its own box', async () => {
    await renderGrid();
    for (const id of ['sonarr', 'immich', 'paperless', 'loose']) {
      const own = ownWrap(id);
      expect(favBox()!.contains(own)).toBe(false);
      expect(own.closest('[data-box-id]')).not.toBeNull();
    }
    expect(screen.getAllByTestId('app-grid-box')).toHaveLength(4);
  });

  it('no favorites: no box', async () => {
    vi.mocked(api.services).mockResolvedValue(fixture().svcs.map((s) => ({ ...s, favorite: false })));
    await renderGrid();
    expect(favBox()).toBeNull();
  });

  it('an empty dashboard: no box', async () => {
    vi.mocked(api.services).mockResolvedValue([]);
    await renderGrid();
    expect(favBox()).toBeNull();
  });

  // SPEC-box-layout-fill §3.8 — Auto (OQ-4's "half the row" is superseded),
  // and first in list order, so it packs first, top left (AC-026).
  it('is Auto and first in the DOM (SPEC-box-layout-fill AC-026)', async () => {
    await renderGrid();
    const sections = Array.from(document.querySelectorAll('.app-grid > .app-grid-box'));
    expect(sections[0]).toBe(favBox());
  });

  it('the box is named by its heading; the title ★ is hidden and not a control', async () => {
    await renderGrid();
    expect(screen.getByRole('region', { name: 'Favorites' })).toBe(favBox());
    const star = within(favBox()!).getByTestId('favorites-box-star');
    expect(star).toHaveAttribute('aria-hidden', 'true');
    expect(star.closest('button, a, [tabindex]')).toBeNull();
    expect(star.querySelector('svg')).toHaveAttribute('width', '18');
    expect(star.querySelector('svg')).toHaveAttribute('height', '18');
    // The ★ sits before the title, where a chevron would (in the header's
    // lead group, SPEC-box-layout-fill §3.14).
    expect(star.parentElement?.nextElementSibling).toBe(within(favBox()!).getByTestId('favorites-box-title'));
  });

  it('after a remount on new data (a restore), the box matches the new favorites (AC-025, TC-014)', async () => {
    const { unmount } = await renderGrid();
    expect(copyIds()).toEqual(['sonarr', 'immich', 'paperless', 'loose']);
    unmount();
    vi.mocked(api.services).mockResolvedValue(fixture().svcs.map((s) => ({ ...s, favorite: s.id === 'steam' })));
    await renderGrid();
    expect(copyIds()).toEqual(['steam']);
  });
});

describe('no catalog controls, in any mode (AC-005, TC-002)', () => {
  it.each(MODES)('$label: no chevron, grip, width, rename, delete or empty-box button; copies have no pencil or grip', async ({ props }) => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c1']);
    await renderGrid({ onAddToBox: vi.fn(), ...props });
    const box = favBox()!;
    for (const id of [
      'box-chevron',
      'box-drag-handle',
      'across-btn-0',
      'across-btn-3',
      'box-rename',
      'box-delete',
      'box-add-from-library',
      'tile-edit',
      'tile-drag-handle',
    ]) {
      expect(within(box).queryAllByTestId(id)).toEqual([]);
    }
    expect(box).not.toHaveAttribute('data-box-id');
  });

  it.each(MODES.filter((m) => m.props.editMode))('$label: starring from a copy sends only the favorite', async ({ props }) => {
    const user = userEvent.setup();
    await renderGrid(props);
    await user.click(within(copyWrap('immich')!).getByTestId('tile-favorite'));
    expect(api.setFavorite).toHaveBeenCalledWith('immich', false);
    for (const w of CATALOG_WRITES) expect(w).not.toHaveBeenCalled();
  });

  it('a folded box: its favorites still show in the Favorites box, which has no fold', async () => {
    vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c3']);
    await renderGrid();
    expect(copyIds()).toEqual(['sonarr', 'immich', 'paperless', 'loose']);
    expect(document.querySelector('[data-box-id="c3"] [data-testid="box-tools"]')).toBeNull();
  });
});

describe('copies never answer "where is this app" (AC-006, TC-003)', () => {
  it('copies carry data-favorite-copy; findTileWrap and closestTileWrap never return one', async () => {
    await renderGrid();
    const grid = screen.getByTestId('app-grid');
    const copy = copyWrap('sonarr')!;
    expect(copy).toHaveAttribute('data-favorite-copy');
    // The copy is first in the DOM, and still not the answer.
    expect(grid.querySelector('[data-service-id="sonarr"]')).toBe(copy);
    expect(findTileWrap(grid, 'sonarr')).not.toBe(copy);
    expect(findTileWrap(grid, 'sonarr')!.closest('[data-box-id="c1"]')).not.toBeNull();
    expect(closestTileWrap(within(copy).getByTestId('tool-link'))).toBeNull();
    expect(closestTileWrap(within(ownWrap('sonarr')).getByTestId('tool-link'))).toBe(ownWrap('sonarr'));
  });
});

describe('modes (AC-007, TC-004)', () => {
  it.each(MODES)('$label: shows', async ({ props }) => {
    await renderGrid(props);
    expect(favBox()).not.toBeNull();
  });

  it('hidden while "Show only these" is on, back when it is off', async () => {
    vi.mocked(api.services).mockResolvedValue(fixture().svcs.map((s) => (s.id === 'sonarr' ? { ...s, status: 'DOWN' as const } : s)));
    const { rerender } = await renderGrid({ attentionOnly: true });
    expect(favBox()).toBeNull();
    // Sonarr is down and a favorite: it shows once, in its own box.
    expect(document.querySelectorAll('[data-testid="app-grid"] [data-service-id="sonarr"]')).toHaveLength(1);
    rerender({ attentionOnly: false });
    expect(favBox()).not.toBeNull();
  });

  it('while an admin arranges it sits first, outside the sortable boxes', async () => {
    await renderGrid({ isAdmin: true, editMode: true });
    const grid = screen.getByTestId('app-grid');
    expect(grid.firstElementChild).toBe(favBox());
    expect(favBox()!.querySelector('[data-testid="box-drag-handle"]')).toBeNull();
    expect(screen.getAllByTestId('box-drag-handle').length).toBe(3);
  });
});

describe('starring (AC-008, AC-009, AC-010, TC-005)', () => {
  it('star from a tile: the box gains it before the save answers; announced', async () => {
    let answer!: (ok: boolean) => void;
    vi.mocked(api.setFavorite).mockReturnValue(new Promise((r) => (answer = r)));
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    await user.click(within(ownWrap('steam')).getByTestId('tile-favorite'));
    expect(copyIds()).toEqual(['sonarr', 'steam', 'immich', 'paperless', 'loose']);
    expect(announced()).toBe('Steam added to Favorites.');
    await act(async () => answer(true));
    expect(copyIds()).toContain('steam');
  });

  it('the first star creates the box; the last unstar removes it', async () => {
    vi.mocked(api.services).mockResolvedValue([svc('plex', 'c1'), svc('steam', 'c2')]);
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    expect(favBox()).toBeNull();
    await user.click(within(ownWrap('plex')).getByTestId('tile-favorite'));
    expect(copyIds()).toEqual(['plex']);
    await user.click(within(ownWrap('plex')).getByTestId('tile-favorite'));
    expect(favBox()).toBeNull();
    expect(announced()).toBe('Plex removed from Favorites.');
  });

  it('unstar from the copy: the copy goes and the tile ★ is off too', async () => {
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    await user.click(within(copyWrap('immich')!).getByTestId('tile-favorite'));
    expect(api.setFavorite).toHaveBeenCalledWith('immich', false);
    expect(copyWrap('immich')).toBeNull();
    expect(within(ownWrap('immich')).getByTestId('tile-favorite')).toHaveAttribute('aria-pressed', 'false');
    expect(announced()).toBe('Immich removed from Favorites.');
  });

  it('the copy ★ and the tile ★ have the same name and state', async () => {
    await renderGrid({ editMode: true });
    const a = within(copyWrap('sonarr')!).getByTestId('tile-favorite');
    const b = within(ownWrap('sonarr')).getByTestId('tile-favorite');
    expect(a).toHaveAccessibleName('Unpin Sonarr from favorites');
    expect(b).toHaveAccessibleName('Unpin Sonarr from favorites');
    expect(a).toHaveAttribute('aria-pressed', 'true');
    expect(b).toHaveAttribute('aria-pressed', 'true');
  });

  it('outside arranging, copies show the inert ★', async () => {
    await renderGrid();
    expect(within(favBox()!).queryAllByTestId('tile-favorite')).toEqual([]);
    expect(within(copyWrap('sonarr')!).getByTestId('tile-favorite-indicator')).toBeInTheDocument();
  });
});

describe('a failed save (AC-011, TC-006)', () => {
  it('rolls back and says so', async () => {
    vi.mocked(api.setFavorite).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    await user.click(within(ownWrap('steam')).getByTestId('tile-favorite'));
    await waitFor(() => expect(copyIds()).not.toContain('steam'));
    expect(screen.getByTestId('tile-toast')).toHaveTextContent(FAVORITE_SAVE_FAILED);
    expect(FAVORITE_SAVE_FAILED).toBe("Couldn't save your favorite. Try again.");
    // The optimistic announcement is corrected.
    expect(announced()).toBe("Couldn't save. Steam is not in Favorites.");
  });

  it('a failed unstar is announced as back in Favorites', async () => {
    vi.mocked(api.setFavorite).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    await user.click(within(ownWrap('immich')).getByTestId('tile-favorite'));
    await waitFor(() => expect(announced()).toBe("Couldn't save. Immich is back in Favorites."));
  });

  it('a save that throws is a failure too', async () => {
    vi.mocked(api.setFavorite).mockRejectedValue(new Error('offline'));
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    await user.click(within(copyWrap('sonarr')!).getByTestId('tile-favorite'));
    await waitFor(() => expect(copyIds()).toContain('sonarr'));
    expect(screen.getByTestId('tile-toast')).toHaveTextContent(FAVORITE_SAVE_FAILED);
  });

  it('a grid gone before the answer shows no toast', async () => {
    let answer!: (ok: boolean) => void;
    vi.mocked(api.setFavorite).mockReturnValue(new Promise((r) => (answer = r)));
    const user = userEvent.setup();
    const { unmount } = await renderGrid({ editMode: true });
    await user.click(within(ownWrap('steam')).getByTestId('tile-favorite'));
    unmount();
    await act(async () => answer(false));
    expect(screen.queryByTestId('tile-toast')).toBeNull();
  });
});

describe('focus after unstarring from a copy (AC-012, TC-007)', () => {
  const copyStar = (id: string) => within(copyWrap(id)!).getByTestId('tile-favorite');

  it('goes to the next copy ★', async () => {
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    copyStar('immich').focus();
    await user.keyboard('{Enter}');
    expect(copyStar('paperless')).toHaveFocus();
  });

  it('the last copy: goes to the one before', async () => {
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    copyStar('loose').focus();
    await user.keyboard('{Enter}');
    expect(copyStar('paperless')).toHaveFocus();
  });

  it('the only copy: the box goes and focus moves to the ★ on the app\'s own tile', async () => {
    vi.mocked(api.services).mockResolvedValue([svc('plex', 'c1', true), svc('steam', 'c2')]);
    const user = userEvent.setup();
    await renderGrid({ isAdmin: true, editMode: true });
    copyStar('plex').focus();
    await user.keyboard('{Enter}');
    expect(favBox()).toBeNull();
    expect(within(ownWrap('plex')).getByTestId('tile-favorite')).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  // Review of #831 — a plan whose change never drew is dropped, so it can't
  // move focus on a later, unrelated render.
  it('an unstar that never draws (services reloading) moves no focus later', async () => {
    const { svcs } = fixture();
    let items: Service[] | null = svcs;
    const ctx = (): services.ServicesContextValue => ({
      items,
      setItems: vi.fn(),
      lastUpdatedAt: null,
      recentChanges: [],
      clearRecentChanges: () => {},
      refresh: async () => 'refreshed' as const,
    });
    const spy = vi.spyOn(services, 'useServicesContext').mockImplementation(ctx);
    const user = userEvent.setup();
    const { rerender } = await renderGrid({ editMode: true });
    copyStar('immich').focus();
    await user.keyboard('{Enter}');
    // setItems is a no-op here: the copy stays, and so does focus.
    expect(copyStar('immich')).toHaveFocus();
    const elsewhere = within(ownWrap('steam')).getByTestId('tool-link');
    elsewhere.focus();
    items = [...svcs];
    rerender({ editMode: true });
    expect(elsewhere).toHaveFocus();
    spy.mockRestore();
  });

  it('unstar from the own tile: focus stays on that ★', async () => {
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    const star = within(ownWrap('immich')).getByTestId('tile-favorite');
    star.focus();
    await user.keyboard('{Enter}');
    expect(star).toHaveFocus();
  });

  it('never scrolls the page', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const user = userEvent.setup();
    await renderGrid({ editMode: true });
    copyStar('immich').focus();
    focus.mockClear();
    await user.keyboard('{Enter}');
    expect(scroll).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});

// Review of #831 — a "somewhere in the grid" fallback lands on a tile in its
// own box, not on a copy at the top of the page (AC-006).
describe('fallbacks skip copies', () => {
  it('firstTileLink and focusFallback prefer an own tile over a copy', async () => {
    await renderGrid();
    const grid = screen.getByTestId('app-grid');
    const link = firstTileLink(grid)!;
    expect(link.closest('[data-favorite-copy]')).toBeNull();
    expect(focusFallback(grid, { tile: 'gone', copy: null, part: null, boxId: 'nope' })).toBe(link);
    expect(findCopyWrap(grid, 'sonarr')).toBe(copyWrap('sonarr'));
  });

  it('with only copies drawn, firstTileLink takes a copy; with none, null', () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<div class="app-grid-tool-wrap" data-service-id="a" data-favorite-copy="true"><a data-testid="tool-link" href="#">A</a></div>';
    expect(firstTileLink(root)).toBe(root.querySelector('a'));
    expect(firstTileLink(document.createElement('div'))).toBeNull();
    expect(firstTileLink(null)).toBeNull();
  });
});

describe('"Only you see this" (Kare 2.1-2.5, AC-016, TC-009)', () => {
  it('while an admin arranges: the line, and the box is described by it', async () => {
    await renderGrid({ isAdmin: true, editMode: true });
    const line = within(favBox()!).getByTestId('favorites-only-you');
    expect(line.tagName).toBe('SPAN');
    expect(line.id).toBe('favorites-only-you');
    expect(line.textContent).toBe('Only you see this');
    expect(line).not.toHaveAttribute('role');
    expect(favBox()).toHaveAttribute('aria-describedby', 'favorites-only-you');
    expect(favBox()).toHaveAccessibleDescription('Only you see this');
    // SPEC-box-layout-fill §3.14 (#922) — in the header row, in place of the
    // status chip, so the box is the same height in both modes.
    expect(line.closest('header')).not.toBeNull();
    expect(within(favBox()!).queryByTestId('box-status-badge')).toBeNull();
  });

  it.each(MODES.filter((m) => !(m.props.isAdmin && m.props.editMode)))('$label: no line, no description', async ({ props }) => {
    await renderGrid(props);
    expect(screen.queryByTestId('favorites-only-you')).toBeNull();
    expect(favBox()).not.toHaveAttribute('aria-describedby');
  });
});

describe('Recently opened is gone (AC-018, AC-019, TC-010)', () => {
  it.each(MODES)('$label: no row', async ({ props }) => {
    localStorage.setItem('homepad.recentlyOpened', JSON.stringify(['plex', 'steam']));
    await renderGrid(props);
    expect(document.querySelector('[data-testid^="recently-opened"], [class*="recently-opened"]')).toBeNull();
  });

  it.each(['new_tab', 'same_tab'] as const)('a %s tile press writes nothing to localStorage', async (clickAction) => {
    vi.mocked(api.services).mockResolvedValue([{ ...svc('plex', 'c1', true), clickAction }]);
    await renderGrid();
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener('click', stop);
    try {
      fireEvent.click(within(ownWrap('plex')).getByTestId('tool-link'));
      fireEvent.click(within(copyWrap('plex')!).getByTestId('tool-link'));
    } finally {
      document.removeEventListener('click', stop);
    }
    expect(set).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
});

describe('accessibility (AC-029, TC-015)', () => {
  it.each(MODES)('$label: no axe violations', async ({ props }) => {
    const { container } = await renderGrid(props);
    expect(await axe(container)).toHaveNoViolations();
  });
});
