package store

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
)

// Tenant slug valid: huruf kecil/angka/-/_ , 2-40 karakter, diawali huruf/angka.
var tenantSlugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{1,39}$`)

// ValidTenantSlug melaporkan apakah slug tenant valid (selain "default" yang reserved).
func ValidTenantSlug(slug string) bool {
	slug = strings.TrimSpace(slug)
	return slug != "" && slug != "default" && tenantSlugRe.MatchString(slug)
}

// TenantRegistry mengelola store per-tenant berbasis folder:
//
//	<root>/            -> tenant "default" (data.db lama, kompatibel)
//	<root>/tenants/<slug>/ -> tenant lain (masing-masing data.db + seed data.json)
type TenantRegistry struct {
	root     string
	platform *sql.DB

	mu     sync.RWMutex
	stores map[string]*Store
}

// NewTenantRegistry membuat registry; tenant default dibuka dari root.
func NewTenantRegistry(root string) (*TenantRegistry, error) {
	r := &TenantRegistry{root: root, stores: map[string]*Store{}}
	def, err := New(filepath.Join(root, "data.json"))
	if err != nil {
		return nil, err
	}
	r.stores["default"] = def
	cleanup := func() {
		for _, st := range r.stores {
			_ = st.Close()
		}
		if r.platform != nil {
			_ = r.platform.Close()
		}
	}
	pdb, err := openPlatformDB(root)
	if err != nil {
		cleanup()
		return nil, err
	}
	r.platform = pdb
	if err := r.insertTenantMetaIfMissing("default", "Default", PlanEnterprise, TenantActive); err != nil {
		cleanup()
		return nil, err
	}
	// Buka tenant yang sudah ada di folder tenants/.
	entries, _ := os.ReadDir(filepath.Join(root, "tenants"))
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		slug := e.Name()
		if !ValidTenantSlug(slug) {
			continue
		}
		st, err := New(filepath.Join(root, "tenants", slug, "data.json"))
		if err != nil {
			cleanup()
			return nil, fmt.Errorf("tenant %s: %w", slug, err)
		}
		r.stores[slug] = st
		if err := r.insertTenantMetaIfMissing(slug, slug, PlanFree, TenantActive); err != nil {
			cleanup()
			return nil, err
		}
	}
	return r, nil
}

// Root mengembalikan direktori root (tenant default).
func (r *TenantRegistry) Root() string { return r.root }

// StoreFor mengembalikan store tenant; slug kosong -> "default".
// Bila tenant tidak dikenal, mengembalikan store default + found=false.
func (r *TenantRegistry) StoreFor(slug string) (*Store, bool) {
	slug = strings.TrimSpace(strings.ToLower(slug))
	if slug == "" {
		slug = "default"
	}
	r.mu.RLock()
	st, ok := r.stores[slug]
	r.mu.RUnlock()
	if ok {
		return st, true
	}
	return r.stores["default"], false
}

// Slugs mengembalikan daftar slug tenant terdaftar (urut).
func (r *TenantRegistry) Slugs() []string {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]string, 0, len(r.stores))
	for s := range r.stores {
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}

// AllStores mengembalikan seluruh store (untuk worker multi-tenant).
func (r *TenantRegistry) AllStores() map[string]*Store {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make(map[string]*Store, len(r.stores))
	for k, v := range r.stores {
		out[k] = v
	}
	return out
}

// CreateTenant membuat tenant baru dengan admin pertama dari kredensial yang diberikan.
// Password di-hash bcrypt lalu ditulis sebagai seed data.json.
func (r *TenantRegistry) CreateTenant(slug, adminUsername, adminName, adminPassword string) (*Store, error) {
	slug = strings.TrimSpace(strings.ToLower(slug))
	if !ValidTenantSlug(slug) {
		return nil, fmt.Errorf("slug tenant tidak valid")
	}
	adminUsername = strings.TrimSpace(adminUsername)
	if adminUsername == "" || strings.ContainsAny(adminUsername, " /") {
		return nil, fmt.Errorf("username admin tidak valid")
	}
	if len(adminPassword) < 6 {
		return nil, fmt.Errorf("password admin minimal 6 karakter")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, exists := r.stores[slug]; exists {
		return nil, ErrDuplicate
	}
	dir := filepath.Join(r.root, "tenants", slug)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return nil, err
	}
	hash, err := HashPasswordBcrypt(adminPassword)
	if err != nil {
		return nil, err
	}
	seed := fmt.Sprintf(`{"users":[{"username":%q,"name":%q,"role":"admin","salt":"","hash":%q}],"products":[],"movements":[]}`+"\n",
		adminUsername, adminName, hash)
	seedPath := filepath.Join(dir, "data.json")
	if err := os.WriteFile(seedPath, []byte(seed), 0644); err != nil {
		return nil, err
	}
	st, err := New(seedPath)
	if err != nil {
		return nil, err
	}
	r.stores[slug] = st
	if err := r.insertTenantMetaIfMissing(slug, adminName, PlanFree, TenantActive); err != nil {
		delete(r.stores, slug)
		_ = st.Close()
		return nil, err
	}
	return st, nil
}

// DeleteTenant menghapus tenant (store, metadata, dan folder data). Tenant default ditolak.
func (r *TenantRegistry) DeleteTenant(slug string) error {
	slug = strings.TrimSpace(strings.ToLower(slug))
	if !ValidTenantSlug(slug) {
		return fmt.Errorf("%w: slug tenant tidak valid", ErrForbidden)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	st, ok := r.stores[slug]
	if !ok {
		return ErrNotFound
	}
	if _, err := r.platform.Exec(`DELETE FROM tenants WHERE slug = ?`, slug); err != nil {
		return err
	}
	delete(r.stores, slug)
	if err := st.Close(); err != nil {
		return err
	}
	dir := filepath.Join(r.root, "tenants", slug)
	if err := os.RemoveAll(dir); err != nil {
		return err
	}
	return nil
}

// Close menutup seluruh store tenant dan platform.db.
func (r *TenantRegistry) Close() error {
	r.mu.RLock()
	defer r.mu.RUnlock()
	var first error
	for _, st := range r.stores {
		if err := st.Close(); err != nil && first == nil {
			first = err
		}
	}
	if r.platform != nil {
		if err := r.platform.Close(); err != nil && first == nil {
			first = err
		}
	}
	return first
}
