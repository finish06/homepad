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

// v18 §4.3 (was v12 A1) — admins get a "My Dashboard" personal section label
// above the now-symmetric "Go to my dashboard" action (the admin "Edit
// dashboard" toggle moved to the Gear menu). It is muted/uppercase
// (.menu-section-label), NOT amber — amber is reserved for the Administration
// section.
describe('v18 A1/A10 — My Dashboard section (admin)', () => {
  it('renders the My Dashboard label above Go to my dashboard, in muted (non-amber) style', async () => {
    renderMenu(ADMIN);
    await open();
    const label = screen.getByTestId('menu-my-dashboard-section');
    expect(label).toBeInTheDocument();
    expect(label).toHaveTextContent(/my dashboard/i);
    // Muted personal style (the registry menu label), not the amber
    // administration style (R3: classes, not the legacy .menu-* rules).
    expect(label).toHaveClass('text-muted-foreground');
    expect(label).not.toHaveClass('text-warning-text');
    // It precedes the Go to my dashboard item; the old menu-edit is gone (v18).
    expect(precedes(label, screen.getByTestId('menu-go-dashboard'))).toBe(true);
    expect(screen.queryByTestId('menu-edit')).not.toBeInTheDocument();
  });
});

// v18 §4.3 (was v12 A2) — admins get an "Administration" section label (shield +
// amber) above "Admin settings" ONLY. "Go to my dashboard" lives under My
// Dashboard, before the Administration label — never inside the admin section.
describe('v18 A2 — Administration section (admin)', () => {
  it('renders the Administration label (amber) above Admin settings, after Go to my dashboard', async () => {
    renderMenu(ADMIN);
    await open();
    const admin = screen.getByTestId('menu-administration-section');
    expect(admin).toBeInTheDocument();
    expect(admin).toHaveTextContent(/administration/i);
    expect(admin).toHaveClass('text-warning-text');

    const go = screen.getByTestId('menu-go-dashboard');
    const settings = screen.getByTestId('menu-admin-settings');
    // Go to my dashboard is a personal item that sits BEFORE the Administration
    // label; Admin settings is the only item AFTER it.
    expect(precedes(go, admin)).toBe(true);
    expect(precedes(admin, settings)).toBe(true);
  });
});

// v18 §4.3 (was v12 A3) — per-item scope tags: "personal" on Go to my
// dashboard, "global" on Admin settings, in both light and dark.
describe('v18 A3 — scope tags on menu items', () => {
  it('tags Go to my dashboard "personal" and Admin settings "global" (light)', async () => {
    renderMenu(ADMIN);
    await open();
    expect(within(screen.getByTestId('menu-go-dashboard')).getByText(/personal/i)).toBeInTheDocument();
    expect(within(screen.getByTestId('menu-admin-settings')).getByText(/global/i)).toBeInTheDocument();
  });

  it('renders both scope tags in dark mode', async () => {
    renderMenu(ADMIN, { dark: true });
    await open();
    expect(within(screen.getByTestId('menu-go-dashboard')).getByText(/personal/i)).toBeInTheDocument();
    expect(within(screen.getByTestId('menu-admin-settings')).getByText(/global/i)).toBeInTheDocument();
  });
});

// v12 §6 A4/A5/A6 — non-admins also get a labeled "My Dashboard" section, with
// the note INSIDE it; they get no Administration section and no Edit dashboard.
describe('v12 A4/A5/A6 — non-admin sees a labeled personal section', () => {
  it('A4 — shows the My Dashboard section label', async () => {
    renderMenu(USER);
    await open();
    expect(screen.getByTestId('menu-my-dashboard-section')).toBeInTheDocument();
  });

  it('A5 — shows no Administration section and no Edit dashboard', async () => {
    renderMenu(USER);
    await open();
    expect(screen.queryByTestId('menu-administration-section')).not.toBeInTheDocument();
    expect(screen.queryByTestId('menu-edit')).not.toBeInTheDocument();
  });

  it('A6 — the dashboard note sits inside the My Dashboard section', async () => {
    renderMenu(USER);
    await open();
    const label = screen.getByTestId('menu-my-dashboard-section');
    const note = screen.getByTestId('menu-dashboard-note');
    // The note follows the My Dashboard label (not floating with no heading).
    expect(precedes(label, note)).toBe(true);
  });
});

