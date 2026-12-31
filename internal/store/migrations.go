package store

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
