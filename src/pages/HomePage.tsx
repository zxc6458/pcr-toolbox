import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Calculator,
  CalendarDays,
  Info,
  ListChecks,
  Sparkles,
  Users,
} from 'lucide-react';
import { characters } from '../data/characters';
import { calendarMeta, events, gachaPools } from '../data/calendar';
import { clanJobs, clanMeta } from '../data/clanbattle';
import { formatDateTime, formatFullDate, formatRange, getStatus } from '../lib/date';
import { cx, eventKindClass, poolTypeClass } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Countdown } from '../components/Countdown';
import { Lineup } from '../components/Lineup';

const features = [
  {
    to: '/calendar',
    icon: CalendarDays,
    title: '活动日历 & 卡池提醒',
    desc: '按月查看活动与卡池，倒计时 + 浏览器提醒，不放过免费十连。',
    tone: 'pink',
  },
  {
    to: '/characters',
    icon: Users,
    title: '角色图鉴',
    desc: '属性、类型、定位、站位、限定与专武一目了然，356 名角色支持组合筛选。',
    tone: 'teal',
  },
  {
    to: '/calculator',
    icon: Calculator,
    title: '培养计算器',
    desc: '算清升星碎片和 Rank 装备数量，一键复制培养清单。',
    tone: 'violet',
  },
  {
    to: '/clanbattle',
    icon: ListChecks,
    title: '公会战工具',
    desc: '作业表、排刀板、轴表：排刀出刀和找轴都在这。',
    tone: 'rose',
  },
];

export function HomePage() {
  const now = useNow(60000);
  const today = new Date(now);

  const ongoingEvents = events
    .filter((item) => getStatus(item.start, item.end, now) === 'ongoing')
    .sort((a, b) => new Date(a.end).getTime() - new Date(b.end).getTime());
  const ongoingPools = gachaPools
    .filter((item) => getStatus(item.start, item.end, now) === 'ongoing')
    .sort((a, b) => new Date(a.end).getTime() - new Date(b.end).getTime());

  const stats = [
    { value: characters.length, label: '角色' },
    { value: ongoingEvents.length, label: '进行中活动' },
    { value: ongoingPools.length, label: '进行中卡池' },
    { value: clanJobs.length, label: '公会战作业' },
  ];

  return (
    <div className="page home-page">
      <section className="hero">
        <div className="hero__glow" aria-hidden="true" />
        <div className="hero__copy">
          <span className="hero__eyebrow">
            <Sparkles size={14} />
            PRINCESS CONNECT! TOOLBOX
          </span>
          <h1>
            公主连结<span>工具箱</span>
          </h1>
          <p>
            活动日历、卡池提醒、角色图鉴、培养计算器和公会战排刀
            —— 一个页面全搞定。
          </p>
          <div className="hero__actions">
            <Link className="btn btn-light" to="/calendar">
              <CalendarDays size={17} />
              打开活动日历
            </Link>
            <Link className="btn btn-outline-light" to="/characters">
              角色图鉴
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>

        <div className="hero__panel">
          <div className="hero__panel-title">当前收录</div>
          <div className="hero__stats">
            {stats.map((stat) => (
              <div key={stat.label}>
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
          <div className="hero__date">{formatFullDate(today)}</div>
        </div>
      </section>

      <div className="home-grid">
        <section className="card">
          <div className="section-head">
            <div>
              <h2>进行中的活动</h2>
              <p>今天别忘了做这些</p>
            </div>
            <Link className="text-link" to="/calendar">
              全部
              <ArrowRight size={14} />
            </Link>
          </div>
          {ongoingEvents.length === 0 ? (
            <p className="muted">当前没有进行中的活动。</p>
          ) : (
            <ul className="mini-list">
              {ongoingEvents.slice(0, 4).map((item) => (
                <li key={item.id} className="mini-row">
                  <span className={cx('kind-pill', eventKindClass(item.kind))}>{item.kind}</span>
                  <div className="mini-row__main">
                    <Link className="mini-row__title" to="/calendar">
                      {item.title}
                    </Link>
                    <span className="mini-row__meta">{formatRange(item.start, item.end)}</span>
                  </div>
                  <Countdown target={item.end} prefix="距结束" className="mini-row__count" />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="section-head">
            <div>
              <h2>进行中的卡池</h2>
              <p>别错过 UP 与免费十连</p>
            </div>
            <Link className="text-link" to="/calendar">
              全部
              <ArrowRight size={14} />
            </Link>
          </div>
          {ongoingPools.length === 0 ? (
            <p className="muted">当前没有进行中的卡池。</p>
          ) : (
            <ul className="mini-list">
              {ongoingPools.map((pool) => (
                <li key={pool.id} className="mini-row">
                  <span className={cx('kind-pill', poolTypeClass(pool.type))}>{pool.type}</span>
                  <div className="mini-row__main">
                    <Link className="mini-row__title" to="/calendar">
                      {pool.title}
                    </Link>
                    <span className="mini-row__meta">
                      {pool.featured.length > 0 ? (
                        <Lineup ids={pool.featured} size="xs" showNames={false} />
                      ) : (
                        formatRange(pool.start, pool.end)
                      )}
                    </span>
                  </div>
                  <Countdown target={pool.end} prefix="距结束" className="mini-row__count" />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="home-features">
        <div className="section-head">
          <div>
            <h2>工具入口</h2>
            <p>想做什么，直接进</p>
          </div>
        </div>
        <div className="feature-grid">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <Link
                key={feature.to}
                to={feature.to}
                className={cx('feature-card', `feature-card--${feature.tone}`)}
              >
                <span className="feature-card__icon">
                  <Icon size={20} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.desc}</p>
                <span className="feature-card__go">
                  进入
                  <ArrowRight size={14} />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="notice">
        <Info size={16} />
        <p>
          角色图鉴（{characters.length} 名，来自青酱笔记）与公会战作业（{clanJobs.length} 条，来自踩蘑菇作业网
          {clanMeta.periodLabel}）采集于 {formatDateTime(clanMeta.fetchedAt)}。活动 {events.length} 条、卡池{' '}
          {gachaPools.length} 个整理自官方「{calendarMeta.label}」（人工校对，来源见{' '}
          <a href={calendarMeta.sourceUrl} target="_blank" rel="noreferrer">
            官方原帖
          </a>
          ）；轴表与排刀示例仍是示例数据。角色与公会战作业可运行{' '}
          <code>npm run sync:data</code> 更新；活动/卡池每次新半月刊需人工更新；排刀、轴表与提醒保存在本机浏览器。
        </p>
      </section>
    </div>
  );
}
