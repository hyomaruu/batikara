package store

import (
	"database/sql"
	"sort"
	"strings"
	"time"
)

func (s *Store) Products() ([]Product, error) {
	return queryProducts(s.db)
}

// FindProduct mengambil satu produk berdasarkan ID.
func (s *Store) FindProduct(id int) (Product, error) {
	return getProduct(s.db, id)
}

// ProductQuery adalah parameter kueri untuk GET /api/products.
type ProductQuery struct {
	Search   string // cocokkan nama/SKU/motif/kategori/supplier/asal (case-insensitive)
	Category string
	Motif    string
	Status   string // "" | ok | low | out
	Sort     string // name|category|motif|price|stock|value|updated_at
	Dir      string // asc | desc
	Page     int    // 1-based; 0 = tanpa paginasi
	PageSize int    // 0 = tanpa paginasi
}

// ProductPage adalah hasil query terfilter + terurut + terpaginasi.
type ProductPage struct {
	Products     []Product `json:"products"`
	Total        int       `json:"total"` // total setelah filter (sebelum paginasi)
	Page         int       `json:"page"`
	PageSize     int       `json:"page_size"`
	TotalPages   int       `json:"total_pages"`
	CategoryList []string  `json:"categories"` // semua kategori unik (untuk dropdown filter)
	MotifList    []string  `json:"motifs"`
}

func productStatus(p Product) string {
	switch {
	case p.Stock <= 0:
		return "out"
	case p.Stock <= p.MinStock:
		return "low"
	default:
		return "ok"
	}
}

func productLess(a, b Product, key string) bool {
	switch key {
	case "price":
		return a.Price < b.Price
	case "stock":
		return a.Stock < b.Stock
	case "value":
		return a.Price*a.Stock < b.Price*b.Stock
	case "category":
		return strings.ToLower(a.Category) < strings.ToLower(b.Category)
	case "motif":
		return strings.ToLower(a.Motif) < strings.ToLower(b.Motif)
	case "updated_at":
		return a.UpdatedAt < b.UpdatedAt
	default: // name
		return strings.ToLower(a.Name) < strings.ToLower(b.Name)
	}
}

// QueryProducts menyaring, mengurutkan, dan memaginasi katalog produk.
// Paginasi hanya diterapkan bila PageSize > 0.
func (s *Store) QueryProducts(q ProductQuery) (ProductPage, error) {
	all, err := s.Products()
	if err != nil {
		return ProductPage{}, err
	}

	categories, motifs := map[string]bool{}, map[string]bool{}
	for _, p := range all {
		if p.Category != "" {
			categories[p.Category] = true
		}
		if p.Motif != "" {
			motifs[p.Motif] = true
		}
	}
	catList := sortedKeys(categories)
	motifList := sortedKeys(motifs)

	needle := strings.ToLower(strings.TrimSpace(q.Search))
	filtered := make([]Product, 0, len(all))
	for _, p := range all {
		if q.Category != "" && !strings.EqualFold(p.Category, q.Category) {
			continue
		}
		if q.Motif != "" && !strings.EqualFold(p.Motif, q.Motif) {
			continue
		}
		if q.Status != "" && productStatus(p) != q.Status {
			continue
		}
		if needle != "" {
			hay := strings.ToLower(p.Name + " " + p.SKU + " " + p.Motif + " " + p.Category + " " + p.Supplier + " " + p.Origin)
			if !strings.Contains(hay, needle) {
				continue
			}
		}
		filtered = append(filtered, p)
	}

	key := q.Sort
	switch key {
	case "price", "stock", "value", "category", "motif", "updated_at":
	default:
		key = "name"
	}
	desc := q.Dir == "desc"
	sort.SliceStable(filtered, func(i, j int) bool {
		if desc {
			return productLess(filtered[j], filtered[i], key)
		}
		return productLess(filtered[i], filtered[j], key)
	})

	total := len(filtered)
	page, size, totalPages := 1, 0, 1
	if q.PageSize > 0 {
		size = q.PageSize
		totalPages = (total + size - 1) / size
		if totalPages == 0 {
			totalPages = 1
		}
		page = q.Page
		if page < 1 {
			page = 1
		}
		if page > totalPages {
			page = totalPages
		}
		start := (page - 1) * size
		end := start + size
		if end > total {
			end = total
		}
		filtered = filtered[start:end]
	}
	if filtered == nil {
		filtered = []Product{}
	}

	return ProductPage{
		Products:     filtered,
		Total:        total,
		Page:         page,
		PageSize:     size,
		TotalPages:   totalPages,
		CategoryList: catList,
		MotifList:    motifList,
	}, nil
}

