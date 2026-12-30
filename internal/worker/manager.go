package worker

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"batikara/internal/store"
)

// Manager menjalankan worker per tenant dan bisa dihentikan/dinyalakan dinamis.
type Manager struct {
	parent context.Context
	logger *slog.Logger
	poll   time.Duration
	count  int

	mu      sync.Mutex
	cancels map[string]context.CancelFunc
	wgs     map[string]*sync.WaitGroup
	wg      sync.WaitGroup
}

// NewManager membuat manager worker untuk tenant. poll <= 0 memakai default Worker.
func NewManager(parentCtx context.Context, logger *slog.Logger, poll time.Duration, count int) *Manager {
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &Manager{
		parent:  parentCtx,
		logger:  logger,
		poll:    poll,
		count:   count,
		cancels: make(map[string]context.CancelFunc),
		wgs:     make(map[string]*sync.WaitGroup),
	}
}

// Start menjalankan worker untuk satu tenant. No-op bila tenant sudah aktif.
func (m *Manager) Start(slug string, st *store.Store) {
	if slug == "" || st == nil || m.count <= 0 {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.cancels[slug]; ok {
		return
	}
	ctx, cancel := context.WithCancel(m.parent)
	m.cancels[slug] = cancel
	tw := &sync.WaitGroup{}
	m.wgs[slug] = tw
	for i := 0; i < m.count; i++ {
		tw.Add(1)
		m.wg.Add(1)
		go func(n int) {
			defer m.wg.Done()
			defer tw.Done()
			m.logger.Info("worker dimulai", slog.String("tenant", slug), slog.Int("worker", n))
			New(st, m.logger, m.poll).Run(ctx)
		}(i)
	}
}

// Stop membatalkan worker satu tenant, menunggu goroutine-nya selesai, lalu menghapus dari daftar aktif.
func (m *Manager) Stop(slug string) {
	m.mu.Lock()
	cancel, ok := m.cancels[slug]
	tw := m.wgs[slug]
	delete(m.cancels, slug)
	delete(m.wgs, slug)
	m.mu.Unlock()
	if ok {
		cancel()
	}
	if tw != nil {
		tw.Wait()
	}
}

// Wait menunggu semua goroutine worker selesai.
func (m *Manager) Wait() {
	m.wg.Wait()
}
