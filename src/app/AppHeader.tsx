import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import type { User } from '../api';
import LauncherTrigger from '../launcher/LauncherTrigger';
import { useServicesContext } from '../services';
import { loadStatusOf } from '../loadStatus';
import { CONTENT_WIDTH } from '../lib/layout';
import type { RefreshOutcome } from '../services';
import { Button } from '@/components/ui/button';
import ChunkErrorBoundary from '../ui/ChunkErrorBoundary';
import { reloadPage } from '../lib/reload';
import { KidTriggerFace } from './KidTriggerFace';
import { EditPencilIcon, LogoutIcon } from './menuIcons';
import { Avatar } from '@/components/local/avatar';
import { userInitials } from '../lib/initials';
import { StarIcon } from '@/components/local/icons';

// SPEC-design-system-v2-migration R3 — the two header menus are the registry
// `dropdown-menu` (Base UI Menu and its positioning), about 60 kB gzip. They
// load as their own chunk, fetched as soon as the header mounts, so the entry
// bundle doesn't carry them; until it lands, each slot shows its trigger's
// look (same size, so nothing moves).
const loadUserMenu = () => import('./UserMenu');
const loadGearMenu = () => import('./GearMenu');
const UserMenu = lazy(loadUserMenu);
const GearMenu = lazy(loadGearMenu);

// Until a menu's chunk lands, its slot shows the trigger's own face at the
// same size, so nothing moves or pops in: the pencil glyph, the avatar, or a
// kid's dot, name and caret (#869 review). It can't be pressed yet.
function TriggerPlaceholder({ label, children, kid = false }: { label: string; children: ReactNode; kid?: boolean }) {
  return (
    <Button
      variant="ghost"
      size={kid ? 'default' : 'icon'}
      aria-label={label}
      aria-disabled
      tabIndex={-1}
      className={kid ? 'kid-menu-trigger h-11 rounded-full px-3' : 'size-11 rounded-full p-0 text-muted-foreground'}
    >
      {children}
    </Button>
  );
}

// If a menu's chunk can't load (a deploy swapped the asset names, the network
// dropped), only that control fails, and what it must still offer stays:
// reload (the retry React.lazy needs) and, for the account menu, Sign out.
//
// `iconOnPhone` (adults): below 640 Sign out is a 44px icon button named
// "Sign out", the avatar's size, so an adult's controls fit the row at 320
// beside the pencil and the bell (#952 review; the row never scrolls
// sideways). A kid keeps the word: it is how an admin gets the device back
// (SPEC-kid-accounts K-2), and the kid's row has the room.
function MenuLoadFailed({
  label,
  onLogout,
  iconOnPhone = false,
}: {
  label: string;
  onLogout?: () => void;
  iconOnPhone?: boolean;
}) {
  return (
    <span className="flex items-center gap-1" data-testid="menu-load-failed">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`${label} didn't load. Reload the page`}
        title={`${label} didn't load. Reload the page`}
        onClick={() => reloadPage()}
        className="size-11 rounded-full text-warning-text"
      >
        <span aria-hidden="true">↻</span>
      </Button>
      {/* One Sign out button (#955). `iconOnPhone` adds the icon below 640,
          the word from 640 up, and the name and tooltip the icon needs; a
          kid's is the plain word, named by its text. */}
      {onLogout && (
        <Button
          variant="ghost"
          aria-label={iconOnPhone ? 'Sign out' : undefined}
          title={iconOnPhone ? 'Sign out' : undefined}
          className={iconOnPhone ? 'size-11 rounded-full p-0 sm:w-auto sm:px-3' : 'h-11 rounded-full px-3'}
          onClick={onLogout}
        >
          {iconOnPhone && (
            <span className="sm:hidden">
              <LogoutIcon />
            </span>
          )}
          <span aria-hidden={iconOnPhone || undefined} className={iconOnPhone ? 'hidden sm:inline' : undefined}>
            Sign out
          </span>
        </Button>
      )}
    </span>
  );
}

// v13 — render the elapsed-since-last-refresh label. Seconds for the first
// minute, then whole minutes, capped at "5m+" so the text can never grow without
// bound (AC-004/AC-005). `seconds` is clamped at 0 so a tiny clock skew can't
// produce a negative.
export function formatUpdatedAgo(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m >= 5) return '5m+ ago';
  return `${m}m ago`;
}

