package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"batikara/internal/store"
)

func redTeamMultiTenantSession(t *testing.T, st *store.Store) authSession {
	t.Helper()
	sess, err := st.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession admin: %v", err)
	}
	return authSession{token: sess.Token, csrf: sess.CSRFToken}
}

func TestRedTeam_UnknownTenantFallback(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, ok := reg.StoreFor("default")
	if !ok {
		t.Fatal("default store tidak ada")
	}
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser default admin: %v", err)
	}
	sess := redTeamMultiTenantSession(t, def)
	if _, err := def.CreateProduct(store.ProductInput{
		Name: "Rahasia Default", Category: "Kain", Stock: 7, Price: 100000,
	}, "admin"); err != nil {
		t.Fatalf("seed produk default: %v", err)
	}

	for _, path := range []string{"/api/data", "/api/v1/api/data"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set(HeaderTenantID, "tenant-hantu")
		req.Header.Set("Cookie", "session="+sess.token)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)

		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s status = %d, want %d; body=%s", path, rec.Code, http.StatusNotFound, rec.Body.String())
		}
		body := rec.Body.String()
		if strings.Contains(body, "Rahasia Default") || strings.Contains(body, `"products"`) {
			t.Fatalf("%s membocorkan data tenant default: %s", path, body)
		}
	}
}

func TestRedTeam_ControlPlaneEscalation(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	acme, ok := reg.StoreFor("acme")
	if !ok {
		t.Fatal("tenant acme tidak ada")
	}
	if allowed, err := acme.HasPermission("admin", store.PermTenantManage); err != nil || !allowed {
		t.Fatalf("admin acme harus punya tenant.manage untuk uji eskalasi; allowed=%v err=%v", allowed, err)
	}
	sess := redTeamMultiTenantSession(t, acme)

	cases := []struct {
		method, path, body string
	}{
		{http.MethodGet, "/api/tenants", ""},
		{http.MethodPost, "/api/tenants", `{"slug":"evil","admin_username":"x","admin_password":"secret123"}`},
		{http.MethodPatch, "/api/tenants/default", `{"accent":"indigo"}`},
		{http.MethodPatch, "/api/tenants/acme", `{"accent":"indigo"}`},
		{http.MethodDelete, "/api/tenants/acme", ""},
	}
	for _, c := range cases {
		req := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body))
		req.Header.Set(HeaderTenantID, "acme")
		req.Header.Set("Cookie", "session="+sess.token)
		req.Header.Set("X-CSRF-Token", sess.csrf)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)

		if rec.Code != http.StatusForbidden {
			t.Fatalf("%s %s status = %d, want %d; body=%s", c.method, c.path, rec.Code, http.StatusForbidden, rec.Body.String())
		}
	}

	for _, slug := range reg.Slugs() {
		if slug == "evil" {
			t.Fatal("tenant evil berhasil dibuat dari tenant non-default")
		}
	}
	if meta, err := reg.Meta("acme"); err != nil || meta.Accent == store.AccentIndigo {
		t.Fatalf("metadata acme berubah: meta=%+v err=%v", meta, err)
	}
}

