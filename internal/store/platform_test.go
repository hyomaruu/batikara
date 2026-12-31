package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestPlatformDBPersistence(t *testing.T) {
	dir := t.TempDir()
	seed := `{"users":[],"products":[],"movements":[]}`
	if err := os.WriteFile(filepath.Join(dir, "data.json"), []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	reg, err := NewTenantRegistry(dir)
	if err != nil {
		t.Fatalf("NewTenantRegistry: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "platform.db")); err != nil {
		t.Fatalf("platform.db tidak dibuat: %v", err)
	}
	def, err := reg.Meta("default")
	if err != nil {
		t.Fatalf("Meta default: %v", err)
	}
	if def.Plan != PlanEnterprise || def.Status != TenantActive {
		t.Fatalf("default meta = %+v", def)
	}
	if _, err := reg.CreateTenant("acme", "admin", "Admin", "secret123"); err != nil {
		t.Fatalf("CreateTenant: %v", err)
	}
	meta, err := reg.Meta("acme")
	if err != nil {
		t.Fatalf("Meta acme: %v", err)
	}
	if meta.Plan != PlanFree || meta.Status != TenantActive || meta.MaxProducts != 50 || meta.MaxUsers != 3 || meta.MaxLocations != 1 {
		t.Fatalf("acme meta awal = %+v", meta)
	}
	if _, err := reg.UpdateTenantMeta("default", PlanEnterprise, TenantSuspended, "", nil); !errors.Is(err, ErrForbidden) {
		t.Fatalf("suspend default err = %v, want ErrForbidden", err)
	}
	if _, err := reg.UpdateTenantMeta("acme", PlanPro, TenantSuspended, AccentKeraton, &PlanLimits{MaxProducts: 7, MaxUsers: 2, MaxLocations: 1}); err != nil {
		t.Fatalf("UpdateTenantMeta: %v", err)
	}
	if _, err := reg.UpdateTenantMeta("acme", "", "", "ungu", nil); err == nil {
		t.Fatal("accent invalid harus ditolak")
	}
	if err := reg.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	reg2, err := NewTenantRegistry(dir)
	if err != nil {
		t.Fatalf("reopen NewTenantRegistry: %v", err)
	}
	defer func() { _ = reg2.Close() }()
	got, err := reg2.Meta("acme")
	if err != nil {
		t.Fatalf("Meta acme setelah reopen: %v", err)
	}
	if got.Plan != PlanPro || got.Status != TenantSuspended || got.Accent != AccentKeraton || got.MaxProducts != 7 || got.MaxUsers != 2 || got.MaxLocations != 1 {
		t.Fatalf("meta acme tidak persisten: %+v", got)
	}
}

func TestPlatformDBLegacyAccentMigration(t *testing.T) {
	dir := t.TempDir()
	seed := `{"users":[],"products":[],"movements":[]}`
	if err := os.WriteFile(filepath.Join(dir, "data.json"), []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	legacy, err := openDB(filepath.Join(dir, "platform.db"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`CREATE TABLE tenants (
		slug TEXT PRIMARY KEY,
		name TEXT NOT NULL DEFAULT '',
		plan TEXT NOT NULL DEFAULT 'free',
		status TEXT NOT NULL DEFAULT 'active',
		max_products INTEGER NOT NULL DEFAULT 0,
		max_users INTEGER NOT NULL DEFAULT 0,
		max_locations INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`); err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`INSERT INTO tenants (slug, name, plan, status, created_at, updated_at) VALUES ('default','Default','enterprise','active','now','now')`); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	reg, err := NewTenantRegistry(dir)
	if err != nil {
		t.Fatalf("NewTenantRegistry: %v", err)
	}
	defer func() { _ = reg.Close() }()
	meta, err := reg.Meta("default")
	if err != nil {
		t.Fatalf("Meta: %v", err)
	}
	if meta.Accent != AccentSogan {
		t.Fatalf("accent = %q, want %q", meta.Accent, AccentSogan)
	}
}

func TestUpdateTenantMetaEmptyAccentInherits(t *testing.T) {
	dir := t.TempDir()
	seed := `{"users":[],"products":[],"movements":[]}`
	if err := os.WriteFile(filepath.Join(dir, "data.json"), []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	reg, err := NewTenantRegistry(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reg.Close() }()
	if _, err := reg.CreateTenant("acme", "admin", "Admin", "secret123"); err != nil {
		t.Fatal(err)
	}
	if _, err := reg.UpdateTenantMeta("acme", "", "", AccentIndigo, nil); err != nil {
		t.Fatalf("set accent: %v", err)
	}
	got, err := reg.UpdateTenantMeta("acme", PlanPro, "", "", nil)
	if err != nil {
		t.Fatalf("UpdateTenantMeta: %v", err)
	}
	if got.Accent != AccentIndigo {
		t.Fatalf("accent = %q, want warisan %q", got.Accent, AccentIndigo)
	}
	if got.MaxProducts != 1000 || got.MaxUsers != 15 || got.MaxLocations != 5 {
		t.Fatalf("limit tidak dihitung ulang untuk pro: %+v", got)
	}
}

func TestUpdateTenantMetaDefaultPlanLocked(t *testing.T) {
	dir := t.TempDir()
	seed := `{"users":[],"products":[],"movements":[]}`
	if err := os.WriteFile(filepath.Join(dir, "data.json"), []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	reg, err := NewTenantRegistry(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reg.Close() }()
	if _, err := reg.UpdateTenantMeta("default", PlanFree, "", "", nil); !errors.Is(err, ErrForbidden) {
		t.Fatalf("ubah plan default err = %v, want ErrForbidden", err)
	}
	if _, err := reg.UpdateTenantMeta("default", "", "", "", &PlanLimits{MaxProducts: 5}); !errors.Is(err, ErrForbidden) {
		t.Fatalf("ubah limit default err = %v, want ErrForbidden", err)
	}
	meta, err := reg.UpdateTenantMeta("default", "", "", AccentKeraton, nil)
	if err != nil {
		t.Fatalf("accent default harus boleh: %v", err)
	}
	if meta.Plan != PlanEnterprise || meta.Accent != AccentKeraton {
		t.Fatalf("meta default = %+v", meta)
	}
}

func TestUsageCountsAndStoreQuota(t *testing.T) {
	st, _ := newTestStore(t)
	if _, err := st.CreateProduct(ProductInput{Name: "Kain A", Category: "Kain"}, "admin", 1); err != nil {
		t.Fatalf("CreateProduct pertama: %v", err)
	}
	if _, err := st.CreateProduct(ProductInput{Name: "Kain B", Category: "Kain"}, "admin", 1); !errors.Is(err, ErrQuotaExceeded) {
		t.Fatalf("CreateProduct kedua err = %v, want ErrQuotaExceeded", err)
	}
	usage, err := st.UsageCounts()
	if err != nil {
		t.Fatalf("UsageCounts: %v", err)
	}
	if usage.Products != 1 || usage.Users != 0 || usage.Locations < 1 {
		t.Fatalf("usage = %+v", usage)
	}
	// User kena kuota 0 (=1 existing seed? kosong) lalu dibuat, kedua ditolak.
	if _, err := st.CreateUser("u1", "U1", "admin", "secret123", 1); err != nil {
		t.Fatalf("CreateUser pertama: %v", err)
	}
	if _, err := st.CreateUser("u2", "U2", "admin", "secret123", 1); !errors.Is(err, ErrQuotaExceeded) {
		t.Fatalf("CreateUser kedua err = %v, want ErrQuotaExceeded", err)
	}
	// Location default sudah ada; limit 1 -> create ditolak.
	if _, err := st.CreateLocation(Location{Code: "TK1", Name: "Toko 1", Kind: "toko"}, "admin", 1); !errors.Is(err, ErrQuotaExceeded) {
		t.Fatalf("CreateLocation err = %v, want ErrQuotaExceeded", err)
	}
	// Unlimited (0) tidak pernah ditolak kuota.
	if _, err := st.CreateProduct(ProductInput{Name: "Kain C", Category: "Kain"}, "admin", 0); err != nil {
		t.Fatalf("CreateProduct unlimited: %v", err)
	}
}

func TestTenantMetaLimitsJSON(t *testing.T) {
	m := TenantMeta{Slug: "x", Plan: PlanFree, MaxProducts: 50, MaxUsers: 3, MaxLocations: 1}
	m.ApplyLimits()
	if m.Limits.Products != 50 || m.Limits.Users != 3 || m.Limits.Locations != 1 {
		t.Fatalf("limits = %+v", m.Limits)
	}
}
