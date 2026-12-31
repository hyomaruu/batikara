import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { motion, type HTMLMotionProps } from 'motion/react';
import { T_TAP } from './motionPresets';
import styles from './TactileButton.module.css';

export type TactileVariant = 'primary' | 'outline' | 'danger' | 'ghost';
export type TactileSize = 'sm' | 'md' | 'lg';

type NativeButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'onAnimationStart' | 'onAnimationEnd' | 'onDrag' | 'onDragEnd' | 'onDragStart'>;

type TactileButtonProps = NativeButtonProps & {
  variant?: TactileVariant;
  size?: TactileSize;
  block?: boolean;
  loading?: boolean;
};

// motion.button dengan whileTap scale 0.985; fokus memakai --accent via :focus-visible.
export const TactileButton = forwardRef<HTMLButtonElement, TactileButtonProps>(function TactileButton(
  { variant = 'primary', size = 'md', block = false, loading = false, disabled, className, children, type = 'button', ...rest },
  ref,
) {
  const classes = [
    styles.btn,
    styles[`v-${variant}`],
    styles[`s-${size}`],
    block ? styles.block : '',
    loading ? styles.loading : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const motionProps: HTMLMotionProps<'button'> = {
    whileTap: disabled || loading ? undefined : { scale: 0.985, transition: { duration: T_TAP } },
  };

  return (
    <motion.button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...motionProps}
      {...rest}
    >
      <span className={styles.label}>{children}</span>
    </motion.button>
  );
});
