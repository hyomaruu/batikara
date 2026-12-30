package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCreateOrderAndIdempotencyReplay(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	pid := createProductViaHTTP(t, srv, admin, "Kain A")
	do := func(key string) *httptest.ResponseRecorder {
		body := fmt.Sprintf(`{"customer":"Budi","items":[{"product_id":%d,"qty":1}]}`, pid)
		req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(body)))
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	first := do("k1")
	if first.Code != http.StatusCreated {
		t.Fatalf("create order status = %d; body=%s", first.Code, first.Body.String())
	}
	second := do("k1")
	if second.Code != http.StatusCreated {
		t.Fatalf("replay status = %d, want 201; body=%s", second.Code, second.Body.String())
	}
	if second.Header().Get("Idempotent-Replayed") != "true" {
		t.Fatal("replay tidak menandai Idempotent-Replayed")
	}
	firstID := decodeBody(t, first)["id"]
	secondID := decodeBody(t, second)["id"]
	if firstID != secondID {
		t.Fatalf("replay membuat order baru: %v vs %v", firstID, secondID)
	}
}

func TestCreateOrderValidationAndInsufficientStock(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	pid := createProductViaHTTP(t, srv, admin, "Kain A")
	do := func(body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(`{`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON status = %d, want 400", rec.Code)
	}
	if rec := do(`{"customer":"","items":[]}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("order kosong status = %d, want 400", rec.Code)
	}
	if rec := do(fmt.Sprintf(`{"customer":"Budi","items":[{"product_id":%d,"qty":999}]}`, pid)); rec.Code != http.StatusBadRequest {
		t.Fatalf("stok kurang status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(`{"customer":"Budi","items":[{"product_id":9999,"qty":1}]}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("produk tidak ada status = %d, want 400", rec.Code)
	}
}

func TestOrderStatusTransitionsAndVersioned(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	pid := createProductViaHTTP(t, srv, admin, "Kain A")
	create := admin.apply(httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(fmt.Sprintf(`{"customer":"Budi","items":[{"product_id":%d,"qty":1}]}`, pid))))
	crec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(crec, create)
	if crec.Code != http.StatusCreated {
		t.Fatalf("create order status = %d; body=%s", crec.Code, crec.Body.String())
	}
	id := int(decodeBody(t, crec)["id"].(float64))
	patch := func(path, body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPatch, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := patch("/api/orders/abc", `{"status":"paid"}`); rec.Code != http.StatusNotFound {
		t.Fatalf("id invalid status = %d, want 404", rec.Code)
	}
	if rec := patch(fmt.Sprintf("/api/orders/%d", id), `{`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON status = %d, want 400", rec.Code)
	}
	if rec := patch(fmt.Sprintf("/api/orders/%d", id), `{"status":"ngawur"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("status invalid = %d, want 400", rec.Code)
	}
	if rec := patch(fmt.Sprintf("/api/orders/%d", id), `{"status":"paid","version":99}`); rec.Code != http.StatusConflict {
		t.Fatalf("versi salah status = %d, want 409; body=%s", rec.Code, rec.Body.String())
	}
	if rec := patch(fmt.Sprintf("/api/orders/%d", id), `{"status":"paid","version":0}`); rec.Code != http.StatusOK {
		t.Fatalf("paid status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := patch(fmt.Sprintf("/api/orders/%d", id), `{"status":"cancelled"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("paid->cancelled harus ditolak: status = %d, body=%s", rec.Code, rec.Body.String())
	}
}

func TestQueryProductsPagination(t *testing.T) {
	srv, _, admin, budi := newAuthTestServer(t)
	for i := 1; i <= 3; i++ {
		createProductViaHTTP(t, srv, admin, fmt.Sprintf("Kain %d", i))
	}
	do := func(sess authSession, q string) *httptest.ResponseRecorder {
		req := sess.apply(httptest.NewRequest(http.MethodGet, "/api/products"+q, nil))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	rec := do(admin, "?page=1&page_size=2")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	out := decodeBody(t, rec)
	if total, _ := out["total"].(float64); total != 3 {
		t.Fatalf("total = %v, want 3", out["total"])
	}
	if items, _ := out["products"].([]any); len(items) != 2 {
		t.Fatalf("products = %d, want 2", len(items))
	}
	if rec := do(admin, "?search=Kain%201"); rec.Code != http.StatusOK {
		t.Fatalf("search status = %d", rec.Code)
	}
	if rec := do(budi, "?search=Kain%201"); rec.Code != http.StatusOK {
		t.Fatalf("search status = %d", rec.Code)
	}
	ureq := budi.apply(httptest.NewRequest(http.MethodGet, "/api/users", nil))
	urec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(urec, ureq)
	if urec.Code != http.StatusForbidden {
		t.Fatalf("budi baca users status = %d, want 403", urec.Code)
	}
}

func TestCSRFGuardAndHealthz(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	req := httptest.NewRequest(http.MethodPost, "/api/products", strings.NewReader(`{}`))
	req.Header.Set("Cookie", "session="+admin.token)
	req.Header.Set("X-CSRF-Token", "salah")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("CSRF salah status = %d, want 403; body=%s", rec.Code, rec.Body.String())
	}
	hrec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(hrec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if hrec.Code != http.StatusOK {
		t.Fatalf("healthz status = %d", hrec.Code)
	}
	rrec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rrec, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if rrec.Code != http.StatusOK {
		t.Fatalf("readyz status = %d", rrec.Code)
	}
	creq := httptest.NewRequest(http.MethodGet, "/api/csrf", nil)
	creq.Header.Set("Cookie", "session="+admin.token)
	crec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(crec, creq)
	if crec.Code != http.StatusOK {
		t.Fatalf("csrf status = %d; body=%s", crec.Code, crec.Body.String())
	}
	if decodeBody(t, crec)["csrf_token"] != admin.csrf {
		t.Fatalf("csrf token mismatch")
	}
}
