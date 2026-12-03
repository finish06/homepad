// #127 — Mobile command launcher UX (specs/SPEC-mobile-launcher-ux.md).
// Two mobile-only gaps on a 390×844 viewport:
//   1. the launcher keyboard-hint footer (↑↓/⏎/Esc) is meaningless on touch
//      and eats ~42px — it must be `display:none` on phones (<640px).
//   2. the header search trigger (.launcher-trigger) and avatar (.user-avatar)
//      are 34px — below the 44×44px WCAG-2.5.5/HIG tap minimum on mobile.
//
// jsdom has no layout/media-query engine, so the real 390px behaviour is
// proven in a browser via CDP. Here we pin the SOURCE changes that drive it:
// the footer's responsive utility classes (AC1/AC2) and the mobile-scoped
// 44px min-size CSS rules (AC3/AC4). Named for the observed symptoms.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import CommandLauncher from './CommandLauncher';
import { LauncherProvider } from './launcher';
import type { Service } from '../api';


function svc(over: Partial<Service> = {}): Service {
  return {
    id: over.id ?? 's',
    slug: 'slug',
    name: 'Service',
    description: '',
    url: 'https://svc.example.com',
    icon: 'x',
    status: 'UP',
    favorite: false,
    iconLight: false,
    iconDark: false,
    categoryId: null,
    categoryName: null,
    ...over,
  };
}

function openLauncher() {
  render(
    <LauncherProvider>
      <CommandLauncher services={[svc()]} />
    </LauncherProvider>,
  );
  fireEvent.keyDown(document, { key: 'k', metaKey: true });
}

beforeEach(() => {
  // jsdom lacks scrollIntoView; the launcher calls it to keep selection in view.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('#127 AC1/AC2 — keyboard-hint footer is phone-hidden, desktop-visible', () => {
  it('marks the launcher footer hidden on mobile and flex at >=640px', () => {
    openLauncher();
    const footer = screen.getByTestId('launcher-footer');
    // `hidden` => display:none on phones; `sm:flex` restores it at >=640px.
    expect(footer).toHaveClass('hidden');
    expect(footer).toHaveClass('sm:flex');
  });
});

// SPEC-design-system-v2-migration R3 — the trigger and the account button are
// registry buttons sized 44×44 (`h-11` / `size-11`) at every width, so the old
// phone-only bump is gone; theme-base's coarse-pointer floor backs them up.
// The 44px boxes are measured in the browser (a11y-touch-v19, the capture's
// touch gate at 390 and 768).
describe('#127 AC3/AC4 — header tap targets reach 44px (R3: at every width)', () => {
  const trigger = readFileSync(resolve(process.cwd(), 'src/launcher/LauncherTrigger.tsx'), 'utf8');
  const account = readFileSync(resolve(process.cwd(), 'src/app/UserMenu.tsx'), 'utf8');

  it('the search trigger is a 44px-tall, at least 44px-wide registry button', () => {
    expect(trigger).toMatch(/<Button\s[\s\S]*?data-testid="launcher-trigger"/);
    expect(trigger).toMatch(/className="launcher-trigger h-11 min-w-\[44px\]/);
  });

  it('the account button is a 44×44 registry button the avatar sits in', () => {
    expect(account).toMatch(/<Button variant="ghost" size="icon" className="size-11 rounded-full p-0" \/>/);
    expect(account).toMatch(/<Avatar initials=\{userInitials\(user\)\}[^>]*decorative \/>/);
  });
});
