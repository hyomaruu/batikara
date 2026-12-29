package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"web-json-login/internal/store"
)

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return strings.TrimSpace(r.RemoteAddr)
	}
	return host
}

// clampActor membatasi username yang dicatat di audit agar tidak membengkak.
func clampActor(s string) string {
	s = strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(s, "\r", " "), "\n", " "))
	if s == "" {
		return "anon"
	}
	if utf8.RuneCountInString(s) > 60 {
		runes := []rune(s)
		s = string(runes[:60])
	}
	return s
}

func setSessionCookies(w http.ResponseWriter, sess store.Session) {
	maxAge := int(store.SessionTTL / time.Second)
	http.SetCookie(w, &http.Cookie{Name: "session", Value: sess.Token, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: maxAge})
	http.SetCookie(w, &http.Cookie{Name: "csrf_token", Value: sess.CSRFToken, Path: "/", HttpOnly: false, SameSite: http.SameSiteLaxMode, MaxAge: maxAge})
}

func clearSessionCookies(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: "session", Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode})
	http.SetCookie(w, &http.Cookie{Name: "csrf_token", Value: "", Path: "/", MaxAge: -1, HttpOnly: false, SameSite: http.SameSiteLaxMode})
}

func (srv *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	var in struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	username := strings.TrimSpace(in.Username)
	ip := clientIP(r)
	actor := clampActor(username)

	locked, retry, err := srv.storeFor(r).LoginLockStatus(username, ip)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	if locked {
		secs := int(retry.Seconds() + 0.999)
		if secs < 1 {
			secs = 1
		}
		w.Header().Set("Retry-After", strconv.Itoa(secs))
		srv.storeFor(r).RecordActivity(actor, "login.locked", fmt.Sprintf("Percobaan saat terkunci dari %s", ip))
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": fmt.Sprintf("terlalu banyak percobaan login. Coba lagi dalam %d detik.", secs)})
		return
	}

	user, ok, err := srv.storeFor(r).Authenticate(username, in.Password)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	if !ok {
		failures, lockedNow, ferr := srv.storeFor(r).RecordLoginFailure(username, ip)
		if ferr != nil {
			log.Printf("httpapi: gagal mencatat percobaan login: %v", ferr)
		}
		if lockedNow {
			srv.storeFor(r).RecordActivity(actor, "login.failed", fmt.Sprintf("Login gagal dari %s (%d/%d)", ip, failures, 5))
			srv.storeFor(r).RecordActivity(actor, "login.locked", fmt.Sprintf("Terkunci 15 menit setelah %d percobaan gagal dari %s", failures, ip))
		} else {
			srv.storeFor(r).RecordActivity(actor, "login.failed", fmt.Sprintf("Login gagal dari %s (%d/5)", ip, failures))
		}
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "username atau password salah"})
		return
	}

	if err := srv.storeFor(r).ResetLoginAttempts(username, ip); err != nil {
		log.Printf("httpapi: gagal mereset percobaan login: %v", err)
	}
	sess, err := srv.storeFor(r).CreateSession(user.Username)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membuat sesi"})
		return
	}
	setSessionCookies(w, sess)
	srv.storeFor(r).RecordActivity(user.Username, "login", "Masuk ke sistem dari "+ip)
	writeJSON(w, http.StatusOK, publicProfile(user))
}

func (srv *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	u, ok := srv.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	writeJSON(w, http.StatusOK, publicProfile(u))
}

func (srv *Server) handleMeDispatch(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		srv.handleMe(w, r)
	case http.MethodPut:
		srv.handleUpdateMe(w, r)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}

// handleChangePassword: PUT /api/me/password {old_password, new_password}
func (srv *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
		return
	}
	u, ok := srv.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	var in struct {
		OldPassword string `json:"old_password"`
		NewPassword string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	if len(in.NewPassword) < 6 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "password baru minimal 6 karakter"})
		return
	}
	keepToken := ""
	if c, err := r.Cookie("session"); err == nil {
		keepToken = c.Value
	}
	if err := srv.storeFor(r).ChangePassword(u.Username, in.OldPassword, in.NewPassword, keepToken); err != nil {
		if errors.Is(err, store.ErrForbidden) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "password lama salah"})
			return
		}
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "pengguna tidak ditemukan"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
		return
	}
	srv.storeFor(r).RecordActivity(u.Username, "profile.password", "Mengganti password")
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (srv *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	u, ok := srv.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "belum login"})
		return
	}
	var in struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
		return
	}
	if strings.TrimSpace(in.Name) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nama tidak boleh kosong"})
		return
	}
	updated, err := srv.storeFor(r).UpdateProfile(u.Username, in.Name)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan profil"})
		return
	}
	srv.storeFor(r).RecordActivity(u.Username, "profile.update", "Mengubah nama tampil menjadi "+updated.Name)
	writeJSON(w, http.StatusOK, publicProfile(updated))
}

func (srv *Server) handleData(w http.ResponseWriter, r *http.Request) {
	if _, ok := srv.requirePermission(w, r, store.PermProductRead); !ok {
		return
	}
	products, err := srv.storeFor(r).Products()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	movements, err := srv.storeFor(r).Movements(250)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"products":  products,
		"movements": movements,
	})
}

func (srv *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if u, ok := srv.currentUser(r); ok {
		srv.storeFor(r).RecordActivity(u.Username, "logout", "Keluar dari sistem")
	}
	if c, err := r.Cookie("session"); err == nil {
		srv.storeFor(r).DeleteSession(c.Value)
	}
	clearSessionCookies(w)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (srv *Server) handleActivity(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermActivityRead); !ok {
			return
		}
		activities, err := srv.storeFor(r).Activities()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca aktivitas"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"activities": activities})
	case http.MethodDelete:
		actor, ok := srv.requirePermission(w, r, store.PermActivityPurge)
		if !ok {
			return
		}
		removed, err := srv.storeFor(r).PurgeActivities()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membersihkan aktivitas"})
			return
		}
		srv.storeFor(r).RecordActivity(actor.Username, "activity.purge", "Membersihkan audit trail")
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "removed": removed})
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}
