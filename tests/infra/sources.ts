import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

// Shared by the source-scanning infra tests (#883), so every scan walks the
// same files and reads code the same way.

// App source files under `dir`, recursively, as absolute paths: stylesheets
// and TypeScript by default (`ext` narrows it). Never test code: no
// `*.test.*` / `*.spec.*` files, no `.d.ts`, and not the `test/` helper
// folders (src/test). `{ all: true }` keeps every file that matches `ext`,
// tests included (for checks about what the build sees, not what ships).
export function sourceFiles(dir: string, ext: RegExp = /\.(css|tsx?)$/, { all = false } = {}): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((n) => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return !all && n === 'test' ? [] : sourceFiles(p, ext, { all });
      if (!ext.test(n)) return [];
      return all || (!/\.(test|spec)\.[cm]?[jt]sx?$/.test(n) && !n.endsWith('.d.ts')) ? [p] : [];
    });
}

// The same, as repo-relative paths with forward slashes ('src/app/App.tsx').
export const sourcePaths = (dir: string, ext?: RegExp, opts?: { all?: boolean }) =>
  sourceFiles(resolve(process.cwd(), dir), ext, opts).map((f) => relative(process.cwd(), f).split(sep).join('/'));

// The code without its comments, so a comment that cites an issue (#341) or an
// old name ("was --v-muted") never counts as a read.
//   - block comments go in every file;
//   - in script files (`isScript`, the default), `//` comments go too, whole-line
//     or trailing. A `//` right after `:` or a quote is kept: that is a URL or a
//     string (`'https://…'`), not a comment.
export function stripComments(text: string, isScript = true): string {
  const noBlocks = text.replace(/\/\*[\s\S]*?\*\//g, '');
  return isScript ? noBlocks.replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1') : noBlocks;
}

// stripComments for a file, choosing by its extension.
export const stripFileComments = (file: string, text: string) => stripComments(text, !/\.css$/.test(file));
