package store

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// dbtx adalah subset *sql.DB / *sql.Tx yang dipakai helper kueri.
type dbtx interface {
	Exec(query string, args ...any) (sql.Result, error)
	Query(query string, args ...any) (*sql.Rows, error)
	QueryRow(query string, args ...any) *sql.Row
}

func openDB(dbPath string) (*sql.DB, error) {
	dsn := "file:" + filepath.ToSlash(dbPath) +
		"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=synchronous(NORMAL)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return db, nil
}

func removeDBFiles(dbPath string) {
	for _, p := range []string{dbPath, dbPath + "-wal", dbPath + "-shm"} {
		_ = os.Remove(p)
	}
}

func (s *Store) migrate() error {
	if _, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		version INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		applied_at TEXT NOT NULL
	)`); err != nil {
		return err
	}
	for _, m := range migrations {
		var applied int
		if err := s.db.QueryRow(`SELECT COUNT(*) FROM schema_migrations WHERE version = ?`, m.version).Scan(&applied); err != nil {
			return err
		}
		if applied > 0 {
			continue
		}
		err := s.withTx(func(tx *sql.Tx) error {
			if _, err := tx.Exec(m.sql); err != nil {
				return fmt.Errorf("migrasi %d (%s): %w", m.version, m.name, err)
			}
			_, err := tx.Exec(`INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
				m.version, m.name, time.Now().UTC().Format(time.RFC3339))
			return err
		})
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) withTx(fn func(tx *sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		_ = tx.Rollback()
		return err
	}
	return tx.Commit()
}

func nextID(q dbtx, table string) (int, error) {
	var id int
	switch table {
	case "products", "movements", "orders", "locations", "transfers", "suppliers", "purchase_orders", "customers", "returns":
	default:
		return 0, fmt.Errorf("tabel tidak dikenal: %s", table)
	}
	if err := q.QueryRow(`SELECT COALESCE(MAX(id), 0) + 1 FROM ` + table).Scan(&id); err != nil {
		return 0, err
	}
	return id, nil
}

func normalizeData(d *Data) {
	if d.Users == nil {
		d.Users = []User{}
	}
	if d.Products == nil {
		d.Products = []Product{}
	}
	if d.Movements == nil {
		d.Movements = []Movement{}
	}
	if d.Orders == nil {
		d.Orders = []Order{}
	}
	if d.Locations == nil {
		d.Locations = []Location{}
	}
	if d.Suppliers == nil {
		d.Suppliers = []Supplier{}
	}
	if d.PurchaseOrders == nil {
		d.PurchaseOrders = []PurchaseOrder{}
	}
	if d.Transfers == nil {
		d.Transfers = []Transfer{}
	}
	if d.Customers == nil {
		d.Customers = []Customer{}
	}
	if d.Returns == nil {
		d.Returns = []ReturnRecord{}
	}
	// Lokasi default wajib ada agar stok per lokasi konsisten.
	hasDefault := false
	for _, l := range d.Locations {
		if l.IsDefault {
			hasDefault = true
			break
		}
	}
	if !hasDefault {
		if len(d.Locations) > 0 {
			d.Locations[0].IsDefault = true
		} else {
			d.Locations = []Location{{ID: 1, Code: "GUDANG-UTAMA", Name: "Gudang Utama", Kind: "gudang", IsDefault: true}}
		}
	}
}

func exportData(q dbtx) (Data, error) {
	users, err := queryUsers(q)
	if err != nil {
		return Data{}, err
	}
	products, err := queryProducts(q)
	if err != nil {
		return Data{}, err
	}
	movements, err := queryMovements(q, 0, false)
	if err != nil {
		return Data{}, err
	}
	orders, err := queryOrders(q, false)
	if err != nil {
		return Data{}, err
	}
	locations, err := queryLocations(q)
	if err != nil {
		return Data{}, err
	}
	suppliers, err := querySuppliers(q)
	if err != nil {
		return Data{}, err
	}
	pos, err := queryPurchaseOrders(q)
	if err != nil {
		return Data{}, err
	}
	transfers, err := queryTransfers(q)
	if err != nil {
		return Data{}, err
	}
	customers, err := queryCustomers(q)
	if err != nil {
		return Data{}, err
	}
	returns, err := queryReturns(q)
	if err != nil {
		return Data{}, err
	}
	return Data{Users: users, Products: products, Movements: movements, Orders: orders,
		Locations: locations, Suppliers: suppliers, PurchaseOrders: pos, Transfers: transfers, Customers: customers, Returns: returns}, nil
}

