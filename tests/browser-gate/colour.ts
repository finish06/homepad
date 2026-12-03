import type { Page } from '@playwright/test';

// SPEC-design-system-v2-migration R2 — design system colours compute as
// oklch(), which the specs' rgb() regexes can't read. This puts one parser on
// the page, `window.__rgba(colour)` → [r, g, b, a] in sRGB 0–255 and alpha
// 0–1, for code running inside page.evaluate:
// - the colour is painted opaque on a 1px canvas and read back; the alpha
//   comes from the string, because a canvas stores premultiplied 8-bit RGBA
//   and would quantise a low-alpha colour's RGB;
// - a string the canvas rejects throws, so a contrast check never runs on a
//   made-up colour (two different sentinels tell "rejected" from "black").
export async function installRgba(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __rgba: (c: string) => number[] }).__rgba = (col: string) => {
      const rgb = col.match(/^rgba?\(([^)]+)\)$/);
      if (rgb) {
        const p = rgb[1].split(/[\s,/]+/).filter(Boolean);
        const n = (x: string, max: number) => (x.endsWith('%') ? (parseFloat(x) / 100) * max : parseFloat(x));
        return [n(p[0], 255), n(p[1], 255), n(p[2], 255), p.length > 3 ? n(p[3], 1) : 1];
      }
      let a = 1;
      const am = col.match(/\/\s*([\d.]+)(%?)\s*\)$/);
      if (am) a = am[2] ? parseFloat(am[1]) / 100 : parseFloat(am[1]);
      const opaque = am ? col.replace(/\s*\/\s*[\d.]+%?\s*\)$/, ')') : col;
      const x = document.createElement('canvas').getContext('2d')!;
      x.fillStyle = '#010203';
      x.fillStyle = opaque;
      const first = x.fillStyle;
      x.fillStyle = '#030201';
      x.fillStyle = opaque;
      if (first === '#010203' && x.fillStyle === '#030201') throw new Error(`__rgba: not a colour: ${col}`);
      x.fillRect(0, 0, 1, 1);
      const d = x.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], a];
    };
  });
}
