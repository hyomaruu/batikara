package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"batikara/internal/store"
)

// handleLocationsDispatch: GET daftar lokasi (+stok produk bila ?product_id=), POST buat lokasi.
func (srv *Server) handleLocationsDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermLocationRead); !ok {
			return
		}
		locs, err := st.Locations()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		// Opsional: stok per lokasi untuk satu produk.
		var stocks []store.ProductStock
		if pid, _ := strconv.Atoi(r.URL.Query().Get("product_id")); pid > 0 {
			stocks, err = st.ProductLocations(pid)
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
				return
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{"locations": locs, "stocks": stocks})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermLocationWrite)
		if !ok {
			return
		}
		var in store.Location
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		limit, lerr := srv.quotaLimit(r, "locations")
		if lerr != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca kuota tenant"})
			return
		}
		loc, err := st.CreateLocation(in, actor.Username, limit)
		if errors.Is(err, store.ErrQuotaExceeded) {
			writeQuotaExceeded(w, "locations", limit)
			return
		}
		if errors.Is(err, store.ErrDuplicate) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "kode lokasi sudah dipakai"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		st.RecordActivity(actor.Username, "location.create", loc.Code)
		writeJSON(w, http.StatusCreated, loc)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

// handleTransfersDispatch: GET daftar transfer, POST buat transfer stok.
func (srv *Server) handleTransfersDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermLocationRead); !ok {
			return
		}
		trs, err := st.Transfers()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"transfers": trs})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermStockTransfer)
		if !ok {
			return
		}
		var in store.TransferInput
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		tr, err := st.TransferStock(in, actor.Username)
		if errors.Is(err, store.ErrInsufficientStock) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "stok di lokasi asal tidak mencukupi"})
			return
		}
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "lokasi atau produk tidak ditemukan"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		st.RecordActivity(actor.Username, "stock.transfer", tr.Code)
		writeJSON(w, http.StatusCreated, tr)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

// handleSuppliersDispatch: GET/POST supplier.
func (srv *Server) handleSuppliersDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermPurchaseRead); !ok {
			return
		}
		sps, err := st.Suppliers()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"suppliers": sps})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermPurchaseWrite)
		if !ok {
			return
		}
		var in store.Supplier
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		sp, err := st.CreateSupplier(in, actor.Username)
		if errors.Is(err, store.ErrDuplicate) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "kode supplier sudah dipakai"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		st.RecordActivity(actor.Username, "supplier.create", sp.Code)
		writeJSON(w, http.StatusCreated, sp)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

// handlePurchaseOrdersDispatch: GET/POST PO; POST /api/purchase-orders/{id}/receive untuk penerimaan.
func (srv *Server) handlePurchaseOrdersDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermPurchaseRead); !ok {
			return
		}
		pos, err := st.PurchaseOrders()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"purchase_orders": pos})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermPurchaseWrite)
		if !ok {
			return
		}
		var in store.PurchaseOrderInput
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		po, err := st.CreatePurchaseOrder(in, actor.Username)
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "supplier, lokasi, atau produk tidak ditemukan"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		st.RecordActivity(actor.Username, "purchase.create", po.Code)
		writeJSON(w, http.StatusCreated, po)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

func (srv *Server) handlePurchaseOrderItem(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	// Bentuk path: /api/purchase-orders/{id}/receive (juga di bawah /api/v1).
	raw := strings.Trim(strings.TrimPrefix(stripAPIPrefix(r.URL.Path), "/api/purchase-orders/"), "/")
	parts := strings.Split(raw, "/")
	if len(parts) != 2 || parts[1] != "receive" || r.Method != http.MethodPost {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "purchase order tidak ditemukan"})
		return
	}
	id, err := strconv.Atoi(parts[0])
	if err != nil || id <= 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "purchase order tidak ditemukan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermPurchaseWrite)
	if !ok {
		return
	}
	po, err := st.ReceivePurchaseOrder(id, actor.Username)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "purchase order tidak ditemukan"})
		return
	}
	if errors.Is(err, store.ErrOrderState) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "PO sudah diterima atau dibatalkan"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	st.RecordActivity(actor.Username, "purchase.receive", po.Code)
	writeJSON(w, http.StatusOK, po)
}

// handleCustomersDispatch: GET/POST pelanggan.
func (srv *Server) handleCustomersDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermCustomerRead); !ok {
			return
		}
		cs, err := st.Customers()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"customers": cs})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermCustomerWrite)
		if !ok {
			return
		}
		var in store.Customer
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		c, err := st.CreateCustomer(in, actor.Username)
		if errors.Is(err, store.ErrDuplicate) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "kode pelanggan sudah dipakai"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		st.RecordActivity(actor.Username, "customer.create", c.Code)
		writeJSON(w, http.StatusCreated, c)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

// handleReceivablesDispatch: GET piutang terbuka; POST /api/receivables/{order_id}/settle melunasi.
func (srv *Server) handleReceivablesDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermReceivableRead); !ok {
			return
		}
		recs, err := st.Receivables()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"receivables": recs})
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

func (srv *Server) handleReceivableItem(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	raw := strings.Trim(strings.TrimPrefix(stripAPIPrefix(r.URL.Path), "/api/receivables/"), "/")
	// bentuk: {order_id}/settle
	parts := strings.Split(raw, "/")
	if len(parts) != 2 || parts[1] != "settle" || r.Method != http.MethodPost {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "piutang tidak ditemukan"})
		return
	}
	id, err := strconv.Atoi(parts[0])
	if err != nil || id <= 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "piutang tidak ditemukan"})
		return
	}
	actor, ok := srv.requirePermission(w, r, store.PermReceivableWrite)
	if !ok {
		return
	}
	updated, err := st.UpdateOrderStatusVersioned(id, store.OrderPaid, actor.Username, 0)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "pesanan tidak ditemukan"})
		return
	}
	if errors.Is(err, store.ErrOrderState) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "piutang sudah lunas atau pesanan selesai"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	st.RecordActivity(actor.Username, "receivable.settle", updated.Code)
	writeJSON(w, http.StatusOK, updated)
}

// handleReturnsDispatch: GET daftar retur, POST buat retur/refund.
func (srv *Server) handleReturnsDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermCustomerRead); !ok {
			return
		}
		rets, err := st.Returns()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"returns": rets})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermReturnWrite)
		if !ok {
			return
		}
		var in store.ReturnInput
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		ret, err := st.CreateReturn(in, actor.Username)
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "pesanan atau produk tidak ditemukan"})
			return
		}
		if errors.Is(err, store.ErrOrderState) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "pesanan sudah dibatalkan"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		st.RecordActivity(actor.Username, "return.create", ret.Code)
		writeJSON(w, http.StatusCreated, ret)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

// handleProfitLossDispatch: GET laporan laba-rugi (?from=&to= RFC3339).
func (srv *Server) handleProfitLossDispatch(w http.ResponseWriter, r *http.Request) {
	st := srv.storeFor(r)
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	if _, ok := srv.requirePermission(w, r, store.PermReportPL); !ok {
		return
	}
	pl, err := st.ProfitLoss(r.URL.Query().Get("from"), r.URL.Query().Get("to"))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	writeJSON(w, http.StatusOK, pl)
}

// stripAPIPrefix menghapus prefix /api/v1 bila ada agar parsing path konsisten.
func stripAPIPrefix(p string) string {
	if strings.HasPrefix(p, "/api/v1/api/") {
		return strings.TrimPrefix(p, "/api/v1")
	}
	return p
}
