package worker

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"batikara/internal/store"
)

func newManagerTestStore(t *testing.T, name string) *store.Store {
	t.Helper()
	dir := filepath.Join(t.TempDir(), name)
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "data.json")
	seed := `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"a","hash":"h"}],"products":[],"movements":[]}`
	if err := os.WriteFile(path, []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := store.New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func waitAllJobsDone(t *testing.T, st *store.Store, want int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		jobs, err := st.Jobs(10)
		if err != nil {
			t.Fatal(err)
		}
		if len(jobs) == want {
			allDone := true
			for _, j := range jobs {
				if j.Status != store.JobDone {
					allDone = false
					break
				}
			}
			if allDone {
				return
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("job tidak selesai: %+v", jobs)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestManagerStartIdempotentStopPerTenant(t *testing.T) {
	parent, cancel := context.WithCancel(context.Background())
	defer cancel()
	mgr := NewManager(parent, nil, 10*time.Millisecond, 1)
	a := newManagerTestStore(t, "a")
	b := newManagerTestStore(t, "b")

	mgr.Start("a", a)
	mgr.Start("a", a)
	mgr.mu.Lock()
	n := len(mgr.cancels)
	_, hasA := mgr.cancels["a"]
	mgr.mu.Unlock()
	if n != 1 || !hasA {
		t.Fatalf("Start harus idempotent: cancels=%d hasA=%v", n, hasA)
	}

	mgr.Start("b", b)
	mgr.mu.Lock()
	n = len(mgr.cancels)
	_, hasB := mgr.cancels["b"]
	mgr.mu.Unlock()
	if n != 2 || !hasB {
		t.Fatalf("tenant b harus aktif: cancels=%d hasB=%v", n, hasB)
	}

	if _, err := a.EnqueueJob(context.Background(), store.JobStockLow, "{}", "admin"); err != nil {
		t.Fatal(err)
	}
	if _, err := b.EnqueueJob(context.Background(), store.JobStockLow, "{}", "admin"); err != nil {
		t.Fatal(err)
	}
	waitAllJobsDone(t, a, 1)
	waitAllJobsDone(t, b, 1)

	mgr.Stop("a")
	mgr.mu.Lock()
	n = len(mgr.cancels)
	_, hasA = mgr.cancels["a"]
	_, hasB = mgr.cancels["b"]
	mgr.mu.Unlock()
	if n != 1 || hasA || !hasB {
		t.Fatalf("Stop harus menghapus hanya tenant a: cancels=%d hasA=%v hasB=%v", n, hasA, hasB)
	}

	if _, err := a.EnqueueJob(context.Background(), store.JobStockLow, "{}", "admin"); err != nil {
		t.Fatal(err)
	}
	if _, err := b.EnqueueJob(context.Background(), store.JobStockLow, "{}", "admin"); err != nil {
		t.Fatal(err)
	}
	waitAllJobsDone(t, b, 2)

	jobsA, err := a.Jobs(10)
	if err != nil {
		t.Fatal(err)
	}
	doneA := 0
	for _, j := range jobsA {
		if j.Status == store.JobDone {
			doneA++
		}
	}
	if len(jobsA) != 2 || doneA != 1 {
		t.Fatalf("worker tenant a masih memproses setelah Stop: %+v", jobsA)
	}

	mgr.Stop("b")
	mgr.mu.Lock()
	n = len(mgr.cancels)
	mgr.mu.Unlock()
	if n != 0 {
		t.Fatalf("semua worker harus berhenti, cancels=%d", n)
	}
	cancel()
	mgr.Wait()
}

func TestManagerStopWaitsForGoroutines(t *testing.T) {
	mgr := NewManager(context.Background(), nil, 10*time.Millisecond, 3)
	st := newManagerTestStore(t, "stop")
	mgr.Start("stop", st)
	mgr.mu.Lock()
	tw := mgr.wgs["stop"]
	mgr.mu.Unlock()
	if tw == nil {
		t.Fatal("wg per tenant harus dibuat")
	}

	stopped := make(chan struct{})
	go func() {
		mgr.Stop("stop")
		close(stopped)
	}()
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("Stop tidak selesai")
	}
	done := make(chan struct{})
	go func() {
		tw.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("goroutine worker masih jalan setelah Stop return")
	}
	mgr.mu.Lock()
	n := len(mgr.cancels)
	_, has := mgr.wgs["stop"]
	mgr.mu.Unlock()
	if n != 0 || has {
		t.Fatalf("state setelah Stop: cancels=%d hasWG=%v", n, has)
	}
}

func TestManagerStartZeroCount(t *testing.T) {
	mgr := NewManager(context.Background(), nil, 10*time.Millisecond, 0)
	st := newManagerTestStore(t, "zero")
	mgr.Start("zero", st)
	mgr.mu.Lock()
	n := len(mgr.cancels)
	mgr.mu.Unlock()
	if n != 0 {
		t.Fatalf("count 0 tidak boleh mendaftarkan tenant: cancels=%d", n)
	}
}

func TestManagerWaitOnParentCancel(t *testing.T) {
	parent, cancel := context.WithCancel(context.Background())
	mgr := NewManager(parent, nil, 10*time.Millisecond, 2)
	st := newManagerTestStore(t, "wait")
	mgr.Start("wait", st)

	done := make(chan struct{})
	go func() {
		mgr.Wait()
		close(done)
	}()
	select {
	case <-done:
		t.Fatal("Wait selesai sebelum parent context dibatalkan")
	case <-time.After(50 * time.Millisecond):
	}

	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Wait tidak selesai setelah parent context dibatalkan")
	}
}
