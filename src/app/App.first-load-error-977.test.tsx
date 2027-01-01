// #977 — while the first /api/services load has failed, the grid shows
// nothing: no "No apps yet" copy for anyone, and no grid pretending to load.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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

const user = (role: User['role']): User => ({ id: 'u1', email: role === 'kid' ? '' : 'lilo@ohana.io', role, themePref: 'system' });

beforeEach(() => {
  vi.mocked(servicesWithStatus).mockResolvedValue({ status: 500, services: [] });
});
afterEach(() => vi.clearAllMocks());

describe('#977 — a first-load 500 shows no empty copy in the grid', () => {
  it.each(['member', 'admin', 'kid'] as const)('a %s sees no "No apps yet" and no grid', async (role) => {
    vi.mocked(me).mockResolvedValue(user(role));
    render(<App />);
    await waitFor(() => expect(servicesWithStatus).toHaveBeenCalled());
    // The header is up, so Home rendered and the load has settled.
    await waitFor(() => expect(screen.getByRole('banner')).toBeInTheDocument());
    await Promise.resolve();
    expect(screen.queryByTestId('member-empty')).toBeNull();
    expect(screen.queryByTestId('admin-empty')).toBeNull();
    expect(screen.queryByTestId('kid-empty')).toBeNull();
    expect(screen.queryByText(/No apps yet/)).toBeNull();
    expect(screen.queryByTestId('app-grid-stub')).toBeNull();
  });

  it('a 200 with no services still shows the member-empty copy exactly', async () => {
    vi.mocked(me).mockResolvedValue(user('member'));
    vi.mocked(servicesWithStatus).mockResolvedValue({ status: 200, services: [] });
    render(<App />);
    expect(await screen.findByTestId('member-empty')).toHaveTextContent(/^No apps yet\. Ask an admin to add some\.$/);
    expect(screen.getByTestId('app-grid-stub')).toBeInTheDocument();
  });
});
