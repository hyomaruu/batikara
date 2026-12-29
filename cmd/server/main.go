package main

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"web-json-login/internal/httpapi"
	"web-json-login/internal/store"
)

// rootDir menemukan direktori root modul (tempat data.json berada)
// dengan menelusuri cwd dan maksimal dua level induknya,
// sehingga server bisa dijalankan dari root modul maupun cmd/server.
func rootDir() string {
	for _, cand := range []string{".", "..", filepath.Join("..", "..")} {
		if _, err := os.Stat(filepath.Join(cand, "data.json")); err == nil {
			abs, err := filepath.Abs(cand)
			if err == nil {
				return abs
			}
			return cand
		}
	}
	return "."
}

func main() {
	root := rootDir()
	st, err := store.New(filepath.Join(root, "data.json"))
	if err != nil {
		log.Fatalf("gagal memuat data: %v", err)
	}
	srv := httpapi.New(st, root)

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	httpSrv := &http.Server{
		Addr:              ":" + port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	log.Printf("server jalan di http://localhost:%s (tekan Ctrl+C untuk berhenti)", port)
	log.Fatal(httpSrv.ListenAndServe())
}
