package store

import "database/sql"

// --- Profit & Loss ---

// ProfitLoss menghitung laba-rugi periode [from,to] (tanggal RFC3339; kosong = semua)
// atas order berstatus paid. COGS memakai snapshot cost per item; retur restock mengurangi COGS.
func (s *Store) ProfitLoss(from, to string) (ProfitLoss, error) {
	var pl ProfitLoss
	pl.From, pl.To = from, to

	var revenue, discounts, taxes sql.NullInt64
	var cnt sql.NullInt64
	q := `SELECT COUNT(*), COALESCE(SUM(total),0), COALESCE(SUM(discount),0), COALESCE(SUM(tax),0) FROM orders WHERE status = 'paid'`
	args := []any{}
	if from != "" {
		q += ` AND created_at >= ?`
		args = append(args, from)
	}
	if to != "" {
		q += ` AND created_at <= ?`
		args = append(args, to)
	}
	if err := s.db.QueryRow(q, args...).Scan(&cnt, &revenue, &discounts, &taxes); err != nil {
		return pl, err
	}
	pl.OrdersPaid = int(cnt.Int64)
	pl.Revenue = int(revenue.Int64)
	pl.Discounts = int(discounts.Int64)
	pl.Taxes = int(taxes.Int64)

	// COGS dari snapshot cost item order paid.
	var cogs sql.NullInt64
	cq := `SELECT COALESCE(SUM(oi.qty * oi.cost),0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status = 'paid'`
	cargs := []any{}
	if from != "" {
		cq += ` AND o.created_at >= ?`
		cargs = append(cargs, from)
	}
	if to != "" {
		cq += ` AND o.created_at <= ?`
		cargs = append(cargs, to)
	}
	if err := s.db.QueryRow(cq, cargs...).Scan(&cogs); err != nil {
		return pl, err
	}
	pl.COGS = int(cogs.Int64)

	// Refund & retur: refund mengurangi revenue bersih; qty restock mengurangi COGS sebesar harga snapshot order.
	var refunds, retCount sql.NullInt64
	rq := `SELECT COUNT(*), COALESCE(SUM(r.refund_amount),0) FROM returns r JOIN orders o ON o.id = r.order_id
		WHERE o.status = 'paid'`
	rargs := []any{}
	if from != "" {
		rq += ` AND r.created_at >= ?`
		rargs = append(rargs, from)
	}
	if to != "" {
		rq += ` AND r.created_at <= ?`
		rargs = append(rargs, to)
	}
	if err := s.db.QueryRow(rq, rargs...).Scan(&retCount, &refunds); err != nil {
		return pl, err
	}
	pl.ReturnsCount = int(retCount.Int64)
	pl.Refunds = int(refunds.Int64)

	var retCOGS sql.NullInt64
	rcq := `SELECT COALESCE(SUM(ri.qty * oi.cost),0) FROM return_items ri
		JOIN returns r ON r.id = ri.return_id
		JOIN orders o ON o.id = r.order_id
		JOIN order_items oi ON oi.order_id = o.id AND oi.product_id = ri.product_id
		WHERE o.status = 'paid' AND r.restock = 1`
	rcargs := []any{}
	if from != "" {
		rcq += ` AND r.created_at >= ?`
		rcargs = append(rcargs, from)
	}
	if to != "" {
		rcq += ` AND r.created_at <= ?`
		rcargs = append(rcargs, to)
	}
	if err := s.db.QueryRow(rcq, rcargs...).Scan(&retCOGS); err != nil {
		return pl, err
	}
	pl.COGS -= int(retCOGS.Int64)
	pl.GrossProfit = (pl.Revenue - pl.Refunds) - pl.COGS
	return pl, nil
}
