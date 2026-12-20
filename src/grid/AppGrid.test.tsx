import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import { cancelPendingShapeWrite, SHAPE_KEY } from './gridShapeCache';
import AppGrid from './AppGrid';
import type { Category, Service } from '../api';
import * as api from '../api';
import * as services from '../services';

// SPEC-app-grid — AppGrid component. jsdom has no layout, so the CSS grid pack
// (AC-001..008) is browser-gate territory; these cover the DOM contract: box +
// title (AC-009), tool link name + new-tab (AC-010/011), the admin-only width
// selector (AC-013/014/015) and "+ Add box" flow (AC-019/020/021), and the
// empty-box state (AC-012/§6.6).

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  saveTilesAcross: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  setFavorite: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  // An empty saved fold set that loads: the skeleton shape is written only once
  // the saved set has loaded (SPEC-group-header-collapse §3.5).
  getCollapsedCategories: vi.fn(async () => []),
  setCollapsedCategories: vi.fn(async () => true),
}));

// v23 — stub the real IframeOverlay so ToolLink's routing is tested in isolation
// (the overlay's own behavior is IframeOverlay.test.tsx). It renders a marker +
// the service name so we can assert the overlay opened for the right tile.
vi.mock('./IframeOverlay', () => ({
  default: ({ service, onClose }: { service: Service; onClose: () => void }) => (
    <div data-testid="iframe-overlay-mock">
      <span data-testid="iframe-overlay-mock-name">{service.name}</span>
      <button type="button" data-testid="iframe-overlay-mock-close" onClick={onClose}>
        close
      </button>
    </div>
  ),
}));

expect.extend(toHaveNoViolations);

const cat = (id: string, name: string, sortIndex: number, gridWidth: number): Category => ({
  id,
  name,
  sortIndex,
  gridWidth,
});
const svc = (id: string, name: string, categoryId: string | null, clickAction?: Service['clickAction']): Service =>
  ({ id, name, categoryId, slug: id, description: '', url: `https://${id}.test`, icon: '', status: 'UNKNOWN', favorite: false, iconLight: false, iconDark: false, clickAction }) as Service;

beforeEach(() => {
  // A1 D-3: the width selector disables a --w whose box would overflow the
  // viewport. jsdom defaults innerWidth to 1024 (a width-5 box is 1046px), which
  // would disable the higher widths these tests pick. Set a wide viewport so the
  // full 1–8 range is selectable — the D-3 disable itself is covered separately.
  window.innerWidth = 1920;
  vi.mocked(api.categories).mockResolvedValue([cat('c1', 'Media', 0, 4), cat('c2', 'Infra', 1, 3)]);
  vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1'), svc('s2', 'Grafana', 'c2')]);
  vi.mocked(api.saveTilesAcross).mockResolvedValue(true);
  vi.mocked(api.createCategory).mockResolvedValue({ ok: true, status: 201, category: cat('c3', 'New', 2, 3) });
  vi.mocked(api.setFavorite).mockResolvedValue(true);
  vi.mocked(api.renameCategory).mockResolvedValue({ ok: true, status: 200, category: cat('c1', 'Movies', 0, 4) });
  vi.mocked(api.deleteCategory).mockResolvedValue(true);
});

afterEach(() => vi.clearAllMocks());

async function renderGrid(isAdmin: boolean) {
  render(<AppGrid isAdmin={isAdmin} />);
  await screen.findByTestId('app-grid');
}

async function renderGridEdit(isAdmin: boolean, editMode: boolean) {
  render(<AppGrid isAdmin={isAdmin} editMode={editMode} />);
  await screen.findByTestId('app-grid');
}

// SPEC-edit-mode-controls §4.1 — Rename, the width and Delete moved into the
// box's `⋯` menu (a lazy chunk, portalled): open it, then pick the item.
type User = ReturnType<typeof userEvent.setup>;
async function openBoxMenu(user: User, box: HTMLElement) {
  await user.click(await within(box).findByTestId('box-menu'));
  return screen.findByTestId('box-menu-content');
}
async function chooseBoxItem(user: User, box: HTMLElement, itemTestId: string) {
  const menu = await openBoxMenu(user, box);
  await user.click(within(menu).getByTestId(itemTestId));
  await waitFor(() => expect(screen.queryByTestId('box-menu-content')).not.toBeInTheDocument());
}

