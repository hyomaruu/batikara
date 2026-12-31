# batikara

Aplikasi web katalog/inventaris batik: Go stdlib + SQLite pure-Go (`modernc.org/sqlite`). Frontend default adalah React + TypeScript + Vite (`frontend/`, di-embed dari `internal/frontendv2/dist`); frontend v1 vanilla JS (`index.html` + `static/`) tetap tersedia via build tag `frontendv1` dan otomatis dipakai sebagai fallback bila `dist` belum dibangun (`npm run build` di `frontend/`). Data di SQLite per tenant (`data.db`, `tenants/<slug>/data.db`); `data.json` hanya seed yang diimpor sekali saat DB pertama kali dibuat. Registry tenant & kuota ada di `platform.db` terpisah.

## Fitur

- **Katalog & stok** — CRUD produk (SKU unik case-insensitive, harga/HPP), pencarian/filter/sort/paginasi dari server, impor/ekspor CSV. Penyesuaian stok tercatat sebagai mutasi (before/after) yang immutable; saran reorder untuk stok di bawah minimum.
- **Pesanan** — stok berkurang otomatis, harga item di-snapshot, status `pending → paid / cancelled` (batal mengembalikan stok), idempotensi via `idempotency_key`, optimistic locking via `version`, cetak nota.
- **Bisnis** — multi-lokasi & transfer stok antar lokasi; supplier & purchase order (PO draft → diterima menambah stok); pelanggan, piutang terbuka, pelunasan; retur/refund (opsional restock); diskon & pajak order dihitung server; laporan laba-rugi atas order `paid`.
- **Multi-tenant & kuota** — DB per tenant dipilih via header `X-Tenant-Id` atau subdomain (`APP_BASE_DOMAIN`); tanpa header = tenant `default`. Plan: `free` (50 produk/3 user/1 lokasi), `pro` (1000/15/5), `enterprise` tak terbatas. Tenant `default` tidak bisa dihapus, dinonaktifkan, atau diubah plan-nya. Tenant `suspended` ditolak 403. Ringkasan workspace di `GET /api/workspace`.
- **Keamanan** — password bcrypt (hash SHA-256+salt lama otomatis di-upgrade saat login pertama); sesi persisten TTL 12 jam (token disimpan sebagai hash); CSRF wajib untuk semua mutasi kecuali login; lockout login 5× gagal/15 menit → 429 + `Retry-After`; audit persisten (retensi 50 entri / 30 hari), termasuk percobaan login dan aksi tenant.
- **RBAC granular** — permission per aksi (`product.read/write/delete`, `stock.adjust`, `order.read/create/status`, `tenant.manage`, `report.*`, `backup.*`, dll.); peran bawaan `admin`/`user`, peran kustom lewat `/api/roles`.
- **UI & realtime** — SPA hash router + deep link, SSE perubahan stok (`GET /api/events`, reconnect backoff), tabel virtualized untuk daftar besar, optimistic UI dengan rollback, offline draft dialog produk, preset aksen (`sogan`/`indigo`/`pekalongan`/`keraton`). Frontend v2 React (`frontend/`) adalah migrasi penuh 10 view dengan primitif gerak `motion` + Radix dan kini menjadi default; v1 dipertahankan via `go build -tags frontendv1`.
- **Backup & jobs** — ekspor backup JSON dan restore terkonfirmasi; antrean jobs persisten diproses worker (retry maks 3×, job tertinggal saat crash di-requeue saat start).

## Menjalankan

Persyaratan: Go (lihat `go.mod`). Tidak butuh `gcc`/CGO untuk menjalankan aplikasi — SQLite pure-Go. `gcc` hanya perlu untuk `go test -race` lokal.

```powershell
# Build frontend v2 dulu (embed), lalu server:
pushd frontend; npm ci; npm run build; popd
go build -o server.exe ./cmd/server
.\server.exe

# Server v1 lama (tanpa build frontend):
go build -tags frontendv1 -o server.exe ./cmd/server
```

