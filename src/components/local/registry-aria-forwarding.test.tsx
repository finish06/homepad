import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// #955 item 2 — two notes depend on the registry dropdown parts passing
// `aria-describedby` through to the DOM: the member's shared-catalog note on
// the edit menu's Arrange apps (a DropdownMenuCheckboxItem, GearMenu) and the
// "Showing N here" line on a box menu's Tiles across group (a
// DropdownMenuGroup, BoxMenu). Nothing in homepad sets the attribute after
// the fact, so a registry update whose part stops spreading its props would
// drop both descriptions without a sound. This pins it on the parts
// themselves, apart from the menus that use them.
afterEach(cleanup);

function Menu() {
  return (
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger>Open</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup data-testid="group" aria-describedby="group-note">
          <DropdownMenuLabel>Tiles across</DropdownMenuLabel>
          <p id="group-note">Showing 3 here to fit the space.</p>
          <DropdownMenuRadioGroup value="1">
            <DropdownMenuRadioItem value="1" aria-describedby="radio-note">
              1 tile
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <p id="radio-note">Radio note.</p>
        </DropdownMenuGroup>
        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem checked={false} aria-describedby="check-note">
            Arrange apps
          </DropdownMenuCheckboxItem>
          <p id="check-note">These tiles and categories are the shared homelab catalog.</p>
          <DropdownMenuItem aria-describedby="item-note">Add apps</DropdownMenuItem>
          <p id="item-note">Item note.</p>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

describe('the registry dropdown parts forward aria-describedby to the DOM (#955)', () => {
  it('DropdownMenuCheckboxItem (the member note on Arrange apps)', async () => {
    render(<Menu />);
    const item = await screen.findByRole('menuitemcheckbox', { name: 'Arrange apps' });
    expect(item).toHaveAttribute('aria-describedby', 'check-note');
    expect(item).toHaveAccessibleDescription('These tiles and categories are the shared homelab catalog.');
  });

  it('DropdownMenuGroup (the box menu\'s "Showing N here" line)', async () => {
    render(<Menu />);
    const group = await screen.findByTestId('group');
    expect(group).toHaveAttribute('aria-describedby', 'group-note');
    expect(group).toHaveAccessibleDescription('Showing 3 here to fit the space.');
  });

  it('DropdownMenuItem and DropdownMenuRadioItem too', async () => {
    render(<Menu />);
    expect(await screen.findByRole('menuitem', { name: 'Add apps' })).toHaveAccessibleDescription('Item note.');
    expect(screen.getByRole('menuitemradio', { name: '1 tile' })).toHaveAccessibleDescription('Radio note.');
  });
});
