# batikara

Aplikasi web katalog/inventaris batik berbasis Go (hanya stdlib + SQLite) dengan frontend vanilla JS (ES modules, tanpa framework/build step). Data tersimpan di SQLite (`data.db`); file `data.json` lama hanya dipakai sebagai seed impor pertama kali database dibuat.

## Fitur

- **Katalog produk** — CRUD produk (nama, SKU unik case-insensitive, motif, kategori, material, asal, supplier, harga, HPP, stok) dengan pencarian/filter/sort/paginasi, impor ekspor CSV.
- **Stok & mutasi** — penyesuaian stok tercatat sebagai riwayat mutasi (before/after) yang tidak bisa diubah; saran pembelian ulang (reorder) untuk stok di bawah minimum.
- **Pesanan (order)** — buat pesanan (stok otomatis berkurang, harga di-snapshot), transisi status `pending → paid / cancelled` (pembatalan mengembalikan stok), idempotensi order via `idempotency_key`, optimistic locking via `version`, cetak nota.
- **Autentikasi & keamanan**
  - Password ter-hash **bcrypt**; akun lama (SHA-256 + salt) otomatis di-upgrade saat login pertama.
  - Sesi persisten di SQLite (token disimpan sebagai hash, TTL 12 jam), revoke saat logout/hapus user/restore.
  - **CSRF**: cookie `csrf_token` + header `X-CSRF-Token` wajib untuk semua mutasi (kecuali login); sesi lama pulih otomatis via `GET /api/csrf`.
  - **Lockout login**: 5× gagal dalam 15 menit per username+IP → terkunci 15 menit (HTTP 429 + `Retry-After`).
  - **Audit persisten** — termasuk percobaan login (`login.failed`, `login.locked`) dan aksi tenant (`tenant.create`, `tenant.update`, `tenant.delete`); retensi 50 entri / 30 hari, purga khusus admin.
- **RBAC granular** — 16 permission per aksi (`product.read/write/delete`, `stock.adjust`, `order.read/create/status`, `user.read/write/delete`, `role.manage`, `report.read`, `backup.export/restore`, `activity.read/purge`). Peran bawaan `admin` (semua izin) dan `user`; peran kustom dapat dibuat/diubah lewat `/api/roles`.
- **Multi-gudang/multi-toko** — lokasi (gudang/toko) dengan stok per lokasi; total produk = jumlah semua lokasi. **Transfer stok** antar lokasi tercatat sebagai dua mutasi (out/in) per lokasi.
- **Supplier & purchase order (PO)** — PO draft → diterima menambah stok lokasi tujuan + mutasi masuk; penerimaan ganda ditolak.
- **Pelanggan & piutang** — master pelanggan (kode, batas kredit), order dapat ditautkan ke pelanggan; piutang terbuka = order pending dikurangi refund retur; pelunasan via `/api/receivables/{id}/settle`.
- **Retur/refund** — retur atas order (qty tidak boleh melebihi terjual−sudah diretur), opsional restock ke lokasi asal order dan/atau refund rupiah yang mengurangi piutang.
- **Diskon & pajak order** — `discount` rupiah dan `tax_rate_bps` (basis poin) dihitung server: total = subtotal − diskon + pajak (pajak atas subtotal−diskon, pembulatan rupiah).
- **Laporan laba-rugi** (`GET /api/reports/profit-loss`) — atas order paid: revenue, diskon, pajak, refund, COGS dari snapshot cost per item, gross profit.
- **Multi-tenant (DB per tenant)** — header `X-Tenant-Id` atau subdomain (`APP_BASE_DOMAIN`) memilih database tenant (`tenants/<slug>/`); tanpa header = tenant default. Metadata tenant (plan, status, accent, kuota) disimpan di `platform.db`. Buat tenant via `POST /api/tenants`, ubah via `PATCH /api/tenants/{slug}`, hapus via `DELETE /api/tenants/{slug}` (izin `tenant.manage`, hanya dari tenant default). Daftar tenant dipaginasi (`limit`/`offset`). Tenant default tidak bisa dihapus/dinonaktifkan atau diubah plan/kuotanya. Frontend mengirim header dari `localStorage.tenant`. Data antar-tenant terisolasi penuh.
- **Preset aksen** — `sogan` (bawaan), `indigo`, `pekalongan`, `keraton`; diatur lewat `PATCH /api/tenants/{slug}` field `accent`. Information workspace tersedia di `GET /api/workspace`.
- **Backup & restore** — ekspor backup JSON (`/api/backup`) dan restore terkonfirmasi (`/api/restore`); data lama disalin ke `data.json.pre-restore.bak` sebelum ditimpa.

