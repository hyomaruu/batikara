package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const productCols = `id, sku, name, motif, category, material, origin, supplier, description, price, cost, stock, min_stock, created_at, updated_at, version`

func isUniqueViolation(err error) bool {
	return err != nil && strings.Contains(strings.ToLower(err.Error()), "unique constraint")
}

func queryUsers(q dbtx) ([]User, error) {
	rows, err := q.Query(`SELECT username, name, role, salt, hash FROM users ORDER BY rowid`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]User, 0)
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.Username, &u.Name, &u.Role, &u.Salt, &u.Hash); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func getUser(q dbtx, username string) (User, error) {
	var u User
	err := q.QueryRow(`SELECT username, name, role, salt, hash FROM users WHERE username = ?`, username).
		Scan(&u.Username, &u.Name, &u.Role, &u.Salt, &u.Hash)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, err
	}
	return u, nil
}

func insertUser(q dbtx, u User) error {
	_, err := q.Exec(`INSERT INTO users (username, name, role, salt, hash) VALUES (?, ?, ?, ?, ?)`,
		u.Username, u.Name, u.Role, u.Salt, u.Hash)
	return err
}

func scanProduct(sc interface{ Scan(...any) error }) (Product, error) {
	var p Product
	err := sc.Scan(&p.ID, &p.SKU, &p.Name, &p.Motif, &p.Category, &p.Material, &p.Origin,
		&p.Supplier, &p.Description, &p.Price, &p.Cost, &p.Stock, &p.MinStock, &p.CreatedAt, &p.UpdatedAt, &p.Version)
	return p, err
}

