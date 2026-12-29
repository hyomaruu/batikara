package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"web-json-login/internal/store"
)

// handleOrdersDispatch mengarahkan /api/orders: GET daftar, POST buat baru.
func (srv *Server) handleOrdersDispatch(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermOrderRead); !ok {
			return
		}
		orders, err := srv.storeFor(r).Orders()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"orders": orders})
	case http.MethodPost:
		srv.handleCreateOrder(w, r)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

func (srv *Server) handleCreateOrder(w http.ResponseWriter, r *http.Request) {
	actor, ok := srv.requirePermission(w, r, store.PermOrderCreate)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	var in store.OrderInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	if strings.TrimSpace(in.IdempotencyKey) == "" {
		in.IdempotencyKey = r.Header.Get("Idempotency-Key")
	}
	if msg := in.Validate(); msg != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg})
		return
	}
	order, replayed, err := srv.storeFor(r).CreateOrderIdempotent(in, actor.Username)
	if errors.Is(err, store.ErrIdempotencyConflict) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "idempotency key sudah dipakai untuk permintaan berbeda"})
		return
	}
	if errors.Is(err, store.ErrInsufficientStock) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "stok tidak mencukupi untuk satu atau lebih item"})
		return
	}
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "salah satu produk tidak ditemukan"})
		return
	}
	if err != nil {
		if msg := err.Error(); strings.Contains(msg, store.ErrInvalidStock.Error()) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "input pesanan tidak valid"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	if replayed {
		w.Header().Set("Idempotent-Replayed", "true")
	} else {
		srv.storeFor(r).RecordActivity(actor.Username, "order.create", fmt.Sprintf("%s Â· %s Â· %d item", order.Code, order.Customer, len(order.Items)))
	}
	writeJSON(w, http.StatusCreated, order)
}

// handleOrderItem menangani /api/orders/{id} (PATCH status: paid|cancelled).
func (srv *Server) handleOrderItem(w http.ResponseWriter, r *http.Request) {
	raw := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/orders/"), "/")
	id, err := strconv.Atoi(raw)
	if err != nil || id <= 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "pesanan tidak ditemukan"})
		return
	}
	if r.Method != http.MethodPatch && r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermOrderStatus)
	if !ok {
		return
	}
	var in struct {
		Status  string `json:"status"`
		Version int    `json:"version,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	updated, err := srv.storeFor(r).UpdateOrderStatusVersioned(id, in.Status, actor.Username, in.Version)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "pesanan tidak ditemukan"})
		return
	}
	if errors.Is(err, store.ErrOrderState) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "status tidak valid atau pesanan sudah selesai"})
		return
	}
	if errors.Is(err, store.ErrVersionConflict) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "pesanan sudah diubah pengguna lain, muat ulang lalu coba lagi"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	action := "order.pay"
	if updated.Status == store.OrderCancelled {
		action = "order.cancel"
	}
	srv.storeFor(r).RecordActivity(actor.Username, action, updated.Code)
	writeJSON(w, http.StatusOK, updated)
}

// handleQueryProducts adalah GET /api/products dengan search/filter/sort/paginasi.
// Query params: search, category, motif, status, sort, dir, page, page_size.
func (srv *Server) handleQueryProducts(w http.ResponseWriter, r *http.Request) {
	if _, ok := srv.requirePermission(w, r, store.PermProductRead); !ok {
		return
	}
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	pageSize, _ := strconv.Atoi(q.Get("page_size"))
	result, err := srv.storeFor(r).QueryProducts(store.ProductQuery{
		Search:   q.Get("search"),
		Category: q.Get("category"),
		Motif:    q.Get("motif"),
		Status:   q.Get("status"),
		Sort:     q.Get("sort"),
		Dir:      q.Get("dir"),
		Page:     page,
		PageSize: pageSize,
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	writeJSON(w, http.StatusOK, result)
}