func TestRedTeam_CrossTenantSessionReplay(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	def, ok := reg.StoreFor("default")
	if !ok {
		t.Fatal("default store tidak ada")
	}
	if _, err := def.CreateUser("admin", "Admin", "admin", "secret123"); err != nil {
		t.Fatalf("CreateUser default admin: %v", err)
	}
	if _, err := def.CreateProduct(store.ProductInput{
		Name: "Rahasia Default", Category: "Kain", Stock: 4, Price: 50000,
	}, "admin"); err != nil {
		t.Fatalf("seed produk default: %v", err)
	}
	acme, _ := reg.StoreFor("acme")
	if _, err := acme.CreateProduct(store.ProductInput{
		Name: "Rahasia Acme", Category: "Kain", Stock: 4, Price: 50000,
	}, "admin"); err != nil {
		t.Fatalf("seed produk acme: %v", err)
	}
	defSess := redTeamMultiTenantSession(t, def)
	acmeSess := redTeamMultiTenantSession(t, acme)

	cases := []struct {
		name, tenant string
		sess         authSession
		method, path string
		body         string
	}{
		{"acme-ke-default-me", "default", acmeSess, http.MethodGet, "/api/me", ""},
		{"acme-ke-default-data", "default", acmeSess, http.MethodGet, "/api/data", ""},
		{"default-ke-acme-me", "acme", defSess, http.MethodGet, "/api/me", ""},
		{"default-ke-acme-data", "acme", defSess, http.MethodGet, "/api/data", ""},
		{"acme-ke-default-mutation", "default", acmeSess, http.MethodPost, "/api/products", `{"name":"Bocor","category":"Kain","stock":1,"min_stock":0}`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body))
			req.Header.Set(HeaderTenantID, c.tenant)
			req.Header.Set("Cookie", "session="+c.sess.token)
			req.Header.Set("X-CSRF-Token", c.sess.csrf)
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			if rec.Code != http.StatusUnauthorized && rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, want 401 atau 403; body=%s", rec.Code, rec.Body.String())
			}
			if strings.Contains(rec.Body.String(), "Rahasia") {
				t.Fatalf("respons membocorkan data tenant: %s", rec.Body.String())
			}
		})
	}
}

func TestRedTeam_CSRFBypass(t *testing.T) {
	srv, st, admin, budi := newAuthTestServer(t)
	cases := []struct {
		name, method, path, body, csrf string
	}{
		{"post-product-no-csrf", http.MethodPost, "/api/products", `{"name":"Bocor","category":"Kain","stock":1,"min_stock":0}`, ""},
		{"post-v1-product-no-csrf", http.MethodPost, "/api/v1/api/products", `{"name":"Bocor V1","category":"Kain","stock":1,"min_stock":0}`, ""},
		{"put-me-wrong-csrf", http.MethodPut, "/api/me", `{"name":"Hacked"}`, "salah"},
		{"delete-user-mismatched-csrf", http.MethodDelete, "/api/users/budi", "", budi.csrf},
		{"patch-order-no-csrf", http.MethodPatch, "/api/orders/1", `{"status":"paid"}`, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body))
			req.Header.Set("Cookie", "session="+admin.token)
			if c.csrf != "" {
				req.Header.Set("X-CSRF-Token", c.csrf)
			}
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			if rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusForbidden, rec.Body.String())
			}
		})
	}

	u, ok, err := st.FindUser("admin")
	if err != nil || !ok || u.Name != "Admin" {
		t.Fatalf("profil admin berubah: user=%+v ok=%v err=%v", u, ok, err)
	}
	if _, ok, err := st.FindUser("budi"); err != nil || !ok {
		t.Fatalf("budi terhapus: ok=%v err=%v", ok, err)
	}
	products, err := st.Products()
	if err != nil {
		t.Fatalf("Products: %v", err)
	}
	if len(products) != 0 {
		t.Fatalf("produk tercipta tanpa CSRF: %+v", products)
	}
}

func TestRedTeam_ConcurrentOrdersNoOversell(t *testing.T) {
	srv, st, admin, _ := newAuthTestServer(t)
	pid := createProductViaHTTP(t, srv, admin, "Kain Race")
	const initialStock = 10
	const attempts = 25

	codes := make(chan int, attempts)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < attempts; i++ {
		i := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			body := fmt.Sprintf(`{"customer":"Race %d","items":[{"product_id":%d,"qty":1}]}`, i, pid)
			req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(body)))
			req.Header.Set("Idempotency-Key", fmt.Sprintf("race-%d", i))
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)
			codes <- rec.Code
		}()
	}
	close(start)
	wg.Wait()
	close(codes)

	created, rejected := 0, 0
	for code := range codes {
		switch code {
		case http.StatusCreated:
			created++
		case http.StatusBadRequest:
			rejected++
		default:
			t.Fatalf("status tak terduga saat race: %d", code)
		}
	}
	if created != initialStock || rejected != attempts-initialStock {
		t.Fatalf("created=%d rejected=%d, want %d/%d", created, rejected, initialStock, attempts-initialStock)
	}
	prod, err := st.FindProduct(pid)
	if err != nil {
		t.Fatalf("FindProduct: %v", err)
	}
	if prod.Stock != 0 {
		t.Fatalf("stok akhir = %d, want 0", prod.Stock)
	}
	if prod.Stock < 0 {
		t.Fatalf("stok negatif: %d", prod.Stock)
	}
	orders, err := st.Orders()
	if err != nil {
		t.Fatalf("Orders: %v", err)
	}
	if len(orders) != initialStock {
		t.Fatalf("jumlah order = %d, want %d", len(orders), initialStock)
	}
}

