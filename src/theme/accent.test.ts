import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as accent from './accent';
import { TOKEN_CSS } from '../test/tokenCss';
import { ACCENTS } from './accent';

// SPEC-design-system-v2-migration §4.5 (Caleb's decision 3, design-system #22)
// — the accent picker is gone; homepad is the design system's build-time
// indigo for everyone. What stays of this module is the list of eight colour
// ids an account's avatar can take (`avatarColor`, SPEC-kid-accounts).

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

describe('the eight avatar colour ids', () => {
  it('are the eight ids homepad-api accepts, in spec order', () => {
    expect(ACCENTS.map((a) => a.id)).toEqual(['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple']);
  });

  // R3 (#869 review): no hex swatch any more; a person's colour is the
  // identity hue (identity-colours.test), so only the hue's name is here.
  it('each has a label and no v15 swatch', () => {
    for (const a of ACCENTS) {
      expect(a.label.length).toBeGreaterThan(0);
      expect(a).not.toHaveProperty('swatch');
    }
  });
});

describe('no accent picker (§4.5)', () => {
  it('only the id list is left: no default and no id check (nothing reads them, #868 review)', () => {
    expect(Object.keys(accent).sort()).toEqual(['ACCENTS']);
  });
  it('the module no longer reads, stores or applies an accent', () => {
    for (const gone of ['initAccent', 'setAccent', 'applyAccent', 'resolveAccent', 'ACCENT_CACHE_KEY']) {
      expect(accent, gone).not.toHaveProperty(gone);
    }
  });

  it('the picker component is gone, and the account menu renders none', () => {
    expect(existsSync(resolve(process.cwd(), 'src/theme/AccentControl.tsx'))).toBe(false);
    expect(read('src/app/UserMenu.tsx')).not.toMatch(/AccentControl|accent-control/);
  });

  it('boot no longer applies an accent', () => {
    expect(read('src/main.tsx')).not.toMatch(/initAccent|data-theme/);
  });

  it('no stylesheet keys anything on data-theme any more', () => {
    for (const f of TOKEN_CSS) {
      expect(read(f).replace(/\/\*[\s\S]*?\*\//g, ''), f).not.toMatch(/\[data-theme/);
    }
  });
});
