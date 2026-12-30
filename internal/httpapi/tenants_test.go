package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"batikara/internal/store"
)

func newMultiTenantServer(t *testing.T, baseDomain string) (*Server, *store.TenantRegistry) {
	t.Helper()
	dir := t.TempDir()
	seed := `{"users":[],"products":[],"movements":[]}`
	if err := os.WriteFile(filepath.Join(dir, "data.json"), []byte(seed), 0644); err != nil {
		t.Fatalf("write seed: %v", err)
	}
	reg, err := store.NewTenantRegistry(dir)
	if err != nil {
		t.Fatalf("NewTenantRegistry: %v", err)
	}
	t.Cleanup(func() { _ = reg.Close() })
	if _, err := reg.CreateTenant("acme", "admin", "Admin", "secret123"); err != nil {
		t.Fatalf("CreateTenant: %v", err)
	}
	return NewWithRegistry(reg, dir, WithBaseDomain(baseDomain)), reg
}

func TestTenantGuardUnknownTenantReturns404(t *testing.T) {
	srv, _ := newMultiTenantServer(t, "")
	req := httptest.NewRequest(http.MethodGet, "/api/data", nil)
	req.Header.Set(HeaderTenantID, "tidak-ada")
	rec := httptest.NewRecorder()

	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusNotFound, rec.Body.String())
	}
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["error"] != "tenant tidak ditemukan" {
		t.Fatalf("error = %q, want %q", body["error"], "tenant tidak ditemukan")
	}
}

func TestTenantGuardResolvesSubdomain(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "example.com")
	want, ok := reg.StoreFor("acme")
	if !ok {
		t.Fatal("tenant acme tidak ditemukan di registry")
	}
	req := httptest.NewRequest(http.MethodGet, "/api/data", nil)
	req.Host = "acme.example.com:8080"

	var gotStore *store.Store
	var gotSlug string
	h := srv.tenantGuard(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotStore = srv.storeFor(r)
		if tc, ok := r.Context().Value(tenantCtxKey{}).(tenantCtx); ok {
			gotSlug = tc.slug
		}
	}))
	h.ServeHTTP(httptest.NewRecorder(), req)

	if gotStore != want {
		t.Fatal("storeFor tidak memakai store hasil resolusi subdomain")
	}
	if gotSlug != "acme" {
		t.Fatalf("slug = %q, want %q", gotSlug, "acme")
	}
}

func TestTenantsControlPlaneForbiddenFromNonDefaultTenant(t *testing.T) {
	srv, _ := newMultiTenantServer(t, "")
	req := httptest.NewRequest(http.MethodGet, "/api/tenants", nil)
	req.Header.Set(HeaderTenantID, "acme")
	rec := httptest.NewRecorder()

	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
}

