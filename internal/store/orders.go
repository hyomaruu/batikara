package store

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"
)

// Orders mengembalikan semua pesanan, terbaru lebih dulu.
func (s *Store) Orders() ([]Order, error) {
	return queryOrders(s.db, true)
}

func cloneOrder(o Order) Order {
	o.Items = append([]OrderItem(nil), o.Items...)
	return o
}

func orderRequestHash(customer, note string, merged []OrderItemIn) string {
	items := append([]OrderItemIn(nil), merged...)
	sort.Slice(items, func(i, j int) bool { return items[i].ProductID < items[j].ProductID })
	b, _ := json.Marshal(struct {
		Customer string        `json:"customer"`
		Note     string        `json:"note"`
		Items    []OrderItemIn `json:"items"`
	}{customer, note, items})
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// CreateOrder membuat pesanan baru (tanpa idempotency key).
func (s *Store) CreateOrder(in OrderInput, actor string) (Order, error) {
	order, _, err := s.CreateOrderIdempotent(in, actor)
	return order, err
}

// CreateOrderIdempotent membuat pesanan secara atomik dalam satu transaksi SQLite.
//   - Bila IdempotencyKey sudah pernah dipakai dengan payload sama, pesanan lama
//     dikembalikan (replayed=true) tanpa memotong stok lagi.
//   - Bila key sama tetapi payload berbeda, ditolak dengan ErrIdempotencyConflict.
//   - Harga per item disnapshot dari katalog saat ini (bukan dari klien).
//   - Item duplikat untuk produk yang sama digabung.
//   - Semua stok dicek lebih dulu; bila ada yang kurang, tidak ada perubahan sama sekali.
func (s *Store) CreateOrderIdempotent(in OrderInput, actor string) (Order, bool, error) {
	if msg := in.Validate(); msg != "" {
		return Order{}, false, fmt.Errorf("%s: %w", msg, ErrInvalidStock)
	}
	customer := strings.TrimSpace(in.Customer)
	note := strings.TrimSpace(in.Note)
	key := strings.TrimSpace(in.IdempotencyKey)

	// Gabungkan item duplikat per produk.
	merged := make([]OrderItemIn, 0, len(in.Items))
	seenAt := map[int]int{}
	for _, it := range in.Items {
		if idx, ok := seenAt[it.ProductID]; ok {
			merged[idx].Qty += it.Qty
		} else {
			seenAt[it.ProductID] = len(merged)
			merged = append(merged, it)
		}
	}
	hash := orderRequestHash(strings.Join([]string{
		customer, fmt.Sprint(in.CustomerID), fmt.Sprint(in.LocationID), fmt.Sprint(in.Discount), fmt.Sprint(in.TaxRateBps), note,
	}, "|"), note, merged)

	var out Order
	replayed := false
	err := s.withTx(func(tx *sql.Tx) error {
		if key != "" {
			existing, existingHash, ok, err := findOrderByIdempotencyKey(tx, key)
			if err != nil {
				return err
			}
			if ok {
				if existingHash != hash {
					return ErrIdempotencyConflict
				}
				out = cloneOrder(existing)
				replayed = true
				return nil
			}
		}

		// Resolusi pelanggan & lokasi asal stok.
		locID := in.LocationID
		if locID <= 0 {
			id, err := defaultLocationID(tx)
			if err != nil {
				return err
			}
			locID = id
		}
		if _, err := locationByID(tx, locID); err != nil {
			return err
		}
		customerID := in.CustomerID
		if customerID > 0 {
			cust, err := customerByID(tx, customerID)
			if err != nil {
				return err
			}
			customer = cust.Name
		}

		products, err := queryProducts(tx)
		if err != nil {
			return err
		}
		idxByID := map[int]int{}
		for i := range products {
			idxByID[products[i].ID] = i
		}

		// Cek semua produk & stok lokasi sebelum mengubah apa pun.
		for _, it := range merged {
			idx, ok := idxByID[it.ProductID]
			if !ok {
				return ErrNotFound
			}
			_ = idx
			locStock, err := getLocationStock(tx, it.ProductID, locID)
			if err != nil {
				return err
			}
			if it.Qty > locStock {
				return ErrInsufficientStock
			}
		}

		now := time.Now().UTC().Format(time.RFC3339)
		items := make([]OrderItem, 0, len(merged))
		subtotal := 0
		for _, it := range merged {
			p := products[idxByID[it.ProductID]]
			line := p.Price * it.Qty
			subtotal += line
			items = append(items, OrderItem{
				ProductID:   p.ID,
				ProductName: p.Name,
				SKU:         p.SKU,
				Price:       p.Price,
				Cost:        p.Cost,
				Qty:         it.Qty,
				Subtotal:    line,
			})
		}
		discount := in.Discount
		if discount > subtotal {
			return fmt.Errorf("diskon melebihi subtotal: %w", ErrInvalidStock)
		}
		taxBase := subtotal - discount
		tax := (taxBase*in.TaxRateBps + 5000) / 10000 // pembulatan ke rupiah terdekat
		total := taxBase + tax

		id, err := nextID(tx, "orders")
		if err != nil {
			return err
		}
		order := Order{
			ID:         id,
			Code:       fmt.Sprintf("ORD-%03d", id),
			Customer:   customer,
			CustomerID: customerID,
			Note:       note,
			Items:      items,
			Subtotal:   subtotal,
			Discount:   discount,
			Tax:        tax,
			Total:      total,
			LocationID: locID,
			Status:     OrderPending,
			CreatedBy:  actor,
			CreatedAt:  now,
			UpdatedAt:  now,
			Version:    1,
		}
		if err := insertOrder(tx, order, key, hash); err != nil {
			return err
		}
		for _, item := range items {
			idx := idxByID[item.ProductID]
			p := products[idx]
			before := p.Stock
			after := before - item.Qty
			expected := p.Version
			p.Stock = after
			p.UpdatedAt = now
			p.Version = expected + 1
			if err := updateProductRow(tx, p, expected); err != nil {
				return err
			}
			products[idx] = p
			// Kurangi stok di lokasi asal order, lalu sinkron total produk.
			locBefore, err := getLocationStock(tx, item.ProductID, locID)
			if err != nil {
				return err
			}
			if _, err := addLocationStock(tx, item.ProductID, locID, -item.Qty); err != nil {
				return err
			}
			if err := syncTotalStok(tx, item.ProductID); err != nil {
				return err
			}
			if err := appendMovementLoc(tx, actor, p, "out", -item.Qty, locBefore, locBefore-item.Qty, "Pesanan "+order.Code, locID); err != nil {
				return err
			}
		}
		out = cloneOrder(order)
		return nil
	})
	if err != nil {
		return Order{}, false, err
	}
	if !replayed {
		// Stok tiap item berubah; beri tahu subscriber SSE dengan stok terkini dari DB.
		for _, item := range out.Items {
			if p, ferr := s.FindProduct(item.ProductID); ferr == nil {
				s.NotifyStock(StockEvent{ProductID: item.ProductID, Stock: p.Stock, Type: "out", Note: out.Code})
			}
		}
	}
	return out, replayed, nil
}

// UpdateOrderStatus mengubah status pesanan tanpa cek versi (kompatibilitas).
func (s *Store) UpdateOrderStatus(id int, status, actor string) (Order, error) {
	return s.UpdateOrderStatusVersioned(id, status, actor, 0)
}

// UpdateOrderStatusVersioned mengubah status pesanan (pending -> paid, pending -> cancelled).
// Bila expectedVersion > 0 dan tidak cocok, ditolak dengan ErrVersionConflict.
// Pembatalan mengembalikan stok dan mencatat mutasi masuk per item.
func (s *Store) UpdateOrderStatusVersioned(id int, status, actor string, expectedVersion int) (Order, error) {
	if status != OrderPaid && status != OrderCancelled {
		return Order{}, ErrOrderState
	}
	var out Order
	err := s.withTx(func(tx *sql.Tx) error {
		order, err := getOrder(tx, id)
		if err != nil {
			return err
		}
		if order.Status != OrderPending {
			return ErrOrderState
		}
		if expectedVersion > 0 && expectedVersion != order.Version {
			return ErrVersionConflict
		}

		now := time.Now().UTC().Format(time.RFC3339)
		res, err := tx.Exec(`UPDATE orders SET status = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND version = ?`, status, now, id, order.Version)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if n == 0 {
			return ErrVersionConflict
		}
		order.Status = status
		order.UpdatedAt = now
		order.Version++

		if status == OrderCancelled {
			products, err := queryProducts(tx)
			if err != nil {
				return err
			}
			idxByID := map[int]int{}
			for i := range products {
				idxByID[products[i].ID] = i
			}
			for _, item := range order.Items {
				pidx, ok := idxByID[item.ProductID]
				if !ok {
					continue // produk sudah dihapus dari katalog — stok tidak dipulihkan
				}
				p := products[pidx]
				before := p.Stock
				after := before + item.Qty
				expected := p.Version
				p.Stock = after
				p.UpdatedAt = now
				p.Version = expected + 1
				if err := updateProductRow(tx, p, expected); err != nil {
					return err
				}
				products[pidx] = p
				locID := order.LocationID
				if locID <= 0 {
					locID, _ = defaultLocationID(tx)
				}
				locBefore, err := getLocationStock(tx, item.ProductID, locID)
				if err != nil {
					return err
				}
				if _, err := addLocationStock(tx, item.ProductID, locID, item.Qty); err != nil {
					return err
				}
				if err := syncTotalStok(tx, item.ProductID); err != nil {
					return err
				}
				if err := appendMovementLoc(tx, actor, p, "in", item.Qty, locBefore, locBefore+item.Qty, "Batal "+order.Code, locID); err != nil {
					return err
				}
			}
		}
		out = cloneOrder(order)
		return nil
	})
	if err != nil {
		return Order{}, err
	}
	if out.Status == OrderCancelled {
		for _, item := range out.Items {
			if p, ferr := s.FindProduct(item.ProductID); ferr == nil {
				s.NotifyStock(StockEvent{ProductID: item.ProductID, Stock: p.Stock, Type: "in", Note: "Batal " + out.Code})
			}
		}
	}
	return out, nil
}
