// SPEC-design-system-v2-migration §3.1 (AC-D03, no movement) — a label that
// changes with state ("Save" → "Saving…") without resizing its control: every
// label it can show sits in the same grid cell, the others invisible and
// hidden from assistive tech, so the box is always the widest one.
//
// Each label is written once, keyed by state (#876 review: a shown label and
// a separate "widest" list could drift apart and resize the button).
export function Reserve<K extends string>({ labels, state }: { labels: Record<K, string>; state: K }) {
  const shown = labels[state];
  return (
    <span className="grid">
      <span className="col-start-1 row-start-1">{shown}</span>
      {(Object.keys(labels) as K[])
        .filter((k) => k !== state)
        .map((k) => (
          <span key={k} aria-hidden="true" className="invisible col-start-1 row-start-1">
            {labels[k]}
          </span>
        ))}
    </span>
  );
}
