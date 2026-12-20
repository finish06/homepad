import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// #899 — a closing menu returns focus only while no other popup is open, and
// a backdrop is not a popup. src/components/local/menu-focus.ts knows a
// backdrop by its data-slot ("…-overlay" or "…-backdrop"). This fails on any
// Base UI Backdrop in src/ that doesn't carry such a name, so a new overlay
// can't silently count as "another open popup" (a menu inside it would then
// lose its focus return on Escape).
const ROOT = join(__dirname, '..', '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [p] : [];
  });
}

describe('every backdrop carries a backdrop data-slot (#899)', () => {
  const found: { file: string; tag: string }[] = [];
  for (const file of files(ROOT)) {
    const src = readFileSync(file, 'utf8');
    // The opening tag of each <Something.Backdrop …> element, up to its first ">"
    // that ends the tag (attributes here hold no ">").
    for (const m of src.matchAll(/<[A-Za-z]+\.Backdrop\b[^>]*>/g)) found.push({ file: relative(ROOT, file), tag: m[0] });
  }

  it('finds the backdrops (dialog, sheet, status sheet)', () => {
    expect(found.map((f) => f.file).sort()).toEqual(
      ['components/local/status-popover.tsx', 'components/ui/dialog.tsx', 'components/ui/sheet.tsx'].sort(),
    );
  });

  it('each is named …-overlay or …-backdrop', () => {
    const bad = found.filter((f) => !/data-slot="[a-z-]+-(overlay|backdrop)"/.test(f.tag));
    expect(bad).toEqual([]);
  });
});
