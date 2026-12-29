package store

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func newAuthStore(t *testing.T, jsonBody string) (*Store, string) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "data.json")
	if err := os.WriteFile(path, []byte(jsonBody), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st, path
}

func legacySeedJSON() string {
	return `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"abc","hash":"` +
		legacyHash("abc", "admin123") + `"}],"products":[],"movements":[]}`
}

func TestBcryptPasswordAndLegacyUpgrade(t *testing.T) {
	st, _ := newAuthStore(t, legacySeedJSON())

	created, err := st.CreateUser("budi", "Budi", "user", "rahasia123")
	if err != nil {
		t.Fatal(err)
	}
	if created.Salt != "" || !strings.HasPrefix(created.Hash, "$2") {
		t.Fatalf("hash baru bukan bcrypt: salt=%q hash=%.6q", created.Salt, created.Hash)
	}
	if _, ok, err := st.Authenticate("budi", "rahasia123"); err != nil || !ok {
		t.Fatalf("bcrypt benar harus lolos: ok=%v err=%v", ok, err)
	}
	if _, ok, err := st.Authenticate("budi", "salah"); err != nil || ok {
		t.Fatalf("bcrypt salah harus ditolak: ok=%v err=%v", ok, err)
	}

	admin, found, err := st.FindUser("admin")
	if err != nil || !found || admin.Hash != legacyHash("abc", "admin123") {
		t.Fatalf("fixture legacy berubah: %+v found=%v err=%v", admin, found, err)
	}
	upgraded, ok, err := st.Authenticate("admin", "admin123")
	if err != nil || !ok {
		t.Fatalf("legacy cocok harus lolos: ok=%v err=%v", ok, err)
	}
	if upgraded.Salt != "" || !strings.HasPrefix(upgraded.Hash, "$2") {
		t.Fatalf("hash legacy tidak di-upgrade: salt=%q hash=%.6q", upgraded.Salt, upgraded.Hash)
	}
	reloaded, _, err := st.FindUser("admin")
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Hash != upgraded.Hash || reloaded.Salt != "" {
		t.Fatalf("upgrade tidak tersimpan: salt=%q hash=%.6q", reloaded.Salt, reloaded.Hash)
	}
	if _, ok, err := st.Authenticate("admin", "admin123"); err != nil || !ok {
		t.Fatalf("login ulang setelah upgrade harus lolos: ok=%v err=%v", ok, err)
	}
	if _, ok, err := st.Authenticate("admin", "bukan"); err != nil || ok {
		t.Fatalf("password salah setelah upgrade harus ditolak: ok=%v err=%v", ok, err)
	}
}

func TestPersistentSessionsCSRFAndExpiry(t *testing.T) {
	st, path := newAuthStore(t, legacySeedJSON())

	sess, err := st.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}
	if sess.Token == "" || sess.CSRFToken == "" || !sess.ExpiresAt.After(time.Now()) {
		t.Fatalf("sesi tidak valid: %+v", sess)
	}
	if u, ok := st.UserByToken(sess.Token); !ok || u.Username != "admin" {
		t.Fatalf("UserByToken: u=%+v ok=%v", u, ok)
	}
	valid, ok, err := st.VerifyCSRF(sess.Token, sess.CSRFToken)
	if err != nil || !valid || !ok {
		t.Fatalf("CSRF benar: valid=%v ok=%v err=%v", valid, ok, err)
	}
	valid, ok, err = st.VerifyCSRF(sess.Token, "token-salah")
	if err != nil || !valid || ok {
		t.Fatalf("CSRF salah: valid=%v ok=%v err=%v", valid, ok, err)
	}
	valid, ok, err = st.VerifyCSRF("bukan-token", sess.CSRFToken)
	if err != nil || valid || ok {
		t.Fatalf("token asing: valid=%v ok=%v err=%v", valid, ok, err)
	}

	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reloaded.Close() }()
	if _, ok := reloaded.UserByToken(sess.Token); !ok {
		t.Fatal("sesi tidak persisten setelah restart store")
	}

	if _, err := reloaded.db.Exec(`UPDATE sessions SET expires_at = ?`, formatTime(time.Now().Add(-time.Hour))); err != nil {
		t.Fatal(err)
	}
	if _, ok := reloaded.UserByToken(sess.Token); ok {
		t.Fatal("sesi kedaluwarsa harus ditolak")
	}
	var n int
	if err := reloaded.db.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("sesi kedaluwarsa harus dibersihkan: n=%d err=%v", n, err)
	}

	sess2, err := reloaded.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}
	reloaded.DeleteSession(sess2.Token)
	if _, ok := reloaded.UserByToken(sess2.Token); ok {
		t.Fatal("sesi yang dicabut (logout) harus ditolak")
	}
}

