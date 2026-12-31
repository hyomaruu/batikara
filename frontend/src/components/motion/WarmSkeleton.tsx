import styles from './WarmSkeleton.module.css';

type WarmSkeletonProps = {
  lines?: number;
  className?: string;
};

// Skeleton shimmer hangat (port .skeleton dari motion.css v1).
export function WarmSkeleton({ lines = 3, className }: WarmSkeletonProps) {
  return (
    <div className={[styles.wrap, className ?? ''].filter(Boolean).join(' ')} aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <span key={i} className={[styles.line, i === lines - 1 && lines > 1 ? styles.short : ''].filter(Boolean).join(' ')} />
      ))}
    </div>
  );
}