func TestTenantGuardSuspendedReturns403(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	if _, err := reg.UpdateTenantMeta("acme", store.PlanFree, store.TenantSuspended, "", nil); err != nil {
		t.Fatalf("UpdateTenantMeta: %v", err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/data", nil)
	req.Header.Set(HeaderTenantID, "acme")
	rec := httptest.NewRecorder()

	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["error"] != "workspace sedang dinonaktifkan" || body["code"] != "tenant_suspended" {
		t.Fatalf("body = %v", body)
	}
}

func TestPatchTenantAccent(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, ok := reg.StoreFor("default")
	if !ok {
		t.Fatal("default store tidak ada")
	}
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	sess, err := def.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	patch := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPatch, "/api/tenants/acme", strings.NewReader(body))
		req.Header.Set("Cookie", "session="+sess.Token)
		req.Header.Set("X-CSRF-Token", sess.CSRFToken)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	rec := patch(`{"accent":"keraton"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusOK, rec.Body.String())
	}
	meta, err := reg.Meta("acme")
	if err != nil {
		t.Fatalf("Meta: %v", err)
	}
	if meta.Accent != store.AccentKeraton {
		t.Fatalf("accent = %q, want %q", meta.Accent, store.AccentKeraton)
	}
	if rec := patch(`{"accent":"ungu"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("accent invalid status = %d, want %d; body=%s", rec.Code, http.StatusBadRequest, rec.Body.String())
	}
}

func TestPatchDefaultTenantPlanForbidden(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, ok := reg.StoreFor("default")
	if !ok {
		t.Fatal("default store tidak ada")
	}
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	sess, err := def.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	req := httptest.NewRequest(http.MethodPatch, "/api/tenants/default", strings.NewReader(`{"plan":"free"}`))
	req.Header.Set("Cookie", "session="+sess.Token)
	req.Header.Set("X-CSRF-Token", sess.CSRFToken)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
	meta, err := reg.Meta("default")
	if err != nil {
		t.Fatalf("Meta: %v", err)
	}
	if meta.Plan != store.PlanEnterprise {
		t.Fatalf("plan default berubah: %q", meta.Plan)
	}
}

func TestPatchTenantNotFoundReturns404(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, _ := reg.StoreFor("default")
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	sess, err := def.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	req := httptest.NewRequest(http.MethodPatch, "/api/tenants/tidak-ada", strings.NewReader(`{"accent":"indigo"}`))
	req.Header.Set("Cookie", "session="+sess.Token)
	req.Header.Set("X-CSRF-Token", sess.CSRFToken)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusNotFound, rec.Body.String())
	}
}

func TestCreateTenantDuplicateSlug(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, _ := reg.StoreFor("default")
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	sess, err := def.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/tenants", strings.NewReader(`{"slug":"acme","admin_username":"x","admin_password":"secret123"}`))
	req.Header.Set("Cookie", "session="+sess.Token)
	req.Header.Set("X-CSRF-Token", sess.CSRFToken)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusBadRequest, rec.Body.String())
	}
}

func TestWorkspacePayload(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	st, _ := reg.StoreFor("acme")
	sess, err := st.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/workspace", nil)
	req.Header.Set(HeaderTenantID, "acme")
	req.Header.Set("Cookie", "session="+sess.Token)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusOK, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if out["slug"] != "acme" || out["plan"] != store.PlanFree || out["accent"] != store.AccentSogan {
		t.Fatalf("payload = %v", out)
	}
	if limits, _ := out["limits"].(map[string]any); limits == nil || limits["products"] == nil {
		t.Fatalf("limits hilang: %v", out["limits"])
	}
	if perms, _ := out["permissions"].([]any); len(perms) == 0 {
		t.Fatalf("permissions kosong: %v", out["permissions"])
	}
}

func TestCreateProductQuotaExceededReturns403(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	if _, err := reg.UpdateTenantMeta("acme", store.PlanFree, store.TenantActive, "", &store.PlanLimits{
		MaxProducts: 1, MaxUsers: 3, MaxLocations: 1,
	}); err != nil {
		t.Fatalf("UpdateTenantMeta: %v", err)
	}
	st, _ := reg.StoreFor("acme")
	sess, err := st.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	post := func(name string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/products", strings.NewReader(`{"name":"`+name+`","category":"Kain"}`))
		req.Header.Set(HeaderTenantID, "acme")
		req.Header.Set("Cookie", "session="+sess.Token)
		req.Header.Set("X-CSRF-Token", sess.CSRFToken)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := post("Kain A"); rec.Code != http.StatusCreated {
		t.Fatalf("produk pertama status = %d, want %d; body=%s", rec.Code, http.StatusCreated, rec.Body.String())
	}
	rec := post("Kain B")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("produk kedua status = %d, want %d; body=%s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["code"] != "quota_exceeded" || body["resource"] != "products" {
		t.Fatalf("body = %v", body)
	}
	if limit, _ := body["limit"].(float64); limit != 1 {
		t.Fatalf("limit = %v, want 1", body["limit"])
	}
}
