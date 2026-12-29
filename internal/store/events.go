package store

import (
	"encoding/json"
	"sync"
	"time"
)

// StockEvent adalah payload SSE perubahan stok untuk satu produk.
type StockEvent struct {
	ProductID int    `json:"product_id"`
	Stock     int    `json:"stock"`
	Type      string `json:"type,omitempty"` // initial|in|out|adjust|transfer
	Note      string `json:"note,omitempty"`
	TS        string `json:"ts"`
}

// stockHub menyebarkan event stok ke subscriber SSE aktif (per Store/tenant).
type stockHub struct {
	mu   sync.RWMutex
	subs map[chan StockEvent]struct{}
}

func newStockHub() *stockHub {
	return &stockHub{subs: map[chan StockEvent]struct{}{}}
}

func (h *stockHub) subscribe() (<-chan StockEvent, func()) {
	ch := make(chan StockEvent, 64)
	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()
	return ch, func() {
		h.mu.Lock()
		delete(h.subs, ch)
		h.mu.Unlock()
	}
}

func (h *stockHub) publish(ev StockEvent) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch := range h.subs {
		select {
		case ch <- ev:
		default: // subscriber lambat: buang event lama, jangan blokir mutasi
		}
	}
}

// NotifyStock menerbitkan perubahan stok ke subscriber SSE.
func (s *Store) NotifyStock(ev StockEvent) {
	if s == nil || s.hub == nil {
		return
	}
	if ev.TS == "" {
		ev.TS = formatTime(time.Now())
	}
	s.hub.publish(ev)
}

// SubscribeStock mendaftarkan subscriber SSE; stop wajib dipanggil saat koneksi tutup.
func (s *Store) SubscribeStock() (<-chan StockEvent, func()) {
	if s.hub == nil {
		s.hub = newStockHub()
	}
	return s.hub.subscribe()
}

// MarshalStockEvent merender satu frame SSE.
func MarshalStockEvent(ev StockEvent) string {
	b, _ := json.Marshal(ev)
	return "event: stock\ndata: " + string(b) + "\n\n"
}
