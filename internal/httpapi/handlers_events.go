package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"batikara/internal/store"
)

// handleStockEvents adalah stream SSE perubahan stok (butuh login).
// Event: "stock" {product_id, stock, type, note, ts}. Heartbeat ":" tiap 25s.
func (srv *Server) handleStockEvents(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	// EventSource tidak bisa mengirim header kustom: tenant boleh lewat query ?tenant=.
	if tenant := r.URL.Query().Get("tenant"); tenant != "" && r.Header.Get(HeaderTenantID) == "" {
		r.Header.Set(HeaderTenantID, tenant)
	}
	if _, ok := srv.currentUser(r); !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "streaming tidak didukung"})
		return
	}
	rc := http.NewResponseController(w)
	if err := rc.SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "streaming tidak didukung"})
		return
	}
	st := srv.storeFor(r)
	events, stop := st.SubscribeStock()
	defer stop()

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no") // matikan buffering proxy
	_, _ = fmt.Fprint(w, ": terhubung\n\n")
	flusher.Flush()

	ticker := time.NewTicker(25 * time.Second)
	defer ticker.Stop()
	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case ev := <-events:
			if _, err := fmt.Fprint(w, store.MarshalStockEvent(ev)); err != nil {
				return
			}
			flusher.Flush()
		case <-ticker.C:
			if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}
