package store

import (
	"errors"
	"strings"
	"unicode/utf8"
)

var (
	// ErrNotFound menandai data yang tidak ditemukan (handler memetakannya ke 404).
	ErrNotFound = errors.New("tidak ditemukan")
	// ErrDuplicate menandai nama produk atau username yang sudah dipakai.
	ErrDuplicate = errors.New("data sudah dipakai")
	// ErrDuplicateSKU menandai SKU produk yang sudah dipakai.
	ErrDuplicateSKU = errors.New("SKU sudah dipakai")
	// ErrForbidden menandai aksi yang dilarang (hapus diri sendiri / admin terakhir).
	ErrForbidden = errors.New("tidak diizinkan")
	// ErrInvalidStock menandai mutasi stok yang tidak bermakna atau stok tidak cukup.
	ErrInvalidStock = errors.New("perubahan stok tidak valid")
	// ErrInsufficientStock menandai pengurangan yang melebihi stok tersedia.
	ErrInsufficientStock = errors.New("stok tidak mencukupi")
	// ErrVersionConflict menandai perubahan basi (optimistic locking gagal).
	ErrVersionConflict = errors.New("data sudah diubah pengguna lain")
	// ErrIdempotencyConflict menandai idempotency key yang dipakai ulang dengan payload berbeda.
	ErrIdempotencyConflict = errors.New("idempotency key sudah dipakai untuk permintaan berbeda")
	// ErrQuotaExceeded menandai batas kuota paket tenant sudah tercapai.
	ErrQuotaExceeded = errors.New("kuota tenant terlampaui")
)

// Activity adalah satu catatan audit aktivitas (persisten di SQLite).
type Activity struct {
	TS     string `json:"ts"`
	Actor  string `json:"actor"`
	Action string `json:"action"`
	Detail string `json:"detail"`
}

