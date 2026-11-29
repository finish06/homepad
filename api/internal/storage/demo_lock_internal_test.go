package storage

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/finish06/homepad/api/internal/dbguard"
)

// SPEC-demo-mode AC-004, AC-019 — the demo seed and the reset take the
// account lock, the one every account insert takes, so a sign-up can never
// become the first admin of a demo database.

const (
	lockTestEmail = "homepad@gethomepad.dev"
	lockTestHash  = "$2a$04$demo.lock.test.hash.not.a.real.password.hash.value.xx"
)

func lockTestStore(t *testing.T) (*Store, context.Context) {
	t.Helper()
	dsn := dbguard.RequireTestDatabase(t)
	ctx := context.Background()
	s, err := Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	wipe := func() {
		if _, err := s.pool.Exec(context.Background(), `TRUNCATE `+mustTables(t, s)+` RESTART IDENTITY CASCADE`); err != nil {
			t.Fatal(err)
		}
	}
	wipe()
	t.Cleanup(wipe)
	return s, ctx
}

func mustTables(t *testing.T, s *Store) string {
	t.Helper()
	list, err := demoTables(context.Background(), s.pool)
	if err != nil {
		t.Fatal(err)
	}
	return list
}

// waitForWaiters waits until n other backends of this database wait on a
// lock of the given kind ("advisory", "relation", or "" for any).
func waitForWaiters(t *testing.T, s *Store, kind string, n int) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		var got int
		if err := s.pool.QueryRow(context.Background(), `SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock'
			  AND ($1 = '' OR wait_event = $1)`, kind).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got >= n {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("never saw %d backends waiting on a %q lock", n, kind)
}

func countRows(t *testing.T, s *Store, sql string) int {
	t.Helper()
	var n int
	if err := s.pool.QueryRow(context.Background(), sql).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// A sign-up that holds the account lock when the seed starts: the seed
// waits for it, then sees the account and makes nothing.
func TestSeedDemo_WaitsForTheAccountLock(t *testing.T) {
	s, ctx := lockTestStore(t)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, int64(accountsLockKey)); err != nil {
		t.Fatal(err)
	}

	done := make(chan DemoSeed, 1)
	errc := make(chan error, 1)
	go func() {
		got, err := s.SeedDemoIfNoUsers(ctx, lockTestEmail, lockTestHash)
		done <- got
		errc <- err
	}()
	waitForWaiters(t, s, "advisory", 1)

	if _, err := insertUser(ctx, tx, "first@example.com", "x", "admin", ""); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-done:
		if err := <-errc; err != nil {
			t.Fatal(err)
		}
		if got != (DemoSeed{}) {
			t.Errorf("the seed ran over a real first account: %+v", got)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the seed never finished")
	}
	if n := countRows(t, s, `SELECT count(*) FROM users`); n != 1 {
		t.Errorf("%d users, want only the sign-up", n)
	}
}

// AC-019 — a sign-up racing the reset waits on the account lock while the
// reset wipes and seeds, then finds the demo account: it can't become the
// first admin.
func TestResetDemo_HoldsTheAccountLockAcrossWipeAndSeed(t *testing.T) {
	s, ctx := lockTestStore(t)
	if _, err := s.SeedDemoIfNoUsers(ctx, lockTestEmail, lockTestHash); err != nil {
		t.Fatal(err)
	}

	// A reader holds a table, so the reset stops at its TRUNCATE with the
	// account lock already taken.
	reader, err := s.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Rollback(ctx)
	if _, err := reader.Exec(ctx, `LOCK TABLE favorites IN ACCESS SHARE MODE`); err != nil {
		t.Fatal(err)
	}
	resetErr := make(chan error, 1)
	go func() {
		_, err := s.ResetDemo(ctx, lockTestEmail, lockTestHash)
		resetErr <- err
	}()
	waitForWaiters(t, s, "relation", 1)

	type reg struct {
		u     User
		first bool
		err   error
	}
	signup := make(chan reg, 1)
	go func() {
		u, first, err := s.RegisterUser(ctx, "visitor@example.com", "x", true, 0)
		signup <- reg{u, first, err}
	}()
	waitForWaiters(t, s, "advisory", 1)

	if err := reader.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-resetErr:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the reset never finished")
	}
	select {
	case r := <-signup:
		if r.err != nil {
			t.Fatal(r.err)
		}
		if r.first || r.u.Role != "user" {
			t.Errorf("the sign-up became the first admin: first=%v role=%s", r.first, r.u.Role)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the sign-up never finished")
	}
	if n := countRows(t, s, `SELECT count(*) FROM users WHERE role = 'admin'`); n != 1 {
		t.Errorf("%d admins, want only the demo account", n)
	}
}

// The reset takes the import lock before the account lock, the order a
// restore takes them in, so the two can't deadlock.
func TestResetDemo_WaitsForARestore(t *testing.T) {
	s, ctx := lockTestStore(t)
	if _, err := s.SeedDemoIfNoUsers(ctx, lockTestEmail, lockTestHash); err != nil {
		t.Fatal(err)
	}
	restoring := make(chan struct{})
	release := make(chan struct{})
	restoreErr := make(chan error, 1)
	go func() {
		restoreErr <- s.InTransferTx(ctx, 0, func(tx *TransferTx) error {
			close(restoring)
			<-release
			return nil
		})
	}()
	<-restoring
	resetErr := make(chan error, 1)
	go func() {
		_, err := s.ResetDemo(ctx, lockTestEmail, lockTestHash)
		resetErr <- err
	}()
	waitForWaiters(t, s, "advisory", 1)
	close(release)
	for name, c := range map[string]chan error{"restore": restoreErr, "reset": resetErr} {
		select {
		case err := <-c:
			if err != nil && !errors.Is(err, context.Canceled) {
				t.Fatalf("%s: %v", name, err)
			}
		case <-time.After(10 * time.Second):
			t.Fatalf("%s never finished", name)
		}
	}
}
