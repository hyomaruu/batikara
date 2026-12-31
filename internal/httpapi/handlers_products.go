package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"batikara/internal/store"
)

// parseProductPath memecah /api/products/{id} dan /api/products/{id}/stock.
func parseProductPath(r *http.Request) (int, string, bool) {
	raw := strings.Trim(strings.TrimPrefix(stripAPIPrefix(r.URL.Path), "/api/products/"), "/")
	if raw == "" {
		return 0, "", false
	}
	parts := strings.Split(raw, "/")
	if len(parts) == 1 {
		id, err := strconv.Atoi(parts[0])
		return id, "", err == nil
	}
	if len(parts) == 2 && parts[1] == "stock" {
		id, err := strconv.Atoi(parts[0])
		return id, "stock", err == nil
	}
	return 0, "", false
}

func (srv *Server) handleProductsDispatch(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		srv.handleQueryProducts(w, r)
	case http.MethodPost:
		srv.handleCreateProduct(w, r)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

func (srv *Server) handleCreateProduct(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermProductWrite)
	if !ok {
		return
	}
	var in store.ProductInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	if msg := in.Validate(); msg != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg})
		return
	}
	limit, lerr := srv.quotaLimit(r, "products")
	if lerr != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca kuota tenant"})
		return
	}
	prod, err := srv.storeFor(r).CreateProduct(in, actor.Username, limit)
	if errors.Is(err, store.ErrQuotaExceeded) {
		writeQuotaExceeded(w, "products", limit)
		return
	}
	if errors.Is(err, store.ErrDuplicate) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nama produk sudah ada"})
		return
	}
	if errors.Is(err, store.ErrDuplicateSKU) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "SKU sudah dipakai produk lain"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	srv.storeFor(r).RecordActivity(actor.Username, "product.create", prod.Name)
	writeJSON(w, http.StatusCreated, prod)
}

func (srv *Server) handleProductItem(w http.ResponseWriter, r *http.Request) {
	id, action, ok := parseProductPath(r)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "produk tidak ditemukan"})
		return
	}
	if action == "stock" {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
			return
		}
		srv.handleAdjustStock(w, r, id)
		return
	}
	switch r.Method {
	case http.MethodPut:
		srv.handleUpdateProduct(w, r, id)
	case http.MethodDelete:
		srv.handleDeleteProduct(w, r, id)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

func (srv *Server) handleUpdateProduct(w http.ResponseWriter, r *http.Request, id int) {
	actor, ok := srv.requirePermission(w, r, store.PermProductWrite)
	if !ok {
		return
	}
	var in store.ProductInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	if msg := in.Validate(); msg != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg})
		return
	}
	prod, err := srv.storeFor(r).UpdateProduct(id, in, actor.Username)
	if errors.Is(err, store.ErrDuplicate) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nama produk sudah ada"})
		return
	}
	if errors.Is(err, store.ErrDuplicateSKU) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "SKU sudah dipakai produk lain"})
		return
	}
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "produk tidak ditemukan"})
		return
	}
	if errors.Is(err, store.ErrVersionConflict) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "produk sudah diubah pengguna lain, muat ulang lalu coba lagi"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	srv.storeFor(r).RecordActivity(actor.Username, "product.update", prod.Name)
	writeJSON(w, http.StatusOK, prod)
}

// handleAdjustStock mencatat stok masuk/keluar tanpa menghapus riwayat.
func (srv *Server) handleAdjustStock(w http.ResponseWriter, r *http.Request, id int) {
	actor, ok := srv.requirePermission(w, r, store.PermStockAdjust)
	if !ok {
		return
	}
	var in store.StockInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	if msg := in.Validate(); msg != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg})
		return
	}
	prod, err := srv.storeFor(r).AdjustStockVersioned(id, in.Delta, in.Note, actor.Username, in.Version)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "produk tidak ditemukan"})
		return
	}
	if errors.Is(err, store.ErrVersionConflict) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "stok sudah diubah pengguna lain, muat ulang lalu coba lagi"})
		return
	}
	if errors.Is(err, store.ErrInsufficientStock) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "stok tidak mencukupi untuk pengurangan ini"})
		return
	}
	if errors.Is(err, store.ErrInvalidStock) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "perubahan stok tidak valid"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	srv.storeFor(r).RecordActivity(actor.Username, "stock.adjust", fmt.Sprintf("%s: %+d → %d", prod.Name, in.Delta, prod.Stock))
	writeJSON(w, http.StatusOK, prod)
}

func (srv *Server) handleDeleteProduct(w http.ResponseWriter, r *http.Request, id int) {
	actor, ok := srv.requirePermission(w, r, store.PermProductDelete)
	if !ok {
		return
	}
	deleted, err := srv.storeFor(r).DeleteProduct(id)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "produk tidak ditemukan"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	srv.storeFor(r).RecordActivity(actor.Username, "product.delete", deleted.Name)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (srv *Server) handleUsersDispatch(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		srv.handleListUsers(w, r)
	case http.MethodPost:
		srv.handleCreateUser(w, r)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

func (srv *Server) handleListUsers(w http.ResponseWriter, r *http.Request) {
	if _, ok := srv.requirePermission(w, r, store.PermUserRead); !ok {
		return
	}
	users, err := srv.storeFor(r).Users()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	out := make([]map[string]string, 0, len(users))
	for _, u := range users {
		out = append(out, publicProfile(u))
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": out})
}

func (srv *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	actor, ok := srv.requirePermission(w, r, store.PermUserWrite)
	if !ok {
		return
	}
	var in struct {
		Username string `json:"username"`
		Name     string `json:"name"`
		Role     string `json:"role"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	username := strings.TrimSpace(in.Username)
	name := strings.TrimSpace(in.Name)
	switch {
	case username == "" || strings.ContainsAny(username, " /"):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "username tidak valid"})
		return
	case name == "":
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nama wajib diisi"})
		return
	case strings.TrimSpace(in.Role) == "":
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "peran wajib diisi"})
		return
	case len(in.Password) < 6:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "password minimal 6 karakter"})
		return
	}
	limit, lerr := srv.quotaLimit(r, "users")
	if lerr != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca kuota tenant"})
		return
	}
	created, err := srv.storeFor(r).CreateUser(username, name, strings.TrimSpace(in.Role), in.Password, limit)
	if errors.Is(err, store.ErrQuotaExceeded) {
		writeQuotaExceeded(w, "users", limit)
		return
	}
	if errors.Is(err, store.ErrDuplicate) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "username sudah dipakai"})
		return
	}
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "peran tidak valid"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	srv.storeFor(r).RecordActivity(actor.Username, "user.create", created.Username)
	writeJSON(w, http.StatusCreated, publicProfile(created))
}

func (srv *Server) handleDeleteUser(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodDelete {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermUserDelete)
	if !ok {
		return
	}
	raw := strings.TrimPrefix(stripAPIPrefix(r.URL.Path), "/api/users/")
	username, err := url.PathUnescape(raw)
	if err != nil || username == "" || strings.Contains(username, "/") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "username tidak valid"})
		return
	}
	if err := srv.storeFor(r).DeleteUser(username, actor.Username); errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "pengguna tidak ditemukan"})
		return
	} else if errors.Is(err, store.ErrForbidden) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "tidak dapat menghapus akun sendiri atau admin terakhir"})
		return
	} else if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	srv.storeFor(r).RecordActivity(actor.Username, "user.delete", username)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
