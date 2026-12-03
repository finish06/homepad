import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The web image builds (`npm run build`, which typechecks every file under
// src/) from a context that .dockerignore strips of tests/ and specs/. A file
// in src/ that imports from either typechecks locally and in CI, then fails
// only in the image build (PR #867, mr-staging: src/theme/accent.test.ts
// importing tests/infra/token-css). Shared test helpers live in src/test/.

const root = process.cwd();
const ignored = readFileSync(resolve(root, '.dockerignore'), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|css)$/.test(n) ? [p] : [];
  });
}

const IMPORT = /(?:\bfrom\s+|\bimport\s*\(?\s*|@import\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
const scan = (src: string) => [...src.matchAll(IMPORT)].map((m) => m[1]);

describe('the web image build context', () => {
  it('still leaves tests/ and specs/ out (the case this guards)', () => {
    expect(ignored).toEqual(expect.arrayContaining(['tests', 'specs']));
  });
  it('the import scan sees every import form', () => {
    const forms = [
      "import x from '../../tests/a';",
      "import '../../tests/a';",
      "const m = await import('../../tests/a');",
      "export * from '../../tests/a';",
      "export {\n  a,\n} from '../../tests/a';",
      '@import "../../tests/a.css";',
    ];
    for (const f of forms) expect(scan(f), f).toEqual([f.includes('.css') ? '../../tests/a.css' : '../../tests/a']);
  });
  it('no file under src/ imports from a path the image does not have', () => {
    const bad: string[] = [];
    for (const f of files(resolve(root, 'src'))) {
      const src = readFileSync(f, 'utf8');
      // `… from '…'` (one line or many), a side-effect `import '…'`, a dynamic
      // `import('…')`, `export … from '…'`, and CSS `@import "…"`.
      for (const spec of scan(src)) {
        const top = relative(root, resolve(dirname(f), spec)).split('/')[0];
        if (ignored.includes(top)) bad.push(`${relative(root, f)} → ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
