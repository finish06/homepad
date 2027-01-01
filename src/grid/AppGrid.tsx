import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { safeHref } from '../lib/safeUrl';
import Modal from '../ui/Modal';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  type SortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  categories as fetchCategories,
  createCategory,
  deleteCategory,
  deleteService,
  getCollapsedCategories,
  renameCategory,
  saveTilesAcross,
  setCategoryOrder,
  setCollapsedCategories,
  setFavorite,
  setLayout,
  services as fetchServices,
  type Category,
  type Service,
  type ServiceStatus,
  type UptimeCheck,
} from '../api';
import {
  acrossOf,
  boxesFromData,
  favoritesBox,
  isCategoryBox,
  isFavoritesBox,
  moveCategory,
  spanOf,
  type Box,
} from './appGridLayout';
import { useBoxPack, type PackBox } from './useBoxPack';
import { iconSrc, initialBadge } from '../lib/icons';
import { useServicesContext } from '../services';
import { loadStatusOf } from '../loadStatus';
import {
  cancelPendingShapeWrite,
  FALLBACK_SHAPE,
  readShape,
  scheduleShapeWrite,
  shapeKey as keyOfShape,
  shapeOf,
  type GridShape,
} from './gridShapeCache';
import { STATUS_LABEL, countPhrase, groupBadge, isDown, statusLine } from '../lib/statusBands';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { StatusMeter, type MeterState } from '@/components/local/status-meter';
import ChunkErrorBoundary from '../ui/ChunkErrorBoundary';
import { reloadPage } from '../lib/reload';
import { findBox, findCopyWrap, findTileWrap, firstTileLink, focusFallback, focusSpotOf, forgetOnRealBlur, type FocusSpot } from '../lib/focusKeep';
import { useResolvedTheme } from '../theme/theme';
import { type TileDensity } from './tileDensity';
import { CHECK_RESULT, checkResult, fmtUptime, formatLatency, statusButtonName, tileStatusParts } from './tileStatus';
import { widgetLine, type WidgetLine } from '../widgets/format';
import { ShowWidgetsContext } from '../widgets/context';
import { TOAST_SURFACE, ToastGlyph } from '../alerts/toastSurface';
import { ChevronDownIcon, GripIcon, ICON_SIZE, MoreIcon, PencilIcon, StarIcon } from '@/components/local/icons';
import { acrossPhrase, BOX_MENU_BUTTON } from './boxMenuShared';

// v14.0.1 optimize — both overlays mount only on a user action (open a tile's
// Edit modal, or open a clickAction='iframe' tile), never during the grid's
// initial render, so they are code-split into their own async chunks. Suspense
// fallback is null: each renders its own fixed backdrop, so the sub-frame gap
// before its small chunk resolves is imperceptible.
const TileEditModal = lazy(() => import('./TileEditModal'));
const IframeOverlay = lazy(() => import('./IframeOverlay'));
// SPEC-tile-status-history D-11 — the status panel is its own chunk, fetched
// when the browser is idle after the grid paints (for the people who get it:
// never a kid, Q2), and on the first press if that hasn't happened yet.
const loadStatusPanel = () => import('./StatusPanel');
const StatusPanel = lazy(loadStatusPanel);
// SPEC-edit-mode-controls D-8 — the box menu (`⋯`) is its own chunk, fetched
// when an admin starts arranging. It shares Base UI's menu code with the Gear
// menu's chunk, which the header has usually loaded already.
const loadBoxMenu = () => import('./BoxMenu');
const BoxMenu = lazy(loadBoxMenu);

// SPEC-tile-status-history — what a tile needs to draw its status as a
// button: whether this person gets the panel at all (not a kid, not while
// arranging: AC-006, AC-032), which tile's panel is open (D-8: one at a
// time, a Favorites copy apart from its original, D-12), and how to toggle it.
// A context, so the boxes between the grid and the tile don't carry it.
type StatusPanelCtx = {
  canOpen: boolean;
  openKey: string | null;
  popupId: string;
  toggle: (service: Service, copy: boolean, anchor: HTMLButtonElement) => void;
  // A status button is going away (its tile unmounted, or it was replaced by
  // a density change): the panel anchored to it closes.
  release: (anchor: HTMLButtonElement) => void;
};
const StatusPanelContext = createContext<StatusPanelCtx>({ canOpen: false, openKey: null, popupId: '', toggle: () => {}, release: () => {} });
const statusKey = (id: string, copy: boolean) => `${id}:${copy ? 'copy' : 'tile'}`;

// AppGrid (SPEC-app-grid, Amendment A1) — the primary dashboard layout: glass
// boxes (= categories) that pack left→right with flex-wrap. Each box's width
// (a 3/4/6/12 span) drives ONLY its floor width via one `--w` CSS variable; the tool tiles
// inside are a FIXED 190px auto-fill track, so a tile is the same width in every
// box (Caleb's invariant, AC-001-A1). The flex-wrap page pack and the ≤640px
// 2-column cap are pure CSS (index.css `.app-grid`). This component owns the data
// fetch, the admin box menu (SPEC-edit-mode-controls), and the Add box dialog. It replaces the v14
// floating-panel Catalog layout (§2).

// SPEC-group-header-collapse §3.5 — the collapse set's helpers.
const NO_IDS: ReadonlySet<string> = new Set();
const COLLAPSE_GET_TIMEOUT_MS = 3000;
const COLLAPSE_SAVE_FAILED = "Couldn't save. Try again.";
// SPEC-favorites-recents §4.1 — the box an app really lives in: never the
// Favorites box, whose tiles are copies. Locate and the removal's focus plan
// both ask this.
function ownBox(boxes: Box[], id: string): Box | undefined {
  return boxes.find((b) => !isFavoritesBox(b) && b.tools.some((t) => t.id === id));
}

// SPEC-favorites-recents §4.3 (OQ-12) and Kare 2.5.
export const FAVORITE_SAVE_FAILED = "Couldn't save your favorite. Try again.";
const FAVORITES_ONLY_YOU_ID = 'favorites-only-you';
const COLLAPSE_NOT_LOADED = "Couldn't load your saved groups, so folds won't be saved this time.";
// The grid toast's kinds: how each is read, and its edge colour. A 'notice' is
// visual only: its words go out once through the grid's announcer, after the
// fold message (SPEC-group-header-collapse §3.5, AC-008), so it is not read
// twice and never cuts in.
const TOAST_KINDS = {
  success: { live: 'polite', tone: 'success' },
  error: { live: 'assertive', tone: 'danger' },
  notice: { live: 'off', tone: 'warning' },
} as const;
type ToastKind = keyof typeof TOAST_KINDS;

// pruneIds keeps only the ids of boxes on screen (`ids`; null = not loaded yet,
// keep all). Returns `set` itself when nothing was dropped.
function pruneIds(set: ReadonlySet<string>, ids: ReadonlySet<string> | null): ReadonlySet<string> {
  if (!ids) return set;
  const kept = [...set].filter((id) => ids.has(id));
  return kept.length === set.size ? set : new Set(kept);
}

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

// §3.4 — what the live region says when a box folds.
function collapsedMessage(box: Box): string {
  const n = box.tools.length;
  if (n === 0) return `${box.title} collapsed. 0 apps.`;
  return `${box.title} collapsed. ${countPhrase(n)}: ${statusLine(box.tools.map((t) => t.status))}.`;
}