- **Router SPA + deep link** — hash router (`#/products?q=&status=&page=`, `#/products/{id}`, `#/orders/{id}`); filter produk tersinkron ke hash (replace), navigasi view memakai push; back/forward bekerja.
- **Realtime stok (SSE)** — `GET /api/events` memancarkan event `stock` pada setiap perubahan stok (produk/order/transfer/PO/retur); UI memperbarui angka stok tanpa reload penuh, produk asing memicu refresh data. Reconnect otomatis dengan backoff.
- **Pagination server-side** — daftar produk dimuat per halaman dari `/api/products` (search/filter/sort/page di server); opsi 5/10/25/50/100 per halaman.
- **Tabel virtualized** — untuk halaman besar (≥50) hanya jendela baris di sekitar posisi gulir yang dirender (DOM tetap kecil).
- **Optimistic UI** — simpan produk & sesuaikan stok menerapkan perubahan lokal lebih dulu dan rollback otomatis bila server menolak.
- **Offline draft** — isi dialog tambah/ubah produk tersimpan otomatis di localStorage dan dipulihkan saat dialog dibuka lagi; dibersihkan setelah simpan sukses. (Draft order sudah tersedia sebelumnya.)
- **UI bisnis lengkap** — view Lokasi & Transfer, Pembelian (supplier + PO + penerimaan), Pelanggan (master, piutang terbuka, retur/refund), serta Laporan Laba-Rugi dengan filter periode; deep link tersedia untuk view baru.
- **Ganti password sendiri** (`PUT /api/me/password`) dengan verifikasi password lama; sesi lain dicabut otomatis.
- **Security headers** — CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy pada semua respons.
## Menjalankan

Persyaratan: Go ≥ 1.27 (lihat `go.mod`). Tidak butuh `gcc`/`CGO` — driver SQLite `modernc.org/sqlite` murni Go.

```powershell
cd batikara
go run ./cmd/server
# atau build binary:
go build -o server.exe ./cmd/server
.\server.exe
```

Server jalan di http://localhost:8080 (port bisa diubah via env `PORT`). Saat start pertama, `data.db` dibuat dan `data.json` diimpor sekali; setelah itu database yang berlaku (perubahan `data.json` manual diabaikan).

### Akun demo

| Username | Password | Peran |
| --- | --- | --- |
| `admin` | `admin123` | admin |
| `user` | `user123` | user |

> Ganti password/username ini sebelum dipakai nyata. Password hanya bisa diubah oleh admin lewat pembuatan akun baru (belum ada endpoint ganti password).

## Testing

```powershell
go test -count=1 ./...
go vet ./...
gofmt -l .
```

Suite `internal/store` mencakup: operasi produk/order/reorder/restore, integritas (unique constraint, optimistic locking, idempotensi lintas restart, retensi audit), migrasi SQLite + impor legacy, bcrypt + upgrade hash lama, sesi persisten/expiry/revoke/CSRF verify, lockout login, dan RBAC granular.

CI (`.github/workflows/ci.yml`) menjalankan gofmt check, `go vet`, `go test`, `go build`, dan cek sintaks seluruh `static/js` pada setiap push/PR ke `main`.

## Struktur

