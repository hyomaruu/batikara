package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"web-json-login/internal/store"
)

// handleTenantsDispatch: kelola tenant (izin tenant.manage pada tenant default).
// GET: daftar slug. POST: buat tenant baru (folder tenants/<slug>/ + DB sendiri).
func (srv *Server) handleTenantsDispatch(w http.ResponseWriter, r *http.Request) {
	if srv.registry == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "multi-tenant tidak aktif"})
		return
	}
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermTenantManage); !ok {
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"tenants": srv.registry.Slugs()})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermTenantManage)
		if !ok {
			return
		}
		var in struct {
			Slug          string `json:"slug"`
			AdminUsername string `json:"admin_username"`
			AdminName     string `json:"admin_name"`
			AdminPassword string `json:"admin_password"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		slug := strings.TrimSpace(strings.ToLower(in.Slug))
		if !store.ValidTenantSlug(slug) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "slug tenant tidak valid (2-40 karakter huruf kecil/angka/-/_)"})
			return
		}
		if _, exists := srv.registry.StoreFor(slug); exists {
			// slug "default" selalu ada; storeFor mengembalikan default untuk yang tak dikenal,
			// jadi gunakan Slugs() untuk memastikan.
			for _, s := range srv.registry.Slugs() {
				if s == slug {
					writeJSON(w, http.StatusBadRequest, map[string]string{"error": "tenant sudah ada"})
					return
				}
			}
		}
		name := strings.TrimSpace(in.AdminName)
		if name == "" {
			name = strings.TrimSpace(in.AdminUsername)
		}
		st, err := srv.registry.CreateTenant(slug, strings.TrimSpace(in.AdminUsername), name, in.AdminPassword)
		if errors.Is(err, store.ErrDuplicate) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "tenant sudah ada"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		actorStore := srv.storeFor(r)
		actorStore.RecordActivity(actor.Username, "tenant.create", slug)
		writeJSON(w, http.StatusCreated, map[string]any{"tenant": slug, "username": st != nil})
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}
