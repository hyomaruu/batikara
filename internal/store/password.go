package store

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"strings"

	"golang.org/x/crypto/bcrypt"
)

const bcryptCost = bcrypt.DefaultCost

func hashPassword(password string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(password), bcryptCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// HashPasswordBcrypt mengekspor hash bcrypt untuk seed tenant baru.
func HashPasswordBcrypt(password string) (string, error) {
	return hashPassword(password)
}

func isBcryptHash(hash string) bool {
	return strings.HasPrefix(hash, "$2a$") || strings.HasPrefix(hash, "$2b$") || strings.HasPrefix(hash, "$2y$")
}

// legacyHash meniru format hash lama (SHA-256 + salt) agar akun lama tetap bisa login.
func legacyHash(salt, password string) string {
	sum := sha256.Sum256([]byte(salt + ":" + password))
	return hex.EncodeToString(sum[:])
}

func verifyPassword(u User, password string) bool {
	if isBcryptHash(u.Hash) {
		return bcrypt.CompareHashAndPassword([]byte(u.Hash), []byte(password)) == nil
	}
	return subtle.ConstantTimeCompare([]byte(legacyHash(u.Salt, password)), []byte(u.Hash)) == 1
}

// Authenticate memeriksa kredensial pengguna. Hash lama (SHA-256 + salt)
// yang cocok otomatis di-upgrade ke bcrypt saat login berhasil.
func (s *Store) Authenticate(username, password string) (User, bool, error) {
	u, found, err := s.FindUser(username)
	if err != nil || !found {
		return User{}, false, err
	}
	if !verifyPassword(u, password) {
		return User{}, false, nil
	}
	if !isBcryptHash(u.Hash) {
		newHash, err := hashPassword(password)
		if err != nil {
			return User{}, false, err
		}
		if _, err := s.db.Exec(`UPDATE users SET salt = '', hash = ? WHERE username = ?`, newHash, u.Username); err != nil {
			return User{}, false, err
		}
		u.Salt = ""
		u.Hash = newHash
	}
	return u, true, nil
}