export default function AppGrid({
  isAdmin,
  editMode = false,
  showUptimeDisplay = true,
  density = 'large',
  userId,
  onAddToBox,
  dashboardEmpty = false,
  isKid = false,
  attentionOnly = false,
  locate = null,
  onLocated,
  // api.ts's DEFAULT_STATUS_DEGRADED_MS; a literal, as test doubles of ../api omit it.
  statusDegradedMs = 1000,
  addBoxOpen = false,
  onAddBoxClose,
}: {
  isAdmin: boolean;
  editMode?: boolean;
  // cap6 — the global admin toggle for the per-tile uptime line. Defaults to ON
  // (opt-out) so existing callers and the pre-fetch initial render are unchanged.
  showUptimeDisplay?: boolean;
  // SPEC-tile-density — the active tile density. Defaults to 'large' (the legacy
  // vertical tile) so an isolated render (tests) is unchanged; the real app passes
  // the persisted value (Compact by default) from Home. Drives a data-density tag
  // on the grid that the CSS keys the compact/list tile reshape off, and gates the
  // per-tile status line (rendered only in compact/list).
  density?: TileDensity;
  // SPEC-dashboard-empty-loading §3.1 — whose skeleton shape to read and write.
  // Without it (isolated renders) the grid neither reads nor writes the cache.
  userId?: string;
  // §3.4 — an admin's empty-box button opens the App-level Library with that
  // box as its target. App.tsx owns the Library and the focus return.
  onAddToBox?: (box: { id: string; title: string }, opener: HTMLButtonElement) => void;
  // §3.5 — App.tsx's one answer to "is a dashboard empty state showing". While
  // it is, the admin's box buttons hide (OQ-3) and the member's box line drops
  // its "Ask an admin" (AC-021). AppGrid never works this out itself.
  dashboardEmpty?: boolean;
  // SPEC-group-header-collapse §3.5, §3.7 — a kid sees the header's pill, bar
  // and badge but no chevron, and the grid makes no collapse request for a kid.
  isKid?: boolean;
  // SPEC-health-triage §4.4 — "Show only these": draw only the tiles that are
  // down or slow. Session state in App; nothing here saves it.
  attentionOnly?: boolean;
  // §4.3 — a health chip press: find this service's tile, unfold its box if
  // needed, scroll, focus and mark it. `seq` makes a repeat press a new request.
  locate?: { serviceId: string; seq: number } | null;
  // Told once a `locate` request has been handled (found or not), so App can
  // clear it and a grid remounted by key never replays it.
  onLocated?: (seq: number) => void;
  // SPEC-tile-status-history AC-017 — the "Slow" threshold the status panel
  // names ("Slow means over 1 s"), from GET /api/system/config.
  statusDegradedMs?: number;
  // SPEC-edit-mode-controls AC-021 (Q3 = A) — the Add box dialog opens from
  // the arrange toolbar in App; the grid owns the dialog and the create, and
  // tells App when it closes (App returns focus to the toolbar's button).
  addBoxOpen?: boolean;
  onAddBoxClose?: () => void;
}) {
  // Services come from the shared provider (the SAME array the launcher + live
  // poll use — §3/A12); AppGrid self-fetches only when rendered without a
  // provider (isolated tests). Categories (box list + widths) AppGrid owns.
  const ctx = useServicesContext();
  const [cats, setCats] = useState<Category[]>([]);
  const [catsLoaded, setCatsLoaded] = useState(false);
  const [ownSvcs, setOwnSvcs] = useState<Service[] | null>(null);
  // aria-live announcement for the drag-to-reorder a11y path (mirrors the old
  // Catalog category reorder — §10/A7).
  const [announce, setAnnounce] = useState('');
  const gridTheme = useResolvedTheme();
  // v21 — the tile whose edit modal is open (with the pencil that opened it, for
  // focus return, AC-013), plus a small imperative toast for Save success/error
  // (AC-014/015). editMode is admin-only upstream, so the pencil never renders
  // for a non-admin — the modal is unreachable without the affordance.
  const [editTarget, setEditTarget] = useState<{ service: Service; opener: HTMLElement | null } | null>(null);
  const [toast, setToastState] = useState<{ msg: string; kind: ToastKind } | null>(null);
  // The toast on screen, current as soon as it is set (not a render later), so
  // a toggle in the same batch as another toast still sees the slot taken.
  const toastRef = useRef(toast);
  const setToast = useCallback((next: { msg: string; kind: ToastKind } | null) => {
    toastRef.current = next;
    setToastState(next);
  }, []);
  // SPEC-group-header-collapse §3.5 — the "folds won't be saved" notice. The
  // first fold after a failed load says it once, in the grid's announcer (the
  // only live region for it). Its toast is visual only and never goes over
  // another toast (the grid has one slot): it waits and shows when that one goes.
  const notLoadedTold = useRef(false);
  const notLoadedToastWaiting = useRef(false);
  // v23 — the service whose IframeOverlay is open (clickAction='iframe'), or null.
  const [iframeTarget, setIframeTarget] = useState<Service | null>(null);
  const openIframe = useCallback((service: Service) => setIframeTarget(service), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => {
      if (notLoadedToastWaiting.current) {
        notLoadedToastWaiting.current = false;
        setToast({ msg: COLLAPSE_NOT_LOADED, kind: 'notice' });
      } else {
        setToast(null);
      }
    }, 3500);
    return () => clearTimeout(t);
  }, [toast, setToast]);

  // Sensors for box drag-to-reorder (Edit Dashboard). Pointer with an 8px
  // activation so a click on a width button still registers; touch with a
  // press-hold so a drag doesn't fight page scroll; keyboard (the REQUIRED a11y
  // path) with the sortable coordinate getter. Same recipe as the retired Catalog.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    let alive = true;
    fetchCategories().then((c) => {
      if (!alive) return;
      setCats(c);
      setCatsLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (ctx) return; // provider owns the services load
    let alive = true;
    fetchServices().then((s) => alive && setOwnSvcs(s));
    return () => {
      alive = false;
    };
  }, [ctx]);

  // SPEC-group-header-collapse §3.5 — the folded boxes, saved per user through
  // GET/PUT /api/me/collapsed-categories. Two sets: `confirmed` is the last set
  // the server accepted; `desired` is what the screen shows. Refs hold the live
  // values for the PUT loop; `desired` state re-renders the grid.
  //
  // `collapsedReady` turns true when the GET settles (any outcome) or after
  // COLLAPSE_GET_TIMEOUT_MS, whichever is first; a later reply is ignored for
  // this mount. A kid sends no request: ready at once, nothing folded.
  //
  // `collapsedLoaded` is true only when the GET returned a set (empty
  // included) in time. Without it the server's set is unknown, so toggles fold
  // on screen but no PUT goes out for the rest of this mount: a PUT would
  // replace the saved set with whatever this screen shows (§3.5).
  const [collapsedReady, setCollapsedReady] = useState(isKid);
  const [desired, setDesiredState] = useState<ReadonlySet<string>>(NO_IDS);
  const desiredRef = useRef<ReadonlySet<string>>(NO_IDS);
  const confirmedRef = useRef<ReadonlySet<string>>(NO_IDS);
  const putInFlight = useRef(false);
  // A kid's set is known (always empty, §3.7), so it counts as loaded.
  const [collapsedLoaded, setCollapsedLoaded] = useState(isKid);
  // The ids of the boxes on screen, once loaded (null before): what a set is
  // pruned to.
  const boxIdsRef = useRef<ReadonlySet<string> | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const showDesired = useCallback((next: ReadonlySet<string>) => {
    desiredRef.current = next;
    setDesiredState(next);
  }, []);

  useEffect(() => {
    if (isKid) return;
    let done = false;
    const finish = (ids: string[] | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ids) setCollapsedLoaded(true);
      if (ids && ids.length > 0) {
        const set = new Set(ids);
        confirmedRef.current = set;
        showDesired(set);
      }
      setCollapsedReady(true);
    };
    // request() has no timeout of its own, so the grid bounds the wait here.
    const timer = setTimeout(() => finish(null), COLLAPSE_GET_TIMEOUT_MS);
    // In parallel with the categories fetch. Any failure, a throw included,
    // means "all expanded".
    Promise.resolve()
      .then(() => getCollapsedCategories())
      .then(finish, () => finish(null));
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [isKid, showDesired]);

  // One PUT at a time, always the whole `desired` set. On success `confirmed`
  // becomes the sent set (pruned to the boxes on screen) and, if the screen has
  // moved on meanwhile, one follow-up PUT sends the newer set; a success never
  // changes the screen. On failure the screen goes back to `confirmed`, any
  // follow-up is dropped (newer toggles included) and the grid toast says so
  // once. An unmounted grid sends nothing more: after a sign-out its queued
  // set must never go out under the next user's session.
  const flushCollapsed = useCallback(() => {
    if (putInFlight.current) return;
    putInFlight.current = true;
    const run = async () => {
      try {
        for (;;) {
          if (!aliveRef.current) return;
          // Only ids of boxes on screen go out (§3.5).
          const sent = pruneIds(desiredRef.current, boxIdsRef.current);
          const ok = await Promise.resolve()
            .then(() => setCollapsedCategories([...sent]))
            .catch(() => false);
          if (!ok) {
            if (aliveRef.current) {
              showDesired(confirmedRef.current);
              setToast({ msg: COLLAPSE_SAVE_FAILED, kind: 'error' });
            }
            return;
          }
          const ids = boxIdsRef.current;
          confirmedRef.current = pruneIds(sent, ids);
          // Boxes may have changed while the PUT was out, so both sides are
          // pruned again; an id no longer on screen can't keep the loop going.
          if (sameIds(pruneIds(desiredRef.current, ids), confirmedRef.current)) return;
        }
      } finally {
        putInFlight.current = false;
      }
    };
    void run();
  }, [showDesired, setToast]);

  const svcs = ctx ? ctx.items : ownSvcs;
  // #977 r2 — the provider's load state, not `svcs === null`: a failed first
  // load has no list either, but nothing is loading then. Self-fetching (no
  // provider) keeps its own list's answer.
  const loadState = ctx ? loadStatusOf(ctx) : ownSvcs === null ? 'loading' : 'ready';
  const loadFailed = loadState === 'error';
  // SPEC-dashboard-empty-loading §3.2 — the ONE loading flag. The skeleton shows
  // exactly while it is true. SPEC-group-header-collapse §3.5 widens it with
  // `!collapsedReady`, so a folded box never draws open first. Nothing else may
  // add a second loading state. #977 — it also holds while the first load has
  // failed, so nothing derives boxes (or prunes folds) from a list that isn't
  // there; the render below then draws nothing instead of the skeleton.
  const loading = !catsLoaded || loadState !== 'ready' || !collapsedReady;

  // §3.1 — the skeleton draws the last shape this device showed this user, read
  // once on mount; another user's, a bad or a missing entry draws the fallback.
  const [cachedShape] = useState<GridShape | null>(() => readShape(userId));
  // The category boxes (Uncategorized included): what folds are pruned to.
  const boxes = loading ? [] : boxesFromData(cats, svcs ?? []);
  // SPEC-favorites-recents §4.1 — the Favorites box, first when it has apps
  // (AC-001). `allBoxes` is what the page lays out and the skeleton caches.
  const favBox = loading ? null : favoritesBox(boxes);
  const allBoxes = favBox ? [favBox, ...boxes] : boxes;
  // §3.4, §3.6 — a box can fold only outside arrange mode (any user; admin
  // editing implies it), and Uncategorized never folds. While arranging every
  // box shows open and the saved set stays as it is. SPEC-health-triage §4.4 —
  // the same while "Show only these" is on (App owns the rule that arranging
  // turns it off): every box draws open and no fold can be saved.
  // The Favorites box never folds either (OQ-10): isCategoryBox.
  const foldable = (b: Box) => !editMode && !attentionOnly && isCategoryBox(b);
  const isCollapsed = (b: Box) => foldable(b) && desired.has(b.id);
  // SPEC-health-triage §4.4 — the filtered view: only isDown tiles, boxes with
  // none left out. Arranging wins (App turns the filter off first; this is the
  // belt to that). `boxes` stays the full list: the fold pruning and the
  // skeleton shape must never see the filtered one. The Favorites box is
  // hidden while filtered, so a down app shows once (§4.2, AC-007).
  const viewBoxes = attentionOnly
    ? boxes.map((b) => ({ ...b, tools: b.tools.filter((t) => isDown(t.status)) })).filter((b) => b.tools.length > 0)
    : allBoxes;
  const ownBoxOf = (id: string) => ownBox(viewBoxes, id);
  // §3.5 — prune both sets to the boxes on screen whenever those change (a box
  // deleted, a grid reload). Pruning alone never sends a PUT.
  const boxIdsKey = loading ? null : boxes.map((b) => b.id).join('\n');
  useEffect(() => {
    if (boxIdsKey === null) return;
    const ids = new Set(boxIdsKey.split('\n'));
    boxIdsRef.current = ids;
    confirmedRef.current = pruneIds(confirmedRef.current, ids);
    const next = pruneIds(desiredRef.current, ids);
    if (next !== desiredRef.current) showDesired(next);
  }, [boxIdsKey, showDesired]);
  // `byLocate`: a health chip opened the box (SPEC-health-triage §4.3). It is
  // saved and announced like the chevron, but the "folds won't be saved"
  // notice is for a fold the user made, so a locate never shows it.
  const toggleCollapsed = useCallback(
    (box: Box, byLocate = false) => {
      // A locate scrolls to its tile itself; holding the header would undo it.
      if (!byLocate) holdBox(box.id);
      const next = new Set(desiredRef.current);
      const collapsing = !next.has(box.id);
      if (collapsing) next.add(box.id);
      else next.delete(box.id);
      showDesired(next);
      const said = collapsing ? collapsedMessage(box) : `${box.title} expanded.`;
      if (collapsedLoaded) {
        setAnnounce(said);
        flushCollapsed();
      } else if (!byLocate && !notLoadedTold.current) {
        notLoadedTold.current = true;
        setAnnounce(`${said} ${COLLAPSE_NOT_LOADED}`);
        if (toastRef.current) notLoadedToastWaiting.current = true;
        else setToast({ msg: COLLAPSE_NOT_LOADED, kind: 'notice' });
      } else {
        setAnnounce(said);
      }
    },
    [showDesired, flushCollapsed, collapsedLoaded, setToast],
  );
  // §3.1 / AC-006 — write the rendered shape, debounced, whenever it changes.
  // Not while loading, and not while arranging: every box then shows open, which
  // is not the shape the next load draws. Turning arranging off re-runs this with
  // the view shape. The cleanup cancels a pending write on a newer shape (the
  // debounce), on arranging turning on, and on unmount. The compact key is the
  // change signal: a re-render with the same shape keeps the same key, so no
  // write; the ref hands the effect the shape that key was made from.
  // SPEC-group-header-collapse AC-018 — the real folded state goes in too.
  // SPEC-favorites-recents §4.6 — the Favorites box goes in as a normal box.
  const shape = loading ? null : shapeOf(allBoxes, isCollapsed);
  const shapeKey = shape ? keyOfShape(shape) : '';
  const shapeRef = useRef(shape);
  shapeRef.current = shape;
  // §3.5 — and not after a failed or timed-out GET: the folds on screen are
  // not the saved set, and the shape has no box ids to mix the two by. The
  // cache keeps the last shape drawn from a real load; the next one rewrites it.
  // SPEC-health-triage AC-013 — nor while filtered: the next load's skeleton
  // must be the full grid.
  const canWriteShape = !!userId && !editMode && collapsedLoaded && !attentionOnly;
  useEffect(() => {
    if (!canWriteShape || !userId || !shapeKey || !shapeRef.current) return;
    scheduleShapeWrite(userId, shapeRef.current);
    return () => cancelPendingShapeWrite();
  }, [canWriteShape, userId, shapeKey]);

  // v29 — TWO derived flags, not two modes. `editMode` is still the single piece
  // of session state; these split it by WHO the affordance belongs to, which is
  // the boundary OQ-3 left open.
  //
  //   arranging = any user  -> personal affordances (the ★; per-user favorites)
  //   editing   = admin only -> shared-catalog affordances (box drag, canManage,
  //                             the tile pencil)
  //
  // The split is load-bearing, not tidiness: category order, category CRUD and
  // tile edit are all `requireAdmin` server-side, so handing a non-admin those
  // controls would offer a drag that silently 403s on save.
  const arranging = editMode;
  const editing = isAdmin && editMode;

  // SPEC-edit-mode-controls D-8 — fetch the box menu's chunk as arranging
  // starts, so `⋯` is ready by the time anyone reaches it. Admins only: no one
  // else gets the menu.
  useEffect(() => {
    if (editing) loadBoxMenu().catch(() => undefined);
  }, [editing]);

  // SPEC-tile-status-history — the one open status panel (D-8): which app, from
  // which copy of its tile (D-12), and the status button that opened it (the
  // popover's anchor and where focus returns). A kid never gets one (Q2,
  // AC-032), and arranging makes the status inert (AC-006, D-7).
  const canOpenStatus = !isKid && !arranging;
  const [statusOpen, setStatusOpen] = useState<{ id: string; copy: boolean; anchor: HTMLButtonElement } | null>(null);
  const statusPopupId = useId();
  const toggleStatus = useCallback((service: Service, copy: boolean, anchor: HTMLButtonElement) => {
    setStatusOpen((cur) => (cur && cur.id === service.id && cur.copy === copy ? null : { id: service.id, copy, anchor }));
  }, []);
  const releaseStatus = useCallback((anchor: HTMLButtonElement) => {
    setStatusOpen((cur) => (cur && cur.anchor === anchor ? null : cur));
  }, []);
  const statusCtx = useMemo<StatusPanelCtx>(
    () => ({
      canOpen: canOpenStatus,
      openKey: statusOpen ? statusKey(statusOpen.id, statusOpen.copy) : null,
      popupId: statusPopupId,
      toggle: toggleStatus,
      release: releaseStatus,
    }),
    [canOpenStatus, statusOpen, statusPopupId, toggleStatus, releaseStatus],
  );
  // The live Service (D-3: the panel updates in place on each poll). The panel
  // closes when its app is gone or the status stopped being a button here;
  // when its status button goes away (a filter hid the tile, its box folded,
  // the density changed), the button's tile releases it (ToolLink).
  const statusService = statusOpen && canOpenStatus ? (svcs ?? []).find((s) => s.id === statusOpen.id) : undefined;
  useEffect(() => {
    if (statusOpen && !statusService) setStatusOpen(null);
  }, [statusOpen, statusService]);
  // D-11 — prefetch the panel's chunk once the grid has painted, when the
  // browser is idle. Never for a kid: no panel code is loaded (AC-032).
  useEffect(() => {
    if (isKid || loading) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    const run = () => void loadStatusPanel().catch(() => undefined);
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(run, { timeout: 3000 });
      return () => w.cancelIdleCallback?.(h);
    }
    const t = setTimeout(run, 200);
    return () => clearTimeout(t);
  }, [isKid, loading]);
  // SPEC-health-triage §4.3 — locate. AppGrid does it because it owns the
  // folds. The tile is looked up in its own box, never the Favorites copy.
  const gridRef = useRef<HTMLDivElement>(null);
  // SPEC-box-layout-fill §3.6 — the box a fold or a new setting acts on keeps
  // its header where it is on screen through the re-pack (AC-022, AC-023).
  const packAnchor = useRef<{ key: string; y: number; at: number } | null>(null);
  const holdBox = (id: string) => {
    const el = findBox(gridRef.current, id);
    if (el) packAnchor.current = { key: id, y: el.getBoundingClientRect().top, at: performance.now() };
  };
  // The locate rings. A tile's is one at a time (a newer locate replaces
  // it); each moved box keeps its own 2 s (§3.9), so ringing one never cuts
  // another short. Both go through one helper, keyed by element, and every
  // timer is cleared on unmount (#944: the box ring's outlived the grid).
  // Off, a layout read, then on: ringing the same element again within its
  // 2 s starts the animation over.
  type Ring = { off: () => void; timer: ReturnType<typeof setTimeout> };
  const located = useRef(new Map<HTMLElement, Ring>());
  const ringedTile = useRef<HTMLElement | null>(null);
  const ring = useCallback((kind: 'tile' | 'box', el: HTMLElement, on: () => void, off: () => void) => {
    const rings = located.current;
    const stop = (e: HTMLElement) => {
      const r = rings.get(e);
      if (!r) return;
      clearTimeout(r.timer);
      r.off();
      rings.delete(e);
    };
    if (kind === 'tile') {
      if (ringedTile.current) stop(ringedTile.current);
      ringedTile.current = el;
    }
    stop(el);
    off();
    void el.offsetWidth;
    on();
    const timer = setTimeout(() => {
      off();
      rings.delete(el);
      if (ringedTile.current === el) ringedTile.current = null;
    }, 2000);
    rings.set(el, { off, timer });
  }, []);
  const [pendingLocate, setPendingLocate] = useState<{ id: string; seq: number } | null>(null);
  const locateTile = useCallback((id: string): boolean => {
    const wrap = findTileWrap(gridRef.current, id);
    if (!wrap) return false;
    scrollToTile(wrap);
    wrap.querySelector<HTMLElement>('[data-testid="tool-link"]')?.focus({ preventScroll: true });
    // The mark: a mouse click doesn't show :focus-visible, so this ring is what
    // tells a mouse user where the tile is. The wrapper's className is static
    // outside arranging, so a re-render doesn't drop the class.
    ring(
      'tile',
      wrap,
      () => wrap.classList.add('is-located'),
      () => wrap.classList.remove('is-located'),
    );
    return true;
  }, [ring]);
  useEffect(
    () => () => {
      for (const r of located.current.values()) clearTimeout(r.timer);
    },
    [],
  );
  // A press while the grid loads (a remount after an import or restore) waits
  // for it; each request runs once, and App clears it once told (onLocated),
  // so a remounted grid gets only a press no grid has handled.
  const locateSeq = locate?.seq;
  const handledSeq = useRef<number | undefined>(undefined);
  const onLocatedRef = useRef(onLocated);
  onLocatedRef.current = onLocated;
  // Every way a request ends (located, not found, arranging, dropped) goes
  // through here, so App always clears it.
  const reportLocated = (seq: number) => onLocatedRef.current?.(seq);
  useEffect(() => {
    if (!locate || loading || handledSeq.current === locate.seq) return;
    handledSeq.current = locate.seq;
    // A newer press replaces one still waiting on its unfold.
    setPendingLocate(null);
    const done = () => reportLocated(locate.seq);
    const box = ownBoxOf(locate.serviceId);
    // AC-010 — not on the page: nothing happens.
    if (!box) {
      done();
      return;
    }
    // While an admin arranges, the tiles are drag items: a focused link inside
    // one, or a mark on a wrapper the drag restyles, doesn't hold. Every box
    // is open then, so the tile is only brought into view; focus stays on the
    // chip. A member arranging has plain tiles and gets the full locate.
    if (editing) {
      const wrap = findTileWrap(gridRef.current, locate.serviceId);
      if (wrap) scrollToTile(wrap);
      done();
      return;
    }
    // AC-008 — a folded box opens first, through the chevron's own path
    // (saved, announced); the tile is located once it has drawn, and only
    // then reported handled, so a remount mid-unfold still gets the request.
    // Never folded while filtered (isCollapsed), so that step is skipped then.
    if (isCollapsed(box)) {
      toggleCollapsed(box, true);
      setPendingLocate({ id: locate.serviceId, seq: locate.seq });
      return;
    }
    locateTile(locate.serviceId);
    done();
    // Only a new request locates; a poll or a re-render must not move focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locateSeq, loading]);
  // The unfolded tile has drawn: locate it. If the unfold was undone (its
  // save failed and the fold came back) or the tile is gone, drop the request,
  // so a later unfold by hand doesn't scroll and take focus unasked.
  // Arranging started meanwhile: drop it too (a drag item is never focused
  // or marked).
  // Re-checked whenever the boxes, folds or services change, so a tile that
  // went away another way (a poll, a catalog change) drops it too, and App
  // is always told.
  useEffect(() => {
    if (!pendingLocate) return;
    const box = ownBoxOf(pendingLocate.id);
    if (editing || locateTile(pendingLocate.id) || !box || isCollapsed(box)) {
      setPendingLocate(null);
      reportLocated(pendingLocate.seq);
    }
    // viewBoxes and isCollapsed are remade each render from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLocate, desired, svcs, cats, attentionOnly, editing, locateTile]);
  // §4.4, AC-029a — what holds focus in the grid: a tile, a Favorites copy,
  // or a box's chevron or title (focusSpotOf). If a
  // commit takes it away while focus falls to <body>, focus goes to the first
  // of: that spot drawn again, the first tile left in its box, its box's
  // chevron or title, the first tile left (focusFallback):
  // - filtered (a poll removed a recovered tile, or turning the filter on hid
  //   the focused UP tile, the chevrons, a box with nothing down or the
  //   Favorites box — #812); with nothing to focus the record waits, marked
  //   `filtered`;
  // - the filter has just turned off (`filtered`): once the full grid draws,
  //   else the record is dropped;
  // - otherwise (arranging redrew the grid, a tile was removed): dropped, so
  //   it can never move focus later.
  // Never into a drag item, and never if focus moved somewhere real.
  const tileFocus = useRef<{ el: HTMLElement; spot: FocusSpot; filtered: boolean } | null>(null);
  const recordFocus = useCallback(
    (e: React.FocusEvent) => {
      const el = e.target as HTMLElement;
      const spot = focusSpotOf(el);
      tileFocus.current = spot ? { el, spot, filtered: attentionOnly } : null;
    },
    [attentionOnly],
  );
  const forgetFocus = useMemo(() => forgetOnRealBlur(tileFocus), []);
  useLayoutEffect(() => {
    const rec = tileFocus.current;
    if (!rec || rec.el.isConnected) return;
    const active = document.activeElement;
    if ((active && active !== document.body) || editing || (!attentionOnly && !rec.filtered)) {
      tileFocus.current = null;
      return;
    }
    rec.filtered = true;
    const target = focusFallback(gridRef.current, rec.spot);
    if (target) {
      tileFocus.current = null;
      target.focus({ preventScroll: true });
    } else if (!attentionOnly) {
      tileFocus.current = null;
    }
  });

  // Update the services the grid renders from. When a provider is present it owns
  // the array (the SAME one the launcher's Favorites section filters — §3/A12), so
  // a favorite flip written here shows up in the launcher live; without a provider
  // (isolated render) AppGrid owns its own copy.
  const updateSvcs = useCallback(
    (updater: (list: Service[]) => Service[]) => {
      if (ctx) ctx.setItems((cur) => (cur ? updater(cur) : cur));
      else setOwnSvcs((cur) => (cur ? updater(cur) : cur));
    },
    [ctx],
  );

  // v21 — open the edit modal for a tile, remembering the pencil that opened it.
  const openEdit = useCallback(
    (service: Service, opener: HTMLElement | null) => setEditTarget({ service, opener }),
    [],
  );
  // Close and return focus to the opening pencil (AC-013), after the modal unmounts.
  const closeEdit = useCallback(() => {
    const opener = editTarget?.opener;
    setEditTarget(null);
    if (opener) requestAnimationFrame(() => opener.focus());
  }, [editTarget]);
  // Merge a saved/live change into the shared service so the tile updates inline
  // without a reload (AC-004/007/009) — the same array the launcher reads (§3/A12).
  const patchService = useCallback(
    (id: string, partial: Partial<Service>) =>
      updateSvcs((list) => list.map((s) => (s.id === id ? { ...s, ...partial } : s))),
    [updateSvcs],
  );

  // SPEC-remove-tile §4.4 — "Remove app" from the edit dialog. The dialog
  // closes and the app leaves the shared array at once (grid, launcher,
  // Favorites); then one DELETE. On failure it goes back where it was.
  // The pencil that opened the dialog goes with the tile, so `removeFocus`
  // tells the layout effect below where focus goes once the grid has drawn:
  // the neighbour in the box's own list (not DOM order), else the box title.
  // `left` is per removal: the layout effect writes what that removal put focus
  // on, and only that removal's rollback reads it. A rollback moves focus to the
  // restored pencil only if focus is still there: anything the user did
  // meanwhile (another dialog, the search, another removal) wins. `boxId` is
  // null when no box drew the tile; '' is Uncategorized's real id. A removal
  // that lands before the last one's plan was drawn takes over its `lefts`, so
  // both removals learn where focus ended up.
  type FocusLeft = { el: Element | null };
  const removeFocus = useRef<
    | { kind: 'gone'; id: string; boxId: string | null; next: string | null; lefts: FocusLeft[] }
    | { kind: 'back'; id: string; from: Element | null }
    | null
  >(null);
  // The boxes this render drew, read at press time (a fresh array each render).
  const boxesNow = useRef(viewBoxes);
  const catsNow = useRef(cats);
  catsNow.current = cats;
  boxesNow.current = viewBoxes;
  const removeService = useCallback(
    async (id: string) => {
      // The list's entry now (icon changes from the dialog included), not the
      // dialog's opening copy: it names the toasts and is what a rollback puts
      // back. Gone already (a reload meanwhile): nothing to remove.
      const list0 = svcs ?? [];
      const at = list0.findIndex((s) => s.id === id);
      setEditTarget(null);
      if (at < 0) return;
      const snapshot = list0[at];
      // For the rollback's place: the app that followed it, so removals made
      // meanwhile don't shift it.
      const afterId = list0[at + 1]?.id;
      const box = ownBox(boxesNow.current, id);
      const i = box ? box.tools.findIndex((t) => t.id === id) : -1;
      const next = box ? (box.tools[i + 1] ?? box.tools[i - 1])?.id ?? null : null;
      const left: FocusLeft = { el: null };
      const pending = removeFocus.current;
      const lefts = pending?.kind === 'gone' ? [...pending.lefts, left] : [left];
      removeFocus.current = { kind: 'gone', id, boxId: box ? box.id : null, next, lefts };
      updateSvcs((list) => list.filter((s) => s.id !== id));
      const ok = await Promise.resolve()
        .then(() => deleteService(id))
        .catch(() => false);
      if (ok) {
        if (aliveRef.current) setToast({ msg: `${snapshot.name} removed.`, kind: 'success' });
        return;
      }
      // The rollback runs even if the grid has gone meanwhile: the provider's
      // array (launcher, Favorites) must get the app back either way.
      updateSvcs((list) => {
        if (list.some((s) => s.id === id)) return list;
        const k = afterId ? list.findIndex((s) => s.id === afterId) : -1;
        const j = k >= 0 ? k : Math.min(at, list.length);
        return [...list.slice(0, j), snapshot, ...list.slice(j)];
      });
      if (!aliveRef.current) return;
      removeFocus.current = { kind: 'back', id, from: left.el };
      setToast({ msg: `Couldn't remove ${snapshot.name}. It's back on the dashboard.`, kind: 'error' });
    },
    [svcs, updateSvcs, setToast],
  );
  // AC-006 — after a removal: the neighbour's pencil, else the box title, else
  // any pencil, tile or control left in the grid; never <body>. After a
  // rollback: the restored tile's pencil, unless focus has moved on from where
  // we left it. Both plans are one-shot: they act in the commit that draws the
  // change (the removal and the rollback are each one batched update) and are
  // dropped either way, even when no grid is drawn, so focus never jumps later.
  useLayoutEffect(() => {
    const plan = removeFocus.current;
    const grid = gridRef.current;
    if (!plan) return;
    removeFocus.current = null;
    if (!grid) return;
    const pencilOf = (id: string) =>
      findTileWrap(grid, id)?.querySelector<HTMLElement>('[data-testid="tile-edit"]') ?? null;
    if (plan.kind === 'gone') {
      const box = plan.boxId === null ? undefined : findBox(grid, plan.boxId);
      // Separate queries, not one selector list: a list returns the first match
      // in document order, which would be a box header's button, not a tile. A
      // pencil first, as on every other path, so Enter doesn't open an app.
      const target =
        (plan.next ? pencilOf(plan.next) : null) ??
        box?.querySelector<HTMLElement>('[data-testid="box-title"]') ??
        grid.querySelector<HTMLElement>('[data-testid="tile-edit"]') ??
        firstTileLink(grid) ??
        grid.querySelector<HTMLElement>('button:not([disabled]), a[href]');
      target?.focus({ preventScroll: true });
      for (const left of plan.lefts) left.el = target ?? null;
      return;
    }
    const pencil = pencilOf(plan.id);
    const active = document.activeElement;
    if (pencil && ((plan.from && active === plan.from) || !active || active === document.body)) {
      pencil.focus({ preventScroll: true });
    }
  });

  // #240 — per-tile favorite toggle (restores the control the old Catalog ⋯ menu
  // had). Optimistic pin/unpin with rollback on a failed POST/DELETE; `next` is
  // captured up front so the persist can't send a stale value (the favorites bug
  // fixed in Catalog). Mirrors into the shared services so the launcher stays live.
  //
  // SPEC-favorites-recents §4.3 — the Favorites box follows in the same render
  // (AC-008); the change is announced (AC-010), since the box is often off
  // screen; a failed save rolls back with a toast (AC-011, OQ-12). Unstarring
  // from a copy (`fromCopy`) takes the copy away, so `favFocus` tells the
  // layout effect below where focus goes (AC-012).
  const favFocus = useRef<{ next: string | null; tile: string } | null>(null);
  const onToggleFavorite = useCallback(
    async (id: string, fromCopy = false) => {
      const current = (svcs ?? []).find((s) => s.id === id);
      if (!current) return;
      const next = !current.favorite;
      if (fromCopy && !next) {
        const copies = boxesNow.current.find(isFavoritesBox)?.tools.map((t) => t.id) ?? [];
        const i = copies.indexOf(id);
        favFocus.current = { next: copies[i + 1] ?? copies[i - 1] ?? null, tile: id };
      }
      updateSvcs((list) => list.map((s) => (s.id === id ? { ...s, favorite: next } : s)));
      setAnnounce(`${current.name} ${next ? 'added to' : 'removed from'} Favorites.`);
      let ok = false;
      try {
        ok = await setFavorite(id, next);
      } catch {
        /* a network error is a failed save */
      }
      if (!ok) {
        updateSvcs((list) => list.map((s) => (s.id === id ? { ...s, favorite: !next } : s)));
        if (aliveRef.current) {
          // Correct the announcement too: the screen-reader user heard the
          // optimistic change.
          setAnnounce(`Couldn't save. ${current.name} ${next ? 'is not in' : 'is back in'} Favorites.`);
          setToast({ msg: FAVORITE_SAVE_FAILED, kind: 'error' });
        }
      }
    },
    [svcs, updateSvcs, setToast],
  );
  // AC-012 — after unstarring from a copy: the next copy's ★, else the one
  // before, else the ★ on the app's own tile. Never <body>, never a scroll.
  // One-shot: it acts in the commit that draws the change, and only if that
  // commit took the copy away. A plan whose change never drew (the services
  // were reloading) is dropped, so it can't move focus on a later render.
  useLayoutEffect(() => {
    const plan = favFocus.current;
    if (!plan) return;
    favFocus.current = null;
    const grid = gridRef.current;
    if (findCopyWrap(grid, plan.tile)) return;
    const starIn = (wrap: Element | null | undefined) =>
      wrap?.querySelector<HTMLElement>('[data-testid="tile-favorite"]') ?? null;
    const target = (plan.next ? starIn(findCopyWrap(grid, plan.next)) : null) ?? starIn(findTileWrap(grid, plan.tile));
    target?.focus({ preventScroll: true });
  });

  // SPEC-box-layout-fill §6.1, AC-041 — a new Tiles across setting. Optimistic
  // (no reload), saved with the matching span (AC-053), rolled back on failure,
  // and said: "Media now shows up to 3 tiles across." The box's header keeps
  // its place on screen through the re-pack (AC-023).
  // Per box, one save at a time (#944). A pick while one is out waits, and
  // only the newest waiting pick is sent after it, so the server always ends
  // on the last pick sent: requests can't land out of order, and there is no
  // older success to tell from a newer one. `saved` is what the server holds:
  // read from the categories when no save is out (a reload, another tab, an
  // import), then each success. Only the last save's failure rolls back and
  // is said, and it goes back to `saved`, never to another unsaved pick.
  const acrossSaves = useRef(new Map<string, { busy: boolean; next: number | null; saved: number }>());
  const changeAcross = useCallback(
    async (id: string, across: number) => {
      const show = (n: number) =>
        setCats((cs) => cs.map((c) => (c.id === id ? { ...c, tilesAcross: n, gridWidth: spanOf(n) } : c)));
      const name = boxesNow.current.find((b) => b.id === id)?.title;
      const st = acrossSaves.current.get(id) ?? { busy: false, next: null, saved: 0 };
      acrossSaves.current.set(id, st);
      // What the server holds, read before the optimistic change below.
      if (!st.busy) {
        const cat = catsNow.current.find((c) => c.id === id);
        st.saved = cat ? acrossOf(cat) : 0;
      }
      holdBox(id);
      show(across);
      if (name) setAnnounce(acrossSaid(name, across));
      if (st.busy) {
        st.next = across;
        return;
      }
      st.busy = true;
      let pick = across;
      while (true) {
        let ok: boolean;
        try {
          ok = await saveTilesAcross(id, pick);
        } catch {
          ok = false; // a throw is a failure, so the box never stays busy
        }
        if (ok) st.saved = pick;
        const next = st.next;
        st.next = null;
        // Another pick came while this one was out: send it, unless it is
        // what the server now holds.
        if (next !== null && !(ok && next === pick)) {
          pick = next;
          continue;
        }
        if (next === null && !ok) {
          holdBox(id);
          show(st.saved);
          // The region said the new setting: correct it (review of #915).
          if (aliveRef.current && name) setAnnounce(`Couldn't save. ${name} is back to ${acrossWords(st.saved)}.`);
        }
        break;
      }
      st.busy = false;
    },
    // holdBox reads refs only.
    [],
  );

  // Commit a box (category) reorder on drop: move the dragged box into the
  // target's slot and persist the whole new id order via PUT /api/categories/order
  // — the same whole-array contract the old Catalog reorder + v7 arrows used.
  // moveCategory renumbers sortIndex so boxesFromData renders the new order.
  // Optimistic with rollback if the PUT fails. The synthetic Uncategorized box
  // (empty id) is outside the sortable context, so it can't be a drag source or
  // target here.
  // SPEC-box-layout-fill §3.9 (Q6 = A, #924) — while a box is dragged the
  // board is frozen (D-9): nothing re-packs, and the box strategy shifts
  // nothing, so every drop target stays where it is. The dragged box follows
  // the pointer as an overlay with a "Move to position N of M" caption; the
  // target gets a 2px ring; the box's own place is dashed.
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // Where the picture of the dragged box starts, in viewport coordinates: it
  // lives in a fixed layer that clips at the viewport's edge, so a wide box
  // dragged right never widens the page (#937). The drag's moves translate it
  // without a render. dnd-kit's delta counts every scroll since the start, the
  // page's and any scrolling box's around the grid (the box moved with them);
  // the fixed picture doesn't move with them, so that part comes off. The
  // board is frozen while dragging (D-9), so how far the box itself has moved
  // on screen is exactly that scroll, from whichever container did it (#944:
  // only the window's scroll was taken off, so a grid in its own scrolling
  // box would drift). It is read once per scroll, from a capturing listener
  // that runs before dnd-kit's own, never once per pointer move.
  const [ghostAt, setGhostAt] = useState<{ left: number; top: number; width: number } | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  // The scroll positions at the start, of the page and every scrolling box
  // around the grid; the shift is how far they have scrolled since. Scroll
  // offsets, not the box's rect, so a re-layout during the drag (a late font)
  // is never mistaken for a scroll (review of #959).
  const dragFrom = useRef<{ at: Map<Element, [number, number]>; dx: number; dy: number }>({ at: new Map(), dx: 0, dy: 0 });
  const onDragScroll = useCallback(() => {
    const from = dragFrom.current;
    let dx = 0;
    let dy = 0;
    for (const [el, [l, t]] of from.at) {
      dx -= el.scrollLeft - l;
      dy -= el.scrollTop - t;
    }
    from.dx = dx;
    from.dy = dy;
  }, []);
  const stopDragScroll = useCallback(() => document.removeEventListener('scroll', onDragScroll, true), [onDragScroll]);
  useEffect(() => stopDragScroll, [stopDragScroll]);
  // The latest translate. The picture mounts a render after the drag starts,
  // and with the 8px activation distance the first move can come before it:
  // it takes the translate when it mounts, so it doesn't jump.
  const ghostMove = useRef('');
  const setGhost = useCallback((el: HTMLDivElement | null) => {
    ghostRef.current = el;
    if (el) el.style.transform = ghostMove.current;
  }, []);
  // After a drop the moved box is shown and ringed once the board re-packs.
  const ringBox = useRef<string | null>(null);
  const endDrag = useCallback(() => {
    stopDragScroll();
    setDragId(null);
    setOverId(null);
    setGhostAt(null);
  }, [stopDragScroll]);
  const onDragStart = useCallback((e: DragStartEvent) => {
    const id = String(e.active.id);
    const el = findBox(gridRef.current, id) ?? null;
    const r = el?.getBoundingClientRect();
    setDragId(id);
    setOverId(null);
    const at = new Map<Element, [number, number]>();
    for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (/(auto|scroll|overlay)/.test(o.overflowX + o.overflowY)) at.set(p, [p.scrollLeft, p.scrollTop]);
    }
    const page = document.scrollingElement;
    if (page) at.set(page, [page.scrollLeft, page.scrollTop]);
    dragFrom.current = { at, dx: 0, dy: 0 };
    document.addEventListener('scroll', onDragScroll, { capture: true, passive: true });
    ghostMove.current = '';
    if (r) setGhostAt({ left: r.left, top: r.top, width: r.width });
  }, [onDragScroll]);
  const onDragMove = useCallback((e: DragMoveEvent) => {
    const from = dragFrom.current;
    const x = e.delta.x + from.dx;
    const y = e.delta.y + from.dy;
    ghostMove.current = `translate(${x}px, ${y}px)`;
    if (ghostRef.current) ghostRef.current.style.transform = ghostMove.current;
  }, []);
  const onDragOver = useCallback((e: DragOverEvent) => setOverId(e.over ? String(e.over.id) : null), []);
  const onDragEnd = useCallback(
    async (e: DragEndEvent) => {
      endDrag();
      const { active, over } = e;
      if (!over || active.id === over.id) return;
      const prev = cats;
      const next = moveCategory(prev, active.id as string, over.id as string);
      if (next === prev) return;
      ringBox.current = String(active.id);
      setCats(next);
      const name = prev.find((c) => c.id === active.id)?.name ?? 'Box';
      const pos = next.findIndex((c) => c.id === active.id) + 1;
      setAnnounce(`${name} moved to position ${pos} of ${next.length}.`);
      const ok = await setCategoryOrder(next.map((c) => c.id));
      if (!ok) {
        setCats(prev);
        setAnnounce('Could not save the new order.');
      }
    },
    [cats, endDrag],
  );

  // v28 (SPEC-v28-tile-drag-reorder §5.3) — commit a within-box tile reorder on
  // drop. `active`/`over` are tiles in the SAME box (each box is its own
  // DndContext, so cross-box drops can't happen — AC-010). arrayMove moves the
  // dragged tile into the target's slot in the FULL services array and persists
  // the whole new id order via PUT /api/layout — the existing whole-array
  // setLayout contract (AC-008); every other tile's relative order is preserved,
  // so sibling boxes are untouched. Optimistic (AC-015) with rollback + an error
  // toast if the PUT fails (AC-009); the pre-move snapshot is captured up front so
  // rollback can't race a render. The success announcement is set box-locally (it
  // needs the within-box position) — see BoxCard's onTileDrop.
  const onTileDragEnd = useCallback(
    async (e: DragEndEvent) => {
      const { active, over } = e;
      if (!over || active.id === over.id) return;
      const prev = svcs ?? [];
      const gi = prev.findIndex((s) => s.id === active.id);
      const gj = prev.findIndex((s) => s.id === over.id);
      if (gi < 0 || gj < 0) return;
      const next = arrayMove(prev, gi, gj);
      updateSvcs(() => next);
      const ok = await setLayout(next.map((s) => s.id));
      if (!ok) {
        updateSvcs(() => prev);
        setAnnounce('Could not save the new tile order.');
        setToast({ msg: 'Could not save the new tile order.', kind: 'error' });
      }
    },
    [svcs, updateSvcs, setToast],
  );

  // #241 — box (category) rename. Optimistic name swap, then reconcile to the
  // server's canonical name; roll back + surface the error inline on a rejection
  // (409 duplicate etc.). Returns true or the error string for the row to show.
  const onRenameBox = useCallback(
    async (id: string, name: string): Promise<true | string> => {
      const prev = cats;
      setCats((cs) => cs.map((c) => (c.id === id ? { ...c, name } : c)));
      const r = await renameCategory(id, name);
      if (!r.ok) {
        setCats(prev);
        return r.error ?? 'Could not rename box';
      }
      if (r.category) {
        setCats((cs) => cs.map((c) => (c.id === id ? { ...c, name: r.category!.name } : c)));
      }
      return true;
    },
    [cats],
  );

  // #241 — box delete. The FK is ON DELETE SET NULL server-side, so the box's
  // apps fall back to Uncategorized — none are deleted. Optimistically drop the
  // box AND re-home its apps in the shared services (clear categoryId) so they
  // render under Uncategorized live instead of vanishing until a reload; roll
  // both back if the DELETE fails.
  //
  // SPEC-edit-mode-controls AC-014 — the confirm that had focus goes with the
  // box, so `boxFocus` tells the layout effect below where focus goes: the
  // next box's `⋯`, else the previous box's, else the toolbar's Done. A
  // rollback moves it to the restored box's `⋯`, unless the person has moved
  // on from where the delete left it.
  const boxFocus = useRef<
    | { kind: 'gone'; next: string | null; prev: string | null; left: FocusLeft }
    | { kind: 'back'; id: string; from: Element | null }
    | null
  >(null);
  const onDeleteBox = useCallback(
    async (id: string): Promise<boolean> => {
      // For the rollback: where the box sat, and which apps it held. A
      // rollback puts back only those, so a rename, width or move made while
      // the DELETE was out survives a failure (review of #915).
      const at = cats.findIndex((c) => c.id === id);
      const deleted = cats[at];
      const moved = new Set((svcs ?? []).filter((s) => s.categoryId === id).map((s) => s.id));
      const order = boxesNow.current.filter(isCategoryBox).map((b) => b.id);
      const i = order.indexOf(id);
      const left: FocusLeft = { el: null };
      boxFocus.current = { kind: 'gone', next: order[i + 1] ?? null, prev: order[i - 1] ?? null, left };
      setCats((cs) => cs.filter((c) => c.id !== id));
      updateSvcs((list) => list.map((s) => (s.categoryId === id ? { ...s, categoryId: null } : s)));
      const ok = await Promise.resolve()
        .then(() => deleteCategory(id))
        .catch(() => false);
      if (!ok) {
        if (deleted) setCats((cs) => (cs.some((c) => c.id === id) ? cs : [...cs.slice(0, at), deleted, ...cs.slice(at)]));
        updateSvcs((list) => list.map((s) => (moved.has(s.id) && s.categoryId === null ? { ...s, categoryId: id } : s)));
        if (aliveRef.current) boxFocus.current = { kind: 'back', id, from: left.el };
      }
      return ok;
    },
    [cats, svcs, updateSvcs],
  );
  // One-shot, like the removal plan above: it acts in the commit that draws
  // the change, and is dropped either way.
  useLayoutEffect(() => {
    const plan = boxFocus.current;
    if (!plan) return;
    boxFocus.current = null;
    const grid = gridRef.current;
    const menuOf = (id: string | null) =>
      id === null ? null : (findBox(grid, id)?.querySelector<HTMLElement>('[data-testid="box-menu"]') ?? null);
    if (plan.kind === 'gone') {
      const target =
        menuOf(plan.next) ?? menuOf(plan.prev) ?? document.querySelector<HTMLElement>('[data-testid="exit-edit-mode"]');
      target?.focus({ preventScroll: true });
      plan.left.el = target;
      return;
    }
    const menu = menuOf(plan.id);
    const active = document.activeElement;
    if (menu && ((plan.from && active === plan.from) || !active || active === document.body)) {
      menu.focus({ preventScroll: true });
    }
  });

  const onCreate = useCallback(async (title: string) => {
    const r = await createCategory(title);
    if (r.ok && r.category) {
      // AC-043 — a new box is Auto (the API sends tilesAcross 0).
      setCats((cs) => [...cs, { ...r.category!, tilesAcross: acrossOf(r.category!) }]);
      onAddBoxClose?.();
      return true;
    }
    return r.error ?? 'Could not create box';
  }, [onAddBoxClose]);
  // The Add box dialog draws while the grid loads too (review of #915): a
  // press on the toolbar's Add box always opens it.
  const addBoxModal = addBoxOpen && isAdmin && <AddBoxModal onCreate={onCreate} onClose={() => onAddBoxClose?.()} />;

  // SPEC-box-layout-fill §3.3, §3.5 — the packed layout, in list order: the
  // DOM order of the boxes below is viewBoxes' order (D-10).
  // Arranging draws every box (the filter is off then, §4.4), so it packs them all.
  const packBoxes: PackBox[] = (editing ? allBoxes : viewBoxes).map((b) => ({
    key: b.id || '__uncat__',
    across: b.across,
    count: b.tools.length,
  }));
  const lastPack = useRef<PackSeen>({ boxes: [], sig: '' });
  useBoxPack(gridRef, packBoxes, density, {
    frozen: dragId !== null,
    anchor: packAnchor,
    onPacked: () => {
      const id = ringBox.current;
      ringBox.current = null;
      // #955 — the status buttons follow the pack in the same commit.
      if (packChanged(gridRef.current, lastPack)) replaceStatusOverlays();
      const el = id ? findBox(gridRef.current, id) : null;
      if (!el) return;
      el.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      // An attribute, not a class: React owns className and would drop the
      // ring on the next render that changes it.
      ring(
        'box',
        el,
        () => el.setAttribute('data-located', ''),
        () => el.removeAttribute('data-located'),
      );
    },
  });
  // The box drag's list order (categories only, the announcements' numbers).
  // Filtered once per render, for the sortable context and the numbers both
  // (#944: it was filtered twice).
  const sortableBoxes = loading ? [] : boxes.filter(isCategoryBox);
  const sortableIds = sortableBoxes.map((b) => b.id);
  const orderRef = useRef(sortableIds);
  orderRef.current = sortableIds;
  const boxSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: useMemo(() => listOrderCoordinates(orderRef), []) }),
  );
  const nameOfBox = (id: unknown) => cats.find((c) => c.id === id)?.name ?? 'Box';
  const posOf = (id: unknown) => orderRef.current.indexOf(String(id)) + 1;
  const boxAnnouncements = {
    onDragStart: ({ active }: { active: { id: unknown } }) =>
      `Picked up ${nameOfBox(active.id)}. Position ${posOf(active.id)} of ${orderRef.current.length}.`,
    onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
      over ? `${dragCaption(posOf(active.id), posOf(over.id), active.id === over.id, orderRef.current.length)}.` : undefined,
    onDragEnd: () => undefined,
    onDragCancel: ({ active }: { active: { id: unknown } }) =>
      `Cancelled. ${nameOfBox(active.id)} stays at position ${posOf(active.id)} of ${orderRef.current.length}.`,
  };

  // #977 — a failed first load: no skeleton pretending to load. The error
  // and its Retry are App's (the health panel or the grid area).
  if (loadFailed) return addBoxModal;
  if (loading) {
    return (
      <>
        <GridSkeleton
          shape={cachedShape}
          density={density}
          isAdmin={isAdmin}
          dashboardEmpty={dashboardEmpty}
        />
        {addBoxModal}
      </>
    );
  }

  // Edit Dashboard is admin-only + client-ephemeral (a reload returns to view
  // mode). Only REAL category boxes rearrange; the synthetic Uncategorized box
  // (empty id) stays pinned last, outside the sortable context.
  // SPEC-group-header-collapse §3.4, §3.6, §3.7 — who gets a chevron: an adult
  // outside arrange mode, on a real category box (Uncategorized has no id to save).
  const canFold = (b: Box) => !isKid && foldable(b);
  const uncatBox = boxes.find((b) => b.id === '');
  const dragBox = dragId ? sortableBoxes.find((b) => b.id === dragId) : undefined;
  // AC-009 / AC-022 — the empty-box button is the admin's, and hides while the
  // dashboard empty state shows (OQ-3). A member or kid never gets it, even if
  // a caller passes onAddToBox.
  const boxAdd = isAdmin && !dashboardEmpty && !attentionOnly ? onAddToBox : undefined;
  const emptyProps = { onAddToBox: boxAdd, dashboardEmpty };

  return (
    <StatusPanelContext.Provider value={statusCtx}>
      <div
        ref={gridRef}
        className={`app-grid${editing ? ' is-editing' : ''}`}
        data-testid="app-grid"
        data-editing={editing || undefined}
        data-attention-only={attentionOnly || undefined}
        onFocus={recordFocus}
        onBlur={forgetFocus}
        data-density={density}
      >
        {editing ? (
          <>
            {/* §4.2 — first, and outside the drag area: it can't be dragged
                and no box can be dropped before it. */}
            {favBox && (
              <BoxCard key={favBox.id} box={favBox} isAdmin={isAdmin} editing={editing} arranging={arranging} onAcross={changeAcross} onToggleFavorite={onToggleFavorite} onEdit={openEdit} onOpenIframe={openIframe} onRename={onRenameBox} onDelete={onDeleteBox} showUptimeDisplay={showUptimeDisplay} density={density} />
            )}
            <DndContext
              sensors={boxSensors}
              collisionDetection={closestCenter}
              onDragStart={onDragStart}
              onDragMove={onDragMove}
              onDragOver={onDragOver}
              onDragEnd={onDragEnd}
              onDragCancel={endDrag}
              accessibility={{ announcements: boxAnnouncements as never }}
            >
              <SortableContext items={sortableIds} strategy={frozenStrategy}>
                {sortableBoxes.map((box, i) => (
                  <SortableBox key={box.id} box={box} isAdmin={isAdmin} editing={editing} arranging={arranging} position={i + 1} dropTarget={dragId !== null && overId === box.id && overId !== dragId} onAcross={changeAcross} onToggleFavorite={onToggleFavorite} onEdit={openEdit} onOpenIframe={openIframe} onRename={onRenameBox} onDelete={onDeleteBox} showUptimeDisplay={showUptimeDisplay} density={density} sensors={sensors} onTileDragEnd={onTileDragEnd} setAnnounce={setAnnounce} {...emptyProps} />
                ))}
              </SortableContext>
              {dragBox &&
                ghostAt &&
                createPortal(
                  <div className="box-drag-layer">
                    <div ref={setGhost} className="box-drag-ghost" style={ghostAt}>
                      <BoxDragGhost
                        box={dragBox}
                        position={posOf(dragBox.id)}
                        caption={dragCaption(posOf(dragBox.id), overId ? posOf(overId) : 0, !overId || overId === dragBox.id, sortableBoxes.length)}
                      />
                    </div>
                  </div>,
                  document.body,
                )}
            </DndContext>
            {uncatBox && (
              <BoxCard key="__uncat__" box={uncatBox} isAdmin={isAdmin} editing={editing} arranging={arranging} onAcross={changeAcross} onToggleFavorite={onToggleFavorite} onEdit={openEdit} onOpenIframe={openIframe} onRename={onRenameBox} onDelete={onDeleteBox} showUptimeDisplay={showUptimeDisplay} density={density} sensors={sensors} onTileDragEnd={onTileDragEnd} setAnnounce={setAnnounce} {...emptyProps} />
            )}
          </>
        ) : (
          viewBoxes.map((box) => (
            <BoxCard key={box.id || '__uncat__'} box={box} isAdmin={isAdmin} editing={editing} arranging={arranging} onAcross={changeAcross} onToggleFavorite={onToggleFavorite} onEdit={openEdit} onOpenIframe={openIframe} onRename={onRenameBox} onDelete={onDeleteBox} showUptimeDisplay={showUptimeDisplay} density={density} collapsed={isCollapsed(box)} onToggleCollapse={canFold(box) ? toggleCollapsed : undefined} {...emptyProps} />
          ))
        )}
      </div>
      {/* a11y: announce reorder outcomes to screen readers (drag path — §10/A7). */}
      <div className="sr-only" role="status" aria-live="polite" data-testid="app-grid-announce">
        {announce}
      </div>
      {addBoxModal}
      {editTarget && (
        <ChunkErrorBoundary onClose={closeEdit}>
        <Suspense fallback={null}>
          <TileEditModal
            service={editTarget.service}
            categories={cats}
            theme={gridTheme}
            onClose={closeEdit}
            onPatch={(partial) => patchService(editTarget.service.id, partial)}
            onToast={(msg, kind) => setToast({ msg, kind })}
            onRemove={(service) => void removeService(service.id)}
          />
        </Suspense>
        </ChunkErrorBoundary>
      )}
      {/* v23 — the in-app embed overlay for a clickAction='iframe' tile. Rendered
          at the grid root (like the edit modal) so its fixed backdrop escapes any
          box stacking context. */}
      {iframeTarget && (
        <ChunkErrorBoundary onClose={() => setIframeTarget(null)}>
          <Suspense fallback={null}>
            <IframeOverlay service={iframeTarget} onClose={() => setIframeTarget(null)} />
          </Suspense>
        </ChunkErrorBoundary>
      )}
      {/* SPEC-tile-status-history — the status panel, at the grid root like
          the overlays. It portals itself, so no box can clip it (AC-022). A
          chunk that fails to load shows the chunk-error card (§6.1). */}
      {statusOpen && statusService && (
        <ChunkErrorBoundary onClose={() => setStatusOpen(null)}>
          <Suspense fallback={null}>
            <StatusPanel
              key={statusKey(statusOpen.id, statusOpen.copy)}
              service={statusService}
              role={isAdmin ? 'admin' : 'member'}
              degradedMs={statusDegradedMs}
              anchor={statusOpen.anchor}
              popupId={statusPopupId}
              edge={density === 'list' ? 'end' : 'start'}
              lastUpdatedAt={ctx?.lastUpdatedAt ?? null}
              theme={gridTheme}
              onOpenIframe={openIframe}
              onClose={() => setStatusOpen(null)}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}
      {/* v21 — Save success / error toast (AC-014/015). Bottom-right, auto-dismiss;
          same visual family as the cap5 status toasts. */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-60 pointer-events-none">
          <div
            role={TOAST_KINDS[toast.kind].live === 'off' ? undefined : 'status'}
            aria-live={TOAST_KINDS[toast.kind].live}
            data-testid="tile-toast"
            className={`${TOAST_SURFACE} px-4 py-3 font-medium`}
          >
            <ToastGlyph tone={TOAST_KINDS[toast.kind].tone} />
            <span>{toast.msg}</span>
          </div>
        </div>
      )}
    </StatusPanelContext.Provider>
  );
}

