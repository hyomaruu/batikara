// Tipe kontrak API v1 (mirror internal/store/models.go + handlers_workspace.go).
export type Profile = { username: string; name: string; role: string };

export type ProductLocationStock = { location_id?: number; location_name?: string; stock: number };

export type Product = {
  id: number;
  sku: string;
  name: string;
  motif: string;
  category: string;
  material: string;
  origin: string;
  supplier: string;
  description: string;
  price: number;
  cost: number;
  stock: number;
  min_stock: number;
  created_at: string;
  updated_at: string;
  version: number;
  locations?: ProductLocationStock[];
};

export type ProductPage = {
  products: Product[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  categories: string[];
  motifs: string[];
};

export type ProductInput = {
  sku: string;
  name: string;
  motif: string;
  category: string;
  material: string;
  origin: string;
  supplier: string;
  description: string;
  price: number;
  cost: number;
  stock: number;
  min_stock: number;
  version?: number;
};

export type Workspace = {
  slug: string;
  name: string;
  plan: string;
  status: string;
  accent?: string;
  limits: { products: number; users: number; locations: number };
  usage: { products: number; users: number; locations: number };
  permissions: string[];
};

export type StockEvent = {
  product_id: number;
  stock: number;
  type?: string;
  note?: string;
  ts: string;
};

export type Movement = {
  id: number;
  product_id: number;
  product_name: string;
  sku: string;
  ts: string;
  actor: string;
  type: string;
  delta: number;
  before: number;
  after: number;
  note: string;
  location_id?: number;
};

export type AppData = { products: Product[]; movements: Movement[] };

export type ActivityEntry = { ts: string; actor: string; action: string; detail: string };

export type Role = { name: string; label: string; is_system: boolean; permissions: string[] };

export type OrderItem = {
  product_id: number;
  product_name: string;
  sku: string;
  price: number;
  cost?: number;
  qty: number;
  subtotal: number;
};

export type Order = {
  id: number;
  code: string;
  customer: string;
  customer_id?: number;
  note?: string;
  items: OrderItem[];
  subtotal: number;
  discount?: number;
  tax?: number;
  total: number;
  location_id?: number;
  status: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  version: number;
};

export type OrderInput = {
  customer: string;
  customer_id?: number;
  note?: string;
  location_id?: number;
  discount?: number;
  tax_rate_bps?: number;
  items: { product_id: number; qty: number }[];
  idempotency_key?: string;
};

export type Location = {
  id: number;
  code: string;
  name: string;
  kind: string;
  address?: string;
  is_default?: boolean;
  created_at?: string;
};

export type TransferItem = { product_id: number; qty: number };

export type Transfer = {
  id: number;
  code: string;
  from_location_id: number;
  to_location_id: number;
  status: string;
  note?: string;
  created_by: string;
  created_at: string;
  items?: TransferItem[];
};

export type Supplier = {
  id: number;
  code: string;
  name: string;
  contact?: string;
  email?: string;
  phone?: string;
  address?: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type PurchaseOrderItem = { product_id: number; product_name?: string; qty: number; cost: number };

export type PurchaseOrder = {
  id: number;
  code: string;
  supplier_id: number;
  location_id: number;
  status: string;
  note?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  total?: number;
  items?: PurchaseOrderItem[];
};

export type Customer = {
  id: number;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  credit_limit?: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type Receivable = {
  customer_id?: number;
  customer_name: string;
  order_id: number;
  order_code: string;
  total: number;
  refunded: number;
  outstanding: number;
  created_at: string;
};

export type ReturnItem = { product_id: number; qty: number; price?: number };

export type ReturnRecord = {
  id: number;
  code: string;
  order_id: number;
  reason?: string;
  is_refund: boolean;
  refund_amount: number;
  restock: boolean;
  created_by: string;
  created_at: string;
  items?: ReturnItem[];
};

export type ProfitLoss = {
  from: string;
  to: string;
  orders_paid: number;
  revenue: number;
  discounts: number;
  taxes: number;
  refunds: number;
  cogs: number;
  returns_count: number;
  gross_profit: number;
};

export type ReorderItem = {
  product_id: number;
  sku: string;
  name: string;
  category: string;
  supplier: string;
  stock: number;
  min_stock: number;
  target_stock: number;
  suggest_qty: number;
  cost: number;
  estimated_cost: number;
  status: string;
};

export type ReorderReport = {
  items: ReorderItem[];
  total_items: number;
  total_units: number;
  estimated_cost: number;
};

export type TenantMeta = {
  slug: string;
  name: string;
  plan: string;
  status: string;
  limits: { products: number; users: number; locations: number };
  accent?: string;
};
