// #977 round 2 (review 2739) — a failed first /api/services load, seen through
// the whole App: one error state with Retry wherever the health widget is,
// the launcher says so too, and nothing makes the list look loaded.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { me, servicesWithStatus, type Service, type User } from '../api';

vi.mock('../grid/AppGrid', () => ({
  default: () => <div data-testid="app-grid-stub" />,
}));
const ADDED = {
  id: 'new1',
  slug: 'new1',
  name: 'Newly Added',
  description: '',
  url: 'https://new1.test',
  icon: '',
  status: 'UNKNOWN' as const,
  favorite: false,
  iconLight: false,
  iconDark: false,
};
// The Library and the custom-app form as stubs: each adds ADDED the way the
// real one does, through the callback App hands it.
vi.mock('../library/LibraryBrowse', () => ({
  default: (p: { onAdded: (s: typeof ADDED) => void; loadState?: string }) => (
    <div data-testid="library-stub" data-load-failed={p.loadState === 'error' ? 'true' : 'false'}>
      <button type="button" onClick={() => p.onAdded(ADDED)}>
        stub add
      </button>
    </div>
  ),
}));
vi.mock('../library/ServiceForm', () => ({
  default: (p: { onSaved: (s: typeof ADDED, mode: 'add') => void }) => (
    <button type="button" onClick={() => p.onSaved(ADDED, 'add')}>
      stub save
    </button>
  ),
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
  // jsdom has no scrollIntoView; the launcher scrolls its selected row.
  Element.prototype.scrollIntoView = vi.fn();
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
    expect(screen.queryByTestId('app-grid-stub')).toBeNull();
  });

  it.each(['kid', 'member', 'admin'] as const)('a %s with the health widget shown sees one error, not two', async (role) => {
    vi.mocked(me).mockResolvedValue(user(role, []));
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services"));
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
    expect(screen.getAllByText("Couldn't load services")).toHaveLength(1);
    expect(screen.queryByTestId('grid-load-error')).toBeNull();
    expect(screen.queryByText(/No apps yet/)).toBeNull();
    expect(screen.queryByTestId('app-grid-stub')).toBeNull();
  });
});

describe('#977 r2-2 — the Ctrl-K launcher after a failed first load', () => {
  it('says "Couldn\'t load apps" with a Retry, not "Loading apps…" forever', async () => {
    vi.mocked(me).mockResolvedValue(user('member', ['health']));
    const u = userEvent.setup();
    render(<App />);
    await screen.findByTestId('grid-load-error');
    await u.keyboard('/');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Loading apps…')).toBeNull();
    const line = within(dialog).getByTestId('launcher-load-error');
    expect(line).toHaveTextContent("Couldn't load apps");
    const calls = vi.mocked(servicesWithStatus).mock.calls.length;
    vi.mocked(servicesWithStatus).mockResolvedValue({
      status: 200,
      services: [
        {
          id: 'a',
          slug: 'a',
          name: 'Alpha',
          description: '',
          url: 'https://a.test',
          icon: '',
          status: 'UP',
          favorite: false,
          iconLight: false,
          iconDark: false,
        },
      ],
    });
    await u.click(within(line).getByRole('button', { name: 'Retry' }));
    expect(vi.mocked(servicesWithStatus).mock.calls.length).toBe(calls + 1);
    await waitFor(() => expect(within(dialog).queryByTestId('launcher-load-error')).toBeNull());
    expect(within(dialog).getByText('Alpha')).toBeInTheDocument();
  });
});