func sortedKeys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	if out == nil {
		out = []string{}
	}
	return out
}

// Movements mengembalikan mutasi stok terbaru lebih dulu; limit <= 0 berarti semua.
func (s *Store) Movements(limit int) ([]Movement, error) {
	return queryMovements(s.db, limit, true)
}

func (s *Store) CreateProduct(in ProductInput, actor string, maxProducts ...int) (Product, error) {
	in = in.normalized()
	var out Product
	err := s.withTx(func(tx *sql.Tx) error {
		if err := checkQuota(tx, "products", quotaLimit(maxProducts)); err != nil {
			return err
		}
		refs, err := queryProductRefs(tx)
		if err != nil {
			return err
		}
		if productNameTaken(refs, in.Name, 0) {
			return ErrDuplicate
		}
		if in.SKU == "" {
			in.SKU = nextSKU(refs)
		}
		if productSKUTaken(refs, in.SKU, 0) {
			return ErrDuplicateSKU
		}
		id, err := nextID(tx, "products")
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		prod := Product{
			ID:          id,
			SKU:         in.SKU,
			Name:        in.Name,
			Motif:       in.Motif,
			Category:    in.Category,
			Material:    in.Material,
			Origin:      in.Origin,
			Supplier:    in.Supplier,
			Description: in.Description,
			Price:       in.Price,
			Cost:        in.Cost,
			Stock:       in.Stock,
			MinStock:    in.MinStock,
			CreatedAt:   now,
			UpdatedAt:   now,
			Version:     1,
		}
		if err := insertProduct(tx, prod); err != nil {
			if isUniqueViolation(err) {
				return ErrDuplicateSKU
			}
			return err
		}
		// Stok awal masuk ke lokasi default.
		if defLoc, derr := defaultLocationID(tx); derr == nil && prod.Stock > 0 {
			if err := setLocationStock(tx, prod.ID, defLoc, prod.Stock); err != nil {
				return err
			}
		}
		if prod.Stock > 0 {
			if err := appendMovement(tx, actor, prod, "initial", prod.Stock, 0, prod.Stock, "Stok awal"); err != nil {
				return err
			}
		}
		out = prod
		return nil
	})
	if err != nil {
		return Product{}, err
	}
	if out.ID > 0 {
		s.NotifyStock(StockEvent{ProductID: out.ID, Stock: out.Stock, Type: "adjust", Note: "product"})
	}
	return out, nil
}

