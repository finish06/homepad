// SPEC-command-palette-actions AC-036 — everything Ctrl-K gained in M14 (the
// query parser, groups, filters, the actions list and their rows), as ONE lazy
// chunk. CommandLauncher imports it on the palette's first open, or when the
// page is next idle; nothing in the entry chunk imports these modules at
// runtime (src/launcher/palette-lazy.test.tsx pins that).
export { buildGroups, buildView } from './paletteView';
export { fillValue } from './parseQuery';
export { actionLabel, actionScope, actionsFor } from './actions';
export { ChoiceRow, jumpToGroup, readPageBoxes } from './paletteRows';