// SPEC-dashboard-empty-loading AC-009 / AC-021 — an empty box's words, shared by
// BoxCard and the skeleton (which draws them unseen to keep the same height).
// The admin can fill the box from the Library; anyone else can only ask (POST
// /api/library/{id}/add is admin-only). While member-empty already asks, the
// box says only that it is empty.
const EMPTY_BOX_BUTTON = 'Browse the App Library';
// SPEC-design-system-v2-migration R5b — the grid's text buttons are registry
// Buttons. §3.1 AC-D03: pressing never moves anything, so the registry's
// 1px press nudge is cancelled here (design-system issue to follow).
const GRID_BTN = 'active:translate-y-0';
// SPEC-edit-mode-controls — the box menu's chunk didn't load (a deploy swapped
// the asset names, the network dropped): a reload in `⋯`'s own box, named for
// what failed, as the header menus do (AppHeader's MenuLoadFailed).
function BoxMenuFailed({ title }: { title: string }) {
  const label = `Manage ${title} didn't load. Reload the page`;
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} onClick={() => reloadPage()} className={`${BOX_MENU_BUTTON} text-warning-text`}>
      <span aria-hidden="true">↻</span>
    </Button>
  );
}
function emptyBoxLine(isAdmin: boolean, dashboardEmpty: boolean): string {
  if (isAdmin) return 'No apps yet.';
  return dashboardEmpty ? 'No apps here yet.' : 'No apps here yet. Ask an admin to add some.';
}

