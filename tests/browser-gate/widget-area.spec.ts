import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { INFO_OFF, INFO_ON, downFor, mockWidgets } from './widgetMocks';

// SPEC-health-widget — the widget area in a real browser, where jsdom can't
// see layout: AC-023 (one row at 1440px and up, health below under that, no
// horizontal scroll), AC-024 (#745: no layout shift from first paint to
// loaded when the caches match) and AC-026 (reduced motion and transparency).

type Box = { x: number; y: number; w: number; h: number };

async function boxOf(page: Page, testId: string): Promise<Box | null> {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }, testId);
}

const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

async function open(page: Page, width: number, opts: Parameters<typeof mockWidgets>[1] = {}) {
  await page.setViewportSize({ width, height: 900 });
  const mock = await mockWidgets(page, { density: 'compact', info: INFO_ON, ...opts });
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  return mock;
}

test.describe('layout (AC-023)', () => {
  for (const width of [1440, 1920]) {
    test(`${width}: clock, weather and health on one row; health takes the rest`, async ({ page }) => {
      await open(page, width);
      await expect(page.getByTestId('glance-time')).toBeVisible();
      await expect(page.getByTestId('glance-weather')).toBeVisible();
      const area = (await boxOf(page, 'widget-area'))!;
      const [c, w, h] = await Promise.all(['widget-clock', 'widget-weather', 'widget-health'].map((id) => boxOf(page, id)));
      expect(Math.abs(c!.y - h!.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(w!.y - h!.y)).toBeLessThanOrEqual(1);
      expect(c!.x).toBeLessThan(w!.x);
      expect(w!.x + w!.w).toBeLessThanOrEqual(h!.x);
      expect(Math.abs(h!.x + h!.w - (area.x + area.w))).toBeLessThanOrEqual(1);
      expect(h!.w).toBeGreaterThan(c!.w + w!.w);
      // Kare, #772 sign-off: 236 | 316 | the rest.
      expect(Math.round(c!.w)).toBe(236);
      expect(Math.round(w!.w)).toBe(316);
      // One row: the cards are as tall as each other.
      expect(Math.abs(c!.h - h!.h)).toBeLessThanOrEqual(1);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    });
  }

  // Kare, #772: one row only from 1440px; below that health is too narrow
  // beside the clock and weather.
  for (const width of [1100, 800, 390]) {
    test(`${width}: clock and weather share the first row, health is full width below`, async ({ page }) => {
      await open(page, width);
      await expect(page.getByTestId('glance-time')).toBeVisible();
      const area = (await boxOf(page, 'widget-area'))!;
      const [c, w, h] = await Promise.all(['widget-clock', 'widget-weather', 'widget-health'].map((id) => boxOf(page, id)));
      expect(Math.abs(c!.y - w!.y)).toBeLessThanOrEqual(1);
      expect(c!.x + c!.w).toBeLessThanOrEqual(w!.x);
      expect(h!.y).toBeGreaterThanOrEqual(c!.y + c!.h);
      expect(Math.abs(h!.w - area.w)).toBeLessThanOrEqual(1);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    });
  }

  // Kare's sign-off of #772 (comment 21475): at every width from 1024 to 1439
  // clock and weather share row 1 and health is full width underneath, in its
  // two columns, as tall as the one-row card at 1440 (173px on her sidecar).
  // Under the old 1024px one-row breakpoint (before 6800818) health was too
  // narrow at these widths, stacked inside its card (248/230/202px), and clock
  // and weather stretched to match; that breakpoint fails this test.
  test('1024–1439: health keeps its two columns and its one-row height', async ({ page }) => {
    await open(page, 1440);
    await expect(page.getByTestId('glance-time')).toBeVisible();
    await expect(page.getByTestId('glance-weather')).toBeVisible();
    await expect(page.getByTestId('health-meter')).toBeVisible();
    const oneRow = (await boxOf(page, 'widget-health'))!.h;
    for (const width of [1024, 1100, 1280, 1366, 1439]) {
      await page.setViewportSize({ width, height: 900 });
      const area = (await boxOf(page, 'widget-area'))!;
      const [c, w, h] = await Promise.all(['widget-clock', 'widget-weather', 'widget-health'].map((id) => boxOf(page, id)));
      expect(Math.abs(c!.y - w!.y), `${width}: clock and weather share row 1`).toBeLessThanOrEqual(1);
      expect(h!.y, `${width}: health is under them`).toBeGreaterThanOrEqual(c!.y + c!.h);
      expect(Math.abs(h!.w - area.w), `${width}: health is full width`).toBeLessThanOrEqual(1);
      // Row 1 holds only its own content, not health's height.
      expect(c!.h, `${width}: clock is not stretched`).toBeLessThan(h!.h);
      expect(Math.abs(h!.h - oneRow), `${width}: health as tall as at 1440`).toBeLessThanOrEqual(1);
      // SPEC-design-system-v2-migration R4 (Kare's v2 mock, U-7): the meter
      // runs full width under the verdict (it sat beside it in v15's two
      // columns), and the counts sit at the right of the badge's row.
      const cols = await page.evaluate(() => {
        const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
        return { verdict: r('.health-verdict'), metrics: r('.health-metrics'), chips: r('.health-chips'), badge: r('[data-testid="health-led"]') };
      });
      expect(cols.metrics.top, `${width}: the meter is under the verdict`).toBeGreaterThanOrEqual(cols.verdict.bottom);
      expect(Math.abs(cols.metrics.width - cols.verdict.width), `${width}: as wide as the verdict`).toBeLessThanOrEqual(1);
      expect(cols.chips.left, `${width}: the counts are right of the badge`).toBeGreaterThan(cols.badge.right);
      expect(await scrollWidth(page), `${width}: no horizontal scroll`).toBeLessThanOrEqual(width);
    }
  });

  test('1440, health hidden: clock and weather share the row', async ({ page }) => {
    await open(page, 1440, { hiddenWidgets: ['health'] });
    await expect(page.getByTestId('glance-time')).toBeVisible();
    const area = (await boxOf(page, 'widget-area'))!;
    const c = (await boxOf(page, 'widget-clock'))!;
    const w = (await boxOf(page, 'widget-weather'))!;
    expect(Math.abs(c.y - w.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.w - w.w)).toBeLessThanOrEqual(1);
    expect(c.w + w.w).toBeGreaterThan(area.w * 0.9);
  });

  test('1440, only health: full width', async ({ page }) => {
    await open(page, 1440, { info: INFO_OFF });
    await expect(page.getByTestId('health-headline')).toBeVisible();
    const area = (await boxOf(page, 'widget-area'))!;
    const h = (await boxOf(page, 'widget-health'))!;
    expect(Math.abs(h.w - area.w)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('widget-clock')).toHaveCount(0);
  });

  test('nothing on or shown: no area and no gap above the grid', async ({ page }) => {
    await open(page, 1440, { info: { ...INFO_OFF, health: { enabled: false } } });
    await expect(page.getByTestId('widget-area')).toHaveCount(0);
    await expect(page.getByTestId('status-bar')).toHaveCount(0);
    const gap = await page.evaluate(() => {
      const header = document.querySelector('header')!.getBoundingClientRect();
      const section = document.querySelector('main section')!.getBoundingClientRect();
      return section.top - header.bottom;
    });
    expect(gap).toBeLessThanOrEqual(1);
  });

  // The health card's glass is a stacking context; the quick-peek popover
  // must still sit over the grid below it, not under the app boxes.
  test('the quick-peek popover opens over the grid', async ({ page }) => {
    await open(page, 1440);
    await page.getByTestId('status-bar-up').click();
    const popover = page.getByTestId('status-peek-popover');
    await expect(popover).toBeVisible();
    // Every row of the popover is on top, at its left, middle and right,
    // including where it crosses a tile.
    const covered = await popover.evaluate((pop) =>
      Array.from(pop.querySelectorAll('a')).flatMap((el) => {
        const r = el.getBoundingClientRect();
        return [0.1, 0.5, 0.9]
          .map((f) => document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2))
          .filter((top) => !top || !el.contains(top))
          .map((top) => `${el.textContent}: ${top?.className ?? 'nothing'}`);
      }),
    );
    expect(covered).toEqual([]);
    const grid = (await boxOf(page, 'app-grid'))!;
    const pop = (await popover.boundingBox())!;
    expect(pop.y + pop.height).toBeGreaterThan(grid.y);
  });

  test('390, details hidden: the verdict-only card, counts on their own line', async ({ page }) => {
    await open(page, 390, { hiddenWidgets: ['healthDetails'] });
    await expect(page.getByTestId('health-subline')).toContainText('6 online');
    await expect(page.getByTestId('health-meter')).toHaveCount(0);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(390);
  });
});

