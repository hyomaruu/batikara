package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"batikara/internal/frontendv2"
	"batikara/internal/store"
)

// Server adalah handler HTTP aplikasi dengan dependensi ke store.
// Multi-tenant: setiap request diarahkan ke store tenant-nya
// (header X-Tenant-Id; kosong = tenant default).
type Server struct {
	registry      *store.TenantRegistry
	store         *store.Store // tenant default (kompatibilitas)
	root          string       // direktori root modul (index.html, static/, data.json)
	baseDomain    string       // domain induk untuk resolusi tenant via subdomain
	logger        *slog.Logger
	metrics       *metrics
	tenantOnStart func(string, *store.Store)
	tenantOnStop  func(string)
}

// Option menyesuaikan Server opsional (digunakan dari main).
type Option func(*Server)

// WithLogger menetapkan logger terstruktur untuk access log.
func WithLogger(l *slog.Logger) Option {
	return func(s *Server) { s.logger = l }
}

// WithBaseDomain menetapkan domain induk untuk resolusi tenant via subdomain.
func WithBaseDomain(domain string) Option {
	return func(s *Server) {
		s.baseDomain = strings.Trim(strings.ToLower(strings.TrimSpace(domain)), ".")
	}
}

// WithTenantLifecycle mendaftarkan callback start/stop worker tenant tanpa
// membuat httpapi bergantung pada package worker.
func WithTenantLifecycle(onStart func(string, *store.Store), onStop func(string)) Option {
	return func(s *Server) {
		s.tenantOnStart = onStart
		s.tenantOnStop = onStop
	}
}

func (srv *Server) tenantStarted(slug string, st *store.Store) {
	if srv.tenantOnStart != nil && st != nil {
		srv.tenantOnStart(slug, st)
	}
}

func (srv *Server) tenantStopped(slug string) {
	if srv.tenantOnStop != nil {
		srv.tenantOnStop(slug)
	}
}

func New(s *store.Store, root string, opts ...Option) *Server {
	srv := &Server{store: s, root: root, metrics: newMetrics(), logger: slog.Default()}
	for _, o := range opts {
		o(srv)
	}
	return srv
}

// NewWithRegistry membangun Server yang mendukung multi-tenant (DB per tenant).
func NewWithRegistry(reg *store.TenantRegistry, root string, opts ...Option) *Server {
	def, _ := reg.StoreFor("default")
	srv := &Server{registry: reg, store: def, root: root, metrics: newMetrics(), logger: slog.Default()}
	for _, o := range opts {
		o(srv)
	}
	return srv
}

// Ready memeriksa kesiapan aplikasi (DB bisa diakses). Dipakai /readyz.
func (srv *Server) Ready(ctx context.Context) error {
	if srv.store == nil {
		return context.Canceled
	}
	return srv.store.Ping(ctx)
}

