import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppHeader from '../app/AppHeader';
import { LauncherProvider } from './launcher';
import { ThemeProvider } from '../theme/theme';
import type { User } from '../api';
import { ACTIONS, EXTRA_ACTION_IDS, REFRESH_WORDS, actionLabel, actionScope, actionsFor, type AppActions, type Role } from './actions';

// SPEC-command-palette-actions D-1, D-2, D-13, AC-009–AC-014 — the one list of
// actions, who sees each, and that the palette never offers more than that
// role's menus (except the named extras).

function ctx(over: Partial<AppActions> = {}): AppActions {
  return {
    role: 'admin',
    themePref: 'light',
    editMode: false,
    attentionAvailable: true,
    setTheme: vi.fn(async () => true),
    logout: vi.fn(),
    toggleArrange: vi.fn(),
    goToDashboard: vi.fn(),
    openMySettings: vi.fn(),
    refresh: vi.fn(async () => 'refreshed' as const),
    openAlerts: vi.fn(),
    openChangelog: vi.fn(),
    showAttention: vi.fn(),
    openLibrary: vi.fn(),
    openCustomApp: vi.fn(),
    openAdminSettings: vi.fn(),
    openAccounts: vi.fn(),
    ...over,
  };
}

const labels = (role: Role, over: Partial<AppActions> = {}) => {
  const c = ctx({ role, ...over });
  return actionsFor(c).map((a) => actionLabel(a, c));
};

const ADMIN_ONLY = ['Add apps', 'Add custom app', 'Admin settings', 'Accounts'];

afterEach(() => vi.restoreAllMocks());

describe('role filter (AC-009, AC-010, D-13)', () => {
  it('an admin gets 15 actions, in the menu order', () => {
    expect(labels('admin')).toEqual([
      'Theme: System',
      'Theme: Light',
      'Theme: Dark',
      'Arrange apps',
      'Go to my dashboard',
      'My settings',
      'Refresh status',
      'Alert history',
      "What's new",
      'Show only apps that need attention',
      'Add apps',
      'Add custom app',
      'Admin settings',
      'Accounts',
      'Log out',
    ]);
  });

  it('a member gets 11, and no admin action', () => {
    const member = labels('member');
    expect(member).toHaveLength(11);
    for (const l of ADMIN_ONLY) expect(member).not.toContain(l);
  });

  it('a kid gets exactly Theme ×3 and Log out', () => {
    expect(labels('kid')).toEqual(['Theme: System', 'Theme: Light', 'Theme: Dark', 'Log out']);
  });

  it('no admin id ever reaches a member or a kid', () => {
    const adminIds = ACTIONS.filter((a) => a.scope === 'Admin').map((a) => a.id);
    expect(adminIds).toHaveLength(4);
    for (const role of ['member', 'kid'] as const) {
      const ids = actionsFor(ctx({ role })).map((a) => a.id);
      for (const id of adminIds) expect(ids).not.toContain(id);
    }
  });

  it('an unknown role gets the kid list, never more', () => {
    const ids = actionsFor(ctx({ role: 'guest' as Role })).map((a) => a.id);
    expect(ids).toEqual(['theme.system', 'theme.light', 'theme.dark', 'logout']);
  });
});

describe('availability (§8)', () => {
  it('"Show only apps that need attention" only while something needs it', () => {
    expect(labels('member', { attentionAvailable: false })).not.toContain('Show only apps that need attention');
  });

  it('while arranging: "Done arranging" replaces "Arrange apps" and attention is hidden', () => {
    const l = labels('admin', { editMode: true });
    expect(l).toContain('Done arranging');
    expect(l).not.toContain('Arrange apps');
    expect(l).not.toContain('Show only apps that need attention');
  });
});

describe('scope words (AC-012)', () => {
  it('"Admin" for admin actions, "Current" for the current theme, nothing otherwise', () => {
    const c = ctx({ themePref: 'dark' });
    const scope = (id: string) => actionScope(ACTIONS.find((a) => a.id === id)!, c);
    expect(scope('admin.accounts')).toBe('Admin');
    expect(scope('theme.dark')).toBe('Current');
    expect(scope('theme.light')).toBeNull();
    expect(scope('logout')).toBeNull();
  });
});