describe('#977 r2-3 — adding an app while the first load has failed', () => {
  async function failedAdmin() {
    vi.mocked(me).mockResolvedValue(user('admin', []));
    const u = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services"));
    return u;
  }
  async function gear(u: ReturnType<typeof userEvent.setup>, item: string) {
    await u.click(await screen.findByTestId('settings-gear'));
    await u.click(within(await screen.findByTestId('gear-menu')).getByTestId(item));
  }
  function stillFailed() {
    expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services");
    expect(screen.queryByText('All systems operational')).toBeNull();
    expect(screen.queryByText(/1 service/)).toBeNull();
    expect(screen.queryByTestId('app-grid-stub')).toBeNull();
    expect(screen.queryByTestId('status-last-updated')).toBeNull();
  }

  it('from the Library: the failure stays shown and the catalog is reloaded, not replaced', async () => {
    const u = await failedAdmin();
    await gear(u, 'gear-add-apps');
    const lib = await screen.findByTestId('library-stub');
    expect(lib).toHaveAttribute('data-load-failed', 'true');
    const calls = vi.mocked(servicesWithStatus).mock.calls.length;
    await u.click(within(lib).getByRole('button', { name: 'stub add' }));
    await waitFor(() => expect(vi.mocked(servicesWithStatus).mock.calls.length).toBe(calls + 1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled());
    stillFailed();
  });

  it('from the custom-app form: the failure stays shown and the catalog is reloaded, not replaced', async () => {
    const u = await failedAdmin();
    await gear(u, 'gear-add-custom-app');
    const calls = vi.mocked(servicesWithStatus).mock.calls.length;
    await u.click(await screen.findByRole('button', { name: 'stub save' }));
    await waitFor(() => expect(vi.mocked(servicesWithStatus).mock.calls.length).toBe(calls + 1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled());
    stillFailed();
  });
});

describe('#977 r3-4 — the launcher\'s Retry is the shared one', () => {
  async function openFailedLauncher() {
    vi.mocked(me).mockResolvedValue(user('member', ['health']));
    const u = userEvent.setup();
    render(<App />);
    await screen.findByTestId('grid-load-error');
    await u.keyboard('/');
    const dialog = await screen.findByRole('dialog');
    return { u, line: within(dialog).getByTestId('launcher-load-error') };
  }

  it('a launcher Retry that fails again announces "Still couldn\'t load services"', async () => {
    const { u, line } = await openFailedLauncher();
    const live = within(line).getByTestId('load-retry-live');
    expect(live).toHaveAttribute('aria-live', 'polite');
    await u.click(within(line).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(live).toHaveTextContent(/^Still couldn't load services\. Last tried at /));
    expect(within(line).getByRole('button', { name: 'Retry' }).className).toMatch(/(^|\s)min-h-11(\s|$)/);
  });

  it('a launcher Retry whose reload rejects is caught and announced, not an unhandled rejection', async () => {
    const { u, line } = await openFailedLauncher();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      vi.mocked(servicesWithStatus).mockRejectedValueOnce(new TypeError('offline'));
      await u.click(within(line).getByRole('button', { name: 'Retry' }));
      await waitFor(() =>
        expect(within(line).getByTestId('load-retry-live')).toHaveTextContent(/^Still couldn't load services/),
      );
      await new Promise((r) => setTimeout(r, 0));
      expect(unhandled).not.toHaveBeenCalled();
      expect(within(line).getByRole('button', { name: 'Retry' })).toBeEnabled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('#977 r3-5 — adds while the list is not loaded share one reload', () => {
  it('three adds from the Library while the first load has failed send one GET; the list lands once', async () => {
    vi.mocked(me).mockResolvedValue(user('admin', []));
    const u = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services"));
    await u.click(await screen.findByTestId('settings-gear'));
    await u.click(within(await screen.findByTestId('gear-menu')).getByTestId('gear-add-apps'));
    const lib = await screen.findByTestId('library-stub');
    const calls = vi.mocked(servicesWithStatus).mock.calls.length;
    let release: (a: { status: number; services: Service[] }) => void = () => {};
    vi.mocked(servicesWithStatus).mockImplementation(
      () => new Promise((resolve) => (release = resolve)),
    );
    await u.click(within(lib).getByRole('button', { name: 'stub add' }));
    await u.click(within(lib).getByRole('button', { name: 'stub add' }));
    await u.click(within(lib).getByRole('button', { name: 'stub add' }));
    expect(vi.mocked(servicesWithStatus).mock.calls.length).toBe(calls + 1);
    const alpha = { ...ADDED, id: 'a', slug: 'a', name: 'Alpha', url: 'https://a.test', status: 'UP' as const };
    release({ status: 200, services: [alpha, ADDED] });
    await waitFor(() => expect(screen.getByTestId('health-subline')).toHaveTextContent(/^2 services/));
    expect(vi.mocked(servicesWithStatus).mock.calls.length).toBe(calls + 1);
  });
});
