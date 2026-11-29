import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppGrid from './AppGrid';
import type { Category, Service } from '../api';
import * as api from '../api';

// #801 — "Remove" on a tile. The delete API (`DELETE /api/services/{id}`) and
// the client's deleteService() existed but nothing called them, so duplicates
// added from the library could not be removed in the UI. The action lives in the
// tile edit dialog (admin + Edit dashboard, like the pencil that opens it). It
// asks first, naming the app, then removes the tile optimistically and puts it
// back when deleteService() returns false.

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  setFavorite: vi.fn(),
  saveCategoryWidth: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  updateService: vi.fn(),
  uploadIcon: vi.fn(),
  deleteIcon: vi.fn(),
  fetchIcon: vi.fn(),
  deleteService: vi.fn(),
}));

// The user's own Remove flow, up to the confirm.
async function confirmRemoval(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(screen.getByRole('button', { name: `Remove ${name}` }));
  await u.click(await screen.findByTestId('tile-remove-yes'));
  await waitFor(() => expect(screen.queryByTestId('tile-edit-modal')).not.toBeInTheDocument());
}

const cat = (id: string, name: string, sortIndex: number, gridWidth: number): Category => ({ id, name, sortIndex, gridWidth });
const svc = (id: string, name: string, categoryId: string | null): Service =>
  ({ id, name, categoryId, slug: id, description: '', url: `https://${id}.test`, icon: '', status: 'UNKNOWN', favorite: false, iconLight: false, iconDark: false }) as Service;

beforeEach(() => {
  window.innerWidth = 1920;
  vi.mocked(api.categories).mockResolvedValue([cat('c1', 'Media', 0, 4)]);
  vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1'), svc('s2', 'Grafana', 'c1')]);
  vi.mocked(api.setFavorite).mockResolvedValue(true);
  vi.mocked(api.saveCategoryWidth).mockResolvedValue(true);
  vi.mocked(api.deleteService).mockResolvedValue(true);
});

afterEach(() => vi.clearAllMocks());

async function openEditFor(name: string) {
  const u = userEvent.setup();
  render(<AppGrid isAdmin editMode />);
  await screen.findByTestId('app-grid');
  await u.click(await screen.findByRole('button', { name: `Edit ${name}` }));
  await screen.findByTestId('tile-edit-modal');
  return u;
}

const tileLink = (name: string) => screen.queryByRole('link', { name: new RegExp(name) });

describe('#801 AC-1 — Remove asks first, naming the app, then removes the tile', () => {
  it('AC-1 — the edit dialog has a "Remove tile" button; pressing it shows a confirm naming the app and deletes nothing yet', async () => {
    const u = await openEditFor('Plex');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    const confirm = await screen.findByTestId('tile-remove-confirm');
    // Review mx2d0zpf95d3 #4 — DELETE /api/services/{id} deletes the household
    // catalog row (admin-only, cascades every favorite/layout/widget/allow-list),
    // so the confirm says so.
    expect(confirm).toHaveTextContent(
      'Delete Plex for everyone in the household? This removes it from every dashboard.',
    );
    // The safe default takes focus (like the discard and icon-remove strips).
    expect(within(confirm).getByTestId('tile-remove-no')).toHaveFocus();
    expect(api.deleteService).not.toHaveBeenCalled();
    expect(tileLink('Plex')).toBeInTheDocument();
  });

  it('AC-1 — confirming DELETEs the service, closes the dialog and drops the tile', async () => {
    const u = await openEditFor('Plex');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    await u.click(await screen.findByTestId('tile-remove-yes'));
    await waitFor(() => expect(api.deleteService).toHaveBeenCalledWith('s1'));
    expect(api.deleteService).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('tile-edit-modal')).not.toBeInTheDocument());
    await waitFor(() => expect(tileLink('Plex')).not.toBeInTheDocument());
    // Only that tile goes.
    expect(tileLink('Grafana')).toBeInTheDocument();
  });
});

describe('#801 AC-2 — cancelling the confirm removes nothing', () => {
  it('AC-2 — "Keep" closes the confirm, keeps the tile and sends no DELETE', async () => {
    const u = await openEditFor('Plex');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    await u.click(await screen.findByTestId('tile-remove-no'));
    expect(screen.queryByTestId('tile-remove-confirm')).not.toBeInTheDocument();
    expect(screen.getByTestId('tile-edit-modal')).toBeInTheDocument();
    expect(api.deleteService).not.toHaveBeenCalled();
    expect(tileLink('Plex')).toBeInTheDocument();
  });

  it('AC-2 — Escape on the confirm is "Keep", not a dismiss of the dialog', async () => {
    const u = await openEditFor('Plex');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    await screen.findByTestId('tile-remove-confirm');
    await u.keyboard('{Escape}');
    expect(screen.queryByTestId('tile-remove-confirm')).not.toBeInTheDocument();
    expect(screen.getByTestId('tile-edit-modal')).toBeInTheDocument();
    expect(api.deleteService).not.toHaveBeenCalled();
  });
});

