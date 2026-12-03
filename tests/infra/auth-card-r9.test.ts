import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SPEC-design-system-v2-migration R9 — the signed-out screens are built from
// the registry (card, label, input, button, alert, spinner) through one shared
// module, and the v27 glass rules that styled them are gone. Rendered
// behaviour is in the component suites and the browser gate.

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const SCREENS = ['src/app/AuthForm.tsx', 'src/app/JoinScreen.tsx', 'src/app/ResetPasswordScreen.tsx', 'src/app/OidcTestResult.tsx', 'src/ui/ChunkErrorBoundary.tsx'];

describe('R9 — the signed-out screens on registry components', () => {
  it('the shared card imports each registry part, and edits none of them', () => {
    const card = read('src/app/authCard.tsx');
    for (const part of ['alert', 'button', 'card', 'input', 'label', 'spinner']) {
      expect(card, part).toMatch(new RegExp(`from '@/components/ui/${part}'`));
    }
  });

  it('every screen uses the shared shell, with no hand-rolled main, card or v27 class rule', () => {
    for (const f of SCREENS) {
      const src = read(f);
      expect(src, f).toMatch(/from '(\.\/|\.\.\/app\/)authCard'/);
      expect(src, f).not.toMatch(/<main className="app-surface auth-main/);
      expect(src, f).not.toMatch(/className="auth-cta mt-5 flex/);
      expect(src, f).not.toMatch(/<span className="auth-spin"/);
    }
  });

  it('no palette classes or colour literals in the screens (DS AC-R7)', () => {
    for (const f of [...SCREENS, 'src/app/authCard.tsx']) {
      // Comments cite issues (#341), which read like hex.
      const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(src, f).not.toMatch(/\b(?:bg|text|border|ring)-(?:neutral|gray|slate|zinc|indigo|red|green|amber|blue|sky|white|black)\b/);
      expect(src, f).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|oklch\(/i);
      expect(src, f).not.toMatch(/style=\{\{/);
    }
  });

  // R11: the shared .auth-spin went too (every busy state is the registry
  // Spinner); only the autofill override is left.
  it('only the autofill override is left of the auth CSS', () => {
    const css = read('src/index.css').split(/^@theme inline/m)[0];
    const selectors = [...css.matchAll(/^\s*(\.auth-[\w-]+)/gm)].map((m) => m[1]);
    expect([...new Set(selectors)]).toEqual(['.auth-field']);
    expect(css).not.toMatch(/@keyframes auth-fade-in/);
  });
});