// AC-024 (#745) — with the caches matching the loaded state, the page doesn't
// move from first paint to loaded: the services load, the info read and the
// clock/weather chunk all land inside space already held.
// #777 (Kare, review of #770) — clock, weather and health share a left text
// edge: 32px inside the card, 20px at 720px and below; and the narrower
// side padding still leaves the fixed-width clock and weather room at 1440.
test.describe('card padding (#777)', () => {
  for (const [width, inset] of [
    [1440, 32],
    [1100, 32],
    [768, 32],
    [390, 20],
  ] as const) {
    test(`${width}: content starts ${inset}px inside each card`, async ({ page }) => {
      await open(page, width);
      await expect(page.getByTestId('glance-time')).toBeVisible();
      await expect(page.getByTestId('glance-weather')).toBeVisible();
      const m = await page.evaluate(() => {
        const left = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().left;
        const fits = (sel: string) => {
          const el = document.querySelector(sel) as HTMLElement;
          return el.scrollWidth <= el.clientWidth + 1;
        };
        return {
          clock: left('.glance-clock') - left('[data-testid="widget-clock"]'),
          weather: left('.glance-weather') - left('[data-testid="widget-weather"]'),
          health: left('.health-verdict') - left('[data-testid="widget-health"]'),
          clockFits: fits('.glance-clock'),
          weatherFits: fits('.glance-weather'),
          clockLeft: left('.glance-clock'),
          // The longest long date still fits the clock (Kare: 1440 fixed width).
          longDate: (() => {
            const d = document.querySelector('[data-testid="glance-date-long"]') as HTMLElement | null;
            if (!d || !d.offsetParent) return true;
            d.textContent = 'Wednesday, September 30';
            return fits('.glance-clock') && d.scrollWidth <= (document.querySelector('.glance-clock') as HTMLElement).clientWidth;
          })(),
          healthLeft: left('.health-verdict'),
        };
      });
      // The card border is 1px; the padding is the inset.
      expect(Math.round(m.clock)).toBe(inset + 1);
      expect(Math.round(m.weather)).toBe(inset + 1);
      expect(Math.round(m.health)).toBe(inset + 1);
      if (width < 1440) expect(Math.round(m.clockLeft)).toBe(Math.round(m.healthLeft));
      expect(m.clockFits).toBe(true);
      expect(m.weatherFits).toBe(true);
      expect(m.longDate).toBe(true);
    });
  }
});