describe('AppGrid rendering', () => {
  it('renders one box per category with its title (AC-009)', async () => {
    await renderGrid(true);
    const titles = screen.getAllByTestId('box-title').map((n) => n.textContent);
    expect(titles).toEqual(['Media', 'Infra']);
  });

  it('renders each tool with its name inside the owning box (AC-010)', async () => {
    await renderGrid(true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    expect(within(media).getByText('Plex')).toBeInTheDocument();
  });

  it('opens tools in a new tab with a safe rel (AC-011)', async () => {
    await renderGrid(true);
    const link = screen.getAllByTestId('tool-link')[0] as HTMLAnchorElement;
    expect(link).toHaveAttribute('href', 'https://s1.test');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(link).toHaveAttribute('aria-label', 'Plex');
  });

  // SPEC-box-layout-fill §3.5 — the grid packs in its layout effect: the
  // column count on the grid, each box's column, width and top. jsdom has no
  // layout, so the grid's width is given here and every height reads as 0;
  // the real packing is the browser gate's (box-layout-fill.spec.ts).
  it('packs the boxes in list order: data-columns, --x, --w, --top (AC-001)', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return (this as HTMLElement).classList.contains('app-grid') ? 1552 : 0;
      },
    });
    try {
      await renderGrid(true);
      const grid = screen.getByTestId('app-grid');
      // 1552px in Large: 7 columns.
      await waitFor(() => expect(grid).toHaveAttribute('data-columns', '7'));
      expect(grid).toHaveAttribute('data-packed');
      const [media, infra] = screen.getAllByTestId('app-grid-box');
      // One app each: one tile across, side by side at the top.
      expect([media.style.getPropertyValue('--x'), media.style.getPropertyValue('--w')]).toEqual(['0', '1']);
      expect([infra.style.getPropertyValue('--x'), infra.style.getPropertyValue('--w')]).toEqual(['1', '1']);
      expect(infra.style.getPropertyValue('--top')).toBe('0px');
    } finally {
      // jsdom keeps clientWidth on Element.prototype: drop the override.
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    }
  });

  it('with no width to read (no layout), leaves the boxes a plain stack', async () => {
    await renderGrid(true);
    expect(screen.getByTestId('app-grid')).not.toHaveAttribute('data-packed');
  });

  // v23 — SPEC-tile-click-action §5: ToolLink routes on service.clickAction.
  describe('click action routing (v23)', () => {
    it('new_tab opens in a new tab with a safe rel (AC-003)', async () => {
      vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1', 'new_tab')]);
      await renderGrid(true);
      const link = screen.getAllByTestId('tool-link')[0] as HTMLAnchorElement;
      expect(link).toHaveAttribute('href', 'https://s1.test');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    });

    it('treats an absent clickAction as new_tab (AC-014)', async () => {
      vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1')]);
      await renderGrid(true);
      const link = screen.getAllByTestId('tool-link')[0] as HTMLAnchorElement;
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    });

    it('same_tab navigates the current tab: no target attribute (AC-004)', async () => {
      vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1', 'same_tab')]);
      await renderGrid(true);
      const link = screen.getAllByTestId('tool-link')[0] as HTMLAnchorElement;
      expect(link).toHaveAttribute('href', 'https://s1.test');
      expect(link).not.toHaveAttribute('target');
    });

    it('iframe keeps the href for right-click but opens the overlay on click (AC-005/007)', async () => {
      const user = userEvent.setup();
      vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1', 'iframe')]);
      await renderGrid(true);
      const link = screen.getAllByTestId('tool-link')[0] as HTMLAnchorElement;
      // href present so the native context menu still offers "open in new tab".
      expect(link).toHaveAttribute('href', 'https://s1.test');
      expect(screen.queryByTestId('iframe-overlay-mock')).not.toBeInTheDocument();

      await user.click(link);
      // IframeOverlay is a lazy chunk: wait for it, as for any lazy dialog (#828).
      expect(await screen.findByTestId('iframe-overlay-mock')).toBeInTheDocument();
      expect(screen.getByTestId('iframe-overlay-mock-name')).toHaveTextContent('Plex');
    });

    it('closing the overlay removes it (AC-006 wiring)', async () => {
      const user = userEvent.setup();
      vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1', 'iframe')]);
      await renderGrid(true);
      await user.click(screen.getAllByTestId('tool-link')[0]);
      expect(await screen.findByTestId('iframe-overlay-mock')).toBeInTheDocument();
      await user.click(screen.getByTestId('iframe-overlay-mock-close'));
      expect(screen.queryByTestId('iframe-overlay-mock')).not.toBeInTheDocument();
    });
  });

  it('shows an empty state for a category with no tools (AC-012)', async () => {
    vi.mocked(api.services).mockResolvedValue([]);
    await renderGrid(true);
    expect(screen.getAllByTestId('box-empty')).toHaveLength(2);
  });
});

// SPEC-dashboard-empty-loading AC-009, AC-021, AC-022 — who sees what in an
// empty box. The admin's button and the member's short line depend only on the
// dashboardEmpty prop; AppGrid never works that out itself.
describe('empty box copy and the Library button (AC-009, AC-021, AC-022)', () => {
  beforeEach(() => {
    vi.mocked(api.services).mockResolvedValue([svc('s2', 'Grafana', 'c2')]); // Media (c1) is empty
  });
  const mediaBox = () => screen.getAllByTestId('app-grid-box')[0];

  it('admin: "No apps yet." and a Browse the App Library button', async () => {
    const onAddToBox = vi.fn();
    render(<AppGrid isAdmin onAddToBox={onAddToBox} dashboardEmpty={false} />);
    await screen.findByTestId('app-grid');
    expect(within(mediaBox()).getByTestId('box-empty')).toHaveTextContent(/^No apps yet\.$/);
    const btn = within(mediaBox()).getByRole('button', { name: 'Browse the App Library' });
    await userEvent.setup().click(btn);
    expect(onAddToBox).toHaveBeenCalledWith({ id: 'c1', title: 'Media' }, btn);
  });

  it('admin in arrange mode sees the same line and button', async () => {
    render(<AppGrid isAdmin editMode onAddToBox={vi.fn()} dashboardEmpty={false} />);
    await screen.findByTestId('app-grid');
    expect(within(mediaBox()).getByTestId('box-empty')).toHaveTextContent(/^No apps yet\.$/);
    expect(within(mediaBox()).getByRole('button', { name: 'Browse the App Library' })).toBeInTheDocument();
  });

  it('admin: the button is hidden while admin-empty shows (OQ-3)', async () => {
    render(<AppGrid isAdmin onAddToBox={vi.fn()} dashboardEmpty />);
    await screen.findByTestId('app-grid');
    expect(within(mediaBox()).getByTestId('box-empty')).toHaveTextContent(/^No apps yet\.$/);
    expect(within(mediaBox()).queryByRole('button', { name: 'Browse the App Library' })).toBeNull();
  });

  it('admin without onAddToBox gets no button', async () => {
    render(<AppGrid isAdmin dashboardEmpty={false} />);
    await screen.findByTestId('app-grid');
    expect(within(mediaBox()).queryByRole('button', { name: 'Browse the App Library' })).toBeNull();
  });

  it('member: the ask-an-admin line and no button', async () => {
    render(<AppGrid isAdmin={false} dashboardEmpty={false} />);
    await screen.findByTestId('app-grid');
    expect(within(mediaBox()).getByTestId('box-empty')).toHaveTextContent(
      /^No apps here yet\. Ask an admin to add some\.$/,
    );
    // The header's fold chevron (SPEC-group-header-collapse) is the box's only button.
    expect(within(mediaBox()).queryAllByRole('button').map((b) => b.dataset.testid)).toEqual(['box-chevron']);
  });

  it('kid (any non-admin, large tiles): the same line and no button', async () => {
    render(<AppGrid isAdmin={false} isKid density="large" dashboardEmpty={false} />);
    await screen.findByTestId('app-grid');
    expect(within(mediaBox()).getByTestId('box-empty')).toHaveTextContent(
      'No apps here yet. Ask an admin to add some.',
    );
    // A kid has no fold chevron either (SPEC-group-header-collapse §3.7).
    expect(within(mediaBox()).queryByRole('button')).toBeNull();
  });

  it('member while member-empty shows: only "No apps here yet." (AC-021)', async () => {
    render(<AppGrid isAdmin={false} dashboardEmpty />);
    await screen.findByTestId('app-grid');
    expect(within(mediaBox()).getByTestId('box-empty')).toHaveTextContent(/^No apps here yet\.$/);
  });

  it('a member render never shows the button even with onAddToBox passed (AC-022)', async () => {
    render(<AppGrid isAdmin={false} onAddToBox={vi.fn()} dashboardEmpty={false} />);
    await screen.findByTestId('app-grid');
    expect(screen.queryByRole('button', { name: 'Browse the App Library' })).toBeNull();
  });
});

