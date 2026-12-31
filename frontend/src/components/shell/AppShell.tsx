import { useEffect, useMemo, useState, type ReactNode } from 'react';
import styles from './AppShell.module.css';
import { ACCENTS, ACCENT_LABELS, useTheme } from './ThemeProvider';
import type { Product, Profile, Workspace } from '../../lib/types';
import { formatNumber, initials, statusOf } from '../../lib/format';
import { VIEW_TITLES, type ViewKey } from '../../lib/router';
import { CommandPalette, type PaletteAction } from './CommandPalette';
import { Modal, TactileButton } from '../motion';

type AppShellProps = {
  user: Profile | null;
  workspace: Workspace | null;
  products?: Product[];
  onLogout: () => void;
  view: ViewKey;
  onNavigate: (view: ViewKey) => void;
  onOpenProductFocus?: (id: number, action: 'detail' | 'edit' | 'stock') => void;
  onQuickAdd?: () => void;
  onOpenImport?: () => void;
  onExportCatalog?: () => void;
  onExportOrders?: () => void;
  onOpenReorder?: () => void;
  onOpenBackup?: () => void;
  onOpenRestore?: () => void;
  onRefresh?: () => void;
  onOpenOrder?: () => void;
  pendingOrders?: number;
  children: ReactNode;
};

const NAV_ITEMS = [
  { key: 'overview', label: 'Ringkasan' },
  { key: 'products', label: 'Produk' },
  { key: 'orders', label: 'Pesanan' },
  { key: 'users', label: 'Pengguna', adminOnly: true },
  { key: 'activity', label: 'Aktivitas' },
  { key: 'locations', label: 'Lokasi' },
  { key: 'purchases', label: 'Pembelian' },
  { key: 'customers', label: 'Pelanggan' },
  { key: 'reports', label: 'Laporan' },
  { key: 'settings', label: 'Pengaturan' },
] as const;

const VIEW_EYEBROW: Record<ViewKey, string> = {
  overview: 'Ruang kerja',
  products: 'Inventaris',
  orders: 'Penjualan',
  users: 'Akses',
  activity: 'Jejak audit',
  locations: 'Inventaris',
  purchases: 'Pengadaan',
  customers: 'Penjualan',
  reports: 'Keuangan',
  settings: 'Preferensi',
};

const SIDEBAR_KEY = 'kb-sidebar';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

