import { acrossOfSpan, isFavoritesBox, SPANS, type Box } from './appGridLayout';

// SPEC-dashboard-empty-loading §3.1 — the skeleton cache. While the dashboard
// loads, AppGrid draws the shape of the last grid this device showed THIS user,
// so nothing jumps when the apps arrive (AC-003). One localStorage entry, one
// user: the shape is per user (AC-019) and holds no names or ids beyond the user
// id that says whose shape it is.
//
// The entry is `{ v: 2, user, boxes: [{ across, count, collapsed }] }`
// (SPEC-box-layout-fill §5.8):
//   across    the box's Tiles across setting (0 = Auto, 1–6)
//   count     the EXACT number of apps the user sees in it — the packer uses
//             it for the box's width and rows
//   collapsed whether the box drew folded (SPEC-group-header-collapse AC-018;
//             AppGrid passes the real flag, never written while arranging)
// SPEC-favorites-recents §4.6 — the Favorites box is one of the boxes, first,
// marked `favorites: true` (the only box that carries the key), so a skeleton
// drawn for an empty dashboard can leave it out: with no apps there are no
// favorites.
// Entries written before 18.12.0 also carry `recent` (whether the Recently
// opened row drew). That row is gone: the flag is read past and never written,
// so an old entry still draws, with no row (same version).
// A version-1 entry (18.17.0 and before) holds `span` (3, 4, 6, 12) instead of
// `across`: it is read and each span mapped the way migration 0027 maps it, so
// the first load after the upgrade draws the right skeleton (AC-055).

export const SHAPE_KEY = 'homepad.gridShape';
export const SHAPE_VERSION = 2;
export const SHAPE_WRITE_DELAY_MS = 500;
const MAX_COUNT = 999;

export type ShapeBox = { across: number; count: number; collapsed: boolean; favorites?: true };
export type GridShape = { boxes: ShapeBox[] };
type StoredShape = GridShape & { v: number; user: string };

// OQ-1 — no cache, a bad one, or another user's: three Auto boxes of 3, 3
// and 4 tiles (SPEC-box-layout-fill §5.8).
export const FALLBACK_SHAPE: GridShape = {
  boxes: [
    { across: 0, count: 3, collapsed: false },
    { across: 0, count: 3, collapsed: false },
    { across: 0, count: 4, collapsed: false },
  ],
};

// A box of the given version: v2 holds `across` 0–6, v1 a span.
function validBox(b: unknown, v: number): boolean {
  if (!b || typeof b !== 'object') return false;
  const { span, across, count, collapsed, favorites } = b as Record<string, unknown>;
  const width =
    v === 1
      ? (SPANS as readonly unknown[]).includes(span)
      : typeof across === 'number' && Number.isInteger(across) && across >= 0 && across <= 6;
  return (
    (favorites === undefined || favorites === true) &&
    width &&
    typeof count === 'number' &&
    Number.isInteger(count) &&
    count >= 0 &&
    count <= MAX_COUNT &&
    typeof collapsed === 'boolean'
  );
}

// readShape returns this user's cached shape, or null when it is missing, bad
// (does not parse, another version, a span or count out of range) or another
// user's. A storage read that throws counts as missing too. Never throws.
export function readShape(userId: string | undefined): GridShape | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(SHAPE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as (Partial<StoredShape> & { boxes?: unknown[] }) | null;
    if (!p || typeof p !== 'object') return null;
    if ((p.v !== SHAPE_VERSION && p.v !== 1) || p.user !== userId) return null;
    const v = p.v;
    if (!Array.isArray(p.boxes) || !p.boxes.every((b) => validBox(b, v))) return null;
    return {
      boxes: (p.boxes as Record<string, unknown>[]).map((b) =>
        copyBox(v === 1 ? { ...(b as unknown as ShapeBox), across: acrossOfSpan(b.span as number) } : (b as unknown as ShapeBox)),
      ),
    };
  } catch {
    return null;
  }
}

function copyBox(b: ShapeBox): ShapeBox {
  return { across: b.across, count: b.count, collapsed: b.collapsed, ...(b.favorites ? { favorites: true as const } : {}) };
}

// shapeOf turns the boxes AppGrid renders into the cached form, in render order.
// `isCollapsed` says whether a box drew folded (SPEC-group-header-collapse);
// without it every box is written open.
export function shapeOf(boxes: Box[], isCollapsed: (box: Box) => boolean = () => false): GridShape {
  return {
    boxes: boxes.map((b) => ({
      across: b.across,
      count: Math.min(b.tools.length, MAX_COUNT),
      collapsed: isCollapsed(b),
      ...(isFavoritesBox(b) ? { favorites: true as const } : {}),
    })),
  };
}

// shapeKey is a compact, lossless string for a shape ("2|4:30:0,0:0:1"; the
// box count leads, so a shape with no boxes is "0|", never the empty string):
// AppGrid keys its write effect on it, which is cheaper per render than JSON.
export function shapeKey(shape: GridShape): string {
  return `${shape.boxes.length}|${shape.boxes.map((b) => `${b.favorites ? 'f' : ''}${b.across}:${b.count}:${b.collapsed ? 1 : 0}`).join(',')}`;
}

function serialize(userId: string, shape: GridShape): string {
  const entry: StoredShape = {
    v: SHAPE_VERSION,
    user: userId,
    boxes: shape.boxes.map(copyBox),
  };
  return JSON.stringify(entry);
}

// One grid per page, so one pending write per page.
let pending: ReturnType<typeof setTimeout> | null = null;

// scheduleShapeWrite writes `shape` under `userId` after SHAPE_WRITE_DELAY_MS.
// A newer call replaces a pending one, so a burst of changes is one write. A
// shape equal to the stored entry is not written again. Storage errors are
// swallowed: the cache is a nicety, never a reason to break the dashboard.
export function scheduleShapeWrite(userId: string, shape: GridShape): void {
  cancelPendingShapeWrite();
  const next = serialize(userId, shape);
  pending = setTimeout(() => {
    pending = null;
    try {
      if (localStorage.getItem(SHAPE_KEY) === next) return;
      localStorage.setItem(SHAPE_KEY, next);
    } catch {
      /* private mode / storage disabled — draw the fallback next time */
    }
  }, SHAPE_WRITE_DELAY_MS);
}

// cancelPendingShapeWrite drops a queued write. AppGrid calls it on unmount and
// when arrange mode turns on; sign-out calls it (through clearShapeCache) before
// removing the key, so a write queued just before sign-out can't put it back.
export function cancelPendingShapeWrite(): void {
  if (pending !== null) {
    clearTimeout(pending);
    pending = null;
  }
}

// clearShapeCache is sign-out's half of AC-019: cancel, then remove the key.
export function clearShapeCache(): void {
  cancelPendingShapeWrite();
  try {
    localStorage.removeItem(SHAPE_KEY);
  } catch {
    /* as above */
  }
}
