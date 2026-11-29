// SPEC-health-triage §4.4 — "Show only these" in the grid: only down and
// slow tiles, boxes open with no chevron, no Recently opened or add buttons,
// nothing saved, and no skeleton shape written (TC-010, AC-013).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import AppGrid from './AppGrid';
import * as api from '../api';
import { RECENT_KEY } from '../lib/recentlyOpened';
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
  vi.mocked(api.services).mockResolvedValue(svcs);
  // Tools is folded: a filtered view draws boxes open anyway.
  vi.mocked(api.getCollapsedCategories).mockResolvedValue(['c3']);
  vi.mocked(api.setCollapsedCategories).mockResolvedValue(true);
  localStorage.setItem(RECENT_KEY, JSON.stringify(['plex']));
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
  Array.from(document.querySelectorAll('[data-testid="app-grid"] .app-grid-tool-wrap')).map((el) => (el as HTMLElement).dataset.serviceId);
const boxTitles = () => screen.getAllByTestId('box-title').map((h) => h.textContent);

describe('filter on (AC-011, AC-012, TC-010)', () => {
  it('only isDown tiles; boxes without any gone; boxes open with no chevron; no Recently opened, no add buttons', async () => {
    renderGrid({ attentionOnly: true });
    await screen.findByTestId('app-grid');
    expect(tileIds().sort()).toEqual(['immich', 'loose', 'sonarr']);
    expect(boxTitles()).toEqual(['Media', 'Tools', 'Uncategorized']);
    expect(screen.queryAllByTestId('box-chevron')).toEqual([]);
    expect(screen.queryByTestId('recently-opened-row')).toBeNull();
    expect(screen.queryByTestId('add-box')).toBeNull();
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
    await waitFor(() => expect(localStorage.getItem(SHAPE_KEY)).not.toBeNull(), { timeout: 3000 });
    // Media, Games, Tools, Empty and Uncategorized: the full grid, with the
    // saved fold back on Tools.
    const shape = JSON.parse(localStorage.getItem(SHAPE_KEY)!);
    expect(shape.boxes).toHaveLength(5);
    expect(shape.boxes.map((b: { collapsed: boolean }) => b.collapsed)).toEqual([false, false, true, false, false]);
  });
});
