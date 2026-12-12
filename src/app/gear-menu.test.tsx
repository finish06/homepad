import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import AppHeader from './AppHeader';
import { LauncherProvider } from '../launcher/launcher';
import type { User } from '../api';

expect.extend(toHaveNoViolations);

// The open menus portal into document.body, outside the render container, so
// axe scans the body with every rule on but one: `region` (page content inside
// landmarks) is a page-level check. Here the header renders without the app's
// <main>, and a popup portalled to <body> sits outside any landmark by design.
const AXE_BODY = { rules: { region: { enabled: false } } };

// The Gear is a unified dropdown menu. SPEC-app-grid §2/§7 retired the Catalog
// layout that owned tile Arrange + Edit-tiles modes, so those two items are gone;
// the Gear now carries the service-management actions that outlive the layout
// swap: "Add apps" (Library) and "Add custom app", both admin-only since
// SPEC-ui-quick-wins AC-017.

const ADMIN: User = { id: 'a1', email: 'caleb@ohana.io', role: 'admin', themePref: 'system' };
const USER: User = { id: 'u1', email: 'nani@ohana.io', role: 'member', themePref: 'system' };

function renderHeader(
  user: User,
  props: Partial<React.ComponentProps<typeof AppHeader>> = {},
) {
  return render(
    <LauncherProvider>
      <AppHeader
        user={user}
        onOpenLibrary={() => {}}
        onOpenCustomAppForm={() => {}}
        onOpenAdminSettings={() => {}}
        onOpenMySettings={() => {}}
        onLogout={() => {}}
        alertCount={0}
        onAlertClick={() => {}}
        {...props}
      />
    </LauncherProvider>,
  );
}

async function openGear(user: ReturnType<typeof userEvent.setup>) {
  await user.click((await screen.findByTestId('settings-gear')));
  await screen.findByTestId('gear-menu');
}

// SPEC-design-system-v2-migration R3 — the registry menu focuses the first item
// when opened from the keyboard (Enter on the gear); a pointer open focuses
// the menu. The arrow-key tests open it the keyboard way.
async function openGearByKeyboard(user: ReturnType<typeof userEvent.setup>) {
  (await screen.findByTestId('settings-gear')).focus();
  await user.keyboard('{Enter}');
  const menu = await screen.findByTestId('gear-menu');
  // Base UI moves focus into the menu a moment after it mounts (R6's
  // PointerEvent in jsdom made that moment later); the key tests start there.
  await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
}

afterEach(() => {
  vi.clearAllMocks();
  document.documentElement.classList.remove('dark');
});

describe('A1 — Gear is a menu trigger, not a toggle', () => {
  it('the gear advertises a menu popup (aria-haspopup), not aria-pressed', async () => {
    renderHeader(ADMIN);
    const gear = (await screen.findByTestId('settings-gear'));
    expect(gear).toHaveAttribute('aria-haspopup', 'menu');
    expect(gear).not.toHaveAttribute('aria-pressed');
  });

  it('clicking the gear opens the dropdown menu (gear-menu)', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    expect(screen.queryByTestId('gear-menu')).not.toBeInTheDocument();
    await openGear(user);
    expect(screen.getByTestId('gear-menu')).toHaveAttribute('role', 'menu');
  });
});

describe('A2 — personal items for all users', () => {
  it('admin sees Add apps', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGear(user);
    expect(screen.getByTestId('gear-add-apps')).toHaveTextContent(/add apps/i);
  });

  // SPEC-ui-quick-wins AC-017 reverses this case (it was "non-admin also sees
  // Add apps", v18 A2/D4). Adding from the Library is admin-only on the server
  // since 18.0.0, so a member's every Add failed with no message. A member now
  // sees no Add apps; the admin case above keeps it. Arrange apps stays for
  // everyone (v29 AC-005), covered in AG-EDIT-1 below.
  it('non-admin does NOT see Add apps (SPEC-ui-quick-wins AC-017)', async () => {
    const user = userEvent.setup();
    renderHeader(USER);
    await openGear(user);
    expect(screen.getByTestId('gear-menu')).toBeInTheDocument();
    expect(screen.queryByTestId('gear-add-apps')).not.toBeInTheDocument();
  });

  // The retired Catalog Arrange/Edit-tiles items must not resurface (#223 / §7).
  it('no longer offers Arrange tiles or Edit tiles', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGear(user);
    expect(screen.queryByTestId('gear-arrange')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gear-edit-tiles')).not.toBeInTheDocument();
  });
});

