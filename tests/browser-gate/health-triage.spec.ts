import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from './fixtures';
import { installRgba } from './colour';
import { INFO_OFF, INFO_ON, downFor, mockWidgets, slowAt, widgetCatalog, type ServiceRow } from './widgetMocks';
import { acrossOf, domList, geo, noOverlap, oracle } from './boxOracle';

// Design system colours compute as oklch(): read them with window.__rgba (colour.ts).
test.beforeEach(async ({ page }) => installRgba(page));

// SPEC-health-triage — the attention row, locate and "Show only these" in a
// real browser, where jsdom can't see layout, scrolling, focus order or
// colour: TC-009 (locate lands below the sticky header; no animation under
// reduced motion), TC-011 (no filtered skeleton shape), TC-019 (the row's
// height and no wrap), TC-022 (the guard), TC-023 (contrast) and TC-024 (tab
// order).

const LONG = 'A service name that runs to forty chars.';

// Down in this order: Sonarr 6 min, Radarr 14 min, Grafana slow; more on demand.
function fleet(n: 1 | 3 | 6, long = false) {
  return (list: ServiceRow[]) =>
    list.map((s, i) => {
      const name = long ? `${LONG.slice(0, 39 - String(i).length)}${i}` : s.name;
      if (i >= n) return { ...s, name };
      const status = i % 3 === 2 ? slowAt(1200 + i * 100) : downFor(6 + i * 4);
      return { ...s, name, ...status };
    });
}

async function open(page: Page, width: number, opts: Parameters<typeof mockWidgets>[1] = {}) {
  await page.setViewportSize({ width, height: 900 });
  const mock = await mockWidgets(page, { density: 'compact', info: INFO_OFF, ...opts });
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  return mock;
}

const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

// Switch to dark and let the colours settle. Under reduced motion the design
// system's base layer shortens every transition to 0.01ms (DS spec AC-R4) where
// homepad's own rule had removed them, so a colour read in the same frame as
// the switch can still be the light one (SPEC-design-system-v2-migration R1).
async function toDark(page: Page) {
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // Colour transitions only: a looping animation (a pulse) never finishes.
    const fades = document.getAnimations().filter((a) => a instanceof CSSTransition);
    await Promise.all(fades.map((a) => a.finished.catch(() => undefined)));
  });
}

test.describe('locate (TC-009)', () => {
  for (const width of [1440, 390]) {
    test(`${width}: a chip press brings the tile into view, below the sticky header, focused and marked`, async ({ page }) => {
      // A short viewport, so the tile starts off screen.
      await open(page, width, { role: 'member', services: fleet(1) });
      await page.setViewportSize({ width, height: 420 });
      await page.getByTestId('health-attention-chip').first().click();
      const wrap = page.locator('[data-testid="app-grid"] .app-grid-tool-wrap[data-service-id="jellyfin"]');
      await expect(wrap).toHaveClass(/is-located/);
      await expect(wrap.getByTestId('tool-link')).toBeFocused();
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const t = document
              .querySelector('[data-testid="app-grid"] .app-grid-tool-wrap[data-service-id="jellyfin"]')!
              .getBoundingClientRect();
            const h = document.querySelector('header')!.getBoundingClientRect();
            return t.top >= h.bottom - 1 && t.bottom <= window.innerHeight + 1;
          }),
        )
        .toBe(true);
      await expect(wrap).not.toHaveClass(/is-located/, { timeout: 4000 });
    });
  }

  test('reduced motion: the mark has no animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 1440, { role: 'member', services: fleet(1) });
    await page.getByTestId('health-attention-chip').first().click();
    const anim = await page.evaluate(() => {
      const a = document.querySelector('.app-grid-tool-wrap.is-located > .app-grid-tool') as HTMLElement;
      const cs = getComputedStyle(a);
      return { name: cs.animationName, outline: cs.outlineStyle };
    });
    expect(anim.name).toBe('none');
    expect(anim.outline).toBe('solid');
  });
});

