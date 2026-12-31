import styles from './AppShell.module.css';
import { ACCENTS, ACCENT_LABELS, useTheme } from './ThemeProvider';
import type { Profile, Workspace } from '../../lib/types';
import { initials } from '../../lib/format';
import type { ReactNode } from 'react';

type AppShellProps = {
  user: Profile | null;
  workspace: Workspace | null;
  onLogout: () => void;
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

export function AppShell({ user, workspace, onLogout, children }: AppShellProps) {
  const { resolved, toggleTheme, accent, setAccent } = useTheme();
  const isAdmin = user?.role === 'admin';

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar} aria-label="Navigasi utama">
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
        </div>

        <div className={styles.wsCard}>
          <p className={styles.eyebrow}>Workspace</p>
          <p className={styles.wsName}>{workspace?.name || 'Memuat…'}</p>
          <p className={styles.wsMeta}>
            {[workspace?.slug, workspace?.plan, workspace?.status].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>

        <p className={styles.sideLabel}>Ruang kerja</p>
        <nav className={styles.nav}>
          {NAV_ITEMS.map((item) => {
            const adminOnly = 'adminOnly' in item && item.adminOnly;
            if (adminOnly && !isAdmin) return null;
            const active = item.key === 'products';
            return (
              <button
                key={item.key}
                type="button"
                className={[styles.navItem, active ? styles.navActive : ''].filter(Boolean).join(' ')}
                aria-current={active ? 'page' : undefined}
                data-view={item.key}
                disabled={item.key !== 'products'}
                title={item.key !== 'products' ? 'Belum dimigrasi di Tahap 1' : undefined}
              >
                <span>{item.label}</span>
                {item.key !== 'products' ? <span className={styles.soonTag}>Tahap 2</span> : null}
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
              <span className={styles.userRole}>{user?.role || '—'}</span>
            </span>
          </div>
          <button type="button" className={styles.logoutBtn} onClick={onLogout} aria-label="Keluar dari akun" title="Keluar">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 17l5-5-5-5" /><path d="M15 12H3" /><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
            </svg>
          </button>
        </div>
      </aside>

      <div className={styles.frame}>
        <header className={styles.topbar}>
          <div className={styles.topbarTitle}>
            <span className={styles.topEyebrow}>Ruang kerja</span>
            <strong className={styles.topTitle}>Produk</strong>
          </div>
          <div className={styles.topActions}>
            <span className={styles.stageTag}>Frontend v2 · Tahap 1</span>
          </div>
        </header>
        <main className={styles.main} id="mainContent" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
