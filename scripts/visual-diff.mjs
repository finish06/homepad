#!/usr/bin/env node
// SPEC-design-system-v2-migration AC-G3 — compare two capture folders
// (tests/visual/capture.spec.ts on a round's base and on its head).
//
//   node scripts/visual-diff.mjs <before-dir> <after-dir> [diff-dir]
//
// For every PNG in either folder it reports (a frame missing on one side is
// named), the pixels that differ by more than
// 3 in any channel (two captures of one commit differ by up to 3 on antialiased
// edges, as fleet-feed measured, DS spec AC-F08), their share of the frame and
// the bounding box of the change. With a diff-dir it writes <name>.png there:
// the after frame faded, with every changed pixel in red. A size change is
// reported, and the overlapping area is still compared. Exit 0 always: this feeds the review, it doesn't gate.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [before, after, diffDir] = process.argv.slice(2);
if (!before || !after) {
  console.error('usage: node scripts/visual-diff.mjs <before-dir> <after-dir> [diff-dir]');
  process.exit(2);
}
if (diffDir) mkdirSync(diffDir, { recursive: true });

// A folder that isn't there (the head capture failed before it wrote any
// frame) lists as empty, so every frame reports missing instead of a crash.
const pngs = (dir) => {
  if (!existsSync(dir)) {
    console.log(`${dir}: no such folder; every frame from it is missing`);
    return [];
  }
  return readdirSync(dir).filter((f) => f.endsWith('.png'));
};
const names = [...new Set([...pngs(before), ...pngs(after)])].sort();
const browser = await chromium.launch();
const page = await browser.newPage();
const rows = [];
for (const name of names) {
  const a = join(before, name);
  if (!existsSync(a)) {
    rows.push({ name, note: 'no before frame' });
    continue;
  }
  if (!existsSync(join(after, name))) {
    rows.push({ name, note: 'MISSING after frame (the head capture did not write it)' });
    continue;
  }
  const res = await page.evaluate(
    async ({ a, b, wantDiff }) => {
      const load = (src) =>
        new Promise((ok, bad) => {
          const i = new Image();
          i.onload = () => ok(i);
          i.onerror = bad;
          i.src = src;
        });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      // A size change is reported, and the overlap is still compared, so the
      // first changed row shows where the page grew.
      const size = ia.width !== ib.width || ia.height !== ib.height ? `${ia.width}x${ia.height} -> ${ib.width}x${ib.height}` : null;
      const W = Math.min(ia.width, ib.width), H = Math.min(ia.height, ib.height);
      const draw = (img) => {
        const c = new OffscreenCanvas(W, H);
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        return x.getImageData(0, 0, W, H);
      };
      const da = draw(ia).data;
      const imgB = draw(ib);
      const db = imgB.data;
      let n = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      const out = wantDiff ? new ImageData(W, H) : null;
      const o = out ? out.data : null;
      // Plain index writes, no per-pixel arrays: a full-page frame has millions.
      for (let p = 0; p < da.length; p += 4) {
        // All four channels: a change only in alpha (a translucent overlay on a
        // transparent ground) is still a change.
        const d = Math.max(Math.abs(da[p] - db[p]), Math.abs(da[p + 1] - db[p + 1]), Math.abs(da[p + 2] - db[p + 2]), Math.abs(da[p + 3] - db[p + 3]));
        if (d > 3) {
          const i = p >> 2, px = i % W, py = (i - px) / W;
          n++;
          if (px < x0) x0 = px;
          if (py < y0) y0 = py;
          if (px > x1) x1 = px;
          if (py > y1) y1 = py;
          if (o) { o[p] = 255; o[p + 1] = 0; o[p + 2] = 0; o[p + 3] = 255; }
        } else if (o) {
          const g = (db[p] + db[p + 1] + db[p + 2]) / 3;
          o[p] = g; o[p + 1] = g; o[p + 2] = g; o[p + 3] = 60;
        }
      }
      // The diff PNG crosses back to Node as base64 (a data URL), not a JSON
      // number array four times its size.
      let png = null;
      if (out && n) {
        const c = new OffscreenCanvas(W, H);
        c.getContext('2d').putImageData(out, 0, 0);
        const blob = await c.convertToBlob({ type: 'image/png' });
        png = await new Promise((done) => {
          const r = new FileReader();
          r.onload = () => done(String(r.result).slice(String(r.result).indexOf(',') + 1));
          r.readAsDataURL(blob);
        });
      }
      return { size, n, total: da.length / 4, box: n ? [x0, y0, x1, y1] : null, png };
    },
    {
      a: `data:image/png;base64,${readFileSync(a).toString('base64')}`,
      b: `data:image/png;base64,${readFileSync(join(after, name)).toString('base64')}`,
      wantDiff: !!diffDir,
    },
  );
  if (res.png && diffDir) writeFileSync(join(diffDir, name), Buffer.from(res.png, 'base64'));
  rows.push({ name, ...res, png: undefined });
}
await browser.close();

for (const r of rows) {
  if (r.note) console.log(`${r.name}: ${r.note}`);
  else {
    const size = r.size ? ` (size ${r.size}; overlap compared)` : '';
    if (!r.n) console.log(`${r.name}: identical (Δ ≤ 3)${size}`);
    else console.log(`${r.name}: ${r.n} px (${((100 * r.n) / r.total).toFixed(3)}%) in [${r.box.join(', ')}]${size}`);
  }
}
