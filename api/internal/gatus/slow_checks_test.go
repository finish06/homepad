package gatus_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/gatus"
)

// SPEC-tile-status-history AC-037, §5.2 — each check carries its own slow
// mark, worked out in FetchAll with the same rule and threshold as the status:
// the check passed and took strictly longer than the threshold; a threshold of
// 0 turns it off; a check with no duration is never slow.

func TestFetchAllMarksSlowPasses(t *testing.T) {
	ts := func(i int) time.Time { return time.Date(2026, 12, 5, 13, i, 0, 0, time.UTC) }
	results := []map[string]any{
		{"success": true, "timestamp": ts(0), "duration": int64(41 * time.Millisecond)},
		{"success": true, "timestamp": ts(1), "duration": int64(time.Second)},             // exactly at: not slow
		{"success": true, "timestamp": ts(2), "duration": int64(1001 * time.Millisecond)}, // over: slow
		{"success": false, "timestamp": ts(3), "duration": int64(5 * time.Second)},        // a failure is never slow
		{"success": true, "timestamp": ts(4)},                                             // no duration: not slow
		{"success": true, "timestamp": ts(5), "duration": int64(1930 * time.Millisecond)},
	}
	srv := gatusStub(t, results)
	defer srv.Close()

	c := gatus.NewClient(srv.URL)
	c.SetDegradedAfter(time.Second)
	statuses, err := c.FetchAll(context.Background())
	require.NoError(t, err)
	require.Len(t, statuses, 1)
	got := make([]bool, 0, len(statuses[0].Results))
	for _, r := range statuses[0].Results {
		got = append(got, r.Slow)
	}
	assert.Equal(t, []bool{false, false, true, false, false, true}, got)
	// The last check is slow, so the status is too: the two can't disagree.
	assert.Equal(t, gatus.StatusDegraded, statuses[0].Status)
}

func TestFetchAllSlowOffWhenThresholdZero(t *testing.T) {
	srv := gatusStub(t, []map[string]any{
		{"success": true, "timestamp": time.Date(2026, 12, 5, 13, 0, 0, 0, time.UTC), "duration": int64(9 * time.Second)},
	})
	defer srv.Close()

	c := gatus.NewClient(srv.URL)
	c.SetDegradedAfter(0)
	statuses, err := c.FetchAll(context.Background())
	require.NoError(t, err)
	require.Len(t, statuses[0].Results, 1)
	assert.False(t, statuses[0].Results[0].Slow, "threshold 0 turns the slow mark off")
	assert.Equal(t, gatus.StatusUp, statuses[0].Status)
}
