package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

// --- helpers lokasi & stok per lokasi ---

func defaultLocationID(q dbtx) (int, error) {
	var id int
	err := q.QueryRow(`SELECT id FROM locations WHERE is_default = 1 ORDER BY id LIMIT 1`).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		err = q.QueryRow(`SELECT id FROM locations ORDER BY id LIMIT 1`).Scan(&id)
	}
	if err != nil {
		return 0, err
	}
	return id, nil
}

func locationByID(q dbtx, id int) (Location, error) {
	var l Location
	var isDef, _ int
	_ = isDef
	err := q.QueryRow(`SELECT id, code, name, kind, address, is_default FROM locations WHERE id = ?`, id).
		Scan(&l.ID, &l.Code, &l.Name, &l.Kind, &l.Address, &isDef)
	if errors.Is(err, sql.ErrNoRows) {
		return Location{}, ErrNotFound
	}
	if err != nil {
		return Location{}, err
	}
	l.IsDefault = isDef != 0
	return l, nil
}

func getLocationStock(q dbtx, productID, locationID int) (int, error) {
	var stock int
	err := q.QueryRow(`SELECT stock FROM product_locations WHERE product_id = ? AND location_id = ?`, productID, locationID).Scan(&stock)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return stock, err
}

func setLocationStock(q dbtx, productID, locationID, stock int) error {
	if stock < 0 {
		return ErrInsufficientStock
	}
	_, err := q.Exec(`INSERT INTO product_locations (product_id, location_id, stock) VALUES (?, ?, ?)
		ON CONFLICT(product_id, location_id) DO UPDATE SET stock = excluded.stock`, productID, locationID, stock)
	return err
}

// addLocationStock menambah/mengurangi stok lokasi; delta negatif dicek tidak negatif.
func addLocationStock(q dbtx, productID, locationID, delta int) (int, error) {
	cur, err := getLocationStock(q, productID, locationID)
	if err != nil {
		return 0, err
	}
	next := cur + delta
	if next < 0 {
		return 0, ErrInsufficientStock
	}
	if err := setLocationStock(q, productID, locationID, next); err != nil {
		return 0, err
	}
	return next, nil
}

// syncTotalStok menormalkan products.stock = SUM(stok semua lokasi) tanpa mengubah version.
func syncTotalStok(q dbtx, productID int) error {
	var sum sql.NullInt64
	if err := q.QueryRow(`SELECT COALESCE(SUM(stock),0) FROM product_locations WHERE product_id = ?`, productID).Scan(&sum); err != nil {
		return err
	}
	_, err := q.Exec(`UPDATE products SET stock = ? WHERE id = ?`, int(sum.Int64), productID)
	return err
}

// Locations mengembalikan seluruh lokasi.
func (s *Store) Locations() ([]Location, error) {
	rows, err := s.db.Query(`SELECT id, code, name, kind, address, is_default FROM locations ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Location, 0)
	for rows.Next() {
		var l Location
		var isDef int
		if err := rows.Scan(&l.ID, &l.Code, &l.Name, &l.Kind, &l.Address, &isDef); err != nil {
			return nil, err
		}
		l.IsDefault = isDef != 0
		out = append(out, l)
	}
	return out, rows.Err()
}

// ProductLocations mengembalikan stok per lokasi untuk satu produk.
func (s *Store) ProductLocations(productID int) ([]ProductStock, error) {
	rows, err := s.db.Query(`SELECT pl.location_id, l.code, l.name, pl.stock
		FROM product_locations pl JOIN locations l ON l.id = pl.location_id
		WHERE pl.product_id = ? ORDER BY pl.location_id`, productID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]ProductStock, 0)
	for rows.Next() {
		var ps ProductStock
		if err := rows.Scan(&ps.LocationID, &ps.LocationCode, &ps.LocationName, &ps.Stock); err != nil {
			return nil, err
		}
		out = append(out, ps)
	}
	return out, rows.Err()
}

// CreateLocation membuat lokasi baru (gudang/toko).
func (s *Store) CreateLocation(in Location, actor string, maxLocations ...int) (Location, error) {
	in.Code = strings.ToUpper(strings.TrimSpace(in.Code))
	in.Name = strings.TrimSpace(in.Name)
	in.Kind = strings.TrimSpace(in.Kind)
	if in.Code == "" || in.Name == "" {
		return Location{}, fmt.Errorf("kode dan nama lokasi wajib diisi")
	}
	if in.Kind == "" {
		in.Kind = "gudang"
	}
	if in.Kind != "gudang" && in.Kind != "toko" {
		return Location{}, fmt.Errorf("jenis lokasi harus gudang atau toko")
	}
	var out Location
	err := s.withTx(func(tx *sql.Tx) error {
		if err := checkQuota(tx, "locations", quotaLimit(maxLocations)); err != nil {
			return err
		}
		id, err := nextID(tx, "locations")
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		isDef := 0
		if in.IsDefault {
			if _, err := tx.Exec(`UPDATE locations SET is_default = 0 WHERE is_default = 1`); err != nil {
				return err
			}
			isDef = 1
		}
		if _, err := tx.Exec(`INSERT INTO locations (id, code, name, kind, address, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, in.Code, in.Name, in.Kind, strings.TrimSpace(in.Address), isDef, now); err != nil {
			if isUniqueViolation(err) {
				return ErrDuplicate
			}
			return err
		}
		l, err := locationByID(tx, id)
		if err != nil {
			return err
		}
		out = l
		return nil
	})
	if err != nil {
		return Location{}, err
	}
	return out, nil
}

