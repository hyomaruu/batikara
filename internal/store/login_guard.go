package store

import (
	"database/sql"
	"errors"
	"strings"
	"time"
)

const (
	loginMaxFailures = 5
	loginWindow      = 15 * time.Minute
	loginLockout     = 15 * time.Minute
)

func loginKey(username, ip string) string {
	return strings.ToLower(strings.TrimSpace(username)) + "|" + ip
}

// LoginLockStatus melaporkan apakah kombinasi username+IP sedang terkunci.
func (s *Store) LoginLockStatus(username, ip string) (bool, time.Duration, error) {
	var lockedUntil string
	err := s.db.QueryRow(`SELECT locked_until FROM login_attempts WHERE key = ?`, loginKey(username, ip)).Scan(&lockedUntil)
	if errors.Is(err, sql.ErrNoRows) {
		return false, 0, nil
	}
	if err != nil {
		return false, 0, err
	}
	if lockedUntil == "" {
		return false, 0, nil
	}
	until, err := time.Parse(time.RFC3339, lockedUntil)
	if err != nil {
		return false, 0, nil
	}
	now := time.Now().UTC()
	if now.Before(until) {
		return true, until.Sub(now), nil
	}
	return false, 0, nil
}

// RecordLoginFailure menambah hitungan gagal login; setelah loginMaxFailures
// dalam loginWindow, akun+IP dikunci selama loginLockout.
func (s *Store) RecordLoginFailure(username, ip string) (failures int, locked bool, err error) {
	key := loginKey(username, ip)
	now := time.Now().UTC()
	err = s.withTx(func(tx *sql.Tx) error {
		var firstAt, lockedUntil string
		var cur int
		qerr := tx.QueryRow(`SELECT failures, first_at, locked_until FROM login_attempts WHERE key = ?`, key).Scan(&cur, &firstAt, &lockedUntil)
		fresh := errors.Is(qerr, sql.ErrNoRows)
		if qerr != nil && !fresh {
			return qerr
		}
		first, perr := time.Parse(time.RFC3339, firstAt)
		lockExpired := false
		if lockedUntil != "" {
			if lu, lerr := time.Parse(time.RFC3339, lockedUntil); lerr == nil && !now.Before(lu) {
				lockExpired = true
			}
		}
		if fresh || perr != nil || now.Sub(first) > loginWindow || lockExpired {
			cur = 1
			firstAt = formatTime(now)
			lockedUntil = ""
		} else {
			cur++
		}
		if cur >= loginMaxFailures {
			lockedUntil = formatTime(now.Add(loginLockout))
		}
		if _, err := tx.Exec(`INSERT INTO login_attempts (key, username, ip, failures, first_at, locked_until)
			VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, first_at = excluded.first_at, locked_until = excluded.locked_until`,
			key, username, ip, cur, firstAt, lockedUntil); err != nil {
			return err
		}
		failures = cur
		locked = lockedUntil != ""
		cutoff := formatTime(now.Add(-24 * time.Hour))
		_, err := tx.Exec(`DELETE FROM login_attempts WHERE first_at < ? AND (locked_until = '' OR locked_until < ?)`, cutoff, formatTime(now))
		return err
	})
	if err != nil {
		return 0, false, err
	}
	return failures, locked, nil
}

// ResetLoginAttempts menghapus hitungan gagal setelah login berhasil.
func (s *Store) ResetLoginAttempts(username, ip string) error {
	_, err := s.db.Exec(`DELETE FROM login_attempts WHERE key = ?`, loginKey(username, ip))
	return err
}
