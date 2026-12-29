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

type migration struct {
	version int
	name    string
	sql     string
}

var migrations = []migration{
	{1, "init", `
CREATE TABLE users (
  username TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','user')),
  salt TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  motif TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  material TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',
  supplier TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX idx_products_sku_nocase ON products(sku COLLATE NOCASE) WHERE sku <> '';
CREATE TABLE movements (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('initial','in','out','adjust')),
  delta INTEGER NOT NULL,
  stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
  stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_movements_product ON movements(product_id);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending','paid','cancelled')),
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  qty INTEGER NOT NULL CHECK (qty > 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  PRIMARY KEY (order_id, position)
);
`},
	{2, "activity_versions_idempotency", `
ALTER TABLE products ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN idempotency_key TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN request_hash TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX idx_orders_idempotency_key ON orders(idempotency_key) WHERE idempotency_key <> '';
CREATE TABLE activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_activities_ts ON activities(ts);
`},
	{3, "auth_sessions_rbac", `
CREATE TABLE users_new (
  username TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (length(trim(role)) > 0),
  salt TEXT NOT NULL DEFAULT '',
  hash TEXT NOT NULL
);
INSERT INTO users_new (username, name, role, salt, hash)
  SELECT username, name, role, salt, hash FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
CREATE TABLE roles (
  name TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE role_permissions (
  role TEXT NOT NULL REFERENCES roles(name) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);
INSERT INTO roles (name, label, is_system, created_at) VALUES
  ('admin', 'Administrator', 1, strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('user', 'Pengguna', 1, strftime('%Y-%m-%dT%H:%M:%SZ','now'));
INSERT INTO role_permissions (role, permission) VALUES
  ('admin', 'product.read'),
  ('admin', 'product.write'),
  ('admin', 'product.delete'),
  ('admin', 'stock.adjust'),
  ('admin', 'order.read'),
  ('admin', 'order.create'),
  ('admin', 'order.status'),
  ('admin', 'user.read'),
  ('admin', 'user.write'),
  ('admin', 'user.delete'),
  ('admin', 'role.manage'),
  ('admin', 'report.read'),
  ('admin', 'backup.export'),
  ('admin', 'backup.restore'),
  ('admin', 'activity.read'),
  ('admin', 'activity.purge'),
  ('user', 'product.read'),
  ('user', 'order.read'),
  ('user', 'order.create'),
  ('user', 'report.read'),
  ('user', 'activity.read');
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_username ON sessions(username);
CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  ip TEXT NOT NULL,
  failures INTEGER NOT NULL,
  first_at TEXT NOT NULL,
  locked_until TEXT NOT NULL DEFAULT ''
);
`},
	{4, "jobs_queue", `
CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('report.daily','stock.low','report.recap')),
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_jobs_status_created ON jobs(status, created_at);
`},
	{5, "locations_stock", `
CREATE TABLE locations (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'gudang' CHECK (kind IN ('gudang','toko')),
  address TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE product_locations (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  PRIMARY KEY (product_id, location_id)
);
INSERT INTO locations (id, code, name, kind, address, is_default, created_at)
  VALUES (1, 'GUDANG-UTAMA', 'Gudang Utama', 'gudang', '', 1, strftime('%Y-%m-%dT%H:%M:%SZ','now'));
INSERT INTO product_locations (product_id, location_id, stock)
  SELECT id, 1, stock FROM products;
ALTER TABLE movements ADD COLUMN location_id INTEGER NOT NULL DEFAULT 1;
`},
	{6, "suppliers_po_transfers", `
CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE purchase_orders (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  location_id INTEGER NOT NULL REFERENCES locations(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ordered','received','cancelled')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE purchase_order_items (
  po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL CHECK (qty > 0),
  cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0),
  PRIMARY KEY (po_id, position)
);
CREATE TABLE transfers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  from_location_id INTEGER NOT NULL REFERENCES locations(id),
  to_location_id INTEGER NOT NULL REFERENCES locations(id),
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done','cancelled')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE transfer_items (
  transfer_id INTEGER NOT NULL REFERENCES transfers(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (transfer_id, position)
);
`},
	{7, "customers_totals_returns", `
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  credit_limit INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
ALTER TABLE orders ADD COLUMN customer_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN location_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN subtotal INTEGER NOT NULL DEFAULT 0 CHECK (subtotal >= 0);
ALTER TABLE orders ADD COLUMN discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0);
ALTER TABLE orders ADD COLUMN tax INTEGER NOT NULL DEFAULT 0 CHECK (tax >= 0);
UPDATE orders SET subtotal = total;
ALTER TABLE order_items ADD COLUMN cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0);
CREATE TABLE returns (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  is_refund INTEGER NOT NULL DEFAULT 1,
  refund_amount INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  restock INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE return_items (
  return_id INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  PRIMARY KEY (return_id, position)
);
`},
	{8, "permissions_v2", `
INSERT OR IGNORE INTO role_permissions (role, permission) VALUES
  ('admin', 'location.read'),
  ('admin', 'location.write'),
  ('admin', 'stock.transfer'),
  ('admin', 'purchase.read'),
  ('admin', 'purchase.write'),
  ('admin', 'customer.read'),
  ('admin', 'customer.write'),
  ('admin', 'receivable.read'),
  ('admin', 'receivable.write'),
  ('admin', 'return.write'),
  ('admin', 'report.pl'),
  ('admin', 'tenant.manage'),
  ('user', 'location.read'),
  ('user', 'customer.read');
`},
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
