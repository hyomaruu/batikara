//go:build !frontendv1

package frontendv2

import (
	"embed"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
)

//go:embed all:dist
var distFS embed.FS

// Enabled melaporkan embed v2 aktif (default; nonaktif hanya dengan tag frontendv1).
func Enabled() bool { return true }

// HasBuild melaporkan dist berisi build Vite asli (bukan hanya placeholder .gitkeep).
func HasBuild() bool {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return false
	}
	if _, err := fs.Stat(sub, "index.html"); err != nil {
		return false
	}
	data, err := fs.ReadFile(sub, "index.html")
	return err == nil && len(data) > 0
}

// Handler menyajikan frontend/dist (hasil `npm run build` di frontend/).
// Aset ber-hash di-cache lama; index.html no-cache agar rilis baru langsung dipakai.
func Handler() http.Handler {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return http.NotFoundHandler()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, "/")
		if p == "" || p == "index.html" {
			serveFile(w, r, sub, "index.html")
			return
		}
		if _, err := fs.Stat(sub, p); err != nil {
			// SPA fallback: rute tanpa file fisik kembali ke index.html.
			serveFile(w, r, sub, "index.html")
			return
		}
		if strings.HasPrefix(p, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		serveFile(w, r, sub, p)
	})
}

func serveFile(w http.ResponseWriter, r *http.Request, fsys fs.FS, name string) {
	data, err := fs.ReadFile(fsys, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	ct := mime.TypeByExtension(path.Ext(name))
	if ct == "" {
		ct = "application/octet-stream"
	}
	// MIME bawaan Windows untuk .js bisa salah; paksa yang benar demi CSP strict MIME.
	switch path.Ext(name) {
	case ".js":
		ct = "text/javascript; charset=utf-8"
	case ".css":
		ct = "text/css; charset=utf-8"
	case ".html":
		ct = "text/html; charset=utf-8"
		w.Header().Set("Cache-Control", "no-cache")
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Length", itoa(len(data)))
	_, _ = w.Write(data)
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		b[i] = '-'
	}
	return string(b[i:])
}
