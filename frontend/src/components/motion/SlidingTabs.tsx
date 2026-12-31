import * as Tabs from '@radix-ui/react-tabs';
import { motion } from 'motion/react';
import { SPRING_TAB } from './motionPresets';
import styles from './SlidingTabs.module.css';

export type SlidingTabItem = { value: string; label: string; count?: number };

type SlidingTabsProps = {
  items: SlidingTabItem[];
  value: string;
  onValueChange: (value: string) => void;
  ariaLabel?: string;
  layoutId?: string;
};

// Radix Tabs + indikator layoutId yang meluncur dengan SPRING_TAB ketat.
export function SlidingTabs({ items, value, onValueChange, ariaLabel = 'Filter status', layoutId = 'sliding-tab-pill' }: SlidingTabsProps) {
  return (
    <Tabs.Root value={value} onValueChange={onValueChange} className={styles.root}>
      <Tabs.List aria-label={ariaLabel} className={styles.list}>
        {items.map((item) => {
          const active = item.value === value;
          return (
            <Tabs.Trigger key={item.value} value={item.value} className={styles.trigger} data-active={active || undefined}>
              {active ? (
                <motion.span
                  layoutId={layoutId}
                  className={styles.pill}
                  transition={SPRING_TAB}
                />
              ) : null}
              <span className={styles.label}>{item.label}</span>
              {typeof item.count === 'number' ? <span className={styles.count}>{item.count}</span> : null}
            </Tabs.Trigger>
          );
        })}
      </Tabs.List>
    </Tabs.Root>
  );
}
