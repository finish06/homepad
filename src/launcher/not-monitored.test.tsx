import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { statusDotClass } from '../alerts/alerts';
import CommandLauncher from './CommandLauncher';
import { LauncherProvider } from './launcher';
import type { Service } from '../api';

// specs/not-monitored-state.md — a service with no gatus_key resolves to the
// "NOT_MONITORED" status and must render an OUTLINED DASHED RING (not the solid
// gray UNKNOWN dot). jsdom can't paint, so these assert the class hooks; the
// visual distinction is confirmed browser-real in the gate.
//
// The Catalog-tile half of this spec's coverage moved with the layout: the live
// App Grid pip is covered by app-grid-status-dot.test.tsx (shape-not-colour,
// labels) and the real-Chromium gate (dashed hollow ring paint). What remains
// here are the OTHER live surfaces sharing the .status-dot system: the ⌘K
// launcher row, and the danger-glow CSS rules (also used by AlertHistoryPanel).

function svc(over: Partial<Service> = {}): Service {
  return {
    id: 's1',
    slug: 'proxmox',
    name: 'Proxmox',
    description: '',
    url: 'https://proxmox.example.com',
    icon: 'proxmox',
    status: 'UP',
    favorite: false,
    iconLight: false,
    iconDark: false,
    categoryId: null,
    categoryName: null,
    ...over,
  };
}

beforeEach(() => {
  // jsdom lacks scrollIntoView; the launcher calls it to keep selection in view.
  Element.prototype.scrollIntoView = vi.fn();
});

// SPEC-command-palette-actions D-7 — the launcher row's dashed ring went: a
// not-monitored app reads "?︎ Not monitored", the tile's words, in the muted
// text colour (neutral, never a failure colour). Was AC-005's dashed ring and
// an sr-only "status not_monitored".
describe('AC-005 — Command Launcher: a NOT_MONITORED row says "Not monitored"', () => {
  it('shows the symbol and the word in the row status slot, not a ring', () => {
    const catalog = [
      svc({ id: 'proxmox', name: 'Proxmox', status: 'NOT_MONITORED' }),
    ];
    render(
      <LauncherProvider>
        <CommandLauncher services={catalog} />
      </LauncherProvider>,
    );
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    const status = screen.getByTestId('launcher-result-status');
    expect(status).toHaveAttribute('data-status', 'NOT_MONITORED');
    expect(status).toHaveTextContent('?︎ Not monitored');
    expect(status.className).not.toContain('border-dashed');
    expect(screen.getByTestId('launcher-result')).toHaveAccessibleName('Proxmox, Uncategorized, Not monitored');
  });
});

// Board finding (release-board PAT): the §4 danger glow once painted on EVERY
// non-UP dot, including the NOT_MONITORED ring. "Not monitored" is an ABSENCE
// of monitoring, not a failure, so it must read neutral. SPEC-design-system-
// v2-migration R10 moved the launcher and alert-history dots onto v2 tokens
// (statusDotClass) and dropped the .status-dot glow rules: no state glows now,
// and NOT_MONITORED is the only hollow, dashed shape.
describe('board finding — NOT_MONITORED reads neutral (no fill, no glow)', () => {
  it('no state carries a glow or a danger colour except DOWN', () => {
    for (const status of ['UP', 'DOWN', 'DEGRADED', 'UNKNOWN', 'NOT_MONITORED'] as const) {
      const cls = statusDotClass(status);
      expect(cls, status).not.toMatch(/shadow/);
      expect(cls.includes('danger'), status).toBe(status === 'DOWN');
    }
  });

  it('NOT_MONITORED is a dashed rim with no fill', () => {
    expect(statusDotClass('NOT_MONITORED')).toMatch(/\bborder-dashed\b/);
    expect(statusDotClass('NOT_MONITORED')).toMatch(/\bbg-transparent\b/);
  });

  it('the .status-dot glow rules are gone from index.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).not.toMatch(/\.status-dot\b/);
  });
});

// #80 (Walt's 2026-06-19 live UI review): the dashed neutral-300 ring read as a
// faint ambiguous gray smudge. The words that replaced it (D-7) are
// --muted-foreground, the AA text grey of both themes on --popover.
describe('#80 — NOT_MONITORED reads legibly muted, not a faint grey', () => {
  it('Command Launcher row uses the muted text colour', () => {
    const catalog = [svc({ id: 'proxmox', name: 'Proxmox', status: 'NOT_MONITORED' })];
    render(
      <LauncherProvider>
        <CommandLauncher services={catalog} />
      </LauncherProvider>,
    );
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    const status = screen.getByTestId('launcher-result-status');
    expect(status.className).toContain('text-muted-foreground');
    expect(status.className).not.toMatch(/neutral-\d/);
  });
});
