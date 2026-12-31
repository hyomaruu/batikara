package httpapi

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strings"

	"batikara/internal/store"
)

// HeaderTenantID adalah header pemilihan tenant (kosong = default).
const HeaderTenantID = "X-Tenant-Id"

type tenantCtxKey struct{}

type tenantCtx struct {
	slug  string
	store *store.Store
}

func tenantPath(p string) string {
	if p == "/api/v1" {
		return "/"
	}
	if strings.HasPrefix(p, "/api/v1/") {
		return strings.TrimPrefix(p, "/api/v1")
	}
	return p
}

func tenantExempt(p string) bool {
	p = tenantPath(p)
	switch p {
	case "/", "/healthz", "/readyz", "/metrics":
		return true
	}
	return strings.HasPrefix(p, "/static/")
}

func tenantProbeExempt(p string) bool {
	p = tenantPath(p)
	return p == "/healthz" || p == "/readyz" || p == "/metrics"
}

// resolveTenantSlug: header X-Tenant-Id -> query ?tenant= (khusus /api/events)
// -> subdomain r.Host bila BaseDomain diset -> "default".
func (srv *Server) resolveTenantSlug(r *http.Request) string {
	if slug := strings.TrimSpace(strings.ToLower(r.Header.Get(HeaderTenantID))); slug != "" {
		return slug
	}
	if tenantPath(r.URL.Path) == "/api/events" {
		if slug := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("tenant"))); slug != "" {
			return slug
		}
	}
	if srv.baseDomain != "" {
		host := strings.TrimSpace(r.Host)
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		host = strings.TrimSuffix(strings.ToLower(host), ".")
		suffix := "." + srv.baseDomain
		if strings.HasSuffix(host, suffix) {
			if sub := strings.TrimSuffix(host, suffix); sub != "" {
				return sub
			}
		}
	}
	return "default"
}

func (srv *Server) tenantGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		slug := srv.resolveTenantSlug(r)
		var st *store.Store
		if srv.registry == nil {
			st = srv.store
		} else {
			var found bool
			st, found = srv.registry.StoreFor(slug)
			if !found && !tenantExempt(r.URL.Path) {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant tidak ditemukan"})
				return
			}
			meta, err := srv.registry.Meta(slug)
			if err != nil && !errors.Is(err, store.ErrNotFound) {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca status tenant"})
				return
			}
			if err == nil && meta.Status == store.TenantSuspended && !tenantProbeExempt(r.URL.Path) {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "workspace sedang dinonaktifkan", "code": "tenant_suspended"})
				return
			}
		}
		ctx := context.WithValue(r.Context(), tenantCtxKey{}, tenantCtx{slug: slug, store: st})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (srv *Server) tenantSlug(r *http.Request) string {
	if tc, ok := r.Context().Value(tenantCtxKey{}).(tenantCtx); ok && tc.slug != "" {
		return tc.slug
	}
	return srv.resolveTenantSlug(r)
}

// storeFor mengembalikan store sesuai tenant pada request.
// Slug tak dikenal -> tenant default (found=false; caller boleh menolak).
func (srv *Server) storeFor(r *http.Request) *store.Store {
	if tc, ok := r.Context().Value(tenantCtxKey{}).(tenantCtx); ok && tc.store != nil {
		return tc.store
	}
	if srv.registry == nil {
		return srv.store
	}
	st, _ := srv.registry.StoreFor(srv.resolveTenantSlug(r))
	return st
}
