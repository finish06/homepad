import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// SPEC-design-system-v2-migration — the stylesheets that hold homepad's own
// token names, in cascade order, then index.css (the rules). One list, so a
// round that moves the tokens (R1: hp-tokens.css; R2: hp-aliases.css) changes
// it once for every source-contract suite that reads them.
export const TOKEN_CSS = ['src/styles/hp-aliases.css', 'src/index.css'] as const;

export function readTokenCss(): string {
  return TOKEN_CSS.map((f) => readFileSync(resolve(process.cwd(), f), 'utf8')).join('\n');
}
