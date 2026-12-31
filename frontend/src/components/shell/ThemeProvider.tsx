import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export const ACCENTS = ['sogan', 'indigo', 'pekalongan', 'keraton'] as const;
export type Accent = (typeof ACCENTS)[number];
export type ThemeChoice = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const ACCENT_LABELS: Record<Accent, string> = {
  sogan: 'Merah Sogan',
  indigo: 'Biru Indigo',
  pekalongan: 'Hijau Pekalongan',
  keraton: 'Emas Keraton',
};

const THEME_KEY = 'kb-theme';

function normalizeAccent(value: unknown): Accent {
  const v = String(value || '').toLowerCase();
  return (ACCENTS as readonly string[]).includes(v) ? (v as Accent) : 'sogan';
}

function tenantKey(): string {
  try {
    return localStorage.getItem('tenant') || 'default';
  } catch {
    return 'default';
  }
}

function storedChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
  } catch {
    return 'system';
  }
}

function storedAccent(): Accent {
  try {
    return normalizeAccent(localStorage.getItem(`kb-accent:${tenantKey()}`));
  } catch {
    return 'sogan';
  }
}

function systemTheme(): ResolvedTheme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function resolve(choice: ThemeChoice): ResolvedTheme {
  return choice === 'light' || choice === 'dark' ? choice : systemTheme();
}

type ThemeContextValue = {
  choice: ThemeChoice;
  resolved: ResolvedTheme;
  accent: Accent;
  setTheme: (next: ThemeChoice) => void;
  toggleTheme: () => void;
  setAccent: (next: Accent | string) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<ThemeChoice>(() => storedChoice());
  const [accent, setAccentState] = useState<Accent>(() => storedAccent());
  const resolved = resolve(choice);

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    try {
      localStorage.setItem(THEME_KEY, choice);
    } catch {
      /* abaikan */
    }
  }, [choice, resolved]);

  useEffect(() => {
    const root = document.documentElement;
    if (accent === 'sogan') root.removeAttribute('data-accent');
    else root.dataset.accent = accent;
    try {
      localStorage.setItem(`kb-accent:${tenantKey()}`, accent);
    } catch {
      /* abaikan */
    }
  }, [accent]);

  useEffect(() => {
    if (choice !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setChoice((c) => (c === 'system' ? 'system' : c));
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [choice]);

  const setTheme = useCallback((next: ThemeChoice) => setChoice(next), []);
  const toggleTheme = useCallback(() => {
    setChoice((c) => (resolve(c) === 'dark' ? 'light' : 'dark'));
  }, []);
  const setAccent = useCallback((next: Accent | string) => setAccentState(normalizeAccent(next)), []);

  const value = useMemo<ThemeContextValue>(
    () => ({ choice, resolved, accent, setTheme, toggleTheme, setAccent }),
    [choice, resolved, accent, setTheme, toggleTheme, setAccent],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme harus di dalam ThemeProvider');
  return ctx;
}

export { normalizeAccent };
