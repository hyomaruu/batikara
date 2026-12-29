package store

import (
	"database/sql"
	"errors"
	"sort"
	"time"
)

// Permission per aksi yang dapat diberikan ke sebuah peran (role).
const (
	PermProductRead     = "product.read"
	PermProductWrite    = "product.write"
	PermProductDelete   = "product.delete"
	PermStockAdjust     = "stock.adjust"
	PermOrderRead       = "order.read"
	PermOrderCreate     = "order.create"
	PermOrderStatus     = "order.status"
	PermUserRead        = "user.read"
	PermUserWrite       = "user.write"
	PermUserDelete      = "user.delete"
	PermRoleManage      = "role.manage"
	PermReportRead      = "report.read"
	PermBackupExport    = "backup.export"
	PermBackupRestore   = "backup.restore"
	PermActivityRead    = "activity.read"
	PermActivityPurge   = "activity.purge"
	PermLocationRead    = "location.read"
	PermLocationWrite   = "location.write"
	PermStockTransfer   = "stock.transfer"
	PermPurchaseRead    = "purchase.read"
	PermPurchaseWrite   = "purchase.write"
	PermCustomerRead    = "customer.read"
	PermCustomerWrite   = "customer.write"
	PermReceivableRead  = "receivable.read"
	PermReceivableWrite = "receivable.write"
	PermReturnWrite     = "return.write"
	PermReportPL        = "report.pl"
	PermTenantManage    = "tenant.manage"
)

var allPermissions = []string{
	PermProductRead, PermProductWrite, PermProductDelete, PermStockAdjust,
	PermOrderRead, PermOrderCreate, PermOrderStatus,
	PermUserRead, PermUserWrite, PermUserDelete, PermRoleManage,
	PermReportRead, PermBackupExport, PermBackupRestore,
	PermActivityRead, PermActivityPurge,
	PermLocationRead, PermLocationWrite, PermStockTransfer,
	PermPurchaseRead, PermPurchaseWrite,
	PermCustomerRead, PermCustomerWrite,
	PermReceivableRead, PermReceivableWrite,
	PermReturnWrite, PermReportPL, PermTenantManage,
}

var (
	// ErrInvalidPermission menandai izin yang tidak dikenal.
	ErrInvalidPermission = errors.New("izin tidak dikenal")
	// ErrRoleSystem menandai upaya mengubah/menghapus peran sistem.
	ErrRoleSystem = errors.New("peran sistem tidak dapat diubah")
	// ErrRoleInUse menandai peran yang masih dipakai pengguna.
	ErrRoleInUse = errors.New("peran masih dipakai pengguna")
)

// Role adalah peran dengan kumpulan izin granular.
type Role struct {
	Name        string   `json:"name"`
	Label       string   `json:"label"`
	IsSystem    bool     `json:"is_system"`
	Permissions []string `json:"permissions"`
}

// AllPermissions mengembalikan salinan daftar seluruh izin yang valid.
func AllPermissions() []string {
	out := make([]string, len(allPermissions))
	copy(out, allPermissions)
	return out
}

// IsValidPermission melaporkan apakah izin termasuk daftar yang dikenal.
func IsValidPermission(p string) bool {
	for _, x := range allPermissions {
		if x == p {
			return true
		}
	}
	return false
}

func normalizePermissions(perms []string) ([]string, error) {
	seen := map[string]bool{}
	out := make([]string, 0, len(perms))
	for _, p := range perms {
		if !IsValidPermission(p) {
			return nil, ErrInvalidPermission
		}
		if !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	sort.Strings(out)
	return out, nil
}

func scanRole(q dbtx, name string) (Role, error) {
	var r Role
	var sys int
	err := q.QueryRow(`SELECT name, label, is_system FROM roles WHERE name = ?`, name).Scan(&r.Name, &r.Label, &sys)
	if errors.Is(err, sql.ErrNoRows) {
		return Role{}, ErrNotFound
	}
	if err != nil {
		return Role{}, err
	}
	r.IsSystem = sys != 0
	rows, err := q.Query(`SELECT permission FROM role_permissions WHERE role = ? ORDER BY permission`, name)
	if err != nil {
		return Role{}, err
	}
	defer func() { _ = rows.Close() }()
	r.Permissions = make([]string, 0)
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return Role{}, err
		}
		r.Permissions = append(r.Permissions, p)
	}
	if err := rows.Err(); err != nil {
		return Role{}, err
	}
	return r, nil
}

