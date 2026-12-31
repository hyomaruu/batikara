package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"batikara/internal/store"
)

// handleTenantsDispatch: kelola tenant (izin tenant.manage pada tenant default).
// GET: daftar slug. POST: buat tenant baru (folder tenants/<slug>/ + DB sendiri).
func (srv *Server) handleTenantsDispatch(w http.ResponseWriter, r *http.Request) {
	if srv.registry == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "multi-tenant tidak aktif"})
		return
	}
	if srv.tenantSlug(r) != "default" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "hanya dapat diakses dari tenant default"})
		return
	}
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermTenantManage); !ok {
			return
		}
		metas, err := srv.registry.ListMeta()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca metadata tenant"})
			return
		}
		slugList := srv.registry.Slugs()
		offset, limit := 0, 50
		if v := r.URL.Query().Get("offset"); v != "" {
			if n, err := strconv.Atoi(v); err == nil && n >= 0 {
				offset = n
			}
		}
		if v := r.URL.Query().Get("limit"); v != "" {
			if n, err := strconv.Atoi(v); err == nil && n > 0 && n <= 200 {
				limit = n
			}
		}
		total := len(slugList)
		if offset > total {
			offset = total
		}
		end := offset + limit
		if end > total {
			end = total
		}
		pageSlugs := slugList[offset:end]
		metaSet := make(map[string]store.TenantMeta, len(metas))
		for _, m := range metas {
			metaSet[m.Slug] = m
		}
		pageMetas := make([]store.TenantMeta, 0, len(pageSlugs))
		for _, s := range pageSlugs {
			if m, ok := metaSet[s]; ok {
				pageMetas = append(pageMetas, m)
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"tenants":  pageSlugs,
			"metadata": pageMetas,
			"total":    total,
			"offset":   offset,
			"limit":    limit,
		})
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
		adminUsername := strings.TrimSpace(in.AdminUsername)
		st, err := srv.registry.CreateTenant(slug, adminUsername, name, in.AdminPassword)
		if errors.Is(err, store.ErrDuplicate) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "tenant sudah ada"})
			return
		} else if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		srv.tenantStarted(slug, st)
		actorStore := srv.storeFor(r)
		actorStore.RecordActivity(actor.Username, "tenant.create", slug)
		writeJSON(w, http.StatusCreated, map[string]any{"tenant": slug, "username": adminUsername})
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

// handleTenantItem: PATCH /api/tenants/{slug} (control-plane default + tenant.manage).
func (srv *Server) handleTenantItem(w http.ResponseWriter, r *http.Request) {
	if srv.registry == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "multi-tenant tidak aktif"})
		return
	}
	if srv.tenantSlug(r) != "default" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "hanya dapat diakses dari tenant default"})
		return
	}
	if r.Method != http.MethodPatch && r.Method != http.MethodDelete {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	raw := strings.Trim(strings.TrimPrefix(stripAPIPrefix(r.URL.Path), "/api/tenants/"), "/")
	slug := strings.TrimSpace(strings.ToLower(raw))
	if slug == "" || strings.Contains(slug, "/") {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant tidak ditemukan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermTenantManage)
	if !ok {
		return
	}
	if r.Method == http.MethodDelete {
		if err := srv.registry.DeleteTenant(slug); errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant tidak ditemukan"})
			return
		} else if errors.Is(err, store.ErrForbidden) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": err.Error()})
			return
		} else if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menghapus tenant"})
			return
		}
		srv.tenantStopped(slug)
		srv.storeFor(r).RecordActivity(actor.Username, "tenant.delete", slug)
		writeJSON(w, http.StatusOK, map[string]any{"deleted": slug})
		return
	}
	var in struct {
		Plan         *string `json:"plan"`
		Status       *string `json:"status"`
		Accent       *string `json:"accent"`
		MaxProducts  *int    `json:"max_products"`
		MaxUsers     *int    `json:"max_users"`
		MaxLocations *int    `json:"max_locations"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	cur, err := srv.registry.Meta(slug)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant tidak ditemukan"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca metadata tenant"})
		return
	}
	plan := cur.Plan
	if in.Plan != nil {
		plan = strings.TrimSpace(*in.Plan)
	}
	status := cur.Status
	if in.Status != nil {
		status = strings.TrimSpace(*in.Status)
	}
	accent := cur.Accent
	if in.Accent != nil {
		accent = strings.TrimSpace(*in.Accent)
	}
	var limits *store.PlanLimits
	if in.MaxProducts != nil || in.MaxUsers != nil || in.MaxLocations != nil {
		base := store.PlanLimits{
			MaxProducts:  cur.MaxProducts,
			MaxUsers:     cur.MaxUsers,
			MaxLocations: cur.MaxLocations,
		}
		if strings.ToLower(plan) != cur.Plan {
			base = store.LimitsForPlan(plan)
		}
		if in.MaxProducts != nil {
			base.MaxProducts = *in.MaxProducts
		}
		if in.MaxUsers != nil {
			base.MaxUsers = *in.MaxUsers
		}
		if in.MaxLocations != nil {
			base.MaxLocations = *in.MaxLocations
		}
		limits = &base
	}
	updated, err := srv.registry.UpdateTenantMeta(slug, plan, status, accent, limits)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant tidak ditemukan"})
		return
	}
	if errors.Is(err, store.ErrForbidden) {
		// Suspend default wajib 400 per kontrak; penolakan lain tetap 403.
		if slug == "default" && strings.Contains(err.Error(), "dinonaktifkan") {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusForbidden, map[string]string{"error": err.Error()})
		return
	} else if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if cur.Status != updated.Status {
		switch updated.Status {
		case store.TenantSuspended:
			srv.tenantStopped(slug)
		case store.TenantActive:
			st, _ := srv.registry.StoreFor(slug)
			srv.tenantStarted(slug, st)
		}
	}
	srv.storeFor(r).RecordActivity(actor.Username, "tenant.update", slug)
	writeJSON(w, http.StatusOK, updated)
}
