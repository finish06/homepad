import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useMenuCloseFocus } from './menu-focus';

// #899 — the "another popup is open" check counted the dialog's own backdrop
// (role="presentation", data-open), so a menu inside a design-system dialog
// left focus nowhere on Escape. With the registry's real Dialog and menu.
function MenuInDialog() {
  const closeFocus = useMenuCloseFocus();
  return (
    <Dialog open>
      <DialogContent>
        <DialogTitle>Settings</DialogTitle>
        <DropdownMenu modal={false} onOpenChange={closeFocus.onOpenChange}>
          <DropdownMenuTrigger>Options</DropdownMenuTrigger>
          <DropdownMenuContent {...closeFocus.contentProps} data-testid="menu-in-dialog">
            <DropdownMenuItem>Rename</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </DialogContent>
    </Dialog>
  );
}

describe('a menu inside a dialog (#899)', () => {
  afterEach(cleanup);

  it('the dialog draws an open backdrop, the case this covers', async () => {
    render(<MenuInDialog />);
    await screen.findByRole('dialog');
    expect(document.querySelector('[role="presentation"][data-open]')).not.toBeNull();
  });

  it('Escape closes the menu and returns focus to its button', async () => {
    const u = userEvent.setup();
    render(<MenuInDialog />);
    const trigger = await screen.findByRole('button', { name: 'Options' });
    await u.click(trigger);
    await screen.findByRole('menuitem', { name: 'Rename' });
    await u.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('menu-in-dialog')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
