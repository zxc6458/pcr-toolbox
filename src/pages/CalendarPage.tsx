import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Info, RefreshCw } from 'lucide-react';
import { calendarMeta, events as staticEvents, gachaPools as staticPools } from '../data/calendar';
import { showToast } from '../lib/toast';
import type { GachaPool, GameEvent } from '../types';
import {
  dateKey,
  formatDateTime,
  formatFullDate,
  formatRange,
  getMonthMatrix,
  getStatus,
  isSameDay,
  occursOnDay,
  startOfDay,
} from '../lib/date';
import {
  cx,
  eventKindClass,
  poolTypeClass,
} from '../lib/format';
import type { ReminderTarget } from '../lib/reminders';
import { useNow } from '../lib/useNow';
import { Countdown } from '../components/Countdown';
import { Lineup } from '../components/Lineup';
import { PageHeader } from '../components/PageHeader';
import { ReminderButton } from '../components/ReminderButton';
import { StatusBadge } from '../components/StatusBadge';

interface AgendaItem {
  key: string;
  title: string;
  badge: string;
  badgeClass: string;
  start: string;
  end: string;
  description: string;
  featured: string[];
  reminder: ReminderTarget;
}

interface LiveCalendarPayload {
  source: string;
  fetched_at: string;
  events: GameEvent[];
  gacha_pools: GachaPool[];
  errors?: { home?: string; gacha?: string };
}

const LIVE_CALENDAR_KEY = 'pcr.liveCalendar.v1';