test.describe('no layout shift on load (AC-024)', () => {
  for (const role of ['admin', 'member'] as const)
    for (const details of [true, false])
      for (const clockWeather of [true, false])
        for (const width of [390, 1440, 1920]) {
          const name = `${role}, details ${details ? 'on' : 'off'}, clock+weather ${clockWeather ? 'on' : 'off'}, ${width}px`;
          test(name, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await mockWidgets(page, {
              role,
              density: 'compact',
              info: clockWeather ? INFO_ON : INFO_OFF,
              hiddenWidgets: details ? [] : ['healthDetails'],
            });
            // Held routes registered after the mock win; they pass on to it.
            let held: Promise<void> | null = null;
            let release = () => {};
            for (const glob of ['**/api/services', '**/api/widgets/info']) {
              await page.route(glob, async (route) => {
                if (held) await held;
                await route.fallback();
              });
            }
            await page.addInitScript(() => {
              const w = window as unknown as { __cls: number };
              w.__cls = 0;
              new PerformanceObserver((list) => {
                for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
                  if (!e.hadRecentInput) w.__cls += e.value;
                }
              }).observe({ type: 'layout-shift', buffered: true });
            });

            // First visit: the household, hidden-widgets and grid caches fill.
            await page.goto('/');
            await expect(page.getByTestId('app-grid')).toBeVisible();
            if (clockWeather) await expect(page.getByTestId('glance-weather')).toBeVisible();
            await expect
              .poll(() => page.evaluate(() => localStorage.getItem('homepad.gridShape')), { timeout: 3000 })
              .not.toBeNull();

            // Returning visit, with services and the info read held.
            held = new Promise<void>((r) => (release = r));
            await page.reload();
            await expect(page.getByTestId('health-headline')).toHaveText('Checking services…');
            release();
            held = null;
            await expect(page.getByTestId('app-grid')).toBeVisible();
            await expect(page.getByTestId('health-headline')).toHaveText('All systems operational');
            if (clockWeather) {
              await expect(page.getByTestId('glance-time')).toBeVisible();
              await expect(page.getByTestId('glance-weather')).toBeVisible();
            }
            await page.waitForTimeout(300);
            const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
            expect(cls).toBeLessThan(0.01);
          });
        }

  // SPEC-health-triage AC-023 (TC-020) — the same, for a fleet that loads in
  // attention: the attention row arrives inside the space the loading card
  // held for it, because the last load cached that the row was shown.
  for (const role of ['admin', 'member'] as const)
    for (const details of [true, false])
      for (const width of [390, 1440, 1920]) {
        test(`attention fleet: ${role}, details ${details ? 'on' : 'off'}, ${width}px`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await mockWidgets(page, {
            role,
            density: 'compact',
            info: INFO_OFF,
            hiddenWidgets: details ? [] : ['healthDetails'],
            services: (list) => list.map((s, i) => (i === 2 ? { ...s, ...downFor(6) } : s)),
          });
          let held: Promise<void> | null = null;
          let release = () => {};
          await page.route('**/api/services', async (route) => {
            if (held) await held;
            await route.fallback();
          });
          await page.addInitScript(() => {
            const w = window as unknown as { __cls: number };
            w.__cls = 0;
            new PerformanceObserver((list) => {
              for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
                if (!e.hadRecentInput) w.__cls += e.value;
              }
            }).observe({ type: 'layout-shift', buffered: true });
          });

          await page.goto('/');
          await expect(page.getByTestId('health-attention')).toBeVisible();
          await expect
            .poll(() => page.evaluate(() => localStorage.getItem('homepad.gridShape')), { timeout: 3000 })
            .not.toBeNull();
          await expect
            .poll(() => page.evaluate(() => localStorage.getItem('homepad:health-attention')))
            .toContain('"shown":true');

          held = new Promise<void>((r) => (release = r));
          await page.reload();
          await expect(page.getByTestId('health-headline')).toHaveText('Checking services…');
          await expect(page.getByTestId('health-attention-reserve')).toHaveCount(1);
          release();
          held = null;
          await expect(page.getByTestId('health-attention')).toBeVisible();
          await expect(page.getByTestId('health-headline')).toHaveText('1 service needs attention');
          await page.waitForTimeout(300);
          const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
          expect(cls).toBeLessThan(0.01);
        });
      }

  // #771 — how the loading and the loaded copy wrap depends on the font. Sweep
  // the phone widths, where the text sits nearest a wrap, so a different
  // font's metrics can't hide a height change: the health card is as tall
  // loading as loaded at every width.
  for (const details of [true, false]) {
    test(`the health card holds its height across phone widths, details ${details ? 'on' : 'off'} (#771)`, async ({
      page,
    }) => {
      await mockWidgets(page, { density: 'compact', info: INFO_OFF, hiddenWidgets: details ? [] : ['healthDetails'] });
      let held: Promise<void> | null = null;
      let release = () => {};
      await page.route('**/api/services', async (route) => {
        if (held) await held;
        await route.fallback();
      });
      const off: string[] = [];
      for (let width = 320; width <= 480; width += 8) {
        await page.setViewportSize({ width, height: 900 });
        held = new Promise<void>((r) => (release = r));
        await page.goto('/');
        await expect(page.getByTestId('health-headline')).toHaveText('Checking services…');
        const loading = (await boxOf(page, 'widget-health'))!.h;
        release();
        held = null;
        await expect(page.getByTestId('health-headline')).toHaveText('All systems operational');
        const loaded = (await boxOf(page, 'widget-health'))!.h;
        if (Math.abs(loading - loaded) > 0.5) off.push(`${width}px: ${loading} → ${loaded}`);
      }
      expect(off).toEqual([]);
    });
  }
});

