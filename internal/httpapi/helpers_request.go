package httpapi

import (
	"net/http"
	"strings"

	"batikara/internal/store"
)

// stripAPIPrefix menghapus prefix /api/v1 bila ada agar parsing path konsisten.
func stripAPIPrefix(p string) string {
	if strings.HasPrefix(p, "/api/v1/api/") {
		return strings.TrimPrefix(p, "/api/v1")
	}
	return p
}

// quotaLimit mengembalikan limit resource untuk tenant pada request;
// 0 berarti tak terbatas / registry tidak aktif.
func (srv *Server) quotaLimit(r *http.Request, resource string) (int, error) {
	if srv.registry == nil {
		return 0, nil
	}
	meta, err := srv.registry.Meta(srv.tenantSlug(r))
	if err != nil {
		return 0, err
	}
	switch resource {
	case "products":
		return meta.MaxProducts, nil
	case "users":
		return meta.MaxUsers, nil
	case "locations":
		return meta.MaxLocations, nil
	default:
		return 0, nil
	}
}

// currentUser membaca sesi dari cookie dan mengembalikan pengguna yang login.
func (srv *Server) currentUser(r *http.Request) (store.User, bool) {
	c, err := r.Cookie("session")
	if err != nil {
		return store.User{}, false
	}
	return srv.storeFor(r).UserByToken(c.Value)
}

// requirePermission memastikan request sudah login dan perannya memiliki izin.
// Mengembalikan false bila sudah menulis respons error.
func (srv *Server) requirePermission(w http.ResponseWriter, r *http.Request, perm string) (store.User, bool) {
	u, ok := srv.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return store.User{}, false
	}
	allowed, err := srv.storeFor(r).HasPermission(u.Role, perm)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal memeriksa izin"})
		return store.User{}, false
	}
	if !allowed {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "tidak memiliki izin untuk aksi ini (" + perm + ")"})
		return store.User{}, false
	}
	return u, true
}
