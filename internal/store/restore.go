package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"unicode/utf8"
)

// ErrInvalidBackup menandai isi backup yang tidak valid untuk dipulihkan.
var ErrInvalidBackup = errors.New("backup tidak valid")

// RestoreResult merangkum jumlah data setelah pemulihan backup.
type RestoreResult struct {
	Users     int `json:"users"`
	Products  int `json:"products"`
	Orders    int `json:"orders"`
	Movements int `json:"movements"`
}

// Restore mengganti seluruh data dengan isi backup yang tervalidasi.
// Data lama disalin ke <data.json>.pre-restore.bak sebelum database diubah.
// Bila validasi, penyalinan, atau transaksi database gagal, data tidak berubah.
// Sesi milik keepToken dipertahankan hanya jika penggunanya masih ada di backup.
// limits opsional (nil = tanpa batas kuota) mencegah restore melebihi kuota paket.
func (s *Store) Restore(d Data, keepToken string, limits *PlanLimits) (RestoreResult, error) {
	normalizeData(&d)
	roles, err := s.roleSet()
	if err != nil {
		return RestoreResult{}, err
	}
	if msg := validateRestoreData(d, roles); msg != "" {
		return RestoreResult{}, fmt.Errorf("%w: %s", ErrInvalidBackup, msg)
	}
	if limits != nil {
		for _, c := range []struct {
			n        int
			limit    int
			resource string
		}{
			{len(d.Products), limits.MaxProducts, "products"},
			{len(d.Users), limits.MaxUsers, "users"},
			{len(d.Locations), limits.MaxLocations, "locations"},
		} {
			if c.limit > 0 && c.n > c.limit {
				return RestoreResult{}, fmt.Errorf("%w: %s %d melebihi kuota paket %d", ErrQuotaExceeded, c.resource, c.n, c.limit)
			}
		}
	}

	err = s.withTx(func(tx *sql.Tx) error {
		prev, err := exportData(tx)
		if err != nil {
			return err
		}
		prevBytes, err := json.MarshalIndent(prev, "", "  ")
		if err != nil {
			return err
		}
		prevBytes = append(prevBytes, '\n')
		if err := os.WriteFile(s.jsonPath+".pre-restore.bak", prevBytes, 0644); err != nil {
			return err
		}
		return replaceAll(tx, d)
	})
	if err != nil {
		return RestoreResult{}, err
	}

	usernames := make([]string, 0, len(d.Users))
	for _, u := range d.Users {
		usernames = append(usernames, u.Username)
	}
	if err := s.PruneSessionsKeep(keepToken, usernames); err != nil {
		return RestoreResult{}, err
	}

	return RestoreResult{
		Users:     len(d.Users),
		Products:  len(d.Products),
		Orders:    len(d.Orders),
		Movements: len(d.Movements),
	}, nil
}

func userNameExists(users []string, username string) bool {
	for _, u := range users {
		if u == username {
			return true
		}
	}
	return false
}

