import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import UserMenu from './UserMenu';
import { ThemeProvider } from '../theme/theme';
import type { User } from '../api';

expect.extend(toHaveNoViolations);

const ADMIN: User = { id: 'a1', email: 'caleb@ohana.io', role: 'admin', themePref: 'system' };
const USER: User = { id: 'u1', email: 'nani@ohana.io', role: 'member', themePref: 'system' };

function renderMenu(
  user: User,
  opts: { dark?: boolean; onOpenAdminSettings?: () => void; onOpenMySettings?: () => void } = {},
) {
  return render(
    <ThemeProvider userPref={opts.dark ? 'dark' : 'light'}>
      <UserMenu
        user={user}
        onOpenAdminSettings={opts.onOpenAdminSettings ?? vi.fn()}
        onOpenMySettings={opts.onOpenMySettings ?? vi.fn()}
        onLogout={vi.fn()}
      />
    </ThemeProvider>,
  );
}

async function open() {
  await userEvent.click(screen.getByTestId('user-menu-trigger'));
  await screen.findByTestId('user-menu');
}

// SPEC-design-system-v2-migration R3 — the registry menu (Base UI) moves focus
// to the first item when it is opened from the keyboard (Enter on the
// trigger), and to the menu itself when it is opened with a pointer, as the
// ARIA menu-button pattern allows. The arrow-key tests open it the keyboard way.
async function openByKeyboard(user: ReturnType<typeof userEvent.setup>) {
  screen.getByTestId('user-menu-trigger').focus();
  await user.keyboard('{Enter}');
  await screen.findByTestId('user-menu');
}

