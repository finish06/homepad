import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Service } from '../api';

// SPEC-command-palette-actions AC-036 — the palette's new code is one lazy
// chunk (paletteEngine). These run on a fresh module registry each, so the
// chunk is not loaded yet when the page mounts.

function svc(id: string, name: string, status: Service['status'] = 'UP'): Service {
  return {
    id,
    slug: id,
    name,
    description: '',
    url: `https://${id}.example.test`,
    icon: 'x',
    status,
    favorite: false,
    iconLight: false,
    iconDark: false,
    categoryId: 'cat-media',
    categoryName: 'Media',
  };
}
const CATALOG = [svc('plex', 'Plex'), svc('sonarr', 'Sonarr', 'DOWN')];

async function freshModules() {
  vi.resetModules();
  const { default: CommandLauncher } = await import('./CommandLauncher');
  const { LauncherProvider } = await import('./launcher');
  const loader = await import('./paletteLoader');
  return { CommandLauncher, LauncherProvider, loader };
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (window as Partial<Window>).requestIdleCallback;
  delete (window as Partial<Window>).cancelIdleCallback;
});

describe('the palette’s lazy chunk (AC-036)', () => {
  it('opened before the chunk is here: finds apps at once, then the filters work', async () => {
    const { CommandLauncher, LauncherProvider, loader } = await freshModules();
    render(
      <LauncherProvider>
        <CommandLauncher services={CATALOG} />
      </LauncherProvider>,
    );
    expect(loader.loadedPalette()).toBeNull();
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    // Today's list, in the same frame.
    expect(screen.getAllByTestId('launcher-result')).toHaveLength(2);
    fireEvent.change(screen.getByTestId('launcher-input'), { target: { value: 'status:down' } });
    // Once the chunk lands, the filter reads as a filter.
    await waitFor(() => expect(screen.getByTestId('launcher-hint')).toHaveTextContent('Showing: Down'));
    expect(screen.getAllByTestId('launcher-result').map((r) => r.getAttribute('data-service-id'))).toEqual(['sonarr']);
  });

  it('is fetched when the page goes idle, before anyone opens the palette', async () => {
    const idle = vi.fn((cb: IdleRequestCallback) => {
      setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
      return 1;
    });
    window.requestIdleCallback = idle;
    window.cancelIdleCallback = vi.fn();
    const { CommandLauncher, LauncherProvider, loader } = await freshModules();
    render(
      <LauncherProvider>
        <CommandLauncher services={CATALOG} />
      </LauncherProvider>,
    );
    expect(idle).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(loader.loadedPalette()).not.toBeNull());
    expect(screen.queryByTestId('launcher-modal')).toBeNull();
  });

  it('nothing in the entry imports the chunk’s modules at run time', async () => {
    const { readFileSync } = await import('node:fs');
    const entry = ['CommandLauncher.tsx', 'basicView.ts', 'rowParts.tsx', 'paletteLoader.ts', 'launcher.tsx', 'LauncherTrigger.tsx'];
    for (const f of entry) {
      const src = readFileSync(`src/launcher/${f}`, 'utf8');
      // Only `import type` may name them; the one runtime path is import('./paletteEngine').
      const runtime = src.match(/^import (?!type )[^;]*from '\.\/(actions|paletteView|parseQuery|paletteRows|paletteEngine)'/gm);
      expect(runtime, f).toBeNull();
    }
    expect(readFileSync('src/app/App.tsx', 'utf8')).not.toMatch(/^import (?!type )[^;]*from '\.\.\/launcher\/(actions|paletteView|parseQuery|paletteRows|paletteEngine)'/m);
  });
});
