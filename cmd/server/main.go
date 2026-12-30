package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"batikara/internal/config"
	"batikara/internal/httpapi"
	"batikara/internal/logging"
	"batikara/internal/store"
	"batikara/internal/worker"
)

// rootDir menemukan direktori root modul (tempat index.html/static berada)
// dengan menelusuri cwd dan maksimal dua level induknya,
// sehingga server bisa dijalankan dari root modul maupun cmd/server.
func rootDir() string {
	for _, cand := range []string{".", "..", filepath.Join("..", "..")} {
		if _, err := os.Stat(filepath.Join(cand, "index.html")); err == nil {
			abs, err := filepath.Abs(cand)
			if err == nil {
				return abs
			}
			return cand
		}
	}
	return "."
}

func main() {
	// Mode healthcheck untuk Docker HEALTHCHECK (distroless tanpa shell/curl):
	// GET http://localhost:$APP_PORT/healthz dan keluar 0 bila 200.
	for _, a := range os.Args[1:] {
		if a == "-healthcheck" {
			os.Exit(healthcheck())
		}
	}
	if err := run(); err != nil {
		slog.Error("fatal", slog.Any("error", err))
		os.Exit(1)
	}
}

// healthcheck memanggil /healthz lokal; mengembalikan 0 bila sehat.
func healthcheck() int {
	cfg, err := config.Load()
	if err != nil {
		return 1
	}
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get("http://127.0.0.1" + cfg.Addr() + "/healthz")
	if err != nil {
		return 1
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	logger := logging.Wrap(logging.New(cfg.LogLevel))

	root := cfg.RootDir
	if root == "" {
		root = rootDir()
	}
	dataDir := cfg.DataDir
	if dataDir == "." && cfg.RootDir == "" {
		// Kompatibilitas: tanpa APP_DATA_DIR, data berada di root modul.
		dataDir = root
	}
	reg, err := store.NewTenantRegistry(dataDir)
	if err != nil {
		return err
	}
	defer func() { _ = reg.Close() }()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	mgr := worker.NewManager(ctx, logger, cfg.WorkerPoll, cfg.WorkerCount)
	srv := httpapi.NewWithRegistry(reg, root,
		httpapi.WithLogger(logger),
		httpapi.WithBaseDomain(cfg.BaseDomain),
		httpapi.WithTenantLifecycle(mgr.Start, mgr.Stop),
	)
	httpSrv := &http.Server{
		Addr:              cfg.Addr(),
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       cfg.ReadTimeout,
		WriteTimeout:      cfg.WriteTimeout,
		IdleTimeout:       cfg.IdleTimeout,
	}

	if cfg.WorkerCount > 0 {
		metas, err := reg.ListMeta()
		if err != nil {
			return err
		}
		for _, meta := range metas {
			if meta.Status != store.TenantActive {
				continue
			}
			if tenantStore, ok := reg.StoreFor(meta.Slug); ok {
				mgr.Start(meta.Slug, tenantStore)
			}
		}
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("server jalan", slog.String("addr", cfg.Addr()), slog.String("data_dir", dataDir))
		errCh <- httpSrv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			cancel()
			mgr.Wait()
			return err
		}
		cancel()
		mgr.Wait()
		return nil
	case <-ctx.Done():
		// Graceful shutdown: beri waktu request berjalan selesai.
		logger.Info("shutdown dimulai")
		shCtx, shutCancel := context.WithTimeout(context.Background(), cfg.ShutdownWait)
		defer shutCancel()
		if err := httpSrv.Shutdown(shCtx); err != nil {
			logger.Error("shutdown HTTP gagal", slog.Any("error", err))
			return err
		}
		mgr.Wait()
		logger.Info("shutdown selesai")
		return nil
	}
}