func TestLoginLockout(t *testing.T) {
	st, _ := newAuthStore(t, legacySeedJSON())

	locked, _, err := st.LoginLockStatus("admin", "203.0.113.9")
	if err != nil || locked {
		t.Fatalf("awal tidak boleh terkunci: locked=%v err=%v", locked, err)
	}
	for i := 1; i <= 4; i++ {
		failures, lockedNow, err := st.RecordLoginFailure("admin", "203.0.113.9")
		if err != nil || lockedNow || failures != i {
			t.Fatalf("gagal %d: failures=%d locked=%v err=%v", i, failures, lockedNow, err)
		}
	}
	failures, lockedNow, err := st.RecordLoginFailure("admin", "203.0.113.9")
	if err != nil || !lockedNow || failures != 5 {
		t.Fatalf("percobaan ke-5 harus mengunci: failures=%d locked=%v err=%v", failures, lockedNow, err)
	}
	locked, retry, err := st.LoginLockStatus("admin", "203.0.113.9")
	if err != nil || !locked || retry <= 0 || retry > loginLockout {
		t.Fatalf("status kunci: locked=%v retry=%v err=%v", locked, retry, err)
	}
	// IP lain tidak ikut terkunci.
	locked, _, err = st.LoginLockStatus("admin", "198.51.100.4")
	if err != nil || locked {
		t.Fatalf("IP lain ter ikut terkunci: locked=%v err=%v", locked, err)
	}
	if err := st.ResetLoginAttempts("admin", "203.0.113.9"); err != nil {
		t.Fatal(err)
	}
	locked, _, err = st.LoginLockStatus("admin", "203.0.113.9")
	if err != nil || locked {
		t.Fatalf("reset harus membuka kunci: locked=%v err=%v", locked, err)
	}
	// Jendela lewat: hitungan mulai dari 1 lagi.
	for i := 0; i < 5; i++ {
		if _, _, err := st.RecordLoginFailure("admin", "203.0.113.9"); err != nil {
			t.Fatal(err)
		}
	}
	old := formatTime(time.Now().UTC().Add(-loginWindow - time.Hour))
	if _, err := st.db.Exec(`UPDATE login_attempts SET first_at = ?`, old); err != nil {
		t.Fatal(err)
	}
	failures, lockedNow, err = st.RecordLoginFailure("admin", "203.0.113.9")
	if err != nil || lockedNow || failures != 1 {
		t.Fatalf("jendela lewat harus reset: failures=%d locked=%v err=%v", failures, lockedNow, err)
	}
}

func TestGranularRBAC(t *testing.T) {
	st, _ := newAuthStore(t, legacySeedJSON())

	cases := []struct {
		role, perm string
		want       bool
	}{
		{"admin", PermProductWrite, true},
		{"admin", PermUserDelete, true},
		{"admin", PermRoleManage, true},
		{"user", PermProductRead, true},
		{"user", PermOrderCreate, true},
		{"user", PermProductWrite, false},
		{"user", PermOrderStatus, false},
		{"user", PermUserWrite, false},
		{"user", PermActivityPurge, false},
	}
	for _, tc := range cases {
		got, err := st.HasPermission(tc.role, tc.perm)
		if err != nil {
			t.Fatal(err)
		}
		if got != tc.want {
			t.Fatalf("HasPermission(%s,%s)=%v want %v", tc.role, tc.perm, got, tc.want)
		}
	}

	roles, err := st.Roles()
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]Role{}
	for _, r := range roles {
		found[r.Name] = r
	}
	if found["admin"].IsSystem == false || found["user"].IsSystem == false {
		t.Fatalf("admin/user harus peran sistem: %+v", roles)
	}
	if !IsValidPermission(PermProductWrite) || IsValidPermission("tidak.ada") {
		t.Fatal("validasi izin keliru")
	}

	kasir, err := st.CreateRole("kasir", "Kasir", []string{PermProductWrite, PermStockAdjust, PermOrderStatus})
	if err != nil {
		t.Fatal(err)
	}
	if kasir.IsSystem || len(kasir.Permissions) != 3 {
		t.Fatalf("peran kasir salah: %+v", kasir)
	}
	if _, err := st.CreateUser("sari", "Sari", "kasir", "rahasia123"); err != nil {
		t.Fatal(err)
	}
	if got, _ := st.HasPermission("kasir", PermProductWrite); !got {
		t.Fatal("kasir harus bisa tulis produk")
	}
	if got, _ := st.HasPermission("kasir", PermUserDelete); got {
		t.Fatal("kasir tidak boleh hapus pengguna")
	}
	if _, err := st.CreateRole("kasir", "Kasir 2", []string{PermProductRead}); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("peran ganda: err=%v", err)
	}
	if _, err := st.CreateRole("lain", "Lain", []string{"tidak.ada"}); !errors.Is(err, ErrInvalidPermission) {
		t.Fatalf("izin asing: err=%v", err)
	}
	if err := st.DeleteRole("kasir"); !errors.Is(err, ErrRoleInUse) {
		t.Fatalf("hapus peran terpakai: err=%v", err)
	}
	if err := st.DeleteRole("admin"); !errors.Is(err, ErrRoleSystem) {
		t.Fatalf("hapus peran sistem: err=%v", err)
	}
	if _, err := st.UpdateRolePermissions("admin", []string{PermProductRead}); !errors.Is(err, ErrRoleSystem) {
		t.Fatalf("ubah peran sistem: err=%v", err)
	}
	updated, err := st.UpdateRolePermissions("kasir", []string{PermProductRead})
	if err != nil {
		t.Fatal(err)
	}
	if len(updated.Permissions) != 1 || updated.Permissions[0] != PermProductRead {
		t.Fatalf("izin kasir tidak terganti: %+v", updated)
	}
	if _, err := st.CreateRole("temp", "Sementara", []string{PermProductRead}); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteRole("temp"); err != nil {
		t.Fatalf("hapus peran kosong: %v", err)
	}
	if _, err := st.CreateUser("xxx", "XXX", "tidakada", "rahasia123"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("peran tak dikenal: err=%v", err)
	}
}

func TestDeleteUserRevokesSessions(t *testing.T) {
	st, _ := newAuthStore(t, legacySeedJSON())
	if _, err := st.CreateUser("budi", "Budi", "user", "rahasia123"); err != nil {
		t.Fatal(err)
	}
	token, err := st.NewSession("budi")
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := st.UserByToken(token); !ok {
		t.Fatal("sesi budi harus valid sebelum dihapus")
	}
	if err := st.DeleteUser("budi", "admin"); err != nil {
		t.Fatal(err)
	}
	if _, ok := st.UserByToken(token); ok {
		t.Fatal("sesi pengguna terhapus harus dicabut")
	}
}