// SPEC-dashboard-empty-loading §3.4 — focus targets App.tsx uses after the
// Library closes: a service id on every tile wrapper and a focusable heading.
describe('focus targets for the Library return (AC-011)', () => {
  it('every tile wrapper carries its service id, in view and arrange mode', async () => {
    const { unmount } = render(<AppGrid isAdmin />);
    await screen.findByTestId('app-grid');
    const link = within(screen.getAllByTestId('app-grid-box')[0]).getByTestId('tool-link');
    expect(link.closest('.app-grid-tool-wrap')).toHaveAttribute('data-service-id', 's1');
    unmount();
    render(<AppGrid isAdmin editMode />);
    await screen.findByTestId('app-grid');
    const editLink = within(screen.getAllByTestId('app-grid-box')[0]).getByTestId('tool-link');
    expect(editLink.closest('.app-grid-tool-wrap')).toHaveAttribute('data-service-id', 's1');
  });

  it('the box heading is focusable by script only', async () => {
    await renderGrid(false);
    for (const h of screen.getAllByTestId('box-title')) expect(h).toHaveAttribute('tabindex', '-1');
  });
});

// SPEC-box-layout-fill §6.1 (Q1 = A, #926) — the box menu's Tiles across
// group: seven radio items, Auto and 1 to 6 tiles; admin, arranging, real
// boxes only; optimistic with rollback (AC-040, AC-041, AC-053).
describe('Tiles across, in the box menu (AC-040, AC-041)', () => {
  it('offers Auto and 1–6 tiles by name and checks the current one', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const menu = await openBoxMenu(user, screen.getAllByTestId('app-grid-box')[0]);
    expect(within(menu).getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual([
      'Auto',
      '1 tile',
      '2 tiles',
      '3 tiles',
      '4 tiles',
      '5 tiles',
      '6 tiles',
    ]);
    // Media's span 4 (a third) maps to 3 tiles across (§5.2).
    expect(within(menu).getByTestId('across-btn-3')).toHaveAttribute('aria-checked', 'true');
    expect(within(menu).getByTestId('across-btn-0')).toHaveAttribute('aria-checked', 'false');
    expect(within(menu).getByTestId('across-btn-6')).toHaveAccessibleName('6 tiles');
  });

  it('is not rendered at all for non-admins', async () => {
    await renderGrid(false);
    expect(screen.queryByTestId('box-menu')).not.toBeInTheDocument();
    expect(screen.queryByTestId('across-btn-3')).not.toBeInTheDocument();
  });

  it('is hidden for an admin outside Edit Dashboard mode', async () => {
    await renderGridEdit(true, false);
    expect(screen.queryByTestId('box-menu')).not.toBeInTheDocument();
    expect(screen.queryByTestId('box-menu-pending')).not.toBeInTheDocument();
  });

  it('appears on each real box for an admin in Edit Dashboard mode', async () => {
    await renderGridEdit(true, true);
    expect(await screen.findAllByTestId('box-menu')).toHaveLength(2);
  });

  it('picking a setting saves it with the matching span and says so (AC-041, AC-053)', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-5');
    expect(api.saveTilesAcross).toHaveBeenCalledWith('c1', 5);
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent('Media now shows up to 5 tiles across.');
    const menu = await openBoxMenu(user, media);
    expect(within(menu).getByTestId('across-btn-5')).toHaveAttribute('aria-checked', 'true');
  });

  it('Auto is said as Auto', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    await chooseBoxItem(user, screen.getAllByTestId('app-grid-box')[0], 'across-btn-0');
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent('Media is now set to Auto.');
  });

  it('an older save that fails does not undo a newer one that succeeded', async () => {
    let failFirst: (ok: boolean) => void = () => {};
    vi.mocked(api.saveTilesAcross)
      .mockImplementationOnce(() => new Promise<boolean>((r) => (failFirst = r)))
      .mockResolvedValueOnce(true);
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-1');
    await chooseBoxItem(user, media, 'across-btn-5');
    await act(async () => failFirst(false));
    const menu = await openBoxMenu(user, media);
    expect(within(menu).getByTestId('across-btn-5')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('app-grid-announce')).not.toHaveTextContent("Couldn't save");
  });

  it('two overlapping saves that both fail roll back to what the server holds', async () => {
    const answers: ((ok: boolean) => void)[] = [];
    vi.mocked(api.saveTilesAcross).mockImplementation(() => new Promise<boolean>((r) => answers.push(r)));
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-1');
    await chooseBoxItem(user, media, 'across-btn-5');
    await act(async () => answers[0](false));
    await act(async () => answers[1](false));
    // Media's server value is 3 (span 4), not the unsaved 1.
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent("Couldn't save. Media is back to 3 tiles across.");
    const menu = await openBoxMenu(user, media);
    expect(within(menu).getByTestId('across-btn-3')).toHaveAttribute('aria-checked', 'true');
  });

  // #944 — one save per box at a time: a pick while one is out waits, and
  // only the newest waiting pick is sent, so the server ends on the last pick
  // sent and no request can land after a newer one.
  it('saves to one box go one at a time; only the newest waiting pick is sent', async () => {
    const answers: ((ok: boolean) => void)[] = [];
    vi.mocked(api.saveTilesAcross).mockImplementation(() => new Promise<boolean>((r) => answers.push(r)));
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-1');
    await chooseBoxItem(user, media, 'across-btn-5');
    await chooseBoxItem(user, media, 'across-btn-2');
    expect(api.saveTilesAcross).toHaveBeenCalledTimes(1);
    await act(async () => answers[0](true));
    expect(api.saveTilesAcross).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.saveTilesAcross).mock.calls.map((c) => c[1])).toEqual([1, 2]);
    await act(async () => answers[1](true));
    const menu = await openBoxMenu(user, media);
    expect(within(menu).getByTestId('across-btn-2')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('app-grid-announce')).not.toHaveTextContent("Couldn't save");
  });

  it('a failed save with a newer pick waiting sends the newer one and keeps it', async () => {
    const answers: ((ok: boolean) => void)[] = [];
    vi.mocked(api.saveTilesAcross).mockImplementation(() => new Promise<boolean>((r) => answers.push(r)));
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-1');
    await chooseBoxItem(user, media, 'across-btn-5');
    await act(async () => answers[0](false));
    expect(screen.getByTestId('app-grid-announce')).not.toHaveTextContent("Couldn't save");
    await act(async () => answers[1](true));
    const menu = await openBoxMenu(user, media);
    expect(within(menu).getByTestId('across-btn-5')).toHaveAttribute('aria-checked', 'true');
  });

  it('a pick of what the server already holds after a save needs no second save', async () => {
    const answers: ((ok: boolean) => void)[] = [];
    vi.mocked(api.saveTilesAcross).mockImplementation(() => new Promise<boolean>((r) => answers.push(r)));
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-1');
    await chooseBoxItem(user, media, 'across-btn-5');
    await chooseBoxItem(user, media, 'across-btn-1');
    await act(async () => answers[0](true));
    expect(api.saveTilesAcross).toHaveBeenCalledTimes(1);
  });

  it('a save that throws counts as a failure, and the next pick still saves', async () => {
    vi.mocked(api.saveTilesAcross).mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(true);
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-1');
    await waitFor(() =>
      expect(screen.getByTestId('app-grid-announce')).toHaveTextContent("Couldn't save. Media is back to 3 tiles across."),
    );
    await chooseBoxItem(user, media, 'across-btn-4');
    await waitFor(() => expect(api.saveTilesAcross).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('app-grid-announce')).toHaveTextContent('Media now shows up to 4 tiles across.');
  });

  it('rolls the setting back when the save fails, and says so', async () => {
    vi.mocked(api.saveTilesAcross).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-1');
    await waitFor(() =>
      expect(screen.getByTestId('app-grid-announce')).toHaveTextContent("Couldn't save. Media is back to 3 tiles across."),
    );
    const menu = await openBoxMenu(user, media);
    expect(within(menu).getByTestId('across-btn-3')).toHaveAttribute('aria-checked', 'true');
  });
});


