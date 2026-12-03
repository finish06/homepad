import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SPEC-design-system-v2-migration R1 (AC-R1-1 … AC-R1-5) — the foundation's
// source contract: Tailwind 4 through Vite, the @homelab registry pinned by tag,
// the lock, the entry's import order, and the line between homepad's v15
// tokens and the CLI-written v2 theme. The computed values are checked in the
// browser (tests/browser-gate/design-system-theme.spec.ts).

const root = process.cwd();
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const json = (p: string) => JSON.parse(read(p));

// Every custom property a block declares (`--name:`), comments stripped.
function declared(css: string): string[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
}

// Top-level rules of the CLI-written theme: `:root { … }` and `.dark { … }` at
// column 0 in index.css.
function cliBlocks(css: string): { selector: string; body: string }[] {
  return [...css.matchAll(/^(:root|\.dark) \{\n([\s\S]*?)^\}/gm)].map((m) => ({ selector: m[1], body: m[2] }));
}

const V2_NAMES = new Set([
  ...declared(read('src/styles/homelab-base.css')),
  ...cliBlocks(read('src/index.css')).flatMap((b) => declared(b.body)),
]);

describe('R1 — Tailwind 4 through @tailwindcss/vite (AC-R1-1)', () => {
  const pkg = json('package.json');
  it('tailwindcss and @tailwindcss/vite are 4.x, pinned; autoprefixer is gone', () => {
    expect(pkg.devDependencies.tailwindcss).toBe('4.3.5');
    expect(pkg.devDependencies['@tailwindcss/vite']).toBe('4.3.5');
    // postcss stays only as the parser the source-contract tests read CSS with.
    expect(pkg.devDependencies.autoprefixer).toBeUndefined();
  });
  it('no tailwind.config or postcss.config is left', () => {
    for (const f of ['tailwind.config.ts', 'tailwind.config.js', 'postcss.config.cjs', 'postcss.config.js']) {
      expect(existsSync(resolve(root, f)), f).toBe(false);
    }
  });
  it('vite.config.ts runs the Tailwind plugin and maps @ to src/', () => {
    const vite = read('vite.config.ts');
    expect(vite).toMatch(/import tailwindcss from '@tailwindcss\/vite'/);
    expect(vite).toMatch(/plugins: \[\s*react\(\),[\s\S]*?tailwindcss\(\),/);
    expect(vite).toMatch(/'@': fileURLToPath\(new URL\('\.\/src', import\.meta\.url\)\)/);
  });
});

describe('R1 — the registry, pinned (AC-R1-2, AC-R1-3)', () => {
  const cfg = json('components.json');
  it('components.json points the CLI at src/index.css with the base-nova style and the @ aliases', () => {
    expect(cfg.style).toBe('base-nova');
    expect(cfg.tsx).toBe(true);
    expect(cfg.rsc).toBe(false);
    expect(cfg.tailwind).toMatchObject({ css: 'src/index.css', config: '' });
    expect(cfg.aliases).toEqual({
      components: '@/components',
      ui: '@/components/ui',
      utils: '@/lib/utils',
      lib: '@/lib',
      hooks: '@/hooks',
    });
  });
  it('@homelab is the tag-pinned Gitea raw URL with the Bearer token from the env, and no host is written', () => {
    const reg = cfg.registries['@homelab'];
    expect(reg.url).toBe('${DS_REGISTRY_ORIGIN}/Code/design-system/raw/tag/v2.1.0/public/r/{name}.json');
    expect(reg.headers).toEqual({ Authorization: 'Bearer ${DS_REGISTRY_TOKEN}' });
  });
  it('the lock is at the same tag, utility + indigo, with nothing ejected', () => {
    const lock = json('design-system.lock.json');
    expect(lock).toMatchObject({ registry: 'v2.1.0', theme: 'utility', accent: 'indigo', ejected: [] });
    expect(Object.keys(lock.items)).toEqual(expect.arrayContaining(['theme-base', 'utils', 'ds-lock']));
  });
  it('the CI workflow checks drift and reproduces the add, with the origin from Gitea itself', () => {
    const wf = read('.gitea/workflows/design-system.yml');
    expect(wf).toContain('node scripts/ds-check.mjs');
    expect(wf).toContain('node scripts/registry-add.mjs');
    expect(wf).toContain('DS_REGISTRY_TOKEN: ${{ secrets.DS_REGISTRY_TOKEN }}');
    expect(wf).toContain('DS_REGISTRY_ORIGIN: ${{ github.server_url }}');
    // The token only on the two registry steps (#867 review): never job-level,
    // where `npm ci`'s install scripts could read it.
    expect(wf).not.toMatch(/^ {4}env:\n(?: {6}.*\n)* {6}DS_REGISTRY_TOKEN/m);
    const steps = wf.split(/\n {6}- /).filter((st) => st.includes('DS_REGISTRY_TOKEN: ${{'));
    expect(steps.map((st) => st.match(/\n {10}(node scripts\/[\w-]+\.mjs)(?:\n|$)/)?.[1])).toEqual([
      'node scripts/ds-check.mjs',
      'node scripts/registry-add.mjs',
    ]);
    // Without the secret (a fork PR) each step warns and skips.
    for (const st of steps) expect(st).toMatch(/if \[ -z "\$DS_REGISTRY_TOKEN" \]; then\n\s+echo "::warning::[^"]+"\n\s+exit 0/);
  });
});

describe('R1 — the entry and the token line (AC-R1-4)', () => {
  const css = read('src/index.css');
  // R11: R2's alias layer is gone; homepad's identity colours come next.
  it('index.css opens with the Tailwind import, theme-base, then homepad\'s identity colours, before any rule', () => {
    const imports = [...css.matchAll(/^@import "([^"]+)"/gm)].map((m) => m[1]);
    expect(imports.slice(0, 3)).toEqual(['tailwindcss', './styles/homelab-base.css', './styles/hp-identity.css']);
    const firstRule = css.search(/^[^@\s/*][^\n]*\{/m);
    const lastImport = css.lastIndexOf('@import ');
    expect(lastImport).toBeLessThan(firstRule);
  });
  it('Tailwind reads only the .ts/.tsx files under src/ and index.html (Tailwind 3\'s content globs)', () => {
    expect(css).toMatch(/@import "tailwindcss" source\(none\);\n@source "\.\/\*\*\/\*\.\{ts,tsx\}";\n@source "\.\.\/index\.html";/);
  });
  it('the legacy rules are still one @layer components block', () => {
    expect(css.match(/^@layer components \{/gm)).toHaveLength(1);
  });
  it('the CLI-written :root and .dark blocks declare only v2 names, none of homepad\'s', () => {
    const blocks = cliBlocks(css);
    expect(blocks.map((b) => b.selector)).toEqual([':root', '.dark']);
    const hp = new Set(declared(read('src/styles/hp-identity.css')));
    for (const b of blocks) {
      const names = declared(b.body);
      expect(names.length).toBeGreaterThan(40);
      expect(names.filter((n) => hp.has(n))).toEqual([]);
    }
  });
  // R11: hp-aliases.css (R2) is deleted; homepad's one token file left is
  // the identity palette, and it redefines no v2 name either.
  it('hp-aliases.css is gone and hp-identity.css declares no v2 name', () => {
    expect(existsSync(resolve(root, 'src/styles/hp-aliases.css'))).toBe(false);
    const names = declared(read('src/styles/hp-identity.css'));
    expect(names).toContain('--identity-blue');
    expect(names.filter((n) => V2_NAMES.has(n))).toEqual([]);
  });
  it('no stylesheet or component reads var(--accent) as homepad\'s old accent', () => {
    // v2's --accent is a neutral hover fill. Every legacy read moved to
    // --hp-accent. Every .css under src/ (theme-base and the CLI-written
    // @theme block aside, where --accent is v2's own) and every .ts/.tsx, any
    // form: var(--accent), var(--accent, fallback), var( --accent ).
    // R4 on: a rule swapped onto v2 tokens may read v2's --accent, and only as
    // a fill (`background`), which is what v2's --accent is. Never as a colour
    // for text, a rim or a ring, the jobs homepad's old accent did.
    const files = (dir: string): string[] =>
      readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap((d) =>
        d.isDirectory() ? files(`${dir}/${d.name}`) : /\.(css|tsx?)$/.test(d.name) ? [`${dir}/${d.name}`] : [],
      );
    const all = files('src').filter((f) => f !== 'src/styles/homelab-base.css' && !f.startsWith('src/components/ui/'));
    expect(all.length).toBeGreaterThan(50);
    for (const f of all) {
      const legacy = read(f).replace(/\/\*[\s\S]*?\*\//g, '').split(/^@theme inline/m)[0];
      const props = [...legacy.matchAll(/([\w-]+)\s*:\s*[^;{}]*var\(\s*--accent\s*[,)]/g)].map((x) => x[1]);
      expect(props.filter((p) => p !== 'background' && p !== 'background-color'), f).toEqual([]);
    }
    // R2's alias read v2's --accent only where v15 meant a hover fill
    // (--v-hover); R11 wrote that reader onto --accent itself, as a
    // `background`, which the check above holds.
  });
  it('legacy controls keep their own touch sizing until their view is swapped; registry parts keep the floor', () => {
    const floor = read('src/styles/hp-legacy-floor.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toContain('@import "./styles/hp-legacy-floor.css";');
    // In the components layer (beats theme-base's base-layer floor), zero
    // specificity (any legacy rule or utility still wins), never on data-slot.
    expect(floor.trim()).toMatch(/^@layer components \{\s*@media \(pointer: coarse\) \{/);
    expect(floor).toContain(':where(:not([data-slot]))');
    expect(floor).toMatch(/min-height: revert;\s*min-width: revert;/);
  });
  it('R2 deleted the R1 font pin: the sans stack is the theme\'s Inter Variable', () => {
    expect(existsSync(resolve(root, 'src/styles/hp-r1-pins.css'))).toBe(false);
    expect(css).not.toMatch(/--theme-font-sans:\s*Inter, -apple-system/);
    expect(css).toContain('@import "@fontsource-variable/inter";');
    // The R1 pins for Tailwind 3's placeholder and homepad's font smoothing go
    // with it: R2 takes theme-base's antialiased body and draws placeholders
    // in the one muted text token (hp-compat.css).
    expect(read('src/styles/hp-compat.css')).toMatch(/::placeholder[\s\S]*color: var\(--muted-foreground\);/);
  });
});
