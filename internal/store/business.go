package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

// --- Supplier ---

func scanSupplier(row interface{ Scan(...any) error }) (Supplier, error) {
	var sp Supplier
	var active int
	err := row.Scan(&sp.ID, &sp.Code, &sp.Name, &sp.Contact, &sp.Email, &sp.Phone, &sp.Address, &active, &sp.CreatedAt, &sp.UpdatedAt)
	sp.IsActive = active != 0
	return sp, err
}

const supplierCols = `id, code, name, contact, email, phone, address, is_active, created_at, updated_at`

func supplierByID(q dbtx, id int) (Supplier, error) {
	sp, err := scanSupplier(q.QueryRow(`SELECT `+supplierCols+` FROM suppliers WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Supplier{}, ErrNotFound
	}
	return sp, err
}

// Suppliers mengembalikan semua supplier.
func (s *Store) Suppliers() ([]Supplier, error) {
	rows, err := s.db.Query(`SELECT ` + supplierCols + ` FROM suppliers ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Supplier, 0)
	for rows.Next() {
		sp, err := scanSupplier(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, sp)
	}
	return out, rows.Err()
}

// CreateSupplier membuat supplier baru (kode auto SUP-### bila kosong).
func (s *Store) CreateSupplier(in Supplier, actor string) (Supplier, error) {
	in.Code = strings.ToUpper(strings.TrimSpace(in.Code))
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return Supplier{}, fmt.Errorf("nama supplier wajib diisi")
	}
	var out Supplier
	err := s.withTx(func(tx *sql.Tx) error {
		id, err := nextID(tx, "suppliers")
		if err != nil {
			return err
		}
		if in.Code == "" {
			in.Code = fmt.Sprintf("SUP-%03d", id)
		}
		now := time.Now().UTC().Format(time.RFC3339)
		active := 1
		if !in.IsActive {
			// supplier baru selalu aktif kecuali disebut eksplisit lewat IsActive=false dari handler dengan kode khusus;
			// di sini default aktif (nilai bool zero dari JSON dianggap aktif).
			active = 1
		}
		if _, err := tx.Exec(`INSERT INTO suppliers (id, code, name, contact, email, phone, address, is_active, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id, in.Code, in.Name, strings.TrimSpace(in.Contact), strings.TrimSpace(in.Email), strings.TrimSpace(in.Phone), strings.TrimSpace(in.Address), active, now, now); err != nil {
			if isUniqueViolation(err) {
				return ErrDuplicate
			}
			return err
		}
		sp, err := supplierByID(tx, id)
		if err != nil {
			return err
		}
		out = sp
		return nil
	})
	if err != nil {
		return Supplier{}, err
	}
	return out, nil
}

// --- Purchase Order ---

func poItems(q dbtx, poID int) ([]PurchaseOrderItem, error) {
	rows, err := q.Query(`SELECT product_id, product_name, qty, cost FROM purchase_order_items WHERE po_id = ? ORDER BY position`, poID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]PurchaseOrderItem, 0)
	for rows.Next() {
		var it PurchaseOrderItem
		if err := rows.Scan(&it.ProductID, &it.ProductName, &it.Qty, &it.Cost); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// CreatePurchaseOrder membuat PO (status draft).
func (s *Store) CreatePurchaseOrder(in PurchaseOrderInput, actor string) (PurchaseOrder, error) {
	if in.SupplierID <= 0 || len(in.Items) == 0 || utf8.RuneCountInString(in.Note) > 240 {
		return PurchaseOrder{}, fmt.Errorf("supplier dan item PO wajib diisi")
	}
	var out PurchaseOrder
	err := s.withTx(func(tx *sql.Tx) error {
		if _, err := supplierByID(tx, in.SupplierID); err != nil {
			return err
		}
		locID := in.LocationID
		if locID <= 0 {
			id, err := defaultLocationID(tx)
			if err != nil {
				return err
			}
			locID = id
		}
		if _, err := locationByID(tx, locID); err != nil {
			return err
		}
		id, err := nextID(tx, "purchase_orders")
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		code := fmt.Sprintf("PO-%03d", id)
		if _, err := tx.Exec(`INSERT INTO purchase_orders (id, code, supplier_id, location_id, status, note, created_by, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?)`, id, code, in.SupplierID, locID, strings.TrimSpace(in.Note), actor, now, now); err != nil {
			return err
		}
		total := 0
		for i, it := range in.Items {
			if it.ProductID <= 0 || it.Qty <= 0 || it.Cost < 0 {
				return fmt.Errorf("item PO tidak valid")
			}
			prod, err := getProduct(tx, it.ProductID)
			if err != nil {
				return err
			}
			name := it.ProductName
			if name == "" {
				name = prod.Name
			}
			if _, err := tx.Exec(`INSERT INTO purchase_order_items (po_id, position, product_id, product_name, qty, cost) VALUES (?, ?, ?, ?, ?, ?)`,
				id, i, it.ProductID, name, it.Qty, it.Cost); err != nil {
				return err
			}
			total += it.Qty * it.Cost
			in.Items[i].ProductName = name
		}
		out = PurchaseOrder{ID: id, Code: code, SupplierID: in.SupplierID, LocationID: locID, Status: "draft", Note: strings.TrimSpace(in.Note), CreatedBy: actor, CreatedAt: now, UpdatedAt: now, Total: total, Items: in.Items}
		return nil
	})
	if err != nil {
		return PurchaseOrder{}, err
	}
	return out, nil
}

// PurchaseOrders mengembalikan daftar PO terbaru lebih dulu.
func (s *Store) PurchaseOrders() ([]PurchaseOrder, error) {
	rows, err := s.db.Query(`SELECT id, code, supplier_id, location_id, status, note, created_by, created_at, updated_at FROM purchase_orders ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]PurchaseOrder, 0)
	for rows.Next() {
		var po PurchaseOrder
		if err := rows.Scan(&po.ID, &po.Code, &po.SupplierID, &po.LocationID, &po.Status, &po.Note, &po.CreatedBy, &po.CreatedAt, &po.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, po)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		items, err := poItems(s.db, out[i].ID)
		if err != nil {
			return nil, err
		}
		total := 0
		for _, it := range items {
			total += it.Qty * it.Cost
		}
		out[i].Items = items
		out[i].Total = total
	}
	return out, nil
}

// ReceivePurchaseOrder menandai PO diterima: stok lokasi tujuan bertambah + mutasi "in".
func (s *Store) ReceivePurchaseOrder(id int, actor string) (PurchaseOrder, error) {
	var out PurchaseOrder
	err := s.withTx(func(tx *sql.Tx) error {
		var po PurchaseOrder
		err := tx.QueryRow(`SELECT id, code, supplier_id, location_id, status, note, created_by, created_at, updated_at FROM purchase_orders WHERE id = ?`, id).
			Scan(&po.ID, &po.Code, &po.SupplierID, &po.LocationID, &po.Status, &po.Note, &po.CreatedBy, &po.CreatedAt, &po.UpdatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if po.Status != "draft" && po.Status != "ordered" {
			return ErrOrderState
		}
		items, err := poItems(tx, id)
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		for _, it := range items {
			prod, err := getProduct(tx, it.ProductID)
			if err != nil {
				return err
			}
			before, err := getLocationStock(tx, it.ProductID, po.LocationID)
			if err != nil {
				return err
			}
			if _, err := addLocationStock(tx, it.ProductID, po.LocationID, it.Qty); err != nil {
				return err
			}
			if err := syncTotalStok(tx, it.ProductID); err != nil {
				return err
			}
			if err := appendMovementLoc(tx, actor, prod, "in", it.Qty, before, before+it.Qty, "Stok masuk "+po.Code, po.LocationID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`UPDATE purchase_orders SET status = 'received', updated_at = ? WHERE id = ?`, now, id); err != nil {
			return err
		}
		po.Status = "received"
		po.UpdatedAt = now
		po.Items = items
		for _, it := range items {
			po.Total += it.Qty * it.Cost
		}
		out = po
		return nil
	})
	if err != nil {
		return PurchaseOrder{}, err
	}
	for _, it := range out.Items {
		if p, ferr := s.FindProduct(it.ProductID); ferr == nil {
			s.NotifyStock(StockEvent{ProductID: it.ProductID, Stock: p.Stock, Type: "in", Note: out.Code})
		}
	}
	return out, nil
}

// --- Customers ---

func scanCustomer(row interface{ Scan(...any) error }) (Customer, error) {
	var c Customer
	var active int
	err := row.Scan(&c.ID, &c.Code, &c.Name, &c.Email, &c.Phone, &c.Address, &c.CreditLimit, &active, &c.CreatedAt, &c.UpdatedAt)
	c.IsActive = active != 0
	return c, err
}

const customerCols = `id, code, name, email, phone, address, credit_limit, is_active, created_at, updated_at`

func customerByID(q dbtx, id int) (Customer, error) {
	c, err := scanCustomer(q.QueryRow(`SELECT `+customerCols+` FROM customers WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Customer{}, ErrNotFound
	}
	return c, err
}

// Customers mengembalikan semua pelanggan.
func (s *Store) Customers() ([]Customer, error) {
	rows, err := s.db.Query(`SELECT ` + customerCols + ` FROM customers ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Customer, 0)
	for rows.Next() {
		c, err := scanCustomer(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// CreateCustomer membuat pelanggan baru (kode auto CST-### bila kosong).
func (s *Store) CreateCustomer(in Customer, actor string) (Customer, error) {
	in.Code = strings.ToUpper(strings.TrimSpace(in.Code))
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return Customer{}, fmt.Errorf("nama pelanggan wajib diisi")
	}
	if in.CreditLimit < 0 {
		return Customer{}, fmt.Errorf("batas kredit tidak boleh negatif")
	}
	var out Customer
	err := s.withTx(func(tx *sql.Tx) error {
		id, err := nextID(tx, "customers")
		if err != nil {
			return err
		}
		if in.Code == "" {
			in.Code = fmt.Sprintf("CST-%03d", id)
		}
		now := time.Now().UTC().Format(time.RFC3339)
		if _, err := tx.Exec(`INSERT INTO customers (id, code, name, email, phone, address, credit_limit, is_active, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			id, in.Code, in.Name, strings.TrimSpace(in.Email), strings.TrimSpace(in.Phone), strings.TrimSpace(in.Address), in.CreditLimit, now, now); err != nil {
			if isUniqueViolation(err) {
				return ErrDuplicate
			}
			return err
		}
		c, err := customerByID(tx, id)
		if err != nil {
			return err
		}
		out = c
		return nil
	})
	if err != nil {
		return Customer{}, err
	}
	return out, nil
}

// --- Receivables ---

// Receivables menghitung piutang terbuka: order pending/pasti belum lunas dikurangi refund retur.
func (s *Store) Receivables() ([]Receivable, error) {
	rows, err := s.db.Query(`
		SELECT o.id, o.code, o.customer, o.customer_id, o.total, o.created_at,
			COALESCE((SELECT SUM(refund_amount) FROM returns r WHERE r.order_id = o.id), 0)
		FROM orders o
		WHERE o.status = 'pending'
		  AND o.total - COALESCE((SELECT SUM(refund_amount) FROM returns r WHERE r.order_id = o.id), 0) > 0
		ORDER BY o.id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Receivable, 0)
	for rows.Next() {
		var rec Receivable
		if err := rows.Scan(&rec.OrderID, &rec.OrderCode, &rec.CustomerName, &rec.CustomerID, &rec.Total, &rec.CreatedAt, &rec.Refunded); err != nil {
			return nil, err
		}
		rec.Outstanding = rec.Total - rec.Refunded
		out = append(out, rec)
	}
	return out, rows.Err()
}

// --- Returns ---

func returnItems(q dbtx, returnID int) ([]ReturnItem, error) {
	rows, err := q.Query(`SELECT product_id, qty, price FROM return_items WHERE return_id = ? ORDER BY position`, returnID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]ReturnItem, 0)
	for rows.Next() {
		var it ReturnItem
		if err := rows.Scan(&it.ProductID, &it.Qty, &it.Price); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// Returns mengembalikan daftar retur terbaru lebih dulu.
func (s *Store) Returns() ([]ReturnRecord, error) {
	rows, err := s.db.Query(`SELECT id, code, order_id, reason, is_refund, refund_amount, restock, created_by, created_at FROM returns ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]ReturnRecord, 0)
	for rows.Next() {
		var r ReturnRecord
		var isRef, restock int
		if err := rows.Scan(&r.ID, &r.Code, &r.OrderID, &r.Reason, &isRef, &r.RefundAmount, &restock, &r.CreatedBy, &r.CreatedAt); err != nil {
			return nil, err
		}
		r.IsRefund = isRef != 0
		r.Restock = restock != 0
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		items, err := returnItems(s.db, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Items = items
	}
	return out, nil
}

// CreateReturn mencatat retur/refund atas order; stok kembali ke lokasi order bila restock.
func (s *Store) CreateReturn(in ReturnInput, actor string) (ReturnRecord, error) {
	if in.OrderID <= 0 || len(in.Items) == 0 {
		return ReturnRecord{}, fmt.Errorf("order dan item retur wajib diisi")
	}
	if in.RefundAmount < 0 {
		return ReturnRecord{}, fmt.Errorf("nominal refund tidak boleh negatif")
	}
	var out ReturnRecord
	err := s.withTx(func(tx *sql.Tx) error {
		order, err := getOrder(tx, in.OrderID)
		if err != nil {
			return err
		}
		if order.Status == OrderCancelled {
			return ErrOrderState
		}
		// qty terjual per produk dan yang sudah diretur sebelumnya (restock saja yang mengurangi sisa).
		sold := map[int]int{}
		price := map[int]int{}
		for _, it := range order.Items {
			sold[it.ProductID] += it.Qty
			price[it.ProductID] = it.Price
		}
		returned := map[int]int{}
		rows, err := tx.Query(`SELECT ri.product_id, ri.qty FROM return_items ri JOIN returns r ON r.id = ri.return_id WHERE r.order_id = ? AND r.restock = 1`, in.OrderID)
		if err != nil {
			return err
		}
		for rows.Next() {
			var pid, qty int
			if err := rows.Scan(&pid, &qty); err != nil {
				_ = rows.Close()
				return err
			}
			returned[pid] += qty
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return err
		}
		_ = rows.Close()

		id, err := nextID(tx, "returns")
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		code := fmt.Sprintf("RET-%03d", id)
		isRef, restock := 0, 0
		if in.IsRefund {
			isRef = 1
		}
		if in.Restock {
			restock = 1
		}
		if _, err := tx.Exec(`INSERT INTO returns (id, code, order_id, reason, is_refund, refund_amount, restock, created_by, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, code, in.OrderID, strings.TrimSpace(in.Reason), isRef, in.RefundAmount, restock, actor, now); err != nil {
			return err
		}
		for i, it := range in.Items {
			if it.ProductID <= 0 || it.Qty <= 0 {
				return fmt.Errorf("item retur tidak valid")
			}
			if it.Qty > sold[it.ProductID]-returned[it.ProductID] {
				return fmt.Errorf("qty retur melebihi yang terjual untuk produk %d", it.ProductID)
			}
			p := price[it.ProductID]
			if it.Price != 0 {
				p = it.Price
			}
			if _, err := tx.Exec(`INSERT INTO return_items (return_id, position, product_id, qty, price) VALUES (?, ?, ?, ?, ?)`, id, i, it.ProductID, it.Qty, p); err != nil {
				return err
			}
			if in.Restock {
				prod, err := getProduct(tx, it.ProductID)
				if err != nil {
					return err
				}
				loc := order.LocationID
				if loc <= 0 {
					loc, _ = defaultLocationID(tx)
				}
				before, err := getLocationStock(tx, it.ProductID, loc)
				if err != nil {
					return err
				}
				if _, err := addLocationStock(tx, it.ProductID, loc, it.Qty); err != nil {
					return err
				}
				if err := syncTotalStok(tx, it.ProductID); err != nil {
					return err
				}
				if err := appendMovementLoc(tx, actor, prod, "in", it.Qty, before, before+it.Qty, "Retur "+code+" ("+order.Code+")", loc); err != nil {
					return err
				}
			}
		}
		items := append([]ReturnItem(nil), in.Items...)
		out = ReturnRecord{ID: id, Code: code, OrderID: in.OrderID, Reason: strings.TrimSpace(in.Reason), IsRefund: in.IsRefund, RefundAmount: in.RefundAmount, Restock: in.Restock, CreatedBy: actor, CreatedAt: now, Items: items}
		return nil
	})
	if err != nil {
		return ReturnRecord{}, err
	}
	if out.Restock {
		for _, it := range out.Items {
			if p, ferr := s.FindProduct(it.ProductID); ferr == nil {
				s.NotifyStock(StockEvent{ProductID: it.ProductID, Stock: p.Stock, Type: "in", Note: out.Code})
			}
		}
	}
	return out, nil
}

// --- Profit & Loss ---

// ProfitLoss menghitung laba-rugi periode [from,to] (tanggal RFC3339; kosong = semua)
// atas order berstatus paid. COGS memakai snapshot cost per item; retur restock mengurangi COGS.
func (s *Store) ProfitLoss(from, to string) (ProfitLoss, error) {
	var pl ProfitLoss
	pl.From, pl.To = from, to

	var revenue, discounts, taxes sql.NullInt64
	var cnt sql.NullInt64
	q := `SELECT COUNT(*), COALESCE(SUM(total),0), COALESCE(SUM(discount),0), COALESCE(SUM(tax),0) FROM orders WHERE status = 'paid'`
	args := []any{}
	if from != "" {
		q += ` AND created_at >= ?`
		args = append(args, from)
	}
	if to != "" {
		q += ` AND created_at <= ?`
		args = append(args, to)
	}
	if err := s.db.QueryRow(q, args...).Scan(&cnt, &revenue, &discounts, &taxes); err != nil {
		return pl, err
	}
	pl.OrdersPaid = int(cnt.Int64)
	pl.Revenue = int(revenue.Int64)
	pl.Discounts = int(discounts.Int64)
	pl.Taxes = int(taxes.Int64)

	// COGS dari snapshot cost item order paid.
	var cogs sql.NullInt64
	cq := `SELECT COALESCE(SUM(oi.qty * oi.cost),0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status = 'paid'`
	cargs := []any{}
	if from != "" {
		cq += ` AND o.created_at >= ?`
		cargs = append(cargs, from)
	}
	if to != "" {
		cq += ` AND o.created_at <= ?`
		cargs = append(cargs, to)
	}
	if err := s.db.QueryRow(cq, cargs...).Scan(&cogs); err != nil {
		return pl, err
	}
	pl.COGS = int(cogs.Int64)

	// Refund & retur: refund mengurangi revenue bersih; qty restock mengurangi COGS sebesar harga snapshot order.
	var refunds, retCount sql.NullInt64
	rq := `SELECT COUNT(*), COALESCE(SUM(r.refund_amount),0) FROM returns r JOIN orders o ON o.id = r.order_id
		WHERE o.status = 'paid'`
	rargs := []any{}
	if from != "" {
		rq += ` AND r.created_at >= ?`
		rargs = append(rargs, from)
	}
	if to != "" {
		rq += ` AND r.created_at <= ?`
		rargs = append(rargs, to)
	}
	if err := s.db.QueryRow(rq, rargs...).Scan(&retCount, &refunds); err != nil {
		return pl, err
	}
	pl.ReturnsCount = int(retCount.Int64)
	pl.Refunds = int(refunds.Int64)

	var retCOGS sql.NullInt64
	rcq := `SELECT COALESCE(SUM(ri.qty * oi.cost),0) FROM return_items ri
		JOIN returns r ON r.id = ri.return_id
		JOIN orders o ON o.id = r.order_id
		JOIN order_items oi ON oi.order_id = o.id AND oi.product_id = ri.product_id
		WHERE o.status = 'paid' AND r.restock = 1`
	rcargs := []any{}
	if from != "" {
		rcq += ` AND r.created_at >= ?`
		rcargs = append(rcargs, from)
	}
	if to != "" {
		rcq += ` AND r.created_at <= ?`
		rcargs = append(rcargs, to)
	}
	if err := s.db.QueryRow(rcq, rcargs...).Scan(&retCOGS); err != nil {
		return pl, err
	}
	pl.COGS -= int(retCOGS.Int64)
	pl.GrossProfit = (pl.Revenue - pl.Refunds) - pl.COGS
	return pl, nil
}
