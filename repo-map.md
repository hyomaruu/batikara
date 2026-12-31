# Peta Repo batikara

Panduan navigasi cepat: di mana mengubah apa. Dua frontend hidup berdampingan — **v2 default** (`frontend/`, React+TS+Vite, di-embed dari `internal/frontendv2/dist`) dan **v1 legacy** (`index.html` + `static/`, vanilla JS tanpa build, aktif dengan build tag `frontendv1` atau otomatis sebagai fallback bila `dist` belum dibangun). Ringkasan fitur/API ada di `README.md`; file ini menjawab “file mana yang disentuh untuk tugas X”.

## Alur request (ringkas)

```
Browser (v1 static/ atau v2 embed)
  -> securityHeaders -> tenantGuard -> csrfGuard -> mux (httpapi.Handler)
  -> handler per domain -> storeFor(r) -> SQLite per tenant
        tenant default : data.db
        tenant lain    : tenants/<slug>/data.db
        registry/kuota : platform.db
Semua /api/* juga terdaftar di /api/v1/api/* (stripAPIPrefix).
```

## Backend Go

| Tugas | File utama |
| --- | --- |
| Entrypoint, sinyal, healthcheck Docker | `cmd/server/main.go` |
| Konfigurasi `APP_*` (viper), timeout, worker | `internal/config/config.go` |
| Routing semua endpoint (`Handler()`, `handleIndex`) | `internal/httpapi/httpapi.go` |
| Header keamanan/CSP, `csrfGuard`, `statusRecorder` | `internal/httpapi/middleware_security.go` |
| Resolusi tenant (`X-Tenant-Id`/subdomain), `storeFor` | `internal/httpapi/middleware_tenant.go` |
| Logger akses + metrik `inFlight` | `internal/httpapi/middleware.go`, `metrics.go` |
| Helper request: prefix, kuota, `requirePermission` | `internal/httpapi/helpers_request.go` |
| Helper respons: `writeJSON`, `writeQuotaExceeded`, profil publik | `internal/httpapi/helpers_response.go` |
| Login/sesi/me, `GET /api/data`, logout | `internal/httpapi/handlers_auth.go` |
| Produk CRUD + stok + user CRUD | `internal/httpapi/handlers_products.go` |
| Order CRUD/status + kueri produk berpaginasi | `internal/httpapi/handlers_orders.go` |
| Bisnis: lokasi, transfer, supplier, PO, pelanggan, piutang, retur, L/R | `internal/httpapi/handlers_business.go` |
| SSE stok `/api/events` | `internal/httpapi/handlers_events.go` |
| Workspace + daftar/patch tenant | `internal/httpapi/handlers_workspace.go`, `handlers_tenants.go` |
| Peran & izin (`/api/roles`) | `internal/httpapi/handlers_roles.go` |
| Laporan reorder, jobs, backup/restore | `internal/httpapi/handlers_reports.go`, `handlers_jobs.go`, `handlers_restore.go` |
| Embed frontend v2 (default; legacy via tag `frontendv1`) | `internal/frontendv2/embed_v2.go`, `embed_legacy.go` |

### Store (`internal/store/`, SQLite pure-Go, `SetMaxOpenConns(1)`, WAL)

| Tugas | File utama |
| --- | --- |
| Buka DB, koneksi, migrasi terapan | `db.go`, `migrations.go` (append v berikutnya — jangan edit yang sudah jalan) |
| Model JSON + validasi input | `models.go`, `business_models.go` |
| Produk & stok (invarian `products.stock` = Σ `product_locations`) | `products.go`, `queries.go` |
| Order + snapshot harga/HPP | `orders.go` |
| Pengguna, sesi/CSRF, login guard, password bcrypt | `users.go`, `sessions.go`, `login_guard.go`, `password.go` |
| RBAC & peran | `rbac.go` |
| Lokasi & transfer | `locations.go` |
| Supplier/PO, pelanggan/piutang/retur, L/R | `business_suppliers_po.go`, `business_customers_returns.go`, `profit_loss.go` |
| Registry tenant, plan/kuota, usage | `platform.go`, `tenants.go` |
| SSE hub stok (`SubscribeStock`/`NotifyStock`) | `events.go` |
| Aktivitas audit, reorder, jobs, backup/restore | `jobs.go`, `reorder.go`, `backup_queries.go`, `restore.go`, `store.go` |

Tes mengikuti domain: `*_test.go` sejajar file sumbernya (mis. `products_test.go`, `orders_test.go`, `security_redteam_test.go` di `internal/httpapi/`).

### Worker

`internal/worker/manager.go` (siklus hidup per tenant) + `worker.go` (poll & eksekusi antrean `jobs` persisten; startup me-requeue job tertinggal).

## Frontend v1 (default, tanpa build)

Entry: `index.html` (shell: login, sidebar, `#mainContent`, dialog global) → `static/js/main.js` → `app.js` (orkestrasi, state bersama, SSE).

