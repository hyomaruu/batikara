package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"batikara/internal/store"
)

// test product needed for orders: create via admin session
func createTestProduct(t *testing.T, srv *Server, st *store.Store, admin authSession) int {
	t.Helper()
	prod, err := st.CreateProduct(store.ProductInput{Name: "Kain Bugbash", Price: 10000, Stock: 5, Cost: 5000}, "admin", 0)
	if err != nil {
		t.Fatalf("CreateProduct: %v", err)
	}
	return prod.ID
}

func TestBugbashCreateOrderSingleResponse(t *testing.T) {
	srv, st, admin, budi := newAuthTestServer(t)
	pid := createTestProduct(t, srv, st, admin)

	// user tanpa permission order.create (role user default). Gunakan request tanpa sesi utk 401 path.
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(`{"items":[{"product_id":1,"qty":1}]}`))
	srv.handleCreateOrder(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}

	// valid order by admin -> tepat satu body JSON
	rec = httptest.NewRecorder()
	req = admin.apply(httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(`{"customer":"Budi","items":[{"product_id":`+itoa(pid)+`,"qty":1}]}`)))
	srv.handleCreateOrder(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201; body=%s", rec.Code, rec.Body.String())
	}
	dec := json.NewDecoder(rec.Body)
	var first map[string]any
	if err := dec.Decode(&first); err != nil {
		t.Fatalf("decode first: %v", err)
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		t.Fatalf("response body has extra JSON (double write): %v", err)
	}
	_ = budi
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}

func TestBugbashStripAPIPrefix(t *testing.T) {
	cases := map[string]string{
		"/api/v1/api/orders/1":          "/api/orders/1",
		"/api/v1/api/products/2/stock":  "/api/products/2/stock",
		"/api/orders/1":                 "/api/orders/1",
		"/api/v1/api/users/budi":        "/api/users/budi",
		"/api/v1/something-else":        "/api/v1/something-else",
	}
	for in, want := range cases {
		if got := stripAPIPrefix(in); got != want {
			t.Fatalf("stripAPIPrefix(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestBugbashV1RoutesParseID(t *testing.T) {
	srv, st, admin, _ := newAuthTestServer(t)
	pid := createTestProduct(t, srv, st, admin)

	// /api/v1/api/products/{id} harus parse id -> 400 invalid JSON (bukan 404 parse/405)
	rec := httptest.NewRecorder()
	req := admin.apply(httptest.NewRequest(http.MethodPut, "/api/v1/api/products/"+itoa(pid), strings.NewReader(`{`)))
	srv.handleProductItem(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("/api/v1/api/products/{id} status = %d, want 400 (parse id OK, invalid JSON); body=%s", rec.Code, rec.Body.String())
	}

	// /api/v1/api/orders/{id} harus parse id (bukan 404 parse)
	rec = httptest.NewRecorder()
	req = admin.apply(httptest.NewRequest(http.MethodPatch, "/api/v1/api/orders/1", strings.NewReader(`{"status":"paid"}`)))
	srv.handleOrderItem(rec, req)
	if rec.Code == http.StatusMethodNotAllowed {
		t.Fatalf("v1 order item method not allowed; body=%s", rec.Body.String())
	}
	if rec.Code != http.StatusNotFound && rec.Code != http.StatusOK {
		t.Fatalf("/api/v1/api/orders/1 status = %d; body=%s", rec.Code, rec.Body.String())
	}
}

func TestBugbashInFlightReturnsZero(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	rec := httptest.NewRecorder()
	req := admin.apply(httptest.NewRequest(http.MethodGet, "/api/orders", nil))
	srv.Handler().ServeHTTP(rec, req)
	if v := srv.metrics.inFlight.Load(); v != 0 {
		t.Fatalf("inFlight = %d setelah request, want 0", v)
	}
}
