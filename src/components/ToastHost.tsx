import { useEffect, useState } from 'react';
import { BellRing, CheckCircle2, TriangleAlert } from 'lucide-react';
import { cx } from '../lib/format';
import type { ToastDetail } from '../lib/toast';

interface ToastItem extends ToastDetail {
  id: number;
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<ToastDetail>).detail;
      const id = Date.now() + Math.random();
      setItems((previous) => [...previous, { ...detail, id }]);
      window.setTimeout(() => {
        setItems((previous) => previous.filter((item) => item.id !== id));
      }, 6500);
    };
    window.addEventListener('pcr-toast', handler);
    return () => window.removeEventListener('pcr-toast', handler);
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="toast-host" aria-live="polite">
      {items.map((item) => {
        const tone = item.tone ?? 'info';
        const Icon = tone === 'success' ? CheckCircle2 : tone === 'warn' ? TriangleAlert : BellRing;
        return (
          <div key={item.id} className={cx('toast', `toast--${tone}`)}>
            <span className="toast__icon">
              <Icon size={17} />
            </span>
            <div className="toast__body">
              <div className="toast__title">{item.title}</div>
              {item.message && <div className="toast__msg">{item.message}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
