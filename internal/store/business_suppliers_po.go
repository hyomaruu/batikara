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
