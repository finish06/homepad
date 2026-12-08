import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import {
  ChevronDownIcon,
  CloseIcon,
  GripIcon,
  ICON_SIZE,
  ImageOffIcon,
  MoreIcon,
  PencilIcon,
  PlusIcon,
  StarIcon,
  TrashIcon,
} from './icons';

// SPEC-edit-mode-controls D-6, AC-028..AC-032 — the one icon set.

const ALL = { GripIcon, PencilIcon, ChevronDownIcon, MoreIcon, ImageOffIcon, TrashIcon, CloseIcon, PlusIcon, StarIcon };

describe('icons — one local set on lucide-react (D-6)', () => {
  for (const [name, Icon] of Object.entries(ALL)) {
    it(`${name} is an inline SVG, hidden, not focusable, in currentColor (AC-028, AC-029, AC-031)`, () => {
      const { container } = render(<Icon />);
      const svg = container.querySelector('svg')!;
      expect(svg).not.toBeNull();
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.getAttribute('stroke-width')).toBe('2');
      // No <style> injected and no external reference (AC-028).
      expect(container.querySelector('style, use, image')).toBeNull();
    });
  }

  it('controls draw at 16px by default, tiles at 18px (AC-032)', () => {
    expect(ICON_SIZE).toEqual({ control: 16, tile: 18 });
    const { container } = render(
      <>
        <MoreIcon />
        <PencilIcon size={ICON_SIZE.tile} />
      </>,
    );
    const [a, b] = container.querySelectorAll('svg');
    expect(a.getAttribute('width')).toBe('16');
    expect(a.getAttribute('height')).toBe('16');
    expect(b.getAttribute('width')).toBe('18');
  });

  it('the star is an outline when off and the same outline filled when on, same box (AC-030)', () => {
    const { container } = render(
      <>
        <StarIcon size={18} />
        <StarIcon size={18} filled />
      </>,
    );
    const [off, on] = container.querySelectorAll('svg');
    expect(off.getAttribute('fill')).toBe('none');
    expect(on.getAttribute('fill')).toBe('currentColor');
    expect(on.getAttribute('data-filled')).toBe('true');
    expect(off.getAttribute('width')).toBe(on.getAttribute('width'));
    expect(off.querySelector('path')!.getAttribute('d')).toBe(on.querySelector('path')!.getAttribute('d'));
  });

  it('passes a className through for the control to size or place it', () => {
    const { container } = render(<GripIcon className="x-test" />);
    expect(container.querySelector('svg')!.classList.contains('x-test')).toBe(true);
  });
});
