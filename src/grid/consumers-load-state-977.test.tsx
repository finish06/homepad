// #977 r2-3 — every services consumer reads the provider's ONE load state, so
// a failed first load (items null, status 'error') is never read as loading.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import AppHeader from '../app/AppHeader';
import StatusBar from '../app/StatusBar';
import ServicesLoadError from '../app/ServicesLoadError';
import userEvent from '@testing-library/user-event';
import { LauncherProvider } from '../launcher/launcher';
import { ThemeProvider } from '../theme/theme';
import { useServicesContext } from '../services';

vi.mock('../services', () => ({ useServicesContext: vi.fn() }));
vi.mock('../api', () => ({
  categories: vi.fn(() => Promise.resolve([])),
  services: vi.fn(() => Promise.resolve([])),
  saveTilesAcross: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  deleteService: vi.fn(),
  setFavorite: vi.fn(),
  setLayout: vi.fn(),
  getCollapsedCategories: vi.fn(() => Promise.resolve([])),
  setCollapsedCategories: vi.fn(),
}));

function failed(extra: Record<string, unknown> = {}) {
  vi.mocked(useServicesContext).mockReturnValue({
    items: null,
    setItems: vi.fn(),
    lastUpdatedAt: null,
    recentChanges: [],
    clearRecentChanges: vi.fn(),
    refresh: vi.fn(),
    reload: vi.fn(),
    status: 'error',
    ...extra,
  } as unknown as ReturnType<typeof useServicesContext>);
}

afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

// #977 r3-6 (review 2745) — AppGrid's own failed-load branch was unreachable
// (App shows the error instead of mounting the grid) and is gone; that App
// never mounts the grid after a failed first load is asserted in
// src/app/App.first-load-error-977-r2.test.tsx (r2-1, r2-3).

describe('#977 r2-3 — the header freshness stamp after a failed first load', () => {
  it('shows no time while the load state is error', async () => {
    // Even a stray lastUpdatedAt must not make a failed load look fresh.
    failed({ lastUpdatedAt: Date.now() });
    render(
      <ThemeProvider userPref="light">
        <LauncherProvider>
          <AppHeader
            user={{ id: 'a1', email: 'a@example.test', role: 'admin', themePref: 'light' }}
            onOpenAdminSettings={() => {}}
            onOpenMySettings={() => {}}
            onLogout={() => {}}
            alertCount={0}
            onAlertClick={() => {}}
          />
        </LauncherProvider>
      </ThemeProvider>,
    );
    await screen.findByRole('banner');
    expect(screen.queryByTestId('status-last-updated')).toBeNull();
    expect(screen.queryByText(/Updated/)).toBeNull();
  });
});

describe('#977 r2-4 — Retry only when there is a reload to run', () => {
  it('the grid-area error and the panel show no Retry without reload', () => {
    failed({ reload: undefined });
    render(
      <>
        <ServicesLoadError />
        <StatusBar />
      </>,
    );
    expect(screen.getAllByText("Couldn't load services")).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('the grid-area error announces a failed Retry', async () => {
    failed({ reload: vi.fn(() => Promise.resolve(false)) });
    const u = userEvent.setup();
    render(<ServicesLoadError />);
    await u.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(screen.getByTestId('load-retry-live')).toHaveTextContent(/^Still couldn't load services\. Last tried at \d{1,2}:\d{2}/),
    );
  });
});
