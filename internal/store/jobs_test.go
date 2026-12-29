package store

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func newJobStore(t *testing.T) (*Store, string) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "data.json")
	seed := `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"abc","hash":"` +
		legacyHash("abc", "admin123") +
		`"}],"products":[{"id":1,"sku":"SKU-001","name":"Kain A","category":"Kain","price":1000,"cost":500,"stock":3,"min_stock":2,"version":1}],"movements":[]}`
	if err := os.WriteFile(path, []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st, path
}

func TestJobsQueueLifecycle(t *testing.T) {
	st, _ := newJobStore(t)
	ctx := context.Background()

	if _, err := st.EnqueueJob(ctx, "tipe.ngawur", "{}", "admin"); err == nil {
		t.Fatal("tipe asing harus ditolak")
	}
	job, err := st.EnqueueJob(ctx, JobStockLow, `{"note":"uji"}`, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if job.Status != JobPending || job.Attempts != 0 || job.MaxAttempts != 3 {
		t.Fatalf("job baru salah: %+v", job)
	}
	p, err := st.PendingJobs()
	if err != nil || p != 1 {
		t.Fatalf("pending=%d err=%v", p, err)
	}

	claimed, found, err := st.ClaimNextJob(ctx)
	if err != nil || !found || claimed.ID != job.ID || claimed.Status != JobRunning {
		t.Fatalf("claim: found=%v claimed=%+v err=%v", found, claimed, err)
	}
	_, found, err = st.ClaimNextJob(ctx)
	if err != nil || found {
		t.Fatalf("antrean kosong harus found=false: found=%v err=%v", found, err)
	}
	if err := st.CompleteJob(ctx, job.ID, `{"detail":"ok","count":1}`); err != nil {
		t.Fatal(err)
	}
	done, found, err := st.JobByID(ctx, job.ID)
	if err != nil || !found || done.Status != JobDone || done.Result == "" {
		t.Fatalf("selesai: found=%v done=%+v err=%v", found, done, err)
	}
}

func TestJobsRetryAndStaleRequeue(t *testing.T) {
	st, _ := newJobStore(t)
	ctx := context.Background()

	job, err := st.EnqueueJob(ctx, JobReportDaily, "{}", "admin")
	if err != nil {
		t.Fatal(err)
	}
	claimed, _, err := st.ClaimNextJob(ctx)
	if err != nil || claimed.ID != job.ID {
		t.Fatalf("claim: %+v err=%v", claimed, err)
	}
	// jalan yang tertinggal (crash) dikembalikan worker saat start.
	if err := st.RequeueStale(ctx); err != nil {
		t.Fatal(err)
	}
	again, found, err := st.JobByID(ctx, job.ID)
	if err != nil || !found || again.Status != JobPending {
		t.Fatalf("requeue stale: %+v found=%v err=%v", again, found, err)
	}

	// Gagal dua kali masih bisa dicoba lagi.
	for i := 1; i <= 3; i++ {
		if _, _, err := st.ClaimNextJob(ctx); err != nil {
			t.Fatal(err)
		}
		if err := st.FailJob(ctx, job.ID, errors.New("meledak")); err != nil {
			t.Fatal(err)
		}
		cur, _, _ := st.JobByID(ctx, job.ID)
		if i < 3 && cur.Status != JobPending {
			t.Fatalf("gagal %d harus pending lagi: %+v", i, cur)
		}
		if i == 3 && cur.Status != JobFailed {
			t.Fatalf("gagal ke-3 harus failed: %+v", cur)
		}
		if !errors.Is(err, error(nil)) {
			_ = err
		}
	}
}

func TestConcurrentOrdersRaceStock(t *testing.T) {
	st, _ := newJobStore(t)

	const workers = 10
	var wg sync.WaitGroup
	var mu sync.Mutex
	succeeded, insufficient := 0, 0
	other := 0
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			_, err := st.CreateOrder(
				OrderInput{Customer: "Pembeli", Items: []OrderItemIn{{ProductID: 1, Qty: 1}}},
				"admin",
			)
			mu.Lock()
			switch {
			case err == nil:
				succeeded++
			case errors.Is(err, ErrInsufficientStock):
				insufficient++
			default:
				other++
			}
			mu.Unlock()
		}(i)
	}
	wg.Wait()

	if succeeded != 3 || insufficient != 7 || other != 0 {
		t.Fatalf("sukses=%d kurang=%d lain=%d (stok awal 3, qty 1 x%d)", succeeded, insufficient, other, workers)
	}
	products, err := st.Products()
	if err != nil {
		t.Fatal(err)
	}
	if len(products) != 1 || products[0].Stock != 0 {
		t.Fatalf("stok akhir harus 0 tanpa negatif/oversell: %+v", products)
	}
	movements, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(movements) != 3 {
		t.Fatalf("mutasi sukses harus 3: %d", len(movements))
	}
	// context batal: operasi harus berhenti dengan error context (bukan sukses diam-diam).
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := st.EnqueueJob(ctx, JobStockLow, "{}", "admin"); err == nil {
		t.Fatal("ctx batal harus mengembalikan error")
	}
	_ = time.Now
}
