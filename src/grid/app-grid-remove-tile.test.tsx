import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import AppGrid from './AppGrid';
import type { Category, Service } from '../api';
import * as api from '../api';
import type { ServicesContextValue } from '../services';

// SPEC-remove-tile §4.4 (#801) — removing an app from the grid: optimistic,
// one DELETE, a toast, rollback on failure, and focus that never falls to
// <body>. The confirm itself is TileEditModal.remove.test.tsx.

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  getCollapsedCategories: vi.fn(),
  setCollapsedCategories: vi.fn(),
  setFavorite: vi.fn(),
  saveTilesAcross: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  deleteService: vi.fn(),
  updateService: vi.fn(),
  uploadIcon: vi.fn(),
  deleteIcon: vi.fn(),
  fetchIcon: vi.fn(),
}));

// Null by default: AppGrid then owns its own list (the provider-less path the
// tests above use). WithProvider sets it so a test can change the shared list
// under an open dialog, as a poll or another component would. It is the full
// context type, so a new field AppGrid starts reading shows up here as a type
// error rather than as "not a function" at run time.
const ctxNow: { current: ServicesContextValue | null } = { current: null };
const ctxOf = (
  items: Service[] | null,
  setItems: React.Dispatch<React.SetStateAction<Service[] | null>>,
): ServicesContextValue => ({
  items,
  setItems,
  lastUpdatedAt: null,
  recentChanges: [],
  clearRecentChanges: () => {},
  refresh: () => Promise.resolve('refreshed'),
});
vi.mock('../services', async (orig) => ({
  ...(await orig<typeof import('../services')>()),
  useServicesContext: () => ctxNow.current,
}));

const cat = (id: string, name: string, sortIndex: number): Category => ({ id, name, sortIndex, gridWidth: 4 });
const svc = (id: string, name: string, categoryId: string | null): Service =>
  ({ id, name, categoryId, slug: id, description: '', url: `https://${id}.test`, icon: '', status: 'UNKNOWN', favorite: false, iconLight: false, iconDark: false }) as Service;

// A cold import of a lazy chunk is the slowest single step these tests
// wait on (TileEditModal, CI run 8281). Load it once up front so the first test
// doesn't pay for it inside its findBy budget (src/test/asyncTimeout.ts).
beforeAll(async () => {
  await import('./TileEditModal');
});

beforeEach(() => {
  window.innerWidth = 1920;
  vi.mocked(api.categories).mockResolvedValue([cat('c1', 'Media', 0), cat('c2', 'Tools', 1)]);
  vi.mocked(api.services).mockResolvedValue([
    svc('s1', 'Plex', 'c1'),
    svc('s2', 'Sonarr', 'c1'),
    svc('s3', 'Radarr', 'c1'),
    svc('s4', 'Grafana', 'c2'),
  ]);
  vi.mocked(api.getCollapsedCategories).mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllMocks();
  ctxNow.current = null;
});

const tileNames = () => screen.getAllByTestId('tool-link').map((a) => a.textContent ?? '');
const hasTile = (name: string) => tileNames().some((t) => t.includes(name));

async function removeVia(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(await screen.findByRole('button', { name: `Edit tile: ${name}` }));
  await u.click(await screen.findByRole('button', { name: 'Remove app' }));
  await u.click(screen.getByTestId('tile-remove-yes'));
}

