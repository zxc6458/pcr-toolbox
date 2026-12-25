import { formatDuration } from '../lib/date';
import { cx } from '../lib/format';
import { useNow } from '../lib/useNow';

export function Countdown({
  target,
  prefix,
  ended = '已结束',
  className,
}: {
  target: string;
  prefix?: string;
  ended?: string;
  className?: string;
}) {
  const now = useNow(1000);
  const diff = new Date(target).getTime() - now;
  if (diff <= 0) return <span className={cx('countdown', 'countdown--ended', className)}>{ended}</span>;
  return (
    <span className={cx('countdown', className)}>
      {prefix && <span className="countdown__prefix">{prefix}</span>}
      {formatDuration(diff)}
    </span>
  );
}
