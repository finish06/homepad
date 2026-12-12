import type { ReactNode } from 'react';
import { PencilIcon } from '@/components/local/icons';

// v18 menu icons, shared by the account and edit (pencil) menus (one copy, #869
// review). 16px, aria-hidden: the item's text carries the meaning. A leading
// icon sits a step back (80%); the admin shield is the section's marker and
// stays full strength, as it was in v18.
function Icon({ children, strong = false }: { children: ReactNode; strong?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`size-4 shrink-0 ${strong ? '' : 'opacity-80'}`}
    >
      {children}
    </svg>
  );
}

export const PlusIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v8M8 12h8" />
  </Icon>
);

export const ShieldIcon = () => (
  <Icon strong>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
  </Icon>
);

// Rearrange: a four-arrow move glyph, signalling drag-to-reorder.
export const ArrangeIcon = () => (
  <Icon>
    <path d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4" />
  </Icon>
);

export const SlidersIcon = () => (
  <Icon>
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h10M18 18h2" />
    <circle cx="16" cy="6" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="16" cy="18" r="2" />
  </Icon>
);

export const GridIcon = () => (
  <Icon>
    <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
  </Icon>
);

export const LibraryIcon = () => (
  <Icon>
    <path d="M4 5h6v14H4zM10 7l5-1 4 14-5 1z" />
  </Icon>
);

export const PeopleIcon = () => (
  <Icon>
    <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18.5 14.5A6.5 6.5 0 0 1 21.5 20" />
  </Icon>
);

export const LogoutIcon = () => (
  <Icon>
    <path d="M15 12H4m0 0 3.5-3.5M4 12l3.5 3.5M14 5h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4" />
  </Icon>
);

// SPEC-header-menus-clarity D-1 — the edit menu's trigger glyph (20px): the
// lucide Pencil from the shared icon set, so it draws like the grid's pencils.
// Shared by the trigger and its loading placeholder so the slot looks the same
// before the menu's chunk lands. It replaced the gear: a gear means settings,
// and this menu edits the page.
// Sized by class, as the gear was: the registry Button shrinks any svg without
// a size-* class to 16px.
export const EditPencilIcon = () => <PencilIcon className="size-5" />;