```
cmd/server/main.go        entrypoint HTTP server (port dari env PORT, default 8080)
internal/store/           lapisan data SQLite
  db.go                   migrasi (v1 init, v2 version/idempotency/activity, v3 sesi/RBAC/lockout, v4 jobs, v5 lokasi, v6 supplier/PO/transfer, v7 pelanggan/retur/total, v8 permission v2)
  locations.go, business.go lokasi/transfer, supplier/PO, pelanggan/piutang/retur/LR
  tenants.go             registry multi-tenant (DB per tenant)
  queries.go              helper kueri bersama
  password.go             bcrypt + verifikasi/upgrade hash lama
  sessions.go             sesi persisten + CSRF token
  login_guard.go          rate-limit + lockout login
  rbac.go                 peran & permission granular
  products.go, orders.go, users.go, reorder.go, restore.go
internal/httpapi/         handler HTTP (auth, produk, order, user, role, restore, laporan)
static/js/                frontend ES modules (api.js = HTTP client + CSRF)
index.html                shell aplikasi
data.json                 seed awal (impor sekali ke data.db)
data.db                   database SQLite (runtime, tidak di-commit)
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
| GET/POST | `/api/tenants` | `tenant.manage` | daftar (paginasi `limit`/`offset`) / buat tenant (header `X-Tenant-Id`) |
| PATCH/DELETE | `/api/tenants/{slug}` | `tenant.manage` | ubah plan/status/accent/kuota / hapus tenant (default ditolak) |
| GET | `/api/workspace` | login | info tenant, kuota, limit, izin |
| GET | `/api/backup` | `backup.export` | unduh backup JSON |
| POST | `/api/restore` | `backup.restore` | restore dari backup (confirm: true) |
| GET/POST | `/api/jobs` | `report.read` | daftar job async / enqueue (`report.daily`, stock.low, `report.recap`) |
| GET | /healthz / /readyz / /metrics | publik | liveness / kesiapan DB / metrik Prometheus |
| GET/POST | `/api/users` | `user.read` / `user.write` | daftar / tambah |
| DELETE | `/api/users/{username}` | `user.delete` | hapus + cabut sesi |
| GET/POST | `/api/roles`, PUT/DELETE `/api/roles/{name}` | `role.manage` | kelola peran & izin |
| GET/DELETE | `/api/activity` | `activity.read` / `activity.purge` | audit trail / bersihkan |

Semua endpoint mutasi (POST/PUT/PATCH/DELETE) selain `/api/login` wajib header `X-CSRF-Token`. Kesalahan umum: `401` belum login, `403` tanpa izin/CSRF, `404` tidak ditemukan, `409` konflik versi/idempotency, `429` terkunci login.

## Docker

```powershell
docker build -t batikara .
docker run -p 8080:8080 -v batikara-data:/app batikara
# atau:
docker compose up --build
```

Image distroless multi-stage; data (SQLite) di volume `/app`. Healthcheck memakai mode `-healthcheck` bawaan binary (cek `/healthz`).

## Operasional

- **Worker/jobs**: antrean persisten di tabel `jobs` diproses goroutine worker (poll per `APP_WORKER_POLL`); retry maks 3× lalu `failed`. Job yang tertinggal saat crash di-requeue otomatis saat worker start.
- **API berversi**: semua rute juga tersedia di bawah `/api/v1/...` (mis. `/api/v1/api/products`); rute lama tanpa prefix tetap berfungsi.
- **Health**: `/healthz` = proses hidup; `/readyz` = DB bisa diakses (untuk readiness probe).
- **Metrics**: `/metrics` format Prometheus prefix `batikara_*` (total request, error 5xx, in-flight, per-route dengan label `{id}` ternormalisasi).

## Catatan keamanan

- Repo dan contoh ini ditujukan untuk pengembangan lokal: login demo, cookie tanpa `Secure` (HTTP), tanpa rate-limit jaringan/proxy. Untuk produksi tambahkan HTTPS, ganti kredensial demo, dan letakkan di belakang reverse proxy.
- Backup JSON berisi hash password pengguna — simpan dengan aman.
