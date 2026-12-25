export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toMs(iso: string): number {
  return new Date(iso).getTime();
}

export function formatRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const start = `${s.getMonth() + 1}月${s.getDate()}日 ${pad2(s.getHours())}:${pad2(s.getMinutes())}`;
  const endPrefix = e.getFullYear() !== s.getFullYear() ? `${e.getFullYear()}年` : '';
  const end = `${endPrefix}${e.getMonth() + 1}月${e.getDate()}日 ${pad2(e.getHours())}:${pad2(e.getMinutes())}`;
  return `${start} — ${end}`;
}

export function formatFullDate(date: Date): string {
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 · ${weekdays[date.getDay()]}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export interface MonthCell {
  date: Date;
  inMonth: boolean;
}

/** 以周一为第一列生成 6 × 7 的月历格子。 */
export function getMonthMatrix(year: number, month: number): MonthCell[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const cells: MonthCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(year, month, 1 - offset + i);
    cells.push({ date, inMonth: date.getMonth() === month });
  }
  return cells;
}

export type ItemStatus = 'upcoming' | 'ongoing' | 'ended';

export function getStatus(startIso: string, endIso: string, now: number = Date.now()): ItemStatus {
  const start = toMs(startIso);
  const end = toMs(endIso);
  if (now < start) return 'upcoming';
  if (now > end) return 'ended';
  return 'ongoing';
}

/** 判断某条日程是否（按日期）覆盖指定的一天，含起止当天。 */
export function occursOnDay(startIso: string, endIso: string, date: Date): boolean {
  const day = startOfDay(date).getTime();
  const startDay = startOfDay(new Date(startIso)).getTime();
  const endDay = startOfDay(new Date(endIso)).getTime();
  return startDay <= day && day <= endDay;
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86_400);
  const h = Math.floor((totalSec % 86_400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (days > 0) return `${days}天 ${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function formatTimelineTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${pad2(safe % 60)}`;
}