describe('SPEC-remove-tile — removing an app from the grid', () => {
  it('AC-004 — the tile goes before the DELETE settles, one call, then a success toast', async () => {
    let settle!: (ok: boolean) => void;
    vi.mocked(api.deleteService).mockReturnValue(new Promise<boolean>((r) => (settle = r)));
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Sonarr' });
    await removeVia(u, 'Sonarr');

    await waitFor(() => expect(hasTile('Sonarr')).toBe(false));
    expect(screen.queryByTestId('tile-edit-modal')).toBeNull();
    expect(api.deleteService).toHaveBeenCalledTimes(1);
    expect(api.deleteService).toHaveBeenCalledWith('s2');
    settle(true);
    expect(await screen.findByTestId('tile-toast')).toHaveTextContent('Sonarr removed.');
    expect(hasTile('Sonarr')).toBe(false);
  });

  it('AC-006 — focus moves to the next tile\'s pencil in the same box', async () => {
    vi.mocked(api.deleteService).mockResolvedValue(true);
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Sonarr' });
    await removeVia(u, 'Sonarr');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit tile: Radarr' })).toHaveFocus());
  });

  it('AC-006 — the last tile in a box: focus moves to the previous tile\'s pencil', async () => {
    vi.mocked(api.deleteService).mockResolvedValue(true);
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Radarr' });
    await removeVia(u, 'Radarr');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit tile: Sonarr' })).toHaveFocus());
  });

  it('AC-006 — the only tile in a box: focus moves to the box title, never <body>', async () => {
    vi.mocked(api.deleteService).mockResolvedValue(true);
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Grafana' });
    await removeVia(u, 'Grafana');
    const tools = screen
      .getAllByTestId('box-title')
      .find((h) => h.textContent === 'Tools')!;
    await waitFor(() => expect(tools).toHaveFocus());
  });

  it('AC-005 — a failed DELETE puts the tile back in its place, says so, and focuses its pencil', async () => {
    vi.mocked(api.deleteService).mockResolvedValue(false);
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Sonarr' });
    const before = tileNames();
    await removeVia(u, 'Sonarr');

    expect(await screen.findByTestId('tile-toast')).toHaveTextContent(
      "Couldn't remove Sonarr. It's back on the dashboard.",
    );
    await waitFor(() => expect(tileNames()).toEqual(before));
    const media = screen.getAllByTestId('app-grid-box').find((b) => within(b).queryByText('Plex'))!;
    const order = within(media).getAllByTestId('tool-link').map((a) => a.textContent ?? '');
    expect(order.findIndex((t) => t.includes('Sonarr'))).toBe(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit tile: Sonarr' })).toHaveFocus());
  });

  it('OQ-5 — a 404 (removed elsewhere first) counts as removed: no ghost tile comes back', async () => {
    vi.mocked(api.deleteService).mockResolvedValue(true); // deleteService maps 404 to true (api.test.ts)
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Sonarr' });
    await removeVia(u, 'Sonarr');
    expect(await screen.findByTestId('tile-toast')).toHaveTextContent('Sonarr removed.');
    expect(hasTile('Sonarr')).toBe(false);
  });

  it('AC-006 — a rollback never takes focus from what the user moved on to', async () => {
    let settle!: (ok: boolean) => void;
    vi.mocked(api.deleteService).mockReturnValue(new Promise<boolean>((r) => (settle = r)));
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Sonarr' });
    await removeVia(u, 'Sonarr');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit tile: Radarr' })).toHaveFocus());
    // The user moves on: opens Grafana's dialog while the DELETE is pending.
    await u.click(screen.getByRole('button', { name: 'Edit tile: Grafana' }));
    const title = await screen.findByTestId('tile-field-title');
    await waitFor(() => expect(title).toHaveFocus());
    settle(false);
    expect(await screen.findByTestId('tile-toast')).toHaveTextContent("Couldn't remove Sonarr.");
    await waitFor(() => expect(hasTile('Sonarr')).toBe(true));
    expect(title).toHaveFocus();
  });

  it('AC-006 — overlapping removals: a rollback checks where ITS removal left focus', async () => {
    vi.mocked(api.services).mockResolvedValue([
      svc('s1', 'Plex', 'c1'),
      svc('s2', 'Sonarr', 'c1'),
      svc('s3', 'Radarr', 'c1'),
      svc('s4', 'Grafana', 'c2'),
      svc('s5', 'Loki', 'c2'),
    ]);
    let settleSonarr!: (ok: boolean) => void;
    vi.mocked(api.deleteService).mockImplementation((id) =>
      id === 's2' ? new Promise<boolean>((r) => (settleSonarr = r)) : Promise.resolve(true),
    );
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await screen.findByRole('button', { name: 'Edit tile: Sonarr' });
    // Sonarr's DELETE hangs; its removal leaves focus on Radarr.
    await removeVia(u, 'Sonarr');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit tile: Radarr' })).toHaveFocus());
    // A second removal in another box leaves focus on Loki.
    await removeVia(u, 'Grafana');
    expect(await screen.findByTestId('tile-toast')).toHaveTextContent('Grafana removed.');
    const loki = screen.getByRole('button', { name: 'Edit tile: Loki' });
    await waitFor(() => expect(loki).toHaveFocus());
    // Sonarr's DELETE fails. Focus moved on from where Sonarr's removal left it
    // (Radarr), so the rollback leaves it on Loki.
    settleSonarr(false);
    await waitFor(() => expect(hasTile('Sonarr')).toBe(true));
    expect(screen.getByTestId('tile-toast')).toHaveTextContent("Couldn't remove Sonarr.");
    expect(loki).toHaveFocus();
  });

  it('AC-006 — a tile no box draws any more: focus never lands on the Uncategorized title', async () => {
    const initial = [svc('s1', 'Plex', 'c1'), svc('s4', 'Grafana', 'c2'), svc('s9', 'Loose', null)];
    let setList!: React.Dispatch<React.SetStateAction<Service[] | null>>;
    function WithProvider() {
      const [items, setItems] = useState<Service[] | null>(initial);
      setList = setItems;
      ctxNow.current = ctxOf(items, setItems);
      return <AppGrid isAdmin editMode />;
    }
    vi.mocked(api.deleteService).mockResolvedValue(true);
    const u = userEvent.setup();
    render(<WithProvider />);
    await u.click(await screen.findByRole('button', { name: 'Edit tile: Grafana' }));
    await screen.findByRole('button', { name: 'Remove app' });
    // Under the open dialog the shared list moves Grafana to a box that no
    // longer exists, so no box draws it when Remove is pressed.
    act(() => setList((l) => l!.map((s) => (s.id === 's4' ? { ...s, categoryId: 'gone' } : s))));
    expect(hasTile('Grafana')).toBe(false);
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    await u.click(screen.getByTestId('tile-remove-yes'));
    expect(await screen.findByTestId('tile-toast')).toHaveTextContent('Grafana removed.');
    const uncategorized = screen
      .getAllByTestId('box-title')
      .find((h) => h.closest('[data-box-id]')?.getAttribute('data-box-id') === '')!;
    expect(uncategorized).toBeDefined();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(uncategorized).not.toHaveFocus();
    // It lands on a tile's pencil, not on a box header's drag handle or
    // collapse button that comes first in document order, nor on an app link.
    expect(document.activeElement).toHaveAttribute('data-testid', 'tile-edit');
  });

  it('Keep sends nothing and the tile stays', async () => {
    const u = userEvent.setup();
    render(<AppGrid isAdmin editMode />);
    await u.click(await screen.findByRole('button', { name: 'Edit tile: Sonarr' }));
    await u.click(await screen.findByRole('button', { name: 'Remove app' }));
    await u.click(screen.getByTestId('tile-remove-keep'));
    expect(api.deleteService).not.toHaveBeenCalled();
    expect(hasTile('Sonarr')).toBe(true);
  });
});
