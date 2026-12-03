import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POPUP } from '../../src/components/local/header-menu-content';

// SPEC-design-system-v2-migration R3 — the top bar's menus use a local copy of
// the registry DropdownMenuContent whose only change is a fixed positioner.
// The look must stay the registry's: same popup classes, verbatim.
const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

describe('HeaderMenuContent', () => {
  it('uses the registry popup classes verbatim', () => {
    const m = read('src/components/ui/dropdown-menu.tsx').match(/const POPUP =\s*\n?\s*"([^"]+)"/);
    expect(m, 'registry POPUP constant').not.toBeNull();
    expect(POPUP).toBe(m![1]);
  });
  it('is fixed to the viewport, and both top bar menus use it', () => {
    expect(read('src/components/local/header-menu-content.tsx')).toMatch(/positionMethod="fixed"/);
    for (const f of ['src/app/GearMenu.tsx', 'src/app/UserMenu.tsx']) {
      const src = read(f);
      expect(src, f).toMatch(/<HeaderMenuContent\b/);
      expect(src, f).not.toMatch(/<DropdownMenuContent\b/);
    }
  });
});
