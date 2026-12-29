package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func newTestStore(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "data.json")
	if err := os.WriteFile(path, []byte(`{"users":[],"products":[],"movements":[]}`), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st, path
}

func TestCreateProductAutoSKUAndInitialMovement(t *testing.T) {
	st, path := newTestStore(t)

	prod, err := st.CreateProduct(ProductInput{
		Name: "Kain Batik Uji", Category: "Kain", Price: 100000, Cost: 60000, Stock: 5, MinStock: 2,
	}, "admin")
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if prod.ID != 1 || prod.SKU != "BTK-001" {
		t.Fatalf("unexpected id/sku: %+v", prod)
	}
	ms, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(ms) != 1 || ms[0].Type != "initial" || ms[0].Delta != 5 || ms[0].Before != 0 || ms[0].After != 5 {
		t.Fatalf("unexpected movements: %+v", ms)
	}

	if _, err := st.CreateProduct(ProductInput{Name: "Kain Batik Uji", Category: "Kain"}, "admin"); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("want ErrDuplicate for name, got %v", err)
	}
	if _, err := st.CreateProduct(ProductInput{Name: "Kain Lain", SKU: "btk-001", Category: "Kain"}, "admin"); !errors.Is(err, ErrDuplicateSKU) {
		t.Fatalf("want ErrDuplicateSKU, got %v", err)
	}

	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reloaded.Close() })
	reloadedProducts, err := reloaded.Products()
	if err != nil {
		t.Fatal(err)
	}
	reloadedMovements, err := reloaded.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(reloadedProducts) != 1 || len(reloadedMovements) != 1 {
		t.Fatalf("data not persisted: products=%d movements=%d", len(reloadedProducts), len(reloadedMovements))
	}
}

func TestUpdateProductRecordsStockDeltaOnlyWhenChanged(t *testing.T) {
	st, _ := newTestStore(t)
	in := ProductInput{Name: "Kemeja Uji", Category: "Kemeja", Price: 200000, Cost: 120000, Stock: 5, MinStock: 3}
	prod, err := st.CreateProduct(in, "admin")
	if err != nil {
		t.Fatal(err)
	}

	in.Stock = 3
	in.Price = 210000
	updated, err := st.UpdateProduct(prod.ID, in, "admin")
	if err != nil {
		t.Fatalf("update: %v", err)
	}
	if updated.Stock != 3 || updated.Price != 210000 || updated.SKU != prod.SKU {
		t.Fatalf("unexpected updated product: %+v", updated)
	}
	ms, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(ms) != 2 || ms[0].Type != "adjust" || ms[0].Delta != -2 || ms[0].Before != 5 || ms[0].After != 3 {
		t.Fatalf("unexpected movements after update: %+v", ms)
	}

	if _, err := st.UpdateProduct(prod.ID, in, "admin"); err != nil {
		t.Fatalf("second update: %v", err)
	}
	msAfterNoop, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if got := len(msAfterNoop); got != 2 {
		t.Fatalf("no-op stock save must not add movement, got %d", got)
	}
}

func TestAdjustStockValidationAndPersistence(t *testing.T) {
	st, path := newTestStore(t)
	prod, err := st.CreateProduct(ProductInput{Name: "Dress Uji", Category: "Dress", Price: 300000, Cost: 180000, Stock: 4, MinStock: 2}, "admin")
	if err != nil {
		t.Fatal(err)
	}

	if _, err := st.AdjustStock(prod.ID, -5, "", "admin"); !errors.Is(err, ErrInsufficientStock) {
		t.Fatalf("want ErrInsufficientStock, got %v", err)
	}
	if _, err := st.AdjustStock(prod.ID, 0, "", "admin"); !errors.Is(err, ErrInvalidStock) {
		t.Fatalf("want ErrInvalidStock, got %v", err)
	}
	if _, err := st.AdjustStock(999, 1, "", "admin"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}

	up, err := st.AdjustStock(prod.ID, 3, "Restok dari supplier", "admin")
	if err != nil {
		t.Fatalf("restock: %v", err)
	}
	if up.Stock != 7 {
		t.Fatalf("want stock 7, got %d", up.Stock)
	}
	up, err = st.AdjustStock(prod.ID, -7, "Stok opname", "admin")
	if err != nil {
		t.Fatalf("opname: %v", err)
	}
	if up.Stock != 0 {
		t.Fatalf("want stock 0, got %d", up.Stock)
	}
	ms, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(ms) != 3 || ms[0].Type != "out" || ms[0].Delta != -7 || ms[1].Type != "in" || ms[1].Before != 4 || ms[1].After != 7 {
		t.Fatalf("unexpected movements: %+v", ms)
	}

	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reloaded.Close() })
	reloadedProducts, err := reloaded.Products()
	if err != nil {
		t.Fatal(err)
	}
	if got := reloadedProducts[0].Stock; got != 0 {
		t.Fatalf("reloaded stock want 0, got %d", got)
	}
	reloadedMovements, err := reloaded.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if got := len(reloadedMovements); got != 3 {
		t.Fatalf("reloaded movements want 3, got %d", got)
	}
}

