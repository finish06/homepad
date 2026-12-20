package storage

import "encoding/json"

// SPEC-box-layout-fill §5.4 — a box's width is held twice: tiles_across (0 =
// Auto, 1–6; what 18.18.0 reads) and grid_width (the 12-column span 18.17.0
// reads). Every write sets both; every read checks they are in step.

// SpanOf is the span written beside a tiles-across value:
// 0 → 12, 1–2 → 3, 3 → 4, 4 → 6, 5–6 → 12.
func SpanOf(across int) int {
	switch {
	case across == 1 || across == 2:
		return 3
	case across == 3:
		return 4
	case across == 4:
		return 6
	default:
		return 12
	}
}

// AcrossOfSpan maps a span to tiles across: 3 → 2, 4 → 3, 6 → 4, 12 → 0.
// Each maps back to its own span through SpanOf. Anything else is Auto.
func AcrossOfSpan(span int) int {
	switch span {
	case 3:
		return 2
	case 4:
		return 3
	case 6:
		return 4
	default:
		return 0
	}
}

// ParseAcross reads a JSON tilesAcross: an integer 0–6 is ok; anything
// else (a fraction, a string, a bool, out of range) is not. The PATCH and the
// backup restore both use it, so they agree on what is valid.
//
// It decodes into an int, so the JSON token itself must be an integer: 3.0
// and 3e0 are refused like 2.5 (#944). (Decoding into a float64 first took
// any whole number however it was written.) A JSON null decodes to 0, as it
// always has; the PATCH treats null as "not given" before it gets here.
func ParseAcross(raw []byte) (int, bool) {
	var n int
	if err := json.Unmarshal(raw, &n); err != nil || n < 0 || n > 6 {
		return 0, false
	}
	return n, true
}

// EffectiveAcross is a box's value: tiles_across while grid_width is its
// span; otherwise an older version changed grid_width (or made the row), so
// grid_width wins. That makes a rollback to 18.17.0 lossless with one known
// gap: an 18.17.0 save of the span the row already has (Full on a 5-across
// box) can't be told from no change, so the box keeps its 18.18.0 value.
func EffectiveAcross(tilesAcross, gridWidth int) int {
	if gridWidth == SpanOf(tilesAcross) {
		return tilesAcross
	}
	return AcrossOfSpan(gridWidth)
}
