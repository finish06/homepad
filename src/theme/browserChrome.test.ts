// SPEC-ui-quick-wins AC-001 — <meta name="theme-color"> holds the resolved page
// background (decided §7 Q1), and follows the theme pref and the OS theme
// (pref = system). Since SPEC-design-system-v2-migration R2 the background is
// the design system's --background (utility's ground: #f9f9f9 light, #111111
// dark in sRGB). jsdom resolves custom properties from a <style> element, so
// the token is stubbed with those values rather than the whole stylesheet.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { createElement } from 'react';
import { syncThemeColor } from './browserChrome';
import { ThemeProvider } from './theme';

vi.mock('../api', () => ({ setThemePref: vi.fn(() => Promise.resolve(true)) }));

const FIELD_CSS = `
  :root { --background: #f9f9f9; }
  .dark { --background: #111111; }
`;

let style: HTMLStyleElement;
let meta: HTMLMetaElement;

// A controllable prefers-color-scheme query, so a test can flip the OS theme.
let osDark = false;
const listeners = new Set<() => void>();
function installMatchMedia() {
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      return q.includes('dark') ? osDark : false;
    },
    media: q,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
}
function flipOs(dark: boolean) {
  osDark = dark;
  act(() => listeners.forEach((fn) => fn()));
}

const themeColor = () => meta.getAttribute('content');

beforeEach(() => {
  style = document.createElement('style');
  style.textContent = FIELD_CSS;
  document.head.appendChild(style);
  meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = '#6366F1';
  document.head.appendChild(meta);
  osDark = false;
  listeners.clear();
  installMatchMedia();
  localStorage.clear();
});

afterEach(() => {
  style.remove();
  meta.remove();
  document.documentElement.classList.remove('dark');
  vi.unstubAllGlobals();
});

describe('syncThemeColor', () => {
  it('writes the resolved --background into the theme-color meta', () => {
    syncThemeColor();
    expect(themeColor()).toBe('#f9f9f9');
    document.documentElement.classList.add('dark');
    syncThemeColor();
    expect(themeColor()).toBe('#111111');
  });

  it('is a no-op without a theme-color meta, and leaves the meta alone when --background is unset', () => {
    meta.remove();
    expect(() => syncThemeColor()).not.toThrow();
    document.head.appendChild(meta);
    style.remove();
    syncThemeColor();
    expect(themeColor()).toBe('#6366F1');
  });
});

describe('AC-001 — theme-color follows the theme', () => {
  it('follows the theme pref (light, then dark)', () => {
    const { rerender } = render(createElement(ThemeProvider, { userPref: 'light', children: null }));
    expect(themeColor()).toBe('#f9f9f9');
    rerender(createElement(ThemeProvider, { userPref: 'dark', children: null }));
    expect(themeColor()).toBe('#111111');
  });

  it('follows the OS while pref = system', () => {
    render(createElement(ThemeProvider, { userPref: 'system', children: null }));
    expect(themeColor()).toBe('#f9f9f9');
    flipOs(true);
    expect(themeColor()).toBe('#111111');
    flipOs(false);
    expect(themeColor()).toBe('#f9f9f9');
  });

  it('no longer reads an accent: data-theme on <html> changes nothing (§4.5)', () => {
    render(createElement(ThemeProvider, { userPref: 'light', children: null }));
    document.documentElement.setAttribute('data-theme', 'teal');
    syncThemeColor();
    expect(themeColor()).toBe('#f9f9f9');
    document.documentElement.removeAttribute('data-theme');
  });
});

describe('toHex: arithmetic, not a canvas readback (#868 review)', () => {
  it('converts the utility grounds exactly, and leaves anything else as it is', async () => {
    const { toHex } = await import('./browserChrome');
    expect(toHex('oklch(0.982 0 0)')).toBe('#f9f9f9');
    expect(toHex('oklch(98.2% 0 0)')).toBe('#f9f9f9');
    expect(toHex('oklch(0.178 0 0)')).toBe('#111111');
    expect(toHex('#F9F9F9')).toBe('#f9f9f9');
    expect(toHex('color(display-p3 1 1 1)')).toBe('color(display-p3 1 1 1)');
  });
  it('one meta, no media query, once the app knows the theme', async () => {
    const dark = document.createElement('meta');
    dark.name = 'theme-color';
    dark.content = '#111111';
    dark.media = '(prefers-color-scheme: dark)';
    meta.media = '(prefers-color-scheme: light)';
    document.head.appendChild(dark);
    syncThemeColor();
    const all = document.querySelectorAll('meta[name="theme-color"]');
    expect(all).toHaveLength(1);
    expect(all[0].hasAttribute('media')).toBe(false);
    expect(all[0].getAttribute('content')).toBe('#f9f9f9');
  });
});
