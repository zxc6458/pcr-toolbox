import { describe, expect, it } from 'vitest';
import {
  formatDuration,
  formatRange,
  formatTimelineTime,
  getMonthMatrix,
  getStatus,
  occursOnDay,
} from './date';

describe('date helpers', () => {
  it('formats durations with and without days', () => {
    expect(formatDuration(0)).toBe('00:00:00');
    expect(formatDuration(-1000)).toBe('00:00:00');
    expect(formatDuration(125_000)).toBe('00:02:05');
    expect(formatDuration(90_061_000)).toBe('1天 01:01:01');
  });

  it('formats timeline seconds', () => {
    expect(formatTimelineTime(0)).toBe('0:00');
    expect(formatTimelineTime(65)).toBe('1:05');
    expect(formatTimelineTime(605)).toBe('10:05');
  });

  it('formats ranges across years', () => {
    expect(formatRange('2026-12-16T12:00:00+08:00', '2026-12-23T12:00:00+08:00')).toBe(
      '12月16日 12:00 — 12月23日 12:00',
    );
    expect(formatRange('2026-12-28T05:00:00+08:00', '2027-01-10T05:00:00+08:00')).toBe(
      '12月28日 05:00 — 2027年1月10日 05:00',
    );
  });

  it('builds a 42-cell Monday-first month matrix', () => {
    const cells = getMonthMatrix(2026, 11); // 2026-12
    expect(cells).toHaveLength(42);
    expect(cells.filter((c) => c.inMonth)).toHaveLength(31);
    // 2026-12-01 是周二，周一列应从 2026-11-30 开始
    expect(cells[0].date.getMonth()).toBe(10);
    expect(cells[0].date.getDate()).toBe(30);
    expect(cells[1].date.getMonth()).toBe(11);
    expect(cells[1].date.getDate()).toBe(1);
    expect(cells[1].inMonth).toBe(true);
  });

  it('determines status from ISO strings', () => {
    const start = '2026-12-18T05:00:00+08:00';
    const end = '2026-12-24T05:00:00+08:00';
    expect(getStatus(start, end, new Date('2026-12-17T00:00:00+08:00').getTime())).toBe('upcoming');
    expect(getStatus(start, end, new Date('2026-12-20T00:00:00+08:00').getTime())).toBe('ongoing');
    expect(getStatus(start, end, new Date('2026-12-25T00:00:00+08:00').getTime())).toBe('ended');
  });

  it('checks whether an item covers a given day inclusively', () => {
    const start = '2026-12-18T05:00:00+08:00';
    const end = '2026-12-24T05:00:00+08:00';
    expect(occursOnDay(start, end, new Date(2026, 11, 17))).toBe(false);
    expect(occursOnDay(start, end, new Date(2026, 11, 18))).toBe(true);
    expect(occursOnDay(start, end, new Date(2026, 11, 24))).toBe(true);
    expect(occursOnDay(start, end, new Date(2026, 11, 25))).toBe(false);
  });
});
