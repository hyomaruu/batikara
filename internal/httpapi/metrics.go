package httpapi

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// metrics adalah registry metrik proses sederhana (format Prometheus text).
type metrics struct {
	requestsTotal   atomic.Int64
	requestErrors   atomic.Int64
	inFlight        atomic.Int64
	mu              sync.Mutex
	byRoute         map[string]*routeStat
	startedAt       time.Time
	activeRelations int64
}

type routeStat struct {
	count  atomic.Int64
	errors atomic.Int64
}

func newMetrics() *metrics {
	return &metrics{byRoute: map[string]*routeStat{}, startedAt: time.Now()}
}

func (m *metrics) observe(method, path string, status int, latency time.Duration) {
	m.requestsTotal.Add(1)
	if status >= 500 {
		m.requestErrors.Add(1)
	}
	_ = latency
	m.mu.Lock()
	st, ok := m.byRoute[path]
	if !ok {
		st = &routeStat{}
		m.byRoute[path] = st
	}
	m.mu.Unlock()
	st.count.Add(1)
	if status >= 400 {
		st.errors.Add(1)
	}
}

func (m *metrics) render(w http.ResponseWriter) {
	m.mu.Lock()
	routes := make([]string, 0, len(m.byRoute))
	stats := make(map[string]*routeStat, len(m.byRoute))
	for p, st := range m.byRoute {
		routes = append(routes, p)
		stats[p] = st
	}
	m.mu.Unlock()
	sort.Strings(routes)
	var b strings.Builder
	fmt.Fprintf(&b, "# HELP web_json_login_uptime_seconds Waktu sejak proses mulai\n")
	fmt.Fprintf(&b, "# TYPE web_json_login_uptime_seconds gauge\n")
	fmt.Fprintf(&b, "web_json_login_uptime_seconds %.0f\n", time.Since(m.startedAt).Seconds())
	fmt.Fprintf(&b, "# HELP web_json_login_http_requests_total Total request HTTP\n")
	fmt.Fprintf(&b, "# TYPE web_json_login_http_requests_total counter\n")
	fmt.Fprintf(&b, "web_json_login_http_requests_total %d\n", m.requestsTotal.Load())
	fmt.Fprintf(&b, "# HELP web_json_login_http_errors_total Total respons HTTP 5xx\n")
	fmt.Fprintf(&b, "# TYPE web_json_login_http_errors_total counter\n")
	fmt.Fprintf(&b, "web_json_login_http_errors_total %d\n", m.requestErrors.Load())
	fmt.Fprintf(&b, "# HELP web_json_login_http_in_flight Request sedang diproses\n")
	fmt.Fprintf(&b, "# TYPE web_json_login_http_in_flight gauge\n")
	fmt.Fprintf(&b, "web_json_login_http_in_flight %d\n", m.inFlight.Load())
	fmt.Fprintf(&b, "# HELP web_json_login_http_requests_by_route Request per route\n")
	fmt.Fprintf(&b, "# TYPE web_json_login_http_requests_by_route counter\n")
	for _, p := range routes {
		st := stats[p]
		fmt.Fprintf(&b, "web_json_login_http_requests_by_route{path=%q} %d\n", p, st.count.Load())
		fmt.Fprintf(&b, "web_json_login_http_errors_by_route{path=%q} %d\n", p, st.errors.Load())
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	_, _ = w.Write([]byte(b.String()))
}

func (srv *Server) handleMetrics(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	srv.metrics.render(w)
}
