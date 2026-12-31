import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { api } from './lib/api';
import type { AppData, Movement, Order, Profile, Workspace } from './lib/types';
import { buildHash, parseHash, VIEW_KEYS, type ViewKey } from './lib/router';
import { ThemeProvider } from './components/shell/ThemeProvider';
import { ToastProvider } from './components/shell/Toast';
import { AppShell } from './components/shell/AppShell';
import { LoginPage } from './pages/LoginPage';
import { WarmSkeleton } from './components/motion';
import './styles/tokens.css';
import './styles/motifs.css';
import './styles/toast.css';

// Code-split per view: chunk view dimuat saat pertama kali dibuka.
const ProductsPage = lazy(() => import('./features/products/ProductsPage').then((m) => ({ default: m.ProductsPage })));
const OverviewPage = lazy(() => import('./features/overview/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const OrdersPage = lazy(() => import('./features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const UsersPage = lazy(() => import('./features/users/UsersPage').then((m) => ({ default: m.UsersPage })));
const ActivityPage = lazy(() => import('./features/activity/ActivityPage').then((m) => ({ default: m.ActivityPage })));
const LocationsPage = lazy(() => import('./features/business/LocationsPage').then((m) => ({ default: m.LocationsPage })));
const PurchasesPage = lazy(() => import('./features/business/PurchasesPage').then((m) => ({ default: m.PurchasesPage })));
const CustomersPage = lazy(() => import('./features/business/CustomersPage').then((m) => ({ default: m.CustomersPage })));
const ReportsPage = lazy(() => import('./features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function RootApp() {
  const [user, setUser] = useState<Profile | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [booted, setBooted] = useState(false);
  const [data, setData] = useState<AppData>({ products: [], movements: [] });
  const [orders, setOrders] = useState<Order[]>([]);
  const [view, setView] = useState<ViewKey>(() => parseHash(window.location.hash).view);
  const [routeKey, setRouteKey] = useState(0);

  const loadWorkspace = useCallback(async () => {
    try {
      const ws = await api<Workspace>('/api/workspace');
      setWorkspace(ws);
      if (ws?.accent) {
        const accent = String(ws.accent).toLowerCase();
        if (accent && accent !== 'sogan') document.documentElement.dataset.accent = accent;
        else document.documentElement.removeAttribute('data-accent');
      }
      return ws;
    } catch {
      setWorkspace(null);
      return null;
    }
  }, []);

  const loadData = useCallback(async () => {
    try {
      const res = await api<AppData>('/api/data');
      setData({
        products: Array.isArray(res?.products) ? res.products : [],
        movements: Array.isArray(res?.movements) ? res.movements : [],
      });
    } catch {
      setData({ products: [], movements: [] });
    }
  }, []);

  const loadOrdersShared = useCallback(async () => {
    try {
      const res = await api<{ orders: Order[] } >('/api/orders');
      setOrders(Array.isArray(res?.orders) ? res.orders : []);
    } catch {
      /* biarkan daftar kosong; halaman Pesanan menampilkan error sendiri */
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadData(), loadOrdersShared()]);
  }, [loadData, loadOrdersShared]);

  const loadSession = useCallback(async () => {
    try {
      const me = await api<Profile>('/api/me', { auth: false });
      setUser(me);
      await loadWorkspace();
      await refreshAll();
    } catch {
      setUser(null);
      setWorkspace(null);
      setData({ products: [], movements: [] });
      setOrders([]);
    } finally {
      setBooted(true);
    }
  }, [loadWorkspace, refreshAll]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setWorkspace(null);
      setData({ products: [], movements: [] });
      setOrders([]);
    };
    window.addEventListener('kb:unauthorized', onUnauthorized);
    return () => window.removeEventListener('kb:unauthorized', onUnauthorized);
  }, []);

  const navigate = useCallback((next: ViewKey) => {
    setView(next);
    setRouteKey((k) => k + 1);
    const hash = buildHash(next);
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const { view: next } = parseHash(window.location.hash);
      setView(next);
      setRouteKey((k) => k + 1);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const onLogin = useCallback(async (profile: Profile) => {
    setUser(profile);
    await loadWorkspace();
    await refreshAll();
  }, [loadWorkspace, refreshAll]);

  const onLogout = useCallback(async () => {
    try {
      await api('/api/logout', { method: 'POST', auth: false });
    } catch {
      /* sesi sudah berakhir; UI tetap reset */
    }
    setUser(null);
    setWorkspace(null);
    setData({ products: [], movements: [] });
    setOrders([]);
  }, []);

  const onTenantSwitched = useCallback(async () => {
    await loadWorkspace();
    await refreshAll();
    setRouteKey((k) => k + 1);
  }, [loadWorkspace, refreshAll]);

  const permissions = workspace?.permissions ?? [];
  const isAdmin = user?.role === 'admin';
  const canWrite = permissions.length === 0 || permissions.includes('product.write');
  const canDelete = permissions.length === 0 || permissions.includes('product.delete');
  const canPurge = permissions.includes('activity.purge');

  const pendingOrders = useMemo(() => orders.filter((o) => o.status === 'pending').length, [orders]);

  const parsed = parseHash(window.location.hash);
  const deepLinkOrderId = view === 'orders' && parsed.segments[1] ? Number(parsed.segments[1]) : null;
  const focusProductId =
    view === 'products' && parsed.segments[1] ? Number(parsed.segments[1]) : null;
  const focusAction: 'detail' | 'edit' | 'stock' | 'new' | null =
    view === 'products'
      ? parsed.params.get('action') === 'stock'
        ? 'stock'
        : parsed.params.get('action') === 'new'
          ? 'new'
          : parsed.params.get('action') === 'edit'
            ? 'edit'
            : focusProductId
              ? 'detail'
              : null
      : null;

  const openProductFocus = useCallback((id: number | null, action: 'detail' | 'edit' | 'stock' | 'new') => {
    const hash = action === 'new' ? '#/products?action=new' : `#/products/${id}?action=${action}`;
    window.history.pushState(null, '', hash);
    setView('products');
    setRouteKey((k) => k + 1);
  }, []);

  const handleNavigateGuarded = useCallback(
    (next: ViewKey) => {
      if (next === 'users' && !isAdmin) {
        navigate('overview');
        return;
      }
      navigate(next);
    },
    [isAdmin, navigate],
  );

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

  let content: React.ReactNode = null;
  switch (view) {
    case 'overview':
      content = (
        <OverviewPage
          user={user}
          products={data.products}
          movements={data.movements as Movement[]}
          canWrite={canWrite}
          onNavigate={handleNavigateGuarded}
          onOpenProduct={(id) => openProductFocus(id, 'detail')}
          onRestock={(id) => openProductFocus(id, 'stock')}
          onQuickAdd={() => openProductFocus(null, 'new')}
        />
      );
      break;
    case 'products':
      content = (
        <ProductsPage
          canWrite={canWrite}
          canDelete={canDelete}
          isAdmin={isAdmin}
          focusProductId={focusProductId && Number.isFinite(focusProductId) ? focusProductId : null}
          focusAction={focusAction}
          movements={data.movements as Movement[]}
          onDataChanged={() => void refreshAll()}
        />
      );
      break;
    case 'orders':
      content = (
        <OrdersPage
          products={data.products}
          isAdmin={isAdmin}
          onDataChanged={() => void refreshAll()}
          deepLinkOrderId={deepLinkOrderId && Number.isFinite(deepLinkOrderId) ? deepLinkOrderId : null}
        />
      );
      break;
    case 'users':
      content = <UsersPage currentUser={user} onUsersChanged={() => void loadWorkspace()} />;
      break;
    case 'activity':
      content = <ActivityPage canPurge={canPurge} />;
      break;
    case 'locations':
      content = <LocationsPage products={data.products} onDataChanged={() => void refreshAll()} />;
      break;
    case 'purchases':
      content = <PurchasesPage products={data.products} isAdmin={isAdmin} onDataChanged={() => void refreshAll()} />;
      break;
    case 'customers':
      content = <CustomersPage orders={orders} isAdmin={isAdmin} onDataChanged={() => void refreshAll()} />;
      break;
    case 'reports':
      content = <ReportsPage canRestock={canWrite} onRestock={() => handleNavigateGuarded('products')} />;
      break;
    case 'settings':
      content = (
        <SettingsPage
          user={user}
          workspace={workspace}
          onWorkspaceChanged={setWorkspace}
          onProfileUpdated={setUser}
          onTenantSwitched={() => void onTenantSwitched()}
        />
      );
      break;
    default:
      content = (
        <ProductsPage
          canWrite={canWrite}
          canDelete={canDelete}
          isAdmin={isAdmin}
          focusProductId={focusProductId && Number.isFinite(focusProductId) ? focusProductId : null}
          focusAction={focusAction}
          movements={data.movements as Movement[]}
          onDataChanged={() => void refreshAll()}
        />
      );
      break;
  }

  return (
    <AppShell
      user={user}
      workspace={workspace}
      products={data.products}
      onLogout={onLogout}
      view={view}
      onNavigate={handleNavigateGuarded}
      onOpenProductFocus={(id, action) => openProductFocus(id, action)}
      onQuickAdd={() => openProductFocus(null, 'new')}
      onRefresh={() => void refreshAll()}
      pendingOrders={pendingOrders}
    >
      <Suspense fallback={<WarmSkeleton lines={4} />}>
        <div key={`${view}-${routeKey}`}>{content}</div>
      </Suspense>
    </AppShell>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ToastProvider>
          <RootApp />
        </ToastProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}

// Guard agar import tak terpakai tidak lolos diam-diam saat tree-shaking berubah.
export const __VIEW_KEYS = VIEW_KEYS;
