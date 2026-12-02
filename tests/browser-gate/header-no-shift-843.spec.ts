import { test, expect } from './fixtures';
import { INFO_ON, mockWidgets } from './widgetMocks';

// #843 — on a returning visit at 768-1100px, everything under the header moved
// down 4-5px as the page loaded (CLS about 0.04). The layout-shift sources
// named the header's right-hand cluster, "44 -> 52px tall", but that 52 is the
// cluster's VISUAL rect: the avatar's 4px ring overhangs it. The header row
// is 44px from the first paint, and the header 69px.
//
// What moved the page was the clock and weather slot under the header. It
// held 84px for the clock before its lazy chunk arrived, and the clock is
// 88.5px tall from 640px up (a 33px time, a 2px gap, a 19.5px date, 32px of
// padding and a 2px border). Below 1440px, and at 1440px without the health
// card beside them, clock and weather have a row to themselves, so the 4.5px
// pushed the health card and the grid down.
//
// This holds the header, the clock slot and the grid below them still from the first
// paint to loaded, with classic scrollbars, as in the report.

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

type Geo = { header: number; cluster: number; clock: number; clockEmpty: boolean; below: number };

// The header, its right-hand cluster, the clock slot and the top of whatever
// sits under the widget area (the skeleton, then the grid).
function readGeo(): Geo {
  const r = (el: Element | null) => el!.getBoundingClientRect();
  const header = document.querySelector('header.sticky')!;
  const clock = document.querySelector('[data-testid="widget-clock"]')!;
  const area = document.querySelector('[data-testid="widget-area"]')!;
  return {
    header: r(header).height,
    cluster: r(header.firstElementChild!.lastElementChild).height,
    clock: r(clock).height,
    clockEmpty: clock.childElementCount === 0,
    below: r(area).bottom,
  };
}

for (const [width, health] of [
  [768, true],
  [1100, true],
  [1440, false],
] as const) {
  test(`${width}px${health ? '' : ', health hidden'}: nothing under the header moves as the page loads`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockWidgets(page, {
      role: 'admin',
      density: 'compact',
      info: INFO_ON,
      hiddenWidgets: health ? [] : ['health'],
    });
    await page.addInitScript(`window.__readGeo = ${readGeo.toString()}`);
    await page.addInitScript(() => {
      const style = document.createElement('style');
      style.textContent = '::-webkit-scrollbar{width:15px;height:15px}::-webkit-scrollbar-thumb{background:#999}';
      const w = window as unknown as { __cls: number; __first: Geo | null; __readGeo: () => Geo };
      w.__cls = 0;
      w.__first = null;
      // The geometry in the first frame the header and the clock slot are in
      // the DOM: read in the task React commits them.
      new MutationObserver((_, mo) => {
        if (!style.isConnected && document.head) document.head.appendChild(style);
        if (!document.querySelector('header.sticky') || !document.querySelector('[data-testid="widget-clock"]')) return;
        w.__first = w.__readGeo();
        mo.disconnect();
      }).observe(document, { childList: true, subtree: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
          if (!e.hadRecentInput) w.__cls += e.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });

    // First visit fills the caches; the second is the returning visit.
    await page.goto('/');
    await expect(page.getByTestId('glance-time')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('homepad.gridShape')), { timeout: 3000 })
      .not.toBeNull();

    await page.reload();
    await expect(page.getByTestId('status-last-updated')).toBeVisible();
    await expect(page.getByTestId('glance-time')).toBeVisible();
    await expect(page.getByTestId('glance-weather')).toBeVisible();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await page.waitForTimeout(300);
    const first = (await page.evaluate(() => (window as unknown as { __first: Geo | null }).__first))!;
    const after = await page.evaluate(() => (window as unknown as { __readGeo: () => Geo }).__readGeo());

    expect(first, 'the header and clock slot were seen in their first frame').not.toBeNull();
    // The case under test: the clock's chunk had not drawn yet.
    expect(first.clockEmpty, 'clock slot empty in the first frame').toBe(true);
    expect(first.cluster, 'right-hand cluster, first frame').toBe(44);
    expect(after.cluster, 'right-hand cluster, loaded').toBe(44);
    expect(after.header, 'header').toBe(first.header);
    expect(after.clock, 'clock slot').toBe(first.clock);
    expect(after.below, 'bottom of the widget area').toBe(first.below);
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(cls).toBeLessThan(0.01);
  });
}