// SPEC-header-menus-clarity D-3 renamed "Admin editing" to "Administration",
// the account menu's word for the same shield.
describe('A3 — admin-only editing section', () => {
  it('admin sees the Administration section + Add custom app', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGear(user);
    const adminLabel = screen.getByTestId('gear-menu-section-admin');
    expect(adminLabel).toHaveTextContent(/^administration$/i);
    expect(adminLabel).toHaveClass('text-warning-text'); // amber, R3: a class on the registry label
    expect(screen.getByTestId('gear-add-custom-app')).toHaveTextContent(/add custom app/i);
  });

  it('non-admin does NOT see the admin section or its items', async () => {
    const user = userEvent.setup();
    renderHeader(USER);
    await openGear(user);
    expect(screen.queryByTestId('gear-menu-section-admin')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gear-add-custom-app')).not.toBeInTheDocument();
  });
});

// AG-EDIT-1 — the Gear restores the rearrange toggle (admin-only), retired when
// the App Grid replaced Catalog. Toggling it drives the App Grid's
// client-ephemeral, admin-only rearrange mode. It is a checkbox menu item so its
// on/off state is announced; clicking fires onToggleEdit and closes the menu.
//
// SPEC-density-to-my-settings AC-007 renamed the label "Edit dashboard" ->
// "Arrange apps" and moved it under "Add apps" (OQ-3: no section boundary). The
// testid is deliberately retained (AC-013) — it is an internal handle, not copy.
// Everything this suite covers apart from the label text is unchanged.
describe('AG-EDIT-1 — Arrange apps toggle (admin)', () => {
  it('admin sees an Arrange apps toggle', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGear(user);
    const item = screen.getByTestId('gear-edit-dashboard');
    expect(item).toHaveTextContent(/arrange apps/i);
    expect(item).toHaveAttribute('role', 'menuitemcheckbox');
  });

  // v29 AC-005 reverses this. It previously asserted a non-admin never sees the
  // toggle (SPEC-density-to-my-settings AC-008). v29 makes the favorite ★ a
  // control only in arrange mode, and favoriting is per-user, so an admin-only
  // mode would have removed favoriting from every non-admin. The personal/admin
  // boundary moved from "who can open the mode" to "what the mode contains" —
  // enforced in AppGrid and covered by app-grid-fav-arrange-gate.test.tsx.
  it('a non-admin DOES see the Arrange apps toggle (v29 AC-005)', async () => {
    const user = userEvent.setup();
    renderHeader(USER);
    await openGear(user);
    const item = screen.getByTestId('gear-edit-dashboard');
    expect(item).toHaveTextContent(/arrange apps/i);
    expect(item).toHaveAttribute('role', 'menuitemcheckbox');
  });

  it('reflects the current edit-mode state via aria-checked', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN, { editMode: true });
    await openGear(user);
    expect(screen.getByTestId('gear-edit-dashboard')).toHaveAttribute('aria-checked', 'true');
  });

  it('clicking fires onToggleEdit and closes the menu', async () => {
    const user = userEvent.setup();
    const onToggleEdit = vi.fn();
    renderHeader(ADMIN, { onToggleEdit });
    await openGear(user);
    await user.click(screen.getByTestId('gear-edit-dashboard'));
    expect(onToggleEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('gear-menu')).not.toBeInTheDocument();
  });
});

describe('A5 — Add apps action', () => {
  it('clicking fires onOpenLibrary and closes the menu', async () => {
    const user = userEvent.setup();
    const onOpenLibrary = vi.fn();
    renderHeader(ADMIN, { onOpenLibrary });
    await openGear(user);
    await user.click(screen.getByTestId('gear-add-apps'));
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('gear-menu')).not.toBeInTheDocument();
  });
});