// #819 (Kare) — the phone health card. The subline held the worst-case
// reserve (two lines at 390), so a one-line subline sat over a blank line and
// the gap to the counts was 39.5px, not 20. With a warm cache it holds this
// user's last loaded subline instead. And at 480px and below the status light
// sits on the headline's first line, loading and loaded, not on the middle of
// the headline+subline block.
async function heldReload(page: Page) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let holding = false;
  await page.route('**/api/services', async (route) => {
    if (holding) await held;
    await route.fallback();
  });
  return {
    reload: async () => {
      holding = true;
      await page.reload();
      await expect(page.getByTestId('health-headline')).toHaveText('Checking services…');
    },
    release: () => {
      holding = false;
      release();
    },
  };
}

const phoneCard = (page: Page) =>
  page.evaluate(() => {
    const sub = document.querySelector('[data-testid="health-subline"]')!;
    // The text's own lines (the span is a grid item, so its box is the cell).
    const text = document.createRange();
    text.selectNodeContents(sub.querySelector('span')!.firstChild!);
    const lines = new Set(Array.from(text.getClientRects()).map((r) => Math.round(r.top))).size;
    // R4: on a phone the counts are their own row under the subline (they sat
    // in the details block before), loading and loaded.
    const counts = document.querySelector('.health-chips')!.getBoundingClientRect();
    const s = sub.getBoundingClientRect();
    const oneLine = parseFloat(getComputedStyle(sub).lineHeight);
    const badge = document.querySelector('[data-testid="health-led"]')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('[data-testid="health-headline"] > span')!.firstChild!);
    const first = range.getClientRects()[0];
    return {
      lines,
      sublineH: s.height,
      oneLine,
      gap: counts.top - s.bottom,
      badgeTop: badge.top,
      badgeAbove: first.top - badge.bottom,
    };
  });

