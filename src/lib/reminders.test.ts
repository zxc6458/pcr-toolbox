import { describe, expect, it } from 'vitest';
import { computeReminder, type ReminderTarget } from './reminders';

const base: ReminderTarget = {
  targetId: 'event:test',
  label: '测试活动',
  start: '2026-12-21T05:00:00+08:00',
  end: '2026-12-30T05:00:00+08:00',
};

describe('computeReminder', () => {
  it('schedules 5 minutes before start for upcoming events', () => {
    const now = new Date('2026-12-20T06:00:00+08:00').getTime();
    const plan = computeReminder(base, now);
    expect(plan).toEqual({
      remindAt: new Date('2026-12-21T04:55:00+08:00').toISOString(),
      reason: '开始前 5 分钟',
    });
  });

  it('schedules immediately when the event starts within 5 minutes', () => {
    const now = new Date('2026-12-21T04:58:00+08:00').getTime();
    const plan = computeReminder(base, now);
    expect(plan?.reason).toBe('即将开始');
    expect(new Date(plan!.remindAt).getTime()).toBe(now + 2000);
  });

  it('schedules 1 hour before end for ongoing events', () => {
    const now = new Date('2026-12-20T06:00:00+08:00').getTime();
    const ongoing = { ...base, start: '2026-12-18T05:00:00+08:00' };
    const plan = computeReminder(ongoing, now);
    expect(plan).toEqual({
      remindAt: new Date('2026-12-30T04:00:00+08:00').toISOString(),
      reason: '结束前 1 小时',
    });
  });

  it('schedules immediately when an ongoing event ends within 1 hour', () => {
    const now = new Date('2026-12-30T04:30:00+08:00').getTime();
    const ongoing = { ...base, start: '2026-12-18T05:00:00+08:00' };
    const plan = computeReminder(ongoing, now);
    expect(plan?.reason).toBe('即将结束');
    expect(new Date(plan!.remindAt).getTime()).toBe(now + 2000);
  });

  it('returns null for ended items', () => {
    const now = new Date('2027-01-01T00:00:00+08:00').getTime();
    expect(computeReminder(base, now)).toBeNull();
  });
});
