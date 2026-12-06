// SPEC-command-palette-actions AC-036 — the palette's lazy chunk
// (paletteEngine), loaded once and kept. `loadedPalette()` is the module once
// it is here, so a palette opened after that draws in the same frame.
export type PaletteEngine = typeof import('./paletteEngine');

let engine: PaletteEngine | null = null;
let loading: Promise<PaletteEngine> | null = null;

export function loadPalette(): Promise<PaletteEngine> {
  loading ??= import('./paletteEngine').then(
    (m) => (engine = m),
    (err: unknown) => {
      // A failed fetch (a deploy swapped the chunk names, the network dropped)
      // can be tried again on the next open; meanwhile Ctrl-K finds apps.
      loading = null;
      throw err;
    },
  );
  return loading;
}

export function loadedPalette(): PaletteEngine | null {
  return engine;
}
