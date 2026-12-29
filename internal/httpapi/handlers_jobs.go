package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"web-json-login/internal/store"
)

// handleJobsDispatch: GET daftar job, POST enqueue job baru (report.read untuk baca,
// report.read juga cukup untuk enqueue agar kasir bisa minta rekap; lihat permission).
func (srv *Server) handleJobsDispatch(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		if _, ok := srv.requirePermission(w, r, store.PermReportRead); !ok {
			return
		}
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		jobs, err := srv.storeFor(r).Jobs(limit)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
	case http.MethodPost:
		actor, ok := srv.requirePermission(w, r, store.PermReportRead)
		if !ok {
			return
		}
		var in struct {
			Type    string          `json:"type"`
			Payload json.RawMessage `json:"payload"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body JSON tidak valid"})
			return
		}
		in.Type = strings.TrimSpace(in.Type)
		if !store.ValidJobType(in.Type) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "tipe job tidak valid"})
			return
		}
		payload := string(in.Payload)
		if payload == "" || payload == "null" {
			payload = "{}"
		}
		job, err := srv.storeFor(r).EnqueueJob(r.Context(), in.Type, payload, actor.Username)
		if err != nil {
			if errors.Is(err, store.ErrNotFound) {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "tipe job tidak valid"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal menyimpan data"})
			return
		}
		srv.storeFor(r).RecordActivity(actor.Username, "job.enqueue", job.Type)
		writeJSON(w, http.StatusCreated, job)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method tidak diizinkan"})
	}
}
