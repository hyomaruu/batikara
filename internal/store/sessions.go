package store

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"time"
)

// SessionTTL adalah umur absolut sesi login yang tersimpan di SQLite.
const SessionTTL = 12 * time.Hour

// Session adalah sesi login baru beserta token CSRF-nya.
type Session struct {
	Token     string
	Username  string
	CSRFToken string
	ExpiresAt time.Time
}

func randomHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func hashSessionToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func formatTime(t time.Time) string {
	return t.UTC().Format(time.RFC3339)
}

// CreateSession membuat sesi baru di SQLite (token disimpan dalam bentuk hash).
func (s *Store) CreateSession(username string) (Session, error) {
	token, err := randomHex(32)
	if err != nil {
		return Session{}, err
	}
	csrf, err := randomHex(32)
	if err != nil {
		return Session{}, err
	}
	now := time.Now().UTC()
	expires := now.Add(SessionTTL)
	err = s.withTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM sessions WHERE expires_at <= ?`, formatTime(now)); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO sessions (token_hash, username, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
			hashSessionToken(token), username, csrf, formatTime(now), formatTime(expires))
		return err
	})
	if err != nil {
		return Session{}, err
	}
	return Session{Token: token, Username: username, CSRFToken: csrf, ExpiresAt: expires}, nil
}

// NewSession membuat sesi baru dan mengembalikan token sesinya saja.
func (s *Store) NewSession(username string) (string, error) {
	sess, err := s.CreateSession(username)
	if err != nil {
		return "", err
	}
	return sess.Token, nil
}

// UserByToken mengembalikan pengguna pemilik sesi yang masih berlaku.
func (s *Store) UserByToken(token string) (User, bool) {
	if token == "" {
		return User{}, false
	}
	var username, expires string
	err := s.db.QueryRow(`SELECT username, expires_at FROM sessions WHERE token_hash = ?`, hashSessionToken(token)).Scan(&username, &expires)
	if err != nil {
		return User{}, false
	}
	if expires <= formatTime(time.Now()) {
		s.DeleteSession(token)
		return User{}, false
	}
	u, found, err := s.FindUser(username)
	if err != nil || !found {
		return User{}, false
	}
	return u, true
}

// VerifyCSRF memeriksa token CSRF terhadap sesi yang masih berlaku.
// valid=false berarti sesi tidak ada/kedaluwarsa; ok=true berarti token cocok.
func (s *Store) VerifyCSRF(token, csrf string) (valid bool, ok bool, err error) {
	if token == "" {
		return false, false, nil
	}
	var stored, expires string
	err = s.db.QueryRow(`SELECT csrf_token, expires_at FROM sessions WHERE token_hash = ?`, hashSessionToken(token)).Scan(&stored, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	if expires <= formatTime(time.Now()) {
		s.DeleteSession(token)
		return false, false, nil
	}
	if csrf == "" {
		return true, false, nil
	}
	return true, subtle.ConstantTimeCompare([]byte(stored), []byte(csrf)) == 1, nil
}

// CSRFToken mengembalikan token CSRF sesi yang masih berlaku, atau "" bila tidak ada.
func (s *Store) CSRFToken(token string) (string, error) {
	if token == "" {
		return "", nil
	}
	var stored, expires string
	err := s.db.QueryRow(`SELECT csrf_token, expires_at FROM sessions WHERE token_hash = ?`, hashSessionToken(token)).Scan(&stored, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if expires <= formatTime(time.Now()) {
		s.DeleteSession(token)
		return "", nil
	}
	return stored, nil
}

// DeleteSession mencabut satu sesi (logout).
func (s *Store) DeleteSession(token string) {
	if token == "" {
		return
	}
	_, _ = s.db.Exec(`DELETE FROM sessions WHERE token_hash = ?`, hashSessionToken(token))
}

// RevokeUserSessions mencabut seluruh sesi milik satu pengguna.
func (s *Store) RevokeUserSessions(username string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE username = ?`, username)
	return err
}

// PruneSessionsKeep menghapus semua sesi kecuali keepToken (bila pemiliknya
// masih ada di daftar pengguna hasil restore).
func (s *Store) PruneSessionsKeep(keepToken string, usernames []string) error {
	keepHash := ""
	if keepToken != "" {
		var uname string
		if err := s.db.QueryRow(`SELECT username FROM sessions WHERE token_hash = ?`, hashSessionToken(keepToken)).Scan(&uname); err == nil && userNameExists(usernames, uname) {
			keepHash = hashSessionToken(keepToken)
		}
	}
	if keepHash != "" {
		_, err := s.db.Exec(`DELETE FROM sessions WHERE token_hash <> ?`, keepHash)
		return err
	}
	_, err := s.db.Exec(`DELETE FROM sessions`)
	return err
}