describe('A7 — Add custom app action (admin)', () => {
  it('clicking fires onOpenCustomAppForm and closes the menu', async () => {
    const user = userEvent.setup();
    const onOpenCustomAppForm = vi.fn();
    renderHeader(ADMIN, { onOpenCustomAppForm });
    await openGear(user);
    await user.click(screen.getByTestId('gear-add-custom-app'));
    expect(onOpenCustomAppForm).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('gear-menu')).not.toBeInTheDocument();
  });
});

describe('A9 — menu closes on outside click and Escape', () => {
  it('Escape closes the menu and restores focus to the gear', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    const gear = (await screen.findByTestId('settings-gear'));
    await user.click(gear);
    expect(await screen.findByTestId('gear-menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('gear-menu')).not.toBeInTheDocument();
    expect(gear).toHaveFocus();
  });

  it('an outside click closes the menu', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGear(user);
    expect(screen.getByTestId('gear-menu')).toBeInTheDocument();
    await user.click(document.body);
    expect(screen.queryByTestId('gear-menu')).not.toBeInTheDocument();
  });
});

describe('A13 — accessibility', () => {
  // The menu portals into document.body, outside the render container, so
  // axe scans the body, with every rule on (#952 review).
  for (const [role, who] of [
    ['admin', ADMIN],
    ['member', USER],
  ] as const) {
    it(`the open ${role} gear menu has no axe violations`, async () => {
      const user = userEvent.setup();
      const { container } = renderHeader(who);
      await openGear(user);
      expect(container.contains(screen.getByTestId('gear-menu'))).toBe(false);
      const results = await axe(document.body, AXE_BODY);
      expect(results).toHaveNoViolations();
    });
  }
});

// SPEC-ui-quick-wins AC-010 — the Gear menu gets the user menu's arrow-key
// model, from one shared hook (src/ui/useMenuKeys.ts). It must walk the
// menuitemcheckbox "Arrange apps" too, which a menuitem-only walk would skip.
describe('AC-010 — Gear arrow keys', () => {
  const ids = () => document.activeElement?.getAttribute('data-testid');

  // SPEC-header-menus-clarity AC-003 — Arrange apps is first now.
  it('admin: ArrowDown/ArrowUp walk every item, including the checkbox', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGearByKeyboard(user);
    expect(ids()).toBe('gear-edit-dashboard');
    await user.keyboard('{ArrowDown}');
    expect(ids()).toBe('gear-add-apps');
    await user.keyboard('{ArrowDown}');
    expect(ids()).toBe('gear-add-custom-app');
    await user.keyboard('{ArrowUp}');
    expect(ids()).toBe('gear-add-apps');
    // The wrap at both ends is Base UI's (loopFocus), which needs real layout;
    // tests/browser-gate/ui-quick-wins-725.spec.ts (AC-010) asserts it.
  });

  it('admin: Home and End go to the first and last item', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGear(user);
    // A pointer open focuses the menu a moment after it mounts (Base UI);
    // Home/End act on the focused menu, so wait for it first.
    await waitFor(() => expect(ids()).toBe('gear-menu'));
    await user.keyboard('{End}');
    await waitFor(() => expect(ids()).toBe('gear-add-custom-app'));
    await user.keyboard('{Home}');
    await waitFor(() => expect(ids()).toBe('gear-edit-dashboard'));
  });

  it('member: focus lands on Arrange apps (the only item) and arrows stay on it', async () => {
    const user = userEvent.setup();
    renderHeader(USER);
    await openGearByKeyboard(user);
    expect(ids()).toBe('gear-edit-dashboard');
    await user.keyboard('{ArrowDown}');
    expect(ids()).toBe('gear-edit-dashboard');
    await user.keyboard('{End}');
    expect(ids()).toBe('gear-edit-dashboard');
  });

  it('Escape after arrowing still closes and returns focus to the gear', async () => {
    const user = userEvent.setup();
    renderHeader(ADMIN);
    await openGear(user);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('gear-menu')).not.toBeInTheDocument();
    expect((await screen.findByTestId('settings-gear'))).toHaveFocus();
  });
});