// SPEC-edit-mode-controls AC-021 (Q3 = A) — the dashed "+ Add box" row at the
// end of the grid is gone; the arrange toolbar's Add box (App) opens the grid's
// dialog through `addBoxOpen`, and the grid says when it closes. The dialog
// and the create are unchanged.
function GridWithAddBox({ isAdmin = true, onClose = () => {} }: { isAdmin?: boolean; onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <AppGrid
      isAdmin={isAdmin}
      addBoxOpen={open}
      onAddBoxClose={() => {
        onClose();
        setOpen(false);
      }}
    />
  );
}

describe('+ Add box (AC-019/020/021)', () => {
  it('the grid draws no Add box row, for anyone, arranging or not (Q3 = A)', async () => {
    render(<AppGrid isAdmin editMode />);
    await screen.findByTestId('app-grid');
    expect(screen.queryByTestId('add-box')).not.toBeInTheDocument();
    expect(screen.queryByText(/Add box/)).not.toBeInTheDocument();
  });

  it('opens the dialog while the grid is still loading (review of #915)', async () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    render(<GridWithAddBox />);
    expect(screen.getByTestId('app-grid-loading')).toBeInTheDocument();
    expect(screen.getByTestId('add-box-modal')).toBeInTheDocument();
  });

  it('opens the dialog only for an admin (AC-019)', async () => {
    render(<GridWithAddBox isAdmin={false} />);
    await screen.findByTestId('app-grid');
    expect(screen.queryByTestId('add-box-modal')).not.toBeInTheDocument();
  });

  it('creating a box prompts for a title, calls createCategory, adds it and closes (AC-020)', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<GridWithAddBox onClose={onClose} />);
    await screen.findByTestId('app-grid');
    await user.type(screen.getByTestId('add-box-input'), 'Downloads');
    await user.click(screen.getByTestId('add-box-create'));
    expect(api.createCategory).toHaveBeenCalledWith('Downloads');
    await waitFor(() => expect(screen.queryByTestId('add-box-modal')).not.toBeInTheDocument());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('box-title').map((n) => n.textContent)).toContain('New');
  });

  it('cancelling creates no box and leaves the grid unchanged (AC-021)', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<GridWithAddBox onClose={onClose} />);
    await screen.findByTestId('app-grid');
    const before = screen.getAllByTestId('box-title').length;
    await user.type(screen.getByTestId('add-box-input'), 'Nope');
    await user.click(screen.getByTestId('add-box-cancel'));
    expect(api.createCategory).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('add-box-modal')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('box-title')).toHaveLength(before);
  });

  it('disables Create for an empty/whitespace title', async () => {
    const user = userEvent.setup();
    render(<GridWithAddBox />);
    await screen.findByTestId('app-grid');
    expect(screen.getByTestId('add-box-create')).toBeDisabled();
    await user.type(screen.getByTestId('add-box-input'), '   ');
    expect(screen.getByTestId('add-box-create')).toBeDisabled();
  });
});

// AG-EDIT-1/2 — Edit Dashboard mode restores drag-to-rearrange for the App Grid
// boxes (regression: the App Grid replaced Catalog and dropped edit + reorder).
// Edit mode is admin-only + client-ephemeral; when on, each REAL category box
// gets a drag handle (the synthetic Uncategorized box stays pinned, not
// draggable). jsdom can't perform the drag itself (browser-gate territory); these
// cover the DOM contract that the handles appear/disappear with the mode.
describe('AppGrid Edit Dashboard mode (AG-EDIT-1/2)', () => {
  it('shows no drag handles when not in edit mode (view mode)', async () => {
    await renderGridEdit(true, false);
    expect(screen.queryByTestId('box-drag-handle')).not.toBeInTheDocument();
  });

  it('shows a drag handle on each real category box in edit mode (admin)', async () => {
    await renderGridEdit(true, true);
    const handles = screen.getAllByTestId('box-drag-handle');
    expect(handles).toHaveLength(2); // Media + Infra
    expect(handles[0]).toHaveAttribute('aria-label', expect.stringMatching(/reorder/i));
  });

  it('never shows drag handles to a non-admin, even with editMode set', async () => {
    await renderGridEdit(false, true);
    expect(screen.queryByTestId('box-drag-handle')).not.toBeInTheDocument();
  });

  it('does not make the synthetic Uncategorized box draggable', async () => {
    vi.mocked(api.services).mockResolvedValue([
      svc('s1', 'Plex', 'c1'),
      svc('s2', 'Grafana', 'c2'),
      svc('s3', 'Loose', null),
    ]);
    await renderGridEdit(true, true);
    // 3 boxes render (Media, Infra, Uncategorized) but only the 2 real ones drag.
    expect(screen.getAllByTestId('app-grid-box')).toHaveLength(3);
    expect(screen.getAllByTestId('box-drag-handle')).toHaveLength(2);
  });

  it('keeps the admin Tiles across setting working in edit mode (regression guard)', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'across-btn-0');
    await waitFor(() => expect(api.saveTilesAcross).toHaveBeenCalledWith('c1', 0));
  });

  // SPEC-box-layout-fill §3.9 (#924, AC-063) — list positions while an admin
  // arranges: plain text, hidden from screen readers, categories only.
  it('numbers the category boxes 1…n while arranging, and only then', async () => {
    await renderGridEdit(true, true);
    expect(screen.getAllByTestId('box-position').map((n) => n.textContent)).toEqual(['1', '2']);
    for (const n of screen.getAllByTestId('box-position')) expect(n).toHaveAttribute('aria-hidden', 'true');
  });
  // #935 — the numeral sits beside the grip, not inside its row-1 group, so
  // below 280px CSS can drop it to row 2 under the grip and give the title its
  // place. In order it still comes after the grip and before the title.
  it('puts the numeral after the grip group and before the title (#935)', async () => {
    await renderGridEdit(true, true);
    for (const n of screen.getAllByTestId('box-position')) {
      expect(n.closest('.app-grid-box-lead')).toBeNull();
      expect(n.previousElementSibling).toHaveClass('app-grid-box-lead');
      expect(n.previousElementSibling!.querySelector('[data-testid="box-drag-handle"]')).not.toBeNull();
      expect(n.nextElementSibling).toHaveClass('app-grid-box-title');
    }
  });
  it('shows no numerals outside arrange mode', async () => {
    await renderGridEdit(true, false);
    expect(screen.queryByTestId('box-position')).not.toBeInTheDocument();
  });
});

