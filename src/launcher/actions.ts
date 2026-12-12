import type { ComponentType } from 'react';
import { BellIcon, MonitorIcon, MoonIcon, RefreshCwIcon, SparklesIcon, SunIcon, TriangleAlertIcon } from 'lucide-react';
import type { ThemePref } from '../api';
import type { RefreshOutcome } from '../services';
import {
  ArrangeIcon,
  GridIcon,
  LibraryIcon,
  LogoutIcon,
  PeopleIcon,
  PlusIcon,
  SlidersIcon,
} from '../app/menuIcons';

// SPEC-command-palette-actions D-1 — the ONE list of Ctrl-K actions. Each
// says who may see it, what it runs, and which menu item it stands for
// (`menuTestId`). The menus keep their own markup; actions.test.tsx renders
// them for each role and checks every action here is one that role's menus
// offer, except the named extras (AC-014; "Go to my dashboard" joined them
// when SPEC-header-menus-clarity D-5 took it out of the account menu). An action a role can't use
// is not in the list at all (D-2): not disabled, absent.
//
// This module loads with the palette, not with the page (AC-036): the
// launcher imports it on first open, or when the browser is idle.

export type Role = 'admin' | 'member' | 'kid';

// The callbacks App.tsx already hands the header and its menus, plus what
// the actions need to know (§5.2). The palette never calls the API itself,
// only through these.
export type AppActions = {
  role: Role;
  themePref: ThemePref;
  editMode: boolean;
  // "Show only these" can turn on: something is Down or Slow, the health
  // panel says so, and nobody is arranging (SPEC-health-triage §4.4).
  attentionAvailable: boolean;
  setTheme: (pref: ThemePref) => Promise<boolean>;
  logout: () => void;
  toggleArrange: () => void;
  goToDashboard: () => void;
  openMySettings: () => void;
  refresh: () => Promise<RefreshOutcome>;
  openAlerts: () => void;
  openChangelog: () => void;
  showAttention: () => void;
  openLibrary: () => void;
  openCustomApp: () => void;
  openAdminSettings: () => void;
  openAccounts: () => void;
};

export type PaletteAction = {
  id: string;
  label: string;
  keywords: string[];
  roles: Role[];
  scope?: 'Admin';
  icon: ComponentType<{ className?: string }>;
  // The edit (pencil) or account menu item this action stands for; absent for
  // an extra.
  menuTestId?: string;
  // Hidden while it can't do anything (§8).
  available?: (ctx: AppActions) => boolean;
  // The words for the row when they depend on the page ("Done arranging").
  labelFor?: (ctx: AppActions) => string;
  // Runs after the palette has closed (D-11). What it resolves to, if
  // anything, is said politely: a refresh outcome, a theme that didn't save.
  run: (ctx: AppActions) => void | Promise<string | void>;
};

// TC-010 — the Health card's words for a refresh that brought nothing new
// (StatusBar's "Retry now"), and the header's for one that did.
export const REFRESH_WORDS: Record<RefreshOutcome, string> = {
  refreshed: 'Status refreshed',
  unreachable: 'Could not reach the status source — still showing the last confirmed state.',
  'still-stale': 'Re-checked, but the status source has nothing newer yet.',
};

const EVERYONE: Role[] = ['admin', 'member', 'kid'];
const ADULTS: Role[] = ['admin', 'member'];
const ADMIN: Role[] = ['admin'];

function theme(pref: ThemePref, label: string, keywords: string[], icon: PaletteAction['icon']): PaletteAction {
  return {
    id: `theme.${pref}`,
    label: `Theme: ${label}`,
    keywords: ['appearance', ...keywords],
    roles: EVERYONE,
    icon,
    menuTestId: `theme-${pref}`,
    run: async (ctx) => {
      if (ctx.themePref === pref) return; // "Current": nothing to do
      // setTheme rolls the page back itself when the save fails; a request
      // that throws says the same.
      const saved = await ctx.setTheme(pref).catch(() => false);
      if (!saved) return 'Couldn’t save the theme.';
    },
  };
}