// SPEC-box-layout-fill AC-029 — "Show only these" packs only the filtered
// boxes (each holding only its down apps); leaving it packs the full board
// again. The placement oracle in both states.
test('"Show only these" packs the filtered boxes, and leaving it the full board (AC-029)', async ({ page }) => {
  // Down in both boxes, with a healthy app left in each: Media keeps 2 of
  // its 4, Tools 1 of its 2.
  const down = ['jellyfin', 'radarr', 'grafana'];
  await open(page, 1440, { role: 'member', services: (list) => list.map((s) => (down.includes(s.id) ? { ...s, ...downFor(6) } : s)) });
  const across = Object.fromEntries(widgetCatalog().categories.map((c) => [c.name, acrossOf(c)]));
  const check = async (boxes: number) => {
    await expect(page.locator('[data-testid="app-grid"] [data-testid="app-grid-box"]')).toHaveCount(boxes);
    await expect(page.getByTestId('app-grid')).toHaveAttribute('data-packed', '');
    const g = await geo(page);
    oracle(g, await domList(page, across), 'compact');
    noOverlap(g);
    return g;
  };
  const full = await check(2);
  await page.getByTestId('health-attention-only').click();
  await expect(page.getByTestId('attention-filter-banner')).toBeVisible();
  const only = await check(2);
  // Fewer tiles in each box: the filtered board is packed from its own counts.
  expect(await page.locator('[data-testid="app-grid"] .app-grid-tool-wrap').count()).toBe(3);
  expect(only.boxes.map((b) => b.h)).not.toEqual(full.boxes.map((b) => b.h));
  await page.getByTestId('health-attention-only').click();
  await expect(page.getByTestId('attention-filter-banner')).toHaveCount(0);
  expect((await check(2)).boxes).toEqual(full.boxes);
});

test('filter on, then reload: the skeleton cache still holds the full grid (TC-011)', async ({ page }) => {
  await open(page, 1440, { role: 'member', services: fleet(1) });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('homepad.gridShape')), { timeout: 3000 })
    .not.toBeNull();
  const full = await page.evaluate(() => localStorage.getItem('homepad.gridShape'));
  await page.getByTestId('health-attention-only').click();
  await expect(page.getByTestId('attention-filter-banner')).toBeVisible();
  await expect(page.locator('[data-testid="app-grid"] [data-testid="app-grid-box"]')).toHaveCount(1);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => localStorage.getItem('homepad.gridShape'))).toBe(full);
  await page.reload();
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await expect(page.getByTestId('attention-filter-banner')).toHaveCount(0);
  await expect(page.locator('[data-testid="app-grid"] [data-testid="app-grid-box"]')).toHaveCount(2);
  const shape = JSON.parse((await page.evaluate(() => localStorage.getItem('homepad.gridShape')))!);
  expect(shape.boxes).toHaveLength(2);
});

test.describe('the row is one line, two at 720px and below (TC-019)', () => {
  for (const width of [390, 800, 1024, 1280, 1440, 1920])
    for (const n of [1, 3, 6] as const)
      test(`${width}px, ${n} in attention, 40-character names`, async ({ page }) => {
        await open(page, width, { role: 'member', services: fleet(n, true) });
        const row = page.getByTestId('health-attention');
        await expect(row).toBeVisible();
        const m = await page.evaluate(() => {
          const r = document.querySelector('[data-testid="health-attention"]')!.getBoundingClientRect();
          const chips = Array.from(document.querySelectorAll('.health-attention-chip')).map((c) => c.getBoundingClientRect());
          const sw = document.querySelector('[data-testid="health-attention-only"]')!.getBoundingClientRect();
          return {
            h: r.height,
            chipTops: chips.map((c) => Math.round(c.top)),
            chipHeights: chips.map((c) => Math.round(c.height)),
            chipRight: Math.max(...chips.map((c) => c.right)),
            rowRight: r.right,
            swTop: sw.top,
            chipTop: chips[0].top,
          };
        });
        const narrow = width <= 720;
        expect(Math.round(m.h)).toBe(narrow ? 96 : 44);
        // No chip wraps: every chip on one line, each one 44px tall.
        expect(new Set(m.chipTops).size).toBe(1);
        for (const h of m.chipHeights) expect(h).toBe(44);
        expect(m.chipRight).toBeLessThanOrEqual(m.rowRight + 1);
        if (narrow) expect(m.swTop).toBeGreaterThan(m.chipTop + 40);
        else expect(Math.abs(m.swTop - m.chipTop)).toBeLessThanOrEqual(1);
        expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
      });
});

