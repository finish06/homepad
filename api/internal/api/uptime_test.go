package api

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/gatus"
)

// AC-009 — a service with no gatus_key maps to an empty (non-nil) slice so the
// JSON wire form is "uptimeChecks": [] (never null), and the frontend renders no
// sparkline.
func TestUptimeChecksForNoKeyIsEmptyNotNil(t *testing.T) {
	snap := gatus.Snapshot{Statuses: map[string]gatus.EndpointStatus{}}

	got := uptimeChecksFor(snap, "")
	require.NotNil(t, got, "no gatus_key must yield [] (non-nil) so JSON is [] not null")
	assert.Len(t, got, 0)
}

// AC-006/009 — a gatus_key with no snapshot entry (Gatus unreachable / no data)
// also maps to [].
func TestUptimeChecksForMissingSnapshotEntryIsEmpty(t *testing.T) {
	snap := gatus.Snapshot{Statuses: map[string]gatus.EndpointStatus{}}

	got := uptimeChecksFor(snap, "core_gitea")
	require.NotNil(t, got)
	assert.Len(t, got, 0)
}

// AC-002/003/010 — a populated snapshot maps each CheckResult to a view that
// preserves success and timestamp, oldest-first.
func TestUptimeChecksForPopulatedPreservesOrderSuccessAndTimestamp(t *testing.T) {
	base := time.Date(2026, 6, 14, 8, 0, 0, 0, time.UTC)
	snap := gatus.Snapshot{Statuses: map[string]gatus.EndpointStatus{
		"core_gitea": {Key: "core_gitea", Results: []gatus.CheckResult{
			{Success: true, Timestamp: base},
			{Success: false, Timestamp: base.Add(time.Minute)},
			{Success: true, Timestamp: base.Add(2 * time.Minute)},
		}},
	}}

	got := uptimeChecksFor(snap, "core_gitea")
	require.Len(t, got, 3)

	wantSuccess := []bool{true, false, true}
	for i, c := range got {
		assert.Equal(t, wantSuccess[i], c.Success, "check %d success", i)
		assert.True(t, c.Timestamp.Equal(base.Add(time.Duration(i)*time.Minute)),
			"check %d timestamp preserved", i)
	}
}

// SPEC-tile-status-history §5.2 — durationMs is never 0: a check faster than
// 1 ms reads as 1 ms (Milliseconds() would truncate it to 0, which the
// contract reserves for "omitted"), and so does the latest response time.
func TestDurationUnderOneMillisecondIsOneNotZero(t *testing.T) {
	base := time.Date(2026, 12, 5, 13, 0, 0, 0, time.UTC)
	snap := gatus.Snapshot{Statuses: map[string]gatus.EndpointStatus{
		"core_gitea": {Key: "core_gitea", Results: []gatus.CheckResult{
			{Success: true, Timestamp: base, Duration: 400 * time.Microsecond},
			{Success: true, Timestamp: base.Add(time.Minute), Duration: 1500 * time.Microsecond},
			{Success: true, Timestamp: base.Add(2 * time.Minute), Duration: 900 * time.Microsecond},
		}},
	}}
	got := uptimeChecksFor(snap, "core_gitea")
	require.Len(t, got, 3)
	require.NotNil(t, got[0].DurationMs)
	assert.EqualValues(t, 1, *got[0].DurationMs, "400µs is reported as 1 ms, never 0")
	assert.EqualValues(t, 1, *got[1].DurationMs, "whole ms, as before")
	rt := responseTimeMsFor(snap, "core_gitea")
	require.NotNil(t, rt)
	assert.EqualValues(t, 1, *rt, "the latest response time is never 0 either")
}
