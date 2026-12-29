package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Tipe job yang didukung worker.
const (
	JobReportDaily = "report.daily"
	JobStockLow    = "stock.low"
	JobReportRecap = "report.recap"
)

// Status job.
const (
	JobPending = "pending"
	JobRunning = "running"
	JobDone    = "done"
	JobFailed  = "failed"
)

// Job adalah satu tugas async yang disimpan di DB (antrean persisten).
type Job struct {
	ID          int64  `json:"id"`
	Type        string `json:"type"`
	Payload     string `json:"payload"`
	Status      string `json:"status"`
	Attempts    int    `json:"attempts"`
	MaxAttempts int    `json:"max_attempts"`
	LastError   string `json:"last_error,omitempty"`
	Result      string `json:"result,omitempty"`
	CreatedBy   string `json:"created_by"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

// Result adalah ringkasan eksekusi job (disimpan sebagai JSON di kolom result).
type Result struct {
	Detail string `json:"detail"`
	Count  int    `json:"count"`
}

// ValidJobType melaporkan apakah tipe job dikenal.
func ValidJobType(t string) bool {
	switch t {
	case JobReportDaily, JobStockLow, JobReportRecap:
		return true
	}
	return false
}

func scanJob(row interface{ Scan(dest ...any) error }) (Job, error) {
	var j Job
	err := row.Scan(&j.ID, &j.Type, &j.Payload, &j.Status, &j.Attempts, &j.MaxAttempts, &j.LastError, &j.Result, &j.CreatedBy, &j.CreatedAt, &j.UpdatedAt)
	return j, err
}

const jobCols = `id, type, payload, status, attempts, max_attempts, last_error, result, created_by, created_at, updated_at`

// EnqueueJob menambahkan job baru ke antrean.
func (s *Store) EnqueueJob(ctx context.Context, jobType, payload, createdBy string) (Job, error) {
	if !ValidJobType(jobType) {
		return Job{}, fmt.Errorf("tipe job tidak dikenal: %s", jobType)
	}
	if payload == "" {
		payload = "{}"
	}
	now := formatTime(time.Now())
	var id int64
	err := s.withTx(func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `INSERT INTO jobs (type, payload, status, attempts, max_attempts, created_by, created_at, updated_at)
			VALUES (?, ?, 'pending', 0, 3, ?, ?, ?)`, jobType, payload, createdBy, now, now)
		if err != nil {
			return err
		}
		id, err = res.LastInsertId()
		return err
	})
	if err != nil {
		return Job{}, err
	}
	j, found, err := s.JobByID(ctx, id)
	if err != nil || !found {
		return Job{}, err
	}
	return j, nil
}

// JobByID mengambil satu job berdasarkan ID.
func (s *Store) JobByID(ctx context.Context, id int64) (Job, bool, error) {
	j, err := scanJob(s.db.QueryRowContext(ctx, `SELECT `+jobCols+` FROM jobs WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Job{}, false, nil
	}
	if err != nil {
		return Job{}, false, err
	}
	return j, true, nil
}

// Jobs mengembalikan daftar job terbaru lebih dulu (maks limit; 0 = semua, dibatasi 200).
func (s *Store) Jobs(limit int) ([]Job, error) {
	if limit <= 0 || limit > 200 {
		limit = 200
	}
	rows, err := s.db.Query(`SELECT `+jobCols+` FROM jobs ORDER BY id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Job, 0)
	for rows.Next() {
		j, err := scanJob(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, j)
	}
	return out, rows.Err()
}

// ClaimNextJob mengambil job pending tertua dan menandainya running (atomik dalam tx).
// Mengembalikan found=false bila antrean kosong.
func (s *Store) ClaimNextJob(ctx context.Context) (Job, bool, error) {
	var claimed Job
	found := false
	err := s.withTx(func(tx *sql.Tx) error {
		var id int64
		err := tx.QueryRowContext(ctx, `SELECT id FROM jobs WHERE status = 'pending' ORDER BY created_at, id LIMIT 1`).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		now := formatTime(time.Now())
		if _, err := tx.ExecContext(ctx, `UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ?`, now, id); err != nil {
			return err
		}
		j, err := scanJob(tx.QueryRowContext(ctx, `SELECT `+jobCols+` FROM jobs WHERE id = ?`, id))
		if err != nil {
			return err
		}
		claimed = j
		found = true
		return nil
	})
	return claimed, found, err
}

// CompleteJob menandai job selesai dengan hasil JSON.
func (s *Store) CompleteJob(ctx context.Context, id int64, result string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE jobs SET status = 'done', result = ?, last_error = '', updated_at = ? WHERE id = ?`,
		result, formatTime(time.Now()), id)
	return err
}

// FailJob mencatat kegagalan; job kembali ke pending bila percobaan belum habis,
// selain itu ditandai failed permanen.
func (s *Store) FailJob(ctx context.Context, id int64, cause error) error {
	msg := ""
	if cause != nil {
		msg = cause.Error()
	}
	var attempts, maxA int
	err := s.db.QueryRowContext(ctx, `SELECT attempts, max_attempts FROM jobs WHERE id = ?`, id).Scan(&attempts, &maxA)
	if err != nil {
		return err
	}
	attempts++
	status := JobPending
	if attempts >= maxA {
		status = JobFailed
	}
	_, err = s.db.ExecContext(ctx, `UPDATE jobs SET status = ?, attempts = ?, last_error = ?, updated_at = ? WHERE id = ?`,
		status, attempts, msg, formatTime(time.Now()), id)
	return err
}

// RequeueStale mengembalikan job 'running' yang tertinggal (crash) ke pending.
func (s *Store) RequeueStale(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `UPDATE jobs SET status = 'pending', updated_at = ? WHERE status = 'running'`, formatTime(time.Now()))
	return err
}

// PendingJobs menghitung jumlah job pending (untuk metrics).
func (s *Store) PendingJobs() (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE status = 'pending'`).Scan(&n)
	return n, err
}

var _ = strings.TrimSpace