describe('running an action', () => {
  const run = async (id: string, c: AppActions) => ACTIONS.find((a) => a.id === id)!.run(c);

  it('each one calls its callback', async () => {
    const c = ctx();
    await run('arrange', c);
    await run('dashboard', c);
    await run('settings.mine', c);
    await run('alerts', c);
    await run('changelog', c);
    await run('attention', c);
    await run('apps.add', c);
    await run('apps.custom', c);
    await run('admin.settings', c);
    await run('admin.accounts', c);
    await run('logout', c);
    for (const fn of [
      c.toggleArrange,
      c.goToDashboard,
      c.openMySettings,
      c.openAlerts,
      c.openChangelog,
      c.showAttention,
      c.openLibrary,
      c.openCustomApp,
      c.openAdminSettings,
      c.openAccounts,
      c.logout,
    ]) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('a theme sets the pref; the current one does nothing', async () => {
    const c = ctx({ themePref: 'light' });
    await run('theme.dark', c);
    expect(c.setTheme).toHaveBeenCalledWith('dark');
    await run('theme.light', c);
    expect(c.setTheme).toHaveBeenCalledTimes(1);
  });

  it('a theme that fails to save says so (the rollback is the theme’s own)', async () => {
    const c = ctx({ setTheme: vi.fn(async () => false) });
    expect(await run('theme.dark', c)).toBe('Couldn’t save the theme.');
    const thrown = ctx({ setTheme: vi.fn(async () => Promise.reject(new Error('offline'))) });
    expect(await run('theme.dark', thrown)).toBe('Couldn’t save the theme.');
  });

  // TC-010 — the outcome in the Health card's words.
  it('refresh status outcome', async () => {
    for (const outcome of ['refreshed', 'unreachable', 'still-stale'] as const) {
      const c = ctx({ refresh: vi.fn(async () => outcome) });
      expect(await run('status.refresh', c)).toBe(REFRESH_WORDS[outcome]);
    }
    expect(REFRESH_WORDS.unreachable).toBe('Could not reach the status source — still showing the last confirmed state.');
    expect(REFRESH_WORDS['still-stale']).toBe('Re-checked, but the status source has nothing newer yet.');
    const c = ctx({ refresh: vi.fn(async () => Promise.reject(new Error('x'))) });
    expect(await run('status.refresh', c)).toBe(REFRESH_WORDS.unreachable);
  });
});

// AC-014 / D-1 — the parity test: every action the palette offers a role is an
// item that role's menus show, except the named extras. SPEC-header-menus-clarity
// D-5 made "Go to my dashboard" the fifth: the account menu dropped it, Ctrl-K
// keeps it (AC-010).
describe('menu parity (AC-014)', () => {
  const USERS: Record<'admin' | 'member' | 'kid', User> = {
    admin: { id: 'a1', email: 'admin@example.test', role: 'admin', themePref: 'light' },
    member: { id: 'm1', email: 'member@example.test', role: 'member', themePref: 'light' },
    kid: { id: 'k1', email: '', role: 'kid', themePref: 'light', name: 'Maya', displayName: 'Maya', avatarColor: 'teal' },
  };

  it('names exactly five extras', () => {
    expect([...EXTRA_ACTION_IDS].sort()).toEqual(['alerts', 'attention', 'changelog', 'dashboard', 'status.refresh']);
    for (const a of ACTIONS) {
      if (EXTRA_ACTION_IDS.includes(a.id)) expect(a.menuTestId, a.id).toBeUndefined();
      else expect(a.menuTestId, a.id).toBeTruthy();
    }
  });

  for (const role of ['admin', 'member', 'kid'] as const) {
    it(`every ${role} action is in the ${role}'s menus`, async () => {
      const user = userEvent.setup();
      render(
        <ThemeProvider userPref="light">
          <LauncherProvider>
            <AppHeader
              user={USERS[role]}
              onOpenAdminSettings={() => {}}
              onOpenMySettings={() => {}}
              onOpenAccounts={() => {}}
              onLogout={() => {}}
              alertCount={0}
              onAlertClick={() => {}}
            />
          </LauncherProvider>
        </ThemeProvider>,
      );
      const seen = new Set<string>();
      const collect = (root: HTMLElement) =>
        root.querySelectorAll('[data-testid]').forEach((el) => seen.add(el.getAttribute('data-testid')!));
      if (role !== 'kid') {
        await user.click(await screen.findByTestId('settings-gear'));
        collect(await screen.findByTestId('gear-menu'));
        await user.keyboard('{Escape}');
      }
      await user.click(await screen.findByTestId('user-menu-trigger'));
      collect(await screen.findByTestId('user-menu'));

      const offered = actionsFor(ctx({ role })).filter((a) => !EXTRA_ACTION_IDS.includes(a.id));
      expect(offered.length).toBeGreaterThan(0);
      for (const a of offered) expect(seen, `${role}: ${a.id} → ${a.menuTestId}`).toContain(a.menuTestId);
    });
  }
});
