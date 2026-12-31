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
	for i := 0; i < len(p); {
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
