package httpapi

import (
	"fmt"
	"net/http"
	"time"

	"web-json-login/internal/store"
)

// handleReorder mengembalikan saran pembelian ulang (butuh login).
func (srv *Server) handleReorder(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	if _, ok := srv.requirePermission(w, r, store.PermReportRead); !ok {
		return
	}
	report, err := srv.storeFor(r).ReorderSuggestions()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// handleBackup mengunduh salinan backup JSON (admin saja).
func (srv *Server) handleBackup(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermBackupExport)
	if !ok {
		return
	}
	raw, err := srv.storeFor(r).BackupJSON()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	filename := fmt.Sprintf("katalog-batik-backup-%s.json", time.Now().Format("20060102-150405"))
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
	srv.storeFor(r).RecordActivity(actor.Username, "backup.export", filename)
}
