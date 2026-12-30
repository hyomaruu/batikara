package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func seedStoreForRestore(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "data.json")
	seed := `{
  "users": [
    {"username": "admin", "name": "Admin", "role": "admin", "salt": "s1", "hash": "h1"},
    {"username": "budi", "name": "Budi", "role": "user", "salt": "s2", "hash": "h2"}
  ],
  "products": [
    {"id": 1, "sku": "BTK-001", "name": "Kain Parang", "category": "Kain", "price": 150000, "cost": 90000, "stock": 10, "min_stock": 2}
  ],
  "movements": [
    {"id": 1, "product_id": 1, "product_name": "Kain Parang", "sku": "BTK-001", "ts": "2026-01-01T00:00:00Z", "actor": "admin", "type": "initial", "delta": 10, "before": 0, "after": 10, "note": "seed"}
  ],
  "orders": []
}`
	if err := os.WriteFile(path, []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st, path
}

func validRestoreData() Data {
	return Data{
		Users: []User{
			{Username: "admin", Name: "Admin Baru", Role: "admin", Salt: "sa", Hash: "ha"},
		},
		Products: []Product{
			{ID: 1, SKU: "BTK-101", Name: "Kain Baru", Category: "Kain", Price: 100000, Cost: 70000, Stock: 5, MinStock: 1},
			{ID: 2, SKU: "BTK-102", Name: "Kemeja Baru", Category: "Kemeja", Price: 200000, Cost: 120000, Stock: 2, MinStock: 1},
		},
		Orders: []Order{
			{
				ID: 1, Code: "ORD-001", Customer: "Sari", Status: OrderPaid, Total: 200000,
				Items: []OrderItem{{ProductID: 1, ProductName: "Kain Baru", SKU: "BTK-101", Price: 100000, Qty: 2, Subtotal: 200000}},
			},
		},
		Movements: []Movement{
			{ID: 1, ProductID: 1, Type: "initial", Delta: 5, Before: 0, After: 5},
		},
	}
}

func TestRestoreReplacesDataAndPersists(t *testing.T) {
	st, path := seedStoreForRestore(t)
	origExport, err := st.BackupJSON()
	if err != nil {
		t.Fatal(err)
	}

	adminToken, err := st.NewSession("admin")
	if err != nil {
		t.Fatal(err)
	}
	budiToken, err := st.NewSession("budi")
	if err != nil {
		t.Fatal(err)
	}

	res, err := st.Restore(validRestoreData(), adminToken, nil)
	if err != nil {
		t.Fatalf("Restore valid gagal: %v", err)
	}
	if res.Users != 1 || res.Products != 2 || res.Orders != 1 || res.Movements != 1 {
		t.Fatalf("hasil restore tidak sesuai: %+v", res)
	}

	// Sesi admin yang masih ada di backup dipertahankan, sesi lain dihapus.
	if u, ok := st.UserByToken(adminToken); !ok || u.Name != "Admin Baru" {
		t.Fatalf("sesi admin seharusnya dipertahankan, dapat (%q, %v)", u.Name, ok)
	}
	if _, ok := st.UserByToken(budiToken); ok {
		t.Fatal("sesi budi seharusnya dihapus setelah restore")
	}

	// Database di disk benar-benar berisi data baru.
	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reloaded.Close() })
	prods, err := reloaded.Products()
	if err != nil {
		t.Fatal(err)
	}
	if len(prods) != 2 || prods[0].Name != "Kain Baru" {
		t.Fatalf("data di disk tidak ter-restore: %+v", prods)
	}
	users, err := reloaded.Users()
	if err != nil {
		t.Fatal(err)
	}
	if len(users) != 1 || users[0].Name != "Admin Baru" {
		t.Fatalf("pengguna di disk tidak ter-restore: %+v", users)
	}
	orders, err := reloaded.Orders()
	if err != nil {
		t.Fatal(err)
	}
	if len(orders) != 1 || orders[0].Customer != "Sari" {
		t.Fatalf("pesanan di disk tidak ter-restore: %+v", orders)
	}

	// Salinan keamanan berisi data sebelum restore.
	bak, err := os.ReadFile(path + ".pre-restore.bak")
	if err != nil {
		t.Fatalf("file salinan keamanan tidak ada: %v", err)
	}
	if string(bak) != string(origExport) {
		t.Fatal("salinan keamanan tidak sama dengan data sebelum restore")
	}
}

func TestRestoreDropsSessionWhenUserMissing(t *testing.T) {
	st, _ := seedStoreForRestore(t)
	budiToken, err := st.NewSession("budi")
	if err != nil {
		t.Fatal(err)
	}
	data := validRestoreData() // hanya ada admin, budi tidak ada
	if _, err := st.Restore(data, budiToken, nil); err != nil {
		t.Fatalf("Restore valid gagal: %v", err)
	}
	if _, ok := st.UserByToken(budiToken); ok {
		t.Fatal("token budi seharusnya dihapus karena user tidak ada di backup")
	}
}

