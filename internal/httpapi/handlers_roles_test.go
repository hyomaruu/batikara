package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRolesRequirePermission(t *testing.T) {
	srv, _, _, budi := newAuthTestServer(t)
	req := budi.apply(httptest.NewRequest(http.MethodGet, "/api/roles", nil))
	rec := httptest.NewRecorder()
	srv.handleRolesDispatch(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("user biasa GET /api/roles status = %d, want 403; body=%s", rec.Code, rec.Body.String())
	}
}

func TestRolesCreateValidationAndDuplicate(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	post := func(body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/roles", strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.handleRolesDispatch(rec, req)
		return rec
	}
	bad := []struct {
		name, body string
	}{
		{"nama invalid", `{"name":"1bad","label":"X","permissions":["product.read"]}`},
		{"label kosong", `{"name":"gudang","label":"","permissions":["product.read"]}`},
		{"tanpa izin", `{"name":"gudang","label":"Gudang","permissions":[]}`},
		{"izin tak dikenal", `{"name":"gudang","label":"Gudang","permissions":["product.terbang"]}`},
		{"json rusak", `{`},
	}
	for _, c := range bad {
		if rec := post(c.body); rec.Code != http.StatusBadRequest {
			t.Fatalf("%s: status = %d, want 400; body=%s", c.name, rec.Code, rec.Body.String())
		}
	}
	valid := `{"name":"gudang","label":"Gudang","permissions":["product.read","product.write"]}`
	if rec := post(valid); rec.Code != http.StatusCreated {
		t.Fatalf("valid create status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := post(valid); rec.Code != http.StatusBadRequest {
		t.Fatalf("duplikat status = %d, want 400", rec.Code)
	}
}

func TestRoleItemUpdateDeleteRules(t *testing.T) {
	srv, st, admin, _ := newAuthTestServer(t)
	do := func(method, path, body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(method, path, strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.handleRoleItem(rec, req)
		return rec
	}
	if rec := do(http.MethodPut, "/api/roles/admin", `{"permissions":["product.read"]}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("ubah peran sistem status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodDelete, "/api/roles/admin", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("hapus peran sistem status = %d, want 400", rec.Code)
	}
	if rec := do(http.MethodPut, "/api/roles/hilang", `{"permissions":["product.read"]}`); rec.Code != http.StatusNotFound {
		t.Fatalf("update peran hilang status = %d, want 404", rec.Code)
	}
	if rec := do(http.MethodPut, "/api/roles/BAD!", `{"permissions":["product.read"]}`); rec.Code != http.StatusNotFound {
		t.Fatalf("nama invalid status = %d, want 404", rec.Code)
	}
	if rec := do(http.MethodPut, "/api/roles/admin", `{"permissions":[]}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("izin kosong status = %d, want 400", rec.Code)
	}
	if _, err := st.CreateRole("gudang", "Gudang", []string{"product.read"}); err != nil {
		t.Fatalf("CreateRole: %v", err)
	}
	if rec := do(http.MethodPut, "/api/roles/gudang", `{"permissions":["product.read","stock.adjust"]}`); rec.Code != http.StatusOK {
		t.Fatalf("update izin status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if _, err := st.CreateUser("kasir1", "Kasir 1", "gudang", testPassword); err != nil {
		t.Fatalf("CreateUser role: %v", err)
	}
	if rec := do(http.MethodDelete, "/api/roles/gudang", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("hapus peran terpakai status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	if _, err := st.CreateRole("sementara", "Sementara", []string{"product.read"}); err != nil {
		t.Fatalf("CreateRole sementara: %v", err)
	}
	if rec := do(http.MethodDelete, "/api/roles/sementara", ""); rec.Code != http.StatusOK {
		t.Fatalf("hapus peran kosong status = %d; body=%s", rec.Code, rec.Body.String())
	}
}