// The order the rows show in with `>` (UX §3): theme, the dashboard, the
// extras, the admin's actions, then Log out.
export const ACTIONS: PaletteAction[] = [
  theme('system', 'System', ['auto', 'os'], MonitorIcon),
  theme('light', 'Light', ['light mode', 'day'], SunIcon),
  theme('dark', 'Dark', ['dark mode', 'night'], MoonIcon),
  {
    id: 'arrange',
    label: 'Arrange apps',
    labelFor: (ctx) => (ctx.editMode ? 'Done arranging' : 'Arrange apps'),
    keywords: ['edit', 'reorder', 'move', 'favorites'],
    roles: ADULTS,
    icon: ArrangeIcon,
    menuTestId: 'gear-edit-dashboard',
    run: (ctx) => ctx.toggleArrange(),
  },
  {
    id: 'dashboard',
    label: 'Go to my dashboard',
    keywords: ['home', 'top'],
    roles: ADULTS,
    icon: GridIcon,
    // An extra since SPEC-header-menus-clarity D-5: no menu offers it.
    run: (ctx) => ctx.goToDashboard(),
  },
  {
    id: 'settings.mine',
    label: 'My settings',
    keywords: ['preferences', 'density', 'widgets'],
    roles: ADULTS,
    icon: SlidersIcon,
    menuTestId: 'menu-my-settings',
    run: (ctx) => ctx.openMySettings(),
  },
  {
    id: 'status.refresh',
    label: 'Refresh status',
    keywords: ['reload', 'check', 'retry'],
    roles: ADULTS, // the API refuses it to a kid
    icon: RefreshCwIcon,
    run: async (ctx) => {
      try {
        return REFRESH_WORDS[await ctx.refresh()];
      } catch {
        return REFRESH_WORDS.unreachable;
      }
    },
  },
  {
    id: 'alerts',
    label: 'Alert history',
    keywords: ['bell', 'alerts', 'notifications'],
    roles: ADULTS,
    icon: BellIcon,
    run: (ctx) => ctx.openAlerts(),
  },
  {
    id: 'changelog',
    label: "What's new",
    keywords: ['changelog', 'version', 'release'],
    roles: ADULTS, // D-13: the kid menu has no changelog
    icon: SparklesIcon,
    run: (ctx) => ctx.openChangelog(),
  },
  {
    id: 'attention',
    label: 'Show only apps that need attention',
    keywords: ['triage', 'down', 'slow'],
    roles: ADULTS,
    icon: TriangleAlertIcon,
    // App passes attentionAvailable only while the filter could turn on and
    // isn't on already (§8: hidden while it can't do anything).
    available: (ctx) => ctx.attentionAvailable && !ctx.editMode,
    run: (ctx) => ctx.showAttention(),
  },
  {
    id: 'apps.add',
    label: 'Add apps',
    keywords: ['library', 'install'],
    roles: ADMIN,
    scope: 'Admin',
    icon: PlusIcon,
    menuTestId: 'gear-add-apps',
    run: (ctx) => ctx.openLibrary(),
  },
  {
    id: 'apps.custom',
    label: 'Add custom app',
    keywords: ['new app'],
    roles: ADMIN,
    scope: 'Admin',
    icon: PlusIcon,
    menuTestId: 'gear-add-custom-app',
    run: (ctx) => ctx.openCustomApp(),
  },
  {
    id: 'admin.settings',
    label: 'Admin settings',
    keywords: ['server', 'system', 'sign-in'],
    roles: ADMIN,
    scope: 'Admin',
    icon: LibraryIcon,
    menuTestId: 'menu-admin-settings',
    run: (ctx) => ctx.openAdminSettings(),
  },
  {
    id: 'admin.accounts',
    label: 'Accounts',
    keywords: ['people', 'users', 'kids', 'adults', 'invite'],
    roles: ADMIN,
    scope: 'Admin',
    icon: PeopleIcon,
    menuTestId: 'menu-accounts',
    run: (ctx) => ctx.openAccounts(),
  },
  {
    id: 'logout',
    label: 'Log out',
    keywords: ['sign out', 'logout'],
    roles: EVERYONE,
    icon: LogoutIcon,
    menuTestId: 'menu-logout',
    run: (ctx) => ctx.logout(),
  },
];

// AC-014 — the actions no menu offers, named here and in the parity test.
// SPEC-header-menus-clarity D-5 added 'dashboard': the account menu dropped
// "Go to my dashboard", and Ctrl-K keeps it unchanged.
export const EXTRA_ACTION_IDS: readonly string[] = ['dashboard', 'status.refresh', 'alerts', 'changelog', 'attention'];

// D-2 — this role's actions that can do something now. A role the client
// doesn't know gets a kid's list, never more.
export function actionsFor(ctx: AppActions): PaletteAction[] {
  const role: Role = (['admin', 'member', 'kid'] as const).includes(ctx.role) ? ctx.role : 'kid';
  return ACTIONS.filter((a) => a.roles.includes(role) && (a.available?.(ctx) ?? true));
}

export function actionLabel(a: PaletteAction, ctx: AppActions): string {
  return a.labelFor?.(ctx) ?? a.label;
}

// AC-012 — the scope word, as text: "Admin" for an admin action, "Current"
// for the theme in use, otherwise none.
export function actionScope(a: PaletteAction, ctx: AppActions): 'Admin' | 'Current' | null {
  if (a.scope) return a.scope;
  return a.id === `theme.${ctx.themePref}` ? 'Current' : null;
}
