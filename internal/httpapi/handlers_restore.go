package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"batikara/internal/store"
)

const maxRestoreBody = 5 << 20

// handleRestore memulihkan seluruh data dari backup JSON (khusus admin).
func (srv *Server) handleRestore(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermBackupRestore)
	if !ok {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxRestoreBody)
	var in struct {
		Confirm bool        `json:"confirm"`
		Data    *store.Data `json:"data"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "file backup terlalu besar (maks 5 MB)"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	if !in.Confirm {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "konfirmasi pemulihan diperlukan"})
		return
	}
	if in.Data == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "data backup tidak ditemukan"})
		return
	}

	keepToken := ""
	if c, err := r.Cookie("session"); err == nil {
		keepToken = c.Value
	}
	var limits *store.PlanLimits
	if srv.registry != nil {
		meta, err := srv.registry.Meta(srv.tenantSlug(r))
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca metadata tenant"})
			return
		}
		limits = &store.PlanLimits{MaxProducts: meta.MaxProducts, MaxUsers: meta.MaxUsers, MaxLocations: meta.MaxLocations}
	}
	res, err := srv.storeFor(r).Restore(*in.Data, keepToken, limits)
	if errors.Is(err, store.ErrQuotaExceeded) {
		resource, limit := restoreQuotaInfo(err.Error(), limits)
		writeJSON(w, http.StatusForbidden, map[string]any{
			"error":    err.Error(),
			"code":     "quota_exceeded",
			"resource": resource,
			"limit":    limit,
		})
		return
	}
	if errors.Is(err, store.ErrInvalidBackup) {
		msg := strings.TrimPrefix(err.Error(), store.ErrInvalidBackup.Error()+": ")
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}

	srv.storeFor(r).RecordActivity(actor.Username, "backup.restore",
		fmt.Sprintf("%d pengguna · %d produk · %d pesanan · %d mutasi", res.Users, res.Products, res.Orders, res.Movements))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "summary": res})
}

// restoreQuotaInfo mengekstrak resource+limit dari pesan error restore.
func restoreQuotaInfo(msg string, limits *store.PlanLimits) (string, int) {
	if limits == nil {
		return "", 0
	}
	switch {
	case strings.Contains(msg, "products"):
		return "products", limits.MaxProducts
	case strings.Contains(msg, "users"):
		return "users", limits.MaxUsers
	case strings.Contains(msg, "locations"):
		return "locations", limits.MaxLocations
	}
	return "", 0
}
