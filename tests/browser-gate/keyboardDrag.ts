import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

// #747 — move a box one place with the keyboard and drop it: Space, an arrow
// key, Space. Used by the rearrange gate and the #718 folded-box test.
//
// dnd-kit's KeyboardSensor is not ready for arrow keys the moment the grab
// shows. It adds its keydown listener in a setTimeout after the pick-up, and
// it measures the drop targets in effects after the render that sets
// aria-pressed. An arrow that comes before both is lost: it is ignored, or it
// moves the box over its own place. With no CPU load, one arrow pressed as
// soon as aria-pressed was "true" left the box over its own place in 13 of
// 20 runs.
//
// The old recipe pressed two arrows with a 100 ms sleep after each and hoped
// the second one landed. Under a loaded runner both could be lost, the drop
// landed on the box's own place, and nothing moved (#747).
//
// So this waits on dnd-kit's own live region instead of the clock. After each
// arrow it waits for the grid's step announcement, "Move to position N of M."
// (SPEC-box-layout-fill §3.9: a step onto another box; over its own place it
// says "Position N of M.") and presses the arrow again only if that has not
// come. The drop then reads the target dnd-kit has already announced.
// `id` is kept for the callers; the announcement names positions, not ids.
export async function keyboardMoveBox(page: Page, grip: Locator, id: string, key: 'ArrowRight' | 'ArrowLeft' | 'ArrowDown' | 'ArrowUp' = 'ArrowRight') {
  await grip.focus();
  await page.keyboard.press('Space');
  await expect(grip).toHaveAttribute('aria-pressed', 'true');
  void id;
  const overAnother = page.getByRole('status').filter({ hasText: /^Move to position \d+ of \d+\.$/ });
  await expect(async () => {
    await page.keyboard.press(key);
    await expect(overAnother).toHaveCount(1, { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press('Space');
}
