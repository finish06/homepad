import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Service } from '../api';
import type { Box } from './appGridLayout';
import {
  cancelPendingShapeWrite,
  clearShapeCache,
  FALLBACK_SHAPE,
  readShape,
  scheduleShapeWrite,
  SHAPE_KEY,
  SHAPE_WRITE_DELAY_MS,
  shapeKey,
  shapeOf,
} from './gridShapeCache';

// SPEC-dashboard-empty-loading §3.1 — AC-006, AC-019, AC-020 (the cache half).
// SPEC-box-layout-fill §5.8, AC-055 — version 2 holds tiles across, not spans.

const tools = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}` }) as Service);
const box = (id: string, across: number, n: number): Box => ({ id, title: `Box ${id}`, across, tools: tools(n) });
const stored = () => JSON.parse(localStorage.getItem(SHAPE_KEY) ?? 'null');

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  cancelPendingShapeWrite();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('shapeOf / scheduleShapeWrite — what is stored (AC-006)', () => {
  it('writes only the version, the user and per box across, exact count and collapsed', () => {
    const shape = shapeOf([box('c1', 3, 30), box('c2', 0, 0), box('', 4, 2)]);
    scheduleShapeWrite('u1', shape);
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS);
    const s = stored();
    // SPEC-favorites-recents AC-022 — no `recent` field any more.
    expect(Object.keys(s).sort()).toEqual(['boxes', 'user', 'v']);
    expect(s).toEqual({
      v: 2,
      user: 'u1',
      boxes: [
        { across: 3, count: 30, collapsed: false },
        { across: 0, count: 0, collapsed: false },
        { across: 4, count: 2, collapsed: false },
      ],
    });
    for (const b of s.boxes) expect(Object.keys(b).sort()).toEqual(['across', 'collapsed', 'count']);
    // No names or ids beyond the user id.
    expect(localStorage.getItem(SHAPE_KEY)).not.toMatch(/Box|c1|c2|s0/);
  });

  it('keeps counts above 12 exact (the packer uses the full count)', () => {
    scheduleShapeWrite('u1', shapeOf([box('c1', 3, 47)]));
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS);
    expect(stored().boxes[0].count).toBe(47);
  });

  it('writes collapsed as false until #718 supplies it (AC-020)', () => {
    expect(shapeOf([box('c1', 3, 1)]).boxes[0].collapsed).toBe(false);
    expect(shapeOf([box('c1', 3, 1)], () => true).boxes[0].collapsed).toBe(true);
  });

  it('debounces: a burst is one write, after 500 ms', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    scheduleShapeWrite('u1', shapeOf([box('c1', 3, 1)]));
    vi.advanceTimersByTime(200);
    scheduleShapeWrite('u1', shapeOf([box('c1', 5, 1)]));
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS - 1);
    expect(set).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(set).toHaveBeenCalledTimes(1);
    expect(stored().boxes[0].across).toBe(5);
  });

  it('skips a write equal to the stored entry', () => {
    const shape = shapeOf([box('c1', 3, 1)]);
    scheduleShapeWrite('u1', shape);
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    scheduleShapeWrite('u1', shapeOf([box('c1', 3, 1)]));
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS);
    expect(set).not.toHaveBeenCalled();
  });

  it('cancelPendingShapeWrite drops a queued write', () => {
    scheduleShapeWrite('u1', shapeOf([box('c1', 3, 1)]));
    cancelPendingShapeWrite();
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS * 2);
    expect(localStorage.getItem(SHAPE_KEY)).toBeNull();
  });

  it('a write that throws is swallowed', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    scheduleShapeWrite('u1', shapeOf([box('c1', 3, 1)]));
    expect(() => vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS)).not.toThrow();
  });
});

describe('readShape — per user, bad entries count as missing (AC-006, AC-019)', () => {
  const put = (v: unknown) => localStorage.setItem(SHAPE_KEY, typeof v === 'string' ? v : JSON.stringify(v));
  const good = { v: 2, user: 'u1', recent: true, boxes: [{ across: 4, count: 30, collapsed: true }] };

  it('reads this user\'s entry', () => {
    put(good);
    expect(readShape('u1')).toEqual({ boxes: [{ across: 4, count: 30, collapsed: true }] });
  });

  // AC-055 — a version-1 entry (18.17.0) is read, each span mapped as
  // migration 0027 maps it.
  it('converts a version-1 entry: span → tiles across', () => {
    put({ v: 1, user: 'u1', boxes: [3, 4, 6, 12].map((span) => ({ span, count: 2, collapsed: false })) });
    expect(readShape('u1')!.boxes.map((b) => b.across)).toEqual([2, 3, 4, 0]);
    put({ v: 1, user: 'u1', boxes: [{ span: 5, count: 1, collapsed: false }] });
    expect(readShape('u1')).toBeNull();
  });

  // SPEC-favorites-recents AC-022 — an entry from before 18.12.0 carries
  // `recent`; it still reads (same version), and the flag is dropped.
  it('an old entry with recent still reads, without the flag', () => {
    put(good);
    expect(readShape('u1')).not.toHaveProperty('recent');
    const { recent: _gone, ...noRecent } = good;
    put(noRecent);
    expect(readShape('u1')).toEqual({ boxes: [{ across: 4, count: 30, collapsed: true }] });
  });

  it('another user\'s entry counts as missing', () => {
    put(good);
    expect(readShape('u2')).toBeNull();
  });

  it('no user id reads nothing', () => {
    put(good);
    expect(readShape(undefined)).toBeNull();
  });

  it.each([
    ['junk', '{not json'],
    ['null', 'null'],
    ['another version', { ...good, v: 3 }],
    ['a bad across', { ...good, boxes: [{ across: 7, count: 1, collapsed: false }] }],
    ['a span in a version-2 entry', { ...good, boxes: [{ span: 6, count: 1, collapsed: false }] }],
    ['a fractional count', { ...good, boxes: [{ across: 4, count: 1.5, collapsed: false }] }],
    ['a negative count', { ...good, boxes: [{ across: 4, count: -1, collapsed: false }] }],
    ['a count over 999', { ...good, boxes: [{ across: 4, count: 1000, collapsed: false }] }],
    ['a non-boolean collapsed', { ...good, boxes: [{ across: 4, count: 1, collapsed: 'no' }] }],
    ['boxes not an array', { ...good, boxes: {} }],
  ])('%s counts as missing', (_label, value) => {
    put(value);
    expect(readShape('u1')).toBeNull();
  });

  it('a read that throws counts as missing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readShape('u1')).toBeNull();
  });

  it('the fallback is three Auto boxes of 3, 3 and 4 (OQ-1, SPEC-box-layout-fill §5.8)', () => {
    expect(FALLBACK_SHAPE).toEqual({
      boxes: [
        { across: 0, count: 3, collapsed: false },
        { across: 0, count: 3, collapsed: false },
        { across: 0, count: 4, collapsed: false },
      ],
    });
  });
});

describe('clearShapeCache — sign-out (AC-019)', () => {
  it('cancels a pending write first, then removes the key', () => {
    put();
    scheduleShapeWrite('u1', shapeOf([box('c1', 12, 1)]));
    clearShapeCache();
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS * 2);
    expect(localStorage.getItem(SHAPE_KEY)).toBeNull();
  });

  it('a remove that throws is swallowed', () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => clearShapeCache()).not.toThrow();
  });

  function put() {
    localStorage.setItem(SHAPE_KEY, JSON.stringify({ v: 2, user: 'u1', recent: false, boxes: [] }));
  }
});

// SPEC-favorites-recents §4.6 — the Favorites box is marked in the shape.
describe('the Favorites box in the shape', () => {
  const fav: Box = { ...box('__favorites__', 0, 3), kind: 'favorites' };
  it('shapeOf marks it, and only it, with favorites: true; it is written and read back', () => {
    const shape = shapeOf([fav, box('c1', 3, 2)]);
    expect(shape.boxes).toEqual([
      { across: 0, count: 3, collapsed: false, favorites: true },
      { across: 3, count: 2, collapsed: false },
    ]);
    scheduleShapeWrite('u1', shape);
    vi.advanceTimersByTime(SHAPE_WRITE_DELAY_MS);
    expect(Object.keys(stored().boxes[1]).sort()).toEqual(['across', 'collapsed', 'count']);
    expect(readShape('u1')).toEqual(shape);
  });

  it('a favorites value other than true counts as missing', () => {
    localStorage.setItem(
      SHAPE_KEY,
      JSON.stringify({ v: 2, user: 'u1', boxes: [{ across: 0, count: 1, collapsed: false, favorites: 'yes' }] }),
    );
    expect(readShape('u1')).toBeNull();
  });

  it('the change key tells it apart from a category box of the same size', () => {
    expect(shapeKey(shapeOf([fav]))).not.toBe(shapeKey(shapeOf([box('c1', 0, 3)])));
  });
});

describe('shapeKey — the compact change key', () => {
  it('encodes every field, and differs when any field differs', () => {
    const a = { boxes: [{ across: 4, count: 30, collapsed: false }, { across: 0, count: 0, collapsed: true }] };
    expect(shapeKey(a)).toBe('2|4:30:0,0:0:1');
    // Never empty: AppGrid writes only when the key is truthy, and an empty
    // grid's shape is still written.
    expect(shapeKey({ boxes: [] })).toBe('0|');
    expect(shapeKey({ ...a, boxes: [{ across: 4, count: 31, collapsed: false }, a.boxes[1]] })).not.toBe(shapeKey(a));
  });
});
