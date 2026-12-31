package httpapi

import (
	"net/http"
	"strings"
)

// statusRecorder menangkap status HTTP dan ukuran respons untuk log/metrics.
type statusRecorder struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Write(p []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	n, err := r.ResponseWriter.Write(p)
	r.bytes += n
	return n, err
}

// Flush meneruskan flush ke writer asli agar SSE streaming bekerja melalui middleware.
func (r *statusRecorder) Flush() {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// Unwrap mengembalikan writer asli agar http.ResponseController bisa mengakses deadline/Flush.
func (r *statusRecorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}

// securityHeaders menetapkan header hardening untuk semua respons.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "same-origin")
		// style-src 'unsafe-inline' memang dibutuhkan transform/opacity inline dari motion;
		// script-src tetap 'self' ketat (tanpa inline script di produksi).
		h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'")
		next.ServeHTTP(w, r)
	})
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
