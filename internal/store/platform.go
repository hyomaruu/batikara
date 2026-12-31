package store

import (
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"
	"time"
)

const (
	PlanFree       = "free"
	PlanPro        = "pro"
	PlanEnterprise = "enterprise"

	TenantActive    = "active"
	TenantSuspended = "suspended"

	AccentSogan      = "sogan"
	AccentIndigo     = "indigo"
	AccentPekalongan = "pekalongan"
	AccentKeraton    = "keraton"
)

func ValidAccent(accent string) bool {
	switch accent {
	case AccentSogan, AccentIndigo, AccentPekalongan, AccentKeraton:
		return true
	}
	return false
}

// PlanLimits adalah batas kuota satu paket; nilai 0 berarti unlimited.
type PlanLimits struct {
	MaxProducts  int `json:"max_products"`
	MaxUsers     int `json:"max_users"`
	MaxLocations int `json:"max_locations"`
}

// LimitsForPlan mengembalikan batas kuota preset paket.
func LimitsForPlan(plan string) PlanLimits {
	switch strings.ToLower(strings.TrimSpace(plan)) {
	case PlanPro:
		return PlanLimits{MaxProducts: 1000, MaxUsers: 15, MaxLocations: 5}
	case PlanEnterprise:
		return PlanLimits{MaxProducts: 0, MaxUsers: 0, MaxLocations: 0}
	default:
		return PlanLimits{MaxProducts: 50, MaxUsers: 3, MaxLocations: 1}
	}
}

// TenantMeta adalah metadata kontrol-plane satu tenant di platform.db.
type TenantMeta struct {
	Slug      string `json:"slug"`
	Name      string `json:"name"`
	Plan      string `json:"plan"`
	Status    string `json:"status"`
	Limits    Limits `json:"limits"`
	Accent    string `json:"accent,omitempty"`
	CreatedAt string `json:"created_at,omitempty"`
	UpdatedAt string `json:"updated_at,omitempty"`
	// Bidang legacy untuk pembaca internal; sinkron dari Limits lewat ApplyLimits.
	MaxProducts  int `json:"-"`
	MaxUsers     int `json:"-"`
	MaxLocations int `json:"-"`
}

// Limits adalah kuota tenant dalam format kontrak API (0 = unlimited).
type Limits struct {
	Products  int `json:"products"`
	Users     int `json:"users"`
	Locations int `json:"locations"`
}

// ApplyLimits menyinkronkan Limits ke bidang legacy.
func (m *TenantMeta) ApplyLimits() {
	m.Limits = Limits{Products: m.MaxProducts, Users: m.MaxUsers, Locations: m.MaxLocations}
}

func metaFromRow(slug, name, plan, status, accent string, maxP, maxU, maxL int, createdAt, updatedAt string) TenantMeta {
	m := TenantMeta{
		Slug: slug, Name: name, Plan: plan, Status: status, Accent: accent,
		CreatedAt: createdAt, UpdatedAt: updatedAt,
		MaxProducts: maxP, MaxUsers: maxU, MaxLocations: maxL,
	}
	m.ApplyLimits()
	return m
}

// UsageCounts adalah pemakaian sumber daya tenant saat ini.
type UsageCounts struct {
	Products  int `json:"products"`
	Users     int `json:"users"`
	Locations int `json:"locations"`
}

func openPlatformDB(root string) (*sql.DB, error) {
	db, err := openDB(filepath.Join(root, "platform.db"))
	if err != nil {
		return nil, err
	}
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS tenants (
		slug TEXT PRIMARY KEY,
		name TEXT NOT NULL DEFAULT '',
		plan TEXT NOT NULL DEFAULT 'free',
		status TEXT NOT NULL DEFAULT 'active',
		accent TEXT NOT NULL DEFAULT 'sogan',
		max_products INTEGER NOT NULL DEFAULT 0,
		max_users INTEGER NOT NULL DEFAULT 0,
		max_locations INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`); err != nil {
		_ = db.Close()
		return nil, err
	}
	if _, err := db.Exec(`SELECT accent FROM tenants LIMIT 1`); err != nil {
		if _, alterErr := db.Exec(`ALTER TABLE tenants ADD COLUMN accent TEXT NOT NULL DEFAULT 'sogan'`); alterErr != nil {
			_ = db.Close()
			return nil, alterErr
		}
	}
	return db, nil
}

func validPlan(plan string) bool {
	return plan == PlanFree || plan == PlanPro || plan == PlanEnterprise
}

func validTenantStatus(status string) bool {
	return status == TenantActive || status == TenantSuspended
}

func (r *TenantRegistry) insertTenantMetaIfMissing(slug, name, plan, status string) error {
	if r.platform == nil {
		return fmt.Errorf("platform db belum dibuka")
	}
	lim := LimitsForPlan(plan)
	now := time.Now().UTC().Format(time.RFC3339)
	if strings.TrimSpace(name) == "" {
		name = slug
	}
	_, err := r.platform.Exec(`INSERT OR IGNORE INTO tenants
		(slug, name, plan, status, max_products, max_users, max_locations, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		slug, name, plan, status, lim.MaxProducts, lim.MaxUsers, lim.MaxLocations, now, now)
	return err
}

// Meta membaca metadata satu tenant.
func (r *TenantRegistry) Meta(slug string) (TenantMeta, error) {
	slug = strings.TrimSpace(strings.ToLower(slug))
	if slug == "" {
		slug = "default"
	}
	if r.platform == nil {
		return TenantMeta{}, ErrNotFound
	}
	var slug_, name_, plan_, status_, accent_, createdAt_, updatedAt_ string
	var maxP, maxU, maxL int
	err := r.platform.QueryRow(`SELECT slug, name, plan, status, accent, max_products, max_users, max_locations, created_at, updated_at
		FROM tenants WHERE slug = ?`, slug).Scan(
		&slug_, &name_, &plan_, &status_, &accent_, &maxP, &maxU, &maxL, &createdAt_, &updatedAt_)
	if err == sql.ErrNoRows {
		return TenantMeta{}, ErrNotFound
	}
	if err != nil {
		return TenantMeta{}, err
	}
	return metaFromRow(slug_, name_, plan_, status_, accent_, maxP, maxU, maxL, createdAt_, updatedAt_), nil
}

// ListMeta mengembalikan metadata semua tenant (urut slug).
func (r *TenantRegistry) ListMeta() ([]TenantMeta, error) {
	if r.platform == nil {
		return []TenantMeta{}, nil
	}
	rows, err := r.platform.Query(`SELECT slug, name, plan, status, accent, max_products, max_users, max_locations, created_at, updated_at
		FROM tenants ORDER BY slug`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]TenantMeta, 0)
	for rows.Next() {
		var slug_, name_, plan_, status_, accent_, createdAt_, updatedAt_ string
		var maxP, maxU, maxL int
		if err := rows.Scan(&slug_, &name_, &plan_, &status_, &accent_, &maxP, &maxU, &maxL, &createdAt_, &updatedAt_); err != nil {
			return nil, err
		}
		out = append(out, metaFromRow(slug_, name_, plan_, status_, accent_, maxP, maxU, maxL, createdAt_, updatedAt_))
	}
	return out, rows.Err()
}

