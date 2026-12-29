package httpapi

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"time"

	"web-json-login/internal/store"
)

// Server adalah handler HTTP aplikasi dengan dependensi ke store.
type Server struct {
	store *store.Store
	root  string // direktori root modul (index.html, static/, data.json)
}

func New(s *store.Store, root string) *Server {
	return &Server{store: s, root: root}
}

// Handler membangun mux routing aplikasi.
func (srv *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", srv.handleIndex)
	mux.Handle("/static/", http.StripPrefix("/static/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		http.FileServer(http.Dir(filepath.Join(srv.root, "static"))).ServeHTTP(w, r)
	})))
	mux.HandleFunc("/api/login", srv.handleLogin)
	mux.HandleFunc("/api/csrf", srv.handleCSRF)
	mux.HandleFunc("/api/me", srv.handleMeDispatch)
	mux.HandleFunc("/api/data", srv.handleData)
	mux.HandleFunc("/api/logout", srv.handleLogout)
	mux.HandleFunc("/api/activity", srv.handleActivity)
	mux.HandleFunc("/api/products", srv.handleProductsDispatch)
	mux.HandleFunc("/api/products/", srv.handleProductItem)
	mux.HandleFunc("/api/orders", srv.handleOrdersDispatch)
	mux.HandleFunc("/api/orders/", srv.handleOrderItem)
	mux.HandleFunc("/api/reorder", srv.handleReorder)
	mux.HandleFunc("/api/backup", srv.handleBackup)
	mux.HandleFunc("/api/restore", srv.handleRestore)
	mux.HandleFunc("/api/users", srv.handleUsersDispatch)
	mux.HandleFunc("/api/users/", srv.handleDeleteUser)
	mux.HandleFunc("/api/roles", srv.handleRolesDispatch)
	mux.HandleFunc("/api/roles/", srv.handleRoleItem)
	mux.HandleFunc("/healthz", srv.handleHealthz)
	return srv.csrfGuard(mux)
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
		if r.URL.Path == "/api/login" {
			next.ServeHTTP(w, r)
			return
		}
		c, err := r.Cookie("session")
		if err != nil || c.Value == "" {
			next.ServeHTTP(w, r)
			return
		}
		valid, ok, verr := srv.store.VerifyCSRF(c.Value, r.Header.Get("X-CSRF-Token"))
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
	token, err := srv.store.CSRFToken(c.Value)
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
	return srv.store.UserByToken(c.Value)
}

// requirePermission memastikan request sudah login dan perannya memiliki izin.
// Mengembalikan false bila sudah menulis respons error.
func (srv *Server) requirePermission(w http.ResponseWriter, r *http.Request, perm string) (store.User, bool) {
	u, ok := srv.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return store.User{}, false
	}
	allowed, err := srv.store.HasPermission(u.Role, perm)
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

// handleHealthz adalah probe liveness tanpa autentikasi.
func (srv *Server) handleHealthz(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