func replaceAll(tx *sql.Tx, d Data) error {
	for _, stmt := range []string{
		`DELETE FROM return_items`,
		`DELETE FROM returns`,
		`DELETE FROM transfer_items`,
		`DELETE FROM transfers`,
		`DELETE FROM purchase_order_items`,
		`DELETE FROM purchase_orders`,
		`DELETE FROM suppliers`,
		`DELETE FROM customers`,
		`DELETE FROM order_items`,
		`DELETE FROM orders`,
		`DELETE FROM movements`,
		`DELETE FROM product_locations`,
		`DELETE FROM locations`,
		`DELETE FROM products`,
		`DELETE FROM users`,
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	for _, l := range d.Locations {
		isDef := 0
		if l.IsDefault {
			isDef = 1
		}
		kind := l.Kind
		if kind == "" {
			kind = "gudang"
		}
		if _, err := tx.Exec(`INSERT INTO locations (id, code, name, kind, address, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			l.ID, l.Code, l.Name, kind, l.Address, isDef, l.CreatedAt); err != nil {
			return err
		}
	}
	for _, u := range d.Users {
		if err := insertUser(tx, u); err != nil {
			return err
		}
	}
	for _, c := range d.Customers {
		active := 0
		if c.IsActive {
			active = 1
		}
		if _, err := tx.Exec(`INSERT INTO customers (id, code, name, email, phone, address, credit_limit, is_active, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, c.ID, c.Code, c.Name, c.Email, c.Phone, c.Address, c.CreditLimit, active, c.CreatedAt, c.UpdatedAt); err != nil {
			return err
		}
	}
	for _, sp := range d.Suppliers {
		active := 0
		if sp.IsActive {
			active = 1
		}
		if _, err := tx.Exec(`INSERT INTO suppliers (id, code, name, contact, email, phone, address, is_active, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, sp.ID, sp.Code, sp.Name, sp.Contact, sp.Email, sp.Phone, sp.Address, active, sp.CreatedAt, sp.UpdatedAt); err != nil {
			return err
		}
	}
	for _, p := range d.Products {
		if err := insertProduct(tx, p); err != nil {
			return err
		}
		// Stok per lokasi dari backup bila ada; selain itu seluruh stok ke lokasi default.
		if len(p.Locations) > 0 {
			for _, ls := range p.Locations {
				if err := setLocationStock(tx, p.ID, ls.LocationID, ls.Stock); err != nil {
					return err
				}
			}
		} else if defID, derr := defaultLocationID(tx); derr == nil {
			if err := setLocationStock(tx, p.ID, defID, p.Stock); err != nil {
				return err
			}
		}
	}
	for _, m := range d.Movements {
		if err := insertMovement(tx, m); err != nil {
			return err
		}
	}
	for _, o := range d.Orders {
		if o.Subtotal == 0 {
			o.Subtotal = o.Total
		}
		if o.LocationID <= 0 {
			o.LocationID, _ = defaultLocationID(tx)
		}
		if err := insertOrder(tx, o, "", ""); err != nil {
			return err
		}
	}
	for _, po := range d.PurchaseOrders {
		if _, err := tx.Exec(`INSERT INTO purchase_orders (id, code, supplier_id, location_id, status, note, created_by, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, po.ID, po.Code, po.SupplierID, po.LocationID, po.Status, po.Note, po.CreatedBy, po.CreatedAt, po.UpdatedAt); err != nil {
			return err
		}
		for i, it := range po.Items {
			if _, err := tx.Exec(`INSERT INTO purchase_order_items (po_id, position, product_id, product_name, qty, cost) VALUES (?, ?, ?, ?, ?, ?)`,
				po.ID, i, it.ProductID, it.ProductName, it.Qty, it.Cost); err != nil {
				return err
			}
		}
	}
	for _, tr := range d.Transfers {
		if _, err := tx.Exec(`INSERT INTO transfers (id, code, from_location_id, to_location_id, status, note, created_by, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, tr.ID, tr.Code, tr.FromLocationID, tr.ToLocationID, tr.Status, tr.Note, tr.CreatedBy, tr.CreatedAt); err != nil {
			return err
		}
		for i, it := range tr.Items {
			if _, err := tx.Exec(`INSERT INTO transfer_items (transfer_id, position, product_id, qty) VALUES (?, ?, ?, ?)`, tr.ID, i, it.ProductID, it.Qty); err != nil {
				return err
			}
		}
	}
	for _, r := range d.Returns {
		isRef, restock := 0, 0
		if r.IsRefund {
			isRef = 1
		}
		if r.Restock {
			restock = 1
		}
		if _, err := tx.Exec(`INSERT INTO returns (id, code, order_id, reason, is_refund, refund_amount, restock, created_by, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, r.ID, r.Code, r.OrderID, r.Reason, isRef, r.RefundAmount, restock, r.CreatedBy, r.CreatedAt); err != nil {
			return err
		}
		for i, it := range r.Items {
			if _, err := tx.Exec(`INSERT INTO return_items (return_id, position, product_id, qty, price) VALUES (?, ?, ?, ?, ?)`, r.ID, i, it.ProductID, it.Qty, it.Price); err != nil {
				return err
			}
		}
	}
	return nil
}

// importLegacy mengimpor isi data.json lama ke database kosong dalam satu transaksi.
func (s *Store) importLegacy(d Data) error {
	normalizeData(&d)
	return s.withTx(func(tx *sql.Tx) error {
		return replaceAll(tx, d)
	})
}