func TestRedTeam_ConcurrentStockAdjustNeverNegative(t *testing.T) {
	srv, st, admin, _ := newAuthTestServer(t)
	pid := createProductViaHTTP(t, srv, admin, "Kain Stok Race")
	const initialStock = 10
	const attempts = 24

	codes := make(chan int, attempts)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < attempts; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			req := admin.apply(httptest.NewRequest(http.MethodPost,
				fmt.Sprintf("/api/products/%d/stock", pid),
				strings.NewReader(`{"delta":-1,"note":"race"}`)))
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)
			codes <- rec.Code
		}()
	}
	close(start)
	wg.Wait()
	close(codes)

	ok, rejected := 0, 0
	for code := range codes {
		switch code {
		case http.StatusOK:
			ok++
		case http.StatusBadRequest:
			rejected++
		default:
			t.Fatalf("status tak terduga saat race stok: %d", code)
		}
	}
	if ok != initialStock || rejected != attempts-initialStock {
		t.Fatalf("ok=%d rejected=%d, want %d/%d", ok, rejected, initialStock, attempts-initialStock)
	}
	prod, err := st.FindProduct(pid)
	if err != nil {
		t.Fatalf("FindProduct: %v", err)
	}
	if prod.Stock != 0 {
		t.Fatalf("stok akhir = %d, want 0", prod.Stock)
	}
	movements, err := st.Movements(0)
	if err != nil {
		t.Fatalf("Movements: %v", err)
	}
	for _, m := range movements {
		if m.Before < 0 || m.After < 0 {
			t.Fatalf("mutasi stok negatif: %+v", m)
		}
	}
}

func TestRedTeam_ConcurrentProductCreationRespectsQuota(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	const maxProducts = 5
	const attempts = 20
	if _, err := reg.UpdateTenantMeta("acme", store.PlanFree, store.TenantActive, "", &store.PlanLimits{
		MaxProducts: maxProducts, MaxUsers: 3, MaxLocations: 1,
	}); err != nil {
		t.Fatalf("UpdateTenantMeta: %v", err)
	}
	acme, _ := reg.StoreFor("acme")
	sess := redTeamMultiTenantSession(t, acme)

	codes := make(chan int, attempts)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < attempts; i++ {
		i := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			body := fmt.Sprintf(`{"name":"Kain %d","category":"Kain","stock":1,"min_stock":0}`, i)
			req := httptest.NewRequest(http.MethodPost, "/api/products", strings.NewReader(body))
			req.Header.Set(HeaderTenantID, "acme")
			req.Header.Set("Cookie", "session="+sess.token)
			req.Header.Set("X-CSRF-Token", sess.csrf)
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)
			codes <- rec.Code
		}()
	}
	close(start)
	wg.Wait()
	close(codes)

	created, quota := 0, 0
	for code := range codes {
		switch code {
		case http.StatusCreated:
			created++
		case http.StatusForbidden:
			quota++
		default:
			t.Fatalf("status tak terduga saat race kuota: %d", code)
		}
	}
	if created != maxProducts || quota != attempts-maxProducts {
		t.Fatalf("created=%d quota=%d, want %d/%d", created, quota, maxProducts, attempts-maxProducts)
	}
	products, err := acme.Products()
	if err != nil {
		t.Fatalf("Products: %v", err)
	}
	if len(products) != maxProducts {
		t.Fatalf("jumlah produk = %d, want %d", len(products), maxProducts)
	}
}