// SPEC-box-layout-fill §3.9 (D-9) — the box strategy shifts nothing while a
// box is dragged: every drop target stays where it is.
const frozenStrategy: SortingStrategy = () => null;

// §6.2, #924 — the caption on a dragged box, the same words and numbers as
// the step's announcement and the drop's.
function dragCaption(from: number, to: number, self: boolean, total: number): string {
  return self ? `Position ${from} of ${total}` : `Move to position ${to} of ${total}`;
}

// §6.2 — what the grid says after a new Tiles across setting (AC-041).
function acrossSaid(name: string, n: number): string {
  return n === 0 ? `${name} is now set to Auto.` : `${name} now shows up to ${acrossWords(n)}.`;
}
// "Auto" or "3 tiles across": how the live region names a setting.
function acrossWords(n: number): string {
  return n === 0 ? 'Auto' : `${acrossPhrase(n)} across`;
}

// §3.9, AC-034 — a keyboard box drag moves by list position, whatever the
// screen positions: ← and ↑ one place earlier, → and ↓ one place later. The
// coordinates put the dragged box's centre on the target's, so the
// closest-centre collision picks exactly that box.
function listOrderCoordinates(order: { current: string[] }): KeyboardCoordinateGetter {
  return (event, { context: { active, over, collisionRect, droppableRects } }) => {
    const step = event.code === 'ArrowRight' || event.code === 'ArrowDown' ? 1 : event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 0;
    if (!step || !active || !collisionRect) return undefined;
    event.preventDefault();
    const ids = order.current;
    const from = ids.indexOf(String(over?.id ?? active.id));
    const to = ids[Math.max(0, Math.min(ids.length - 1, from + step))];
    const rect = to === undefined ? undefined : droppableRects.get(to);
    if (!rect) return undefined;
    return {
      x: rect.left + rect.width / 2 - collisionRect.width / 2,
      y: rect.top + rect.height / 2 - collisionRect.height / 2,
    };
  };
}

