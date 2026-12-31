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