// #240 — the App Grid's ToolLink dropped the per-tile favorite toggle when it
// replaced Catalog (the setFavorite API + the launcher Favorites section still
// exist, but there was no UI to pin/unpin). Restore a per-tile toggle (⋯/star)
// that calls setFavorite and pins/unpins live.
//
// SUPERSEDED IN PART by SPEC-v29-favorite-star-arrange-only (2026-10-01). #240's
// last clause used to read "available to every user in the NORMAL VIEW" — v29
// reverses that half: the ★ is a control only in arrange mode, because in the
// normal view it sits inside the tile's hit area and a stray tap silently
// destroys a user's own curation.
//
// What #240 established and v29 KEEPS: favoriting is a personal action available
// to every user, not an admin one. v29 is why "Arrange apps" stopped being
// admin-only — gating the ★ on the admin flag would have broken exactly the
// property #240 was written to establish.
//
// So these cases now render in arrange mode. The companion assertions — that no
// interactive favorite control exists in the normal view, and that a favorited
// tile still SHOWS an inert ★ there — live in
// src/grid/app-grid-fav-arrange-gate.test.tsx.
describe('AppGrid favorite toggle (#240, control relocated to arrange mode by v29)', () => {
  it('renders a favorite toggle on every tool reflecting its favorite state', async () => {
    vi.mocked(api.services).mockResolvedValue([
      { ...svc('s1', 'Plex', 'c1'), favorite: true },
      svc('s2', 'Grafana', 'c2'),
    ]);
    await renderGridEdit(false, true); // any user, ARRANGE mode (v29)
    const media = screen.getAllByTestId('app-grid-box')[0];
    const infra = screen.getAllByTestId('app-grid-box')[1];
    expect(within(media).getByTestId('tile-favorite')).toHaveAttribute('aria-pressed', 'true');
    expect(within(infra).getByTestId('tile-favorite')).toHaveAttribute('aria-pressed', 'false');
  });

  it('pins an app via the toggle (setFavorite true) and reflects it optimistically', async () => {
    const user = userEvent.setup();
    await renderGridEdit(false, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await user.click(within(media).getByTestId('tile-favorite'));
    expect(api.setFavorite).toHaveBeenCalledWith('s1', true);
    await waitFor(() =>
      expect(within(media).getByTestId('tile-favorite')).toHaveAttribute('aria-pressed', 'true'),
    );
  });

  it('unpins an already-favorited app (setFavorite false)', async () => {
    vi.mocked(api.services).mockResolvedValue([{ ...svc('s1', 'Plex', 'c1'), favorite: true }]);
    const user = userEvent.setup();
    await renderGridEdit(false, true);
    // The tile in its own box (Plex also has a copy in the Favorites box).
    const media = screen.getAllByTestId('app-grid-box')[0];
    await user.click(within(media).getByTestId('tile-favorite'));
    expect(api.setFavorite).toHaveBeenCalledWith('s1', false);
    await waitFor(() => expect(within(media).getByTestId('tile-favorite')).toHaveAttribute('aria-pressed', 'false'));
  });

  it('rolls the favorite back when the save fails', async () => {
    vi.mocked(api.setFavorite).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderGridEdit(false, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await user.click(within(media).getByTestId('tile-favorite'));
    await waitFor(() => expect(api.setFavorite).toHaveBeenCalledWith('s1', true));
    await waitFor(() =>
      expect(within(media).getByTestId('tile-favorite')).toHaveAttribute('aria-pressed', 'false'),
    );
  });

  it('does not navigate the tool link when the favorite toggle is activated', async () => {
    const user = userEvent.setup();
    await renderGridEdit(false, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    const link = within(media).getByTestId('tool-link');
    const onClick = vi.fn((e: Event) => e.preventDefault());
    link.addEventListener('click', onClick);
    await user.click(within(media).getByTestId('tile-favorite'));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('mirrors the pin into the shared services context so the launcher stays in sync', async () => {
    const setItems = vi.fn();
    const ctx: services.ServicesContextValue = {
      items: [svc('s1', 'Plex', 'c1'), svc('s2', 'Grafana', 'c2')],
      setItems,
      lastUpdatedAt: null,
      recentChanges: [],
      clearRecentChanges: () => {}, refresh: async () => 'refreshed' as const,
    };
    const spy = vi.spyOn(services, 'useServicesContext').mockReturnValue(ctx);
    try {
      const user = userEvent.setup();
      await renderGridEdit(false, true);
      const media = screen.getAllByTestId('app-grid-box')[0];
      await user.click(within(media).getByTestId('tile-favorite'));
      expect(setItems).toHaveBeenCalled();
      expect(api.setFavorite).toHaveBeenCalledWith('s1', true);
    } finally {
      spy.mockRestore();
    }
  });
});

// #241 — §7 deferred box (category) rename + delete to Catalog's CategoryManager,
// which was retired with the App Grid replace, so admins could create boxes but
// not rename/delete them. Restore both in Edit Dashboard mode, per-box in the
// header (the App Grid-native home for the CategoryManager behavior): rename ↔
// PATCH /api/categories/{id}, delete ↔ DELETE /api/categories/{id}. Only real
// category boxes get the controls; the synthetic Uncategorized box never does.
describe('AppGrid box rename + delete (#241)', () => {
  it('shows no rename/delete controls in view mode', async () => {
    await renderGridEdit(true, false);
    expect(screen.queryByTestId('box-rename')).not.toBeInTheDocument();
    expect(screen.queryByTestId('box-delete')).not.toBeInTheDocument();
  });

  it('shows rename + delete (in the box menu) on each real category box in edit mode (admin)', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const boxes = screen.getAllByTestId('app-grid-box');
    expect(await screen.findAllByTestId('box-menu')).toHaveLength(2);
    for (const box of boxes) {
      const menu = await openBoxMenu(user, box);
      expect(within(menu).getByTestId('box-rename')).toBeInTheDocument();
      expect(within(menu).getByTestId('box-delete')).toBeInTheDocument();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByTestId('box-menu-content')).not.toBeInTheDocument());
    }
  });

  it('never shows them to a non-admin, even with editMode set', async () => {
    await renderGridEdit(false, true);
    expect(screen.queryByTestId('box-rename')).not.toBeInTheDocument();
    expect(screen.queryByTestId('box-delete')).not.toBeInTheDocument();
  });

  it('does not show them on the synthetic Uncategorized box', async () => {
    vi.mocked(api.services).mockResolvedValue([
      svc('s1', 'Plex', 'c1'),
      svc('s2', 'Grafana', 'c2'),
      svc('s3', 'Loose', null),
    ]);
    await renderGridEdit(true, true);
    expect(screen.getAllByTestId('app-grid-box')).toHaveLength(3);
    expect(await screen.findAllByTestId('box-menu')).toHaveLength(2); // only the 2 real boxes
    expect(within(screen.getAllByTestId('app-grid-box')[2]).queryByTestId('box-menu')).not.toBeInTheDocument();
  });

  it('renames a box: seeds the input, calls renameCategory, updates the title', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'box-rename');
    const input = within(media).getByTestId('box-rename-input') as HTMLInputElement;
    expect(input.value).toBe('Media');
    await user.clear(input);
    await user.type(input, 'Movies');
    await user.click(within(media).getByTestId('box-rename-save'));
    expect(api.renameCategory).toHaveBeenCalledWith('c1', 'Movies');
    await waitFor(() => expect(within(media).getByTestId('box-title')).toHaveTextContent('Movies'));
    expect(within(media).queryByTestId('box-rename-input')).not.toBeInTheDocument();
  });

  it('rolls the rename back and surfaces an error when it fails', async () => {
    vi.mocked(api.renameCategory).mockResolvedValue({ ok: false, status: 409, error: 'Name taken' });
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'box-rename');
    const input = within(media).getByTestId('box-rename-input');
    await user.clear(input);
    await user.type(input, 'Dup');
    await user.click(within(media).getByTestId('box-rename-save'));
    await waitFor(() => expect(within(media).getByTestId('box-rename-error')).toHaveTextContent('Name taken'));
    expect(within(media).getByTestId('box-title')).toHaveTextContent('Media');
  });

  it('cancelling rename leaves the title unchanged and makes no call', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'box-rename');
    await user.click(within(media).getByTestId('box-rename-cancel'));
    expect(within(media).queryByTestId('box-rename-input')).not.toBeInTheDocument();
    expect(within(media).getByTestId('box-title')).toHaveTextContent('Media');
    expect(api.renameCategory).not.toHaveBeenCalled();
  });

  it('deletes a box after confirm: calls deleteCategory and removes it', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'box-delete');
    await user.click(within(media).getByTestId('box-delete-yes'));
    expect(api.deleteCategory).toHaveBeenCalledWith('c1');
    await waitFor(() =>
      expect(screen.getAllByTestId('box-title').map((n) => n.textContent)).not.toContain('Media'),
    );
  });

  it('re-homes the deleted box apps into Uncategorized so they do not vanish', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    await chooseBoxItem(user, screen.getAllByTestId('app-grid-box')[0], 'box-delete');
    await user.click(within(screen.getAllByTestId('app-grid-box')[0]).getByTestId('box-delete-yes'));
    await waitFor(() => expect(screen.getByText('Uncategorized')).toBeInTheDocument());
    expect(screen.getByText('Plex')).toBeInTheDocument(); // Media's app survives
  });

  it('keeps the box when the delete fails (rollback)', async () => {
    vi.mocked(api.deleteCategory).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'box-delete');
    await user.click(within(media).getByTestId('box-delete-yes'));
    await waitFor(() => expect(api.deleteCategory).toHaveBeenCalledWith('c1'));
    await waitFor(() =>
      expect(screen.getAllByTestId('box-title').map((n) => n.textContent)).toContain('Media'),
    );
  });

  it('cancelling the delete confirm keeps the box and makes no call', async () => {
    const user = userEvent.setup();
    await renderGridEdit(true, true);
    const media = screen.getAllByTestId('app-grid-box')[0];
    await chooseBoxItem(user, media, 'box-delete');
    await user.click(within(media).getByTestId('box-delete-no'));
    expect(within(media).queryByTestId('box-delete-confirm')).not.toBeInTheDocument();
    expect(api.deleteCategory).not.toHaveBeenCalled();
  });
});

