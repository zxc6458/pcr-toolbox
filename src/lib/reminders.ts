import type { Reminder } from '../types';
import { MINUTE } from './date';
import { readJSON, writeJSON } from './storage';
import { showToast } from './toast';

export const REMINDERS_KEY = 'pcr-toolbox:reminders';

export type ReminderMap = Record<string, Reminder>;

export function loadReminders(): ReminderMap {
  return readJSON<ReminderMap>(REMINDERS_KEY, {});
}

export function saveReminders(map: ReminderMap): void {
  writeJSON(REMINDERS_KEY, map);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pcr-reminders'));
}

export interface ReminderTarget {
  targetId: string;
  label: string;
  start: string;
  end: string;
}

/**
 * 计算提醒时间：
 * - 未开始：开始前 5 分钟（若不足 5 分钟则约 2 秒后）
 * - 进行中：结束前 1 小时（若不足 1 小时则约 2 秒后）
 * - 已结束：无法设置
 */
export function computeReminder(
  target: ReminderTarget,
  now: number = Date.now(),
): { remindAt: string; reason: string } | null {
  const start = new Date(target.start).getTime();
  const end = new Date(target.end).getTime();
  if (now >= end) return null;
  if (now < start) {
    const early = start - 5 * MINUTE;
    if (early > now + 2000) {
      return { remindAt: new Date(early).toISOString(), reason: '开始前 5 分钟' };
    }
    return { remindAt: new Date(now + 2000).toISOString(), reason: '即将开始' };
  }
  if (end - 60 * MINUTE > now + 2000) {
    return { remindAt: new Date(end - 60 * MINUTE).toISOString(), reason: '结束前 1 小时' };
  }
  return { remindAt: new Date(now + 2000).toISOString(), reason: '即将结束' };
}

export async function ensureNotifyPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const result = await Notification.requestPermission();
    return result === 'granted';
  } catch {
    return false;
  }
}

export async function toggleReminder(
  target: ReminderTarget,
  existing?: Reminder,
): Promise<'added' | 'removed' | 'ended'> {
  const map = loadReminders();
  if (existing) {
    delete map[target.targetId];
    saveReminders(map);
    showToast({ title: '已取消提醒', message: target.label, tone: 'info' });
    return 'removed';
  }
  const plan = computeReminder(target);
  if (!plan) {
    showToast({ title: '已结束', message: '该日程已经结束，无法设置提醒。', tone: 'warn' });
    return 'ended';
  }
  await ensureNotifyPermission();
  map[target.targetId] = {
    targetId: target.targetId,
    label: target.label,
    remindAt: plan.remindAt,
    reason: plan.reason,
  };
  saveReminders(map);
  showToast({
    title: '已设置提醒',
    message: `${target.label} · ${plan.reason}（页面打开时生效）`,
    tone: 'success',
  });
  return 'added';
}

export function fireReminder(reminder: Reminder): void {
  const title = `PCR 提醒 · ${reminder.label}`;
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, { body: reminder.reason, icon: './favicon.svg' });
    }
  } catch {
    // 某些浏览器要求通过 Service Worker 弹系统通知，忽略即可，仍会显示页面内提示
  }
  showToast({ title, message: reminder.reason, tone: 'info' });
}
