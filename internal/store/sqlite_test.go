package store

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestLegacyImportRunsOnceAndKeepsJSONUntouched(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "data.json")
	seed := `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"s","hash":"h"}],"products":[
		{"id":1,"sku":"BTK-001","name":"Kain Lama","category":"Kain","price":100000,"stock":2,"min_stock":1}
	],"movements":[],"orders":[]}`
	if err := os.WriteFile(path, []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateProduct(ProductInput{Name: "Kain Baru", Category: "Kain", Stock: 1}, "admin"); err != nil {
		t.Fatal(err)
	}
	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "data.db")); err != nil {
		t.Fatalf("data.db seharusnya dibuat: %v", err)
	}
	if got, _ := os.ReadFile(path); string(got) != seed {
		t.Fatal("data.json lama tidak boleh diubah saat impor")
	}

	// data.json berubah setelah database ada: perubahan itu harus diabaikan.
	if err := os.WriteFile(path, []byte(`{"users":[],"products":[],"movements":[]}`), 0644); err != nil {
		t.Fatal(err)
	}
	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reloaded.Close() })
	prods, err := reloaded.Products()
	if err != nil {
		t.Fatal(err)
	}
	if len(prods) != 2 || prods[1].Name != "Kain Baru" {
		t.Fatalf("database seharusnya tidak diimpor ulang dari data.json: %+v", prods)
	}
}

func TestLegacyImportFailureCleansUpFreshDB(t *testing.T) {
	cases := []struct {
		name string
		seed string
	}{
		{"json rusak", `{"users":[`},
		{"stok negatif melanggar check", `{"users":[],"products":[{"id":1,"sku":"BTK-001","name":"X","category":"Kain","stock":-1}],"movements":[]}`},
		{"sku ganda melanggar unique index", `{"users":[],"products":[
			{"id":1,"sku":"BTK-001","name":"A","category":"Kain"},
			{"id":2,"sku":"btk-001","name":"B","category":"Kain"}
		],"movements":[]}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, "data.json")
			if err := os.WriteFile(path, []byte(tc.seed), 0644); err != nil {
				t.Fatal(err)
			}
			if _, err := New(path); err == nil {
				t.Fatal("New seharusnya gagal untuk data.json yang tidak valid")
			}
			if _, err := os.Stat(filepath.Join(dir, "data.db")); !os.IsNotExist(err) {
				t.Fatalf("data.db gagal seharusnya dibersihkan, stat err=%v", err)
			}
			if got, err := os.ReadFile(path); err != nil || string(got) != tc.seed {
				t.Fatalf("data.json tidak boleh berubah (err=%v)", err)
			}
		})
	}
}

func TestConcurrentOrdersNeverOversell(t *testing.T) {
	st, _ := writeSeedOrders(t)
	// Produk 2 punya stok 3; 10 request bersamaan masing-masing minta 1.
	const attempts = 10
	var wg sync.WaitGroup
	results := make([]error, attempts)
	for i := 0; i < attempts; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, err := st.CreateOrder(OrderInput{
				Customer: "Bersamaan",
				Items:    []OrderItemIn{{ProductID: 2, Qty: 1}},
			}, "admin")
			results[i] = err
		}(i)
	}
	wg.Wait()

	succeeded, oversold := 0, 0
	for _, err := range results {
		switch {
		case err == nil:
			succeeded++
		case errors.Is(err, ErrInsufficientStock):
			oversold++
		default:
			t.Fatalf("error tak terduga: %v", err)
		}
	}
	if succeeded != 3 || oversold != attempts-3 {
		t.Fatalf("want 3 sukses & 7 ditolak, dapat sukses=%d ditolak=%d", succeeded, oversold)
	}
	if got := stockOf(t, st, 2); got != 0 {
		t.Fatalf("stok akhir harus 0, dapat %d", got)
	}
	orders, err := st.Orders()
	if err != nil {
		t.Fatal(err)
	}
	if len(orders) != 3 {
		t.Fatalf("harus ada 3 pesanan, dapat %d", len(orders))
	}
	movements, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(movements) != 3 {
		t.Fatalf("harus ada 3 mutasi, dapat %d", len(movements))
	}
}

func TestSchemaMigrationsAreIdempotent(t *testing.T) {
	st, path := seedStoreForRestore(t)
	dbPath := filepath.Join(filepath.Dir(path), "data.db")
	for i := 0; i < 2; i++ {
		reopened, err := New(path)
		if err != nil {
			t.Fatalf("buka ulang ke-%d: %v", i+1, err)
		}
		if err := reopened.Close(); err != nil {
			t.Fatal(err)
		}
	}
	db, err := openDB(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM schema_migrations`).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != len(migrations) {
		t.Fatalf("want %d migrasi tercatat, dapat %d", len(migrations), count)
	}
	_ = st
}
