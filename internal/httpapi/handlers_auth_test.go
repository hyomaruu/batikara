package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHandleLoginSuccessSetsCookies(t *testing.T) {
	srv, _, _, _ := newAuthTestServer(t)
	req := httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(`{"username":"admin","password":"`+testPassword+`"}`))
	req.RemoteAddr = "10.0.0.1:1234"
	rec := httptest.NewRecorder()
	srv.handleLogin(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var sess, csrf bool
	for _, c := range rec.Result().Cookies() {
		if c.Name == "session" && c.Value != "" {
			sess = true
		}
		if c.Name == "csrf_token" && c.Value != "" {
			csrf = true
		}
	}
	if !sess || !csrf {
		t.Fatalf("cookie sesi/csrf tidak lengkap: %v", rec.Result().Cookies())
	}
	body := decodeBody(t, rec)
	if body["username"] != "admin" || body["role"] != "admin" {
		t.Fatalf("body = %v", body)
	}
	if _, leaked := body["hash"]; leaked {
		t.Fatal("hash bocor di respons login")
	}
}

func TestHandleLoginWrongPasswordThenLockout(t *testing.T) {
	srv, _, _, _ := newAuthTestServer(t)
	do := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(`{"username":"budi","password":"salah123"}`))
		req.RemoteAddr = "10.0.0.2:5555"
		rec := httptest.NewRecorder()
		srv.handleLogin(rec, req)
		return rec
	}
	for i := 0; i < 5; i++ {
		if rec := do(); rec.Code != http.StatusUnauthorized {
			t.Fatalf("percobaan %d status = %d, want 401; body=%s", i+1, rec.Code, rec.Body.String())
		}
	}
	rec := do()
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("setelah 5 gagal status = %d, want 429; body=%s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Fatal("Retry-After kosong saat lockout")
	}
}

func TestHandleLoginMethodNotAllowedAndBadJSON(t *testing.T) {
	srv, _, _, _ := newAuthTestServer(t)
	rec := httptest.NewRecorder()
	srv.handleLogin(rec, httptest.NewRequest(http.MethodGet, "/api/login", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET login status = %d, want 405", rec.Code)
	}
	rec = httptest.NewRecorder()
	srv.handleLogin(rec, httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(`{`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON status = %d, want 400", rec.Code)
	}
}

func TestLogoutClearsSessionAndCookies(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	req := admin.apply(httptest.NewRequest(http.MethodPost, "/api/logout", nil))
	rec := httptest.NewRecorder()
	srv.handleLogout(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	cleared := map[string]bool{}
	for _, c := range rec.Result().Cookies() {
		if c.MaxAge < 0 {
			cleared[c.Name] = true
		}
	}
	if !cleared["session"] || !cleared["csrf_token"] {
		t.Fatalf("cookie tidak dibersihkan: %v", rec.Result().Cookies())
	}
	meReq := admin.apply(httptest.NewRequest(http.MethodGet, "/api/me", nil))
	meRec := httptest.NewRecorder()
	srv.handleMe(meRec, meReq)
	if meRec.Code != http.StatusUnauthorized {
		t.Fatalf("sesi masih valid setelah logout: status = %d", meRec.Code)
	}
}

func TestHandleChangePasswordFlow(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	do := func(body string) *httptest.ResponseRecorder {
		req := admin.apply(httptest.NewRequest(http.MethodPut, "/api/me/password", strings.NewReader(body)))
		rec := httptest.NewRecorder()
		srv.handleChangePassword(rec, req)
		return rec
	}
	if rec := do(`{"old_password":"` + testPassword + `","new_password":"123"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("password pendek status = %d, want 400", rec.Code)
	}
	if rec := do(`{"old_password":"salah123","new_password":"baru12345"}`); rec.Code != http.StatusUnauthorized {
		t.Fatalf("password lama salah status = %d, want 401", rec.Code)
	}
	if rec := do(`{"old_password":"` + testPassword + `","new_password":"baru12345"}`); rec.Code != http.StatusOK {
		t.Fatalf("ganti password status = %d; body=%s", rec.Code, rec.Body.String())
	}
	login := httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(`{"username":"admin","password":"baru12345"}`))
	login.RemoteAddr = "10.0.0.3:1"
	lrec := httptest.NewRecorder()
	srv.handleLogin(lrec, login)
	if lrec.Code != http.StatusOK {
		t.Fatalf("login password baru status = %d; body=%s", lrec.Code, lrec.Body.String())
	}
}

func TestHandleUpdateMeValidation(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	req := admin.apply(httptest.NewRequest(http.MethodPut, "/api/me", strings.NewReader(`{"name":"  "}`)))
	rec := httptest.NewRecorder()
	srv.handleMeDispatch(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("nama kosong status = %d, want 400", rec.Code)
	}
	req = admin.apply(httptest.NewRequest(http.MethodPut, "/api/me", strings.NewReader(`{"name":"Admin Baru"}`)))
	rec = httptest.NewRecorder()
	srv.handleMeDispatch(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("update nama status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if decodeBody(t, rec)["name"] != "Admin Baru" {
		t.Fatalf("nama tidak berubah: %s", rec.Body.String())
	}
}

func TestHandleDataRequiresSession(t *testing.T) {
	srv, _, _, _ := newAuthTestServer(t)
	rec := httptest.NewRecorder()
	srv.handleData(rec, httptest.NewRequest(http.MethodGet, "/api/data", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
}
