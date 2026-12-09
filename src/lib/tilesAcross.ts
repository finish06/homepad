// SPEC-box-layout-fill §5.4 — a box's Tiles across setting (0 = Auto, 1–6)
// and the 12-column span 18.17.0 reads, kept in step. Shared by the API
// client (it sends both) and the grid (an 18.17.0 API sends only the span).
export function acrossOfSpan(span: number): number {
  return span === 3 ? 2 : span === 4 ? 3 : span === 6 ? 4 : 0;
}
export function spanOf(across: number): 3 | 4 | 6 | 12 {
  return across === 1 || across === 2 ? 3 : across === 3 ? 4 : across === 4 ? 6 : 12;
}
