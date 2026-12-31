package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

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

func TestDeleteTenant(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, _ := reg.StoreFor("default")
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	sess, err := def.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	del := func(slug string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodDelete, "/api/tenants/"+slug, nil)
		req.Header.Set("Cookie", "session="+sess.Token)
		req.Header.Set("X-CSRF-Token", sess.CSRFToken)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	if rec := del("acme"); rec.Code != http.StatusOK {
		t.Fatalf("delete acme status = %d, want 200; body=%s", rec.Code, rec.Body.String())
	}
	if _, ok := reg.StoreFor("acme"); ok {
		t.Fatal("tenant acme masih ada di registry")
	}
	if _, err := reg.Meta("acme"); err == nil {
		t.Fatal("metadata acme masih ada")
	}
	if rec := del("acme"); rec.Code != http.StatusNotFound {
		t.Fatalf("delete ulang status = %d, want 404; body=%s", rec.Code, rec.Body.String())
	}
	if rec := del("default"); rec.Code != http.StatusForbidden {
		t.Fatalf("delete default status = %d, want 403; body=%s", rec.Code, rec.Body.String())
	}
}

func TestResolveTenantSlugEdges(t *testing.T) {
	cases := []struct {
		name, base, host, path, header, want string
	}{
		{"tanpa base domain", "", "acme.example.com", "/api/data", "", "default"},
		{"host asing", "example.com", "evil.org", "/api/data", "", "default"},
		{"host tanpa subdomain", "example.com", "example.com", "/api/data", "", "default"},
		{"subdomain sama dengan base", "example.com", ".example.com", "/api/data", "", "default"},
		{"subdomain huruf besar + port", "example.com", "ACME.Example.COM:8080", "/api/data", "", "acme"},
		{"trailing dot", "example.com", "acme.example.com.", "/api/data", "", "acme"},
		{"header menang atas subdomain", "example.com", "acme.example.com", "/api/data", "lain", "lain"},
		{"query tenant hanya /api/events", "example.com", "example.com", "/api/events", "", "default"},
		{"query tenant /api/events", "example.com", "example.com", "/api/events?tenant=acme", "", "acme"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			srv, _ := newMultiTenantServer(t, c.base)
			req := httptest.NewRequest(http.MethodGet, c.path, nil)
			req.Host = c.host
			if c.header != "" {
				req.Header.Set(HeaderTenantID, c.header)
			}
			if got := srv.resolveTenantSlug(req); got != c.want {
				t.Fatalf("slug = %q, want %q", got, c.want)
			}
		})
	}
}

func TestTenantsListPagination(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	for _, slug := range []string{"beta", "gamma"} {
		if _, err := reg.CreateTenant(slug, "admin", "Admin", "secret123"); err != nil {
			t.Fatalf("CreateTenant %s: %v", slug, err)
		}
	}
	def, _ := reg.StoreFor("default")
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	sess, err := def.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	get := func(q string) map[string]any {
		req := httptest.NewRequest(http.MethodGet, "/api/tenants"+q, nil)
		req.Header.Set("Cookie", "session="+sess.Token)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
		}
		var out map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode: %v", err)
		}
		return out
	}
	all := get("")
	if total, _ := all["total"].(float64); total != 4 {
		t.Fatalf("total = %v, want 4", all["total"])
	}
	if l, _ := all["tenants"].([]any); len(l) != 4 {
		t.Fatalf("tenants = %v", all["tenants"])
	}
	page := get("?limit=2&offset=2")
	ts, _ := page["tenants"].([]any)
	if len(ts) != 2 || ts[0] != "default" || ts[1] != "gamma" {
		t.Fatalf("page = %v", page["tenants"])
	}
	if off, _ := page["offset"].(float64); off != 2 {
		t.Fatalf("offset = %v", page["offset"])
	}
	metas, _ := page["metadata"].([]any)
	if len(metas) != 2 {
		t.Fatalf("metadata page len = %d", len(metas))
	}
	tail := get("?limit=10&offset=10")
	if tailList, _ := tail["tenants"].([]any); len(tailList) != 0 {
		t.Fatalf("offset lewat total = %v", tail["tenants"])
	}
}