// HasPermission melaporkan apakah peran memiliki izin tertentu.
func (s *Store) HasPermission(role, perm string) (bool, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM role_permissions WHERE role = ? AND permission = ?`, role, perm).Scan(&n)
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// Roles mengembalikan seluruh peran beserta izinnya.
func (s *Store) Roles() ([]Role, error) {
	rows, err := s.db.Query(`SELECT name FROM roles ORDER BY is_system DESC, name`)
	if err != nil {
		return nil, err
	}
	names := make([]string, 0)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			_ = rows.Close()
			return nil, err
		}
		names = append(names, name)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()
	out := make([]Role, 0, len(names))
	for _, name := range names {
		r, err := scanRole(s.db, name)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}

// RoleExist melaporkan apakah nama peran terdaftar.
func (s *Store) RoleExist(name string) (bool, error) {
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM roles WHERE name = ?`, name).Scan(&n); err != nil {
		return false, err
	}
	return n > 0, nil
}

// CreateRole membuat peran kustom baru dengan izin granular.
func (s *Store) CreateRole(name, label string, perms []string) (Role, error) {
	clean, err := normalizePermissions(perms)
	if err != nil {
		return Role{}, err
	}
	var out Role
	err = s.withTx(func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM roles WHERE name = ?`, name).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return ErrDuplicate
		}
		if _, err := tx.Exec(`INSERT INTO roles (name, label, is_system, created_at) VALUES (?, ?, 0, ?)`,
			name, label, formatTime(time.Now())); err != nil {
			return err
		}
		for _, p := range clean {
			if _, err := tx.Exec(`INSERT INTO role_permissions (role, permission) VALUES (?, ?)`, name, p); err != nil {
				return err
			}
		}
		r, err := scanRole(tx, name)
		if err != nil {
			return err
		}
		out = r
		return nil
	})
	if err != nil {
		return Role{}, err
	}
	return out, nil
}

// UpdateRolePermissions mengganti seluruh izin sebuah peran kustom.
func (s *Store) UpdateRolePermissions(name string, perms []string) (Role, error) {
	clean, err := normalizePermissions(perms)
	if err != nil {
		return Role{}, err
	}
	var out Role
	err = s.withTx(func(tx *sql.Tx) error {
		r, err := scanRole(tx, name)
		if err != nil {
			return err
		}
		if r.IsSystem {
			return ErrRoleSystem
		}
		if _, err := tx.Exec(`DELETE FROM role_permissions WHERE role = ?`, name); err != nil {
			return err
		}
		for _, p := range clean {
			if _, err := tx.Exec(`INSERT INTO role_permissions (role, permission) VALUES (?, ?)`, name, p); err != nil {
				return err
			}
		}
		r.Permissions = clean
		out = r
		return nil
	})
	if err != nil {
		return Role{}, err
	}
	return out, nil
}

// DeleteRole menghapus peran kustom yang tidak sedang dipakai pengguna.
func (s *Store) DeleteRole(name string) error {
	return s.withTx(func(tx *sql.Tx) error {
		r, err := scanRole(tx, name)
		if err != nil {
			return err
		}
		if r.IsSystem {
			return ErrRoleSystem
		}
		var n int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM users WHERE role = ?`, name).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return ErrRoleInUse
		}
		_, err = tx.Exec(`DELETE FROM roles WHERE name = ?`, name)
		return err
	})
}

func (s *Store) roleSet() (map[string]bool, error) {
	rows, err := s.db.Query(`SELECT name FROM roles`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := map[string]bool{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		out[name] = true
	}
	return out, rows.Err()
}