// §3.9, #924 — what follows the pointer while a box is dragged: the box's
// header and the caption. It is a picture of the box, not the box: hidden from
// screen readers (the announcements speak for it), nothing in it focusable, no
// test ids or ids of the box's own. It is built from the header's classes and
// shows what the header shows (grip, numeral, title, and the header's own
// chips through BoxStatusMeta), so it looks like the box it lifts; the gate
// measures the two headers against each other (#944), so the picture can't
// drift from the real header unseen.
function BoxDragGhost({ box, position, caption }: { box: Box; position: number; caption: string }) {
  return (
    <div className="app-grid-box is-drag-ghost" data-testid="box-drag-overlay" aria-hidden="true">
      <p className="app-grid-box-caption" data-testid="box-drag-caption">
        {caption}
      </p>
      <div className="app-grid-box-header">
        <div className="app-grid-box-meta">
          <span className="app-grid-box-lead">
            <span className="app-grid-box-grip">
              <GripIcon />
            </span>
          </span>
          <span className="app-grid-box-pos tabular-nums">{position}</span>
          <span className="app-grid-box-title">{box.title}</span>
          <span className="app-grid-box-chips">
            <BoxStatusMeta tools={box.tools} picture />
          </span>
        </div>
      </div>
    </div>
  );
}

