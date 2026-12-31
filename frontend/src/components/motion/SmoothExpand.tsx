import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_EXIT, EASE_OUT_EXPO, T_ENTER, T_EXIT } from './motionPresets';
import styles from './SmoothExpand.module.css';

type SmoothExpandProps = {
  open: boolean;
  children: ReactNode;
  className?: string;
};

// Ekspansi tinggi otomatis via motion height auto; tanpa layout jump kasar.
export function SmoothExpand({ open, children, className }: SmoothExpandProps) {
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="expand"
          className={[styles.wrap, className ?? ''].filter(Boolean).join(' ')}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1, transition: { duration: T_ENTER, ease: EASE_OUT_EXPO } }}
          exit={{ height: 0, opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
        >
          <div className={styles.inner}>{children}</div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