// UpdateTenantMeta memperbarui plan/status dan opsional override limit tenant.
// String kosong mempertahankan nilai lama; limits nil memakai preset plan baru
// bila plan berubah, atau mempertahankan limit lama bila plan tetap.
func (r *TenantRegistry) UpdateTenantMeta(slug, plan, status, accent string, limits *PlanLimits) (TenantMeta, error) {
	slug = strings.TrimSpace(strings.ToLower(slug))
	if slug == "" {
		slug = "default"
	}
	cur, err := r.Meta(slug)
	if err != nil {
		return TenantMeta{}, err
	}
	if plan == "" {
		plan = cur.Plan
	}
	plan = strings.ToLower(strings.TrimSpace(plan))
	if !validPlan(plan) {
		return TenantMeta{}, fmt.Errorf("plan tidak valid: %q", plan)
	}
	if status == "" {
		status = cur.Status
	}
	status = strings.ToLower(strings.TrimSpace(status))
	if !validTenantStatus(status) {
		return TenantMeta{}, fmt.Errorf("status tidak valid: %q", status)
	}
	if slug == "default" {
		if status == TenantSuspended {
			return TenantMeta{}, fmt.Errorf("%w: tenant default tidak dapat dinonaktifkan", ErrForbidden)
		}
		if plan != cur.Plan || (limits != nil && (limits.MaxProducts != cur.MaxProducts || limits.MaxUsers != cur.MaxUsers || limits.MaxLocations != cur.MaxLocations)) {
			return TenantMeta{}, fmt.Errorf("%w: paket dan kuota tenant default tidak dapat diubah", ErrForbidden)
		}
	}
	if accent == "" {
		accent = cur.Accent
	}
	accent = strings.ToLower(strings.TrimSpace(accent))
	if !ValidAccent(accent) {
		return TenantMeta{}, fmt.Errorf("accent tidak valid: %q", accent)
	}
	next := cur
	next.Plan = plan
	next.Status = status
	next.Accent = accent
	if limits != nil {
		if limits.MaxProducts < 0 || limits.MaxUsers < 0 || limits.MaxLocations < 0 {
			return TenantMeta{}, fmt.Errorf("batas kuota tidak boleh negatif")
		}
		next.MaxProducts = limits.MaxProducts
		next.MaxUsers = limits.MaxUsers
		next.MaxLocations = limits.MaxLocations
	} else if plan != cur.Plan {
		lim := LimitsForPlan(plan)
		next.MaxProducts = lim.MaxProducts
		next.MaxUsers = lim.MaxUsers
		next.MaxLocations = lim.MaxLocations
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := r.platform.Exec(`UPDATE tenants SET plan = ?, status = ?, accent = ?, max_products = ?, max_users = ?, max_locations = ?, updated_at = ? WHERE slug = ?`,
		next.Plan, next.Status, next.Accent, next.MaxProducts, next.MaxUsers, next.MaxLocations, now, slug); err != nil {
		return TenantMeta{}, err
	}
	next.UpdatedAt = now
	next.ApplyLimits()
	return next, nil
}

// UsageCounts menghitung pemakaian produk, user, dan lokasi tenant.
func (s *Store) UsageCounts() (UsageCounts, error) {
	var u UsageCounts
	err := s.db.QueryRow(`SELECT
		(SELECT COUNT(*) FROM products),
		(SELECT COUNT(*) FROM users),
		(SELECT COUNT(*) FROM locations)`).Scan(&u.Products, &u.Users, &u.Locations)
	if err != nil {
		return UsageCounts{}, err
	}
	return u, nil
}

func quotaLimit(limits []int) int {
	if len(limits) == 0 {
		return 0
	}
	return limits[0]
}

func checkQuota(tx *sql.Tx, table string, limit int) error {
	if limit <= 0 {
		return nil
	}
	var n int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil {
		return err
	}
	if n >= limit {
		return ErrQuotaExceeded
	}
	return nil
}