func queryProducts(q dbtx) ([]Product, error) {
	rows, err := q.Query(`SELECT ` + productCols + ` FROM products ORDER BY id`)
	if err != nil {
		return nil, err
	}
	out := make([]Product, 0)
	for rows.Next() {
		p, err := scanProduct(rows)
		if err != nil {
			_ = rows.Close()
			return nil, err
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()
	// Isi stok per lokasi (query tambahan per produk; katalog kecil).
	for i := range out {
		locs, err := queryProductLocations(q, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Locations = locs
	}
	return out, nil
}

func queryProductLocations(q dbtx, productID int) ([]ProductStock, error) {
	rows, err := q.Query(`SELECT pl.location_id, l.code, l.name, pl.stock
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

func getProduct(q dbtx, id int) (Product, error) {
	p, err := scanProduct(q.QueryRow(`SELECT `+productCols+` FROM products WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Product{}, ErrNotFound
	}
	if err != nil {
		return Product{}, err
	}
	return p, nil
}

func insertProduct(q dbtx, p Product) error {
	if p.Version <= 0 {
		p.Version = 1
	}
	_, err := q.Exec(`INSERT INTO products (`+productCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		p.ID, p.SKU, p.Name, p.Motif, p.Category, p.Material, p.Origin, p.Supplier, p.Description,
		p.Price, p.Cost, p.Stock, p.MinStock, p.CreatedAt, p.UpdatedAt, p.Version)
	return err
}

// updateProductRow memperbarui produk hanya bila versinya masih expectedVersion,
// lalu menaikkan versi. Baris yang kalah balapan mendapat ErrVersionConflict.
func updateProductRow(q dbtx, p Product, expectedVersion int) error {
	res, err := q.Exec(`UPDATE products SET sku=?, name=?, motif=?, category=?, material=?, origin=?, supplier=?,
		description=?, price=?, cost=?, stock=?, min_stock=?, created_at=?, updated_at=?, version=?
		WHERE id=? AND version=?`,
		p.SKU, p.Name, p.Motif, p.Category, p.Material, p.Origin, p.Supplier, p.Description,
		p.Price, p.Cost, p.Stock, p.MinStock, p.CreatedAt, p.UpdatedAt, p.Version, p.ID, expectedVersion)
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
	return nil
}

type productRef struct {
	id        int
	name, sku string
}

func queryProductRefs(q dbtx) ([]productRef, error) {
	rows, err := q.Query(`SELECT id, name, sku FROM products ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]productRef, 0)
	for rows.Next() {
		var r productRef
		if err := rows.Scan(&r.id, &r.name, &r.sku); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func productNameTaken(refs []productRef, name string, exceptID int) bool {
	for _, r := range refs {
		if r.id != exceptID && strings.EqualFold(r.name, name) {
			return true
		}
	}
	return false
}

func productSKUTaken(refs []productRef, sku string, exceptID int) bool {
	for _, r := range refs {
		if r.id != exceptID && strings.EqualFold(r.sku, sku) {
			return true
		}
	}
	return false
}

func nextSKU(refs []productRef) string {
	max := 0
	for _, r := range refs {
		if !strings.HasPrefix(r.sku, "BTK-") {
			continue
		}
		n, err := strconv.Atoi(strings.TrimPrefix(r.sku, "BTK-"))
		if err == nil && n > max {
			max = n
		}
	}
	return fmt.Sprintf("BTK-%03d", max+1)
}

func queryMovements(q dbtx, limit int, descending bool) ([]Movement, error) {
	query := `SELECT id, product_id, product_name, sku, ts, actor, type, delta,
stock_before, stock_after, note, location_id FROM movements`
	if descending {
		query += ` ORDER BY id DESC`
		if limit > 0 {
			query += fmt.Sprintf(` LIMIT %d`, limit)
		}
	} else {
		query += ` ORDER BY id ASC`
	}
	rows, err := q.Query(query)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Movement, 0)
	for rows.Next() {
		var m Movement
		if err := rows.Scan(&m.ID, &m.ProductID, &m.ProductName, &m.SKU, &m.TS, &m.Actor,
			&m.Type, &m.Delta, &m.Before, &m.After, &m.Note, &m.LocationID); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func insertMovement(q dbtx, m Movement) error {
	if m.LocationID <= 0 {
		if id, err := defaultLocationID(q); err == nil {
			m.LocationID = id
		} else {
			m.LocationID = 1
		}
	}
	_, err := q.Exec(`INSERT INTO movements (id, product_id, product_name, sku, ts, actor, type, delta, stock_before, stock_after, note, location_id)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		m.ID, m.ProductID, m.ProductName, m.SKU, m.TS, m.Actor, m.Type, m.Delta, m.Before, m.After, m.Note, m.LocationID)
	return err
}

func appendMovement(q dbtx, actor string, p Product, typ string, delta, before, after int, note string) error {
	return appendMovementLoc(q, actor, p, typ, delta, before, after, note, 0)
}

// appendMovementLoc mencatat mutasi dengan lokasi eksplisit (0 = lokasi default).
func appendMovementLoc(q dbtx, actor string, p Product, typ string, delta, before, after int, note string, locationID int) error {
	id, err := nextID(q, "movements")
	if err != nil {
		return err
	}
	if strings.TrimSpace(actor) == "" {
		actor = "sistem"
	}
	if locationID <= 0 {
		locationID, _ = defaultLocationID(q)
	}
	return insertMovement(q, Movement{
		ID:          id,
		ProductID:   p.ID,
		ProductName: p.Name,
		SKU:         p.SKU,
		TS:          time.Now().UTC().Format(time.RFC3339),
		Actor:       actor,
		Type:        typ,
		Delta:       delta,
		Before:      before,
		After:       after,
		Note:        note,
		LocationID:  locationID,
	})
}

func queryOrders(q dbtx, newestFirst bool) ([]Order, error) {
	order := `ASC`
	if newestFirst {
		order = `DESC`
	}
	rows, err := q.Query(`SELECT id, code, customer, customer_id, note, subtotal, discount, tax, total, location_id, status, created_by, created_at, updated_at, version
		FROM orders ORDER BY id ` + order)
	if err != nil {
		return nil, err
	}
	out := make([]Order, 0)
	for rows.Next() {
		var o Order
		if err := rows.Scan(&o.ID, &o.Code, &o.Customer, &o.CustomerID, &o.Note, &o.Subtotal, &o.Discount, &o.Tax, &o.Total, &o.LocationID, &o.Status,
			&o.CreatedBy, &o.CreatedAt, &o.UpdatedAt, &o.Version); err != nil {
			_ = rows.Close()
			return nil, err
		}
		out = append(out, o)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()
	for i := range out {
		items, err := queryOrderItems(q, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Items = items
	}
	return out, nil
}

func queryOrderItems(q dbtx, orderID int) ([]OrderItem, error) {
	rows, err := q.Query(`SELECT product_id, product_name, sku, price, cost, qty, subtotal
		FROM order_items WHERE order_id = ? ORDER BY position`, orderID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	items := make([]OrderItem, 0)
	for rows.Next() {
		var it OrderItem
		if err := rows.Scan(&it.ProductID, &it.ProductName, &it.SKU, &it.Price, &it.Cost, &it.Qty, &it.Subtotal); err != nil {
			return nil, err
		}
		items = append(items, it)
	}
	return items, rows.Err()
}

const orderCols = `id, code, customer, customer_id, note, subtotal, discount, tax, total, location_id, status, created_by, created_at, updated_at, version`

func scanOrder(sc interface{ Scan(...any) error }) (Order, error) {
	var o Order
	err := sc.Scan(&o.ID, &o.Code, &o.Customer, &o.CustomerID, &o.Note, &o.Subtotal, &o.Discount, &o.Tax, &o.Total, &o.LocationID, &o.Status,
		&o.CreatedBy, &o.CreatedAt, &o.UpdatedAt, &o.Version)
	return o, err
}

func getOrder(q dbtx, id int) (Order, error) {
	o, err := scanOrder(q.QueryRow(`SELECT `+orderCols+` FROM orders WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Order{}, ErrNotFound
	}
	if err != nil {
		return Order{}, err
	}
	items, err := queryOrderItems(q, o.ID)
	if err != nil {
		return Order{}, err
	}
	o.Items = items
	return o, nil
}

// findOrderByIdempotencyKey mengembalikan order yang terkait key beserta hash payload-nya.
func findOrderByIdempotencyKey(q dbtx, key string) (Order, string, bool, error) {
	var o Order
	var hash string
	row := q.QueryRow(`SELECT `+orderCols+`, request_hash FROM orders WHERE idempotency_key = ?`, key)
	err := row.Scan(&o.ID, &o.Code, &o.Customer, &o.CustomerID, &o.Note, &o.Subtotal, &o.Discount, &o.Tax, &o.Total, &o.LocationID, &o.Status,
		&o.CreatedBy, &o.CreatedAt, &o.UpdatedAt, &o.Version, &hash)
	if errors.Is(err, sql.ErrNoRows) {
		return Order{}, "", false, nil
	}
	if err != nil {
		return Order{}, "", false, err
	}
	items, err := queryOrderItems(q, o.ID)
	if err != nil {
		return Order{}, "", false, err
	}
	o.Items = items
	return o, hash, true, nil
}

func insertOrder(q dbtx, o Order, idempotencyKey, requestHash string) error {
	if o.Version <= 0 {
		o.Version = 1
	}
	if _, err := q.Exec(`INSERT INTO orders (id, code, customer, customer_id, note, subtotal, discount, tax, total, location_id, status, created_by, created_at, updated_at, version, idempotency_key, request_hash)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		o.ID, o.Code, o.Customer, o.CustomerID, o.Note, o.Subtotal, o.Discount, o.Tax, o.Total, o.LocationID, o.Status, o.CreatedBy, o.CreatedAt, o.UpdatedAt,
		o.Version, idempotencyKey, requestHash); err != nil {
		return err
	}
	return insertOrderItems(q, o)
}

func insertOrderItems(q dbtx, o Order) error {
	for i, it := range o.Items {
		if _, err := q.Exec(`INSERT INTO order_items (order_id, position, product_id, product_name, sku, price, cost, qty, subtotal)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			o.ID, i, it.ProductID, it.ProductName, it.SKU, it.Price, it.Cost, it.Qty, it.Subtotal); err != nil {
			return err
		}
	}
	return nil
}