function loadCachedLiveCalendar(): LiveCalendarPayload | null {
  try {
    const raw = window.localStorage.getItem(LIVE_CALENDAR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveCalendarPayload;
    if (parsed && Array.isArray(parsed.events) && Array.isArray(parsed.gacha_pools)) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function buildAgenda(evts: GameEvent[], pools: GachaPool[]): AgendaItem[] {
  return [
    ...evts.map((item) => ({
      key: `event-${item.id}`,
      title: item.title,
      badge: item.kind,
      badgeClass: eventKindClass(item.kind),
      start: item.start,
      end: item.end,
      description: item.description,
      featured: [] as string[],
      reminder: {
        targetId: `event:${item.id}`,
        label: item.title,
        start: item.start,
        end: item.end,
      },
    })),
    ...pools.map((pool) => ({
      key: `pool-${pool.id}`,
      title: pool.title,
      badge: pool.type,
      badgeClass: poolTypeClass(pool.type),
      start: pool.start,
      end: pool.end,
      description: pool.note ?? '',
      featured: pool.featured,
      reminder: {
        targetId: `pool:${pool.id}`,
        label: pool.title,
        start: pool.start,
        end: pool.end,
      },
    })),
  ];
}

function byStatusThenStart(a: AgendaItem, b: AgendaItem, now: number): number {
  const order = { ongoing: 0, upcoming: 1, ended: 2 } as const;
  const diff = order[getStatus(a.start, a.end, now)] - order[getStatus(b.start, b.end, now)];
  if (diff !== 0) return diff;
  return new Date(a.start).getTime() - new Date(b.start).getTime();
}

function AgendaRow({ item, now }: { item: AgendaItem; now: number }) {
  const status = getStatus(item.start, item.end, now);
  return (
    <li className="agenda-row">
      <div className="agenda-row__top">
        <span className={cx('kind-pill', item.badgeClass)}>{item.badge}</span>
        <span className="agenda-row__title">{item.title}</span>
        <StatusBadge status={status} />
      </div>
      <div className="agenda-row__meta">
        <Clock size={13} />
        <span>{formatRange(item.start, item.end)}</span>
      </div>
      {item.featured.length > 0 && <Lineup ids={item.featured} size="xs" showNames={false} />}
      {item.description && <p className="agenda-row__desc">{item.description}</p>}
      <div className="agenda-row__foot">
        {status === 'upcoming' && <Countdown target={item.start} prefix="距开始" />}
        {status === 'ongoing' && <Countdown target={item.end} prefix="距结束" />}
        {status === 'ended' && <span className="countdown countdown--ended">已结束</span>}
        {status !== 'ended' && <ReminderButton target={item.reminder} />}
      </div>
    </li>
  );
}

export function CalendarPage() {
  const now = useNow(60000);
  const today = new Date(now);
  const todayDate = startOfDay(today);

  const [view, setView] = useState(() => ({
    year: today.getFullYear(),
    month: today.getMonth(),
  }));
  const [selectedKey, setSelectedKey] = useState(() => dateKey(today));
  const [liveData, setLiveData] = useState<LiveCalendarPayload | null>(() => loadCachedLiveCalendar());
  const [sourceMode, setSourceMode] = useState<'live' | 'merged' | 'static'>(() =>
    loadCachedLiveCalendar() ? 'merged' : 'static',
  );
  const [syncing, setSyncing] = useState(false);

  const agenda = useMemo(() => {
    if (liveData && sourceMode === 'live') {
      return buildAgenda(liveData.events, liveData.gacha_pools);
    }
    if (liveData && sourceMode === 'merged') {
      return buildAgenda(
        [...liveData.events, ...staticEvents],
        [...liveData.gacha_pools, ...staticPools],
      );
    }
    return buildAgenda(staticEvents, staticPools);
  }, [liveData, sourceMode]);

  async function syncFromGame(): Promise<void> {
    setSyncing(true);
    try {
      const response = await fetch('/api/account/calendar', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (response.status === 401) {
        showToast({
          title: '请先登录个人中心',
          message: '请先在左侧「个人中心」完成账号登录，再从游戏服务器同步实时活动。',
          tone: 'warn',
        });
        return;
      }
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        data?: LiveCalendarPayload;
      } | null;
      if (!response.ok || !payload?.data) {
        showToast({
          title: '同步实时活动失败',
          message: payload?.message || `读取失败（HTTP ${response.status}）。`,
          tone: 'warn',
        });
        return;
      }
      setLiveData(payload.data);
      setSourceMode(
        payload.data.events.length + payload.data.gacha_pools.length > 0 ? 'live' : 'merged',
      );
      try {
        window.localStorage.setItem(LIVE_CALENDAR_KEY, JSON.stringify(payload.data));
      } catch {
        // ignore
      }
      showToast({
        title: '已同步游戏实时活动',
        message: `共读取 ${payload.data.events.length} 项活动/庆典、${payload.data.gacha_pools.length} 个卡池。`,
        tone: 'success',
      });
    } catch {
      showToast({
        title: '同步实时活动失败',
        message: '无法连接后端接口，请稍后再试。',
        tone: 'warn',
      });
    } finally {
      setSyncing(false);
    }
  }

  function clearLiveCache(): void {
    setLiveData(null);
    setSourceMode('static');
    try {
      window.localStorage.removeItem(LIVE_CALENDAR_KEY);
    } catch {
      // ignore
    }
  }

  const cells = useMemo(() => getMonthMatrix(view.year, view.month), [view]);
  const selectedDate = useMemo(() => {
    const [year, month, day] = selectedKey.split('-').map(Number);
    return new Date(year, month - 1, day);
  }, [selectedKey]);

  const dayMap = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const cell of cells) {
      if (!cell.inMonth) continue;
      const key = dateKey(cell.date);
      const items = agenda
        .filter((item) => occursOnDay(item.start, item.end, cell.date))
        .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
      if (items.length > 0) map.set(key, items);
    }
    return map;
  }, [cells, agenda]);

  const selectedItems = useMemo(
    () =>
      agenda
        .filter((item) => occursOnDay(item.start, item.end, selectedDate))
        .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()),
    [selectedDate, agenda],
  );

  const activeEvents = useMemo(
    () =>
      agenda
        .filter((item) => item.key.startsWith('event-') && getStatus(item.start, item.end, now) !== 'ended')
        .sort((a, b) => byStatusThenStart(a, b, now)),
    [now, agenda],
  );
  const activePools = useMemo(
    () =>
      agenda
        .filter((item) => item.key.startsWith('pool-') && getStatus(item.start, item.end, now) !== 'ended')
        .sort((a, b) => byStatusThenStart(a, b, now)),
    [now, agenda],
  );

  const shiftMonth = (delta: number) => {
    const first = new Date(view.year, view.month + delta, 1);
    setView({ year: first.getFullYear(), month: first.getMonth() });
    const selected = new Date(selectedKey);
    if (selected.getFullYear() !== first.getFullYear() || selected.getMonth() !== first.getMonth()) {
      setSelectedKey(dateKey(first));
    }
  };

  const goToday = () => {
    const current = new Date();
    setView({ year: current.getFullYear(), month: current.getMonth() });
    setSelectedKey(dateKey(current));
  };

  const legend: [string, string][] = [
    ['活动', 'kind-event'],
    ['公会战', 'kind-clan'],
    ['露娜之塔', 'kind-luna'],
    ['福利', 'kind-gift'],
    ['复刻', 'kind-rerun'],
    ['卡池', 'kind-pool'],
  ];

  return (
    <div className="page">
      <PageHeader
        eyebrow="CALENDAR"
        title="活动日历 & 卡池"
        desc="按月查看活动与卡池；提醒会在页面打开时触发，不依赖后台推送。"
      />

      <section className="notice">
        <Info size={16} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p style={{ margin: 0 }}>
            {liveData ? (
              <>
                已接入游戏服务器实时数据（同步于 {formatDateTime(liveData.fetched_at)}：
                {liveData.events.length} 项活动/庆典、{liveData.gacha_pools.length} 个卡池）。
                未同步时默认显示官方「{calendarMeta.label}」静态排期。
              </>
            ) : (
              <>
                当前显示官方「{calendarMeta.label}」静态排期（
                {formatDateTime(calendarMeta.publishedAt)} 发布）；登录「个人中心」后可点击右侧按钮直接从游戏服务器读取当前实时活动与卡池。
              </>
            )}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={syncing}
              onClick={() => void syncFromGame()}
            >
              <RefreshCw size={14} />
              {syncing ? '正在登录游戏同步…' : '从游戏服务器同步实时活动'}
            </button>
            {liveData ? (
              <>
                <button
                  type="button"
                  className={cx('btn btn-sm', sourceMode === 'live' ? 'btn-primary' : 'btn-soft')}
                  onClick={() => setSourceMode('live')}
                >
                  仅看游戏实时
                </button>
                <button
                  type="button"
                  className={cx('btn btn-sm', sourceMode === 'merged' ? 'btn-primary' : 'btn-soft')}
                  onClick={() => setSourceMode('merged')}
                >
                  合并静态排期
                </button>
                <button type="button" className="btn btn-soft btn-sm" onClick={clearLiveCache}>
                  恢复静态排期
                </button>
              </>
            ) : null}
          </div>
        </div>
      </section>

      <div className="cal-layout">
        <section className="card cal-card">
          <div className="cal-toolbar">
            <div className="cal-title">
              <CalendarDays size={18} />
              <h2>
                {view.year} 年 {view.month + 1} 月
              </h2>
            </div>
            <div className="cal-nav">
              <button
                type="button"
                className="icon-btn"
                onClick={() => shiftMonth(-1)}
                aria-label="上个月"
              >
                <ChevronLeft size={18} />
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={goToday}>
                今天
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => shiftMonth(1)}
                aria-label="下个月"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <div className="cal-weekdays">
            {['一', '二', '三', '四', '五', '六', '日'].map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
          </div>
          <div className="cal-grid">
            {cells.map((cell) => {
              const key = dateKey(cell.date);
              const items = dayMap.get(key) ?? [];
              const isToday = isSameDay(cell.date, todayDate);
              return (
                <button
                  type="button"
                  key={key}
                  className={cx(
                    'cal-cell',
                    !cell.inMonth && 'is-outside',
                    isToday && 'is-today',
                    key === selectedKey && 'is-selected',
                  )}
                  onClick={() => setSelectedKey(key)}
                  aria-label={`${cell.date.getMonth() + 1} 月 ${cell.date.getDate()} 日${
                    items.length ? `，${items.length} 个日程` : ''
                  }`}
                >
                  <span className="cal-day">{cell.date.getDate()}</span>
                  <span className="cal-items">
                    {items.slice(0, 2).map((item) => (
                      <span
                        key={item.key}
                        className={cx('cal-pill', item.badgeClass)}
                        title={`${item.badge} · ${item.title}`}
                      >
                        {item.title}
                      </span>
                    ))}
                    {items.length > 2 && <span className="cal-more">+{items.length - 2}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="cal-legend">
            {legend.map(([label, cls]) => (
              <span className="legend-item" key={label}>
                <i className={cls} />
                {label}
              </span>
            ))}
          </div>

          <div className="cal-selected">
            <div className="cal-selected__head">
              <h3>{formatFullDate(selectedDate)}</h3>
              <span className="muted">
                {selectedItems.length ? `${selectedItems.length} 个日程` : '当天没有日程'}
              </span>
            </div>
            {selectedItems.length === 0 ? (
              <p className="muted">切换日期看看其他活动，或查看右侧“即将开始”的日程。</p>
            ) : (
              <ul className="agenda-list">
                {selectedItems.map((item) => (
                  <AgendaRow key={item.key} item={item} now={now} />
                ))}
              </ul>
            )}
          </div>
        </section>

        <div className="cal-side">
          <section className="card">
            <div className="section-head">
              <div>
                <h2>活动与福利</h2>
                <p>进行中 / 即将开始</p>
              </div>
            </div>
            {activeEvents.length === 0 ? (
              <p className="muted">近期没有即将开始的活动。</p>
            ) : (
              <ul className="agenda-list">
                {activeEvents.map((item) => (
                  <AgendaRow key={item.key} item={item} now={now} />
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="section-head">
              <div>
                <h2>卡池时间表</h2>
                <p>进行中 / 即将开始</p>
              </div>
            </div>
            {activePools.length === 0 ? (
              <p className="muted">近期没有即将开始的卡池。</p>
            ) : (
              <ul className="agenda-list">
                {activePools.map((item) => (
                  <AgendaRow key={item.key} item={item} now={now} />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