Mode dev v2: terminal 1 `go run ./cmd/server` (8080), terminal 2 `npm run dev` di `frontend/` (5173, proxy `/api` ke 8080).

Server jalan di http://localhost:8080 (default `APP_PORT=8080`). Saat start pertama, DB dibuat dan `data.json` diimpor sekali; setelah itu database yang berlaku.

### Akun demo

| Username | Password | Peran |
| --- | --- | --- |
| `admin` | `admin123` | admin |
| `user` | `user123` | user |

> Ganti kredensial demo sebelum dipakai nyata. Ganti password sendiri: `PUT /api/me/password`.

## Testing

```powershell
# full check
go test -count=1 ./...
go vet ./...
go build ./...
gofmt -l .

# JS syntax (v1, termasuk folder views)
Get-ChildItem static/js/*.js,static/js/views/*.js | ForEach-Object { node --check $_.FullName }

# Frontend v2 typecheck + build
pushd frontend; npm run typecheck; npm run build; popd

# race (butuh gcc/MinGW di PATH)
go test -race -count=1 ./...
```

CI (`.github/workflows/ci.yml`) menjalankan job terpisah: `golangci-lint`; `Go & JS check` (gofmt, `go vet`, `go test -race`, `go build`, cek sintaks `static/js` + `static/js/views`); `Frontend v2 build` (`npm ci`, `npm run build`, build default + `-tags frontendv2` +`-tags frontendv1`); dan `Docker build` untuk push/PR ke `main`.

## Struktur

```
cmd/server/main.go        entrypoint (konfigurasi env APP_* via viper, default APP_PORT=8080)
internal/
  config/                 konfigurasi aplikasi (APP_*)
  httpapi/                handler HTTP: auth, produk, order, user, role, tenant, laporan
                          middleware*.go, helpers_*.go
  frontendv2/             embed frontend/dist (default; -tags frontendv1 = legacy v1)
  store/                  SQLite per tenant + platform.db (registry tenant & kuota)
                          migrations.go, business_suppliers_po.go, business_customers_returns.go, profit_loss.go
  logging/                logging terstruktur
  worker/                 background jobs persisten
index.html                shell aplikasi v1
static/js/                frontend v1 ES modules (api.js = HTTP client + CSRF)
static/js/views/          markup view v1 per halaman (disuntik dari JS)
static/css/, tokens.css   styling & design tokens v1
frontend/                 frontend v2 React+TS+Vite (motion + Radix, CSS Modules, tokens di src/styles)
data.json                 seed pertama kali (tidak dipakai setelah DB dibuat)
data.db, platform.db      database runtime (tidak di-commit)
```

## API ringkas

