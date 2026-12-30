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
}
