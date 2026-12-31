package httpapi

import (
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"net/http"
	"time"

	"batikara/internal/logging"
)

// HeaderCorrelationID adalah header correlation ID yang dipakai/dikembalikan server.
const HeaderCorrelationID = "X-Correlation-Id"

// newCorrelationID membuat ID korelasi acak 128-bit.
func newCorrelationID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return ""
	}
	return hex.EncodeToString(b)
}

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
		h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'")
		next.ServeHTTP(w, r)
	})
}

// requestLogger adalah middleware: correlation ID per request, structured
// access log (method/path/status/latency/bytes), dan pencatatan metrics.
func (srv *Server) requestLogger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		cid := r.Header.Get(HeaderCorrelationID)
		if cid == "" {
			cid = newCorrelationID()
		}
		w.Header().Set(HeaderCorrelationID, cid)
		r = r.WithContext(logging.WithCorrelationID(r.Context(), cid))
		rec := &statusRecorder{ResponseWriter: w}
		srv.metrics.inFlight.Add(1)
		defer srv.metrics.inFlight.Add(-1)
		next.ServeHTTP(rec, r)
		status := rec.status
		if status == 0 {
			status = http.StatusOK
		}
		srv.metrics.observe(r.Method, normalizePath(r.URL.Path), status, time.Since(start))
		if srv.logger != nil {
			srv.logger.InfoContext(r.Context(), "request",
				slog.String("method", r.Method),
				slog.String("path", r.URL.Path),
				slog.Int("status", status),
				slog.Int64("bytes", int64(rec.bytes)),
				slog.Duration("latency", time.Since(start)),
			)
		}
	})
}

// normalizePath mengganti segmen ID numerik dengan {id} agar label metrics stabil.
func normalizePath(p string) string {
	// /api/products/123/stock -> /api/products/{id}/stock; /api/orders/45 -> /api/orders/{id}
	out := make([]byte, 0, len(p))
	i := 0
	for i < len(p) {
		if p[i] == '/' {
			// cek segmen berikutnya: semua digit?
			j := i + 1
			k := j
			for k < len(p) && p[k] >= '0' && p[k] <= '9' {
				k++
			}
			if k > j && (k == len(p) || p[k] == '/') {
				out = append(out, "/{id}"...)
				i = k
				continue
			}
		}
		out = append(out, p[i])
		i++
	}
	return string(out)
}