// Handler membangun mux routing aplikasi.
// Semua rute /api/* dan /healthz|readyz|metrics juga tersedia di bawah /api/v1/*
// (kecuali halaman index & static) agar klien lama tetap jalan.
func (srv *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	register := func(prefix string) {
		mux.HandleFunc(prefix+"/", srv.handleIndex)
		mux.Handle(prefix+"/static/", http.StripPrefix(prefix+"/static/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-cache")
			http.FileServer(http.Dir(filepath.Join(srv.root, "static"))).ServeHTTP(w, r)
		})))
		mux.HandleFunc(prefix+"/api/login", srv.handleLogin)
		mux.HandleFunc(prefix+"/api/csrf", srv.handleCSRF)
		mux.HandleFunc(prefix+"/api/me", srv.handleMeDispatch)
		mux.HandleFunc(prefix+"/api/me/password", srv.handleChangePassword)
		mux.HandleFunc(prefix+"/api/data", srv.handleData)
		mux.HandleFunc(prefix+"/api/logout", srv.handleLogout)
		mux.HandleFunc(prefix+"/api/activity", srv.handleActivity)
		mux.HandleFunc(prefix+"/api/products", srv.handleProductsDispatch)
		mux.HandleFunc(prefix+"/api/products/", srv.handleProductItem)
		mux.HandleFunc(prefix+"/api/orders", srv.handleOrdersDispatch)
		mux.HandleFunc(prefix+"/api/orders/", srv.handleOrderItem)
		mux.HandleFunc(prefix+"/api/reorder", srv.handleReorder)
		mux.HandleFunc(prefix+"/api/backup", srv.handleBackup)
		mux.HandleFunc(prefix+"/api/restore", srv.handleRestore)
		mux.HandleFunc(prefix+"/api/users", srv.handleUsersDispatch)
		mux.HandleFunc(prefix+"/api/users/", srv.handleDeleteUser)
		mux.HandleFunc(prefix+"/api/roles", srv.handleRolesDispatch)
		mux.HandleFunc(prefix+"/api/roles/", srv.handleRoleItem)
		mux.HandleFunc(prefix+"/api/jobs", srv.handleJobsDispatch)
		mux.HandleFunc(prefix+"/api/events", srv.handleStockEvents)
		mux.HandleFunc(prefix+"/api/locations", srv.handleLocationsDispatch)
		mux.HandleFunc(prefix+"/api/transfers", srv.handleTransfersDispatch)
		mux.HandleFunc(prefix+"/api/suppliers", srv.handleSuppliersDispatch)
		mux.HandleFunc(prefix+"/api/purchase-orders", srv.handlePurchaseOrdersDispatch)
		mux.HandleFunc(prefix+"/api/purchase-orders/", srv.handlePurchaseOrderItem)
		mux.HandleFunc(prefix+"/api/customers", srv.handleCustomersDispatch)
		mux.HandleFunc(prefix+"/api/receivables", srv.handleReceivablesDispatch)
		mux.HandleFunc(prefix+"/api/receivables/", srv.handleReceivableItem)
		mux.HandleFunc(prefix+"/api/returns", srv.handleReturnsDispatch)
		mux.HandleFunc(prefix+"/api/reports/profit-loss", srv.handleProfitLossDispatch)
		mux.HandleFunc(prefix+"/api/workspace", srv.handleWorkspace)
		mux.HandleFunc(prefix+"/api/tenants", srv.handleTenantsDispatch)
		mux.HandleFunc(prefix+"/api/tenants/", srv.handleTenantItem)
		mux.HandleFunc(prefix+"/healthz", srv.handleHealthz)
		mux.HandleFunc(prefix+"/readyz", srv.handleReadyz)
		mux.HandleFunc(prefix+"/metrics", srv.handleMetrics)
	}
	register("")
	register("/api/v1")
	// Rute akar "/" di luar prefix: handleIndex terdaftar dua kali ("" dan "/api/v1"),
	// keduanya menunjuk fungsi yang sama; mux Go 1.22+ menangani konflik dengan
	// memprioritaskan pola yang lebih spesifik.
	return srv.requestLogger(securityHeaders(srv.tenantGuard(srv.csrfGuard(mux))))
}

func (srv *Server) handleIndex(w http.ResponseWriter, r *http.Request) {
	// Frontend v2 (React) adalah default embed. Build tag frontendv1
	// memaksa shell v1; clone baru tanpa `npm run build` (dist hanya
	// placeholder) juga fallback ke v1 dari disk. Semua path di luar
	// /api/* diteruskan ke handler embed v2 (termasuk /assets/* dan SPA
	// fallback); rute /api/* selalu ke handler JSON.
	if frontendv2.Enabled() && frontendv2.HasBuild() {
		p := r.URL.Path
		if p == "/" || p == "/api/v1/" || (!strings.HasPrefix(p, "/api/") && !strings.HasPrefix(p, "/api/v1/api/")) {
			frontendv2.Handler().ServeHTTP(w, r)
			return
		}
	}
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, filepath.Join(srv.root, "index.html"))
}

// handleCSRF mengembalikan (dan menetapkan cookie) token CSRF sesi yang sedang login.
// Berguna untuk memulihkan sesi yang dibuat sebelum fitur CSRF aktif.
func (srv *Server) handleCSRF(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	c, err := r.Cookie("session")
	if err != nil || c.Value == "" {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	token, err := srv.storeFor(r).CSRFToken(c.Value)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca sesi"})
		return
	}
	if token == "" {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	maxAge := int(store.SessionTTL / time.Second)
	http.SetCookie(w, &http.Cookie{Name: "csrf_token", Value: token, Path: "/", HttpOnly: false, SameSite: http.SameSiteLaxMode, MaxAge: maxAge})
	writeJSON(w, http.StatusOK, map[string]string{"csrf_token": token})
}

// handleHealthz adalah probe liveness tanpa autentikasi (proses hidup).
func (srv *Server) handleHealthz(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// handleReadyz adalah probe kesiapan: 200 hanya bila database bisa diakses.
func (srv *Server) handleReadyz(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := srv.Ready(ctx); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "error": "database tidak siap"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