// `a` precedes `b` in document order.
function precedes(a: HTMLElement, b: HTMLElement) {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

afterEach(() => {
  vi.clearAllMocks();
  document.documentElement.classList.remove('dark');
});

// SPEC-header-menus-clarity D-5 (AC-007) — the avatar menu holds you and the
// household, nothing about the dashboard: no "My Dashboard" heading, no "Go to
// my dashboard" (Ctrl-K keeps it), and the member's shared-catalog note moved
// to the pencil's edit menu (gear-menu-note, header-menus-clarity.test.tsx).
// This replaces the v12 A1/A4/A6/A7, v18 A1/A10, #96 and v19 #265 cases that
// asserted the heading, the item and the note here.
describe('SPEC-header-menus-clarity AC-007 — nothing about the dashboard', () => {
  for (const [role, u] of [
    ['admin', ADMIN],
    ['member', USER],
  ] as const) {
    it(`${role}: no Go to my dashboard, no My Dashboard label, no note`, async () => {
      renderMenu(u);
      await open();
      const menu = screen.getByTestId('user-menu');
      for (const id of ['menu-go-dashboard', 'menu-my-dashboard-section', 'menu-dashboard-note']) {
        expect(screen.queryByTestId(id), id).not.toBeInTheDocument();
      }
      expect(menu).not.toHaveTextContent(/go to my dashboard/i);
      expect(menu).not.toHaveTextContent(/my dashboard/i);
      expect(menu).not.toHaveTextContent(/shared homelab catalog/i);
      expect(screen.queryByTestId('menu-edit')).not.toBeInTheDocument();
    });
  }
});

// SPEC-header-menus-clarity AC-008 — in order: identity; Appearance; My
// settings (personal); for admins, the shield "Administration" with Admin
// settings and Accounts; Log out.
describe('SPEC-header-menus-clarity AC-008 — avatar menu order', () => {
  // The menu's landmarks in document order: identity, the Appearance label,
  // each menuitem (not the theme's radios), the Administration label.
  function landmarks() {
    const menu = screen.getByTestId('user-menu');
    const els = [
      screen.getByTestId('user-menu-email'),
      within(menu).getByText('Appearance'),
      ...within(menu).getAllByRole('menuitem'),
      ...within(menu).queryAllByTestId('menu-administration-section'),
    ].sort((x, y) => (precedes(x, y) ? -1 : 1));
    return els.map((el) => {
      const id = el.getAttribute('data-testid');
      if (id === 'user-menu-email') return 'identity';
      if (id === 'menu-administration-section') return 'Administration';
      return id ?? el.textContent;
    });
  }

  it('admin: identity, Appearance, My settings, Administration (Admin settings, Accounts), Log out', async () => {
    render(
      <ThemeProvider userPref="light">
        <UserMenu
          user={ADMIN}
          onOpenAdminSettings={vi.fn()}
          onOpenMySettings={vi.fn()}
          onOpenAccounts={vi.fn()}
          onLogout={vi.fn()}
        />
      </ThemeProvider>,
    );
    await open();
    expect(landmarks()).toEqual([
      'identity',
      'Appearance',
      'menu-my-settings',
      'Administration',
      'menu-admin-settings',
      'menu-accounts',
      'menu-logout',
    ]);
  });

  it('member: identity, Appearance, My settings, Log out', async () => {
    renderMenu(USER);
    await open();
    expect(landmarks()).toEqual(['identity', 'Appearance', 'menu-my-settings', 'menu-logout']);
  });

  it('My settings keeps its "personal" word and its sliders icon', async () => {
    renderMenu(USER);
    await open();
    const item = screen.getByTestId('menu-my-settings');
    expect(within(item).getByText(/personal/i)).toBeInTheDocument();
    expect(item.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});

// v18 §4.3 (was v12 A2) — admins get an "Administration" section label (shield +
// amber) above "Admin settings". My settings, the personal item, sits before
// it — never inside the admin section.
describe('v18 A2 — Administration section (admin)', () => {
  it('renders the Administration label (amber) above Admin settings, after My settings', async () => {
    renderMenu(ADMIN);
    await open();
    const admin = screen.getByTestId('menu-administration-section');
    expect(admin).toBeInTheDocument();
    expect(admin).toHaveTextContent(/administration/i);
    expect(admin).toHaveClass('text-warning-text');

    const mine = screen.getByTestId('menu-my-settings');
    const settings = screen.getByTestId('menu-admin-settings');
    expect(precedes(mine, admin)).toBe(true);
    expect(precedes(admin, settings)).toBe(true);
  });
});

// v18 §4.3 (was v12 A3) — per-item scope words: "personal" on My settings
// (it was on Go to my dashboard, which SPEC-header-menus-clarity removed),
// "global" on Admin settings, in both light and dark.
describe('v18 A3 — scope tags on menu items', () => {
  it('tags My settings "personal" and Admin settings "global" (light)', async () => {
    renderMenu(ADMIN);
    await open();
    expect(within(screen.getByTestId('menu-my-settings')).getByText(/personal/i)).toBeInTheDocument();
    expect(within(screen.getByTestId('menu-admin-settings')).getByText(/global/i)).toBeInTheDocument();
  });

  it('renders both scope tags in dark mode', async () => {
    renderMenu(ADMIN, { dark: true });
    await open();
    expect(within(screen.getByTestId('menu-my-settings')).getByText(/personal/i)).toBeInTheDocument();
    expect(within(screen.getByTestId('menu-admin-settings')).getByText(/global/i)).toBeInTheDocument();
  });
});

// v12 §6 A5 — non-admins get no Administration section and no Edit dashboard.
describe('v12 A5 — non-admin sees no admin section', () => {
  it('A5 — shows no Administration section and no Edit dashboard', async () => {
    renderMenu(USER);
    await open();
    expect(screen.queryByTestId('menu-administration-section')).not.toBeInTheDocument();
    expect(screen.queryByTestId('menu-edit')).not.toBeInTheDocument();
  });
});

// v12 §6 A11 — the restructured admin menu carries no axe violations.
// `aria-required-children` stays disabled (pre-existing menu concern: the
// ThemeControl role="group" of plain buttons inside role="menu" predates v12
// and is outside this change set).
describe('v12 A11 — accessibility', () => {
  it('the admin menu has no axe violations', async () => {
    const { container } = renderMenu(ADMIN);
    await open();
    const results = await axe(container, {
      rules: { 'aria-required-children': { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });
});

// v12 §6 A12 — the Administration label keeps its amber class under the dark
// theme (the muted My Dashboard label it was paired with is gone,
// SPEC-header-menus-clarity D-5).
describe('v12 A12 — dark theme labels', () => {
  it('renders the Administration (amber) label in dark mode', async () => {
    renderMenu(ADMIN, { dark: true });
    await open();
    const admin = screen.getByTestId('menu-administration-section');
    expect(admin).toHaveClass('text-warning-text');
  });
});

// ── SPEC-health-bar-visibility-toggle OQ-1 (a) — "My settings" ──────────────
//
// The per-user settings surface must be reachable by EVERY user, not just
// admins (AC-007). It is a personal item, outside the Administration shield,
// so the v12 §4.1 shield keeps meaning "global state". SPEC-header-menus-clarity
// D-5 dropped the "My Dashboard" heading it sat under; it follows Appearance.
describe('OQ-1 (a) — My settings is reachable by every user', () => {
  it('AC-007 — a NON-ADMIN sees "My settings", right after Appearance', async () => {
    renderMenu(USER);
    await open();
    const item = screen.getByTestId('menu-my-settings');
    expect(item).toBeInTheDocument();
    expect(precedes(screen.getByTestId('theme-control'), item)).toBe(true);
  });

  it('AC-007 — clicking it opens the personal settings surface', async () => {
    const onOpenMySettings = vi.fn();
    renderMenu(USER, { onOpenMySettings });
    await open();
    await userEvent.click(screen.getByTestId('menu-my-settings'));
    expect(onOpenMySettings).toHaveBeenCalledTimes(1);
  });

  it('an ADMIN sees both entries, and they are different actions', async () => {
    const onOpenMySettings = vi.fn();
    const onOpenAdminSettings = vi.fn();
    renderMenu(ADMIN, { onOpenMySettings, onOpenAdminSettings });
    await open();
    await userEvent.click(screen.getByTestId('menu-my-settings'));
    expect(onOpenMySettings).toHaveBeenCalledTimes(1);
    expect(onOpenAdminSettings).not.toHaveBeenCalled();
  });

  it('v12 §4.1 — "My settings" is NOT inside the admin Administration section', async () => {
    renderMenu(ADMIN);
    await open();
    const admin = screen.getByTestId('menu-administration-section');
    const mine = screen.getByTestId('menu-my-settings');
    // Personal entry precedes the Administration divider — it never sits under
    // the shield, which must keep meaning "global state" and nothing else.
    expect(precedes(mine, admin)).toBe(true);
  });
});

// SPEC-ui-quick-wins AC-010 / AC-011 — ArrowDown/Up wrap, Home/End jump.
// SPEC-design-system-v2-migration R3: the registry menu owns the keys, and the
// Appearance theme segment is a row of menuitemradio items (DS AC-SG09), so
// the arrows walk it too: System, Light, Dark come first.
describe('AC-010 / AC-011 — user menu arrow keys', () => {
  const ids = () => document.activeElement?.getAttribute('data-testid');

  it('ArrowDown/ArrowUp walk the menu items', async () => {
    const user = userEvent.setup();
    renderMenu(ADMIN);
    await openByKeyboard(user);
    expect(ids()).toBe('theme-system');
    // The wrap at both ends is Base UI's (loopFocus), which needs real layout;
    // tests/browser-gate/ui-quick-wins-725.spec.ts (AC-010) asserts it.
    // SPEC-header-menus-clarity AC-008 — My settings follows the theme items.
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(ids()).toBe('menu-my-settings');
    await user.keyboard('{ArrowDown}');
    expect(ids()).toBe('menu-admin-settings');
  });

  it('Home and End go to the first and last item', async () => {
    const user = userEvent.setup();
    renderMenu(USER);
    await openByKeyboard(user);
    await user.keyboard('{End}');
    expect(ids()).toBe('menu-logout');
    await user.keyboard('{Home}');
    expect(ids()).toBe('theme-system');
  });

  // DS AC-SG04 / SG09 — the theme items are menuitemradio, in one radio
  // group, and say their position ("Light, 2 of 3").
  it('the theme segment items are menuitemradio items with their position', async () => {
    const user = userEvent.setup();
    renderMenu(USER);
    await openByKeyboard(user);
    const items = ['theme-system', 'theme-light', 'theme-dark'].map((id) => screen.getByTestId(id));
    items.forEach((el, i) => {
      expect(el).toHaveAttribute('role', 'menuitemradio');
      expect(el).toHaveAttribute('aria-posinset', String(i + 1));
      expect(el).toHaveAttribute('aria-setsize', '3');
    });
    await user.keyboard('{ArrowDown}');
    expect(ids()).toBe('theme-light');
  });
});