| Method | Path | Izin | Keterangan |
| --- | --- | --- | --- |
| POST | `/api/login` | publik | login, set cookie sesi + `csrf_token` |
| GET | `/api/csrf` | login | token CSRF sesi saat ini |
| POST | `/api/logout` | login | cabut sesi |
| GET | `/api/data` | `product.read` | produk + mutasi |
| GET/POST | `/api/products` | `product.read` / `product.write` | daftar (search/filter/sort/page) / tambah |
| PUT/DELETE | `/api/products/{id}` | `product.write` / `product.delete` | ubah / hapus |
| POST | `/api/products/{id}/stock` | `stock.adjust` | sesuaikan stok |
| GET/POST | `/api/orders` | `order.read` / `order.create` | daftar / buat (mendukung `idempotency_key`) |
| PATCH | `/api/orders/{id}` | `order.status` | ubah status (+ `version` opsional) |
| GET | `/api/reorder` | `report.read` | saran pembelian ulang |
| GET/POST | `/api/locations` | `location.read` / `location.write` | daftar lokasi (+stok per produk via `?product_id=`) / buat lokasi |
| GET/POST | `/api/transfers` | `location.read` / `stock.transfer` | daftar / buat transfer stok |
| GET/POST | `/api/suppliers` | `purchase.read` / `purchase.write` | daftar / buat supplier |
| GET/POST | `/api/purchase-orders`, POST `/api/purchase-orders/{id}/receive` | `purchase.read` / `purchase.write` | PO dan penerimaannya |
| GET/POST | `/api/customers` | `customer.read` / `customer.write` | master pelanggan |
| GET | `/api/receivables`, POST `/api/receivables/{order_id}/settle` | `receivable.read` / `receivable.write` | piutang terbuka / pelunasan |
| GET/POST | `/api/returns` | `customer.read` / `return.write` | daftar / buat retur-refund |
| GET | `/api/reports/profit-loss?from=&to=` | `report.pl` | laporan laba-rugi |
| GET/POST | `/api/tenants` | `tenant.manage` | daftar tenant (metadata plan/status/limits) / buat tenant |
| PATCH/DELETE | `/api/tenants/{slug}` | `tenant.manage` | ubah plan/status/accent / hapus tenant (`default` ditolak) |
| GET | `/api/workspace` | login | slug, plan, status, `limits`, `usage` tenant saat ini |
| GET | `/api/backup` | `backup.export` | unduh backup JSON |
| POST | `/api/restore` | `backup.restore` | restore dari backup (confirm: true) |
| GET/POST | `/api/jobs` | `report.read` | daftar job async / enqueue |
| GET | `/healthz` / `/readyz` / `/metrics` | publik | liveness / kesiapan DB / metrik Prometheus |
| GET/POST | `/api/users` | `user.read` / `user.write` | daftar / tambah |
| DELETE | `/api/users/{username}` | `user.delete` | hapus pengguna + cabut sesi |
| GET/POST | `/api/roles`, PUT/DELETE `/api/roles/{name}` | `role.manage` | kelola peran & izin |
| GET/DELETE | `/api/activity` | `activity.read` / `activity.purge` | audit trail / bersihkan |

Semua endpoint mutasi (POST/PUT/PATCH/DELETE) selain `/api/login` wajib header `X-CSRF-Token`. Semua rute juga tersedia di bawah `/api/v1` (mis. `/api/v1/api/products`); rute tanpa prefix tetap berfungsi. Kode error umum: `401` belum login, `403` tanpa izin/CSRF atau kuota/suspended (`code: quota_exceeded` / `tenant_suspended`), `404` tidak ditemukan, `409` konflik versi/idempotensi, `429` login terkunci.

## Docker

```powershell
docker build -t batikara .
docker run -p 8080:8080 -v batikara-data:/app batikara
# atau:
docker compose up --build
```

Image distroless multi-stage; data (SQLite) di volume `/app`. Healthcheck memakai mode `-healthcheck` bawaan binary (cek `/healthz`).

## Operasional

- **Konfigurasi**: environment `APP_*` (viper) — `APP_PORT` (default `8080`), `APP_HOST`, `APP_BASE_DOMAIN`, `APP_DATA_DIR`, `APP_ROOT_DIR`, `APP_LOG_LEVEL`, `APP_WORKER_POLL`, `APP_WORKER_COUNT`, timeout baca/tulis/idle, `APP_SHUTDOWN_WAIT`, `APP_CONFIG` (file config opsional). Lihat `internal/config/config.go`.
- **Health & metrics**: `/healthz` = proses hidup; `/readyz` = DB bisa diakses; `/metrics` format Prometheus prefix `batikara_*`.
- **Worker/jobs**: antrean persisten di tabel `jobs`, diproses goroutine worker (poll per `APP_WORKER_POLL`, default 2s); retry maks 3× lalu `failed`; job tertinggal saat crash di-requeue otomatis saat worker start.

## Catatan keamanan

- Repo dan contoh ini ditujukan untuk pengembangan lokal: login demo, cookie tanpa `Secure` (HTTP), tanpa rate-limit jaringan/proxy. Untuk produksi tambahkan HTTPS, ganti kredensial demo, dan letakkan di belakang reverse proxy.
- Backup JSON berisi hash password pengguna — simpan dengan aman.