// v13 — the "Updated X ago" freshness indicator. Reads the provider's
// lastUpdatedAt and self-ticks once a second (≤2s granularity, AC-004) so the
// label counts up in real time without any new fetch. Renders nothing until the
// first successful load (or when no provider is present — isolated tests).
//
// SPEC-ui-quick-wins §3.2 / AC-004..AC-006 — it is also the refresh control:
// a click (or Enter/Space, it is a native button) calls the provider's
// refresh(), the same call as the health panel's "Retry now", de-duped there
// (AC-005). While it runs the label reads "Refreshing…" and is aria-busy and
// aria-disabled. aria-disabled, not `disabled`, so a keyboard user's focus
// stays on it instead of falling to <body>; a click while busy is ignored.
// The outcome is spoken through a polite live region. The counter resets only
// on "refreshed": the provider reloads only then (SPEC-v24 §12.3). Kids never
// get here (the kid header has no freshness label, and the POST is
// kid-forbidden).
const REFRESH_WORDS: Record<RefreshOutcome, string> = {
  refreshed: 'Status refreshed',
  unreachable: "Couldn't reach the status source",
  'still-stale': 'Checked — nothing newer yet',
};

function LastUpdated() {
  const ctx = useServicesContext();
  // #977 r2 — a time only once the list has loaded: a failed first load has
  // nothing fresh to stamp.
  const lastUpdatedAt = loadStatusOf(ctx) === 'ready' ? (ctx?.lastUpdatedAt ?? null) : null;
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  // The "Updated …" part of the accessible name, frozen while the button has
  // focus: the visible text ticks every second, and a focused control whose
  // name keeps changing is re-announced by some screen readers. null = not
  // focused (the name follows the live label).
  const [heldAgo, setHeldAgo] = useState<string | null>(null);

  useEffect(() => {
    if (lastUpdatedAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [lastUpdatedAt]);

  // A refresh that lands resets lastUpdatedAt; re-read the clock at once so
  // the label says "just now" without waiting for the next tick. A held name
  // moves with it: the data really did change.
  useEffect(() => {
    setNow(Date.now());
    if (lastUpdatedAt != null) setHeldAgo((h) => (h === null ? null : formatUpdatedAgo((Date.now() - lastUpdatedAt) / 1000)));
  }, [lastUpdatedAt]);

  async function onRefresh() {
    if (!ctx || busy) return;
    setBusy(true);
    setSaid('');
    let outcome: RefreshOutcome;
    try {
      outcome = await ctx.refresh();
    } catch {
      outcome = 'unreachable';
    }
    setBusy(false);
    setSaid(REFRESH_WORDS[outcome]);
  }

  if (lastUpdatedAt == null) return null;
  const ago = formatUpdatedAgo((now - lastUpdatedAt) / 1000);
  return (
    <>
      <button
        type="button"
        data-testid="status-last-updated"
        aria-label={busy ? 'Refreshing status' : `Updated ${heldAgo ?? ago}. Refresh status`}
        onFocus={() => setHeldAgo(ago)}
        onBlur={() => setHeldAgo(null)}
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
        title="Refresh status"
        onClick={() => void onRefresh()}
        className="hidden min-h-[44px] cursor-pointer whitespace-nowrap rounded-md px-1.5 text-xs text-muted-foreground transition hover:text-foreground hover:underline aria-disabled:cursor-progress aria-disabled:no-underline sm:inline"
      >
        {busy ? 'Refreshing…' : `Updated ${ago}`}
      </button>
      <span data-testid="status-refresh-live" role="status" aria-live="polite" className="sr-only">
        {said}
      </span>
    </>
  );
}

// v7 §6.1 — the decluttered top bar: a "homepad" wordmark (--link text) on the left
// and the single avatar UserMenu on the right. v8 §4.2 slots the launcher
// trigger between them (wordmark · search · avatar). v13 adds a small "Updated X
// ago" freshness label next to the avatar. The sticky/blur bar chrome is
// retained; everything else that used to live here moved into the menu.
// v17 — the header alert bell. Quiet at rest (no badge at 0 unread); a numeric
// bubble appears at ≥1, capped at "99+". Sits between the ⌘K trigger and the
// avatar (AC-001). aria-label carries the unread count for screen readers
// (AC-002). `bellRef` lets Home restore focus here when the panel closes.
function AlertBell({
  count,
  onClick,
  bellRef,
}: {
  count: number;
  onClick: () => void;
  bellRef?: React.Ref<HTMLButtonElement>;
}) {
  const label = count > 0 ? `Alert history, ${count} unread` : 'Alert history';
  // SPEC-design-system-v2-migration R3 — a ghost icon button. One shape per
  // control (spec §3.1): the unread count is a number in the button's corner,
  // not a pill inside it, and it is placed absolutely so the button never
  // changes size when a count appears (AC-D03).
  return (
    <Button
      ref={bellRef}
      variant="ghost"
      size="icon"
      data-testid="alert-bell"
      aria-label={label}
      onClick={onClick}
      className="alert-bell relative size-11 rounded-full text-muted-foreground hover:text-foreground"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="alert-bell-glyph size-5">
        <path
          d="M10 2a5 5 0 00-5 5v2.6l-1.1 2.2A1 1 0 004.8 14h10.4a1 1 0 00.9-1.4L15 9.6V7a5 5 0 00-5-5zm0 16a2.5 2.5 0 002.45-2h-4.9A2.5 2.5 0 0010 18z"
          fill="currentColor"
        />
      </svg>
      {count > 0 && (
        <span
          data-testid="alert-bell-badge"
          aria-hidden="true"
          className="alert-bell-badge pointer-events-none absolute right-1 top-1 text-xs font-bold leading-none text-danger-text"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Button>
  );
}

// SPEC-kid-accounts — favorites are per-user and a kid may set them (D3), but
// v29 makes the ★ a control only in a deliberate mode, so a stray tap on an
// iPad can't silently unpin. Kids have no Gear to reach "Arrange apps", so the
// mode gets this one toggle. For a non-admin the mode grants the ★ and nothing
// else (AppGrid: `editing` stays admin-only), so it can't offer a write that
// would 403.
function KidFavoritesToggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  // SPEC-design-system-v2-migration R3 — pressed recolours the whole button
  // (the favourites amber, fill and glyph) and the star fills; same box either
  // way (spec §3.1).
  return (
    <Button
      variant="ghost"
      size="icon"
      data-testid="kid-favorites-toggle"
      aria-pressed={on}
      aria-label="Pick favorites"
      title={on ? 'Done picking favorites' : 'Pick favorites'}
      onClick={onClick}
      className="kid-fav-toggle size-11 rounded-full text-muted-foreground hover:text-foreground aria-pressed:bg-warning aria-pressed:text-warning-foreground aria-pressed:hover:bg-warning aria-pressed:hover:text-warning-foreground"
    >
      {/* SPEC-edit-mode-controls AC-033 — the tiles' star icon. */}
      <StarIcon filled={on} size={20} />
    </Button>
  );
}

export default function AppHeader({
  user,
  editMode = false,
  onToggleEdit = () => {},
  onGearArrange,
  onOpenLibrary = () => {},
  onOpenCustomAppForm = () => {},
  onOpenAdminSettings,
  onOpenMySettings,
  onOpenAccounts,
  onLogout,
  alertCount,
  onAlertClick,
  bellRef,
}: {
  user: User;
  editMode?: boolean;
  onToggleEdit?: () => void;
  // The edit (pencil) menu's "Arrange apps": the same toggle, marked as coming from the
  // menu so App can hand focus to the arrange controls (defaults to onToggleEdit).
  onGearArrange?: () => void;
  onOpenLibrary?: () => void;
  onOpenCustomAppForm?: () => void;
  onOpenAdminSettings: () => void;
  onOpenMySettings: () => void;
  onOpenAccounts?: () => void;
  onLogout: () => void;
  alertCount: number;
  onAlertClick: () => void;
  bellRef?: React.Ref<HTMLButtonElement>;
}) {
  const isAdmin = user.role === 'admin';
  // SPEC-kid-accounts UX §5 — the kid header is the wordmark, ⌘K and the kid's
  // menu. No Gear (edit mode, Add apps, Add custom app), no alert bell and no
  // freshness label: a child has nothing to act on there. The one personal
  // write a kid has, favorites (D3), gets its own toggle.
  const isKid = user.role === 'kid';

  // Start fetching the menus' chunk now, in parallel with the dashboard's data.
  useEffect(() => {
    // A failed prefetch is not an error here: the slot's own boundary shows it
    // when the menu renders.
    loadUserMenu().catch(() => undefined);
    if (!isKid) loadGearMenu().catch(() => undefined);
  }, [isKid]);

  return (
    // SPEC-design-system-v2-migration R3 (U-6) — the top bar floats 16px in
    // (8px on a phone) with a rounded rim: the one glass surface (Caleb's
    // decision 1; theme-base's `.glass`: --glass-bg, its border, blur and
    // saturate, elevation; solid under reduced transparency, index.css). The
    // sticky header itself is transparent so the page shows
    // around the bar.
    <header data-testid="app-header" className="pointer-events-none sticky top-0 z-20 px-2 pt-2 sm:px-4 sm:pt-4">
      {/* 16.5.1 / #774 — the search trigger sits on the row's true centre:
          both sides are flex-1 so they claim equal space; from 640 up a side
          never shrinks below its content, so the pill moves off centre only
          when a side needs the room. Phones keep min-w-0 on the wordmark's
          side (#405); there the pill is icon-only. An adult's controls never
          shrink below their content, at any width: at 360 they did, and the
          pencil sat 7px over the search pill (SPEC-header-menus-clarity
          AC-012). The pill gives way to the left instead, and the wordmark
          clips ("homep…") when the controls need more room still (320 wide,
          or a failed menu's reload + Sign out), rather than draw over the
          pill. A kid's side is as it was (D-6): its name truncates, so it may
          still shrink on a phone. */}
      {/* The header around the bar is see-through and passes clicks through
          to what scrolls under it; only the bar takes them (#869 review). */}
      <div className={`${CONTENT_WIDTH} glass pointer-events-auto flex items-center gap-2 rounded-2xl px-3 py-1.5 sm:gap-3 sm:px-4`}>
        <div className="flex min-w-0 flex-1 items-center sm:min-w-fit">
          <span className="wordmark truncate">homepad</span>
        </div>
        <LauncherTrigger />
        <div
          className={`flex flex-1 items-center justify-end gap-1 sm:gap-2 ${isKid ? 'min-w-0 sm:min-w-fit' : 'min-w-fit'}`}
        >
          {isKid ? (
            <KidFavoritesToggle on={editMode} onClick={onToggleEdit} />
          ) : (
            <>
              <LastUpdated />
              <ChunkErrorBoundary fallback={<MenuLoadFailed label="Edit dashboard" />}>
                <Suspense
                  fallback={
                    <TriggerPlaceholder label="Edit dashboard">
                      <EditPencilIcon />
                    </TriggerPlaceholder>
                  }
                >
                  <GearMenu
                    isAdmin={isAdmin}
                    editMode={editMode}
                    onAddApps={onOpenLibrary}
                    onAddCustomApp={onOpenCustomAppForm}
                    onToggleEdit={onGearArrange ?? onToggleEdit}
                  />
                </Suspense>
              </ChunkErrorBoundary>
              <AlertBell count={alertCount} onClick={onAlertClick} bellRef={bellRef} />
            </>
          )}
          <ChunkErrorBoundary fallback={<MenuLoadFailed label="Account menu" onLogout={onLogout} iconOnPhone={!isKid} />}>
            <Suspense
              fallback={
                <TriggerPlaceholder label="Account menu" kid={isKid}>
                  {isKid ? (
                    <KidTriggerFace user={user} />
                  ) : (
                    <Avatar initials={userInitials(user)} color={user.avatarColor} size={32} decorative />
                  )}
                </TriggerPlaceholder>
              }
            >
              <UserMenu
                user={user}
                onOpenAdminSettings={onOpenAdminSettings}
                onOpenMySettings={onOpenMySettings}
                onOpenAccounts={onOpenAccounts}
                onLogout={onLogout}
              />
            </Suspense>
          </ChunkErrorBoundary>
        </div>
      </div>
    </header>
  );
}