export function AppShell({
  user,
  workspace,
  products = [],
  onLogout,
  view,
  onNavigate,
  onOpenProductFocus,
  onQuickAdd,
  onOpenImport,
  onExportCatalog,
  onExportOrders,
  onOpenReorder,
  onOpenBackup,
  onOpenRestore,
  onRefresh,
  onOpenOrder,
  pendingOrders = 0,
  children,
}: AppShellProps) {
  const { resolved, toggleTheme, accent, setAccent } = useTheme();
  const isAdmin = user?.role === 'admin';

  const [collapsed, setCollapsed] = useState<boolean>(() => readCollapsed());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);

  const health = useMemo(() => {
    const list = products;
    const total = list.length;
    let ok = 0;
    let low = 0;
    let out = 0;
    for (const p of list) {
      const k = statusOf(p).key;
      if (k === 'ok') ok++;
      else if (k === 'low') low++;
      else out++;
    }
    const need = low + out;
    const pct = total ? Math.round((ok / total) * 100) : 0;
    return { total, ok, low, out, need, pct };
  }, [products]);

  const lowProducts = useMemo(
    () => products.filter((p) => statusOf(p).key !== 'ok'),
    [products],
  );

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open');
    } catch {
      /* abaikan */
    }
  }, [collapsed]);

  useEffect(() => {
    document.title = `${VIEW_TITLES[view]} · Katalog Batik`;
  }, [view]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (typing) return;
      if (event.key === 'Escape' && mobileOpen) setMobileOpen(false);
      if (event.key === '?') setShortcutsOpen(true);
      if (event.key.toLowerCase() === 'g') {
        const handler = (ev: KeyboardEvent) => {
          window.removeEventListener('keydown', handler);
          if (ev.key.toLowerCase() === 'b') onNavigate('reports');
          gaGuard.current = false;
        };
        gaGuard.current = true;
        window.addEventListener('keydown', handler);
        setTimeout(() => {
          window.removeEventListener('keydown', handler);
          gaGuard.current = false;
        }, 800);
      }
    };
    const gaGuard = { current: false };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onNavigate]);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 960) setMobileOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const paletteActions: PaletteAction[] = useMemo(() => {
    const list: PaletteAction[] = [];
    const pages: { id: ViewKey; label: string; sub: string; icon: PaletteAction['icon']; keywords: string; admin?: boolean }[] = [
      { id: 'overview', label: 'Ringkasan', sub: 'KPI, nilai stok, dan prioritas restok', icon: 'home', keywords: 'dashboard beranda overview' },
      { id: 'products', label: 'Produk', sub: 'Katalog, filter, stok, dan harga', icon: 'box', keywords: 'katalog inventaris barang' },
      { id: 'orders', label: 'Pesanan', sub: 'Pesanan pelanggan dan status pembayaran', icon: 'box', keywords: 'order penjualan checkout pelanggan' },
      { id: 'users', label: 'Pengguna', sub: 'Kelola akun dan peran', icon: 'users', keywords: 'user akun admin', admin: true },
      { id: 'activity', label: 'Aktivitas', sub: 'Jejak audit aksi terbaru', icon: 'activity', keywords: 'log audit riwayat' },
      { id: 'settings', label: 'Pengaturan', sub: 'Profil, tema, dan preferensi lokal', icon: 'settings', keywords: 'setting preferensi tema profil' },
    ];
    for (const p of pages) {
      if (p.admin && !isAdmin) continue;
      list.push({
        id: `page-${p.id}`,
        group: 'Halaman',
        label: p.label,
        sub: p.sub,
        keywords: p.keywords,
        hint: 'Halaman',
        icon: p.icon,
        run: () => onNavigate(p.id),
      });
    }
    if (onOpenOrder) {
      list.push({ id: 'act-order', group: 'Aksi', label: 'Pesanan baru', sub: 'Buat pesanan dari katalog yang tersedia', keywords: 'order checkout penjualan buat pesanan', hint: 'Aksi', icon: 'plus', run: onOpenOrder });
    }
    if (isAdmin && onQuickAdd) {
      list.push({ id: 'act-new', group: 'Aksi', label: 'Tambah produk baru', sub: 'Buka formulir produk baru', keywords: 'new buat tambah produk', hint: 'Aksi', icon: 'plus', run: onQuickAdd });
    }
    if (isAdmin && onOpenImport) {
      list.push({ id: 'act-import', group: 'Aksi', label: 'Impor produk dari CSV', sub: 'Unggah banyak produk sekaligus', keywords: 'import csv unggah upload', hint: 'Aksi', icon: 'upload', run: onOpenImport });
    }
    if (onExportCatalog) {
      list.push({ id: 'act-export', group: 'Aksi', label: 'Ekspor katalog ke CSV', sub: 'Unduh semua produk sebagai file CSV', keywords: 'export csv unduh download', hint: 'Aksi', icon: 'download', run: onExportCatalog });
    }
    if (onExportOrders) {
      list.push({ id: 'act-export-orders', group: 'Aksi', label: 'Ekspor pesanan ke CSV', sub: 'Unduh daftar pesanan sesuai filter yang tampil', keywords: 'export csv pesanan order unduh download', hint: 'Aksi', icon: 'download', run: onExportOrders });
    }
    if (onOpenReorder) {
      list.push({ id: 'act-reorder', group: 'Aksi', label: 'Rencana pembelian ulang', sub: 'Saran restok produk menipis dan habis beserta estimasi biaya', keywords: 'reorder restok saran pembelian pengadaan beli', hint: 'G B', icon: 'layers', run: onOpenReorder });
    }
    if (isAdmin && onOpenBackup) {
      list.push({ id: 'act-backup', group: 'Aksi', label: 'Backup JSON', sub: 'Unduh salinan lengkap data katalog', keywords: 'backup cadangan unduh download json', hint: 'Aksi', icon: 'shield', run: onOpenBackup });
    }
    if (isAdmin && onOpenRestore) {
      list.push({ id: 'act-restore', group: 'Aksi', label: 'Pulihkan backup JSON', sub: 'Timpa seluruh data dari file backup (admin)', keywords: 'restore pulihkan backup cadangan json timpa', hint: 'Aksi', icon: 'shield', run: onOpenRestore });
    }
    if (onRefresh) {
      list.push({ id: 'act-refresh', group: 'Aksi', label: 'Muat ulang data', sub: 'Ambil data produk dan stok terbaru dari server', keywords: 'refresh reload muat ulang sinkron', hint: 'Aksi', icon: 'refresh', run: onRefresh });
    }
    list.push({ id: 'act-theme', group: 'Aksi', label: 'Ganti tema tampilan', sub: 'Beralih antara tema terang dan gelap', keywords: 'theme tema gelap terang dark light', hint: 'Aksi', icon: 'moon', run: toggleTheme });
    list.push({ id: 'act-shortcuts', group: 'Aksi', label: 'Pintasan keyboard', sub: 'Lihat semua pintasan yang tersedia', keywords: 'shortcut keyboard bantuan help', hint: '?', icon: 'info', run: () => setShortcutsOpen(true) });
    list.push({ id: 'act-logout', group: 'Aksi', label: 'Keluar dari akun', sub: 'Akhiri sesi di browser ini', keywords: 'logout keluar sign out', hint: 'Aksi', icon: 'arrowRight', run: onLogout });
    return list;
  }, [isAdmin, onNavigate, onOpenOrder, onQuickAdd, onOpenImport, onExportCatalog, onExportOrders, onOpenReorder, onOpenBackup, onOpenRestore, onRefresh, toggleTheme, onLogout]);

  const shellClass = [styles.shell, collapsed ? styles.shellCollapsed : ''].filter(Boolean).join(' ');
  const sidebarClass = [styles.sidebar, mobileOpen ? styles.sidebarOpen : ''].filter(Boolean).join(' ');

  return (
    <div className={shellClass}>
      <aside className={sidebarClass} aria-label="Navigasi utama" aria-hidden={collapsed && !mobileOpen ? undefined : undefined}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="1.7">
              <ellipse cx="12" cy="7.2" rx="3.6" ry="4.8" />
              <ellipse cx="12" cy="16.8" rx="3.6" ry="4.8" />
              <ellipse cx="7.2" cy="12" rx="4.8" ry="3.6" />
              <ellipse cx="16.8" cy="12" rx="4.8" ry="3.6" />
              <circle cx="12" cy="12" r="1.4" fill="#ffffff" stroke="none" />
            </svg>
          </span>
          <span className={styles.brandName}>Katalog Batik</span>
          <button type="button" className={styles.iconBtn} onClick={() => setMobileOpen(false)} aria-label="Tutup navigasi" title="Tutup navigasi">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Buka navigasi' : 'Ciutkan navigasi'}
            title={collapsed ? 'Buka navigasi' : 'Ciutkan navigasi'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
        </div>

        <div className={styles.wsCard}>
          <p className={styles.eyebrow}>Workspace</p>
          <p className={styles.wsName}>{workspace?.name || 'Memuat…'}</p>
          <p className={styles.wsMeta}>
            {[workspace?.slug, workspace?.plan, workspace?.status].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>

        <div className={styles.health}>
          <div className={styles.healthTop}>
            <span>Kesehatan stok</span>
            <strong>{health.total ? `${health.pct}%` : '—'}</strong>
          </div>
          <div className={styles.progress} aria-hidden="true">
            <span
              className={[styles.progressFill, health.need > 0 && health.pct < 50 && health.pct > 0 ? styles.fillLow : health.pct === 0 && health.total > 0 ? styles.fillOut : ''].filter(Boolean).join(' ')}
              style={{ width: health.total ? `${health.pct}%` : '0%' }}
            />
          </div>
          <p className={styles.healthLabel}>
            {health.total
              ? health.need === 0
                ? `${health.ok} dari ${health.total} produk aman stok.`
                : `${health.ok} dari ${health.total} produk aman stok · ${health.need} perlu restok.`
              : 'Belum ada produk di katalog.'}
          </p>
        </div>

        <p className={styles.sideLabel}>Ruang kerja</p>
        <nav className={styles.nav}>
          {NAV_ITEMS.map((item) => {
            const adminOnly = 'adminOnly' in item && item.adminOnly;
            if (adminOnly && !isAdmin) return null;
            const active = item.key === view;
            const badge =
              item.key === 'orders' && pendingOrders > 0
                ? pendingOrders
                : item.key === 'products'
                  ? health.total
                  : item.key === 'overview' && health.need > 0
                    ? health.need
                    : 0;
            return (
              <button
                key={item.key}
                type="button"
                className={[styles.navItem, active ? styles.navActive : ''].filter(Boolean).join(' ')}
                aria-current={active ? 'page' : undefined}
                data-view={item.key}
                title={item.label}
                onClick={() => { onNavigate(item.key); setMobileOpen(false); }}
              >
                <span>{item.label}</span>
                {badge > 0 ? <span className={styles.navBadge}>{badge}</span> : null}
              </button>
            );
          })}
        </nav>

        <div className={styles.themeBox}>
          <p className={styles.sideLabel}>Tema & aksen</p>
          <div className={styles.themeRow}>
            <button type="button" className={styles.themeToggle} onClick={toggleTheme} aria-pressed={resolved === 'dark'}>
              {resolved === 'dark' ? 'Terang' : 'Gelap'}
            </button>
            <div className={styles.accentRow} role="radiogroup" aria-label="Preset aksen">
              {ACCENTS.map((a) => (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={accent === a}
                  aria-label={ACCENT_LABELS[a]}
                  title={ACCENT_LABELS[a]}
                  className={[styles.accentDot, accent === a ? styles.accentActive : ''].filter(Boolean).join(' ')}
                  data-accent-dot={a}
                  onClick={() => setAccent(a)}
                />
              ))}
            </div>
          </div>
        </div>

        <div className={styles.foot}>
          <div className={styles.userChip}>
            <span className={styles.avatar} aria-hidden="true">{initials(user?.name || user?.username)}</span>
            <span className={styles.userLines}>
              <span className={styles.userName}>{user?.name || '—'}</span>
              <span className={styles.userRole}>{user?.role === 'admin' ? 'Administrator' : 'Pengguna'}</span>
            </span>
          </div>
          <button type="button" className={styles.logoutBtn} onClick={onLogout} aria-label="Keluar dari akun" title="Keluar">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 17l5-5-5-5" /><path d="M15 12H3" /><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
            </svg>
          </button>
        </div>
      </aside>

      {mobileOpen ? (
        <button type="button" aria-label="Tutup navigasi" className={styles.scrim} onClick={() => setMobileOpen(false)} />
      ) : null}

      <div className={styles.frame}>
        <header className={styles.topbar}>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="Buka navigasi"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <div className={styles.topbarTitle}>
            <span className={styles.topEyebrow}>{VIEW_EYEBROW[view]}</span>
            <strong className={styles.topTitle}>{VIEW_TITLES[view]}</strong>
          </div>
          <div className={styles.topActions}>
            <button type="button" className={styles.searchTrigger} onClick={() => setPaletteOpen(true)} aria-haspopup="dialog">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
              <span className={styles.searchTriggerText}>Cari produk atau aksi…</span>
              <kbd className={styles.kbd}>Ctrl K</kbd>
            </button>
            <button type="button" className={styles.iconBtn} aria-label="Notifikasi stok" title="Notifikasi stok" onClick={() => setBellOpen(true)}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
              {health.need > 0 ? <span className={styles.bellBadge}>{health.need > 99 ? '99+' : health.need}</span> : null}
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={toggleTheme}
              aria-pressed={resolved === 'dark'}
              aria-label={resolved === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
              title={resolved === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
            >
              {resolved === 'dark' ? (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" /></svg>
              )}
            </button>
            <button type="button" className={styles.shortcutsBtn} onClick={() => setShortcutsOpen(true)} title="Pintasan keyboard" aria-label="Pintasan keyboard">?</button>
          </div>
        </header>
        <main className={styles.main} id="mainContent" tabIndex={-1}>
          {children}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        actions={paletteActions}
        products={products}
        onOpenProduct={(id) => onOpenProductFocus?.(id, 'detail')}
      />

      <Modal
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        title="Pintasan keyboard"
        description="Pintasan yang tersedia di ruang kerja."
        footer={<TactileButton type="button" variant="outline" onClick={() => setShortcutsOpen(false)}>Tutup</TactileButton>}
      >
        <dl className={styles.shortcutList}>
          <div><dt><kbd className={styles.kbd}>Ctrl</kbd> + <kbd className={styles.kbd}>K</kbd></dt><dd>Buka pencarian produk dan aksi</dd></div>
          <div><dt><kbd className={styles.kbd}>↑</kbd> <kbd className={styles.kbd}>↓</kbd></dt><dd>Navigasi hasil pencarian</dd></div>
          <div><dt><kbd className={styles.kbd}>Enter</kbd></dt><dd>Pilih hasil pencarian</dd></div>
          <div><dt><kbd className={styles.kbd}>Esc</kbd></dt><dd>Tutup dialog / navigasi mobile</dd></div>
          <div><dt><kbd className={styles.kbd}>G</kbd> lalu <kbd className={styles.kbd}>B</kbd></dt><dd>Ke Laporan (urutan G→B)</dd></div>
          <div><dt><kbd className={styles.kbd}>?</kbd></dt><dd>Tampilkan daftar pintasan ini</dd></div>
        </dl>
      </Modal>

      <Modal
        open={bellOpen}
        onOpenChange={setBellOpen}
        title="Notifikasi stok"
        description={health.need > 0 ? `${formatNumber(health.need)} produk perlu perhatian restok.` : 'Semua stok di atas batas minimum.'}
        footer={<TactileButton type="button" variant="outline" onClick={() => { setBellOpen(false); onNavigate('overview'); }}>Buka Ringkasan</TactileButton>}
      >
        {lowProducts.length === 0 ? (
          <p className={styles.bellEmpty}>Tidak ada produk menipis atau habis saat ini.</p>
        ) : (
          <ul className={styles.bellList}>
            {lowProducts.slice(0, 12).map((p) => {
              const st = statusOf(p);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={styles.bellItem}
                    onClick={() => { setBellOpen(false); onOpenProductFocus?.(p.id, 'detail'); }}
                  >
                    <span className={styles.bellName}>{p.name}</span>
                    <span className={styles.bellMeta}>{p.sku || '—'} · stok {formatNumber(p.stock)} / min {formatNumber(p.min_stock)} · {st.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>
    </div>
  );
}
