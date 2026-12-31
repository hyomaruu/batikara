import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { api } from './lib/api';
import type { Profile, Workspace } from './lib/types';
import { ThemeProvider } from './components/shell/ThemeProvider';
import { AppShell } from './components/shell/AppShell';
import { LoginPage } from './pages/LoginPage';
import { ProductsPage } from './features/products/ProductsPage';
import './styles/tokens.css';
import './styles/motifs.css';

function RootApp() {
  const [user, setUser] = useState<Profile | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [booted, setBooted] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const me = await api<Profile>('/api/me', { auth: false });
      setUser(me);
      try {
        const ws = await api<Workspace>('/api/workspace');
        setWorkspace(ws);
        if (ws?.accent) {
          const accent = String(ws.accent).toLowerCase();
          if (accent && accent !== 'sogan') document.documentElement.dataset.accent = accent;
          else document.documentElement.removeAttribute('data-accent');
        }
      } catch {
        setWorkspace(null);
      }
    } catch {
      setUser(null);
      setWorkspace(null);
    } finally {
      setBooted(true);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setWorkspace(null);
    };
    window.addEventListener('kb:unauthorized', onUnauthorized);
    return () => window.removeEventListener('kb:unauthorized', onUnauthorized);
  }, []);

  const onLogin = useCallback(async (profile: Profile) => {
    setUser(profile);
    try {
      const ws = await api<Workspace>('/api/workspace');
      setWorkspace(ws);
    } catch {
      setWorkspace(null);
    }
  }, []);

  const onLogout = useCallback(async () => {
    try {
      await api('/api/logout', { method: 'POST', auth: false });
    } catch {
      /* sesi sudah berakhir; UI tetap reset */
    }
    setUser(null);
    setWorkspace(null);
  }, []);

  if (!booted) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: 'var(--ink-3)', fontSize: 13 }}>
        Memuat ruang kerja…
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={onLogin} />;
  }

  const permissions = workspace?.permissions ?? [];
  const canWrite = permissions.length === 0 || permissions.includes('product.write');
  const canDelete = permissions.length === 0 || permissions.includes('product.delete');

  return (
    <AppShell user={user} workspace={workspace} onLogout={onLogout}>
      <ProductsPage canWrite={canWrite} canDelete={canDelete} />
    </AppShell>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <RootApp />
      </ThemeProvider>
    </MotionConfig>
  );
}
