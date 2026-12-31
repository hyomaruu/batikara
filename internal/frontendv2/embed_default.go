//go:build !frontendv2

package frontendv2

import "net/http"

// Enabled false pada build default: shell v1 tetap jadi satu-satunya frontend.
// Build dengan `-tags frontendv2` setelah `npm run build` di frontend/.
func Enabled() bool { return false }

// Handler tidak pernah dipakai saat Enabled() false (fallback di httpapi).
func Handler() http.Handler { return http.NotFoundHandler() }
