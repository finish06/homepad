// SPEC-ui-quick-wins §3.1 / AC-001 — the browser chrome follows the theme.
//
// `theme-color` (the mobile address bar, the PWA title bar) takes the resolved
// page background so the bar blends with the page (decided, §7 Q1). Since
// SPEC-design-system-v2-migration R2 that is the design system's
// `--background` (utility's flat ground), which depends only on the `dark`
// class, so ThemeProvider calls this after it toggles `dark`. The accent no
// longer touches the ground (§4.5, §4.6).
//
// The `<meta>`s in index.html keep static pre-JS values (light and dark --background, by media query).
// The inline theme script there is not touched: its sha256 is pinned in the
// CSP (SPEC-cleanup-18.6.0 §7), so everything here lives in the bundle.
// `color-scheme` needs no JS at all; it is set on `:root` and `.dark`.
export function syncThemeColor(): void {
  // index.html carries two media-scoped metas (light and dark) so the bar is
  // right before any JS for an OS-theme user. Once the app knows the theme,
  // one meta with no media query holds the resolved colour.
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  const meta = metas[0];
  if (!meta) return;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
  // No stylesheet (an isolated test, a failed CSS load): keep what is there
  // rather than writing an empty colour.
  if (!bg) return;
  for (const extra of metas.slice(1)) extra.remove();
  meta.removeAttribute('media');
  meta.setAttribute('content', toHex(bg));
}

// The tokens are OKLCH; a browser bar takes any CSS colour in principle, but a
// hex is what every engine reads. The conversion is arithmetic (CSS Color 4,
// OKLab -> linear sRGB -> sRGB), not a canvas readback, which
// anti-fingerprinting modes (Brave, Tor, Firefox RFP) randomise or blank
// (#868 review). Anything else, or an out-of-reach colour, is written as it is.
export function toHex(colour: string): string {
  if (/^#[0-9a-f]{6}$/i.test(colour)) return colour.toLowerCase();
  const m = colour.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*\)$/i);
  if (!m) return colour;
  const L = m[2] ? Number(m[1]) / 100 : Number(m[1]);
  const C = Number(m[3]);
  const h = (Number(m[4]) * Math.PI) / 180;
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
  return `#${lin.map((c) => Math.round(Math.min(1, Math.max(0, enc(c))) * 255).toString(16).padStart(2, '0')).join('')}`;
}
