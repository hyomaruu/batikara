package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"batikara/internal/store"
)

var roleNameRe = regexp.MustCompile(`^[a-z][a-z0-9_-]{1,29}$`)

func (srv *Server) handleRolesDispatch(w http.ResponseWriter, r *http.Request) {
	actor, ok := srv.requirePermission(w, r, store.PermRoleManage)
	if !ok {
		return
	}
	switch r.Method {
	case http.MethodGet:
		roles, err := srv.storeFor(r).Roles()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"roles":       roles,
			"permissions": store.AllPermissions(),
		})
	case http.MethodPost:
		var in struct {
			Name        string   `json:"name"`
			Label       string   `json:"label"`
			Permissions []string `json:"permissions"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		name := strings.TrimSpace(in.Name)
		label := strings.TrimSpace(in.Label)
		switch {
		case !roleNameRe.MatchString(name):
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nama peran harus huruf kecil, angka, - atau _ (2-30 karakter, diawali huruf)"})
			return
		case label == "" || utf8.RuneCountInString(label) > 60:
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "label peran wajib diisi (maks. 60 karakter)"})
			return
		case len(in.Permissions) == 0:
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "minimal satu izin harus dipilih"})
			return
		}
		role, err := srv.storeFor(r).CreateRole(name, label, in.Permissions)
		if errors.Is(err, store.ErrDuplicate) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nama peran sudah dipakai"})
			return
		}
		if errors.Is(err, store.ErrInvalidPermission) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "ada izin yang tidak dikenal"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
			return
		}
		srv.storeFor(r).RecordActivity(actor.Username, "role.create", role.Name)
		writeJSON(w, http.StatusCreated, role)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

func (srv *Server) handleRoleItem(w http.ResponseWriter, r *http.Request) {
	actor, ok := srv.requirePermission(w, r, store.PermRoleManage)
	if !ok {
		return
	}
	raw := strings.Trim(strings.TrimPrefix(stripAPIPrefix(r.URL.Path), "/api/roles/"), "/")
	name, err := url.PathUnescape(raw)
	if err != nil || !roleNameRe.MatchString(name) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "peran tidak ditemukan"})
		return
	}
	switch r.Method {
	case http.MethodPut:
		var in struct {
			Permissions []string `json:"permissions"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		if len(in.Permissions) == 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "minimal satu izin harus dipilih"})
			return
		}
		role, err := srv.storeFor(r).UpdateRolePermissions(name, in.Permissions)
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "peran tidak ditemukan"})
			return
		}
		if errors.Is(err, store.ErrRoleSystem) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "peran sistem tidak dapat diubah"})
			return
		}
		if errors.Is(err, store.ErrInvalidPermission) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "ada izin yang tidak dikenal"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
			return
		}
		srv.storeFor(r).RecordActivity(actor.Username, "role.update", role.Name)
		writeJSON(w, http.StatusOK, role)
	case http.MethodDelete:
		err := srv.storeFor(r).DeleteRole(name)
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "peran tidak ditemukan"})
			return
		}
		if errors.Is(err, store.ErrRoleSystem) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "peran sistem tidak dapat dihapus"})
			return
		}
		if errors.Is(err, store.ErrRoleInUse) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "peran masih dipakai pengguna"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
			return
		}
		srv.storeFor(r).RecordActivity(actor.Username, "role.delete", name)
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}
