import { useEffect } from 'react';
import { fireReminder, loadReminders, saveReminders } from '../lib/reminders';

/** 每 15 秒检查一次到期提醒，触发通知并从存储中移除。 */
export function ReminderWatcher() {
  useEffect(() => {
    const check = () => {
      const map = loadReminders();
      const now = Date.now();
      let changed = false;
      for (const [id, reminder] of Object.entries(map)) {
        if (new Date(reminder.remindAt).getTime() <= now) {
          fireReminder(reminder);
          delete map[id];
          changed = true;
        }
      }
      if (changed) saveReminders(map);
    };
    check();
    const timer = window.setInterval(check, 15000);
    return () => window.clearInterval(timer);
  }, []);
  return null;
}
