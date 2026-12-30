package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"batikara/internal/store"
)

func TestRestoreQuotaExceededReturns403(t *testing.T) {
	srv, reg := newMultiTenantServer(t, "")
	if _, err := reg.UpdateTenantMeta("acme", store.PlanFree, store.TenantActive, "", &store.PlanLimits{
		MaxProducts: 1, MaxUsers: 10, MaxLocations: 1,
	}); err != nil {
		t.Fatalf("UpdateTenantMeta: %v", err)
	}
	hash, err := store.HashPasswordBcrypt("secret123")
	if err != nil {
		t.Fatalf("HashPasswordBcrypt: %v", err)
	}
	st, _ := reg.StoreFor("acme")
	sess, err := st.CreateSession("admin")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	body := `{"confirm":true,"data":{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"","hash":"` + hash + `"}],"products":[` +
		`{"id":1,"name":"A","category":"Kain","stock":1,"min_stock":0,"version":0},` +
		`{"id":2,"name":"B","category":"Kain","stock":1,"min_stock":0,"version":0}` +
		`],"orders":[],"movements":[]}}`
	req := httptest.NewRequest(http.MethodPost, "/api/restore", strings.NewReader(body))
	req.Header.Set(HeaderTenantID, "acme")
	req.Header.Set("Cookie", "session="+sess.Token)
	req.Header.Set("X-CSRF-Token", sess.CSRFToken)
	rec := httptest.NewRecorder()

	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want %d; body=%s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if out["code"] != "quota_exceeded" {
		t.Fatalf("body = %v", out)
	}
}
