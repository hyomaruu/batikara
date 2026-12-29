package store

import (
	"context"
	"database/sql"
	"time"
)

// Ping memeriksa koneksi database masih hidup (untuk /readyz).
func (s *Store) Ping(ctx context.Context) error {
	if s == nil || s.db == nil {
		return sql.ErrConnDone
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	return s.db.PingContext(ctx)
}

// Stats mengembalikan statistik SQLite ringkas untuk metrics/health.
func (s *Store) Stats() (int, error) {
	if s == nil || s.db == nil {
		return 0, sql.ErrConnDone
	}
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE status = 'pending'`).Scan(&n); err != nil {
		return 0, err
	}
	return n, nil
}