test.describe('phone health card (#819)', () => {
  test('390: with a warm cache, a one-line subline holds one line and the counts sit 20px below, loading and loaded', async ({ page }) => {
    await open(page, 390, { role: 'member', info: INFO_OFF });
    await expect(page.getByTestId('health-headline')).toHaveText('All systems operational');
    const h = await heldReload(page);
    await h.reload();
    const loading = await phoneCard(page);
    h.release();
    await expect(page.getByTestId('health-headline')).toHaveText('All systems operational');
    const loaded = await phoneCard(page);
    expect(loaded.lines).toBe(1);
    for (const [when, m] of [['loading', loading], ['loaded', loaded]] as const) {
      expect(Math.abs(m.sublineH - loaded.oneLine), `${when}: subline ${m.sublineH}px for one ${loaded.oneLine}px line`).toBeLessThanOrEqual(0.5);
      // R4: 4px row gap + 4px margin (was 20px to the old details block).
      expect(Math.abs(m.gap - 8), `${when}: subline → counts ${m.gap}px`).toBeLessThanOrEqual(1);
    }
  });

  for (const width of [390, 480])
    // R4: the v15 status light is the verdict badge (DS AC-C04); it sits on its
    // own row above the headline, in the same place loading and loaded.
    test(`${width}: the verdict badge sits above the headline, in the same place loading and loaded`, async ({ page }) => {
      await open(page, width, { role: 'member', info: INFO_OFF, services: (list) => list.map((s, i) => (i === 2 ? { ...s, ...downFor(6) } : s)) });
      await expect(page.getByTestId('health-headline')).toHaveText('1 service needs attention');
      const h = await heldReload(page);
      await h.reload();
      const loading = await phoneCard(page);
      h.release();
      await expect(page.getByTestId('health-headline')).toHaveText('1 service needs attention');
      const loaded = await phoneCard(page);
      for (const [when, m] of [['loading', loading], ['loaded', loaded]] as const) {
        expect(m.badgeAbove, `${when}: badge above the headline`).toBeGreaterThanOrEqual(0);
      }
      expect(Math.abs(loading.badgeTop - loaded.badgeTop), 'the badge does not move').toBeLessThanOrEqual(1);
    });
});

