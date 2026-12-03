import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// SPEC-design-system-v2-migration — read the design system's utility + indigo
// values from the CLI-written :root / .dark blocks in src/index.css, and
// convert OKLCH to sRGB (CSS Color 4) for contrast maths and the few places a
// literal is required. Shared by the source-contract suites.

export type Mode = 'light' | 'dark';
export type RGB = [number, number, number];

export function v2Token(mode: Mode, name: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
  const want = mode === 'light' ? ':root' : '.dark';
  for (const m of css.matchAll(/^(:root|\.dark) \{\n([\s\S]*?)^\}/gm)) {
    if (m[1] !== want) continue;
    const d = m[2].match(new RegExp(`(?:^|\\s)${name}:\\s*([^;]+);`));
    if (d) return d[1].trim();
  }
  // .dark only restates what changes; a token it doesn't restate is the :root one.
  if (mode === 'dark') return v2Token('light', name);
  throw new Error(`${name} is not in the CLI-written theme blocks`);
}

export function oklchToRgb(v: string): RGB {
  const m = v.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  if (!m) throw new Error(`not an opaque oklch(): ${v}`);
  const [L, C, H] = m.slice(1).map(Number);
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  const enc = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  return lin.map((c) => Math.round(Math.min(1, Math.max(0, enc(c))) * 255)) as RGB;
}

export const toHex = (c: RGB) => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`;

const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