// TransferStock memindahkan stok antar lokasi secara atomik.
func (s *Store) TransferStock(in TransferInput, actor string) (Transfer, error) {
	if in.FromLocationID <= 0 || in.ToLocationID <= 0 || in.FromLocationID == in.ToLocationID {
		return Transfer{}, fmt.Errorf("lokasi asal/tujuan tidak valid")
	}
	if len(in.Items) == 0 || utf8.RuneCountInString(in.Note) > 240 {
		return Transfer{}, fmt.Errorf("item transfer wajib diisi")
	}
	var out Transfer
	err := s.withTx(func(tx *sql.Tx) error {
		if _, err := locationByID(tx, in.FromLocationID); err != nil {
			return err
		}
		if _, err := locationByID(tx, in.ToLocationID); err != nil {
			return err
		}
		// gabung duplikat
		merged := map[int]int{}
		order := []int{}
		for _, it := range in.Items {
			if it.ProductID <= 0 || it.Qty <= 0 {
				return fmt.Errorf("item transfer tidak valid")
			}
			if _, ok := merged[it.ProductID]; !ok {
				order = append(order, it.ProductID)
			}
			merged[it.ProductID] += it.Qty
		}
		// cek semua stok asal cukup dulu.
		for _, pid := range order {
			cur, err := getLocationStock(tx, pid, in.FromLocationID)
			if err != nil {
				return err
			}
			if cur < merged[pid] {
				return ErrInsufficientStock
			}
		}
		id, err := nextID(tx, "transfers")
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		code := fmt.Sprintf("TRF-%03d", id)
		if _, err := tx.Exec(`INSERT INTO transfers (id, code, from_location_id, to_location_id, status, note, created_by, created_at) VALUES (?, ?, ?, ?, 'done', ?, ?, ?)`,
			id, code, in.FromLocationID, in.ToLocationID, strings.TrimSpace(in.Note), actor, now); err != nil {
			return err
		}
		items := make([]TransferItem, 0, len(order))
		for i, pid := range order {
			qty := merged[pid]
			if _, err := tx.Exec(`INSERT INTO transfer_items (transfer_id, position, product_id, qty) VALUES (?, ?, ?, ?)`, id, i, pid, qty); err != nil {
				return err
			}
			prod, err := getProduct(tx, pid)
			if err != nil {
				return err
			}
			fromBefore, err := getLocationStock(tx, pid, in.FromLocationID)
			if err != nil {
				return err
			}
			if _, err := addLocationStock(tx, pid, in.FromLocationID, -qty); err != nil {
				return err
			}
			toBefore, err := getLocationStock(tx, pid, in.ToLocationID)
			if err != nil {
				return err
			}
			if _, err := addLocationStock(tx, pid, in.ToLocationID, qty); err != nil {
				return err
			}
			// total produk tidak berubah; catat dua mutasi per lokasi.
			if err := appendMovementLoc(tx, actor, prod, "out", -qty, fromBefore, fromBefore-qty, "Transfer "+code, in.FromLocationID); err != nil {
				return err
			}
			if err := appendMovementLoc(tx, actor, prod, "in", qty, toBefore, toBefore+qty, "Transfer "+code, in.ToLocationID); err != nil {
				return err
			}
			items = append(items, TransferItem{ProductID: pid, Qty: qty})
		}
		out = Transfer{ID: id, Code: code, FromLocationID: in.FromLocationID, ToLocationID: in.ToLocationID, Status: "done", Note: strings.TrimSpace(in.Note), CreatedBy: actor, CreatedAt: now, Items: items}
		return nil
	})
	if err != nil {
		return Transfer{}, err
	}
	for _, it := range out.Items {
		if p, ferr := s.FindProduct(it.ProductID); ferr == nil {
			s.NotifyStock(StockEvent{ProductID: it.ProductID, Stock: p.Stock, Type: "transfer", Note: out.Code})
		}
	}
	return out, nil
}

// Transfers mengembalikan daftar transfer terbaru lebih dulu.
func (s *Store) Transfers() ([]Transfer, error) {
	rows, err := s.db.Query(`SELECT id, code, from_location_id, to_location_id, status, note, created_by, created_at FROM transfers ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Transfer, 0)
	for rows.Next() {
		var t Transfer
		if err := rows.Scan(&t.ID, &t.Code, &t.FromLocationID, &t.ToLocationID, &t.Status, &t.Note, &t.CreatedBy, &t.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		items, err := s.transferItems(out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Items = items
	}
	return out, nil
}

func (s *Store) transferItems(id int) ([]TransferItem, error) {
	rows, err := s.db.Query(`SELECT product_id, qty FROM transfer_items WHERE transfer_id = ? ORDER BY position`, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]TransferItem, 0)
	for rows.Next() {
		var it TransferItem
		if err := rows.Scan(&it.ProductID, &it.Qty); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}
