package store

import "sort"

// ReorderItem adalah satu baris saran pembelian ulang produk yang menipis/habis.
type ReorderItem struct {
	ProductID     int    `json:"product_id"`
	SKU           string `json:"sku"`
	Name          string `json:"name"`
	Category      string `json:"category"`
	Supplier      string `json:"supplier"`
	Stock         int    `json:"stock"`
	MinStock      int    `json:"min_stock"`
	TargetStock   int    `json:"target_stock"`
	SuggestQty    int    `json:"suggest_qty"`
	Cost          int    `json:"cost"`
	EstimatedCost int    `json:"estimated_cost"`
	Status        string `json:"status"` // out | low
}

// ReorderReport adalah hasil saran pembelian ulang dari katalog saat ini.
type ReorderReport struct {
	Items         []ReorderItem `json:"items"`
	TotalItems    int           `json:"total_items"`
	TotalUnits    int           `json:"total_units"`
	EstimatedCost int           `json:"estimated_cost"`
}

// ReorderSuggestions menyusun saran pembelian untuk produk dengan stok <= min_stock.
// Target stok = 2x min_stock (minimal 2 unit). Urutan: habis dulu, lalu nilai estimasi terbesar.
func (s *Store) ReorderSuggestions() (ReorderReport, error) {
	products, err := s.Products()
	if err != nil {
		return ReorderReport{}, err
	}

	items := make([]ReorderItem, 0)
	for _, p := range products {
		status := productStatus(p)
		if status != "out" && status != "low" {
			continue
		}
		min := p.MinStock
		if min < 1 {
			min = 1
		}
		target := min * 2
		qty := target - p.Stock
		if qty < 1 {
			qty = 1
		}
		items = append(items, ReorderItem{
			ProductID:     p.ID,
			SKU:           p.SKU,
			Name:          p.Name,
			Category:      p.Category,
			Supplier:      p.Supplier,
			Stock:         p.Stock,
			MinStock:      p.MinStock,
			TargetStock:   target,
			SuggestQty:    qty,
			Cost:          p.Cost,
			EstimatedCost: qty * p.Cost,
			Status:        status,
		})
	}
	sort.SliceStable(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if a.Status != b.Status {
			return a.Status == "out"
		}
		if a.EstimatedCost != b.EstimatedCost {
			return a.EstimatedCost > b.EstimatedCost
		}
		return a.Name < b.Name
	})

	report := ReorderReport{Items: items, TotalItems: len(items)}
	for _, it := range items {
		report.TotalUnits += it.SuggestQty
		report.EstimatedCost += it.EstimatedCost
	}
	return report, nil
}
