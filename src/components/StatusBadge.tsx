import type { ItemStatus } from '../lib/date';
import { STATUS_CLASS, STATUS_LABEL, cx } from '../lib/format';

export function StatusBadge({
  status,
  className,
}: {
  status: ItemStatus;
  className?: string;
}) {
  return (
    <span className={cx('status-badge', STATUS_CLASS[status], className)}>
      {STATUS_LABEL[status]}
    </span>
  );
}
