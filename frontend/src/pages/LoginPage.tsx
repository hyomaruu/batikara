import { useEffect, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { api, ApiError } from '../lib/api';
import type { Profile } from '../lib/types';
import { TactileButton } from '../components/motion';
import { EASE_OUT_EXPO } from '../components/motion/motionPresets';
import styles from './LoginPage.module.css';

type LoginPageProps = {
  onLogin: (user: Profile) => void | Promise<void>;
};

const DEMO = [
  { username: 'admin', password: 'admin123', label: 'Administrator', role: 'admin' },
  { username: 'user', password: 'user123', label: 'Pengguna Demo', role: 'user' },
] as const;

export function LoginPage({ onLogin }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (userRef.current?.value ? passRef.current : userRef.current)?.focus();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const u = username.trim();
    if (!u || !password) {
      setError('Username dan password wajib diisi.');
      (u ? passRef.current : userRef.current)?.focus();
      return;
    }
    setError('');
    setBusy(true);
    try {
      const user = await api<Profile>('/api/login', { method: 'POST', body: { username: u, password }, auth: false });
      await onLogin(user);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Gagal masuk. Coba lagi.';
      setError(message);
      setShakeKey((k) => k + 1);
      setPassword('');
      requestAnimationFrame(() => passRef.current?.focus());
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError('');
    requestAnimationFrame(() => passRef.current?.focus());
  };

  return (
    <div className={styles.screen}>
      <section className={styles.art} aria-hidden="true">
        <div className={styles.artInner}>
          <div className={styles.brand}>
            <span className={styles.brandMark}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="1.7">
                <ellipse cx="12" cy="7.2" rx="3.6" ry="4.8" />
                <ellipse cx="12" cy="16.8" rx="3.6" ry="4.8" />
                <ellipse cx="7.2" cy="12" rx="4.8" ry="3.6" />
                <ellipse cx="16.8" cy="12" rx="4.8" ry="3.6" />
                <circle cx="12" cy="12" r="1.4" fill="#ffffff" stroke="none" />
              </svg>
            </span>
            <span className={styles.brandName}>Katalog Batik</span>
          </div>
          <div>
            <p className={styles.eyebrowHero}>Ruang kerja inventaris</p>
            <h1 className={styles.hero}>Kelola wastra,<br />jaga stok.</h1>
            <p className={styles.heroSub}>Satu meja kerja untuk katalog, stok, harga, dan riwayat pergerakan produk batik Nusantara.</p>
          </div>
          <div className={styles.swatches}>
            <span className={[styles.ls, styles.lsA].join(' ')} />
            <span className={[styles.ls, styles.lsB].join(' ')} />
            <span className={[styles.ls, styles.lsC].join(' ')} />
            <span className={[styles.ls, styles.lsD].join(' ')} />
          </div>
        </div>
      </section>

      <section className={styles.panel}>
        <motion.div
          key={shakeKey}
          className={styles.card}
          initial={shakeKey > 0 ? { x: 0 } : undefined}
          animate={shakeKey > 0 ? { x: [0, -6, 5, -3, 0] } : undefined}
          transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
        >
          <p className={styles.eyebrow}>Masuk ke ruang kerja</p>
          <h2 className={styles.title}>Selamat datang kembali</h2>
          <p className={styles.sub}>Gunakan akun demo di bawah untuk mencoba peran admin atau pengguna.</p>

          <form id="loginForm" noValidate onSubmit={submit}>
            <div className={styles.field}>
              <label htmlFor="username">Username</label>
              <input
                ref={userRef}
                id="username"
                name="username"
                autoComplete="username"
                placeholder="mis. admin"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={busy}
              />
            </div>
            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor="password">Password</label>
                <button
                  type="button"
                  className={styles.textBtn}
                  aria-controls="password"
                  aria-pressed={showPass}
                  onClick={() => setShowPass((s) => !s)}
                >
                  {showPass ? 'Sembunyikan' : 'Tampilkan'}
                </button>
              </div>
              <input
                ref={passRef}
                id="password"
                name="password"
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
            </div>
            {error ? (
              <div id="loginError" className={styles.alert} role="alert">{error}</div>
            ) : (
              <div id="loginError" className={styles.alertHidden} role="alert" aria-live="polite" />
            )}
            <TactileButton id="loginSubmit" type="submit" size="lg" block loading={busy}>
              Masuk
            </TactileButton>
          </form>

          <div className={styles.demoBox}>
            <p>Akun demo — klik untuk mengisi</p>
            {DEMO.map((d) => (
              <button
                key={d.username}
                type="button"
                className={styles.demoAccount}
                data-demo-user={d.username}
                data-demo-pass={d.password}
                onClick={() => fillDemo(d.username, d.password)}
                disabled={busy}
              >
                <span>
                  <strong>{d.label}</strong>
                  <code>{d.username} / {d.password}</code>
                </span>
                <span className={styles.tag}>{d.role}</span>
              </button>
            ))}
          </div>
        </motion.div>
      </section>
    </div>
  );
}
