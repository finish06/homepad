import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import AppGrid from './AppGrid';
import type { Category, Service } from '../api';
import * as api from '../api';

// SPEC-tile-status-history AC-032 and D-11 — whether the status panel's chunk
// is ever imported. In its own file, in this order: the module registry is
// per file, and once any test has imported the chunk a later import never
// reaches the mock factory again. So the kid runs first and must see no
// import at all; then an adult's grid must prefetch it.

const panel = vi.hoisted(() => ({ imported: vi.fn() }));
vi.mock('./StatusPanel', () => {
  panel.imported();
  return { default: () => null };
});

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  saveCategoryWidth: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  setFavorite: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  getCollapsedCategories: vi.fn(),
  setCollapsedCategories: vi.fn(),
}));

const svc = (id: string, name: string): Service => ({
  id,
  name,
  categoryId: 'c1',
  slug: id,
  description: '',
  url: `https://${id}.test`,
  icon: '',
  status: 'DOWN',
  favorite: false,
  iconLight: false,
  iconDark: false,
  gatus_key: id,
  uptimeChecks: [{ success: false, timestamp: '2026-12-05T13:39:02Z' }],
});
const cat: Category = { id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 8 };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(api.categories).mockResolvedValue([cat]);
  vi.mocked(api.services).mockResolvedValue([svc('sonarr', 'Sonarr')]);
  vi.mocked(api.getCollapsedCategories).mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the status panel chunk', () => {
  it('a kid: no status button, the inert mark, and the chunk is never imported (AC-032)', async () => {
    render(<AppGrid isAdmin={false} isKid density="large" />);
    await screen.findAllByTestId('tool-link');
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    const wrap = screen.getByRole('link', { name: 'Sonarr' }).closest('.app-grid-tool-wrap') as HTMLElement;
    expect(within(wrap).queryByRole('button', { name: /^Status for / })).toBeNull();
    const mark = within(wrap).getByTestId('tile-status');
    expect(mark.tagName).toBe('SPAN');
    expect(mark).toHaveAttribute('role', 'img');
    expect(panel.imported).not.toHaveBeenCalled();
  });

  it('an adult: prefetched once the grid has painted and the browser is idle (D-11)', async () => {
    render(<AppGrid isAdmin={false} density="compact" />);
    await screen.findAllByTestId('tool-link');
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    await waitFor(() => expect(panel.imported).toHaveBeenCalledTimes(1));
  });
});
