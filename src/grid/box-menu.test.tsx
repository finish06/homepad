import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AppGrid from './AppGrid';
import type { Category, Service } from '../api';
import * as api from '../api';

// SPEC-edit-mode-controls §4.1, §4.2 — the box menu (`⋯`) and the rename and
// delete flows it opens. jsdom covers the DOM contract and the focus rules;
// tests/browser-gate/edit-mode-controls.spec.ts covers layout, touch and every
// key in a real browser.

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  saveTilesAcross: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  setFavorite: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  getCollapsedCategories: vi.fn(async () => []),
  setCollapsedCategories: vi.fn(async () => true),
}));

expect.extend(toHaveNoViolations);

const cat = (id: string, name: string, sortIndex: number, gridWidth: number): Category => ({ id, name, sortIndex, gridWidth });
const svc = (id: string, name: string, categoryId: string | null, favorite = false): Service =>
  ({ id, name, categoryId, slug: id, description: '', url: `https://${id}.test`, icon: '', status: 'UP', favorite, iconLight: false, iconDark: false }) as Service;

beforeEach(() => {
  vi.mocked(api.categories).mockResolvedValue([cat('c1', 'Media', 0, 4), cat('c2', 'Infra', 1, 3), cat('c3', 'Home', 2, 6)]);
  vi.mocked(api.services).mockResolvedValue([
    svc('s1', 'Plex', 'c1', true),
    svc('s2', 'Grafana', 'c2'),
    svc('s3', 'Hass', 'c3'),
    svc('s4', 'Loose', null),
  ]);
  vi.mocked(api.saveTilesAcross).mockResolvedValue(true);
  vi.mocked(api.renameCategory).mockImplementation(async (id, name) => ({ ok: true, status: 200, category: cat(id, name, 0, 4) }));
  vi.mocked(api.deleteCategory).mockResolvedValue(true);
});

afterEach(() => vi.clearAllMocks());

type Opts = { isAdmin?: boolean; editMode?: boolean; isKid?: boolean };
async function renderGrid({ isAdmin = true, editMode = true, isKid = false }: Opts = {}) {
  render(
    <>
      {/* The toolbar's Done: AC-014's last focus fallback. */}
      <button type="button" data-testid="exit-edit-mode">
        Done
      </button>
      <AppGrid isAdmin={isAdmin} editMode={editMode} isKid={isKid} />
    </>,
  );
  await screen.findByTestId('app-grid');
}

const boxNamed = (name: string) =>
  screen.getAllByTestId('app-grid-box').find((b) => within(b).getByTestId('box-title').textContent === name)!;
const manage = (name: string) => screen.findByRole('button', { name: `Manage ${name}` });

async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await manage(name));
  return screen.findByRole('menu', { name: `Manage ${name}` });
}

