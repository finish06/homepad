import type { Page } from '@playwright/test';
import { HISTORY_NOW, makeHistoryTiles, mockApi } from './mockApi';

// SPEC-tile-status-history AC-005 / TASK-000 — the boxes of every tile and its
// parts, measured the same way with the status panel on and while arranging
// (the inert, 18.15.1 markup). See status-history-baseline.spec.ts.

export const WIDTHS = [
  { w: 390, h: 844 },
  { w: 820, h: 1180 },
  { w: 1440, h: 900 },
] as const;
export const DENSITIES = ['large', 'compact', 'list'] as const;
export const MODES = ['light', 'dark'] as const;
export type Density = (typeof DENSITIES)[number];

export type Box = { x: number; y: number; w: number; h: number };
// Per tile: the card (the link), its icon plate, its name, the status mark
// (Large) or status line (Compact / List), and the check strip.
export type TileBoxes = Record<string, Box | null>;
// The services and system config every status-history gate starts from. The
// clock is frozen at HISTORY_NOW (timers still run) and the zone is UTC, so
// "Down for 30 minutes" and "13:39" are the same on every machine.
export async function openHistoryGrid(
  page: Page,
  opts: { w: number; h: number; density: Density; role?: 'member' | 'admin'; services?: unknown[] },
): Promise<void> {
  const { services, categories } = makeHistoryTiles();
  await page.setViewportSize({ width: opts.w, height: opts.h });
  await page.clock.setFixedTime(HISTORY_NOW);
  await mockApi(page, (opts.services ?? services) as typeof services, categories, opts.role ?? 'member', opts.density);
  await page.route('**/api/system/config', (r) => r.fulfill({ json: { showUptimeDisplay: true, statusDegradedMs: 1000 } }));
  await page.goto('/');
  await page.getByTestId('tool-link').first().waitFor();
  // The strip's cells settle after one ResizeObserver pass.
  await page.waitForTimeout(100);
}

// Every tile's boxes, page-relative (the page is at scroll 0 when measured),
// keyed by app name. Parts the tile doesn't draw are null.
export async function measureTiles(page: Page): Promise<Record<string, TileBoxes>> {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      // Zero, or a 1×1 visually-hidden mark (an assistive-tech-only element):
      // nothing a person sees.
      if (r.width <= 1 && r.height <= 1) return null;
      const q = (n: number) => Math.round(n * 100) / 100;
      return { x: q(r.left + window.scrollX), y: q(r.top + window.scrollY), w: q(r.width), h: q(r.height) };
    };
    const out: Record<string, Record<string, ReturnType<typeof box>>> = {};
    for (const wrap of document.querySelectorAll('.app-grid-tool-wrap')) {
      const link = wrap.querySelector('[data-testid="tool-link"]');
      const name = link?.getAttribute('aria-label') ?? '?';
      // The visible status line and strip: in the link in 18.15.1; in the status
      // button from 18.16.0. A hidden placeholder never counts.
      const visible = (sel: string) =>
        [...wrap.querySelectorAll(sel)].find((el) => getComputedStyle(el).visibility !== 'hidden') ?? null;
      out[name] = {
        tile: box(link),
        icon: box(wrap.querySelector('.app-grid-tool-icon')),
        name: box(wrap.querySelector('.app-grid-tool-name')),
        mark: box(wrap.querySelector('.app-grid-tool-status')),
        line: box(visible('[data-testid="tile-statusline"]')),
        strip: box(visible('[data-testid="uptime-sparkline"] [data-slot="status-meter"]')),
      };
    }
    return out;
  });
}