// #816 (Kare) — a chip names its service. Below ~1000px the names were cut to
// nothing (390: 0px; 768: 4px), so the cap follows the width: 1 named chip at
// 480px and below, 2 at 481–1023px, 3 from 1024px. Each name shows in full or
// at least 64px of it, and no pill's content runs past its edge.
const LONG4 = ['Kids Videos Library', 'Music Streaming Hub', 'Movies and Television', 'Photo Backup Server'];
const fourLongDown = (list: ServiceRow[]) =>
  list.map((s, i) => (i < 4 ? { ...s, name: LONG4[i], ...downFor(6 + i * 4) } : s));

// What #816 measures, per visible chip; and whether the row had room left.
const chipNames = (page: Page) =>
  page.evaluate(() => {
    const row = document.querySelector('[data-testid="health-attention"]')!.getBoundingClientRect();
    const list = document.querySelector('.health-attention-list')!.getBoundingClientRect();
    const sw = document.querySelector('[data-testid="health-attention-only"]')?.getBoundingClientRect();
    // The list may end at the switch when they share a line, else at the row's edge.
    const end = sw && Math.abs(sw.top - list.top) < 2 ? sw.left - 12 : row.right;
    const chips = Array.from(document.querySelectorAll('[data-testid="health-attention-chip"]')).map((c) => {
      const name = c.querySelector('.health-attention-name') as HTMLElement;
      const pill = c.querySelector('.health-attention-pill') as HTMLElement;
      // The name's text, measured whole, against the box it is drawn in.
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:inherit';
      probe.textContent = name.textContent;
      name.parentElement!.appendChild(probe);
      const full = probe.getBoundingClientRect().width;
      probe.remove();
      return {
        name: name.textContent,
        shown: name.getBoundingClientRect().width,
        full,
        pillOverflow: pill.scrollWidth - pill.clientWidth,
      };
    });
    return { chips, roomLeft: end - list.right };
  });

function expectNamed(m: Awaited<ReturnType<typeof chipNames>>) {
  for (const c of m.chips) {
    const whole = c.shown >= c.full - 0.5;
    expect(whole || c.shown >= 64, `${c.name}: ${c.shown.toFixed(1)}px of ${c.full.toFixed(1)}px`).toBe(true);
    // A name is cut only when the row has no room left for it.
    if (!whole) expect(m.roomLeft, `${c.name} cut with ${m.roomLeft.toFixed(1)}px to spare`).toBeLessThanOrEqual(1);
    expect(c.pillOverflow, `${c.name}: pill content overflows`).toBeLessThanOrEqual(0);
  }
}

test.describe('every chip shows its service name (#816)', () => {
  for (const width of [390, 480, 481, 768, 1023, 1024, 1440])
    test(`${width}px, 4 long-named apps down`, async ({ page }) => {
      await open(page, width, { role: 'member', services: fourLongDown });
      await expect(page.getByTestId('health-attention')).toBeVisible();
      const m = await chipNames(page);
      expect(m.chips).toHaveLength(width >= 1024 ? 3 : width > 480 ? 2 : 1);
      expectNamed(m);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    });

  // The longest state ("slow 12.4 s") at each band's narrow end and where
  // the switch joins the chips' line: nothing is drawn past a pill's edge.
  for (const width of [481, 721, 1024])
    test(`${width}px, 4 long-named apps slow at 12.4 s`, async ({ page }) => {
      await open(page, width, {
        role: 'member',
        services: (list) => list.map((s, i) => (i < 4 ? { ...s, name: LONG4[i], ...slowAt(12_400) } : s)),
      });
      await expect(page.getByTestId('health-attention')).toBeVisible();
      expectNamed(await chipNames(page));
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    });
});

