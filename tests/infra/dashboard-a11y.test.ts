// Kare's authenticated-dashboard design findings (#180–#185), measured off the
// live staging DOM against the merged design system (DESIGN-SYSTEM.md):
//   muted text must clear AA body 4.5:1; interactive targets need a >=44x44 hit
//   area. jsdom has NO layout/paint/compositing engine, so it can neither measure
//   rendered px nor compute contrast — the same constraint that makes
//   library-chip-contrast.test.ts and the #177/#178 login fix guard the source.
//   We assert the class hooks / CSS rules that ENFORCE each rule here; Kare
//   re-measures the real pixels in the browser before merge. Each test is named
//   for the observed symptom and tagged with its issue id.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const app = read('src/app/App.tsx');
const userMenu = read('src/app/UserMenu.tsx');
const themeControl = read('src/theme/ThemeControl.tsx');
const css = read('src/index.css');

// Pull the className string of the element carrying a given data-testid, so a
// reordering of attributes doesn't break the assertion.
function classesFor(src: string, testid: string): string {
  const i = src.indexOf(`data-testid="${testid}"`);
  expect(i, `data-testid="${testid}" not found`).toBeGreaterThan(-1);
  // In this codebase className follows data-testid on the element — grab the
  // FIRST className after the testid so a neighbour's className can't leak in.
  const window = src.slice(i, i + 1600);
  const m = window.match(/className=\{?`([^`]*)`/) ?? window.match(/className="([^"]*)"/);
  expect(m, `className for ${testid} not found`).not.toBeNull();
  return m![1];
}

// (#180 and #183 guarded the retired Catalog's tile description / "..." menu
// trigger; they were removed with Catalog.tsx — the App Grid tile has neither.)

describe('#181 — footer "Open changelog" link contrast', () => {
  // Measured: neutral-400 @12px → 2.52:1 (axe serious). neutral-500 (#737373) is
  // 4.74:1 on white; dark gets neutral-400 for the dark canvas.
  it('A181 — changelog link drops the failing neutral-400 light color', () => {
    const cls = classesFor(app, 'changelog-open'); // testid added by the fix
    expect(cls).not.toMatch(/(?<!dark:)text-neutral-400/);
    expect(cls).toContain('text-neutral-500');
    expect(cls).toContain('dark:text-neutral-400');
  });
});

describe('#182 — header bell + avatar touch targets', () => {
  // Measured: bell 36x36, avatar 34x34 at iPad — both below the 44x44 minimum.
  // SPEC-design-system-v2-migration R3: both are registry ghost icon buttons
  // sized 44×44 (`size-11`); the avatar sits inside, decorative.
  const header = read('src/app/AppHeader.tsx');
  it('A182 — alert bell has a >=44px hit box', () => {
    expect(header).toMatch(/data-testid="alert-bell"[\s\S]*?className="alert-bell relative size-11 /);
  });

  it('A182 — account avatar trigger has a >=44px hit box around a 32px avatar', () => {
    expect(userMenu).toMatch(/<Button variant="ghost" size="icon" className="size-11 rounded-full p-0" \/>/);
    expect(userMenu).toMatch(/<Avatar initials=\{userInitials\(user\)\} color=\{user\.avatarColor\} size=\{32\} decorative \/>/);
  });
});

describe('#184 — dashboard loading state', () => {
  // Measured: bare low-contrast gray "loading…". Replace with a real loading
  // affordance (spinner) + an AA-contrast label, announced to AT.
  it('A184 — loading state is a real, announced spinner with AA-contrast label', () => {
    expect(app).toContain('data-testid="app-loading-spinner"');
    expect(app).toMatch(/role="status"/);
    // bare muted "loading…" line is gone …
    expect(app).not.toMatch(/text-neutral-500[^"]*">\s*loading…/);
    // … replaced by a label in an AA-passing color (neutral-600 / dark 300).
    expect(app).toMatch(/text-neutral-600/);
    expect(app).toMatch(/dark:text-neutral-300/);
    // and the spinner itself is styled.
    expect(css).toMatch(/\.app-spinner\s*\{/);
  });
});

describe('#185 — interactive menu rows >=44px', () => {
  // Measured: chips 24, Favorite 32, Log out 38 — all under 44.
  // SPEC-design-system-v2-migration R3: the menus are the registry
  // dropdown-menu, whose items are role=menuitem*; theme-base's coarse-pointer
  // floor makes every one of them 44px tall (the floor's selector lists those
  // roles, and the legacy-floor exception never applies to a data-slot part).
  const base = read('src/styles/homelab-base.css');
  it('A185 — menu rows and theme segments get the 44px coarse floor', () => {
    expect(base).toMatch(/@media \(pointer: coarse\)[\s\S]*\[role="menuitem"\][\s\S]*\[role="menuitemradio"\][\s\S]*min-height: 44px;/);
    expect(read('src/components/ui/dropdown-menu.tsx')).toContain('data-slot="dropdown-menu-item"');
    expect(read('src/components/local/segment.tsx')).toContain('data-slot="segment-item"');
  });

  it('A185 — theme segments are 36px on a fine pointer', () => {
    expect(themeControl).toContain('MenuSegment');
    expect(read('src/components/local/segment.tsx')).toMatch(/\bh-9\b/);
  });
});
