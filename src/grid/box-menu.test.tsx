import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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
  saveCategoryWidth: vi.fn(),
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
  vi.mocked(api.saveCategoryWidth).mockResolvedValue(true);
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
    expect(within(tile).getByRole('button', { name: 'Edit Plex' })).toBeInTheDocument();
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
  it('AC-003 — Rename…, a Width group with four radios (current checked), a separator, Delete box…', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    const items = [...menu.querySelectorAll('[role^="menuitem"], [role="separator"], [data-slot="dropdown-menu-label"]')].map(
      (n) => `${n.getAttribute('role') ?? 'label'}:${n.textContent?.trim() ?? ''}`,
    );
    expect(items).toEqual([
      'menuitem:Rename…',
      'separator:',
      'label:Width',
      'menuitemradio:Quarter',
      'menuitemradio:Third',
      'menuitemradio:Half',
      'menuitemradio:Full',
      'separator:',
      'menuitem:Delete box…',
    ]);
    // Media is a Third (span 4).
    expect(within(menu).getByRole('menuitemradio', { name: 'Third' })).toHaveAttribute('aria-checked', 'true');
    for (const w of ['Quarter', 'Half', 'Full']) {
      expect(within(menu).getByRole('menuitemradio', { name: w })).toHaveAttribute('aria-checked', 'false');
    }
    expect(within(menu).getByTestId('box-delete')).toHaveAttribute('data-variant', 'destructive');
    // The test ids the existing flows used stay on the items.
    expect(within(menu).getByTestId('box-rename')).toHaveTextContent('Rename…');
    for (const n of [3, 4, 6, 12]) expect(within(menu).getByTestId(`width-btn-${n}`)).toBeInTheDocument();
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

  it('AC-005 — picking a width closes the menu, saves it, announces it and returns focus to Manage', async () => {
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByRole('menuitemradio', { name: 'Half' }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(api.saveCategoryWidth).toHaveBeenCalledWith('c1', 6);
    expect(boxNamed('Media').style.getPropertyValue('--w')).toBe('6');
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent('Media is now half width.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage Media' })).toHaveFocus());
    // Reopened, Half is the checked one.
    const again = await openMenu(user, 'Media');
    expect(within(again).getByRole('menuitemradio', { name: 'Half' })).toHaveAttribute('aria-checked', 'true');
  });

  it('AC-005 — a failed width save puts the old width back', async () => {
    vi.mocked(api.saveCategoryWidth).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderGrid();
    const menu = await openMenu(user, 'Media');
    await user.click(within(menu).getByRole('menuitemradio', { name: 'Full' }));
    await waitFor(() => expect(boxNamed('Media').style.getPropertyValue('--w')).toBe('4'));
    // The live region said "full"; it is corrected (review of #915).
    await waitFor(() => expect(screen.getByTestId('app-grid-announce')).toHaveTextContent("Couldn't save. Media is back to third width."));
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
