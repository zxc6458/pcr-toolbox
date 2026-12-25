import { useEffect, useState } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { cx } from '../lib/format';
import {
  loadReminders,
  toggleReminder,
  type ReminderMap,
  type ReminderTarget,
} from '../lib/reminders';

export function ReminderButton({
  target,
  className,
}: {
  target: ReminderTarget;
  className?: string;
}) {
  const [map, setMap] = useState<ReminderMap>(() => loadReminders());

  useEffect(() => {
    const refresh = () => setMap(loadReminders());
    window.addEventListener('pcr-reminders', refresh);
    return () => window.removeEventListener('pcr-reminders', refresh);
  }, []);

  const active = Boolean(map[target.targetId]);

  return (
    <button
      type="button"
      className={cx('remind-btn', active && 'is-on', className)}
      aria-pressed={active}
      title={active ? '点击取消提醒' : '设置提醒（页面打开时生效）'}
      onClick={async (event) => {
        event.preventDefault();
        event.stopPropagation();
        await toggleReminder(target, map[target.targetId]);
        setMap(loadReminders());
      }}
    >
      {active ? <BellRing size={14} /> : <Bell size={14} />}
      <span>{active ? '已设提醒' : '提醒我'}</span>
    </button>
  );
}
