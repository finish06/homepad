// #977 round 2 (review 2739) — a failed first /api/services load, seen through
// the whole App: one error state with Retry wherever the health widget is,
// the launcher says so too, and nothing makes the list look loaded.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { me, servicesWithStatus, type User } from '../api';

vi.mock('../grid/AppGrid', () => ({
  default: () => <div data-testid="app-grid-stub" />,
}));
vi.mock('../api', () => ({
  authConfig: vi.fn(() => Promise.resolve({ oidcEnabled: false })),
  systemConfig: vi.fn(() => Promise.resolve({ showUptimeDisplay: true, statusDegradedMs: 1000 })),
  saveSystemSettings: vi.fn(),
  me: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  setThemePref: vi.fn(),
  refreshStatus: vi.fn(),
  categories: vi.fn(() => Promise.resolve([])),
  services: vi.fn(() => Promise.resolve([])),
  servicesWithStatus: vi.fn(() => Promise.resolve({ status: 500, services: [] })),
}));

const user = (role: User['role'], hiddenWidgets: string[]): User => ({
  id: 'u1',
  email: role === 'kid' ? '' : 'lilo@ohana.io',
  role,
  themePref: 'system',
  hiddenWidgets,
});

beforeEach(() => {
  vi.mocked(servicesWithStatus).mockResolvedValue({ status: 500, services: [] });
});
afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('#977 r2-1 — a failed first load always shows ONE error with Retry', () => {
  it.each(['kid', 'member', 'admin'] as const)('a %s with the health widget hidden sees the error in the grid area', async (role) => {
    vi.mocked(me).mockResolvedValue(user(role, ['health']));
    render(<App />);
    const area = await screen.findByTestId('grid-load-error');
    expect(within(area).getByText("Couldn't load services")).toBeInTheDocument();
    const retry = within(area).getByRole('button', { name: 'Retry' });
    expect(retry.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
    expect(screen.queryByTestId('health-headline')).toBeNull();
    expect(screen.queryByText(/No apps yet/)).toBeNull();
  });

  it.each(['kid', 'member', 'admin'] as const)('a %s with the health widget shown sees one error, not two', async (role) => {
    vi.mocked(me).mockResolvedValue(user(role, []));
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services"));
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
    expect(screen.getAllByText("Couldn't load services")).toHaveLength(1);
    expect(screen.queryByTestId('grid-load-error')).toBeNull();
    expect(screen.queryByText(/No apps yet/)).toBeNull();
  });
});
