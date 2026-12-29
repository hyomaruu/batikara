package store

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func newBusinessStore(t *testing.T) (*Store, string) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "data.json")
	seed := `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"abc","hash":"` +
		legacyHash("abc", "admin123") +
		`"}],"products":[{"id":1,"sku":"SKU-001","name":"Kain A","category":"Kain","price":10000,"cost":6000,"stock":10,"min_stock":2,"version":1}],"movements":[]}`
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

func TestLocationsTransferAndStock(t *testing.T) {
	st, _ := newBusinessStore(t)

	locs, err := st.Locations()
	if err != nil || len(locs) != 1 || !locs[0].IsDefault {
		t.Fatalf("seed lokasi: %+v err=%v", locs, err)
	}
	toko, err := st.CreateLocation(Location{Code: "TKO-1", Name: "Toko Cabang", Kind: "toko"}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	// stok awal 10 di lokasi default.
	pls, err := st.ProductLocations(1)
	if err != nil || len(pls) != 1 || pls[0].Stock != 10 {
		t.Fatalf("stok per lokasi awal: %+v err=%v", pls, err)
	}
	tr, err := st.TransferStock(TransferInput{FromLocationID: 1, ToLocationID: toko.ID, Items: []TransferItem{{ProductID: 1, Qty: 4}}}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if tr.Code == "" || len(tr.Items) != 1 {
		t.Fatalf("transfer: %+v", tr)
	}
	pls, _ = st.ProductLocations(1)
	total := 0
	byLoc := map[int]int{}
	for _, p := range pls {
		byLoc[p.LocationID] = p.Stock
		total += p.Stock
	}
	if byLoc[1] != 6 || byLoc[toko.ID] != 4 || total != 10 {
		t.Fatalf("setelah transfer: %v total=%d", byLoc, total)
	}
	// transfer melebihi stok asal ditolak.
	if _, err := st.TransferStock(TransferInput{FromLocationID: 1, ToLocationID: toko.ID, Items: []TransferItem{{ProductID: 1, Qty: 99}}}, "admin"); err == nil {
		t.Fatal("transfer berlebih harus ditolak")
	}
	products, _ := st.Products()
	if len(products) != 1 || products[0].Stock != 10 {
		t.Fatalf("total produk harus tetap 10: %+v", products)
	}
}

func TestSupplierPOReceiving(t *testing.T) {
	st, _ := newBusinessStore(t)

	sp, err := st.CreateSupplier(Supplier{Name: "Batik Solo", Contact: "Bu Ani"}, "admin")
	if err != nil || sp.Code == "" {
		t.Fatalf("supplier: %+v err=%v", sp, err)
	}
	po, err := st.CreatePurchaseOrder(PurchaseOrderInput{
		SupplierID: sp.ID,
		Items:      []PurchaseOrderItem{{ProductID: 1, Qty: 5, Cost: 5500}},
	}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if po.Status != "draft" || po.Total != 27500 {
		t.Fatalf("PO draft: %+v", po)
	}
	recv, err := st.ReceivePurchaseOrder(po.ID, "admin")
	if err != nil || recv.Status != "received" {
		t.Fatalf("receive: %+v err=%v", recv, err)
	}
	products, _ := st.Products()
	if products[0].Stock != 15 {
		t.Fatalf("stok setelah PO diterima harus 15: %d", products[0].Stock)
	}
	if _, err := st.ReceivePurchaseOrder(po.ID, "admin"); err == nil {
		t.Fatal("PO diterima dua kali harus ditolak")
	}
}

func TestCustomerDiscountTaxReceivableReturnPL(t *testing.T) {
	st, _ := newBusinessStore(t)

	cust, err := st.CreateCustomer(Customer{Name: "Toko Berkah"}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	// Order 2 x 10000 = 20000; diskon 2000; pajak 10% atas 18000 = 1800; total 19800.
	order, err := st.CreateOrder(OrderInput{
		CustomerID: cust.ID,
		Discount:   2000,
		TaxRateBps: 1000,
		Items:      []OrderItemIn{{ProductID: 1, Qty: 2}},
	}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if order.Subtotal != 20000 || order.Discount != 2000 || order.Tax != 1800 || order.Total != 19800 {
		t.Fatalf("hitungan order: %+v", order)
	}
	if order.Customer != "Toko Berkah" || order.Items[0].Cost != 6000 {
		t.Fatalf("snapshot customer/cost: %+v", order)
	}
	products, _ := st.Products()
	if products[0].Stock != 8 {
		t.Fatalf("stok setelah order harus 8: %d", products[0].Stock)
	}

	// Piutang terbuka = total order pending.
	recs, err := st.Receivables()
	if err != nil || len(recs) != 1 || recs[0].Outstanding != 19800 {
		t.Fatalf("piutang: %+v err=%v", recs, err)
	}

	// Retur 1 barang + refund 9900 (setengah total).
	ret, err := st.CreateReturn(ReturnInput{
		OrderID: order.ID, Reason: "cacat", IsRefund: true, RefundAmount: 9900, Restock: true,
		Items: []ReturnItem{{ProductID: 1, Qty: 1}},
	}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if ret.Code == "" {
		t.Fatalf("retur: %+v", ret)
	}
	products, _ = st.Products()
	if products[0].Stock != 9 {
		t.Fatalf("stok setelah restock retur harus 9: %d", products[0].Stock)
	}
	recs, _ = st.Receivables()
	if len(recs) != 1 || recs[0].Outstanding != 9900 {
		t.Fatalf("piutang setelah refund: %+v", recs)
	}
	// Retur kedua melebihi sisa (terjual 2, diretur 1) ditolak.
	if _, err := st.CreateReturn(ReturnInput{OrderID: order.ID, Items: []ReturnItem{{ProductID: 1, Qty: 2}}}, "admin"); err == nil {
		t.Fatal("retur berlebih harus ditolak")
	}

	// Lunasi lalu L/R: revenue 19800, refund 9900, COGS = 2*6000 - 1*6000 (restock) = 6000.
	if _, err := st.UpdateOrderStatus(order.ID, OrderPaid, "admin"); err != nil {
		t.Fatal(err)
	}
	pl, err := st.ProfitLoss("", "")
	if err != nil {
		t.Fatal(err)
	}
	if pl.Revenue != 19800 || pl.Refunds != 9900 || pl.COGS != 6000 || pl.GrossProfit != 3900 || pl.OrdersPaid != 1 {
		t.Fatalf("laba-rugi: %+v", pl)
	}
}

func TestTenantIsolation(t *testing.T) {
	dir := t.TempDir()
	seedDefault := `{"users":[{"username":"admin","name":"Admin","role":"admin","salt":"a","hash":"h"}],"products":[],"movements":[]}`
	if err := os.WriteFile(filepath.Join(dir, "data.json"), []byte(seedDefault), 0644); err != nil {
		t.Fatal(err)
	}
	reg, err := NewTenantRegistry(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reg.Close() }()

	def, _ := reg.StoreFor("")
	if _, err := def.CreateProduct(ProductInput{Name: "Produk Default", Category: "Kain", Stock: 1}, "admin"); err != nil {
		t.Fatal(err)
	}
	if _, err := reg.CreateTenant("tokoabc", "kasir", "Kasir", "rahasia123"); err != nil {
		t.Fatal(err)
	}
	other, found := reg.StoreFor("tokoabc")
	if !found {
		t.Fatal("tenant baru tidak ditemukan")
	}
	products, err := other.Products()
	if err != nil || len(products) != 0 {
		t.Fatalf("tenant lain harus kosong (isolasi): %+v err=%v", products, err)
	}
	// login admin tenant baru (hash bcrypt dari seed) berfungsi.
	if _, ok, err := other.Authenticate("kasir", "rahasia123"); err != nil || !ok {
		t.Fatalf("login admin tenant baru: ok=%v err=%v", ok, err)
	}
	// tenant tak dikenal jatuh ke default.
	fallback, found := reg.StoreFor("tidakada")
	if found || fallback != def {
		t.Fatalf("fallback: found=%v same=%v", found, fallback == def)
	}
	if !ValidTenantSlug("toko-1") || ValidTenantSlug("default") || ValidTenantSlug("A") {
		t.Fatal("validasi slug keliru")
	}
	_ = context.Background()
}
