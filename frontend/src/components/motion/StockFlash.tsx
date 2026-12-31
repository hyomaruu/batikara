import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './StockFlash.module.css';

type StockFlashProps = {
  value: number;
  children?: ReactNode;
  durationMs?: number;
};

// Kilasan hangat berbasis color-mix dari --accent saat angka stok berubah (SSE).
// Render angka lewat children; bila kosong memakai `value` terformat apa adanya.
export function StockFlash({ value, children, durationMs = 550 }: StockFlashProps) {
  const [flashKey, setFlashKey] = useState(0);
  const prev = useRef(value);

  useEffect(() => {
    if (prev.current !== value) {
      prev.current = value;
      setFlashKey((k) => k + 1);
    }
  }, [value]);

  return (
    <span
      key={flashKey}
      className={styles.flash}
      style={{ ['--flash-ms' as string]: `${durationMs}ms` }}
      data-stock-value={value}
    >
      {children ?? value}
    </span>
  );
}
