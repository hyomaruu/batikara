import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as Dialog from '@radix-ui/react-dialog';
import { EASE_EXIT, EASE_OUT_EXPO, T_ENTER, T_EXIT } from './motionPresets';
import drawerStyles from './Drawer.module.css';
import styles from './Modal.module.css';

type ModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
};

// Modal tengah: scale 0.985 -> 1, y 6 -> 0, opacity; exit lebih cepat dari enter.
export function Modal({ open, onOpenChange, title, description, children, footer }: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open ? (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className={drawerStyles.overlay}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.18, ease: EASE_OUT_EXPO } }}
                exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_EXIT } }}
              />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              className={styles.content}
              aria-describedby={description ? undefined : 'modal-desc-empty'}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.985, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: T_ENTER, ease: EASE_OUT_EXPO } }}
                exit={{ opacity: 0, scale: 0.985, y: 4, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              >
                <div className={styles.head}>
                  <div className={styles.headText}>
                    <Dialog.Title className={styles.title}>{title}</Dialog.Title>
                    {description ? (
                      <Dialog.Description className={styles.desc}>{description}</Dialog.Description>
                    ) : (
                      <span id="modal-desc-empty" className={styles.srOnly} />
                    )}
                  </div>
                  <Dialog.Close asChild>
                    <button type="button" className={styles.closeBtn} aria-label="Tutup dialog">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  </Dialog.Close>
                </div>
                <div className={styles.body}>{children}</div>
                {footer ? <div className={styles.foot}>{footer}</div> : null}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
