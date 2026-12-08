import {
  ChevronDownIcon as LucideChevronDown,
  EllipsisIcon,
  GripVerticalIcon,
  ImageOffIcon as LucideImageOff,
  PencilIcon as LucidePencil,
  PlusIcon as LucidePlus,
  StarIcon as LucideStar,
  Trash2Icon,
  XIcon,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';

// SPEC-edit-mode-controls D-6 — the one icon set for the grid's controls.
// Every icon here is a lucide-react icon (already a dependency: inline SVG, no
// font, no sprite, nothing the CSP blocks), drawn with one stroke and one size
// scale. Grid code imports from here, never from lucide-react, so the set has
// one look.
//
// An icon is decoration: the control around it carries the name. So each is
// aria-hidden and focusable="false" (old Edge and IE put a bare <svg> in the
// tab order), and draws in currentColor, following the control's colour in
// light and dark, at rest, hover, pressed and focus (AC-029, AC-031).

// AC-032 — 16px in the toolbar, menus and box header; 18px on a tile (the
// grip, pencil and star, the size the text glyphs drew at).
export const ICON_SIZE = { control: 16, tile: 18 } as const;
const STROKE = 2;
// Each icon below is made with a /* @__PURE__ */ call, so the bundler can
// drop one that no code uses.

export type IconProps = Omit<LucideProps, 'ref'>;

function make(Icon: LucideIcon, name: string) {
  function I({ size = ICON_SIZE.control, ...props }: IconProps) {
    return <Icon size={size} strokeWidth={STROKE} aria-hidden="true" focusable="false" {...props} />;
  }
  I.displayName = name;
  return I;
}

export const GripIcon = /* @__PURE__ */ make(GripVerticalIcon, 'GripIcon');
export const PencilIcon = /* @__PURE__ */ make(LucidePencil, 'PencilIcon');
export const ChevronDownIcon = /* @__PURE__ */ make(LucideChevronDown, 'ChevronDownIcon');
export const MoreIcon = /* @__PURE__ */ make(EllipsisIcon, 'MoreIcon');
export const ImageOffIcon = /* @__PURE__ */ make(LucideImageOff, 'ImageOffIcon');
export const TrashIcon = /* @__PURE__ */ make(Trash2Icon, 'TrashIcon');
export const CloseIcon = /* @__PURE__ */ make(XIcon, 'CloseIcon');
export const PlusIcon = /* @__PURE__ */ make(LucidePlus, 'PlusIcon');

// AC-030 — the star is one shape in both states: an outline when off, the
// same outline filled when on. Only the fill changes, so its box never does.
const Star = /* @__PURE__ */ make(LucideStar, 'Star');
export function StarIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return <Star fill={filled ? 'currentColor' : 'none'} data-filled={filled || undefined} {...props} />;
}