// SPEC-dashboard-empty-loading AC-001, AC-002 (DOM half), AC-005, AC-008,
// AC-020 — the loading skeleton. Real geometry is the browser gate's job
// (tests/browser-gate/app-grid-skeleton.spec.ts).
describe('loading skeleton (AC-001, AC-005, AC-008, AC-020)', () => {
  function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  }
  const putShape = (v: unknown) => localStorage.setItem(SHAPE_KEY, JSON.stringify(v));
  beforeEach(() => localStorage.clear());

  it('renders the skeleton inside a real .app-grid with the density, and no spinner', async () => {
    const cats = deferred<Category[]>();
    vi.mocked(api.categories).mockReturnValue(cats.promise);
    const { container } = render(<AppGrid isAdmin={false} density="compact" userId="u1" />);
    const loading = screen.getByTestId('app-grid-loading');
    const grid = loading.querySelector('.app-grid');
    expect(grid).not.toBeNull();
    expect(grid).toHaveAttribute('data-density', 'compact');
    expect(container.querySelector('.app-spinner')).toBeNull();
    expect(screen.queryByTestId('app-grid')).toBeNull();
    // Built from the real grid classes.
    expect(grid!.querySelectorAll('.app-grid-box').length).toBe(3);
    expect(grid!.querySelectorAll('.app-grid-box-header').length).toBe(3);
    expect(grid!.querySelectorAll('.app-grid-tools .app-grid-tool').length).toBe(10);
    await act(async () => cats.resolve([cat('c1', 'Media', 0, 4)]));
    expect(screen.queryByTestId('app-grid-loading')).toBeNull();
    expect(screen.getByTestId('app-grid')).toBeInTheDocument();
  });

  it('stays while services are pending even after categories arrive', async () => {
    const svcs = deferred<Service[]>();
    vi.mocked(api.services).mockReturnValue(svcs.promise);
    render(<AppGrid isAdmin={false} />);
    await act(async () => {});
    expect(api.categories).toHaveBeenCalled();
    expect(screen.getByTestId('app-grid-loading')).toBeInTheDocument();
    await act(async () => svcs.resolve([]));
    expect(screen.queryByTestId('app-grid-loading')).toBeNull();
  });

  it('draws each cached box with its exact count of ghost tiles (SPEC-box-layout-fill §5.8)', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    putShape({ v: 2, user: 'u1', recent: false, boxes: [{ across: 4, count: 30, collapsed: false }, { across: 0, count: 0, collapsed: false }] });
    render(<AppGrid isAdmin={false} userId="u1" />);
    const boxes = screen.getByTestId('app-grid-loading').querySelectorAll<HTMLElement>('.app-grid-box');
    expect(boxes).toHaveLength(2);
    expect(boxes[0].querySelectorAll('.app-grid-tool')).toHaveLength(30);
    expect(boxes[1].querySelectorAll('.app-grid-tool')).toHaveLength(0);
  });

  it('another user\'s cache draws the fallback (AC-019)', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    putShape({ v: 1, user: 'admin-1', recent: true, boxes: [{ span: 12, count: 30, collapsed: false }] });
    render(<AppGrid isAdmin={false} userId="kid-1" />);
    const loading = screen.getByTestId('app-grid-loading');
    expect(loading.querySelectorAll('.app-grid-box')).toHaveLength(3);
    expect(loading.querySelector('.recently-opened')).toBeNull();
  });

  // SPEC-favorites-recents AC-018, AC-022 — an entry written before 18.12.0
  // says the Recently opened row drew; that row is gone, so the skeleton draws
  // its boxes and no row.
  it('an old cache with recent: true draws its boxes and no Recently opened row', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    putShape({ v: 1, user: 'u1', recent: true, boxes: [{ span: 12, count: 2, collapsed: false }] });
    render(<AppGrid isAdmin={false} userId="u1" />);
    const loading = screen.getByTestId('app-grid-loading');
    expect(loading.querySelectorAll('.app-grid-box')).toHaveLength(1);
    expect(loading.querySelector('[class*="recently-opened"]')).toBeNull();
    expect(screen.queryByTestId('skeleton-recent')).toBeNull();
  });

  it('a collapsed box draws its header row only (AC-020)', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    putShape({ v: 1, user: 'u1', recent: false, boxes: [{ span: 6, count: 5, collapsed: true }] });
    render(<AppGrid isAdmin={false} userId="u1" />);
    const box = screen.getByTestId('app-grid-loading').querySelector<HTMLElement>('.app-grid-box')!;
    expect(box.querySelector('.app-grid-box-header')).not.toBeNull();
    expect(box.querySelector('.app-grid-tools')).toBeNull();
  });

  it('reserves the admin\'s empty-box button, except when every box is empty (admin-empty)', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    const reserved = () => screen.getByTestId('app-grid-loading').querySelectorAll('.app-grid-empty-add').length;
    putShape({ v: 1, user: 'u1', recent: false, boxes: [{ span: 6, count: 2, collapsed: false }, { span: 6, count: 0, collapsed: false }] });
    const { unmount } = render(<AppGrid isAdmin userId="u1" />);
    expect(reserved()).toBe(1);
    unmount();
    const member = render(<AppGrid isAdmin={false} userId="u1" />);
    expect(reserved()).toBe(0);
    member.unmount();
    putShape({ v: 1, user: 'u1', recent: false, boxes: [{ span: 6, count: 0, collapsed: false }] });
    render(<AppGrid isAdmin userId="u1" />);
    expect(reserved()).toBe(0);
  });

  it('an empty box draws its real line, unseen, so a wrapping line wraps in the skeleton too', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    const line = () =>
      screen.getByTestId('app-grid-loading').querySelector('.app-grid-empty.app-grid-skel-hidden')?.textContent;
    putShape({ v: 1, user: 'u1', recent: false, boxes: [{ span: 3, count: 2, collapsed: false }, { span: 3, count: 0, collapsed: false }] });
    const a = render(<AppGrid isAdmin={false} userId="u1" />);
    expect(line()).toBe('No apps here yet. Ask an admin to add some.');
    a.unmount();
    const b = render(<AppGrid isAdmin userId="u1" />);
    expect(line()).toBe('No apps yet.');
    b.unmount();
    // Every box empty: the member-empty case, so the short line (AC-021).
    putShape({ v: 1, user: 'u1', recent: false, boxes: [{ span: 3, count: 0, collapsed: false }] });
    render(<AppGrid isAdmin={false} userId="u1" />);
    expect(line()).toBe('No apps here yet.');
  });

  it('draws the cached boxes empty when App already knows the dashboard is empty', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    putShape({ v: 1, user: 'u1', recent: true, boxes: [{ span: 6, count: 4, collapsed: false }, { span: 6, count: 2, collapsed: false }] });
    render(<AppGrid isAdmin userId="u1" dashboardEmpty />);
    const loading = screen.getByTestId('app-grid-loading');
    expect(loading.querySelectorAll('.app-grid-box')).toHaveLength(2);
    expect(loading.querySelectorAll('.app-grid-tool')).toHaveLength(0);
    expect(loading.querySelectorAll('.app-grid-empty-add')).toHaveLength(0);
    expect(loading.querySelector('.recently-opened')).toBeNull();
  });

  // SPEC-favorites-recents — an empty dashboard has no favorites: a cached
  // Favorites box is left out, so no phantom empty box draws and then goes.
  it('an empty dashboard leaves a cached Favorites box out', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    putShape({
      v: 1,
      user: 'u1',
      boxes: [
        { span: 6, count: 2, collapsed: false, favorites: true },
        { span: 6, count: 4, collapsed: false },
      ],
    });
    render(<AppGrid isAdmin userId="u1" dashboardEmpty />);
    const boxes = screen.getByTestId('app-grid-loading').querySelectorAll('.app-grid-box');
    expect(boxes).toHaveLength(1);
    expect(boxes[0].querySelectorAll('.app-grid-tool')).toHaveLength(0);
  });

  it('with no cache and an empty dashboard, draws no boxes (a new install has none)', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    render(<AppGrid isAdmin userId="u1" dashboardEmpty />);
    const loading = screen.getByTestId('app-grid-loading');
    expect(loading.querySelectorAll('.app-grid-box')).toHaveLength(0);
  });

  // SPEC-edit-mode-controls Q3 = A — the loaded grid has no "+ Add box" row
  // any more, so the skeleton reserves none (it was reserved for admins).
  it('reserves no "+ Add box" row, for anyone', () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    const a = render(<AppGrid isAdmin userId="u1" />);
    expect(screen.getByTestId('app-grid-loading').querySelectorAll('.app-grid-add')).toHaveLength(0);
    a.unmount();
    render(<AppGrid isAdmin={false} userId="u1" />);
    expect(screen.getByTestId('app-grid-loading').querySelectorAll('.app-grid-add')).toHaveLength(0);
  });

  it('is accessible: shapes aria-hidden, one polite status, nothing focusable, no axe violations (AC-008)', async () => {
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    putShape({ v: 1, user: 'u1', recent: true, boxes: [{ span: 6, count: 3, collapsed: false }] });
    const { container } = render(<AppGrid isAdmin userId="u1" />);
    const loading = screen.getByTestId('app-grid-loading');
    const statuses = within(loading).getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveAttribute('aria-live', 'polite');
    expect(statuses[0]).toHaveTextContent('Loading dashboard…');
    for (const el of loading.querySelectorAll('.app-grid')) {
      expect(el).toHaveAttribute('aria-hidden', 'true');
    }
    expect(loading.querySelectorAll('a, button, input, select, textarea, [tabindex]')).toHaveLength(0);
    expect(await axe(container)).toHaveNoViolations();
  });
});

