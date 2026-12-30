package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"batikara/internal/store"
)

const testPassword = "secret123"

// newAuthTestServer membuat Server dengan seed data.json berisi admin (role admin)
// dan user biasa "budi" (role user), mengembalikan srv + store + sesi admin + sesi user.
type authSession struct {
	token, csrf string
}

func (s authSession) apply(r *http.Request) *http.Request {
	r.Header.Set("Cookie", "session="+s.token)
	r.Header.Set("X-CSRF-Token", s.csrf)
	return r
}

func newAuthTestServer(t *testing.T) (*Server, *store.Store, authSession, authSession) {
	t.Helper()
	dir := t.TempDir()
	hash, err := store.HashPasswordBcrypt(testPassword)
	if err != nil {
		t.Fatalf("HashPasswordBcrypt: %v", err)
	}
	seed := `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"","hash":"` + hash + `"}],"products":[],"movements":[]}`
	seedPath := filepath.Join(dir, "data.json")
	if err := os.WriteFile(seedPath, []byte(seed), 0644); err != nil {
		t.Fatalf("write seed: %v", err)
	}
	st, err := store.New(seedPath)
	if err != nil {
		t.Fatalf("store.New: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if _, err := st.CreateUser("budi", "Budi", "user", testPassword); err != nil {
		t.Fatalf("CreateUser budi: %v", err)
	}
	srv := New(st, dir)
	mk := func(u string) authSession {
		sess, err := st.CreateSession(u)
		if err != nil {
			t.Fatalf("CreateSession %s: %v", u, err)
		}
		return authSession{token: sess.Token, csrf: sess.CSRFToken}
	}
	return srv, st, mk("admin"), mk("budi")
}

func decodeBody(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode body: %v; raw=%s", err, rec.Body.String())
	}
	return out
}
