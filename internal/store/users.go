package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

func (s *Store) FindUser(username string) (User, bool, error) {
	u, err := getUser(s.db, username)
	if errors.Is(err, ErrNotFound) {
		return User{}, false, nil
	}
	if err != nil {
		return User{}, false, err
	}
	return u, true, nil
}

func (s *Store) Users() ([]User, error) {
	return queryUsers(s.db)
}

// UpdateProfile mengubah nama tampil pengguna yang login.
func (s *Store) UpdateProfile(username, name string) (User, error) {
	var out User
	err := s.withTx(func(tx *sql.Tx) error {
		u, err := getUser(tx, username)
		if err != nil {
			return err
		}
		u.Name = strings.TrimSpace(name)
		if _, err := tx.Exec(`UPDATE users SET name = ? WHERE username = ?`, u.Name, username); err != nil {
			return err
		}
		out = u
		return nil
	})
	if err != nil {
		return User{}, err
	}
	return out, nil
}

// ChangePassword mengganti password pengguna setelah memverifikasi password lama.
// Sesi lain milik pengguna dicabut (kecuali keepToken bila diberikan).
// Mengembalikan ErrForbidden bila password lama salah.
func (s *Store) ChangePassword(username, oldPassword, newPassword, keepToken string) error {
	if len(newPassword) < 6 {
		return fmt.Errorf("password minimal 6 karakter")
	}
	u, found, err := s.FindUser(username)
	if err != nil {
		return err
	}
	if !found {
		return ErrNotFound
	}
	if !verifyPassword(u, oldPassword) {
		return ErrForbidden
	}
	hash, err := hashPassword(newPassword)
	if err != nil {
		return err
	}
	if _, err := s.db.Exec(`UPDATE users SET salt = '', hash = ? WHERE username = ?`, hash, username); err != nil {
		return err
	}
	// Cabut semua sesi pengguna kecuali sesi yang sedang dipakai (keepToken).
	if keepToken != "" {
		keepHash := hashSessionToken(keepToken)
		_, _ = s.db.Exec(`DELETE FROM sessions WHERE username = ? AND token_hash <> ?`, username, keepHash)
	} else {
		_ = s.RevokeUserSessions(username)
	}
	return nil
}

// CreateUser menambahkan pengguna baru dengan password ter-hash bcrypt.
// Peran harus sudah terdaftar di tabel roles (ErrNotFound bila tidak ada).
func (s *Store) CreateUser(username, name, role, password string, maxUsers ...int) (User, error) {
	hash, err := hashPassword(password)
	if err != nil {
		return User{}, err
	}
	u := User{
		Username: username,
		Name:     strings.TrimSpace(name),
		Role:     role,
		Salt:     "",
		Hash:     hash,
	}
	err = s.withTx(func(tx *sql.Tx) error {
		if err := checkQuota(tx, "users", quotaLimit(maxUsers)); err != nil {
			return err
		}
		if _, err := getUser(tx, username); err == nil {
			return ErrDuplicate
		} else if !errors.Is(err, ErrNotFound) {
			return err
		}
		var n int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM roles WHERE name = ?`, role).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return ErrNotFound
		}
		if err := insertUser(tx, u); err != nil {
			if isUniqueViolation(err) {
				return ErrDuplicate
			}
			return err
		}
		return nil
	})
	if err != nil {
		return User{}, err
	}
	return u, nil
}

// DeleteUser menghapus pengguna; actor adalah username yang sedang login.
func (s *Store) DeleteUser(username, actor string) error {
	return s.withTx(func(tx *sql.Tx) error {
		users, err := queryUsers(tx)
		if err != nil {
			return err
		}
		idx := -1
		admins := 0
		for i, u := range users {
			if u.Role == "admin" {
				admins++
			}
			if u.Username == username {
				idx = i
			}
		}
		if idx < 0 {
			return ErrNotFound
		}
		target := users[idx]
		if username == actor || (target.Role == "admin" && admins <= 1) {
			return ErrForbidden
		}
		if _, err := tx.Exec(`DELETE FROM sessions WHERE username = ?`, username); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM users WHERE username = ?`, username)
		return err
	})
}