describe('#801 AC-3 — optimistic removal rolls back on failure', () => {
  it('AC-3 — the tile leaves at once, and comes back with an error toast when deleteService returns false', async () => {
    let resolve!: (ok: boolean) => void;
    vi.mocked(api.deleteService).mockImplementation(() => new Promise<boolean>((r) => (resolve = r)));
    const u = await openEditFor('Plex');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    await u.click(await screen.findByTestId('tile-remove-yes'));
    // Optimistic: gone before the server answers.
    await waitFor(() => expect(tileLink('Plex')).not.toBeInTheDocument());
    resolve(false);
    // Rolled back.
    expect(await screen.findByRole('link', { name: /Plex/ })).toBeInTheDocument();
    expect(await screen.findByText("Couldn't remove Plex.")).toBeInTheDocument();
  });

  it('AC-3 — a successful remove says so', async () => {
    const u = await openEditFor('Plex');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    await u.click(await screen.findByTestId('tile-remove-yes'));
    expect(await screen.findByText('Removed Plex.')).toBeInTheDocument();
  });
});

describe('#801 AC-4 — keyboard reachable', () => {
  it('AC-4 — Remove and its confirm work from the keyboard alone', async () => {
    const u = await openEditFor('Plex');
    const remove = screen.getByRole('button', { name: 'Remove Plex' });
    remove.focus();
    await u.keyboard('{Enter}');
    const yes = await screen.findByTestId('tile-remove-yes');
    // Focus starts on Keep; Tab reaches the destructive button.
    await u.tab();
    expect(yes).toHaveFocus();
    await u.keyboard('{Enter}');
    await waitFor(() => expect(api.deleteService).toHaveBeenCalledWith('s1'));
  });

  it('AC-4 — the buttons use the 44px tile-edit button class', async () => {
    const u = await openEditFor('Plex');
    const remove = screen.getByRole('button', { name: 'Remove Plex' });
    expect(remove).toHaveClass('tile-edit-btn');
    await u.click(remove);
    expect(screen.getByTestId('tile-remove-yes')).toHaveClass('tile-edit-btn');
    expect(screen.getByTestId('tile-remove-no')).toHaveClass('tile-edit-btn');
  });
});

describe('#801 review fixes — one strip at a time, focus after removal, honest copy, icon busy', () => {
  it('R2 — with the remove strip up, a dismiss on a dirty form shows ONLY the discard strip, and Esc cancels that visible strip', async () => {
    const u = await openEditFor('Plex');
    const title = screen.getByLabelText(/title/i);
    await u.type(title, ' 2');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    await screen.findByTestId('tile-remove-confirm');
    await u.click(screen.getByTestId('tile-edit-close'));
    expect(await screen.findByTestId('tile-discard-confirm')).toBeInTheDocument();
    expect(screen.queryByTestId('tile-remove-confirm')).not.toBeInTheDocument();
    await u.keyboard('{Escape}');
    // Esc acted on the discard strip the user could see…
    expect(screen.queryByTestId('tile-discard-confirm')).not.toBeInTheDocument();
    // …and the remove strip does not reappear: only the normal actions show.
    expect(screen.queryByTestId('tile-remove-confirm')).not.toBeInTheDocument();
    expect(screen.getByTestId('tile-edit-save')).toBeInTheDocument();
    expect(screen.getByTestId('tile-edit-modal')).toBeInTheDocument();
    expect(api.deleteService).not.toHaveBeenCalled();
  });

  it('R3 — after removal focus moves to the next tile (its pencil), not <body>', async () => {
    const u = await openEditFor('Plex');
    await confirmRemoval(u, 'Plex');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Grafana' })).toHaveFocus());
    expect(document.activeElement).not.toBe(document.body);
  });

  it('R3 — removing the last tile in a box focuses the tile before it', async () => {
    const u = await openEditFor('Grafana');
    await confirmRemoval(u, 'Grafana');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Plex' })).toHaveFocus());
  });

  it('R3 — removing the only tile focuses the grid\'s Add box button', async () => {
    vi.mocked(api.services).mockResolvedValue([svc('s1', 'Plex', 'c1')]);
    const u = await openEditFor('Plex');
    await confirmRemoval(u, 'Plex');
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(screen.getByTestId('add-box')).toHaveFocus();
  });

  it('R4 — the confirm button is the destructive (filled danger) style and says it deletes for everyone', async () => {
    const u = await openEditFor('Plex');
    await u.click(screen.getByRole('button', { name: 'Remove Plex' }));
    const yes = await screen.findByTestId('tile-remove-yes');
    expect(yes).toHaveClass('tile-edit-btn-danger');
    expect(yes).toHaveTextContent('Delete for everyone');
  });

  it('R5 — "Remove tile" is disabled while an icon fetch is in flight', async () => {
    let resolve!: (r: { ok: boolean; status: number }) => void;
    vi.mocked(api.fetchIcon).mockImplementation(() => new Promise((r) => (resolve = r)));
    const u = await openEditFor('Plex');
    await u.click(screen.getByTestId('tile-icon-fetch'));
    expect(screen.getByRole('button', { name: 'Remove Plex' })).toBeDisabled();
    resolve({ ok: true, status: 204 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Plex' })).toBeEnabled());
  });
});
