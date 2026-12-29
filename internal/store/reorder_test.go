package store

import (
	"os"
	"path/filepath"
	"testing"
)

func seedReorderStore(t *testing.T) *Store {
	t.Helper()
	path := filepath.Join(t.TempDir(), "data.json")
	seed := `{"users":[],"products":[
		{"id":1,"sku":"BTK-001","name":"Kain Parang","category":"Kain","price":150000,"cost":90000,"stock":0,"min_stock":4},
		{"id":2,"sku":"BTK-002","name":"Kemeja Kawung","category":"Kemeja","price":250000,"cost":150000,"stock":1,"min_stock":3},
		{"id":3,"sku":"BTK-003","name":"Selendang Aman","category":"Aksesori","price":80000,"cost":50000,"stock":10,"min_stock":2},
		{"id":4,"sku":"BTK-004","name":"Batik Tanpa Min","category":"Kain","price":100000,"cost":40000,"stock":0,"min_stock":0}
	],"movements":[]}`
	if err := os.WriteFile(path, []byte(seed), 0644); err != nil {
		t.Fatal(err)
	}
	st, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func TestReorderSuggestionsOrderAndMath(t *testing.T) {
	st := seedReorderStore(t)
	rep, err := st.ReorderSuggestions()
	if err != nil {
		t.Fatal(err)
	}

	if rep.TotalItems != 3 {
		t.Fatalf("want 3 items (2 low/out + 1 out with min 0), got %d: %+v", rep.TotalItems, rep.Items)
	}
	// Urutan: out dulu (id 1 est 90000*8=720000, id 4 qty 2 * 40000 = 80000), lalu low (id 2 qty 5 * 150000 = 750000).
	// Catatan: id 2 low (bukan out) harus di belakang semua item out meskipun nilainya besar.
	if rep.Items[0].ProductID != 1 || rep.Items[1].ProductID != 4 || rep.Items[2].ProductID != 2 {
		t.Fatalf("unexpected order: %+v", rep.Items)
	}
	first := rep.Items[0]
	if first.Status != "out" || first.TargetStock != 8 || first.SuggestQty != 8 || first.EstimatedCost != 720000 {
		t.Fatalf("unexpected first item: %+v", first)
	}
	second := rep.Items[2]
	if second.Status != "low" || second.TargetStock != 6 || second.SuggestQty != 5 || second.EstimatedCost != 750000 {
		t.Fatalf("unexpected second item: %+v", second)
	}
	// min_stock 0 & stok 0 -> target minimal 2 unit.
	fourth := rep.Items[1]
	if fourth.Status != "out" || fourth.TargetStock != 2 || fourth.SuggestQty != 2 || fourth.EstimatedCost != 80000 {
		t.Fatalf("unexpected fourth item: %+v", fourth)
	}
	if rep.TotalUnits != 8+5+2 {
		t.Fatalf("want total units 15, got %d", rep.TotalUnits)
	}
	if rep.EstimatedCost != 720000+750000+80000 {
		t.Fatalf("want estimated cost 1550000, got %d", rep.EstimatedCost)
	}
}

func TestReorderSuggestionsEmptyWhenStockHealthy(t *testing.T) {
	st, _ := newTestStore(t)
	if _, err := st.CreateProduct(ProductInput{Name: "Aman", Category: "Kain", Price: 1000, Cost: 500, Stock: 10, MinStock: 2}, "admin"); err != nil {
		t.Fatal(err)
	}
	rep, err := st.ReorderSuggestions()
	if err != nil {
		t.Fatal(err)
	}
	if rep.TotalItems != 0 || len(rep.Items) != 0 || rep.TotalUnits != 0 || rep.EstimatedCost != 0 {
		t.Fatalf("want empty report, got %+v", rep)
	}
	if rep.Items == nil {
		t.Fatalf("items should be non-nil empty slice for JSON")
	}
}