func TestRestoreRejectsInvalidBackupWithoutTouchingState(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(*Data)
	}{
		{"tanpa pengguna", func(d *Data) { d.Users = nil }},
		{"tanpa admin", func(d *Data) { d.Users[0].Role = "user" }},
		{"peran tidak dikenal", func(d *Data) { d.Users[0].Role = "superadmin" }},
		{"username ganda", func(d *Data) {
			d.Users = append(d.Users, User{Username: "admin", Name: "Dua", Role: "admin", Salt: "x", Hash: "y"})
		}},
		{"kredensial kosong", func(d *Data) { d.Users[0].Hash = "" }},
		{"id produk tidak valid", func(d *Data) { d.Products[0].ID = 0 }},
		{"id produk ganda", func(d *Data) { d.Products[1].ID = d.Products[0].ID }},
		{"sku ganda", func(d *Data) { d.Products[1].SKU = d.Products[0].SKU }},
		{"sku tidak valid", func(d *Data) { d.Products[0].SKU = "skp kecil" }},
		{"stok negatif", func(d *Data) { d.Products[0].Stock = -1 }},
		{"kategori kosong", func(d *Data) { d.Products[0].Category = "" }},
		{"status pesanan tidak valid", func(d *Data) { d.Orders[0].Status = "shipped" }},
		{"total pesanan tidak konsisten", func(d *Data) { d.Orders[0].Total = 123 }},
		{"item pesanan kosong", func(d *Data) { d.Orders[0].Items = nil }},
		{"tipe mutasi tidak valid", func(d *Data) { d.Movements[0].Type = "transfer" }},
		{"mutasi stok negatif", func(d *Data) { d.Movements[0].Before = -1 }},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, path := seedStoreForRestore(t)
			before, err := st.BackupJSON()
			if err != nil {
				t.Fatal(err)
			}
			data := validRestoreData()
			tc.mutate(&data)

			_, err = st.Restore(data, "", nil)
			if !errors.Is(err, ErrInvalidBackup) {
				t.Fatalf("harap ErrInvalidBackup, dapat %v", err)
			}
			after, err := st.BackupJSON()
			if err != nil {
				t.Fatal(err)
			}
			if string(before) != string(after) {
				t.Fatal("data berubah padahal backup tidak valid")
			}
			prods, err := st.Products()
			if err != nil {
				t.Fatal(err)
			}
			if len(prods) != 1 || prods[0].Name != "Kain Parang" {
				t.Fatalf("state berubah padahal backup tidak valid: %+v", prods)
			}
			if _, statErr := os.Stat(path + ".pre-restore.bak"); statErr == nil {
				t.Fatal("salinan keamanan tidak seharusnya dibuat untuk backup tidak valid")
			}
		})
	}
}

func TestRestoreRejectsQuotaExceeded(t *testing.T) {
	st, _ := seedStoreForRestore(t)
	_, err := st.Restore(validRestoreData(), "", &PlanLimits{MaxProducts: 1, MaxUsers: 5, MaxLocations: 1})
	if !errors.Is(err, ErrQuotaExceeded) {
		t.Fatalf("err = %v, want ErrQuotaExceeded", err)
	}
	prods, err := st.Products()
	if err != nil {
		t.Fatal(err)
	}
	if len(prods) != 1 || prods[0].Name != "Kain Parang" {
		t.Fatalf("data seharusnya tidak berubah: %+v", prods)
	}
}

func TestRestoreRollsBackWhenSafetyCopyFails(t *testing.T) {
	st, path := seedStoreForRestore(t)
	before, err := st.BackupJSON()
	if err != nil {
		t.Fatal(err)
	}
	// Buat direktori di path salinan keamanan agar os.WriteFile gagal.
	if err := os.Mkdir(path+".pre-restore.bak", 0755); err != nil {
		t.Fatal(err)
	}

	_, err = st.Restore(validRestoreData(), "", nil)
	if err == nil {
		t.Fatal("Restore seharusnya gagal saat salinan keamanan tidak bisa ditulis")
	}
	if errors.Is(err, ErrInvalidBackup) {
		t.Fatalf("err seharusnya error I/O, bukan ErrInvalidBackup: %v", err)
	}
	prods, err := st.Products()
	if err != nil {
		t.Fatal(err)
	}
	if len(prods) != 1 || prods[0].Name != "Kain Parang" {
		t.Fatalf("state seharusnya tetap data lama: %+v", prods)
	}
	after, err := st.BackupJSON()
	if err != nil {
		t.Fatal(err)
	}
	if string(before) != string(after) {
		t.Fatal("data seharusnya tetap data lama setelah restore gagal")
	}
}
