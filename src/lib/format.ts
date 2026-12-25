import type { EventKind, PoolType } from '../types';
import type { ItemStatus } from './date';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString('zh-CN');
}

export function formatScore(n: number): string {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(2)} 亿`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)} 万`;
  return formatInt(n);
}

export function formatWan(n: number): string {
  if (n >= 10_000) {
    const wan = n / 10_000;
    return `${Number.isInteger(wan) ? wan : wan.toFixed(1)} 万`;
  }
  return formatInt(n);
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  upcoming: '即将开始',
  ongoing: '进行中',
  ended: '已结束',
};

export const STATUS_CLASS: Record<ItemStatus, string> = {
  upcoming: 'status--upcoming',
  ongoing: 'status--ongoing',
  ended: 'status--ended',
};

const EVENT_KIND_CLASS: Record<EventKind, string> = {
  活动: 'kind-event',
  公会战: 'kind-clan',
  露娜之塔: 'kind-luna',
  福利: 'kind-gift',
  复刻: 'kind-rerun',
};

export function eventKindClass(kind: EventKind): string {
  return EVENT_KIND_CLASS[kind];
}

const POOL_TYPE_CLASS: Record<PoolType, string> = {
  精选: 'kind-pool',
  限定: 'kind-limited',
  复刻: 'kind-rerun',
  新手: 'kind-gift',
  必得: 'kind-clan',
  常驻: 'kind-event',
  附奖: 'kind-pool',
};

export function poolTypeClass(type: PoolType): string {
  return POOL_TYPE_CLASS[type];
}
