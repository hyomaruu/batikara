package httpapi

import (
	"errors"
	"net/http"

	"batikara/internal/store"
)

func (srv *Server) handleWorkspace(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	user, ok := srv.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	roles, err := srv.storeFor(r).Roles()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca peran pengguna"})
		return
	}
	permissions := []string{}
	for _, role := range roles {
		if role.Name == user.Role {
			permissions = role.Permissions
			break
		}
	}
	slug := srv.tenantSlug(r)
	meta := store.TenantMeta{
		Slug:         slug,
		Name:         slug,
		Plan:         store.PlanEnterprise,
		Status:       store.TenantActive,
		MaxProducts:  0,
		MaxUsers:     0,
		MaxLocations: 0,
	}
	meta.ApplyLimits()
	if srv.registry != nil {
		m, err := srv.registry.Meta(slug)
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant tidak ditemukan"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca metadata tenant"})
			return
		}
		meta = m
	}
	usage, err := srv.storeFor(r).UsageCounts()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca pemakaian tenant"})
		return
	}
	meta.ApplyLimits()
	writeJSON(w, http.StatusOK, map[string]any{
		"tenant": meta,
		"usage":  usage,
		"limits": map[string]int{
			"products":  meta.MaxProducts,
			"users":     meta.MaxUsers,
			"locations": meta.MaxLocations,
		},
		"slug":          meta.Slug,
		"name":          meta.Name,
		"plan":          meta.Plan,
		"status":        meta.Status,
		"accent":        meta.Accent,
		"max_products":  meta.MaxProducts,
		"max_users":     meta.MaxUsers,
		"max_locations": meta.MaxLocations,
		"products":      usage.Products,
		"users":         usage.Users,
		"locations":     usage.Locations,
		"permissions":   permissions,
	})
}