// SPEC-dashboard-empty-loading AC-006 — when the grid writes its shape. Fake
// setTimeout only, and act() instead of findBy (whose polling would stall).
describe('shape cache writes (AC-006)', () => {
  const writes = () =>
    vi.mocked(Storage.prototype.setItem).mock.calls.filter(([k]) => k === SHAPE_KEY);
  const flush = () => act(async () => {});
  const tick = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(Storage.prototype, 'setItem');
  });
  afterEach(() => {
    cancelPendingShapeWrite();
    vi.useRealTimers();
    vi.mocked(Storage.prototype.setItem).mockRestore();
  });

  it('writes once, 500 ms after load', async () => {
    render(<AppGrid isAdmin={false} userId="u1" />);
    await flush();
    tick(499);
    expect(writes()).toHaveLength(0);
    tick(1);
    expect(writes()).toHaveLength(1);
    // SPEC-box-layout-fill §5.8 — version 2: tiles across (Media's span 4
    // reads as 3, Infra's 3 as 2).
    expect(JSON.parse(localStorage.getItem(SHAPE_KEY)!)).toEqual({
      v: 2,
      user: 'u1',
      boxes: [
        { across: 3, count: 1, collapsed: false },
        { across: 2, count: 1, collapsed: false },
      ],
    });
  });

  it('writes nothing without a userId', async () => {
    render(<AppGrid isAdmin={false} />);
    await flush();
    tick(1000);
    expect(writes()).toHaveLength(0);
  });

  it('a burst of app changes is one debounced write; an equal shape is none', async () => {
    const ctx = (items: Service[]): services.ServicesContextValue => ({
      items,
      setItems: vi.fn(),
      lastUpdatedAt: null,
      recentChanges: [],
      clearRecentChanges: () => {},
      refresh: async () => 'refreshed' as const,
    });
    const base = [svc('s1', 'Plex', 'c1'), svc('s2', 'Grafana', 'c2')];
    const spy = vi.spyOn(services, 'useServicesContext').mockReturnValue(ctx(base));
    try {
      const { rerender } = render(<AppGrid isAdmin={false} userId="u1" />);
      await flush();
      tick(500);
      expect(writes()).toHaveLength(1);
      // An app added, then another moved between boxes, inside 500 ms.
      spy.mockReturnValue(ctx([...base, svc('s3', 'Sonarr', 'c1')]));
      rerender(<AppGrid isAdmin={false} userId="u1" />);
      tick(200);
      spy.mockReturnValue(ctx([svc('s1', 'Plex', 'c1'), svc('s2', 'Grafana', 'c1'), svc('s3', 'Sonarr', 'c1')]));
      rerender(<AppGrid isAdmin={false} userId="u1" />);
      tick(500);
      expect(writes()).toHaveLength(2);
      expect(JSON.parse(localStorage.getItem(SHAPE_KEY)!).boxes.map((b: { count: number }) => b.count)).toEqual([3, 0]);
      // A status-only change keeps the shape: no write.
      spy.mockReturnValue(
        ctx([{ ...svc('s1', 'Plex', 'c1'), status: 'UP' }, svc('s2', 'Grafana', 'c1'), svc('s3', 'Sonarr', 'c1')]),
      );
      rerender(<AppGrid isAdmin={false} userId="u1" />);
      tick(1000);
      expect(writes()).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });

  it('does not write while arranging, and writes the view shape when arranging turns off', async () => {
    const { rerender } = render(<AppGrid isAdmin editMode userId="u1" />);
    await flush();
    tick(1000);
    expect(writes()).toHaveLength(0);
    // A box resize in arrange mode, from the box menu (SPEC-edit-mode-controls).
    await flush();
    fireEvent.click(within(screen.getAllByTestId('app-grid-box')[0]).getByTestId('box-menu'));
    await flush();
    fireEvent.click(screen.getByTestId('across-btn-0'));
    await flush();
    tick(1000);
    expect(writes()).toHaveLength(0);
    rerender(<AppGrid isAdmin editMode={false} userId="u1" />);
    tick(500);
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(SHAPE_KEY)!).boxes[0].across).toBe(0);
  });

  // SPEC-favorites-recents AC-022 — the Favorites box is a box in the shape,
  // first; the shape has no `recent` field.
  it('writes the Favorites box as the first box, and no recent flag', async () => {
    vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1'), { ...svc('s2', 'Grafana', 'c2'), favorite: true }]);
    render(<AppGrid isAdmin={false} userId="u1" />);
    await flush();
    tick(500);
    const stored = JSON.parse(localStorage.getItem(SHAPE_KEY)!);
    expect(stored).not.toHaveProperty('recent');
    expect(stored.boxes).toEqual([
      { across: 0, count: 1, collapsed: false, favorites: true },
      { across: 3, count: 1, collapsed: false },
      { across: 2, count: 1, collapsed: false },
    ]);
  });

  it('unmount within 500 ms writes nothing', async () => {
    const { unmount } = render(<AppGrid isAdmin={false} userId="u1" />);
    await flush();
    tick(200);
    unmount();
    tick(1000);
    expect(writes()).toHaveLength(0);
  });

  it('a read that throws falls back without error', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.mocked(api.categories).mockReturnValue(new Promise(() => {}));
    try {
      render(<AppGrid isAdmin={false} userId="u1" />);
      expect(screen.getByTestId('app-grid-loading').querySelectorAll('.app-grid-box')).toHaveLength(3);
    } finally {
      get.mockRestore();
    }
  });
});
