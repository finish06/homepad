import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { deepActiveElement, shouldReturnFocus, useMenuCloseFocus } from './menu-focus';

// #897 / #898: a closing menu sends focus back to its trigger only while it
// still owns focus, never out of another popup or off another trigger.
describe('menu close focus', () => {
  afterEach(() => {
    cleanup();
    (document.activeElement as HTMLElement | null)?.blur?.();
    document.body.innerHTML = '';
  });

  function popup(state: 'data-open' | 'data-closed' | 'data-ending-style', role = 'menu') {
    const menu = document.createElement('div');
    menu.setAttribute('role', role);
    menu.setAttribute(state, '');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(menu);
    return { menu, item };
  }
  function trigger() {
    const b = document.createElement('button');
    b.setAttribute('aria-haspopup', 'menu');
    document.body.append(b);
    return b;
  }

  it('returns focus when nothing has it (its popup was removed under it)', () => {
    const own = trigger();
    expect(shouldReturnFocus(null, null, own)).toBe(true);
    expect(shouldReturnFocus(document.body, null, own)).toBe(true);
  });

  it('returns focus from inside its own closing popup, or from its own trigger', () => {
    const own = popup('data-ending-style');
    const t = trigger();
    expect(shouldReturnFocus(own.item, own.menu, t)).toBe(true);
    expect(shouldReturnFocus(t, own.menu, t)).toBe(true);
  });

  it('never takes focus from another menu, open or closing, or from another trigger', () => {
    const own = popup('data-closed');
    const t = trigger();
    const closing = popup('data-ending-style');
    expect(shouldReturnFocus(closing.item, own.menu, t)).toBe(false);
    expect(shouldReturnFocus(trigger(), own.menu, t)).toBe(false);
    const opened = popup('data-open');
    expect(shouldReturnFocus(opened.item, own.menu, t)).toBe(false);
  });

  it('does nothing while another popup is open, even with focus still in its own (iPadOS taps)', () => {
    for (const role of ['menu', 'listbox', 'dialog']) {
      const own = popup('data-ending-style');
      const other = popup('data-open', role);
      expect(shouldReturnFocus(own.item, own.menu, null), role).toBe(false);
      expect(shouldReturnFocus(document.body, own.menu, null), role).toBe(false);
      own.menu.remove();
      other.menu.remove();
    }
  });

  it('an open dialog that holds the menu (the Admin Panel) is not "another popup"', () => {
    const panel = popup('data-open', 'dialog');
    const t = trigger();
    panel.menu.append(t);
    const own = popup('data-ending-style');
    expect(shouldReturnFocus(own.item, own.menu, t)).toBe(true);
  });

  // #899 — a backdrop is role="presentation" and data-open too, but it is
  // the page dimmed behind a popup, not a popup. Known by name, not shape.
  function backdrop(attr: [string, string]) {
    const b = document.createElement('div');
    b.setAttribute('role', 'presentation');
    b.setAttribute('data-open', '');
    b.setAttribute(...attr);
    document.body.append(b);
    return b;
  }

  it('a backdrop alone is not "another popup", whichever kind (#899)', () => {
    for (const attr of [
      ['data-slot', 'dialog-overlay'],
      ['data-slot', 'sheet-overlay'],
      ['data-slot', 'alert-dialog-overlay'],
      ['data-slot', 'status-popover-backdrop'],
    ] as [string, string][]) {
      const b = backdrop(attr);
      const own = popup('data-ending-style');
      const t = trigger();
      expect(shouldReturnFocus(own.item, own.menu, t), attr.join('=')).toBe(true);
      expect(shouldReturnFocus(document.body, own.menu, t), attr.join('=')).toBe(true);
      b.remove();
      own.menu.remove();
      t.remove();
    }
  });

  it('a dialog beside its backdrop still counts unless it holds the menu (#899)', () => {
    backdrop(['data-slot', 'dialog-overlay']);
    const dialog = popup('data-open', 'dialog');
    const own = popup('data-ending-style');
    const t = trigger();
    expect(shouldReturnFocus(own.item, own.menu, t)).toBe(false);
    dialog.menu.append(t);
    expect(shouldReturnFocus(own.item, own.menu, t)).toBe(true);
  });

  // Base UI marks every node outside a modal popup data-base-ui-inert
  // (markOthers): such a popup is still open, and still counts.
  it('an open popup that Base UI marked inert still counts (#898)', () => {
    const other = popup('data-open');
    other.menu.setAttribute('data-base-ui-inert', '');
    const own = popup('data-ending-style');
    expect(shouldReturnFocus(own.item, own.menu, null)).toBe(false);
  });

  it('an open presentation element that is not a named backdrop still counts, even empty (#898 race)', () => {
    for (const content of [false, true]) {
      const positioner = document.createElement('div');
      positioner.setAttribute('role', 'presentation');
      positioner.setAttribute('data-open', '');
      if (content) positioner.append(document.createElement('div'));
      document.body.append(positioner);
      const own = popup('data-ending-style');
      expect(shouldReturnFocus(own.item, own.menu, null), `content=${content}`).toBe(false);
      positioner.remove();
      own.menu.remove();
    }
  });

  it('reads focus through open shadow roots', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const inner = document.createElement('button');
    host.attachShadow({ mode: 'open' }).append(inner);
    inner.focus();
    expect(deepActiveElement()).toBe(inner);
  });

  it('the hook: Escape and a trigger press ask for it, an outside press never; the popup and trigger are recorded at close', () => {
    const { result } = renderHook(() => useMenuCloseFocus());
    const own = popup('data-ending-style');
    const t = trigger();
    result.current.contentProps.ref.current = own.menu;
    act(() => result.current.onOpenChange(false, { reason: 'escape-key' }));
    result.current.contentProps.ref.current = null; // React detaches it before Base UI asks
    expect(result.current.contentProps.finalFocus()).toBe(true);
    own.item.focus();
    expect(result.current.contentProps.finalFocus()).toBe(true);
    const other = popup('data-open');
    other.item.focus();
    expect(result.current.contentProps.finalFocus()).toBe(false);
    other.menu.remove();
    act(() => result.current.onOpenChange(false, { reason: 'outside-press' }));
    expect(result.current.contentProps.finalFocus()).toBe(false);
    t.focus();
    act(() => result.current.onOpenChange(false, { reason: 'trigger-press', trigger: t }));
    expect(result.current.contentProps.finalFocus()).toBe(true);
    const otherTrigger = trigger();
    otherTrigger.focus();
    expect(result.current.contentProps.finalFocus()).toBe(false);
  });

  it('returnAlso (Gear: leaving arranging) asks for it, still only while the menu owns focus', () => {
    let also = true;
    const { result } = renderHook(() => useMenuCloseFocus({ returnAlso: () => also }));
    act(() => result.current.onOpenChange(false, { reason: 'item-press' }));
    expect(result.current.contentProps.finalFocus()).toBe(true);
    const other = popup('data-open');
    other.item.focus();
    expect(result.current.contentProps.finalFocus()).toBe(false);
    other.menu.remove();
    also = false;
    expect(result.current.contentProps.finalFocus()).toBe(false);
  });
});
