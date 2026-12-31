import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { EASE_EXIT, EASE_OUT_EXPO } from '../motion/motionPresets';
import type { Product } from '../../lib/types';
import { formatNumber, motifClass } from '../../lib/format';
import type { TactileVariant } from '../motion/TactileButton';
import styles from './CommandPalette.module.css';

export type PaletteAction = {
  id: string;
  group: string;
  label: string;
  sub: string;
  keywords: string;
  hint: string;
  icon: 'search' | 'plus' | 'upload' | 'download' | 'layers' | 'shield' | 'refresh' | 'moon' | 'info' | 'arrowRight' | 'home' | 'box' | 'users' | 'activity' | 'settings';
  run: () => void | Promise<void>;
};

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: PaletteAction[];
  products: Product[];
  onOpenProduct: (id: number) => void;
};

type Item = PaletteAction & { productId?: number; product?: Product };

const ICON_PATHS: Record<PaletteAction['icon'], React.ReactNode> = {
  search: (<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>),
  plus: (<path d="M12 5v14M5 12h14" />),
  upload: (<><path d="M12 21V9M7 14l5-5 5 5" /><path d="M4 5h16" /></>),
  download: (<><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 19h16" /></>),
  layers: (<><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></>),
  shield: (<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></>),
  refresh: (<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>),
  moon: (<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" />),
  info: (<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>),
  arrowRight: (<><path d="M5 12h14M13 6l6 6-6 6" /></>),
  home: (<><path d="M3 10.5L12 3l9 7.5" /><path d="M5 9.5V21h5v-6h4v6h5V9.5" /></>),
  box: (<><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" /><path d="M3 8l9 5 9-5" /><path d="M12 13v8" /></>),
  users: (<><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5" /><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.5 15.3c2 .8 3.5 2.3 3.5 4.7" /></>),
  activity: (<path d="M3 12h4l2.5-6 5 12L17 12h4" />),
  settings: (<><path d="M4 8h10M18 8h2M4 16h4M12 16h8" /><circle cx="16" cy="8" r="2.2" /><circle cx="10" cy="16" r="2.2" /></>),
};

function matchItem(item: Item, terms: string[]): boolean {
  if (!terms.length) return true;
  const hay = `${item.label} ${item.sub || ''} ${item.keywords || ''}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

export function CommandPalette({ open, onOpenChange, actions, products, onOpenProduct }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo<Item[]>(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const cmds = actions.filter((a) => matchItem(a, terms));
    const prodItems: Item[] = products
      .map((p) => ({
        id: `prod-${p.id}`,
        group: 'Produk',
        label: p.name || 'Tanpa nama',
        sub: `${p.sku || '—'} · ${p.category || 'Tanpa kategori'} · stok ${formatNumber(p.stock)}`,
        keywords: `${p.sku || ''} ${p.motif || ''} ${p.category || ''} ${p.supplier || ''} ${p.origin || ''}`,
        hint: 'Detail',
        icon: 'box' as const,
        productId: p.id,
        product: p,
        run: () => onOpenProduct(p.id),
      }))
      .filter((i) => matchItem(i, terms))
      .slice(0, terms.length ? 8 : 5);
    return [...cmds, ...prodItems];
  }, [actions, products, query, onOpenProduct]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runItem = (item: Item | undefined) => {
    if (!item) return;
    onOpenChange(false);
    void Promise.resolve(item.run()).catch((err) => console.error('Palette action failed:', err));
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      runItem(items[activeIndex]);
    }
  };

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  let lastGroup = '';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open ? (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className={styles.overlay}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.18, ease: EASE_OUT_EXPO } }}
                exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_EXIT } }}
              />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild forceMount className={styles.content} aria-describedby={undefined}>
              <motion.div
                initial={{ opacity: 0, scale: 0.985, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT_EXPO } }}
                exit={{ opacity: 0, scale: 0.985, y: 4, transition: { duration: 0.13, ease: EASE_EXIT } }}
              >
                <div className={styles.head}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                  <DialogPrimitive.Title className={styles.srOnly}>Cari produk atau aksi</DialogPrimitive.Title>
                  <input
                    ref={inputRef}
                    className={styles.input}
                    type="search"
                    aria-label="Cari produk atau aksi"
                    placeholder="Cari produk, halaman, atau aksi…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={onKeyDown}
                  />
                  <DialogPrimitive.Close asChild>
                    <button type="button" className={styles.closeBtn} aria-label="Tutup pencarian">✕</button>
                  </DialogPrimitive.Close>
                </div>
                <div ref={listRef} className={styles.results} role="listbox" aria-label="Hasil pencarian">
                  {items.length === 0 ? (
                    <div className={styles.empty}>Tidak ada hasil untuk “{query.trim()}”.<br />Coba nama produk, SKU, atau aksi lain.</div>
                  ) : (
                    items.map((item, index) => {
                      const groupHeader = item.group !== lastGroup ? item.group : null;
                      lastGroup = item.group;
                      const active = index === activeIndex;
                      return (
                        <div key={item.id}>
                          {groupHeader ? <div className={styles.groupLabel} role="presentation">{groupHeader}</div> : null}
                          <button
                            type="button"
                            className={[styles.item, active ? styles.itemActive : ''].filter(Boolean).join(' ')}
                            data-index={index}
                            role="option"
                            aria-selected={active}
                            onMouseEnter={() => setActiveIndex(index)}
                            onClick={() => runItem(item)}
                          >
                            <span className={styles.itemIco} aria-hidden="true">
                              {item.product ? (
                                <span className={[styles.swatchSm, motifClass(item.product.motif)].join(' ')} />
                              ) : (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICON_PATHS[item.icon]}</svg>
                              )}
                            </span>
                            <span className={styles.itemMain}>
                              <strong>{item.label}</strong>
                              <small>{item.sub}</small>
                            </span>
                            <span className={styles.itemHint}>{item.hint}</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
                <div className={styles.foot}>
                  <span><kbd>↑↓</kbd> navigasi</span>
                  <span><kbd>Enter</kbd> pilih</span>
                  <span><kbd>Esc</kbd> tutup</span>
                </div>
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        ) : null}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}

export type { TactileVariant };
