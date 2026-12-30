package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"batikara/internal/store"
)

func TestLocationsCreateValidationDuplicateQuotaAndRead(t *testing.T) {
	srv, _, admin, budi := newAuthTestServer(t)
	do := func(sess authSession, method, path, body string) *httptest.ResponseRecorder {
		req := sess.apply(httptest.NewRequest(method, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(budi, http.MethodGet, "/api/locations", ""); rec.Code != http.StatusOK {
		t.Fatalf("budi GET locations status = %d, want 200 (user punya location.read)", rec.Code)
	}
	if rec := do(budi, http.MethodPost, "/api/locations", `{"code":"GDG2","name":"Gudang 2","kind":"gudang"}`); rec.Code != http.StatusForbidden {
		t.Fatalf("budi create location status = %d, want 403", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/locations", `{`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON status = %d, want 400", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/locations", `{"code":"","name":"","kind":"x"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("lokasi invalid status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	valid := `{"code":"GDG2","name":"Gudang 2","kind":"gudang"}`
	if rec := do(admin, http.MethodPost, "/api/locations", valid); rec.Code != http.StatusCreated {
		t.Fatalf("create location status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(admin, http.MethodPost, "/api/locations", valid); rec.Code != http.StatusBadRequest {
		t.Fatalf("duplikat kode status = %d, want 400", rec.Code)
	}
	if rec := do(admin, http.MethodDelete, "/api/locations", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("DELETE locations status = %d, want 405", rec.Code)
	}
	if rec := do(admin, http.MethodGet, "/api/locations?product_id=1", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET locations with product_id status = %d", rec.Code)
	}
}

func TestTransfersCreateAndValidation(t *testing.T) {
	srv, st, admin, budi := newAuthTestServer(t)
	do := func(sess authSession, method, path, body string) *httptest.ResponseRecorder {
		req := sess.apply(httptest.NewRequest(method, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	loc2, err := st.CreateLocation(store.Location{Code: "TK2", Name: "Toko 2", Kind: "toko"}, "admin", 0)
	if err != nil {
		t.Fatalf("CreateLocation: %v", err)
	}
	pid := createProductViaHTTP(t, srv, admin, "Kain A")
	_ = pid
	if rec := do(budi, http.MethodPost, "/api/transfers", `{}`); rec.Code != http.StatusForbidden {
		t.Fatalf("budi transfer status = %d, want 403", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/transfers", `{`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON status = %d, want 400", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/transfers", `{"from_location_id":999,"to_location_id":`+fmt.Sprint(loc2.ID)+`,"items":[{"product_id":1,"qty":1}]}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("lokasi tidak ada status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(admin, http.MethodGet, "/api/transfers", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET transfers status = %d", rec.Code)
	}
	if rec := do(admin, http.MethodPut, "/api/transfers", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("PUT transfers status = %d, want 405", rec.Code)
	}
}

func TestSuppliersAndCustomersCreateDuplicate(t *testing.T) {
	srv, _, admin, budi := newAuthTestServer(t)
	do := func(sess authSession, method, path, body string) *httptest.ResponseRecorder {
		req := sess.apply(httptest.NewRequest(method, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(budi, http.MethodPost, "/api/suppliers", `{"code":"S1","name":"Sup"}`); rec.Code != http.StatusForbidden {
		t.Fatalf("budi create supplier status = %d, want 403", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/suppliers", `{"code":"S1","name":"Sup","is_active":true}`); rec.Code != http.StatusCreated {
		t.Fatalf("create supplier status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(admin, http.MethodPost, "/api/suppliers", `{"code":"S1","name":"Sup"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("duplikat supplier status = %d, want 400", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/suppliers", `{`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON supplier status = %d, want 400", rec.Code)
	}
	if rec := do(admin, http.MethodGet, "/api/suppliers", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET suppliers status = %d", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/customers", `{"code":"C1","name":"Pelanggan","is_active":true}`); rec.Code != http.StatusCreated {
		t.Fatalf("create customer status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(admin, http.MethodPost, "/api/customers", `{"code":"C1","name":"Pelanggan"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("duplikat customer status = %d, want 400", rec.Code)
	}
	if rec := do(admin, http.MethodGet, "/api/customers", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET customers status = %d", rec.Code)
	}
	if rec := do(budi, http.MethodPost, "/api/customers", `{"code":"C9","name":"X"}`); rec.Code != http.StatusForbidden {
		t.Fatalf("budi POST customers status = %d, want 403", rec.Code)
	}
}

func TestPurchaseOrderCreateReceiveAndDuplicateReceive(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	do := func(method, path, body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(method, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	pid := createProductViaHTTP(t, srv, admin, "Kain A")
	sp := do(http.MethodPost, "/api/suppliers", `{"code":"S1","name":"Sup","is_active":true}`)
	if sp.Code != http.StatusCreated {
		t.Fatalf("supplier status = %d; body=%s", sp.Code, sp.Body.String())
	}
	supplierID := int(decodeBody(t, sp)["id"].(float64))
	poBody := fmt.Sprintf(`{"supplier_id":%d,"items":[{"product_id":%d,"qty":3,"cost":1000}]}`, supplierID, pid)
	poRec := do(http.MethodPost, "/api/purchase-orders", poBody)
	if poRec.Code != http.StatusCreated {
		t.Fatalf("create PO status = %d; body=%s", poRec.Code, poRec.Body.String())
	}
	poID := int(decodeBody(t, poRec)["id"].(float64))
	rcv := do(http.MethodPost, fmt.Sprintf("/api/purchase-orders/%d/receive", poID), "")
	if rcv.Code != http.StatusOK {
		t.Fatalf("receive PO status = %d; body=%s", rcv.Code, rcv.Body.String())
	}
	if rec := do(http.MethodPost, fmt.Sprintf("/api/purchase-orders/%d/receive", poID), ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("receive ganda status = %d, want 400", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/purchase-orders/9999/receive", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("PO tidak ada status = %d, want 404", rec.Code)
	}
	if rec := do(http.MethodGet, "/api/purchase-orders", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET PO status = %d", rec.Code)
	}
	if rec := do(http.MethodGet, "/api/purchase-orders/1", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("path PO salah status = %d, want 404", rec.Code)
	}
}

func TestReceivablesSettleAndReturns(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	do := func(method, path, body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(method, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	pid := createProductViaHTTP(t, srv, admin, "Kain A")
	orderRec := do(http.MethodPost, "/api/orders", fmt.Sprintf(`{"customer":"Budi","items":[{"product_id":%d,"qty":1}]}`, pid))
	if orderRec.Code != http.StatusCreated {
		t.Fatalf("create order status = %d; body=%s", orderRec.Code, orderRec.Body.String())
	}
	orderID := int(decodeBody(t, orderRec)["id"].(float64))
	if rec := do(http.MethodGet, "/api/receivables", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET receivables status = %d", rec.Code)
	}
	if rec := do(http.MethodPost, fmt.Sprintf("/api/receivables/%d/settle", orderID), ""); rec.Code != http.StatusOK {
		t.Fatalf("settle status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodPost, fmt.Sprintf("/api/receivables/%d/settle", orderID), ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("settle ulang status = %d, want 400", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/receivables/abc/settle", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("id invalid status = %d, want 404", rec.Code)
	}
	if rec := do(http.MethodGet, "/api/returns", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET returns status = %d", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/returns", `{`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON return status = %d, want 400", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/returns", `{"order_id":9999,"reason":"x","items":[{"product_id":1,"qty":1}]}`); rec.Code != http.StatusNotFound {
		t.Fatalf("return order tidak ada status = %d, want 404", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/returns", fmt.Sprintf(`{"order_id":%d,"reason":"rusak","items":[{"product_id":%d,"qty":1}],"restock":true}`, orderID, pid)); rec.Code != http.StatusCreated {
		t.Fatalf("create return status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodPut, "/api/returns", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("PUT returns status = %d, want 405", rec.Code)
	}
}

func TestProfitLossEndpoint(t *testing.T) {
	srv, _, admin, budi := newAuthTestServer(t)
	do := func(sess authSession, method string) *httptest.ResponseRecorder {
		req := sess.apply(httptest.NewRequest(method, "/api/reports/profit-loss?from=2026-01-01T00:00:00Z&to=2026-12-31T23:59:59Z", nil))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(budi, http.MethodGet); rec.Code != http.StatusForbidden {
		t.Fatalf("budi profit-loss status = %d, want 403", rec.Code)
	}
	if rec := do(admin, http.MethodGet); rec.Code != http.StatusOK {
		t.Fatalf("admin profit-loss status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(admin, http.MethodPost); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST profit-loss status = %d, want 405", rec.Code)
	}
}

func TestJobsEnqueueValidationAndPermission(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	do := func(method, body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(method, "/api/jobs", strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(http.MethodPost, `{"type":"tidak.ada"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("tipe invalid status = %d, want 400", rec.Code)
	}
	if rec := do(http.MethodPost, `{`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON status = %d, want 400", rec.Code)
	}
	if rec := do(http.MethodPost, `{"type":"report.daily"}`); rec.Code != http.StatusCreated {
		t.Fatalf("enqueue status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodGet, ""); rec.Code != http.StatusOK {
		t.Fatalf("GET jobs status = %d", rec.Code)
	}
	if rec := do(http.MethodPut, ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("PUT jobs status = %d, want 405", rec.Code)
	}
}

func TestBackupAndReorderEndpoints(t *testing.T) {
	srv, _, admin, budi := newAuthTestServer(t)
	do := func(sess authSession, method, path string) *httptest.ResponseRecorder {
		req := sess.apply(httptest.NewRequest(method, path, nil))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(budi, http.MethodGet, "/api/backup"); rec.Code != http.StatusForbidden {
		t.Fatalf("budi backup status = %d, want 403", rec.Code)
	}
	rec := do(admin, http.MethodGet, "/api/backup")
	if rec.Code != http.StatusOK {
		t.Fatalf("backup status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if cd := rec.Header().Get("Content-Disposition"); !strings.Contains(cd, "attachment") {
		t.Fatalf("Content-Disposition = %q", cd)
	}
	if rec := do(admin, http.MethodPost, "/api/backup"); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST backup status = %d, want 405", rec.Code)
	}
	if rec := do(admin, http.MethodGet, "/api/reorder"); rec.Code != http.StatusOK {
		t.Fatalf("reorder status = %d", rec.Code)
	}
	if rec := do(admin, http.MethodPost, "/api/reorder"); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST reorder status = %d, want 405", rec.Code)
	}
}
