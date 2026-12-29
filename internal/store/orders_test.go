package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func writeSeedOrders(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "data.json")
	seed := `{"users":[],"products":[
		{"id":1,"sku":"BTK-001","name":"Kain Parang","category":"Kain","price":150000,"cost":90000,"stock":10,"min_stock":2},
		{"id":2,"sku":"BTK-002","name":"Kemeja Kawung","category":"Kemeja","price":250000,"cost":150000,"stock":3,"min_stock":1}
	],"movements":[]}`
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

func stockOf(t *testing.T, st *Store, id int) int {
	t.Helper()
	products, err := st.Products()
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range products {
		if p.ID == id {
			return p.Stock
		}
	}
	t.Fatalf("product %d not found", id)
	return -1
}

func TestCreateOrderDeductsStockAtomically(t *testing.T) {
	st, path := writeSeedOrders(t)

	order, err := st.CreateOrder(OrderInput{
		Customer: "Budi Santoso",
		Items: []OrderItemIn{
			{ProductID: 1, Qty: 2},
			{ProductID: 2, Qty: 1},
			{ProductID: 1, Qty: 1}, // duplikat — harus digabung menjadi 3
		},
	}, "admin")
	if err != nil {
		t.Fatalf("create order: %v", err)
	}
	if order.ID != 1 || order.Code != "ORD-001" || order.Status != OrderPending {
		t.Fatalf("unexpected order: %+v", order)
	}
	if order.Total != 3*150000+1*250000 {
		t.Fatalf("want total 700000, got %d", order.Total)
	}
	if len(order.Items) != 2 {
		t.Fatalf("duplicate items must merge, got %+v", order.Items)
	}
	if got := stockOf(t, st, 1); got != 7 {
		t.Fatalf("want stock 7 for product 1, got %d", got)
	}
	if got := stockOf(t, st, 2); got != 2 {
		t.Fatalf("want stock 2 for product 2, got %d", got)
	}
	ms, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(ms) != 2 || ms[0].Type != "out" || ms[0].Delta != -1 || ms[1].Delta != -3 {
		t.Fatalf("unexpected movements: %+v", ms)
	}
	if !contains(ms[0].Note, "ORD-001") {
		t.Fatalf("movement note should reference order code, got %q", ms[0].Note)
	}

	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reloaded.Close() })
	reloadedOrders, err := reloaded.Orders()
	if err != nil {
		t.Fatal(err)
	}
	if got := len(reloadedOrders); got != 1 {
		t.Fatalf("want 1 persisted order, got %d", got)
	}
	if got := stockOf(t, reloaded, 1); got != 7 {
		t.Fatalf("reloaded stock want 7, got %d", got)
	}
}

func TestCreateOrderRejectsOverStockWithoutChanges(t *testing.T) {
	st, _ := writeSeedOrders(t)

	_, err := st.CreateOrder(OrderInput{
		Customer: "Terlalu Banyak",
		Items: []OrderItemIn{
			{ProductID: 2, Qty: 99}, // stok hanya 3
		},
	}, "admin")
	if !errors.Is(err, ErrInsufficientStock) {
		t.Fatalf("want ErrInsufficientStock, got %v", err)
	}
	if got := stockOf(t, st, 2); got != 3 {
		t.Fatalf("stock must be unchanged after rejection, got %d", got)
	}
	orders, err := st.Orders()
	if err != nil {
		t.Fatal(err)
	}
	if got := len(orders); got != 0 {
		t.Fatalf("no order must be persisted, got %d", got)
	}
	movements, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if got := len(movements); got != 0 {
		t.Fatalf("no movement must be recorded, got %d", got)
	}
}

func TestCreateOrderValidatesInput(t *testing.T) {
	st, _ := writeSeedOrders(t)
	cases := []OrderInput{
		{Customer: "", Items: []OrderItemIn{{ProductID: 1, Qty: 1}}},
		{Customer: "X", Items: nil},
		{Customer: "X", Items: []OrderItemIn{{ProductID: 1, Qty: 0}}},
		{Customer: "X", Items: []OrderItemIn{{ProductID: 0, Qty: 1}}},
	}
	for i, in := range cases {
		if msg := in.Validate(); msg == "" {
			t.Fatalf("case %d: want validation message", i)
		}
		if _, err := st.CreateOrder(in, "admin"); err == nil {
			t.Fatalf("case %d: want error", i)
		}
	}
	if _, err := st.CreateOrder(OrderInput{Customer: "X", Items: []OrderItemIn{{ProductID: 999, Qty: 1}}}, "admin"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want ErrNotFound for unknown product, got %v", err)
	}
}

func TestCancelOrderRestoresStock(t *testing.T) {
	st, _ := writeSeedOrders(t)
	order, err := st.CreateOrder(OrderInput{
		Customer: "Dina",
		Items:    []OrderItemIn{{ProductID: 1, Qty: 4}},
	}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if got := stockOf(t, st, 1); got != 6 {
		t.Fatalf("want stock 6 after order, got %d", got)
	}

	cancelled, err := st.UpdateOrderStatus(order.ID, OrderCancelled, "admin")
	if err != nil {
		t.Fatalf("cancel: %v", err)
	}
	if cancelled.Status != OrderCancelled {
		t.Fatalf("want cancelled, got %q", cancelled.Status)
	}
	if got := stockOf(t, st, 1); got != 10 {
		t.Fatalf("want stock restored to 10, got %d", got)
	}
	ms, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(ms) != 2 || ms[0].Type != "in" || ms[0].Delta != 4 || !contains(ms[0].Note, "Batal ORD-001") {
		t.Fatalf("unexpected movements after cancel: %+v", ms)
	}

	// Transisi kedua harus ditolak.
	if _, err := st.UpdateOrderStatus(order.ID, OrderPaid, "admin"); !errors.Is(err, ErrOrderState) {
		t.Fatalf("want ErrOrderState for second transition, got %v", err)
	}
}

func TestPaidOrderCannotBeCancelled(t *testing.T) {
	st, _ := writeSeedOrders(t)
	order, err := st.CreateOrder(OrderInput{
		Customer: "Eko",
		Items:    []OrderItemIn{{ProductID: 2, Qty: 1}},
	}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	paid, err := st.UpdateOrderStatus(order.ID, OrderPaid, "admin")
	if err != nil {
		t.Fatalf("pay: %v", err)
	}
	if paid.Status != OrderPaid {
		t.Fatalf("want paid, got %q", paid.Status)
	}
	// Pembayaran tidak mengubah stok (sudah dipotong saat order dibuat).
	if got := stockOf(t, st, 2); got != 2 {
		t.Fatalf("want stock 2 after payment, got %d", got)
	}
	if _, err := st.UpdateOrderStatus(order.ID, OrderCancelled, "admin"); !errors.Is(err, ErrOrderState) {
		t.Fatalf("want ErrOrderState when cancelling paid order, got %v", err)
	}
	if _, err := st.UpdateOrderStatus(999, OrderPaid, "admin"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}
	if _, err := st.UpdateOrderStatus(order.ID, "shipped", "admin"); !errors.Is(err, ErrOrderState) {
		t.Fatalf("want ErrOrderState for unknown status, got %v", err)
	}
}
