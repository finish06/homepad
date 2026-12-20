package storage

import "testing"

// #944 — ParseAcross takes a JSON integer 0–6 and nothing else. A whole
// number written as a fraction or with an exponent is refused like 2.5.
func TestParseAcross(t *testing.T) {
	for _, c := range []struct {
		raw  string
		n    int
		want bool
	}{
		{"0", 0, true},
		{"3", 3, true},
		{"6", 6, true},
		{" 4 ", 4, true},
		{"-1", 0, false},
		{"7", 0, false},
		{"2.5", 0, false},
		{"3.0", 0, false},
		{"3e0", 0, false},
		{"-0.0", 0, false},
		{`"3"`, 0, false},
		{"true", 0, false},
		{"[]", 0, false},
	} {
		n, ok := ParseAcross([]byte(c.raw))
		if ok != c.want || (ok && n != c.n) {
			t.Errorf("ParseAcross(%s) = %d, %v; want %d, %v", c.raw, n, ok, c.n, c.want)
		}
	}
}