// #817 (Kare) — axe can't composite the glass pill, so it passed state text
// at 3.5:1. Sample the rendered pill pixels beside the text and measure the
// state text against the lightest of them: 4.5:1 for 12px text (WCAG 1.4.3).
type RGB = [number, number, number];
const luminance = ([r, g, b]: RGB) => {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const ratio = (a: RGB, b: RGB) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// Wait until the browser has drawn a frame. Read geometry only then: that is
// what the pixels show. On the commit that first draws the grid, each tile
// used to place its status button over the unseen status line in its own
// layout effect (AppGrid useStatusOverlay), which React runs BEFORE the grid's
// pack (useBoxPack, the parent's layout effect). So the button was placed
// against the unpacked, full-width row until the tile's ResizeObserver
// re-placed it before the next paint, and a script reading in that gap saw
// the stale place: at 1280, List, the DEGRADED line read x=1522, off the
// viewport, and the 1×1 screenshot clip failed ("Clipped area is either empty
// or outside the resulting image"). #955 fixed the order at the source: the
// grid re-places the buttons after it packs, in the same commit
// (status-overlay-after-pack-955.spec.ts reads in that gap). The two frames
// stay as a guard: a pixel read should follow a paint whatever the cause.
async function painted(page: Page) {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

async function pixel(page: Page, x: number, y: number): Promise<RGB> {
  const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }, animations: 'disabled' });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as RGB;
  }, png.toString('base64'));
}

test.describe('chip state text contrast, pixel-sampled (#817)', () => {
  for (const scheme of ['light', 'dark'] as const)
    for (const width of [390, 768, 1280])
      test(`${scheme}, ${width}px: "down" and "slow" are at least 4.5:1 on the pill`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        // One down, one slow: down sorts first, so every width's cap shows it;
        // 768 and 1280 show the slow one too.
        await open(page, width, {
          role: 'member',
          services: (list) => list.map((s, i) => (i === 0 ? { ...s, ...downFor(6) } : i === 1 ? { ...s, ...slowAt(2400) } : s)),
        });
        if (scheme === 'dark') await toDark(page);
        await expect(page.getByTestId('health-attention')).toBeVisible();
        await page.mouse.move(0, 0);
        await painted(page);
        const chips = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-testid="health-attention-chip"]')).map((c) => {
            const pill = c.querySelector('.health-attention-pill')!.getBoundingClientRect();
            const state = c.querySelector('.health-attention-state')!;
            const m = (window as unknown as { __rgba: (c: string) => number[] }).__rgba(getComputedStyle(state).color);
            return {
              status: (c as HTMLElement).dataset.status!,
              color: [m[0], m[1], m[2]] as [number, number, number],
              // Inside the border, in the side padding, clear of the text.
              samples: [
                [pill.left + 5, pill.top + pill.height / 2],
                [pill.right - 5, pill.top + pill.height / 2],
                [pill.right - 8, pill.top + 5],
              ],
            };
          }),
        );
        const statuses = new Set(chips.map((c) => c.status));
        expect(statuses.has('DOWN')).toBe(true);
        if (width > 480) expect(statuses.has('DEGRADED')).toBe(true);
        for (const c of chips) {
          const bgs = await Promise.all(c.samples.map(([x, y]) => pixel(page, x, y)));
          const worst = Math.min(...bgs.map((bg) => ratio(c.color, bg)));
          expect(worst, `${c.status} rgb(${c.color}) on ${JSON.stringify(bgs)}`).toBeGreaterThanOrEqual(4.5);
        }
      });
});