// User adalah satu akun login yang disimpan di database SQLite.
// Password tidak pernah disimpan teks polos: hash bcrypt (salt tertanam).
// Salt hanya diisi untuk akun lama berformat SHA-256 + salt (di-upgrade saat login).
type User struct {
	Username string `json:"username"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	Salt     string `json:"salt"`
	Hash     string `json:"hash"`
}

// Product adalah satu item katalog batik beserta metadata inventarisnya.
type Product struct {
	ID          int            `json:"id"`
	SKU         string         `json:"sku"`
	Name        string         `json:"name"`
	Motif       string         `json:"motif"`
	Category    string         `json:"category"`
	Material    string         `json:"material"`
	Origin      string         `json:"origin"`
	Supplier    string         `json:"supplier"`
	Description string         `json:"description"`
	Price       int            `json:"price"`
	Cost        int            `json:"cost"`
	Stock       int            `json:"stock"`
	MinStock    int            `json:"min_stock"`
	CreatedAt   string         `json:"created_at"`
	UpdatedAt   string         `json:"updated_at"`
	Version     int            `json:"version"`             // optimistic locking, mulai dari 1
	Locations   []ProductStock `json:"locations,omitempty"` // stok per lokasi (multi-gudang)
}

// Movement adalah satu mutasi stok yang dipersist di database SQLite.
type Movement struct {
	ID          int    `json:"id"`
	ProductID   int    `json:"product_id"`
	ProductName string `json:"product_name"`
	SKU         string `json:"sku"`
	TS          string `json:"ts"`
	Actor       string `json:"actor"`
	Type        string `json:"type"` // initial | in | out | adjust
	Delta       int    `json:"delta"`
	Before      int    `json:"before"`
	After       int    `json:"after"`
	Note        string `json:"note"`
	LocationID  int    `json:"location_id,omitempty"`
}

// Data adalah format backup JSON (kompatibel dengan file data.json lama).
// Field multi-lokasi/bisnis ditambahkan opsional: backup lama tanpa field itu
// tetap bisa direstore (lokasi default di-seed, tabel bisnis dikosongkan terisi default).
type Data struct {
	Users     []User     `json:"users"`
	Products  []Product  `json:"products"`
	Movements []Movement `json:"movements"`
	Orders    []Order    `json:"orders,omitempty"`

	Locations      []Location      `json:"locations,omitempty"`
	Suppliers      []Supplier      `json:"suppliers,omitempty"`
	PurchaseOrders []PurchaseOrder `json:"purchase_orders,omitempty"`
	Transfers      []Transfer      `json:"transfers,omitempty"`
	Customers      []Customer      `json:"customers,omitempty"`
	Returns        []ReturnRecord  `json:"returns,omitempty"`
}

// ProductInput adalah payload create/update produk dari handler HTTP.
type ProductInput struct {
	SKU         string `json:"sku"`
	Name        string `json:"name"`
	Motif       string `json:"motif"`
	Category    string `json:"category"`
	Material    string `json:"material"`
	Origin      string `json:"origin"`
	Supplier    string `json:"supplier"`
	Description string `json:"description"`
	Price       int    `json:"price"`
	Cost        int    `json:"cost"`
	Stock       int    `json:"stock"`
	MinStock    int    `json:"min_stock"`
	Version     int    `json:"version,omitempty"` // versi yang diharapkan; 0 = tanpa cek
}

// StockInput adalah payload penyesuaian stok.
type StockInput struct {
	Delta   int    `json:"delta"`
	Note    string `json:"note"`
	Version int    `json:"version,omitempty"` // versi yang diharapkan; 0 = tanpa cek
}

func (in ProductInput) normalized() ProductInput {
	in.SKU = strings.ToUpper(strings.TrimSpace(in.SKU))
	in.Name = strings.TrimSpace(in.Name)
	in.Motif = strings.TrimSpace(in.Motif)
	in.Category = strings.TrimSpace(in.Category)
	in.Material = strings.TrimSpace(in.Material)
	in.Origin = strings.TrimSpace(in.Origin)
	in.Supplier = strings.TrimSpace(in.Supplier)
	in.Description = strings.TrimSpace(in.Description)
	return in
}

func validSKU(sku string) bool {
	if sku == "" || len(sku) > 24 {
		return false
	}
	for _, r := range sku {
		if (r < 'A' || r > 'Z') && (r < '0' || r > '9') && r != '-' {
			return false
		}
	}
	return true
}

func (in ProductInput) Validate() string {
	if in.Name == "" {
		return "nama produk wajib diisi"
	}
	if in.Category == "" {
		return "kategori wajib diisi"
	}
	if in.SKU != "" && !validSKU(in.SKU) {
		return "SKU hanya boleh huruf, angka, dan tanda hubung (maks. 24 karakter)"
	}
	if in.Price < 0 {
		return "harga tidak boleh negatif"
	}
	if in.Cost < 0 {
		return "harga pokok tidak boleh negatif"
	}
	if in.Stock < 0 {
		return "stok tidak boleh negatif"
	}
	if in.MinStock < 0 {
		return "stok minimum tidak boleh negatif"
	}
	if utf8.RuneCountInString(in.Name) > 120 {
		return "nama produk maksimal 120 karakter"
	}
	if utf8.RuneCountInString(in.Description) > 500 {
		return "deskripsi maksimal 500 karakter"
	}
	for _, field := range []string{in.Motif, in.Category, in.Material, in.Origin, in.Supplier} {
		if utf8.RuneCountInString(field) > 80 {
			return "salah satu kolom teks melebihi 80 karakter"
		}
	}
	return ""
}

func (in StockInput) Validate() string {
	if in.Delta == 0 {
		return "perubahan stok tidak boleh 0"
	}
	if utf8.RuneCountInString(strings.TrimSpace(in.Note)) > 240 {
		return "catatan stok maksimal 240 karakter"
	}
	return ""
}

// Status pesanan.
const (
	OrderPending   = "pending"
	OrderPaid      = "paid"
	OrderCancelled = "cancelled"
)

// ErrOrderState menandai transisi status pesanan yang tidak valid.
var ErrOrderState = errors.New("status pesanan tidak valid")

// Order adalah satu pesanan penjualan yang dipersist di database SQLite.
// Harga per item disnapshot saat pesanan dibuat agar perubahan harga
// katalog tidak mengubah riwayat pesanan lama.
type Order struct {
	ID         int         `json:"id"`
	Code       string      `json:"code"`                  // mis. ORD-001
	Customer   string      `json:"customer"`              // snapshot nama pelanggan
	CustomerID int         `json:"customer_id,omitempty"` // 0 = pelanggan bebas (nama saja)
	Note       string      `json:"note,omitempty"`
	Items      []OrderItem `json:"items"`
	Subtotal   int         `json:"subtotal"` // sebelum diskon/pajak (= total lama bila backup lama)
	Discount   int         `json:"discount,omitempty"`
	Tax        int         `json:"tax,omitempty"`
	Total      int         `json:"total"`                 // subtotal - diskon + pajak
	LocationID int         `json:"location_id,omitempty"` // lokasi asal stok (default 1)
	Status     string      `json:"status"`                // pending | paid | cancelled
	CreatedBy  string      `json:"created_by"`
	CreatedAt  string      `json:"created_at"`
	UpdatedAt  string      `json:"updated_at"`
	Version    int         `json:"version"` // optimistic locking, mulai dari 1
}

// OrderItem adalah satu baris produk dalam pesanan.
type OrderItem struct {
	ProductID   int    `json:"product_id"`
	ProductName string `json:"product_name"`
	SKU         string `json:"sku"`
	Price       int    `json:"price"`          // snapshot harga jual saat order dibuat
	Cost        int    `json:"cost,omitempty"` // snapshot HPP saat order dibuat (untuk L/R)
	Qty         int    `json:"qty"`
	Subtotal    int    `json:"subtotal"`
}

// OrderInput adalah payload pembuatan pesanan dari handler HTTP.
type OrderInput struct {
	Customer       string        `json:"customer"`              // wajib diisi bila CustomerID==0
	CustomerID     int           `json:"customer_id,omitempty"` // opsional; nama di-snapshot dari master
	Note           string        `json:"note"`
	LocationID     int           `json:"location_id,omitempty"`  // opsional; 0 = lokasi default
	Discount       int           `json:"discount,omitempty"`     // potongan rupiah (>=0, <= subtotal dihitung server)
	TaxRateBps     int           `json:"tax_rate_bps,omitempty"` // tarif pajak basis poin (1000 = 10%)
	Items          []OrderItemIn `json:"items"`
	IdempotencyKey string        `json:"idempotency_key,omitempty"` // maks 64 karakter
}

// OrderItemIn adalah satu baris input pesanan (hanya produk + jumlah;
// harga diambil dari katalog di server, tidak dari klien).
type OrderItemIn struct {
	ProductID int `json:"product_id"`
	Qty       int `json:"qty"`
}

func (in OrderInput) Validate() string {
	if in.CustomerID < 0 {
		return "customer_id tidak valid"
	}
	if in.CustomerID == 0 && strings.TrimSpace(in.Customer) == "" {
		return "nama pelanggan wajib diisi"
	}
	if utf8.RuneCountInString(strings.TrimSpace(in.Customer)) > 120 {
		return "nama pelanggan maksimal 120 karakter"
	}
	if in.LocationID < 0 {
		return "location_id tidak valid"
	}
	if in.Discount < 0 {
		return "diskon tidak boleh negatif"
	}
	if in.TaxRateBps < 0 || in.TaxRateBps > 10000 {
		return "tarif pajak tidak valid (0-10000 bps)"
	}
	if utf8.RuneCountInString(strings.TrimSpace(in.Note)) > 240 {
		return "catatan pesanan maksimal 240 karakter"
	}
	if utf8.RuneCountInString(in.IdempotencyKey) > 64 {
		return "idempotency key maksimal 64 karakter"
	}
	if len(in.Items) == 0 {
		return "pesanan harus memiliki minimal satu item"
	}
	if len(in.Items) > 50 {
		return "jumlah item pesanan maksimal 50"
	}
	for _, it := range in.Items {
		if it.ProductID <= 0 || it.Qty <= 0 {
			return "setiap item harus memiliki produk dan jumlah minimal 1"
		}
	}
	return ""
}