| Tugas | File utama |
| --- | --- |
| HTTP client + CSRF + `X-Tenant-Id` + retry 403-csrf | `static/js/api.js` |
| State global & prefs (`kb-prefs`) | `static/js/state.js` |
| Router hash + deep link produk/order | `static/js/router.js`, `app.js` (`applyHashRoute`/`navigate`) |
| Util: format IDR/angka/tanggal, CSV parse, ikon | `static/js/util.js` |
| Tema light/dark + aksen tenant | `static/js/theme.js`, `theme-boot.js` |
| Login form | `static/js/auth.js` |
| SSE stok + highlight baris | `static/js/stock-events.js` |
| Markup per view (disuntik ke `#mainContent`) | `static/js/views/<nama>.js` (10 file) |
| Katalog: filter/sort/paginasi server | `static/js/products.js` (+ `product-render.js`, `product-dialogs.js`, `product-bulk.js`, `product-import.js`, `product-helpers.js`) |
| Ringkasan dashboard | `static/js/overview.js` |
| Pesanan + prefs/draft + ekspor CSV + cetak nota | `static/js/orders.js`, `order-prefs.js`, `orders-export.js` |
| Pengguna | `static/js/users.js` |
| Aktivitas | `static/js/activity.js` |
| Lokasi/transfer, supplier/PO, pelanggan/piutang/retur, L/R | `static/js/business.js` |
| Laporan reorder | `static/js/reorder.js` |
| Pengaturan: profil, password, workspace, tenant, backup/restore | `static/js/settings.js` |
| Shell/topbar/palette, toast, dialog hapus | `static/js/shell.js`, `palette.js`, `toast.js`, `delete-dialog.js` |
| Styling | `static/tokens.css` (token) + `static/css/{layout,components,views,orders,motion}.css` |

Semua panggilan API v1 wajib lewat `static/js/api.js` (CSRF + tenant). CSP melarang inline script di HTML.

## Frontend v2 (default, `frontend/`)

Entry: `frontend/index.html` → `src/main.tsx` → `src/App.tsx` (router hash, loader sesi/workspace/data/orders bersama, lazy-load per view). Dev: `npm run dev` (5173, proxy `/api` → 8080). Build: `npm run build` menulis ke `internal/frontendv2/dist/` (di-ignore git) untuk embed Go.

| Tugas | File utama |
| --- | --- |
| HTTP client + tipe error (`ApiError`) | `src/lib/api.ts` |
| Tipe kontrak API v1 | `src/lib/types.ts` |
| Format & util (IDR, tanggal, CSV, status, motif) | `src/lib/format.ts` |
| Router hash + judul view | `src/lib/router.ts` |
| SSE stok (hook) | `src/lib/stockEvents.ts` |
| Tema + aksen (persist `localStorage`) | `src/components/shell/ThemeProvider.tsx` |
| Toast | `src/components/shell/Toast.tsx` + `src/styles/toast.css` |
| App shell/sidebar/topbar | `src/components/shell/AppShell.tsx` |
| Primitif gerak reusable | `src/components/motion/` (`Drawer`, `Modal`, `SlidingTabs`, `SmoothExpand`, `TactileButton`, `StockFlash`, `WarmSkeleton`, `motionPresets.ts`) |
| Login | `src/pages/LoginPage.tsx` |
| Katalog Produk (SSE flash, Drawer edit, Modal hapus) | `src/features/products/ProductsPage.tsx` |
| Ringkasan | `src/features/overview/OverviewPage.tsx` |
| Pesanan (draft, idempotensi, detail, cetak) | `src/features/orders/OrdersPage.tsx` |
| Pengguna & peran | `src/features/users/UsersPage.tsx` |
| Aktivitas | `src/features/activity/ActivityPage.tsx` |
| Lokasi & transfer | `src/features/business/LocationsPage.tsx` |
| Supplier & PO | `src/features/business/PurchasesPage.tsx` |
| Pelanggan/piutang/retur | `src/features/business/CustomersPage.tsx` |
| Laporan L/R + rencana restok | `src/features/reports/ReportsPage.tsx` |
| Pengaturan/workspace/tenant/backup | `src/features/settings/SettingsPage.tsx` |
| Token desain + motif swatch | `src/styles/tokens.css` (port `static/tokens.css`), `src/styles/motifs.css` |
| Boot tema pra-render (eksternal, aman CSP) | `frontend/public/theme-boot.js` |

Guardrail gerak/desain v2: semua warna dari `tokens.css`; tanpa gradasi dekoratif/glassmorphism/shadow tebal/hover-lift/spring membal; preset di `motionPresets.ts` (enter ≤220ms, exit lebih cepat, GPU-only, `MotionConfig reducedMotion="user"`); angka selalu `tabular-nums`.

## Data & runtime (tidak di-commit)

| Path | Isi |
| --- | --- |
| `data.db` (+ `-wal`/`-shm`) | DB tenant `default` (dan sumber seed awal) |
| `tenants/<slug>/data.db` | DB per tenant non-default |
| `platform.db` | Registry tenant: slug, plan, status, accent, kuota |
| `data.json` | Seed impor sekali saat DB pertama; setelah itu tidak dipakai |
| `server.exe`, `frontend/node_modules/`, `internal/frontendv2/dist/*` (kecuali `.gitkeep`) | Artefak build (di-ignore) |

## CI/CD & build

| Berkas | Isi |
| --- | --- |
| `.github/workflows/ci.yml` | Job: `golangci-lint`; `Go & JS check` (gofmt, vet, `go test -race`, build, sintaks `static/js`+`views/`); `Frontend v2 build` (`npm ci`, build Vite, build default + tag lama/legacy); `Docker build` |
| `Dockerfile` | Multi-stage: node build frontend v2 → Go build default (embed v2) → distroless; salinan `index.html`/`static/` v1 tetap disertakan sebagai fallback disk |
| `docker-compose.yml` | Jalankan image + volume data |

## Perintah verifikasi

```powershell
go test -count=1 ./...; go vet ./...; go build ./...
Get-ChildItem static/js/*.js,static/js/views/*.js | ForEach-Object { node --check $_.FullName }
pushd frontend; npm run typecheck; npm run build; popd
go build -o server.exe ./cmd/server            # default: embed v2
go build -tags frontendv1 -o server.exe ./cmd/server  # legacy v1
```
