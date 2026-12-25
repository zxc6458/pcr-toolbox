import { cx } from '../lib/format';

export function Stars({
  count,
  size = 'sm',
  className,
}: {
  count: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <span className={cx('stars', `stars--${size}`, className)} aria-label={`${count} 星`}>
      {'★'.repeat(count)}
    </span>
  );
}
