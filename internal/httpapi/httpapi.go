package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"time"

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

// HeaderTenantID adalah header pemilihan tenant (kosong = default).
const HeaderTenantID = "X-Tenant-Id"

type tenantCtxKey struct{}

type tenantCtx struct {
	slug  string
	store *store.Store
}

func tenantPath(p string) string {
	if p == "/api/v1" {
		return "/"
	}
	if strings.HasPrefix(p, "/api/v1/") {
		return strings.TrimPrefix(p, "/api/v1")
	}
	return p
}

func tenantExempt(p string) bool {
	p = tenantPath(p)
	switch p {
	case "/", "/healthz", "/readyz", "/metrics":
		return true
	}
	return strings.HasPrefix(p, "/static/")
}

func tenantProbeExempt(p string) bool {
	p = tenantPath(p)
	return p == "/healthz" || p == "/readyz" || p == "/metrics"
}

// resolveTenantSlug: header X-Tenant-Id -> query ?tenant= (khusus /api/events)
// -> subdomain r.Host bila BaseDomain diset -> "default".
func (srv *Server) resolveTenantSlug(r *http.Request) string {
	if slug := strings.TrimSpace(strings.ToLower(r.Header.Get(HeaderTenantID))); slug != "" {
		return slug
	}
	if tenantPath(r.URL.Path) == "/api/events" {
		if slug := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("tenant"))); slug != "" {
			return slug
		}
	}
	if srv.baseDomain != "" {
		host := strings.TrimSpace(r.Host)
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		host = strings.TrimSuffix(strings.ToLower(host), ".")
		suffix := "." + srv.baseDomain
		if strings.HasSuffix(host, suffix) {
			if sub := strings.TrimSuffix(host, suffix); sub != "" {
				return sub
			}
		}
	}
	return "default"
}

func (srv *Server) tenantGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		slug := srv.resolveTenantSlug(r)
		var st *store.Store
		if srv.registry == nil {
			st = srv.store
		} else {
			var found bool
			st, found = srv.registry.StoreFor(slug)
			if !found && !tenantExempt(r.URL.Path) {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant tidak ditemukan"})
				return
			}
			meta, err := srv.registry.Meta(slug)
			if err != nil && !errors.Is(err, store.ErrNotFound) {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca status tenant"})
				return
			}
			if err == nil && meta.Status == store.TenantSuspended && !tenantProbeExempt(r.URL.Path) {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "workspace sedang dinonaktifkan", "code": "tenant_suspended"})
				return
			}
		}
		ctx := context.WithValue(r.Context(), tenantCtxKey{}, tenantCtx{slug: slug, store: st})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (srv *Server) tenantSlug(r *http.Request) string {
	if tc, ok := r.Context().Value(tenantCtxKey{}).(tenantCtx); ok && tc.slug != "" {
		return tc.slug
	}
	return srv.resolveTenantSlug(r)
}

// storeFor mengembalikan store sesuai tenant pada request.
// Slug tak dikenal -> tenant default (found=false; caller boleh menolak).
func (srv *Server) storeFor(r *http.Request) *store.Store {
	if tc, ok := r.Context().Value(tenantCtxKey{}).(tenantCtx); ok && tc.store != nil {
		return tc.store
	}
	if srv.registry == nil {
		return srv.store
	}
	st, _ := srv.registry.StoreFor(srv.resolveTenantSlug(r))
	return st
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

// csrfGuard mewajibkan header X-CSRF-Token yang cocok dengan sesi untuk semua
// request mutasi (non-GET) kecuali /api/login. Request tanpa sesi valid
// diteruskan agar handler mengembalikan 401 seperti biasa.
func (srv *Server) csrfGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == "/api/login" || strings.HasPrefix(r.URL.Path, "/api/v1/api/login") {
			next.ServeHTTP(w, r)
			return
		}
		c, err := r.Cookie("session")
		if err != nil || c.Value == "" {
			next.ServeHTTP(w, r)
			return
		}
		valid, ok, verr := srv.storeFor(r).VerifyCSRF(c.Value, r.Header.Get("X-CSRF-Token"))
		if verr != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal memverifikasi sesi"})
			return
		}
		if !valid {
			next.ServeHTTP(w, r)
			return
		}
		if !ok {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "CSRF token tidak valid"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (srv *Server) handleIndex(w http.ResponseWriter, r *http.Request) {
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

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func publicProfile(u store.User) map[string]string {
	return map[string]string{"username": u.Username, "name": u.Name, "role": u.Role}
}

func (srv *Server) currentUser(r *http.Request) (store.User, bool) {
	c, err := r.Cookie("session")
	if err != nil {
		return store.User{}, false
	}
	return srv.storeFor(r).UserByToken(c.Value)
}

// requirePermission memastikan request sudah login dan perannya memiliki izin.
// Mengembalikan false bila sudah menulis respons error.
func (srv *Server) requirePermission(w http.ResponseWriter, r *http.Request, perm string) (store.User, bool) {
	u, ok := srv.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return store.User{}, false
	}
	allowed, err := srv.storeFor(r).HasPermission(u.Role, perm)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal memeriksa izin"})
		return store.User{}, false
	}
	if !allowed {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "tidak memiliki izin untuk aksi ini (" + perm + ")"})
		return store.User{}, false
	}
	return u, true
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