func TestProductInputValidation(t *testing.T) {
	cases := []struct {
		name string
		in   ProductInput
		want string
	}{
		{"missing name", ProductInput{Category: "Kain"}, "nama produk wajib diisi"},
		{"missing category", ProductInput{Name: "X"}, "kategori wajib diisi"},
		{"bad sku", ProductInput{Name: "X", Category: "Kain", SKU: "sku 1"}, "SKU hanya boleh"},
		{"negative price", ProductInput{Name: "X", Category: "Kain", Price: -1}, "harga tidak boleh negatif"},
		{"negative cost", ProductInput{Name: "X", Category: "Kain", Cost: -1}, "harga pokok tidak boleh negatif"},
		{"negative stock", ProductInput{Name: "X", Category: "Kain", Stock: -1}, "stok tidak boleh negatif"},
		{"negative min stock", ProductInput{Name: "X", Category: "Kain", MinStock: -1}, "stok minimum tidak boleh negatif"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := tc.in.normalized().Validate()
			if got == "" || !contains(got, tc.want) {
				t.Fatalf("want message containing %q, got %q", tc.want, got)
			}
		})
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func TestQueryProductsSearchFilterSortPagination(t *testing.T) {
	st, _ := writeSeedOrders(t)
	// Seed dari orders_test.go: 2 produk. Tambah satu lagi via API store.
	if _, err := st.CreateProduct(ProductInput{
		Name: "Kain Mega Mendung", SKU: "BTK-777", Motif: "Mega Mendung", Category: "Kain",
		Price: 90000, Stock: 0, MinStock: 5,
	}, "admin"); err != nil {
		t.Fatal(err)
	}

	mustQuery := func(q ProductQuery) ProductPage {
		t.Helper()
		page, err := st.QueryProducts(q)
		if err != nil {
			t.Fatal(err)
		}
		return page
	}

	// Pencarian per kata kunci (case-insensitive, multi-kolom).
	page := mustQuery(ProductQuery{Search: "kawung", Sort: "name"})
	if page.Total != 1 || page.Products[0].Name != "Kemeja Kawung" {
		t.Fatalf("search 'kawung' unexpected: %+v", page.Products)
	}
	page = mustQuery(ProductQuery{Search: "BTK-777"})
	if page.Total != 1 || page.Products[0].SKU != "BTK-777" {
		t.Fatalf("search by SKU unexpected: %+v", page.Products)
	}

	// Filter kategori + status.
	page = mustQuery(ProductQuery{Category: "kain", Status: "out", Sort: "price", Dir: "asc"})
	if page.Total != 1 || page.Products[0].SKU != "BTK-777" {
		t.Fatalf("filter category+status unexpected: %+v", page.Products)
	}
	page = mustQuery(ProductQuery{Status: "low"})
	if page.Total != 0 {
		t.Fatalf("no product should be low (stocks 10>2, 3>1, 0 out): %+v", page.Products)
	}

	// Sort harga descending.
	page = mustQuery(ProductQuery{Sort: "price", Dir: "desc"})
	if page.Products[0].Price != 250000 || page.Products[2].Price != 90000 {
		t.Fatalf("sort price desc unexpected: %+v", page.Products)
	}

	// Paginasi: 3 produk, size 2 → 2 halaman.
	page = mustQuery(ProductQuery{Sort: "name", Page: 2, PageSize: 2})
	if page.Total != 3 || page.TotalPages != 2 || page.Page != 2 || len(page.Products) != 1 {
		t.Fatalf("pagination unexpected: total=%d pages=%d page=%d items=%d", page.Total, page.TotalPages, page.Page, len(page.Products))
	}

	// Daftar kategori & motif unik untuk dropdown.
	if len(page.CategoryList) != 2 || len(page.MotifList) != 1 {
		t.Fatalf("facets unexpected: cats=%v motifs=%v", page.CategoryList, page.MotifList)
	}

	// Kata kunci tak ada → hasil kosong (bukan error).
	page = mustQuery(ProductQuery{Search: "tidak-ada"})
	if page.Total != 0 || len(page.Products) != 0 {
		t.Fatalf("empty result expected, got %+v", page)
	}
}
