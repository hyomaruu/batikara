package store

func queryLocations(q dbtx) ([]Location, error) {
	rows, err := q.Query(`SELECT id, code, name, kind, address, is_default FROM locations ORDER BY id`)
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

func querySuppliers(q dbtx) ([]Supplier, error) {
	rows, err := q.Query(`SELECT ` + supplierCols + ` FROM suppliers ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Supplier, 0)
	for rows.Next() {
		sp, err := scanSupplier(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, sp)
	}
	return out, rows.Err()
}

func queryPurchaseOrders(q dbtx) ([]PurchaseOrder, error) {
	rows, err := q.Query(`SELECT id, code, supplier_id, location_id, status, note, created_by, created_at, updated_at FROM purchase_orders ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]PurchaseOrder, 0)
	for rows.Next() {
		var po PurchaseOrder
		if err := rows.Scan(&po.ID, &po.Code, &po.SupplierID, &po.LocationID, &po.Status, &po.Note, &po.CreatedBy, &po.CreatedAt, &po.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, po)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		items, err := poItems(q, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Items = items
	}
	return out, nil
}

func queryTransfers(q dbtx) ([]Transfer, error) {
	rows, err := q.Query(`SELECT id, code, from_location_id, to_location_id, status, note, created_by, created_at FROM transfers ORDER BY id`)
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
		items := make([]TransferItem, 0)
		rows2, err := q.Query(`SELECT product_id, qty FROM transfer_items WHERE transfer_id = ? ORDER BY position`, out[i].ID)
		if err != nil {
			return nil, err
		}
		for rows2.Next() {
			var it TransferItem
			if err := rows2.Scan(&it.ProductID, &it.Qty); err != nil {
				_ = rows2.Close()
				return nil, err
			}
			items = append(items, it)
		}
		if err := rows2.Err(); err != nil {
			_ = rows2.Close()
			return nil, err
		}
		_ = rows2.Close()
		out[i].Items = items
	}
	return out, nil
}

func queryCustomers(q dbtx) ([]Customer, error) {
	rows, err := q.Query(`SELECT ` + customerCols + ` FROM customers ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]Customer, 0)
	for rows.Next() {
		c, err := scanCustomer(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func queryReturns(q dbtx) ([]ReturnRecord, error) {
	rows, err := q.Query(`SELECT id, code, order_id, reason, is_refund, refund_amount, restock, created_by, created_at FROM returns ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make([]ReturnRecord, 0)
	for rows.Next() {
		var r ReturnRecord
		var isRef, restock int
		if err := rows.Scan(&r.ID, &r.Code, &r.OrderID, &r.Reason, &isRef, &r.RefundAmount, &restock, &r.CreatedBy, &r.CreatedAt); err != nil {
			return nil, err
		}
		r.IsRefund = isRef != 0
		r.Restock = restock != 0
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		items, err := returnItems(q, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Items = items
	}
	return out, nil
}