// v19 §9 Q3 / #265 (AC-013) — the non-admin note conflated the SHARED catalog
// with a "personal dashboard". Under the shared-catalog model (Caleb 2026-07-02)
// tiles/categories/icons are the admin-managed shared catalog; only the
// favoriting/arrangement layer is personal. The note must say so and must NOT
// call the catalog a "personal dashboard". Kare's exact replacement copy is
// asserted verbatim. The "My Dashboard" section header and "personal" scope-tag
// are correct navigation labels and MUST stay (Kare §9 Q3 design note).
describe('v19 #265 / AC-013 — non-admin note reflects the shared-catalog model', () => {
  it('AC-013 — the note does not contain the phrase "personal dashboard"', async () => {
    renderMenu(USER);
    await open();
    const note = screen.getByTestId('menu-dashboard-note');
    expect(note).not.toHaveTextContent(/personal dashboard/i);
  });

  it('#265 — the note carries Kare’s exact shared-catalog copy', async () => {
    renderMenu(USER);
    await open();
    const note = screen.getByTestId('menu-dashboard-note');
    expect(note).toHaveTextContent(
      'These tiles and categories are the shared homelab catalog, managed by your admin. Favorite the ones you use most and arrange them on your home screen.',
    );
  });

  it('#265 — the "My Dashboard" header and "personal" scope-tag are preserved (not over-corrected)', async () => {
    renderMenu(USER);
    await open();
    // Navigation labels for the per-user favorites/arrangement layer stay.
    expect(screen.getByTestId('menu-my-dashboard-section')).toHaveTextContent(/my dashboard/i);
    expect(within(screen.getByTestId('menu-go-dashboard')).getByText(/personal/i)).toBeInTheDocument();
  });
});

// #96 + v18 §4.3 — the "My Dashboard" section carries a real "Go to my
// dashboard" menuitem: a focusable, keyboard-navigable action that closes the
// menu and returns the user to their dashboard. v18 makes it SYMMETRIC: both
// admins and non-admins get it (the admin "Edit dashboard" toggle moved to the
// Gear menu). Non-admins keep the explanatory note beneath it.
describe('#96 + v18 A10 — My Dashboard has an actionable item for all roles', () => {
  it('renders a "Go to my dashboard" menuitem under the My Dashboard label (non-admin)', async () => {
    renderMenu(USER);
    await open();
    const action = screen.getByTestId('menu-go-dashboard');
    expect(action).toHaveAttribute('role', 'menuitem');
    expect(action).toHaveTextContent(/go to my dashboard/i);
    // Tagged "personal" — same scope vocabulary across the menu.
    expect(within(action).getByText(/personal/i)).toBeInTheDocument();
    // It sits between the section label and the explanatory note.
    const label = screen.getByTestId('menu-my-dashboard-section');
    const note = screen.getByTestId('menu-dashboard-note');
    expect(precedes(label, action)).toBe(true);
    expect(precedes(action, note)).toBe(true);
  });

  it('fires onGoToDashboard and closes the menu when chosen', async () => {
    const onGoToDashboard = vi.fn();
    render(
      <ThemeProvider userPref="light">
        <UserMenu
          user={USER}
          onOpenAdminSettings={vi.fn()}
          onOpenMySettings={vi.fn()}
          onGoToDashboard={onGoToDashboard}
          onLogout={vi.fn()}
        />
      </ThemeProvider>,
    );
    await open();
    await userEvent.click(screen.getByTestId('menu-go-dashboard'));
    expect(onGoToDashboard).toHaveBeenCalledTimes(1);
    // Menu closes after the action fires (like every other menuitem).
    expect(screen.queryByTestId('user-menu')).not.toBeInTheDocument();
  });

  it('admins ALSO get the "Go to my dashboard" item (v18 symmetry; no menu-edit)', async () => {
    renderMenu(ADMIN);
    await open();
    expect(screen.getByTestId('menu-go-dashboard')).toBeInTheDocument();
    expect(screen.queryByTestId('menu-edit')).not.toBeInTheDocument();
  });
});

// v12 §6 A7 — admins do NOT see the non-admin dashboard note (they get the
// active Edit dashboard button instead).
describe('v12 A7 — admin has no dashboard note', () => {
  it('does NOT show the dashboard note for an admin', async () => {
    renderMenu(ADMIN);
    await open();
    expect(screen.queryByTestId('menu-dashboard-note')).not.toBeInTheDocument();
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

// v12 §6 A12 — both labels render under the dark theme; My Dashboard keeps its
// muted class, Administration keeps its amber class.
describe('v12 A12 — dark theme labels', () => {
  it('renders My Dashboard (muted) and Administration (amber) labels in dark mode', async () => {
    renderMenu(ADMIN, { dark: true });
    await open();
    const my = screen.getByTestId('menu-my-dashboard-section');
    const admin = screen.getByTestId('menu-administration-section');
    expect(my).toHaveClass('text-muted-foreground');
    expect(my).not.toHaveClass('text-warning-text');
    expect(admin).toHaveClass('text-warning-text');
  });
});

// ── SPEC-health-bar-visibility-toggle OQ-1 (a) — "My settings" ──────────────
//
// The per-user settings surface must be reachable by EVERY user, not just
// admins (AC-007). It belongs in My Dashboard — the personal, non-admin
// section — so the v12 §4.1 Administration shield keeps meaning "global state".
describe('OQ-1 (a) — My settings is reachable by every user', () => {
  it('AC-007 — a NON-ADMIN sees "My settings" in the My Dashboard section', async () => {
    renderMenu(USER);
    await open();
    const item = screen.getByTestId('menu-my-settings');
    expect(item).toBeInTheDocument();
    const section = screen.getByTestId('menu-my-dashboard-section');
    expect(precedes(section, item)).toBe(true);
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
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(ids()).toBe('menu-go-dashboard');
    await user.keyboard('{ArrowDown}');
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