// validateRestoreData mengembalikan pesan kesalahan pertama, atau "" bila valid.
// roles adalah himpunan nama peran yang terdaftar di database.
func validateRestoreData(d Data, roles map[string]bool) string {
	if len(d.Users) == 0 {
		return "backup tidak memiliki pengguna"
	}
	seenUser := map[string]bool{}
	admins := 0
	for i, u := range d.Users {
		if u.Username == "" || strings.TrimSpace(u.Username) != u.Username || utf8.RuneCountInString(u.Username) > 60 {
			return fmt.Sprintf("pengguna ke-%d memiliki username tidak valid", i+1)
		}
		if seenUser[u.Username] {
			return fmt.Sprintf("username ganda: %s", u.Username)
		}
		seenUser[u.Username] = true
		if !roles[u.Role] {
			return fmt.Sprintf("peran pengguna %s tidak valid", u.Username)
		}
		if u.Role == "admin" {
			admins++
		}
		if strings.TrimSpace(u.Name) == "" || utf8.RuneCountInString(u.Name) > 120 {
			return fmt.Sprintf("nama pengguna %s tidak valid", u.Username)
		}
		if strings.TrimSpace(u.Hash) == "" || (!isBcryptHash(u.Hash) && strings.TrimSpace(u.Salt) == "") {
			return fmt.Sprintf("kredensial pengguna %s tidak lengkap", u.Username)
		}
	}
	if admins == 0 {
		return "backup harus memiliki minimal satu admin"
	}

	seenProduct := map[int]bool{}
	seenSKU := map[string]bool{}
	for i, p := range d.Products {
		if p.ID <= 0 || seenProduct[p.ID] {
			return fmt.Sprintf("produk ke-%d memiliki id tidak valid", i+1)
		}
		seenProduct[p.ID] = true
		if strings.TrimSpace(p.Name) == "" || utf8.RuneCountInString(p.Name) > 120 {
			return fmt.Sprintf("produk id %d memiliki nama tidak valid", p.ID)
		}
		if strings.TrimSpace(p.Category) == "" {
			return fmt.Sprintf("produk id %d tidak memiliki kategori", p.ID)
		}
		if p.SKU != "" {
			if !validSKU(p.SKU) {
				return fmt.Sprintf("produk id %d memiliki SKU tidak valid", p.ID)
			}
			if seenSKU[p.SKU] {
				return fmt.Sprintf("SKU ganda: %s", p.SKU)
			}
			seenSKU[p.SKU] = true
		}
		if p.Price < 0 || p.Cost < 0 || p.Stock < 0 || p.MinStock < 0 || p.Version < 0 {
			return fmt.Sprintf("produk id %d memiliki angka negatif", p.ID)
		}
	}

	seenOrder := map[int]bool{}
	for i, o := range d.Orders {
		if o.ID <= 0 || seenOrder[o.ID] {
			return fmt.Sprintf("pesanan ke-%d memiliki id tidak valid", i+1)
		}
		seenOrder[o.ID] = true
		if strings.TrimSpace(o.Code) == "" || strings.TrimSpace(o.Customer) == "" {
			return fmt.Sprintf("pesanan id %d tidak lengkap", o.ID)
		}
		if o.Status != OrderPending && o.Status != OrderPaid && o.Status != OrderCancelled {
			return fmt.Sprintf("pesanan id %d memiliki status tidak valid", o.ID)
		}
		if o.Version < 0 {
			return fmt.Sprintf("pesanan id %d memiliki versi tidak valid", o.ID)
		}
		if len(o.Items) == 0 || len(o.Items) > 50 {
			return fmt.Sprintf("pesanan id %d memiliki item tidak valid", o.ID)
		}
		total := 0
		for _, it := range o.Items {
			if it.ProductID <= 0 || it.Qty <= 0 || it.Price < 0 || it.Subtotal < 0 || it.Cost < 0 {
				return fmt.Sprintf("pesanan id %d memiliki item tidak valid", o.ID)
			}
			if it.Subtotal != it.Price*it.Qty {
				return fmt.Sprintf("pesanan id %d memiliki subtotal tidak konsisten", o.ID)
			}
			total += it.Subtotal
		}
		subtotal := o.Subtotal
		if subtotal == 0 {
			subtotal = total
		}
		if o.Discount < 0 || o.Tax < 0 || o.Discount > subtotal {
			return fmt.Sprintf("pesanan id %d memiliki diskon/pajak tidak valid", o.ID)
		}
		if o.Total < 0 || o.Total != subtotal-o.Discount+o.Tax {
			return fmt.Sprintf("pesanan id %d memiliki total tidak konsisten", o.ID)
		}
	}

	seenMovement := map[int]bool{}
	for i, m := range d.Movements {
		if m.ID <= 0 || seenMovement[m.ID] {
			return fmt.Sprintf("riwayat stok ke-%d memiliki id tidak valid", i+1)
		}
		seenMovement[m.ID] = true
		if m.ProductID <= 0 {
			return fmt.Sprintf("riwayat stok id %d tidak memiliki produk", m.ID)
		}
		switch m.Type {
		case "initial", "in", "out", "adjust":
		default:
			return fmt.Sprintf("riwayat stok id %d memiliki tipe tidak valid", m.ID)
		}
		if m.Before < 0 || m.After < 0 {
			return fmt.Sprintf("riwayat stok id %d memiliki stok negatif", m.ID)
		}
	}
	return ""
}