func (s *Store) UpdateProduct(id int, in ProductInput, actor string) (Product, error) {
	in = in.normalized()
	var out Product
	err := s.withTx(func(tx *sql.Tx) error {
		old, err := getProduct(tx, id)
		if err != nil {
			return err
		}
		if in.Version > 0 && in.Version != old.Version {
			return ErrVersionConflict
		}
		if in.Name == "" {
			in.Name = old.Name
		}
		if in.Category == "" {
			in.Category = old.Category
		}
		refs, err := queryProductRefs(tx)
		if err != nil {
			return err
		}
		if productNameTaken(refs, in.Name, id) {
			return ErrDuplicate
		}
		if in.SKU == "" {
			in.SKU = old.SKU
		}
		if productSKUTaken(refs, in.SKU, id) {
			return ErrDuplicateSKU
		}
		updated := old
		updated.SKU = in.SKU
		updated.Name = in.Name
		updated.Motif = in.Motif
		updated.Category = in.Category
		updated.Material = in.Material
		updated.Origin = in.Origin
		updated.Supplier = in.Supplier
		updated.Description = in.Description
		updated.Price = in.Price
		updated.Cost = in.Cost
		updated.Stock = in.Stock
		updated.MinStock = in.MinStock
		updated.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		updated.Version = old.Version + 1

		if err := updateProductRow(tx, updated, old.Version); err != nil {
			if isUniqueViolation(err) {
				return ErrDuplicateSKU
			}
			return err
		}
		if updated.Stock != old.Stock {
			// Selisih stok diterapkan ke lokasi default.
			defLoc, derr := defaultLocationID(tx)
			if derr != nil {
				return derr
			}
			cur, err := getLocationStock(tx, id, defLoc)
			if err != nil {
				return err
			}
			next := cur + (updated.Stock - old.Stock)
			if next < 0 {
				return ErrInsufficientStock
			}
			if err := setLocationStock(tx, id, defLoc, next); err != nil {
				return err
			}
			if err := appendMovement(tx, actor, updated, "adjust", updated.Stock-old.Stock, old.Stock, updated.Stock, "Diubah lewat formulir produk"); err != nil {
				return err
			}
		}
		out = updated
		return nil
	})
	if err != nil {
		return Product{}, err
	}
	if out.ID > 0 {
		s.NotifyStock(StockEvent{ProductID: out.ID, Stock: out.Stock, Type: "adjust", Note: "product"})
	}
	return out, nil
}

// AdjustStock menerapkan delta stok tanpa cek versi (kompatibilitas).
func (s *Store) AdjustStock(id, delta int, note, actor string) (Product, error) {
	return s.AdjustStockVersioned(id, delta, note, actor, 0)
}

// AdjustStockVersioned menerapkan delta stok dan mencatat mutasi secara atomik.
// Bila expectedVersion > 0 dan tidak cocok dengan versi produk saat ini,
// perubahan ditolak dengan ErrVersionConflict tanpa mengubah apa pun.
func (s *Store) AdjustStockVersioned(id, delta int, note, actor string, expectedVersion int) (Product, error) {
	if delta == 0 {
		return Product{}, ErrInvalidStock
	}
	var out Product
	err := s.withTx(func(tx *sql.Tx) error {
		old, err := getProduct(tx, id)
		if err != nil {
			return err
		}
		if expectedVersion > 0 && expectedVersion != old.Version {
			return ErrVersionConflict
		}
		after := old.Stock + delta
		if after < 0 {
			return ErrInsufficientStock
		}
		typ := "in"
		if delta < 0 {
			typ = "out"
		}
		note = strings.TrimSpace(note)
		if note == "" {
			if delta > 0 {
				note = "Restok masuk"
			} else {
				note = "Pengurangan stok"
			}
		}
		updated := old
		updated.Stock = after
		updated.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		updated.Version = old.Version + 1
		if err := updateProductRow(tx, updated, old.Version); err != nil {
			return err
		}
		// Delta stok diterapkan ke lokasi default.
		defLoc, derr := defaultLocationID(tx)
		if derr != nil {
			return derr
		}
		if _, err := addLocationStock(tx, id, defLoc, delta); err != nil {
			return err
		}
		if err := appendMovement(tx, actor, updated, typ, delta, old.Stock, after, note); err != nil {
			return err
		}
		out = updated
		return nil
	})
	if err != nil {
		return Product{}, err
	}
	if out.ID > 0 {
		s.NotifyStock(StockEvent{ProductID: out.ID, Stock: out.Stock, Type: "adjust", Note: "product"})
	}
	return out, nil
}

func (s *Store) DeleteProduct(id int) (Product, error) {
	var out Product
	err := s.withTx(func(tx *sql.Tx) error {
		removed, err := getProduct(tx, id)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM products WHERE id = ?`, id); err != nil {
			return err
		}
		out = removed
		return nil
	})
	if err != nil {
		return Product{}, err
	}
	return out, nil
}
