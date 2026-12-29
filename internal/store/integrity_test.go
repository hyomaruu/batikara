package store

import (
	"errors"
	"testing"
)

func TestUniqueConstraintsEnforcedByDatabase(t *testing.T) {
	st, _ := newTestStore(t)

	if _, err := st.CreateUser("budi", "Budi", "user", "rahasia"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec(`INSERT INTO users (username, name, role, salt, hash) VALUES ('budi', 'Lain', 'user', 's', 'h')`); err == nil {
		t.Fatal("constraint PRIMARY KEY users.username seharusnya menolak username ganda")
	} else if !isUniqueViolation(err) {
		t.Fatalf("harap unique violation untuk username, dapat %v", err)
	}

	if _, err := st.CreateProduct(ProductInput{Name: "Kain A", Category: "Kain", SKU: "BTK-001", Stock: 1}, "admin"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec(`INSERT INTO products (id, sku, name, category) VALUES (99, 'btk-001', 'Kain B', 'Kain')`); err == nil {
		t.Fatal("unique index SKU (case-insensitive) seharusnya menolak SKU ganda")
	} else if !isUniqueViolation(err) {
		t.Fatalf("harap unique violation untuk SKU, dapat %v", err)
	}
}

func TestOptimisticLockingProductsAndOrders(t *testing.T) {
	st, _ := writeSeedOrders(t)

	base := productByID(t, st, 1)
	if base.Version != 1 {
		t.Fatalf("produk hasil impor harus versi 1, dapat %d", base.Version)
	}

	upd := ProductInput{Name: base.Name, Category: base.Category, Price: 160000, Stock: base.Stock, MinStock: base.MinStock, Version: 1}
	updated, err := st.UpdateProduct(1, upd, "admin")
	if err != nil {
		t.Fatalf("update versi benar: %v", err)
	}
	if updated.Version != 2 || updated.Price != 160000 {
		t.Fatalf("versi harus naik ke 2, dapat %+v", updated)
	}

	// Update dengan versi basi ditolak dan tidak mengubah apa pun.
	if _, err := st.UpdateProduct(1, ProductInput{Name: base.Name, Category: base.Category, Price: 999, Stock: base.Stock, MinStock: base.MinStock, Version: 1}, "admin"); !errors.Is(err, ErrVersionConflict) {
		t.Fatalf("want ErrVersionConflict, dapat %v", err)
	}
	if got := productByID(t, st, 1); got.Price != 160000 || got.Version != 2 {
		t.Fatalf("produk berubah padahal versi basi: %+v", got)
	}

	// AdjustStockVersioned: versi basi ditolak, versi benar diterima.
	if _, err := st.AdjustStockVersioned(1, 2, "restok", "admin", 1); !errors.Is(err, ErrVersionConflict) {
		t.Fatalf("want ErrVersionConflict adjust, dapat %v", err)
	}
	adj, err := st.AdjustStockVersioned(1, 2, "restok", "admin", 2)
	if err != nil {
		t.Fatalf("adjust versi benar: %v", err)
	}
	if adj.Stock != base.Stock+2 || adj.Version != 3 {
		t.Fatalf("adjust tak sesuai: %+v", adj)
	}
	movements, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(movements) != 1 {
		t.Fatalf("adjust gagal tidak boleh mencatat mutasi; total mutasi=%d", len(movements))
	}

	// Order pending: versi basi ditolak, versi benar maju ke 2.
	order, err := st.CreateOrder(OrderInput{Customer: "Budi", Items: []OrderItemIn{{ProductID: 1, Qty: 1}}}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if order.Version != 1 {
		t.Fatalf("order baru harus versi 1, dapat %d", order.Version)
	}
	if _, err := st.UpdateOrderStatusVersioned(order.ID, OrderPaid, "admin", 99); !errors.Is(err, ErrVersionConflict) {
		t.Fatalf("want ErrVersionConflict order, dapat %v", err)
	}
	paid, err := st.UpdateOrderStatusVersioned(order.ID, OrderPaid, "admin", 1)
	if err != nil {
		t.Fatalf("pay versi benar: %v", err)
	}
	if paid.Status != OrderPaid || paid.Version != 2 {
		t.Fatalf("status/versi tak sesuai: %+v", paid)
	}

	// Order kedua (masih pending): cancel dengan versi basi tidak mengembalikan stok.
	stockBefore := productByID(t, st, 1).Stock
	order2, err := st.CreateOrder(OrderInput{Customer: "Sari", Items: []OrderItemIn{{ProductID: 1, Qty: 2}}}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	staleStock := productByID(t, st, 1).Stock
	if _, err := st.UpdateOrderStatusVersioned(order2.ID, OrderCancelled, "admin", 7); !errors.Is(err, ErrVersionConflict) {
		t.Fatalf("want ErrVersionConflict cancel, dapat %v", err)
	}
	if got := productByID(t, st, 1).Stock; got != staleStock {
		t.Fatalf("stok berubah padahal cancel versi basi: %d != %d", got, staleStock)
	}
	cancelled, err := st.UpdateOrderStatusVersioned(order2.ID, OrderCancelled, "admin", 1)
	if err != nil {
		t.Fatalf("cancel versi benar: %v", err)
	}
	if cancelled.Status != OrderCancelled || cancelled.Version != 2 {
		t.Fatalf("cancel tak sesuai: %+v", cancelled)
	}
	if got := productByID(t, st, 1).Stock; got != staleStock+2 || got != stockBefore {
		t.Fatalf("stok setelah cancel harus %d, dapat %d", stockBefore, got)
	}
}

func productByID(t *testing.T, st *Store, id int) Product {
	t.Helper()
	products, err := st.Products()
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range products {
		if p.ID == id {
			return p
		}
	}
	t.Fatalf("produk %d tidak ditemukan", id)
	return Product{}
}

func TestOrderIdempotencyReplayAndConflict(t *testing.T) {
	st, path := writeSeedOrders(t)
	in := OrderInput{Customer: "Idem", Items: []OrderItemIn{{ProductID: 1, Qty: 2}}, IdempotencyKey: "key-123"}

	first, replayed, err := st.CreateOrderIdempotent(in, "admin")
	if err != nil || replayed {
		t.Fatalf("pembuatan pertama harus sukses bukan replay: err=%v replayed=%v", err, replayed)
	}
	stockAfterFirst := productByID(t, st, 1).Stock
	if stockAfterFirst != 8 {
		t.Fatalf("stok harus 8 setelah order, dapat %d", stockAfterFirst)
	}

	second, replayed, err := st.CreateOrderIdempotent(in, "admin")
	if err != nil || !replayed {
		t.Fatalf("request ulang harus replay: err=%v replayed=%v", err, replayed)
	}
	if second.ID != first.ID || second.Code != first.Code {
		t.Fatalf("replay harus mengembalikan order sama: %+v vs %+v", second, first)
	}
	if got := productByID(t, st, 1).Stock; got != stockAfterFirst {
		t.Fatalf("replay tidak boleh memotong stok lagi: %d", got)
	}
	orders, err := st.Orders()
	if err != nil {
		t.Fatal(err)
	}
	movements, err := st.Movements(0)
	if err != nil {
		t.Fatal(err)
	}
	if len(orders) != 1 || len(movements) != 1 {
		t.Fatalf("replay tidak boleh membuat order/mutasi baru: orders=%d movements=%d", len(orders), len(movements))
	}

	// Key sama dengan payload berbeda harus ditolak.
	conflict := OrderInput{Customer: "Idem", Items: []OrderItemIn{{ProductID: 1, Qty: 3}}, IdempotencyKey: "key-123"}
	if _, _, err := st.CreateOrderIdempotent(conflict, "admin"); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("want ErrIdempotencyConflict, dapat %v", err)
	}
	if got := productByID(t, st, 1).Stock; got != stockAfterFirst {
		t.Fatalf("konflik idempotency tidak boleh mengubah stok: %d", got)
	}

	// Idempotency key tersimpan di database: tetap berlaku setelah restart.
	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reloaded.Close() })
	again, replayed, err := reloaded.CreateOrderIdempotent(in, "admin")
	if err != nil || !replayed || again.ID != first.ID {
		t.Fatalf("replay setelah restart gagal: err=%v replayed=%v id=%d", err, replayed, again.ID)
	}

	// Key berbeda membuat order baru.
	other := OrderInput{Customer: "Idem", Items: []OrderItemIn{{ProductID: 1, Qty: 1}}, IdempotencyKey: "key-456"}
	third, replayed, err := st.CreateOrderIdempotent(other, "admin")
	if err != nil || replayed || third.ID == first.ID {
		t.Fatalf("key berbeda harus membuat order baru: err=%v replayed=%v third=%+v", err, replayed, third)
	}
}

func TestActivitiesPersistentWithRetentionAndPurge(t *testing.T) {
	st, path := seedStoreForRestore(t)
	st.RecordActivity("admin", "login", "Masuk ke sistem")

	acts, err := st.Activities()
	if err != nil {
		t.Fatal(err)
	}
	if len(acts) != 1 || acts[0].Action != "login" || acts[0].Actor != "admin" {
		t.Fatalf("aktivitas pertama tak sesuai: %+v", acts)
	}

	// Persisten setelah database dibuka ulang.
	reloaded, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	acts, err = reloaded.Activities()
	if err != nil {
		t.Fatal(err)
	}
	if len(acts) != 1 || acts[0].Action != "login" {
		t.Fatalf("aktivitas tidak persisten setelah restart: %+v", acts)
	}
	_ = reloaded.Close()

	// Retensi jumlah: hanya maxActivities terbaru yang tersisa, terbaru di depan.
	for i := 0; i < 55; i++ {
		st.RecordActivity("admin", "spam", "entri")
	}
	acts, err = st.Activities()
	if err != nil {
		t.Fatal(err)
	}
	if len(acts) != maxActivities {
		t.Fatalf("retensi harus menyisakan %d entri, dapat %d", maxActivities, len(acts))
	}
	if acts[0].Action != "spam" || acts[len(acts)-1].Action != "spam" {
		t.Fatalf("entri terbaru harus di depan: first=%q last=%q", acts[0].Action, acts[len(acts)-1].Action)
	}

	// Retensi umur: entri lebih tua dari activityMaxAge dipangkas saat aktivitas baru dicatat.
	if _, err := st.db.Exec(`INSERT INTO activities (ts, actor, action, detail) VALUES ('2000-01-01T00:00:00Z', 'lama', 'old', 'kedaluwarsa')`); err != nil {
		t.Fatal(err)
	}
	st.RecordActivity("admin", "baru", "masih segar")
	acts, err = st.Activities()
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range acts {
		if a.Action == "old" {
			t.Fatal("entri audit kedaluwarsa seharusnya sudah dipangkas")
		}
	}
	if len(acts) != maxActivities || acts[0].Action != "baru" {
		t.Fatalf("setelah prune: len=%d terbaru=%q", len(acts), acts[0].Action)
	}

	removed, err := st.PurgeActivities()
	if err != nil {
		t.Fatal(err)
	}
	if removed != int64(len(acts)) {
		t.Fatalf("purge harus menghapus %d entri, dapat %d", len(acts), removed)
	}
	acts, err = st.Activities()
	if err != nil {
		t.Fatal(err)
	}
	if len(acts) != 0 {
		t.Fatalf("setelah purge seharusnya kosong, dapat %d", len(acts))
	}
}
