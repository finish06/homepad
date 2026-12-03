import { test, expect } from './fixtures';
import { mockApi } from './mockApi';

// SPEC-design-system-v2-migration AC-R1-6 — the built app carries the v2
// foundation, measured in a real browser (jsdom has no cascade for custom
// properties): utility + homepad's indigo accent on :root and .dark (DS spec
// Appendix A, utility+homepad(indigo)), and theme-base's coarse 44px floor and
// focus ring in the shipped CSS.

const prop = (name: string) =>
  `getComputedStyle(document.documentElement).getPropertyValue('${name}').trim()`;

// The build minifies `oklch(0.544 0.191 267)` to `oklch(54.4% .191 267)`; the
// same colour. Compare the three numbers.
const oklch = (v: string) =>
  (v.match(/^oklch\((.+)\)$/)?.[1] ?? v)
    .split(/\s+/)
    .map((n) => (n.endsWith('%') ? Number(n.slice(0, -1)) / 100 : Number(n)))
    .map((n) => Math.round(n * 1000) / 1000);
const tokenOf = async (page: import('@playwright/test').Page, name: string) => oklch(await page.evaluate(prop(name)));

for (const mode of ['light', 'dark'] as const) {
  test(`utility + indigo tokens compute on <html> in ${mode}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode });
    await mockApi(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(mode === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/);
    expect(await tokenOf(page, '--primary')).toEqual(oklch('oklch(0.544 0.191 267)'));
    expect(await tokenOf(page, '--ring')).toEqual(oklch('oklch(0.544 0.191 267)'));
    expect(await tokenOf(page, '--link')).toEqual(
      oklch(mode === 'dark' ? 'oklch(0.776 0.114 273)' : 'oklch(0.509 0.172 267.2)'),
    );
    expect(await tokenOf(page, '--background')).toEqual(
      oklch(mode === 'dark' ? 'oklch(0.178 0 0)' : 'oklch(0.982 0 0)'),
    );
    // R1 kept homepad's accent as --hp-accent, R2 aliased it to --link, and R11
    // deleted the alias with its last reader: nothing declares it any more.
    expect(await page.evaluate(prop('--hp-accent'))).toBe('');
    expect(await page.evaluate(prop('--accent-ui'))).toBe('');
  });
}

test('the shipped CSS has theme-base’s coarse 44px floor and its :focus-visible ring', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  const found = await page.evaluate(() => {
    let floor = false;
    let ring = false;
    const walk = (rules: CSSRuleList) => {
      for (const r of Array.from(rules)) {
        if (r instanceof CSSMediaRule && r.conditionText.includes('pointer: coarse')) {
          if (/min-height:\s*44px/.test(r.cssText) && /min-width:\s*44px/.test(r.cssText)) floor = true;
        }
        if (r instanceof CSSStyleRule && r.selectorText === ':focus-visible' && /outline: 2px solid var\(--ring\)/.test(r.cssText)) ring = true;
        if ('cssRules' in r && (r as CSSGroupingRule).cssRules) walk((r as CSSGroupingRule).cssRules);
      }
    };
    for (const s of Array.from(document.styleSheets)) walk(s.cssRules);
    return { floor, ring };
  });
  expect(found).toEqual({ floor: true, ring: true });
});

test('R2: placeholders are the muted text token; body text takes theme-base\'s antialiased smoothing', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  const got = await page.evaluate(() => {
    const i = document.createElement('input');
    i.placeholder = 'x';
    document.body.append(i);
    const probe = document.createElement('span');
    probe.style.color = 'var(--muted-foreground)';
    document.body.append(probe);
    const ph = getComputedStyle(i, '::placeholder');
    const out = {
      same: ph.color === getComputedStyle(probe).color,
      opacity: ph.opacity,
      smoothing: getComputedStyle(document.body).getPropertyValue('-webkit-font-smoothing'),
    };
    i.remove();
    probe.remove();
    return out;
  });
  expect(got).toEqual({ same: true, opacity: '1', smoothing: 'antialiased' });
});
