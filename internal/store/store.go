package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

const (
	// maxActivities adalah jumlah entri audit terbaru yang dipertahankan.
	maxActivities = 50
	// activityMaxAge adalah umur maksimum entri audit sebelum dipangkas otomatis.
	activityMaxAge = 30 * 24 * time.Hour
)

// Store menyimpan seluruh data (termasuk sesi login) di SQLite (data.db).
type Store struct {
	db       *sql.DB
	dbPath   string
	jsonPath string
	hub      *stockHub
}

// New membuka database SQLite di sebelah file JSON lama.
// Bila database belum ada, isi data.json diimpor sekali dalam satu transaksi
// lalu database dipakai sebagai sumber data. data.json lama tidak diubah.
// Bila database sudah ada, isi data.json diabaikan (data DB yang berlaku).
func New(path string) (*Store, error) {
	jsonPath := path
	dbPath := path
	if strings.EqualFold(filepath.Ext(path), ".json") {
		dbPath = strings.TrimSuffix(path, filepath.Ext(path)) + ".db"
	}

	fresh := false
	if _, err := os.Stat(dbPath); err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
		fresh = true
	}

	db, err := openDB(dbPath)
	if err != nil {
		return nil, err
	}
	fail := func(err error) (*Store, error) {
		_ = db.Close()
		if fresh {
			removeDBFiles(dbPath)
		}
		return nil, err
	}

	s := &Store{
		db:       db,
		dbPath:   dbPath,
		jsonPath: jsonPath,
		hub:      newStockHub(),
	}
	if err := s.migrate(); err != nil {
		return fail(err)
	}
	if fresh {
		b, err := os.ReadFile(jsonPath)
		if err != nil {
			return fail(err)
		}
		var d Data
		if err := json.Unmarshal(b, &d); err != nil {
			return fail(fmt.Errorf("baca %s: %w", jsonPath, err))
		}
		if err := s.importLegacy(d); err != nil {
			return fail(fmt.Errorf("impor %s: %w", jsonPath, err))
		}
	}
	return s, nil
}

// Close menutup koneksi database.
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

// BackupJSON mengekspor seluruh data saat ini dalam format data.json.
func (s *Store) BackupJSON() ([]byte, error) {
	d, err := exportData(s.db)
	if err != nil {
		return nil, err
	}
	b, err := json.MarshalIndent(d, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(b, '\n'), nil
}

// RecordActivity menyimpan satu catatan audit ke SQLite lalu memangkas entri
// yang lebih tua dari activityMaxAge atau di luar maxActivities terbaru.
// Kegagalan audit tidak menggagalkan operasi utama, cukup dicatat ke log.
func (s *Store) RecordActivity(actor, action, detail string) {
	now := time.Now().UTC()
	err := s.withTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT INTO activities (ts, actor, action, detail) VALUES (?, ?, ?, ?)`,
			now.Format(time.RFC3339), actor, action, detail); err != nil {
			return err
		}
		cutoff := now.Add(-activityMaxAge).Format(time.RFC3339)
		if _, err := tx.Exec(`DELETE FROM activities WHERE ts < ?`, cutoff); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM activities WHERE id NOT IN (
			SELECT id FROM activities ORDER BY id DESC LIMIT ?)`, maxActivities)
		return err
	})
	if err != nil {
		log.Printf("store: gagal mencatat aktivitas %q: %v", action, err)
	}
}

// Activities mengembalikan audit trail, terbaru lebih dulu.
func (s *Store) Activities() ([]Activity, error) {
	rows, err := s.db.Query(`SELECT ts, actor, action, detail FROM activities ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Activity, 0)
	for rows.Next() {
		var a Activity
		if err := rows.Scan(&a.TS, &a.Actor, &a.Action, &a.Detail); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// PurgeActivities menghapus seluruh catatan audit dan mengembalikan jumlah baris terhapus.
func (s *Store) PurgeActivities() (int64, error) {
	res, err := s.db.Exec(`DELETE FROM activities`)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