// #817 — the tile's status line ("Offline · 6m", "Slow · 2.4 s") is the
// same status-as-small-text on glass, so it takes the same text tokens.
test.describe('tile status line contrast, pixel-sampled (#817)', () => {
  for (const scheme of ['light', 'dark'] as const)
    for (const density of ['compact', 'list'] as const)
      test(`${scheme}, ${density}: "Offline" and "Slow" are at least 4.5:1 on the tile`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.setViewportSize({ width: 1280, height: 900 });
        await mockWidgets(page, {
          role: 'member',
          density,
          info: INFO_OFF,
          services: (list) => list.map((s, i) => (i === 1 ? { ...s, ...downFor(6) } : i === 4 ? { ...s, ...slowAt(2400) } : s)),
        });
        await page.goto('/');
        await expect(page.getByTestId('health-attention')).toBeVisible();
        if (scheme === 'dark') await toDark(page);
        await page.mouse.move(0, 0);
        await painted(page);
        const lines = await page.evaluate(() =>
          Array.from(document.querySelectorAll('.app-grid-tool-statusline[data-status="DOWN"], .app-grid-tool-statusline[data-status="DEGRADED"]')).map((e) => {
            const r = e.getBoundingClientRect();
            const m = (window as unknown as { __rgba: (c: string) => number[] }).__rgba(getComputedStyle(e).color);
            return {
              status: (e as HTMLElement).dataset.status!,
              color: [m[0], m[1], m[2]] as [number, number, number],
              // The tile just above the line's start and just above its end.
              // (SPEC-box-layout-fill: List rows are a box column wide now,
              // so in a narrow row the check strip can start right after
              // the line; a sample past the line's end could land on it.)
              samples: [
                [r.left + 2, r.top - 2],
                [r.right - 2, r.top - 2],
              ],
            };
          }),
        );
        expect(lines.map((l) => l.status).sort()).toEqual(['DEGRADED', 'DOWN']);
        for (const l of lines) {
          const bgs = await Promise.all(l.samples.map(([x, y]) => pixel(page, x, y)));
          const worst = Math.min(...bgs.map((bg) => ratio(l.color, bg)));
          expect(worst, `${l.status} rgb(${l.color}) on ${JSON.stringify(bgs)}`).toBeGreaterThanOrEqual(4.5);
        }
      });
});

// #818 (Kare) — at rest, "Show only these" had a transparent fill and a 1.05:1
// border, so it read as a label beside the pills. It wears the pill's fill and
// border; pressed, it keeps the accent fill (--accent-ui since SPEC-accent-ui,
// the design system's --primary since R2, read by that name since R11, and
// the same indigo in both modes).
test.describe('"Show only these" has the chip pill\'s edge at rest (#818)', () => {
  for (const scheme of ['light', 'dark'] as const)
    test(scheme, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, 1440, { role: 'member', services: fleet(3) });
      if (scheme === 'dark') await toDark(page);
      await page.mouse.move(0, 0);
      const look = () =>
        page.evaluate(() => {
          const cs = (sel: string) => getComputedStyle(document.querySelector(sel)!);
          const pill = cs('.health-attention-pill');
          const sw = cs('[data-testid="health-attention-only"]');
          return {
            pill: [pill.backgroundColor, pill.borderTopColor],
            sw: [sw.backgroundColor, sw.borderTopColor],
            swHeight: document.querySelector('[data-testid="health-attention-only"]')!.getBoundingClientRect().height,
            accent: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
          };
        });
      const rest = await look();
      expect(rest.sw).toEqual(rest.pill);
      expect(rest.swHeight).toBeGreaterThanOrEqual(44);
      await page.getByTestId('health-attention-only').click();
      await page.mouse.move(0, 0);
      const on = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="health-attention-only"]')!).backgroundColor);
      expect(on).not.toBe(rest.pill[0]);
      const accent = await page.evaluate((hex) => {
        const d = document.createElement('div');
        d.style.color = hex;
        document.body.appendChild(d);
        const c = getComputedStyle(d).color;
        d.remove();
        return c;
      }, rest.accent);
      expect(on).toBe(accent);
      // Spec §3.1 AC-D03 (Caleb's control rule) — pressing it recolours the
      // whole pill and moves nothing: the same box pressed and not.
      const boxOf = () =>
        page.evaluate(() => {
          const r = document.querySelector('[data-testid="health-attention-only"]')!.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10);
        });
      const pressedBox = await boxOf();
      await page.getByTestId('health-attention-only').click();
      await page.mouse.move(0, 0);
      expect(await boxOf()).toEqual(pressedBox);
    });
});