test.describe('motion and transparency (AC-026)', () => {
  test('reduced motion: nothing in the widget area animates or transitions', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 1440);
    await expect(page.getByTestId('glance-time')).toBeVisible();
    // theme-base ends every animation and transition at 0.01ms under reduced
    // motion (DS spec AC-R4; SPEC-design-system-v2-migration AC-R1-7). That
    // rule would hide a widget animation with no reduced-motion rule of its
    // own, so take exactly that one rule out and check homepad's rules as
    // before. Fails if the rule is not found, so the check cannot go vacuous.
    const removed = await page.evaluate(() => {
      let n = 0;
      const walk = (owner: CSSStyleSheet | CSSGroupingRule) => {
        const list = owner.cssRules;
        for (let i = list.length - 1; i >= 0; i--) {
          const r = list[i];
          if (
            r instanceof CSSMediaRule &&
            r.conditionText.includes('prefers-reduced-motion') &&
            /animation-duration:\s*0\.01ms\s*!important/.test(r.cssText)
          ) {
            owner.deleteRule(i);
            n++;
          } else if ('cssRules' in r) walk(r as CSSGroupingRule);
        }
      };
      for (const sheet of Array.from(document.styleSheets)) walk(sheet);
      return n;
    });
    expect(removed).toBe(1);
    const moving = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="widget-area"] *'))
        .map((el) => getComputedStyle(el))
        .filter((cs) => cs.animationName !== 'none' || cs.transitionProperty.split(',').some((p, i) => {
          const d = cs.transitionDuration.split(',')[i] ?? cs.transitionDuration.split(',')[0];
          return p.trim() !== 'none' && parseFloat(d) > 0 && ['transform', 'all'].includes(p.trim());
        })).length,
    );
    expect(moving).toBe(0);
  });

  test('reduced transparency: every widget frame goes near-solid, with no blur', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
    });
    await open(page, 1440);
    await expect(page.getByTestId('glance-time')).toBeVisible();
    const looks = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.widget')).map((el) => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, filter: cs.backdropFilter };
      }),
    );
    expect(looks).toHaveLength(3);
    for (const l of looks) {
      expect(l.filter).toBe('none');
      const alpha = Number(/rgba?\([^)]*,\s*([\d.]+)\)$/.exec(l.bg)?.[1] ?? '1');
      expect(alpha).toBeGreaterThanOrEqual(0.9);
    }
  });
});
