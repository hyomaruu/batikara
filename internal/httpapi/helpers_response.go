package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"

	"batikara/internal/store"
)

// writeJSON menulis value v sebagai respons JSON dengan status yang diberikan.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// writeQuotaExceeded menulis respons 403 kuota tenant tercapai (kontrak:
// code quota_exceeded + resource + limit).
func writeQuotaExceeded(w http.ResponseWriter, resource string, limit int) {
	writeJSON(w, http.StatusForbidden, map[string]any{
		"error":    fmt.Sprintf("kuota %s tercapai", resource),
		"code":     "quota_exceeded",
		"resource": resource,
		"limit":    limit,
	})
}

// publicProfile adalah representasi aman pengguna untuk respons API.
func publicProfile(u store.User) map[string]string {
	return map[string]string{"username": u.Username, "name": u.Name, "role": u.Role}
}
