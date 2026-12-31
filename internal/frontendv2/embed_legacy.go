//go:build frontendv1

package frontendv2

import "net/http"

// Enabled false pada build legacy: shell v1 dari disk yang dipakai.
// Build dengan `-tags frontendv1` untuk membandingkan/mengembalikan v1;
// build default (tanpa tag) memakai frontend v2 embed.
func Enabled() bool { return false }

// HasBuild selalu false pada build legacy (tidak ada embed yang disajikan).
func HasBuild() bool { return false }

// Handler tidak pernah dipakai saat Enabled() false (fallback di httpapi).
func Handler() http.Handler { return http.NotFoundHandler() }
