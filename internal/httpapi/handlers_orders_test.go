package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHandleCreateOrderPermissionDeniedSingleResponse(t *testing.T) {
	srv := New(nil, "")
	req := httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(`{}`))
	rec := httptest.NewRecorder()

	srv.handleCreateOrder(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusUnauthorized)
	}
	var first map[string]string
	dec := json.NewDecoder(rec.Body)
	if err := dec.Decode(&first); err != nil {
		t.Fatalf("decode first body: %v", err)
	}
	if first["error"] != "belum login" {
		t.Fatalf("error = %q, want %q", first["error"], "belum login")
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		t.Fatalf("response body has extra JSON (double write): %v (%v)", err, extra)
	}
}
