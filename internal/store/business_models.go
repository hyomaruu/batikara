package store

// Location adalah gudang/toko dalam skema multi-lokasi.
type Location struct {
	ID        int    `json:"id"`
	Code      string `json:"code"`
	Name      string `json:"name"`
	Kind      string `json:"kind"` // gudang | toko
	Address   string `json:"address,omitempty"`
	IsDefault bool   `json:"is_default,omitempty"`
	CreatedAt string `json:"created_at,omitempty"`
}

// ProductStock adalah stok satu produk di satu lokasi.
type ProductStock struct {
	LocationID   int    `json:"location_id"`
	LocationCode string `json:"location_code,omitempty"`
	LocationName string `json:"location_name,omitempty"`
	Stock        int    `json:"stock"`
}

// Transfer adalah perpindahan stok antar lokasi.
type Transfer struct {
	ID             int            `json:"id"`
	Code           string         `json:"code"`
	FromLocationID int            `json:"from_location_id"`
	ToLocationID   int            `json:"to_location_id"`
	Status         string         `json:"status"` // done | cancelled
	Note           string         `json:"note,omitempty"`
	CreatedBy      string         `json:"created_by"`
	CreatedAt      string         `json:"created_at"`
	Items          []TransferItem `json:"items,omitempty"`
}

// TransferItem adalah satu baris transfer.
type TransferItem struct {
	ProductID int `json:"product_id"`
	Qty       int `json:"qty"`
}

// TransferInput adalah payload pembuatan transfer.
type TransferInput struct {
	FromLocationID int            `json:"from_location_id"`
	ToLocationID   int            `json:"to_location_id"`
	Note           string         `json:"note"`
	Items          []TransferItem `json:"items"`
}

// Supplier adalah pemasok untuk purchase order.
type Supplier struct {
	ID        int    `json:"id"`
	Code      string `json:"code"`
	Name      string `json:"name"`
	Contact   string `json:"contact,omitempty"`
	Email     string `json:"email,omitempty"`
	Phone     string `json:"phone,omitempty"`
	Address   string `json:"address,omitempty"`
	IsActive  bool   `json:"is_active"`
	CreatedAt string `json:"created_at,omitempty"`
	UpdatedAt string `json:"updated_at,omitempty"`
}

// PurchaseOrder adalah pesanan pembelian dari supplier.
type PurchaseOrder struct {
	ID         int                 `json:"id"`
	Code       string              `json:"code"`
	SupplierID int                 `json:"supplier_id"`
	LocationID int                 `json:"location_id"`
	Status     string              `json:"status"` // draft | ordered | received | cancelled
	Note       string              `json:"note,omitempty"`
	CreatedBy  string              `json:"created_by"`
	CreatedAt  string              `json:"created_at"`
	UpdatedAt  string              `json:"updated_at"`
	Total      int                 `json:"total,omitempty"`
	Items      []PurchaseOrderItem `json:"items,omitempty"`
}

// PurchaseOrderItem adalah satu baris PO.
type PurchaseOrderItem struct {
	ProductID   int    `json:"product_id"`
	ProductName string `json:"product_name,omitempty"`
	Qty         int    `json:"qty"`
	Cost        int    `json:"cost"`
}

// PurchaseOrderInput adalah payload pembuatan PO.
type PurchaseOrderInput struct {
	SupplierID int                 `json:"supplier_id"`
	LocationID int                 `json:"location_id,omitempty"`
	Note       string              `json:"note"`
	Items      []PurchaseOrderItem `json:"items"`
}

// Customer adalah master pelanggan (untuk piutang & snapshot order).
type Customer struct {
	ID          int    `json:"id"`
	Code        string `json:"code"`
	Name        string `json:"name"`
	Email       string `json:"email,omitempty"`
	Phone       string `json:"phone,omitempty"`
	Address     string `json:"address,omitempty"`
	CreditLimit int    `json:"credit_limit,omitempty"` // 0 = tanpa batas
	IsActive    bool   `json:"is_active"`
	CreatedAt   string `json:"created_at,omitempty"`
	UpdatedAt   string `json:"updated_at,omitempty"`
}

// Receivable adalah piutang terbuka satu pelanggan (order pending dikurangi retur).
type Receivable struct {
	CustomerID   int    `json:"customer_id,omitempty"`
	CustomerName string `json:"customer_name"`
	OrderID      int    `json:"order_id"`
	OrderCode    string `json:"order_code"`
	Total        int    `json:"total"`
	Refunded     int    `json:"refunded"`
	Outstanding  int    `json:"outstanding"`
	CreatedAt    string `json:"created_at"`
}

// ReturnRecord adalah retur/refund atas satu order.
type ReturnRecord struct {
	ID           int          `json:"id"`
	Code         string       `json:"code"`
	OrderID      int          `json:"order_id"`
	Reason       string       `json:"reason,omitempty"`
	IsRefund     bool         `json:"is_refund"`
	RefundAmount int          `json:"refund_amount"`
	Restock      bool         `json:"restock"`
	CreatedBy    string       `json:"created_by"`
	CreatedAt    string       `json:"created_at"`
	Items        []ReturnItem `json:"items,omitempty"`
}

// ReturnItem adalah satu baris retur.
type ReturnItem struct {
	ProductID int `json:"product_id"`
	Qty       int `json:"qty"`
	Price     int `json:"price,omitempty"`
}

// ReturnInput adalah payload pembuatan retur.
type ReturnInput struct {
	OrderID      int          `json:"order_id"`
	Reason       string       `json:"reason"`
	IsRefund     bool         `json:"is_refund"`
	RefundAmount int          `json:"refund_amount"`
	Restock      bool         `json:"restock"`
	Items        []ReturnItem `json:"items"`
}

// ProfitLoss adalah ringkasan laba-rugi periode atas order paid.
type ProfitLoss struct {
	From         string `json:"from"`
	To           string `json:"to"`
	OrdersPaid   int    `json:"orders_paid"`
	Revenue      int    `json:"revenue"` // Σ total order paid
	Discounts    int    `json:"discounts"`
	Taxes        int    `json:"taxes"`
	Refunds      int    `json:"refunds"` // Σ refund retur pada order paid dalam periode
	COGS         int    `json:"cogs"`    // Σ qty*cost snapshot (retur mengurangi via restock qty)
	ReturnsCount int    `json:"returns_count"`
	GrossProfit  int    `json:"gross_profit"` // (Revenue - Refunds) - COGS
}