// SPEC-dashboard-empty-loading AC-001..AC-008 — the loading skeleton. It is
// built from the real grid classes (.app-grid, .app-grid-box, -header, -tools,
// .app-grid-tool) and packed by the same hook as the loaded grid, from the
// cached shape (SPEC-box-layout-fill §3.5, §5.8), so every density and
// breakpoint rule sizes and places it exactly as the loaded grid (AC-002).
// With a cached shape that matches, nothing moves when the apps arrive
// (AC-003). The shapes are aria-hidden and hold nothing focusable; one polite
// status line speaks for them (AC-008). Motion and contrast live in index.css
// (.app-grid-skeleton).
function GridSkeleton({
  shape,
  density,
  isAdmin,
  dashboardEmpty,
}: {
  // The cached shape, or null when there is none (missing, bad, another user's).
  shape: GridShape | null;
  density: TileDensity;
  isAdmin: boolean;
  dashboardEmpty: boolean;
}) {
  // App.tsx may already know the dashboard is empty (services answered, none)
  // while categories still load. Then the cached boxes draw empty, not full of
  // tiles; with no cache there is nothing to guess from, and a new install has
  // no boxes, so none draw. Otherwise: the cached shape, else the fallback.
  // An empty dashboard has no favorites, so no Favorites box.
  const shown: GridShape = dashboardEmpty
    ? { boxes: (shape?.boxes ?? []).filter((b) => !b.favorites).map((b) => ({ ...b, count: 0 })) }
    : (shape ?? FALLBACK_SHAPE);
  const gridRef = useRef<HTMLDivElement>(null);
  useBoxPack(
    gridRef,
    shown.boxes.map((b, i) => ({ key: String(i), across: b.across, count: b.count })),
    density,
  );
  // An empty box draws its real line, unseen, so a line that wraps in a narrow
  // box wraps here too. The admin's line carries a button, except while
  // admin-empty shows; a shape whose every box is empty is taken as that case
  // (no apps at all, OQ-3), and so is the member's short line (AC-021).
  const looksEmpty = dashboardEmpty || shown.boxes.every((b) => b.count === 0);
  const emptyLine = emptyBoxLine(isAdmin, looksEmpty);
  const reserveButton = isAdmin && !looksEmpty;
  return (
    <div className="app-grid-skeleton" data-testid="app-grid-loading">
      <p className="sr-only" role="status" aria-live="polite">
        Loading dashboard…
      </p>
      <div ref={gridRef} className="app-grid" data-density={density} aria-hidden="true">
        {shown.boxes.map((b, i) => {
          const hasApps = b.count > 0;
          return (
            <section
              key={i}
              className={`app-grid-box${b.collapsed ? ' is-skel-collapsed' : ''}`}
              data-testid="skeleton-box"
            >
              {/* The real header's rows: the chips' row below 280px (D-16)
                  is reserved by the empty chips slot. */}
              <header className="app-grid-box-header">
                <div className="app-grid-box-meta">
                  <span className="app-grid-box-lead" />
                  <span className="app-grid-box-title app-grid-skel-bar">&nbsp;</span>
                  <span className="app-grid-box-chips" />
                </div>
              </header>
              {/* AC-020 — a folded box is its header row only, at its width. */}
              {!b.collapsed &&
                (hasApps ? (
                  <div className="app-grid-tools">
                    {Array.from({ length: b.count }, (_, t) => (
                      <div key={t} className="app-grid-tool-wrap">
                        <div className="app-grid-tool" data-testid="skeleton-tile">
                          <span className="app-grid-tool-icon app-grid-skel" />
                          <span className="app-grid-tool-text">
                            <span className="app-grid-tool-name app-grid-skel-bar">&nbsp;</span>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  // An empty box: its line, plus the admin's button reserved
                  // (unseen) so the box keeps its loaded height (AC-009).
                  <div className="app-grid-empty-state">
                    <p className="app-grid-empty app-grid-skel-hidden">{emptyLine}</p>
                    {reserveButton && (
                      <span className={`${buttonVariants({ variant: 'outline', size: 'sm' })} ${GRID_BTN} app-grid-empty-add app-grid-skel-hidden`}>
                        {EMPTY_BOX_BUTTON}
                      </span>
                    )}
                  </div>
                ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

// The dnd-kit sortable wiring a box needs in Edit Dashboard mode: the node ref,
// the lifted transform, and the drag-handle grip (activator ref + listeners).
type BoxSortable = {
  setNodeRef: (el: HTMLElement | null) => void;
  setActivatorNodeRef: (el: HTMLElement | null) => void;
  attributes: React.HTMLAttributes<HTMLButtonElement>;
  listeners: Record<string, unknown> | undefined;
  transform: { x: number; y: number; scaleX: number; scaleY: number } | null;
  transition: string | undefined;
  isDragging: boolean;
};

// A single box: glass container, header (drag grip in edit mode + title + admin
// width selector), and the inner tools grid (or the designed empty state, §6.6).
// `sortable` is present only when the box is draggable (Edit Dashboard, real
// categories); it supplies the node ref, lifted transform, and grip.
function BoxCard({
  box,
  isAdmin,
  editing,
  arranging,
  position,
  dropTarget = false,
  onAcross,
  onToggleFavorite,
  onEdit,
  onOpenIframe,
  onRename,
  onDelete,
  showUptimeDisplay,
  density,
  sortable,
  sensors,
  onTileDragEnd,
  setAnnounce,
  onAddToBox,
  dashboardEmpty = false,
  collapsed = false,
  onToggleCollapse,
}: {
  box: Box;
  isAdmin: boolean;
  editing: boolean;
  // v29 — arrange mode (ANY user). Gates the personal ★ control.
  arranging: boolean;
  // SPEC-box-layout-fill §3.9 (#924) — the box's list position (categories
  // only), shown while an admin arranges; and whether it is the current drop
  // target of a box drag.
  position?: number;
  dropTarget?: boolean;
  onAcross: (id: string, across: number) => void;
  onToggleFavorite: (id: string) => void;
  onEdit: (service: Service, opener: HTMLElement | null) => void;
  onOpenIframe: (service: Service) => void;
  onRename: (id: string, name: string) => Promise<true | string>;
  onDelete: (id: string) => Promise<boolean>;
  showUptimeDisplay: boolean;
  density: TileDensity;
  sortable?: BoxSortable;
  // v28 — tile drag-and-drop wiring, present only in edit mode: the shared sensor
  // recipe, the AppGrid-level reorder+persist handler, and the announce setter for
  // the box-local a11y phrases.
  sensors?: ReturnType<typeof useSensors>;
  onTileDragEnd?: (e: DragEndEvent) => void;
  setAnnounce?: (msg: string) => void;
  // SPEC-dashboard-empty-loading — set only for an admin while no dashboard
  // empty state shows (AppGrid gates it); dashboardEmpty shortens the member line.
  onAddToBox?: (box: { id: string; title: string }, opener: HTMLButtonElement) => void;
  dashboardEmpty?: boolean;
  // SPEC-group-header-collapse — whether the box draws folded, and the chevron's
  // handler. AppGrid passes the handler only when a chevron belongs here (an
  // adult outside arrange mode, a real category box).
  collapsed?: boolean;
  onToggleCollapse?: (box: Box) => void;
}) {
  const theme = useResolvedTheme();
  const titleId = useId();
  const bodyId = useId();
  // The width selector, like rename/delete, is an Edit Dashboard affordance:
  // it only appears for an admin in edit mode, and never on the synthetic
  // Uncategorized box (empty id, no real category).
  const canManage = editing && isCategoryBox(box);
  // SPEC-favorites-recents §4.1, §4.2 — the Favorites box: a ★ in the
  // chevron's slot, copies with the ★ control only, and "Only you see this"
  // while an admin arranges (the one box the shared-catalog banner is not about).
  const fav = isFavoritesBox(box);
  const onlyYou = fav && editing;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(box.title);
  const [renameError, setRenameError] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // SPEC-edit-mode-controls AC-011, AC-013 — when the rename row or the
  // delete confirm closes (saved, cancelled or Escape), focus goes back to
  // this box's `⋯`, once the row has gone. AC-013 — the confirm opens on Cancel.
  const sectionRef = useRef<HTMLElement | null>(null);
  const setSection = useCallback(
    (el: HTMLElement | null) => {
      sectionRef.current = el;
      sortable?.setNodeRef(el);
    },
    // setNodeRef is stable per sortable item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sortable?.setNodeRef],
  );
  const focusAfter = useRef<'menu' | 'cancel' | null>(null);
  useLayoutEffect(() => {
    const want = focusAfter.current;
    if (!want) return;
    focusAfter.current = null;
    const sel = want === 'menu' ? '[data-testid="box-menu"]' : '[data-testid="box-delete-no"]';
    sectionRef.current?.querySelector<HTMLElement>(sel)?.focus();
  });
  const closeRename = () => {
    focusAfter.current = 'menu';
    setRenaming(false);
  };
  const closeConfirm = () => {
    focusAfter.current = 'menu';
    setConfirming(false);
  };
  // SPEC-box-layout-fill — the box's place (--x, --w, --top) is written by
  // useBoxPack, not here, so a re-render never moves it. While a box is
  // dragged it stays in its place (frozen, D-9): the overlay follows the
  // pointer, so no sortable transform is applied.
  const shownAcross = () => {
    if (!sectionRef.current?.closest('[data-packed]')) return null;
    const w = Number(sectionRef.current.style.getPropertyValue('--w'));
    return Number.isFinite(w) && w > 0 ? w : null;
  };

  // AC-015 — one of the two at a time: opening one closes the other, unsaved.
  const startRename = () => {
    setName(box.title);
    setRenameError('');
    setConfirming(false);
    setRenaming(true);
  };
  const startDelete = () => {
    setRenaming(false);
    focusAfter.current = 'cancel';
    setConfirming(true);
  };
  const saveRename = async () => {
    const n = name.trim();
    if (!n || renamingBusy) return;
    setRenamingBusy(true);
    const r = await onRename(box.id, n);
    setRenamingBusy(false);
    if (r === true) closeRename();
    else setRenameError(r);
  };

  return (
    <section
      ref={setSection}
      className={`app-grid-box${sortable?.isDragging ? ' is-grabbed' : ''}${dropTarget ? ' is-drop-target' : ''}${collapsed ? ' is-collapsed' : ''}${fav ? ' is-favorites' : ''}`}
      data-testid={fav ? 'favorites-box' : 'app-grid-box'}
      data-box-id={fav ? undefined : box.id}
      // SPEC-box-layout-fill AC-039 — every box is a region named by its
      // title (#944: only Favorites was), read in list order.
      aria-labelledby={titleId}
      aria-describedby={onlyYou ? FAVORITES_ONLY_YOU_ID : undefined}
    >
      <header className="app-grid-box-header">
        {/* §3.1 — one group: grip, chevron, title, count and status badge
            (R5, U-2: the badge is outside the chevron button).
            SPEC-edit-mode-controls AC-007 — the box menu after it is the only
            edit control left; only the title shrinks (ellipsis).
            SPEC-box-layout-fill §3.14 — the row is arrange height in both
            modes (D-15), and below 280px box width the chips (count, status,
            Favorites' "Only you see this") take a second line at the title's
            x, running under `⋯`, with the numeral under the grip (D-16,
            #935). The lead and chips wrappers are display: contents until
            then, so the one-line header lays out as before. */}
        <div className="app-grid-box-meta">
        <span className="app-grid-box-lead">
        {sortable && (
          // The sole drag origin (a real <button>, keyboard-operable). #35 gate:
          // it lives inside the sortable subtree but must never contest a pixel
          // an open header dropdown owns — CSS keeps the grid stacking below the
          // header (z-20) / dropdown (z-50).
          <button
            type="button"
            ref={sortable.setActivatorNodeRef}
            {...sortable.attributes}
            {...(sortable.listeners as React.DOMAttributes<HTMLButtonElement>)}
            className="app-grid-box-grip"
            data-testid="box-drag-handle"
            data-category-id={box.id}
            aria-label={`Reorder ${box.title}`}
            aria-pressed={sortable.isDragging}
          >
            <GripIcon />
          </button>
        )}
        {onToggleCollapse && (
          // §3.4 — a real button, the same element in both states so focus
          // stays on it. Its name does not change; aria-expanded carries state.
          <button
            type="button"
            className="app-grid-box-chevron"
            data-testid="box-chevron"
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            aria-label={`${box.title} apps`}
            onClick={() => onToggleCollapse(box)}
          >
            <ChevronDownIcon />
          </button>
        )}
        {fav && (
          // Kare 1.1-1.4 — in the chevron's slot, so "Favorites" starts where
          // every category title does; the same colour as the tile's ★ (#822);
          // hidden from screen readers and not a control.
          // SPEC-edit-mode-controls AC-033 — the tiles' star icon, filled.
          <span className="app-grid-box-fav-star" data-testid="favorites-box-star" aria-hidden="true">
            <StarIcon filled size={ICON_SIZE.tile} />
          </span>
        )}
        </span>
        {position !== undefined && editing && (
          // #924 — the list position, plain muted text, no pill (AC-063).
          // Screen readers get positions from the drag announcements.
          // Outside the lead (#935): below 280px it drops to row 2, under
          // the grip, so the title gets its place.
          <span className="app-grid-box-pos tabular-nums" data-testid="box-position" aria-hidden="true">
            {position}
          </span>
        )}
        {/* tabIndex -1: App.tsx moves focus here after the Library closes when
            the added app's tile is not rendered (§3.4, AC-011). */}
        <h2 id={titleId} className="app-grid-box-title" data-testid={fav ? 'favorites-box-title' : 'box-title'} title={box.title} tabIndex={-1}>
          {box.title}
        </h2>
        <span className="app-grid-box-chips">
          <BoxStatusMeta tools={box.tools} badge={!onlyYou} />
          {onlyYou && (
            // Kare 2.1-2.5, SPEC-box-layout-fill §3.14 (#922) — in the header
            // row, in place of the status chip, so arranging doesn't make the
            // Favorites box taller. Not a live region: it never changes while
            // shown.
            <span id={FAVORITES_ONLY_YOU_ID} className="app-grid-box-only-you" data-testid="favorites-only-you">
              Only you see this
            </span>
          )}
        </span>
        </div>
        {canManage && (
          // SPEC-edit-mode-controls §4.1 — Rename, width and Delete, in one
          // menu. Until its chunk lands, an unseen, unnamed stand-in holds
          // the button's box (nothing moves, AC-040); if the chunk can't load,
          // a reload button in the same box, as the Gear does.
          <ChunkErrorBoundary fallback={<BoxMenuFailed title={box.title} />}>
            <Suspense fallback={<span className={`${buttonVariants({ variant: 'ghost', size: 'icon' })} ${BOX_MENU_BUTTON}`} data-testid="box-menu-pending" aria-hidden="true"><MoreIcon /></span>}>
              <BoxMenu title={box.title} across={box.across} count={box.tools.length} density={density} shown={shownAcross} onRename={startRename} onAcross={(n) => onAcross(box.id, n)} onDelete={startDelete} />
            </Suspense>
          </ChunkErrorBoundary>
        )}
      </header>
      {canManage && renaming && (
        // Rename editor (kept below the header so the h2 box-title stays present).
        <div className="app-grid-box-rename">
          <input
            className="settings-input"
            data-testid="box-rename-input"
            aria-label={`New name for ${box.title}`}
            value={name}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              setRenameError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveRename();
              if (e.key === 'Escape') closeRename();
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={GRID_BTN}
            data-testid="box-rename-save"
            disabled={!name.trim() || renamingBusy}
            onClick={saveRename}
          >
            Save
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={GRID_BTN}
            data-testid="box-rename-cancel"
            onClick={closeRename}
          >
            Cancel
          </Button>
          {renameError && (
            <p className="app-grid-add-error" role="alert" data-testid="box-rename-error">
              {renameError}
            </p>
          )}
        </div>
      )}
      {canManage && confirming && (
        // In-place delete confirm (apps fall back to Uncategorized, none deleted).
        <div
          className="app-grid-box-confirm"
          role="alertdialog"
          aria-label={`Delete ${box.title}`}
          data-testid="box-delete-confirm"
          // AC-013 — Escape cancels, as the rename row's does.
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeConfirm();
          }}
        >
          <p className="app-grid-box-confirm-text">
            Delete <strong>{box.title}</strong>? Its apps move to Uncategorized.
          </p>
          <div className="app-grid-box-confirm-actions">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className={GRID_BTN}
              data-testid="box-delete-yes"
              onClick={() => {
                setConfirming(false);
                void onDelete(box.id);
              }}
            >
              Delete box
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={GRID_BTN}
              data-testid="box-delete-no"
              onClick={closeConfirm}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {/* SPEC-group-header-collapse §3.4 — the chevron's aria-controls target,
          always rendered so the id always exists; `hidden` and empty while the
          box is folded. display: contents, so the box lays out as before. */}
      <div id={bodyId} className="app-grid-box-body" hidden={collapsed || undefined}>
      {collapsed ? null : box.tools.length === 0 ? (
        // AC-009 / AC-021 — the admin can fill the box from the Library; anyone
        // else can only ask (POST /api/library/{id}/add is admin-only). While
        // member-empty already asks, the box says only that it is empty.
        <div className="app-grid-empty-state">
          <p className="app-grid-empty" data-testid="box-empty">
            {emptyBoxLine(isAdmin, dashboardEmpty)}
          </p>
          {isAdmin && onAddToBox && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={GRID_BTN + ' app-grid-empty-add'}
              data-testid="box-add-from-library"
              aria-describedby={titleId}
              onClick={(e) => onAddToBox({ id: box.id, title: box.title }, e.currentTarget)}
            >
              {EMPTY_BOX_BUTTON}
            </Button>
          )}
        </div>
      ) : fav ? (
        // Copies: the same tiles, with the ★ (a control while arranging) and
        // no pencil or grip, for anyone (AC-005). `copy` keeps them out of
        // every "find this app's tile" lookup (AC-006).
        <div className="app-grid-tools" data-testid="box-tools">
          {box.tools.map((s) => (
            <ToolLink key={s.id} service={s} theme={theme} editing={false} arranging={arranging} copy onToggleFavorite={onToggleFavorite} onEdit={onEdit} onOpenIframe={onOpenIframe} showUptimeDisplay={showUptimeDisplay} density={density} />
          ))}
        </div>
      ) : editing && sensors && onTileDragEnd ? (
        // v28 — each box wraps its tile grid in its OWN DndContext (§5.1/§5.4), so
        // a tile drag is structurally scoped to this box: dnd-kit cannot route a
        // drop across box boundaries (AC-010). The grip on each SortableTile is the
        // sole drag origin. The box-local start/over/end/cancel handlers own the
        // within-box "position i of n" announcements (they need box.tools);
        // onTileDragEnd (AppGrid) owns the actual reorder + persistence + rollback.
        <TileDndGrid
          box={box}
          theme={theme}
          editing={editing} arranging={arranging}
          sensors={sensors}
          onTileDragEnd={onTileDragEnd}
          setAnnounce={setAnnounce}
          onToggleFavorite={onToggleFavorite}
          onEdit={onEdit}
          onOpenIframe={onOpenIframe}
          showUptimeDisplay={showUptimeDisplay}
          density={density}
        />
      ) : (
        <div className="app-grid-tools" data-testid="box-tools">
          {box.tools.map((s) => (
            <ToolLink key={s.id} service={s} theme={theme} editing={editing} arranging={arranging} onToggleFavorite={onToggleFavorite} onEdit={onEdit} onOpenIframe={onOpenIframe} showUptimeDisplay={showUptimeDisplay} density={density} />
          ))}
        </div>
      )}
      </div>
    </section>
  );
}

// SPEC-group-header-collapse §3.2, §3.3 — the header's count, the hidden
// status line and the group's status badge. SPEC-design-system-v2-migration R5
// (U-2, §3.1): the count is a secondary badge and the status is ONE registry
// badge in the heading row, beside the name and outside the collapse button:
// "✕︎ 2 down" while anything is down, else "▲︎ 1 slow", else "✓︎ 6 up" (and
// "?︎ 3 not monitored" for a group with nothing monitored). The badge draws its
// own symbol; it is aria-hidden, and the hidden line gives the exact split in
// the tiles' words. Status colours are the status tokens, never the category
// hue (#352). They follow the live poll; changes are not announced.
// `picture`: the drag picture's copy (§3.9): the same chips, with no test ids
// and no screen-reader text (the picture is aria-hidden), so it can't drift
// from the header it shows (review of #959).
function BoxStatusMeta({ tools, badge: showBadge = true, picture = false }: { tools: Service[]; badge?: boolean; picture?: boolean }) {
  const n = tools.length;
  const statuses = tools.map((t) => t.status);
  const badge = groupBadge(statuses);
  return (
    <>
      <Badge variant="secondary" className="app-grid-box-count tabular-nums" data-testid={picture ? undefined : 'box-count'}>
        <span aria-hidden="true">{n}</span>
        {!picture && <span className="sr-only">{countPhrase(n)}</span>}
      </Badge>
      {n > 0 && !picture && (
        <span className="sr-only" data-testid="box-status-line">
          {statusLine(statuses)}
        </span>
      )}
      {badge && showBadge && (
        <Badge
          variant={badge.variant}
          className="app-grid-box-status tabular-nums"
          data-testid={picture ? undefined : 'box-status-badge'}
          data-state={badge.variant}
          aria-hidden="true"
        >
          {badge.text}
        </Badge>
      )}
    </>
  );
}

// v28 — one box's tile grid as a self-contained dnd-kit sortable scope. Split out
// of BoxCard so the start/over/end/cancel closures capture this box's `tools` for
// the within-box "position i of n" announcements (§4.3). The reorder mutation +
// persistence lives at the AppGrid level (onTileDragEnd) where the shared services
// array is; here we only announce and forward the drop.
function TileDndGrid({
  box,
  theme,
  editing,
  arranging,
  sensors,
  onTileDragEnd,
  setAnnounce,
  onToggleFavorite,
  onEdit,
  onOpenIframe,
  showUptimeDisplay,
  density,
}: {
  box: Box;
  theme: 'light' | 'dark';
  editing: boolean;
  // v29 — arrange mode (ANY user). Gates the personal ★ control.
  arranging: boolean;
  sensors: ReturnType<typeof useSensors>;
  onTileDragEnd: (e: DragEndEvent) => void;
  setAnnounce?: (msg: string) => void;
  onToggleFavorite: (id: string) => void;
  onEdit: (service: Service, opener: HTMLElement | null) => void;
  onOpenIframe: (service: Service) => void;
  showUptimeDisplay: boolean;
  density: TileDensity;
}) {
  const tileIds = box.tools.map((s) => s.id);
  const n = tileIds.length;
  const nameOf = (id: string) => box.tools.find((s) => s.id === id)?.name ?? '';
  const announce = setAnnounce ?? (() => {});

  const onDragStart = (e: DragStartEvent) => {
    const id = e.active.id as string;
    const i = tileIds.indexOf(id) + 1;
    announce(
      `${nameOf(id)} grabbed, position ${i} of ${n}. Use arrow keys to move, space to drop, escape to cancel.`,
    );
  };
  const onDragOver = (e: DragOverEvent) => {
    const { active, over } = e;
    // dnd-kit fires onDragOver on pick-up with over === active (no real move);
    // skip it so the "grabbed" announcement stands until an actual arrow move.
    if (!over || over.id === active.id) return;
    const j = tileIds.indexOf(over.id as string) + 1;
    if (j > 0) announce(`${nameOf(active.id as string)} moved to position ${j} of ${n}.`);
  };
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      const j = tileIds.indexOf(over.id as string) + 1;
      announce(`${nameOf(active.id as string)} dropped at position ${j} of ${n}.`);
      onTileDragEnd(e);
    }
    // dropped in place, or outside every droppable (AC-010) → snap back, no PUT.
  };
  const onDragCancel = () => announce('Reorder cancelled.');

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <SortableContext items={tileIds} strategy={rectSortingStrategy}>
        <div className="app-grid-tools" data-testid="box-tools">
          {box.tools.map((s) => (
            <SortableTile
              key={s.id}
              service={s}
              theme={theme}
              editing={editing} arranging={arranging}
              onToggleFavorite={onToggleFavorite}
              onEdit={onEdit}
              onOpenIframe={onOpenIframe}
              showUptimeDisplay={showUptimeDisplay}
              density={density}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

// v28 — SortableTile makes one tile draggable within its box's DndContext (§5.2),
// analogous to SortableBox. It calls useSortable (needs a DndContext ancestor,
// hence a distinct component) and hands the wiring to ToolLink, which applies the
// node ref + lifted transform to the tile wrapper and the grip to a real <button>.
function SortableTile({
  service,
  theme,
  editing,
  arranging,
  onToggleFavorite,
  onEdit,
  onOpenIframe,
  showUptimeDisplay,
  density,
}: {
  service: Service;
  theme: 'light' | 'dark';
  editing: boolean;
  // v29 — arrange mode (ANY user). Gates the personal ★ control.
  arranging: boolean;
  onToggleFavorite: (id: string) => void;
  onEdit: (service: Service, opener: HTMLElement | null) => void;
  onOpenIframe: (service: Service) => void;
  showUptimeDisplay: boolean;
  density: TileDensity;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: service.id });
  return (
    <ToolLink
      service={service}
      theme={theme}
      editing={editing} arranging={arranging}
      onToggleFavorite={onToggleFavorite}
      onEdit={onEdit}
      onOpenIframe={onOpenIframe}
      showUptimeDisplay={showUptimeDisplay}
      density={density}
      sortable={{ attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging }}
    />
  );
}

// SortableBox makes one real-category box draggable in Edit Dashboard mode. It
// calls useSortable (which needs a DndContext ancestor — hence a distinct
// component rendered only in edit mode) and hands the wiring to BoxCard.
function SortableBox({
  box,
  isAdmin,
  editing,
  arranging,
  position,
  dropTarget = false,
  onAcross,
  onToggleFavorite,
  onEdit,
  onOpenIframe,
  onRename,
  onDelete,
  showUptimeDisplay,
  density,
  sensors,
  onTileDragEnd,
  setAnnounce,
  onAddToBox,
  dashboardEmpty = false,
}: {
  box: Box;
  isAdmin: boolean;
  editing: boolean;
  // v29 — arrange mode (ANY user). Gates the personal ★ control.
  arranging: boolean;
  // SPEC-box-layout-fill §3.9 (#924) — the box's list position (categories
  // only), shown while an admin arranges; and whether it is the current drop
  // target of a box drag.
  position?: number;
  dropTarget?: boolean;
  onAcross: (id: string, across: number) => void;
  onToggleFavorite: (id: string) => void;
  onEdit: (service: Service, opener: HTMLElement | null) => void;
  onOpenIframe: (service: Service) => void;
  onRename: (id: string, name: string) => Promise<true | string>;
  onDelete: (id: string) => Promise<boolean>;
  showUptimeDisplay: boolean;
  density: TileDensity;
  // v28 — tile drag wiring, forwarded to BoxCard's per-box tile DndContext.
  sensors?: ReturnType<typeof useSensors>;
  onTileDragEnd?: (e: DragEndEvent) => void;
  setAnnounce?: (msg: string) => void;
  onAddToBox?: (box: { id: string; title: string }, opener: HTMLButtonElement) => void;
  dashboardEmpty?: boolean;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: box.id });
  return (
    <BoxCard
      box={box}
      isAdmin={isAdmin}
      editing={editing} arranging={arranging}
      position={position}
      dropTarget={dropTarget}
      onAcross={onAcross}
      onToggleFavorite={onToggleFavorite}
      onEdit={onEdit}
      onOpenIframe={onOpenIframe}
      onRename={onRename}
      onDelete={onDelete}
      showUptimeDisplay={showUptimeDisplay}
      density={density}
      sortable={{ attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging }}
      sensors={sensors}
      onTileDragEnd={onTileDragEnd}
      setAnnounce={setAnnounce}
      onAddToBox={onAddToBox}
      dashboardEmpty={dashboardEmpty}
    />
  );
}

// SPEC-health-triage §4.3 — centred, so the sticky header can't cover it;
// instant under reduced motion. Locate and arranging's scroll share it.
function scrollToTile(wrap: HTMLElement) {
  wrap.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// SPEC-242 D-4 — pulse a tile's status pip once when its status flips between
// poll cycles (AC-011/013). Tracks the previous status across renders: the first
// render (mount) never pulses, an unchanged status never pulses, and only the
// tile that changed pulses. Under prefers-reduced-motion the pip snaps to the new
// state with no animation (AC-012). Mirrors the shipped Catalog useStatusPulse.
function useStatusPulse(status: ServiceStatus): boolean {
  const prev = useRef(status);
  const [pulsing, setPulsing] = useState(false);
  useEffect(() => {
    if (prev.current === status) return;
    prev.current = status;
    if (prefersReducedMotion()) return;
    setPulsing(true);
    const t = setTimeout(() => setPulsing(false), 700);
    return () => clearTimeout(t);
  }, [status]);
  return pulsing;
}

// SPEC uptime-windows — the long rolling windows shown per tile, in display order.
// Mirrors the backend's gatus.UptimeWindows.
const UPTIME_WINDOW_ORDER = ['24h', '7d', '30d'];

// UptimeWindowsLine renders Gatus's computed 24h/7d/30d availability under the tile
// name — monitored services only. Returns null when there is no data so an
// unmonitored tile renders nothing extra and its height is unchanged (AC-U06).
function UptimeWindowsLine({ windows }: { windows?: Record<string, number> }) {
  if (!windows) return null;
  const parts = UPTIME_WINDOW_ORDER.filter((w) => typeof windows[w] === 'number');
  if (parts.length === 0) return null;
  return (
    <span className="app-grid-tool-uptime" data-testid="tile-uptime">
      {parts.map((w) => `${w} ${fmtUptime(windows[w])}`).join('  ·  ')}
    </span>
  );
}

// fmtCheckTime — local-time "MMM D, HH:MM" (24-hour, no UTC offset: cap4 AC-002
// judged local time more useful at a glance than an absolute one). Returns ''
// for an absent or unparseable stamp so AC-008 never renders "Invalid Date".
function fmtCheckTime(ts: string): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

// UptimeSparkline — specs/uptime-sparkline.md (the strip) + cap4 (the tooltip).
// A row of ≤20 dots, oldest→newest, green for a pass and red for a fail, under
// an "XX% / N checks" label. Renders nothing without checks, so an unmonitored
// tile keeps its height exactly (the same parity rule UptimeWindowsLine follows).
//
// Restored to AppGrid on 2026-09-21 after eleven weeks out of the product — see
// the header of uptime-sparkline.test.tsx for how it went missing. It is ported,
// not rewritten: the June behaviour is preserved except where a deviation is
// recorded in cap4 §8.
// #477 — the sparkline in words, for the tile link's description: "Last 20
// checks: 19 up, 1 down". Null when there is no strip to describe.
function recentChecksSummary(checks?: UptimeCheck[]): string | null {
  if (!checks || checks.length === 0) return null;
  // One pass. SPEC-tile-status-history AC-037 — slow passes count on their own.
  const n = { passed: 0, slow: 0, failed: 0 };
  for (const c of checks) n[checkResult(c)] += 1;
  const spoken = { passed: 'up', slow: 'slow', failed: 'down' } as const;
  if (checks.length === 1) return `Last check: ${spoken[checkResult(checks[0])]}`;
  return `Last ${checks.length} checks: ${n.passed} up, ${n.slow ? `${n.slow} slow, ` : ''}${n.failed} down`;
}

// SPEC-design-system-v2-migration R5b — the strip is the history meter
// (src/components/local/status-meter.tsx, the DS's status-meter) with homepad's
// extensions kept: each cell is role="img" with its result and time (AC-011),
// a hover tooltip with the same words (cap4, never on touch, AC-004), and the
// "75% / 4 checks" label. The strip's own words ("Last 20 checks: 19 up, 1
// down", #477) are the tile link's description, through its describedById.
// SPEC-tile-status-history AC-037 — a pass the API marked slow is an amber
// ▲ cell, so a Slow tile no longer has an all-green strip.
// tileStatus.checkResult, shared with the status panel's list.
const CHECK_STATE = (c: UptimeCheck): MeterState => CHECK_RESULT[checkResult(c)].meter;
// A check in words, the same for its cell's label and its tooltip: "Passed ·
// 41 ms", "Slow · 1.9 s", "Failed".
function checkWords(c: UptimeCheck): string {
  const ms = c.success && typeof c.durationMs === 'number' ? formatLatency(c.durationMs) : '';
  // " · " as the status line and the panel say it ("Slow · 1.9 s").
  return [CHECK_RESULT[checkResult(c)].word, ms].filter(Boolean).join(' · ');
}
// The tooltip's mark and colour per result; the marks are the panel's
// (CHECK_RESULT), with U+FE0E, so the tile and the panel agree.
// The tooltip's colour per result; its mark is CHECK_RESULT's glyph.
const TOOLTIP_CLASS: Record<ReturnType<typeof checkResult>, string | undefined> = {
  passed: 'uptime-tooltip-pass',
  slow: undefined,
  failed: 'uptime-tooltip-fail',
};

// `placeholder` — the same strip, unseen and unnamed: it holds the strip's
// place in the tile link while the visible one sits in the status button
// (SPEC-tile-status-history TASK-012), so the link lays out exactly as before.
function UptimeSparkline({ checks, id, placeholder = false }: { checks?: UptimeCheck[]; id?: string; placeholder?: boolean }) {
  // Index of the hovered cell, or null. Cleared on leave (AC-007, no delay).
  const [hovered, setHovered] = useState<number | null>(null);
  if (!checks || checks.length === 0) return null;
  const total = checks.length;
  const successes = checks.reduce((n, c) => (c.success ? n + 1 : n), 0);
  const pct = Math.round((successes / total) * 100);
  if (placeholder) {
    return (
      <span className="uptime-sparkline is-slot" aria-hidden="true">
        <StatusMeter variant="history" label="Checks" cells={checks.map(CHECK_STATE)} className="uptime-sparkline-dots" />
        <span className="uptime-label">
          {pct}% / {total} {total === 1 ? 'check' : 'checks'}
        </span>
      </span>
    );
  }
  // AC-004 — a touch device reports no hover capability, so the handlers are
  // never attached and a tap cannot flicker a tooltip into view. Absent
  // matchMedia (jsdom, very old browsers) is treated as hover-capable.
  const canHover = window.matchMedia?.('(hover: hover)').matches ?? true;
  const active = hovered != null ? checks[hovered] : null;
  const activeTime = active ? fmtCheckTime(active.timestamp) : '';
  const activeResult = active ? checkResult(active) : null;
  const activeWords = active ? checkWords(active) : '';
  return (
    <span className="uptime-sparkline" data-testid="uptime-sparkline">
      <StatusMeter
        variant="history"
        describedById={id}
        label="Checks"
        ariaLabel={recentChecksSummary(checks) ?? undefined}
        cells={checks.map(CHECK_STATE)}
        className="uptime-sparkline-dots"
        cellProps={(i) => {
          const c = checks[i];
          const time = fmtCheckTime(c.timestamp);
          const words = [checkWords(c), time];
          return {
            'data-testid': 'uptime-dot',
            'data-success': String(c.success),
            // AC-011 — role="img" is load-bearing: a label on a bare <span>
            // is one assistive tech may discard.
            role: 'img',
            'aria-label': words.filter(Boolean).join(' – '),
            onMouseEnter: canHover ? () => setHovered(i) : undefined,
            onMouseLeave: canHover ? () => setHovered(null) : undefined,
          };
        }}
      />
      {active && activeResult && (
        // Anchored to the strip's wrapper, above the cells; out of flow.
        <span className="uptime-tooltip" data-testid="uptime-tooltip" role="tooltip">
          {/* The cell's own words (checkWords, as its aria-label says them). */}
          <span className={TOOLTIP_CLASS[activeResult]} data-testid="uptime-tooltip-result">
            {`${CHECK_RESULT[activeResult].glyph} ${activeWords}`}
          </span>
          {activeTime && (
            <span className="uptime-tooltip-time" data-testid="uptime-tooltip-time">
              {activeTime}
            </span>
          )}
        </span>
      )}
      <span className="uptime-label" data-testid="uptime-label">
        {pct}% / {total} {total === 1 ? 'check' : 'checks'}
      </span>
    </span>
  );
}

// SPEC-tile-status-history TASK-012 — places the Compact / List status button
// exactly over the unseen status line and strip that hold their place in the
// tile link, so nothing on the tile moves (AC-005). CSS alone can't say
// where they are: in a List row the name, the line and the strip share the
// row by flex shrink, so the line's left edge depends on the name. So it is
// measured: after each render (the line's words change with the status) and
// whenever the tile, the name or the line changes size (a resize, a font
// that arrives late). Before the first paint, so it never flashes.
function useStatusOverlay(
  active: boolean,
  wrapRef: React.RefObject<HTMLDivElement | null>,
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  // What changes the line's words (and so its width): re-measured only then.
  words: string,
  // Whether the tile draws a strip: one that mounts later (the first checks
  // arrive) joins the observer then. Its own flag, so a latency change in
  // `words` doesn't re-observe the tile on every poll.
  hasStrip: boolean,
) {
  const place = useCallback(() => {
    const wrap = wrapRef.current;
    const btn = buttonRef.current;
    if (!wrap || !btn) return;
    const line = wrap.querySelector('.app-grid-tool-statusslot');
    if (!line) return;
    const strip = wrap.querySelector('.uptime-sparkline.is-slot');
    const w = wrap.getBoundingClientRect();
    const a = line.getBoundingClientRect();
    const b = strip?.getBoundingClientRect() ?? a;
    const box = {
      left: `${Math.min(a.left, b.left) - w.left}px`,
      top: `${Math.min(a.top, b.top) - w.top}px`,
      width: `${Math.max(a.right, b.right) - Math.min(a.left, b.left)}px`,
      height: `${Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top)}px`,
      // The line's own width too: in a List row the unseen line's width is
      // set by the row (a widget line is capped at 62% of it and may shrink),
      // which the button's own row can't reproduce. The strip takes the rest.
      '--status-line-w': `${a.width}px`,
    };
    for (const [k, v] of Object.entries(box)) {
      if (btn.style.getPropertyValue(k) !== v) btn.style.setProperty(k, v);
    }
  }, [wrapRef, buttonRef]);
  // On mount and when the words change; before paint, so it never flashes.
  // #955 — React runs a tile's layout effects before its ancestors', so on
  // the commit that packs the grid this measures the unpacked row. The grid
  // re-places every overlay once it has packed (replaceStatusOverlays, from
  // useBoxPack's onPacked), in the same layout phase, so the button is on
  // its line before anything else runs. While active, this tile is on that
  // list.
  useLayoutEffect(() => {
    if (!active) return;
    place();
    overlayPlacers.add(place);
    return () => {
      overlayPlacers.delete(place);
    };
  }, [active, place, words]);
  // A resize, or a font that arrives late, changes the tile, the name or the
  // line: one observer for the whole grid (observeSize) re-places this tile.
  useEffect(() => {
    if (!active) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const els = [wrap, ...wrap.querySelectorAll<HTMLElement>('.app-grid-tool-name, .app-grid-tool-statusslot, .uptime-sparkline.is-slot')];
    const stops = els.map((el) => observeSize(el, place));
    return () => stops.forEach((stop) => stop());
  }, [active, place, wrapRef, hasStrip]);
}

// #955 — the placers of every mounted status overlay. The grid runs them
// after a pack that moved or resized a box (AppGrid's onPacked): a tile placed
// before the pack, or one whose words didn't change, is then put back on its
// line in the same commit, not a frame later when its ResizeObserver runs.
const overlayPlacers = new Set<() => void>();
function replaceStatusOverlays() {
  for (const place of overlayPlacers) place();
}
// What a pack writes: the grid's and each box's inline style and the column
// count, on these box elements (arranging remounts every box, and a new box
// is unpacked until the pack writes it, even with the same values). The same
// elements with the same values: no box moved or resized since the last
// check, and no overlay needs a re-place.
type PackSeen = { boxes: Element[]; sig: string };
function packChanged(grid: HTMLElement | null, seen: { current: PackSeen }): boolean {
  if (!grid) return false;
  const boxes = Array.from(grid.querySelectorAll(':scope > .app-grid-box'));
  const sig = [grid.getAttribute('data-columns') ?? '', grid.getAttribute('style') ?? '', ...boxes.map((b) => b.getAttribute('style') ?? '')].join('|');
  const prev = seen.current;
  const same = sig === prev.sig && boxes.length === prev.boxes.length && boxes.every((b, i) => b === prev.boxes[i]);
  seen.current = { boxes, sig };
  return !same;
}

// One ResizeObserver for every tile's status overlay, not one per tile.
let sizeObserver: ResizeObserver | null = null;
const sizeCallbacks = new Map<Element, Set<() => void>>();
function observeSize(el: Element, cb: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {};
  sizeObserver ??= new ResizeObserver((entries) => {
    for (const e of entries) sizeCallbacks.get(e.target)?.forEach((f) => f());
  });
  let set = sizeCallbacks.get(el);
  if (!set) {
    set = new Set();
    sizeCallbacks.set(el, set);
    sizeObserver.observe(el);
  }
  set.add(cb);
  return () => {
    const s = sizeCallbacks.get(el);
    if (!s) return;
    s.delete(cb);
    if (s.size === 0) {
      sizeCallbacks.delete(el);
      sizeObserver?.unobserve(el);
    }
  };
}

// One tool link: icon plate + name, opens the tool in a new tab (AC-011, §6.4).
// The visible name truncates; the accessible name (aria-label) + native title
// carry the full string (§6.2.1). A favorite ★ toggle (#240) sits in the corner
// as a SIBLING of the <a> (interactive content can't nest in an anchor) — its
// own <button>, painted above the link, so a real center click hits the star,
// not the navigation; the handler preventDefault/stopPropagation guard the rest.
// The visible widget line. The first field sits in its own span that never
// shrinks, so it stays readable at 320px while the rest ellipses (AC-009). A
// stale line leads with ◷ instead of fading, which would drop below AA (AC-012).
function WidgetText({ line }: { line: WidgetLine }) {
  const [first, ...rest] = line.parts;
  return (
    <>
      <span className="tile-widget-first">{line.stale ? `◷ ${first}` : first}</span>
      {rest.length > 0 && <span className="tile-widget-rest">{` · ${rest.join(' · ')}`}</span>}
    </>
  );
}

function ToolLink({
  service,
  theme,
  editing,
  arranging,
  onToggleFavorite,
  onEdit,
  onOpenIframe,
  showUptimeDisplay,
  density,
  sortable,
  copy = false,
}: {
  service: Service;
  theme: 'light' | 'dark';
  // v21 — admin edit mode: render the pencil affordance + mark the tile editable.
  editing: boolean;
  // v29 — arrange mode (ANY user). Gates the personal ★ control.
  arranging: boolean;
  // `fromCopy` — the ★ pressed was on a Favorites copy (focus plan, AC-012).
  onToggleFavorite: (id: string, fromCopy?: boolean) => void;
  onEdit: (service: Service, opener: HTMLElement | null) => void;
  // v23 — open the in-app embed overlay for a clickAction='iframe' tile.
  onOpenIframe: (service: Service) => void;
  showUptimeDisplay: boolean;
  // SPEC-tile-density — the active density. Large keeps the legacy name-only tile;
  // compact/list add the status line and reshape (via CSS keyed on data-density).
  density: TileDensity;
  // v28 — dnd-kit sortable wiring, present only when the tile is draggable (edit
  // mode, via SortableTile). Applied to the wrapper (node ref + lifted transform)
  // and the grip <button> (activator ref + listeners). Same shape as BoxSortable.
  sortable?: BoxSortable;
  // SPEC-favorites-recents §4.1 — a copy in the Favorites box.
  copy?: boolean;
}) {
  const fav = service.favorite;
  // SPEC-242 D-4 — one-shot pulse when this tile's status changes on a live poll.
  const pulsing = useStatusPulse(service.status);
  const parts = tileStatusParts(service, Date.now());
  // SPEC-status-widgets §2.2 — the widget line. `hasWidget` reserves the Large
  // line in every state; `wl` is the values to show, or null when the tile falls
  // back to today's line: an outage wins, and loading/error show nothing.
  const lineId = useId();
  // #477 — cap4 AC-006 (a focus tooltip on each dot) is withdrawn: the dots sit
  // inside the tile link and can't be focusable. Keyboard and screen-reader
  // users get the same data as the link's description instead, and the
  // status panel's list (SPEC-tile-status-history D-6).
  const checksId = useId();
  const checksText = showUptimeDisplay ? recentChecksSummary(service.uptimeChecks) : null;
  const hasWidget = useContext(ShowWidgetsContext) && !!service.widget;
  const wl = hasWidget && service.status !== 'DOWN' ? widgetLine(service.widget, density, Date.now()) : null;
  const editRef = useRef<HTMLButtonElement>(null);
  // SPEC-tile-status-history AC-001 — the status is a button that opens the
  // status panel, for the people who get one (not a kid, not while arranging).
  // Large: the corner symbol itself. Compact and List: the status line and the
  // strip, which leave the tile link for a sibling button laid exactly over
  // the place they had in it (see useStatusOverlay).
  const statusPanel = useContext(StatusPanelContext);
  const canOpen = statusPanel.canOpen;
  const open = canOpen && statusPanel.openKey === statusKey(service.id, copy);
  const statusRef = useRef<HTMLButtonElement>(null);
  const overlay = canOpen && density !== 'large';
  const wrapRef = useRef<HTMLDivElement>(null);
  const setSortableNode = sortable?.setNodeRef;
  // One stable ref for the wrap: an inline one would hand dnd-kit null and
  // the node again on every render (a re-measure on each drag move).
  const setWrap = useCallback(
    (el: HTMLDivElement | null) => {
      wrapRef.current = el;
      setSortableNode?.(el);
    },
    [setSortableNode],
  );
  useStatusOverlay(
    overlay,
    wrapRef,
    statusRef,
    `${density}|${parts.word}|${parts.detail ?? ''}|${wl ? wl.parts.join('·') : ''}|${showUptimeDisplay}|${service.uptimeChecks?.length ? 'strip' : ''}`,
    showUptimeDisplay && !!service.uptimeChecks?.length,
  );
  // The panel anchored to this tile's status closes when the button goes:
  // the tile unmounts, or a density change swaps the button for another.
  const releaseStatus = statusPanel.release;
  useEffect(() => {
    const el = statusRef.current;
    if (!el) return;
    return () => releaseStatus(el);
  }, [releaseStatus, canOpen, density]);
  // Only built for someone who gets the panel (not a kid, not arranging).
  const statusButtonProps = canOpen && {
    type: 'button' as const,
    ref: statusRef,
    'aria-label': statusButtonName(service, Date.now()),
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': open,
    'aria-controls': open ? statusPanel.popupId : undefined,
    onClick: () => {
      if (statusRef.current) statusPanel.toggle(service, copy, statusRef.current);
    },
  };
  // v23 — how this tile navigates (SPEC-tile-click-action §5). Absent/undefined
  // is treated as 'new_tab' (AC-014, the hardcoded prior behavior). new_tab keeps
  // target=_blank + the safe rel; same_tab drops target so the current tab
  // navigates; iframe keeps href (right-click "open in new tab" still works,
  // AC-007) but intercepts the left-click to open IframeOverlay (AC-005).
  const action = service.clickAction ?? 'new_tab';
  // SPEC-favorites-recents §4.5 — a press records nothing (Recently opened is gone).
  const linkProps: React.ComponentPropsWithoutRef<'a'> =
    action === 'new_tab'
      ? { target: '_blank', rel: 'noreferrer noopener' }
      : action === 'iframe'
        ? {
            onClick: (e) => {
              e.preventDefault();
              onOpenIframe(service);
            },
          }
        : {}; // same_tab — plain in-tab navigation, no target/rel
  // The v16 status line, Compact and List only (Large is the name-only tile).
  // R5 (U-1): the tier's symbol and word in the tier's text colour, then the
  // response time or the outage length ("✕︎ Down · 6m"); the detail appears
  // only when the API sends it (OQ-6). `slot` draws it unseen in the link,
  // holding its place while the visible one is in the status button.
  const statusLine = (slot: boolean) => (
    <span
      className={`app-grid-tool-statusline${slot ? ' app-grid-tool-statusslot' : ''}`}
      data-testid={slot ? undefined : 'tile-statusline'}
      aria-hidden={slot || undefined}
      // The unseen copy keeps only what shapes its box (data-widget makes it
      // a flex line); the status attributes are the visible line's alone.
      data-status={slot ? undefined : service.status}
      data-tier={slot ? undefined : parts.tier}
      data-widget={wl ? (wl.stale ? 'stale' : 'ok') : undefined}
    >
      {/* SPEC-status-widgets AC-007 — the widget values take this line's
          place while the app is not offline; only the text changes. A
          slow app keeps its symbol in front, so the tier is never the
          rim's colour alone. */}
      {wl ? (
        <>
          {parts.tier === 'slow' && (
            <span className="tile-status-glyph" aria-hidden="true">{`${parts.glyph} `}</span>
          )}
          <WidgetText line={wl} />
        </>
      ) : (
        <>
          <span className="tile-status-word">
            <span aria-hidden="true">{`${parts.glyph} `}</span>
            {parts.word}
          </span>
          {parts.detail && <span className="tile-status-detail">{` · ${parts.detail}`}</span>}
        </>
      )}
    </span>
  );
  // SPEC-242 §5 — the per-tile status mark. A SIBLING of the <a> (not nested),
  // so it stays out of the anchor's accessible name. SPEC-design-system-v2-
  // migration R5 (§3.1, U-1): it is the tier's symbol as TEXT in the tier's
  // colour, never a dot or a pill. Large draws it top-left (the ★ is
  // top-right). After the link in the DOM, so its tab stop follows the link's
  // (SPEC-tile-status-history AC-007); it is absolutely placed, so the order
  // moves nothing. Inert (role="img", pointer-events: none) for a kid and
  // while arranging, as in 18.15.1; otherwise, on Large, the button.
  // Compact and List draw the inert mark for assistive tech only (visually
  // hidden): their status line leads with the same symbol and word; with the
  // panel, the status button says it instead.
  const markProps = {
    className: `app-grid-tool-status${pulsing ? ' app-grid-tool-status--pulse' : ''}`,
    'data-testid': 'tile-status',
    'data-status': service.status,
    'data-tier': parts.tier,
    'data-pulsing': pulsing ? 'true' : 'false',
    title: STATUS_LABEL[service.status] ?? service.status,
  };
  const mark = !canOpen ? (
    <span {...markProps} role="img" aria-label={`status: ${STATUS_LABEL[service.status] ?? service.status}`}>
      {parts.glyph}
    </span>
  ) : density === 'large' && statusButtonProps ? (
    <button {...markProps} {...statusButtonProps}>
      {parts.glyph}
    </button>
  ) : null;
  const strip = (slot: boolean) =>
    showUptimeDisplay &&
    (slot ? (
      <UptimeSparkline checks={service.uptimeChecks} placeholder />
    ) : (
      <UptimeSparkline checks={service.uptimeChecks} id={checksId} />
    ));
  return (
    <div
      ref={setWrap}
      className={`app-grid-tool-wrap${editing ? ' is-editing' : ''}${sortable?.isDragging ? ' is-grabbed' : ''}`}
      // SPEC-dashboard-empty-loading §3.4 — App.tsx finds the first app added
      // from a box's Library session by this id to return focus to its tile.
      data-service-id={service.id}
      data-favorite-copy={copy || undefined}
      style={
        sortable
          ? { transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }
          : undefined
      }
    >
      <a
        className="app-grid-tool"
        data-testid="tool-link"
        data-status={service.status}
        data-tier={parts.tier}
        href={safeHref(service.url)}
        aria-label={service.name}
        aria-describedby={[wl ? lineId : '', checksText ? checksId : ''].filter(Boolean).join(' ') || undefined}
        title={service.name}
        {...linkProps}
      >
        <span className="app-grid-tool-icon">
          <img
            src={iconSrc(service, theme, 0)}
            alt=""
            data-fallback={initialBadge(service.name)}
            onError={onIconError}
          />
        </span>
        {/* SPEC-tile-density — the name + (compact/list) status line share a text
            block. In Large the block is `display:contents` (CSS), so the name and
            uptime line lay out exactly as the legacy tile; in compact/list it is a
            real flex column that stacks the name over the status line. */}
        <span className="app-grid-tool-text">
          <span className="app-grid-tool-name">{service.name}</span>
          {/* Large: one widget line under the name, reserved (empty) on a widget
              tile while it has nothing to show, so the tile never jumps (AC-008). */}
          {density === 'large' && hasWidget && (
            <span className="app-grid-tool-widget" data-testid="tile-widget">
              {wl && <WidgetText line={wl} />}
            </span>
          )}
          {density !== 'large' && statusLine(overlay)}
          {/* cap6 — the global admin toggle gates the uptime line here (D2, render
              gate not data suppression). When off, the tile renders as if it had
              no uptime data (AC-002/003); the status pip above is untouched. */}
          {showUptimeDisplay && <UptimeWindowsLine windows={service.uptimeWindows} />}
          {/* The sparkline sits under the same gate. cap6 calls its subject "the
              per-tile uptime sparkline" in its own prose — written while the
              strip was still on the tile — so one preference governing both
              uptime elements is what that spec always described. */}
          {strip(overlay)}
        </span>
      </a>
      {mark}
      {/* SPEC-tile-status-history TASK-012 — Compact and List: the status
          line and the strip, as one button, at the exact place they hold in
          the link (the unseen copies there keep the link's layout). */}
      {overlay && statusButtonProps && (
        <button {...statusButtonProps} className="app-grid-tool-statusbtn" data-testid="tile-status" data-status={service.status} data-tier={parts.tier}>
          {statusLine(false)}
          {strip(false)}
        </button>
      )}
      {/* AC-010 — the link's name stays the service name; the widget line is its
          description, in words ("3 this week, 1 in queue. Updated 12 min ago"). */}
      {wl && (
        <span id={lineId} className="sr-only">
          {wl.description}
        </span>
      )}
      {/* v29 §3.2 — the ★ does two jobs and only ONE is withdrawn here. In
          arrange mode it is the control it has always been. Outside it, a
          favorited tile keeps a visible but INERT ★ (the state is still
          information the user needs), while an unfavorited tile renders nothing
          at all — an inert ☆ on every tile would be a dead control, which is
          worse than the stray-tap this fixes.

          Gated on `arranging`, NOT `editing`: favoriting is per-user
          (POST/DELETE /api/favorites/{id} carry no requireAdmin, and
          shared_catalog_test.go asserts favorites stay per-user), so gating it
          on the admin flag would have silently removed favoriting from every
          non-admin user. */}
      {arranging ? (
        <button
          type="button"
          className={`app-grid-tool-fav${fav ? ' is-favorite' : ''}`}
          data-testid="tile-favorite"
          aria-pressed={fav}
          aria-label={fav ? `Unpin ${service.name} from favorites` : `Pin ${service.name} to favorites`}
          title={fav ? 'Favorited' : 'Favorite'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleFavorite(service.id, copy);
          }}
        >
          {/* SPEC-edit-mode-controls AC-030 — outline off, filled on, in the
              same box; the colour change is the button's (.is-favorite). */}
          <StarIcon filled={fav} size={ICON_SIZE.tile} />
        </button>
      ) : (
        fav && (
          /* role="img" rather than a bare aria-label span: a span with only an
             aria-label can be dropped by assistive tech (same reason the uptime
             dots carry it). Not focusable, no handler, no button semantics. */
          <span
            className="app-grid-tool-fav is-favorite is-indicator"
            data-testid="tile-favorite-indicator"
            role="img"
            aria-label={`${service.name} is a favorite`}
          >
            <StarIcon filled size={ICON_SIZE.tile} />
          </span>
        )
      )}
      {/* v21 §8.1 — per-tile pencil edit affordance. A SIBLING of the <a> (like
          the ★ and status pip), painted BOTTOM-right so it pairs with the ★
          (top-right) and never shares a row/tap with it. Rendered ONLY in admin
          edit mode (editing) — absent from the DOM otherwise (AC-001), no
          zero-opacity ghost. Opens the edit modal for this tile and hands its own
          element up as the focus-return target (AC-013). */}
      {editing && (
        <button
          type="button"
          ref={editRef}
          className="app-grid-tool-edit"
          data-testid="tile-edit"
          aria-label={`Edit tile: ${service.name}`}
          title="Edit tile"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onEdit(service, editRef.current);
          }}
        >
          <PencilIcon size={ICON_SIZE.tile} />
        </button>
      )}
      {/* v28 §8.1/§8.2 — the tile drag grip. A real <button> and the SOLE drag
          origin (pointer, touch, AND keyboard); it carries the useSortable
          listeners/attributes (not the tile wrapper) so navigate vs. reorder never
          collide (§4.1). Bottom-LEFT — the horizontal mirror of the pencil
          (bottom-right), the fourth tile corner (§8.1). Rendered ONLY in edit mode
          with sortable wiring present — absent from the DOM otherwise (AC-001/013),
          no zero-opacity ghost. aria-pressed signals the picked-up state. */}
      {editing && sortable && (
        <button
          type="button"
          ref={sortable.setActivatorNodeRef}
          {...sortable.attributes}
          {...(sortable.listeners as React.DOMAttributes<HTMLButtonElement>)}
          className="app-grid-tool-grip"
          data-testid="tile-drag-handle"
          data-service-id={service.id}
          aria-label={`Reorder ${service.name}`}
          aria-pressed={sortable.isDragging}
        >
          <GripIcon size={ICON_SIZE.tile} />
        </button>
      )}
    </div>
  );
}

function onIconError(e: React.SyntheticEvent<HTMLImageElement>) {
  const img = e.currentTarget;
  const fb = img.dataset.fallback;
  if (fb && img.src !== fb) img.src = fb;
}

// "+ Add box" title-prompt modal (§6.5) — styled dialog, not window.prompt.
// Confirm → create; empty/whitespace disables Create; Esc / scrim / Cancel → no
// box (AC-021).
function AddBoxModal({
  onCreate,
  onClose,
}: {
  onCreate: (title: string) => Promise<true | string>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Escape + scrim dismiss live in Modal; keep first-field focus here.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = async () => {
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    const r = await onCreate(t);
    if (r !== true) {
      setError(r);
      setBusy(false);
    }
  };

  return (
    <Modal
      onDismiss={onClose}
      overlayClassName="launcher-overlay add-offer-overlay"
      overlayTestId="add-box-modal"
      dismissOn="mousedown"
    >
      <div className="add-offer-panel" role="dialog" aria-modal="true" aria-label="Add box">
        <h2 className="add-offer-title">Add box</h2>
        <label className="add-offer-field">
          <span className="add-offer-label">Box title</span>
          <input
            id="add-box-input"
            data-testid="add-box-input"
            ref={inputRef}
            className="settings-input"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError('');
            }}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </label>
        {error && <p className="app-grid-add-error" role="alert">{error}</p>}
        <div className="add-offer-actions">
          <button
            type="button"
            className="settings-ghost-btn"
            data-testid="add-box-cancel"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="library-add"
            data-testid="add-box-create"
            disabled={!title.trim() || busy}
            onClick={submit}
          >
            Create
          </button>
        </div>
      </div>
    </Modal>
  );
}
