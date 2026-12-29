package worker

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"web-json-login/internal/store"
)

// Worker memproses job async dari tabel jobs (DB queue).
// Dirancang aman untuk context cancellation: setiap iterasi memeriksa ctx.
type Worker struct {
	store  *store.Store
	logger *slog.Logger
	poll   time.Duration
	jobs   map[string]func(ctx context.Context, j store.Job) (store.Result, error)
}

// New membuat worker dengan handler bawaan untuk ketiga tipe job.
func New(s *store.Store, logger *slog.Logger, poll time.Duration) *Worker {
	if poll <= 0 {
		poll = 2 * time.Second
	}
	w := &Worker{store: s, logger: logger, poll: poll, jobs: map[string]func(ctx context.Context, j store.Job) (store.Result, error){}}
	w.jobs[store.JobReportDaily] = w.handleDailyReport
	w.jobs[store.JobStockLow] = w.handleStockLow
	w.jobs[store.JobReportRecap] = w.handleRecap
	return w
}

// Run memblok sampai ctx dibatalkan (graceful shutdown dipanggil pemanggil).
func (w *Worker) Run(ctx context.Context) {
	log := w.logger
	if log == nil {
		log = slog.Default()
	}
	if err := w.store.RequeueStale(ctx); err != nil {
		log.Warn("worker: gagal requeue job tertinggal", slog.Any("error", err))
	}
	log.Info("worker mulai", slog.Duration("poll", w.poll))
	ticker := time.NewTicker(w.poll)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			log.Info("worker berhenti", slog.Any("error", ctx.Err()))
			return
		case <-ticker.C:
			w.processOnce(ctx)
		}
	}
}

func (w *Worker) processOnce(ctx context.Context) {
	log := w.logger
	if log == nil {
		log = slog.Default()
	}
	job, found, err := w.store.ClaimNextJob(ctx)
	if err != nil {
		if ctx.Err() != nil {
			return
		}
		log.Warn("worker: gagal claim job", slog.Any("error", err))
		return
	}
	if !found {
		return
	}
	handler, ok := w.jobs[job.Type]
	if !ok {
		_ = w.store.FailJob(ctx, job.ID, fmt.Errorf("handler tidak terdaftar: %s", job.Type))
		return
	}
	res, err := handler(ctx, job)
	if err != nil {
		log.Warn("worker: job gagal", slog.Int64("job_id", job.ID), slog.String("type", job.Type), slog.Any("error", err))
		_ = w.store.FailJob(ctx, job.ID, err)
		return
	}
	raw, _ := json.Marshal(res)
	if err := w.store.CompleteJob(ctx, job.ID, string(raw)); err != nil {
		log.Warn("worker: gagal menyelesaikan job", slog.Int64("job_id", job.ID), slog.Any("error", err))
		return
	}
	log.Info("worker: job selesai", slog.Int64("job_id", job.ID), slog.String("type", job.Type))
	// Audit persisten untuk jejak job (bukan bagian transaksi job).
	w.store.RecordActivity("system", "job.done", fmt.Sprintf("%s #%d: %s", job.Type, job.ID, res.Detail))
}

func (w *Worker) handleDailyReport(ctx context.Context, j store.Job) (store.Result, error) {
	orders, err := w.store.Orders()
	if err != nil {
		return store.Result{}, err
	}
	pending, paid, cancelled, revenue := 0, 0, 0, 0
	for _, o := range orders {
		switch o.Status {
		case store.OrderPending:
			pending++
		case store.OrderPaid:
			paid++
			revenue += o.Total
		case store.OrderCancelled:
			cancelled++
		}
	}
	detail := fmt.Sprintf("laporan harian: pending=%d paid=%d cancelled=%d revenue=%d", pending, paid, cancelled, revenue)
	return store.Result{Detail: detail, Count: len(orders)}, nil
}

func (w *Worker) handleStockLow(ctx context.Context, j store.Job) (store.Result, error) {
	report, err := w.store.ReorderSuggestions()
	if err != nil {
		return store.Result{}, err
	}
	detail := fmt.Sprintf("stok menipis: %d produk (estimasi restok Rp%d)", report.TotalItems, report.EstimatedCost)
	return store.Result{Detail: detail, Count: report.TotalItems}, nil
}

func (w *Worker) handleRecap(ctx context.Context, j store.Job) (store.Result, error) {
	products, err := w.store.Products()
	if err != nil {
		return store.Result{}, err
	}
	movements, err := w.store.Movements(0)
	if err != nil {
		return store.Result{}, err
	}
	orders, err := w.store.Orders()
	if err != nil {
		return store.Result{}, err
	}
	totalStock := 0
	for _, p := range products {
		totalStock += p.Stock
	}
	detail := fmt.Sprintf("rekap: %d produk, stok %d, %d mutasi, %d pesanan", len(products), totalStock, len(movements), len(orders))
	return store.Result{Detail: detail, Count: len(products)}, nil
}
