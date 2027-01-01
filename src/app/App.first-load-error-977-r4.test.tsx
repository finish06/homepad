// #977 round 4 (review 2751) — an app the user just added is never lost to a
// baseline reload that started before the add, and every way to reload the
// list during one failure (the panel's Retry, Ctrl-K's Retry, an add) shares
// ONE baseline GET. Seen through the whole App.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { me, servicesWithStatus, type Service, type User } from '../api';

vi.mock('../grid/AppGrid', () => ({
  default: () => <div data-testid="app-grid-stub" />,
}));
const ADDED: Service = {
  id: 'new1',
  slug: 'new1',
  name: 'Newly Added',
  description: '',
  url: 'https://new1.test',
  icon: '',
  status: 'UNKNOWN',
  favorite: false,
  iconLight: false,
  iconDark: false,
};
const ALPHA: Service = { ...ADDED, id: 'a', slug: 'a', name: 'Alpha', url: 'https://a.test', status: 'UP' };
vi.mock('../library/LibraryBrowse', () => ({
  default: (p: { onAdded: (s: Service) => void }) => (
    <div data-testid="library-stub">
      <button type="button" onClick={() => p.onAdded(ADDED)}>
        stub add
      </button>
    </div>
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
  servicesWithStatus: vi.fn(),
}));

type Answer = { status: number; services: Service[] };
// Every GET /api/services waits here until the test answers it.
let pending: Array<(a: Answer) => void>;
const gets = () => vi.mocked(servicesWithStatus).mock.calls.length;

async function answer(i: number, a: Answer) {
  await act(async () => {
    pending[i](a);
    await new Promise((r) => setTimeout(r, 0));
  });
}

const admin: User = { id: 'u1', email: 'lilo@ohana.io', role: 'admin', themePref: 'system', hiddenWidgets: [] };

async function openLibrary(u: ReturnType<typeof userEvent.setup>) {
  await u.click(await screen.findByTestId('settings-gear'));
  await u.click(within(await screen.findByTestId('gear-menu')).getByTestId('gear-add-apps'));
  return screen.findByTestId('library-stub');
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  pending = [];
  vi.mocked(servicesWithStatus).mockImplementation(() => new Promise<Answer>((resolve) => pending.push(resolve)));
  vi.mocked(me).mockResolvedValue(admin);
});
afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('#977 r4-1 — an added app survives a baseline that started before the add', () => {
  it('(a) added while the first load is still out: that load lands without it, the app is still shown', async () => {
    const u = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(gets()).toBe(1)); // the initial load, sent before the app existed
    const lib = await openLibrary(u);
    await u.click(within(lib).getByRole('button', { name: 'stub add' }));
    // Any reload the add sent fails; the older initial load then succeeds.
    for (let i = 1; i < pending.length; i++) await answer(i, { status: 500, services: [] });
    await answer(0, { status: 200, services: [ALPHA] });
    // Whatever is sent after that is answered with what the server holds.
    for (let i = 1; i < pending.length; i++) await answer(i, { status: 200, services: [ALPHA, ADDED] });
    await waitFor(() => expect(screen.getByTestId('health-subline')).toHaveTextContent(/^2 services/));
  });

  it('one failure: the panel\'s Retry, Ctrl-K\'s Retry and an add send ONE baseline GET', async () => {
    const u = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(gets()).toBe(1));
    await answer(0, { status: 500, services: [] });
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services"));
    const before = gets();
    await u.click(screen.getByRole('button', { name: 'Retry' })); // the panel
    expect(gets()).toBe(before + 1);
    const lib = await openLibrary(u);
    await u.click(within(lib).getByRole('button', { name: 'stub add' }));
    await u.keyboard('/');
    const dialog = await screen.findByRole('dialog');
    await u.click(within(within(dialog).getByTestId('launcher-load-error')).getByRole('button', { name: 'Retry' }));
    expect(gets()).toBe(before + 1);
    // The one GET was sent before the add: the list it brings lacks the app.
    await answer(pending.length - 1, { status: 200, services: [ALPHA] });
    await u.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByTestId('health-subline')).toHaveTextContent(/^2 services/));
    expect(gets()).toBe(before + 1);
  });
});