func TestMetricsPrefixAndInFlight(t *testing.T) {
	srv, _ := newMultiTenantServer(t, "")
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	m := httptest.NewRecorder()
	srv.Handler().ServeHTTP(m, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if m.Code != http.StatusOK {
		t.Fatalf("status = %d", m.Code)
	}
	body := m.Body.String()
	if !strings.Contains(body, "batikara_http_requests_total ") {
		t.Fatalf("prefix batikara hilang: %s", body)
	}
	if strings.Contains(body, "web_json_login_") {
		t.Fatalf("prefix lama masih ada: %s", body)
	}
	if !strings.Contains(body, "batikara_http_in_flight 1") {
		t.Fatalf("in_flight saat /metrics = 1 (request itu sendiri): %s", body)
	}
	if v := srv.metrics.inFlight.Load(); v != 0 {
		t.Fatalf("inFlight = %d setelah /metrics, want 0", v)
	}

	var seen int64
	block := make(chan struct{})
	h := srv.requestLogger(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = srv.metrics.inFlight.Load()
		close(block)
	}))
	go h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/healthz", nil))
	select {
	case <-block:
	case <-time.After(5 * time.Second):
		t.Fatal("handler tidak dipanggil")
	}
	deadline := time.Now().Add(5 * time.Second)
	for srv.metrics.inFlight.Load() != 0 {
		if time.Now().After(deadline) {
			t.Fatalf("inFlight = %d setelah request selesai", srv.metrics.inFlight.Load())
		}
		time.Sleep(5 * time.Millisecond)
	}
	if seen != 1 {
		t.Fatalf("inFlight saat request = %d, want 1", seen)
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

func TestPatchTenantV1AndContractJSON(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, _ := reg.StoreFor("default")
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	sess, err := def.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	// /api/v1 patch plan pro -> 200 + limits nested kontrak.
	req := httptest.NewRequest(http.MethodPatch, "/api/v1/api/tenants/acme", strings.NewReader(`{"plan":"pro"}`))
	req.Header.Set("Cookie", "session="+sess.Token)
	req.Header.Set("X-CSRF-Token", sess.CSRFToken)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("v1 patch status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if out["slug"] != "acme" || out["plan"] != store.PlanPro {
		t.Fatalf("payload = %v", out)
	}
	if lim, _ := out["limits"].(map[string]any); lim == nil || lim["products"] != float64(1000) || lim["users"] != float64(15) || lim["locations"] != float64(5) {
		t.Fatalf("limits = %v", out["limits"])
	}
	// Suspend default -> 400.
	req = httptest.NewRequest(http.MethodPatch, "/api/tenants/default", strings.NewReader(`{"status":"suspended"}`))
	req.Header.Set("Cookie", "session="+sess.Token)
	req.Header.Set("X-CSRF-Token", sess.CSRFToken)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("suspend default status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	// GET /api/tenants metadata memuat plan/status/limits.
	req = httptest.NewRequest(http.MethodGet, "/api/tenants", nil)
	req.Header.Set("Cookie", "session="+sess.Token)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list status = %d; body=%s", rec.Code, rec.Body.String())
	}
	out = map[string]any{}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode list: %v", err)
	}
	metas, _ := out["metadata"].([]any)
	found := false
	for _, m := range metas {
		mm, _ := m.(map[string]any)
		if mm != nil && mm["slug"] == "acme" {
			found = true
			if mm["plan"] != store.PlanPro || mm["status"] == nil {
				t.Fatalf("metadata acme = %v", mm)
			}
			if lim, _ := mm["limits"].(map[string]any); lim == nil || lim["products"] != float64(1000) {
				t.Fatalf("metadata limits = %v", mm["limits"])
			}
		}
	}
	if !found {
		t.Fatalf("acme tidak ada di metadata list: %v", out["metadata"])
	}
	// Workspace kontrak nested limits+usage.
	st, _ := reg.StoreFor("acme")
	sessA, err := st.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession acme: %v", err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/workspace", nil)
	req.Header.Set(HeaderTenantID, "acme")
	req.Header.Set("Cookie", "session="+sessA.Token)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("workspace status = %d; body=%s", rec.Code, rec.Body.String())
	}
	out = map[string]any{}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode workspace: %v", err)
	}
	if lim, _ := out["limits"].(map[string]any); lim == nil || lim["products"] != float64(1000) {
		t.Fatalf("workspace limits = %v", out["limits"])
	}
	if usage, _ := out["usage"].(map[string]any); usage == nil || usage["products"] == nil {
		t.Fatalf("workspace usage = %v", out["usage"])
	}
}
