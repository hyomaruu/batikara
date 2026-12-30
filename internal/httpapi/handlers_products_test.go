package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func createProductViaHTTP(t *testing.T, srv *Server, admin authSession, name string) int {
	id, _ := createProductVersionViaHTTP(t, srv, admin, name)
	return id
}

func createProductVersionViaHTTP(t *testing.T, srv *Server, admin authSession, name string) (int, int) {
	t.Helper()
	body := fmt.Sprintf(`{"name":%q,"category":"Kain","stock":10,"min_stock":2,"price":50000}`, name)
	req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/products", strings.NewReader(body)))
	rec := httptest.NewRecorder()
	srv.handleProductsDispatch(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product status = %d; body=%s", rec.Code, rec.Body.String())
	}
	out := decodeBody(t, rec)
	return int(out["id"].(float64)), int(out["version"].(float64))
}

func TestCreateProductValidationAndDuplicate(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	post := func(body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/products", strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.handleProductsDispatch(rec, req)
		return rec
	}
	if rec := post(`{}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("produk kosong status = %d, want 400", rec.Code)
	}
	if rec := post(`{"name":"Kain A","category":"Kain","stock":5,"min_stock":1}`); rec.Code != http.StatusCreated {
		t.Fatalf("produk valid status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := post(`{"name":"Kain A","category":"Kain","stock":5,"min_stock":1}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("duplikat nama status = %d, want 400", rec.Code)
	}
	if rec := post(`{"name":"Kain B","category":"Kain","sku":"SKU-1","stock":1,"min_stock":0}`); rec.Code != http.StatusCreated {
		t.Fatalf("produk dengan SKU status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := post(`{"name":"Kain C","category":"Kain","sku":"SKU-1","stock":1,"min_stock":0}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("duplikat SKU status = %d, want 400", rec.Code)
	}
}

func TestProductPermissionDenied(t *testing.T) {
	srv, _, admin, budi := newAuthTestServer(t)
	id := createProductViaHTTP(t, srv, admin, "Kain A")
	do := func(sess authSession, method, path, body string) *httptest.ResponseRecorder {
		req := sess.apply(httptest.NewRequest(method, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(budi, http.MethodPost, "/api/products", `{"name":"X","category":"Kain","stock":1,"min_stock":0}`); rec.Code != http.StatusForbidden {
		t.Fatalf("budi create product status = %d, want 403", rec.Code)
	}
	if rec := do(budi, http.MethodDelete, fmt.Sprintf("/api/products/%d", id), ""); rec.Code != http.StatusForbidden {
		t.Fatalf("budi delete product status = %d, want 403", rec.Code)
	}
}

func TestUpdateProductOptimisticLockingAndNotFound(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	id := createProductViaHTTP(t, srv, admin, "Kain A")
	put := func(path, body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPut, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := put(fmt.Sprintf("/api/products/%d", id), `{"name":"Kain A2","category":"Kain","stock":10,"min_stock":2,"version":99}`); rec.Code != http.StatusConflict {
		t.Fatalf("versi salah status = %d, want 409; body=%s", rec.Code, rec.Body.String())
	}
	if rec := put(fmt.Sprintf("/api/products/%d", id), `{"name":"Kain A2","category":"Kain","stock":10,"min_stock":2,"version":0}`); rec.Code != http.StatusOK {
		t.Fatalf("versi benar status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := put("/api/products/9999", `{"name":"Kain Z","category":"Kain","stock":1,"min_stock":0}`); rec.Code != http.StatusNotFound {
		t.Fatalf("produk tidak ada status = %d, want 404", rec.Code)
	}
	if rec := put("/api/products/abc", `{}`); rec.Code != http.StatusNotFound {
		t.Fatalf("id non-angka status = %d, want 404", rec.Code)
	}
}

func TestAdjustStockVersioned(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	id, v := createProductVersionViaHTTP(t, srv, admin, "Kain A")
	post := func(path, body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPost, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	path := fmt.Sprintf("/api/products/%d/stock", id)
	body := func(delta, version int) string {
		return fmt.Sprintf(`{"delta":%d,"note":"x","version":%d}`, delta, version)
	}
	if rec := post(path, body(5, v)); rec.Code != http.StatusOK {
		t.Fatalf("adjust stok status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := post(path, body(-100, v+1)); rec.Code != http.StatusBadRequest {
		t.Fatalf("stok kurang status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	if rec := post(path, body(1, v)); rec.Code != http.StatusConflict {
		t.Fatalf("versi basi status = %d, want 409; body=%s", rec.Code, rec.Body.String())
	}
	if rec := post(path, body(1, v+1)); rec.Code != http.StatusOK {
		t.Fatalf("adjust versi terkini status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := post("/api/products/9999/stock", body(1, 0)); rec.Code != http.StatusNotFound {
		t.Fatalf("produk tidak ada status = %d, want 404", rec.Code)
	}
	if rec := post(path, body(0, v+2)); rec.Code != http.StatusBadRequest {
		t.Fatalf("delta nol status = %d, want 400", rec.Code)
	}
}

func TestDeleteProductAndItemMethodNotAllowed(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	id := createProductViaHTTP(t, srv, admin, "Kain A")
	do := func(method, path string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(method, path, nil))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := do(http.MethodGet, fmt.Sprintf("/api/products/%d", id)); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET item status = %d, want 405", rec.Code)
	}
	if rec := do(http.MethodDelete, fmt.Sprintf("/api/products/%d", id)); rec.Code != http.StatusOK {
		t.Fatalf("delete status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodDelete, fmt.Sprintf("/api/products/%d", id)); rec.Code != http.StatusNotFound {
		t.Fatalf("delete ulang status = %d, want 404", rec.Code)
	}
}

func TestCreateUserAndDeleteUserRules(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	post := func(body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/users", strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.handleUsersDispatch(rec, req)
		return rec
	}
	if rec := post(`{"username":"x","name":"X","role":"user","password":"123"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("password pendek status = %d, want 400", rec.Code)
	}
	if rec := post(`{"username":"x","name":"X","role":"tidak-ada","password":"` + testPassword + `"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("role invalid status = %d, want 400", rec.Code)
	}
	if rec := post(`{"username":"budi","name":"Budi","role":"user","password":"` + testPassword + `"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("username duplikat status = %d, want 400", rec.Code)
	}
	del := func(name string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodDelete, "/api/users/"+name, nil))
		rec := httptest.NewRecorder()
		srv.handleDeleteUser(rec, req)
		return rec
	}
	if rec := del("admin"); rec.Code != http.StatusBadRequest {
		t.Fatalf("hapus diri sendiri status = %d, want 400", rec.Code)
	}
	if rec := del("hilang"); rec.Code != http.StatusNotFound {
		t.Fatalf("hapus user tidak ada status = %d, want 404", rec.Code)
	}
	if rec := del("budi"); rec.Code != http.StatusOK {
		t.Fatalf("hapus budi status = %d; body=%s", rec.Code, rec.Body.String())
	}
	req := httptest.NewRequest(http.MethodGet, "/api/users/x/y", nil)
	rec := httptest.NewRecorder()
	srv.handleDeleteUser(rec, req)
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET users/x/y status = %d, want 405", rec.Code)
	}
}
