package worker

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"web-json-login/internal/store"
)

func TestWorkerProcessesQueueAndStopsOnCancel(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "data.json")
	seed := `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"a","hash":"h"}],"products":[{"id":1,"sku":"S1","name":"Kain","category":"Kain","price":10,"cost":5,"stock":0,"min_stock":5,"version":1}],"movements":[]}`
	if err := os.WriteFile(path, []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := store.New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = st.Close() }()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	w := New(st, nil, 10*time.Millisecond)
	done := make(chan struct{})
	go func() {
		w.Run(ctx)
		close(done)
	}()

	if _, err := st.EnqueueJob(context.Background(), store.JobStockLow, "{}", "admin"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.EnqueueJob(context.Background(), store.JobReportDaily, "{}", "admin"); err != nil {
		t.Fatal(err)
	}

	deadline := time.Now().Add(10 * time.Second)
	for {
		jobs, err := st.Jobs(10)
		if err != nil {
			t.Fatal(err)
		}
		allDone := len(jobs) == 2
		for _, j := range jobs {
			if j.Status != store.JobDone {
				allDone = false
			}
		}
		if allDone {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("job tidak selesai: %+v", jobs)
		}
		time.Sleep(20 * time.Millisecond)
	}

	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("worker tidak berhenti setelah cancel")
	}
}
