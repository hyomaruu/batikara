package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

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