test.describe('the guard (AC-025, TC-022)', () => {
  test('STALE: the verdict, Retry and no row; a filter that was on turns off and every tile comes back', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockWidgets(page, { role: 'admin', density: 'compact', info: INFO_OFF, services: fleet(1) });
    await page.goto('/');
    await expect(page.getByTestId('health-attention')).toBeVisible();
    await page.getByTestId('health-attention-only').click();
    await expect(page.locator('[data-testid="app-grid"] .app-grid-tool-wrap')).toHaveCount(1);
    // From here every poll fails, so the data only gets older.
    await page.route('**/api/services', (route) => route.fulfill({ status: 500, body: '' }));
    await page.clock.fastForward('16:00');
    await page.clock.runFor(2000);
    await expect(page.getByTestId('health-headline')).toHaveText(/Status is 1[67] minutes old/);
    await expect(page.getByTestId('health-retry')).toBeVisible();
    await expect(page.getByTestId('health-attention')).toHaveCount(0);
    await expect(page.getByTestId('attention-filter-banner')).toHaveCount(0);
    await expect(page.locator('[data-testid="app-grid"] .app-grid-tool-wrap')).toHaveCount(6);
    await expect(page.getByTestId('attention-filter-announce')).toHaveText('Status is out of date. Showing all apps.');
  });

  test('not monitored: the verdict and "Connect a status source"; no row', async ({ page }) => {
    await open(page, 1440, {
      role: 'admin',
      services: (list) => list.map((s) => ({ ...s, status: 'NOT_MONITORED', responseTimeMs: undefined })),
    });
    await expect(page.getByTestId('health-headline')).toHaveText('Status is not being checked');
    await expect(page.getByTestId('health-connect-cta')).toBeVisible();
    await expect(page.getByTestId('health-dismiss')).toBeVisible();
    await expect(page.getByTestId('health-attention')).toHaveCount(0);
  });
});

test.describe('contrast (AC-028, TC-023)', () => {
  for (const scheme of ['light', 'dark'] as const)
    test(`${scheme}: the row and the bar pass axe colour-contrast`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, 1440, { role: 'member', services: fleet(3) });
      if (scheme === 'dark') await toDark(page);
      await page.getByTestId('health-attention-only').click();
      await page.addScriptTag({ path: resolve(process.cwd(), 'node_modules/axe-core/axe.min.js') });
      const res = await page.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
        return axe.run(
          { include: [['[data-testid="health-attention"]'], ['[data-testid="attention-filter-banner"]']] },
          { runOnly: ['color-contrast', 'target-size'] },
        );
      });
      expect(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
      // 44px targets (AC-028).
      const sizes = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.health-attention-chip, [data-testid="health-attention-only"], .attention-filter-banner-all')).map((b) => {
          const r = b.getBoundingClientRect();
          return Math.min(r.width, r.height);
        }),
      );
      for (const s of sizes) expect(s).toBeGreaterThanOrEqual(44);
    });
});

test.describe('tab order matches screen order (AC-029, TC-024)', () => {
  for (const width of [1440, 390])
    test(`${width}px`, async ({ page }) => {
      await open(page, width, { role: 'member', services: fleet(6) });
      await page.getByTestId('status-bar-down').focus();
      const seen: { id: string; x: number; y: number }[] = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const r = el.getBoundingClientRect();
          return { id: el.dataset.testid ?? el.tagName, x: r.left, y: r.top };
        });
        seen.push(f);
        if (f.id === 'health-attention-only') break;
      }
      const ids = seen.map((s) => s.id);
      const chips = width >= 1024 ? 3 : width > 480 ? 2 : 1;
      expect(ids).toEqual([...Array(chips).fill('health-attention-chip'), 'health-attention-more', 'health-attention-only']);
      // Reading order: left to right on a line, then down.
      for (let i = 1; i < seen.length; i++) {
        const a = seen[i - 1];
        const b = seen[i];
        expect(b.y > a.y + 1 || (Math.abs(b.y - a.y) <= 1 && b.x > a.x)).toBe(true);
      }
    });
});