describe('the box menu button (AC-001, AC-002, AC-008)', () => {
  it('AC-001 — an admin arranging gets one Manage button per category box, and no header buttons', async () => {
    await renderGrid();
    for (const name of ['Media', 'Infra', 'Home']) {
      const box = boxNamed(name);
      const btn = await manage(name);
      expect(box.contains(btn)).toBe(true);
      expect(within(box).getAllByRole('button', { name: /^Manage / })).toHaveLength(1);
      expect(btn).toHaveAttribute('aria-haspopup', 'menu');
      expect(btn).toHaveAttribute('data-testid', 'box-menu');
      // Rename, Delete and the width buttons are no longer in the header.
      expect(within(box).queryByTestId('box-rename')).toBeNull();
      expect(within(box).queryByTestId('box-delete')).toBeNull();
      expect(within(box).queryByTestId('width-selector')).toBeNull();
      expect(within(box).queryByRole('button', { name: /width/i })).toBeNull();
    }
  });

  it('AC-001 — the button sits in the header, after the metadata group', async () => {
    await renderGrid();
    const btn = await manage('Media');
    const header = btn.closest('header')!;
    expect(header).toHaveClass('app-grid-box-header');
    expect(header.querySelector('.app-grid-box-meta')!.contains(btn)).toBe(false);
  });

  it('AC-002 — no Manage on the Favorites box or Uncategorized', async () => {
    await renderGrid();
    await manage('Media');
    expect(within(screen.getByTestId('favorites-box')).queryByRole('button', { name: /^Manage/ })).toBeNull();
    expect(within(boxNamed('Uncategorized')).queryByRole('button', { name: /^Manage/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Manage / })).toHaveLength(3);
  });

  it.each([
    ['a member arranging', { isAdmin: false, editMode: true }],
    ['a kid arranging', { isAdmin: false, editMode: true, isKid: true }],
    ['an admin outside arranging', { isAdmin: true, editMode: false }],
  ])('AC-002 — %s sees no Manage button', async (_label, opts) => {
    await renderGrid(opts);
    expect(screen.queryByRole('button', { name: /^Manage / })).toBeNull();
    expect(screen.queryByTestId('box-menu')).toBeNull();
    expect(screen.queryByTestId('box-menu-pending')).toBeNull();
  });

  it('AC-008 — the Manage button is not a drag handle; the grip still is', async () => {
    await renderGrid();
    const btn = await manage('Media');
    expect(btn).not.toHaveAttribute('aria-roledescription');
    const grip = within(boxNamed('Media')).getByTestId('box-drag-handle');
    expect(grip).toHaveAttribute('aria-roledescription', 'sortable');
  });

  it('TC-013 — the names a screen reader reads in a box header and a tile; no icon has a name of its own', async () => {
    await renderGrid();
    const box = boxNamed('Media');
    await manage('Media');
    const header = box.querySelector('header')!;
    expect(within(header).getByRole('button', { name: 'Reorder Media' })).toBeInTheDocument();
    expect(within(header).getByRole('heading', { name: 'Media' })).toBeInTheDocument();
    expect(within(header).getByTestId('box-count')).toHaveTextContent('1 app');
    expect(within(header).getByRole('button', { name: 'Manage Media' })).toHaveAttribute('aria-haspopup', 'menu');
    const tile = within(box).getByTestId('tool-link').closest('.app-grid-tool-wrap') as HTMLElement;
    expect(within(tile).getByRole('link', { name: 'Plex' })).toBeInTheDocument();
    expect(within(tile).getByRole('button', { name: 'Unpin Plex from favorites' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(tile).getByRole('button', { name: 'Edit tile: Plex' })).toBeInTheDocument();
    expect(within(tile).getByRole('button', { name: 'Reorder Plex' })).toBeInTheDocument();
    for (const svg of [...header.querySelectorAll('svg'), ...tile.querySelectorAll('svg')]) {
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).not.toHaveAttribute('aria-label');
    }
  });

  it('axe: an arranging grid with Manage buttons has no violations', async () => {
    await renderGrid();
    await manage('Media');
    expect(await axe(screen.getByTestId('app-grid'))).toHaveNoViolations();
  });
});

describe('the menu (AC-003, AC-004, AC-005, AC-009)', () => {
  // SPEC-box-layout-fill §6.1 (#926) — the Width group became Tiles across:
  // seven radio items in one vertical list, the visible label the name.
  it('AC-003 — Rename…, a Tiles across group of seven radios (current checked), a separator, Delete box…', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    const items = [...menu.querySelectorAll('[role^="menuitem"], [role="separator"], [data-slot="dropdown-menu-label"]')].map(
      (n) => `${n.getAttribute('role') ?? 'label'}:${n.textContent?.trim() ?? ''}`,
    );
    expect(items).toEqual([
      'menuitem:Rename…',
      'separator:',
      'label:Tiles across',
      'menuitemradio:Auto',
      'menuitemradio:1 tile',
      'menuitemradio:2 tiles',
      'menuitemradio:3 tiles',
      'menuitemradio:4 tiles',
      'menuitemradio:5 tiles',
      'menuitemradio:6 tiles',
      'separator:',
      'menuitem:Delete box…',
    ]);
    // Media's span 4 (a third) maps to 3 tiles across.
    expect(within(menu).getByRole('menuitemradio', { name: '3 tiles' })).toHaveAttribute('aria-checked', 'true');
    for (const w of ['Auto', '1 tile', '2 tiles', '4 tiles', '5 tiles', '6 tiles']) {
      expect(within(menu).getByRole('menuitemradio', { name: w })).toHaveAttribute('aria-checked', 'false');
    }
    expect(within(menu).getByTestId('box-delete')).toHaveAttribute('data-variant', 'destructive');
    expect(within(menu).getByTestId('box-rename')).toHaveTextContent('Rename…');
    for (let n = 0; n <= 6; n++) expect(within(menu).getByTestId(`across-btn-${n}`)).toBeInTheDocument();
    // jsdom has no layout, so the grid isn't packed: no "Showing N" line.
    expect(within(menu).queryByTestId('box-menu-note')).toBeNull();
  });

  it('AC-065 — "Showing N here to fit the space." when the box shows fewer than its setting allows', async () => {
    const user = userEvent.setup();
    vi.mocked(api.services).mockResolvedValue([1, 2, 3, 4, 5].map((i) => svc(`m${i}`, `M${i}`, 'c1')));
    await renderGrid();
    // As if the packer narrowed Media (setting 3, 5 apps) to 2 across.
    screen.getByTestId('app-grid').setAttribute('data-packed', '');
    boxNamed('Media').style.setProperty('--w', '2');
    const menu = await openMenu(user, 'Media');
    const note = within(menu).getByTestId('box-menu-note');
    expect(note).toHaveTextContent('Showing 2 here to fit the space.');
    expect(note.closest('[data-slot="dropdown-menu-group"]')).toHaveAttribute('aria-describedby', note.id);
  });

  it('AC-065 — and when it shows more, it says where the setting applies (at 3 columns or fewer every box is Auto, #921, #936)', async () => {
    const user = userEvent.setup();
    vi.mocked(api.services).mockResolvedValue([1, 2, 3, 4, 5].map((i) => svc(`m${i}`, `M${i}`, 'c1')));
    await renderGrid();
    screen.getByTestId('app-grid').setAttribute('data-packed', '');
    boxNamed('Media').style.setProperty('--w', '5');
    const menu = await openMenu(user, 'Media');
    const note = within(menu).getByTestId('box-menu-note');
    expect(note).toHaveTextContent('Showing 5 here. Tiles across applies on wider screens.');
    expect(note).not.toHaveTextContent('fit the space');
    expect(note.closest('[data-slot="dropdown-menu-group"]')).toHaveAttribute('aria-describedby', note.id);
  });

  it('AC-045 — in List, the line says List shows one column', async () => {
    const user = userEvent.setup();
    render(<AppGrid isAdmin editMode density="list" />);
    await screen.findByTestId('app-grid');
    const menu = await openMenu(user, 'Media');
    expect(within(menu).getByTestId('box-menu-note')).toHaveTextContent('List view shows one column.');
  });

  it('AC-039 — every radio item reserves the check slot, checked or not', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    for (const r of within(menu).getAllByRole('menuitemradio')) {
      expect(r.querySelector('[data-slot="dropdown-menu-radio-item-indicator"]')).not.toBeNull();
    }
  });

  it('AC-004 — Enter opens on the first item; Escape closes and returns focus to Manage', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const btn = await manage('Media');
    btn.focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu', { name: 'Manage Media' });
    await waitFor(() => expect(within(menu).getByTestId('box-rename')).toHaveFocus());
    await user.keyboard('{ArrowUp}');
    await waitFor(() => expect(within(menu).getByTestId('box-delete')).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(btn).toHaveFocus());
  });

  it('AC-041 — picking a setting closes the menu, saves it, announces it and returns focus to Manage', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByRole('menuitemradio', { name: '4 tiles' }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(api.saveTilesAcross).toHaveBeenCalledWith('c1', 4);
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent('Media now shows up to 4 tiles across.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Media' })).toHaveFocus());
    // Reopened, 4 tiles is the checked one.
    const again = await openMenu(user, 'Media');
    expect(within(again).getByRole('menuitemradio', { name: '4 tiles' })).toHaveAttribute('aria-checked', 'true');
  });

  it('AC-041 — a failed save puts the old setting back and says so', async () => {
    vi.mocked(api.saveTilesAcross).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByRole('menuitemradio', { name: 'Auto' }));
    await waitFor(() => expect(screen.getByTestId('app-grid-announce')).toHaveTextContent("Couldn't save. Media is back to 3 tiles across."));
    const again = await openMenu(user, 'Media');
    expect(within(again).getByRole('menuitemradio', { name: '3 tiles' })).toHaveAttribute('aria-checked', 'true');
  });

  // §8 (#944) — the width crosses a column threshold while the menu is open:
  // every box re-packs under it, so it closes and focus goes back to `⋯`.
  it('§8 — the menu closes when a resize changes the column count, with focus back on Manage', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const grid = screen.getByTestId('app-grid');
    grid.setAttribute('data-columns', '4');
    await openMenu(user, 'Media');
    // Another attribute, or the same count again, leaves it open.
    act(() => grid.setAttribute('data-columns', '4'));
    act(() => grid.setAttribute('data-density', 'large'));
    expect(screen.getByRole('menu', { name: 'Manage Media' })).toBeInTheDocument();
    // A column change with the window the same width (a scrollbar the open
    // menu brought) leaves it open (review of #959).
    act(() => grid.setAttribute('data-columns', '5'));
    expect(screen.getByRole('menu', { name: 'Manage Media' })).toBeInTheDocument();
    const w = window.innerWidth;
    try {
      act(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: w - 300 });
        grid.setAttribute('data-columns', '3');
      });
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
    }
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Media' })).toHaveFocus());
    expect(api.saveTilesAcross).not.toHaveBeenCalled();
  });

  it('AC-009 — the menu code is a lazy chunk; AppGrid never imports the menu statically', () => {
    const src = readFileSync(resolve(__dirname, 'AppGrid.tsx'), 'utf8');
    expect(src).toMatch(/import\(\s*['"]\.\/BoxMenu['"]\s*\)/);
    expect(src).not.toMatch(/from\s+['"]\.\/BoxMenu['"]/);
    expect(src).not.toMatch(/from\s+['"]@\/components\/ui\/dropdown-menu['"]/);
  });
});

describe('rename and delete through the menu (AC-010 – AC-015)', () => {
  it('AC-010, AC-011 — Rename… opens the row with the input focused; saving returns focus to Manage', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-rename'));
    const input = await within(boxNamed('Media')).findByTestId('box-rename-input');
    await waitFor(() => expect(input).toHaveFocus());
    await user.clear(input);
    await user.type(input, 'Movies{Enter}');
    await waitFor(() => expect(screen.queryByTestId('box-rename-input')).toBeNull());
    expect(api.renameCategory).toHaveBeenCalledWith('c1', 'Movies');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Movies' })).toHaveFocus());
  });

  it.each([
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['Cancel', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByTestId('box-rename-cancel'))],
  ])('AC-011 — closing the rename row with %s returns focus to Manage', async (_k, close) => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Infra');
    await user.click(within(menu).getByTestId('box-rename'));
    const input = await screen.findByTestId('box-rename-input');
    await waitFor(() => expect(input).toHaveFocus());
    await close(user);
    await waitFor(() => expect(screen.queryByTestId('box-rename-input')).toBeNull());
    expect(api.renameCategory).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Infra' })).toHaveFocus());
  });

  it('AC-010 — a rejected rename keeps the row open with its error', async () => {
    vi.mocked(api.renameCategory).mockResolvedValue({ ok: false, status: 409, error: 'A box with that name exists' });
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-rename'));
    const input = await screen.findByTestId('box-rename-input');
    await user.clear(input);
    await user.type(input, 'Infra{Enter}');
    expect(await screen.findByTestId('box-rename-error')).toHaveTextContent('A box with that name exists');
    expect(screen.getByTestId('box-rename-input')).toBeInTheDocument();
  });

  it('AC-012, AC-013 — Delete box… opens the confirm with today’s words and focus on Cancel', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-delete'));
    const confirm = await within(boxNamed('Media')).findByTestId('box-delete-confirm');
    expect(confirm).toHaveAttribute('role', 'alertdialog');
    expect(confirm).toHaveTextContent('Delete Media? Its apps move to Uncategorized.');
    expect(within(confirm).getByRole('button', { name: 'Delete box' })).toBeInTheDocument();
    await waitFor(() => expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus());
  });

  it.each([
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['Cancel', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByTestId('box-delete-no'))],
  ])('AC-013 — %s cancels the confirm and returns focus to Manage; nothing is deleted', async (_k, close) => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-delete'));
    await waitFor(() => expect(screen.getByTestId('box-delete-no')).toHaveFocus());
    await close(user);
    await waitFor(() => expect(screen.queryByTestId('box-delete-confirm')).toBeNull());
    expect(api.deleteCategory).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Media' })).toHaveFocus());
  });

  it('AC-014 — after a delete, focus goes to the next box’s Manage', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-delete'));
    await user.click(await screen.findByTestId('box-delete-yes'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Manage Media' })).toBeNull());
    expect(api.deleteCategory).toHaveBeenCalledWith('c1');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Infra' })).toHaveFocus());
    // Its app is in Uncategorized now; none was deleted (AC-012).
    expect(within(boxNamed('Uncategorized')).getByText('Plex')).toBeInTheDocument();
  });

  it('AC-014 — deleting the last box sends focus to the previous box’s Manage', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Home');
    await user.click(within(menu).getByTestId('box-delete'));
    await user.click(await screen.findByTestId('box-delete-yes'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Infra' })).toHaveFocus());
  });

  it('AC-014 — deleting the only box sends focus to Done', async () => {
    vi.mocked(api.categories).mockResolvedValue([cat('c1', 'Media', 0, 4)]);
    vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1')]);
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-delete'));
    await user.click(await screen.findByTestId('box-delete-yes'));
    await waitFor(() => expect(screen.getByTestId('exit-edit-mode')).toHaveFocus());
  });

  it('AC-014 — a failed delete brings the box back with focus on its Manage', async () => {
    let fail: (ok: boolean) => void = () => {};
    vi.mocked(api.deleteCategory).mockImplementation(() => new Promise<boolean>((r) => (fail = r)));
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Infra');
    await user.click(within(menu).getByTestId('box-delete'));
    await user.click(await screen.findByTestId('box-delete-yes'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Home' })).toHaveFocus());
    fail(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Infra' })).toHaveFocus());
    expect(screen.getAllByTestId('box-title').map((n) => n.textContent)).toContain('Infra');
  });

  it('AC-014 — a failed delete puts back only the box and its apps; a rename made meanwhile stays', async () => {
    let fail: (ok: boolean) => void = () => {};
    vi.mocked(api.deleteCategory).mockImplementation(() => new Promise<boolean>((r) => (fail = r)));
    const user = userEvent.setup();
    await renderGrid();
    await user.click(within(await openMenu(user, 'Infra')).getByTestId('box-delete'));
    await user.click(await screen.findByTestId('box-delete-yes'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Manage Infra' })).toBeNull());
    await user.click(within(await openMenu(user, 'Home')).getByTestId('box-rename'));
    const input = await screen.findByTestId('box-rename-input');
    await user.clear(input);
    await user.type(input, 'House{Enter}');
    await waitFor(() => expect(screen.getAllByTestId('box-title').map((n) => n.textContent)).toContain('House'));
    fail(false);
    await waitFor(() => expect(screen.getAllByTestId('box-title').map((n) => n.textContent)).toEqual(['Media', 'Infra', 'House', 'Uncategorized']));
    expect(within(boxNamed('Infra')).getByText('Grafana')).toBeInTheDocument();
  });

  it('AC-014 — a rollback leaves focus alone if the person has moved on', async () => {
    let fail: (ok: boolean) => void = () => {};
    vi.mocked(api.deleteCategory).mockImplementation(() => new Promise<boolean>((r) => (fail = r)));
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Infra');
    await user.click(within(menu).getByTestId('box-delete'));
    await user.click(await screen.findByTestId('box-delete-yes'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Home' })).toHaveFocus());
    screen.getByTestId('exit-edit-mode').focus();
    fail(false);
    await waitFor(() => expect(screen.getAllByTestId('box-title').map((n) => n.textContent)).toContain('Infra'));
    expect(screen.getByTestId('exit-edit-mode')).toHaveFocus();
  });

  it('AC-015 — the rename row and the confirm are never open together', async () => {
    const user = userEvent.setup();
    await renderGrid();
    let menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-rename'));
    await screen.findByTestId('box-rename-input');
    menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-delete'));
    await screen.findByTestId('box-delete-confirm');
    expect(screen.queryByTestId('box-rename-input')).toBeNull();
    menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByTestId('box-rename'));
    await screen.findByTestId('box-rename-input');
    expect(screen.queryByTestId('box-delete-confirm')).toBeNull();
  });
});