// #776 (Kare) — muted text sat right on the AA line: light --v-muted (since R11 --muted-foreground)
// (subline, legend, clock date, weather credit) 4.45-4.51:1 on the glass, and
// the dark health chip label 4.46-4.49:1. The glass tint follows what is
// behind it, so a hairline pass is a pass on some backdrops only. Raised to
// light .68 and dark chip label .60; each must now clear 4.8:1 on the pixels
// beside it, at every width.
// The widest viewport at which the clock shows no date at all: the
// `@media (max-width: …)` in glance.css that hides .glance-date-short (the long
// date is already hidden below 1024px).
const NO_DATE_MAX_PX = (() => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/glance.css'), 'utf8');
  const m = css.match(/@media\s*\(max-width:\s*(\d+)px\)\s*\{[^@]*?\.glance-date-short[^{]*\{\s*display:\s*none/);
  if (!m) throw new Error('glance.css: no @media (max-width) that hides .glance-date-short');
  return Number(m[1]);
})();

test.describe('muted text clears AA with room, pixel-sampled (#776)', () => {
  const cases = {
    light: ['.health-chip-label', '.glance-date:not([hidden])', '.glance-credit'],
    dark: ['.health-chip-label'],
  } as const;
  for (const scheme of ['light', 'dark'] as const)
    for (const width of [390, 768, 1100, 1440])
      test(`${scheme}, ${width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.setViewportSize({ width, height: 900 });
        await mockWidgets(page, { role: 'member', density: 'compact', info: INFO_ON });
        await page.goto('/');
        await expect(page.getByTestId('health-headline')).toHaveText('All systems operational');
        await expect(page.getByTestId('glance-time')).toBeVisible();
        if (scheme === 'dark') await toDark(page);
        await page.mouse.move(0, 0);
        const texts = await page.evaluate((sels) => {
          const out: { sel: string; rgba: number[]; samples: [number, number][] }[] = [];
          for (const sel of sels) {
            const el = Array.from(document.querySelectorAll(sel)).find((e) => (e as HTMLElement).offsetParent !== null);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            const m = (window as unknown as { __rgba: (c: string) => number[] }).__rgba(getComputedStyle(el).color);
            out.push({
              sel,
              rgba: [m[0], m[1], m[2], m.length > 3 ? m[3] : 1],
              // The glass just past the text's end, and just below its start.
              samples: [
                [r.right + 3, r.top + r.height / 2],
                [r.left + 2, r.bottom + 1],
              ],
            });
          }
          return out;
        }, [...cases[scheme]]);
        // #854 — every case that shows at this width was found and measured;
        // a selector that matched nothing used to pass without a check. At
        // NO_DATE_MAX_PX and below the clock shows no date, so that case drops out.
        const shown = cases[scheme].filter((sel) => width > NO_DATE_MAX_PX || !sel.startsWith('.glance-date'));
        expect(texts.map((t) => t.sel)).toEqual(shown);
        for (const t of texts) {
          const bgs = await Promise.all(t.samples.map(([x, y]) => pixel(page, x, y)));
          const worst = Math.min(
            ...bgs.map((bg) => {
              const a = t.rgba[3];
              const fg = [0, 1, 2].map((i) => t.rgba[i] * a + bg[i] * (1 - a)) as RGB;
              return ratio(fg, bg);
            }),
          );
          expect(worst, `${t.sel} rgba(${t.rgba}) on ${JSON.stringify(bgs)}`).toBeGreaterThanOrEqual(4.8);
        }
      });
});
