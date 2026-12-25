import { useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { clanJobs, clanMeta, STAGE_LABELS, STAGE_ORDER } from '../../data/clanbattle';
import { characterMap } from '../../data/characters';
import type { ClanStage } from '../../types';
import { Lineup } from '../../components/Lineup';
import { formatDateTime } from '../../lib/date';
import { cx, formatWan } from '../../lib/format';

const BOSS_NUMBERS = [1, 2, 3, 4, 5];

export function JobsTab() {
  const [boss, setBoss] = useState('all');
  const [stage, setStage] = useState('all');
  const [type, setType] = useState('all');
  const [keyword, setKeyword] = useState('');

  const stages = useMemo(
    () => STAGE_ORDER.filter((item) => clanJobs.some((job) => job.stage === item)),
    [],
  );

  const filtered = useMemo(() => {
    const tokens = keyword
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return clanJobs.filter((job) => {
      if (boss !== 'all' && job.boss !== Number(boss)) return false;
      if (stage !== 'all' && job.stage !== (stage as ClanStage)) return false;
      if (type !== 'all' && job.type !== type) return false;
      if (tokens.length === 0) return true;
      const names = job.team.map((id) => characterMap[id]?.name ?? '').join(' ');
      const text = [
        String(job.boss),
        job.stage,
        STAGE_LABELS[job.stage],
        job.type,
        job.autoMode,
        job.remain ? '尾刀' : '整刀',
        job.sn,
        job.note,
        job.source,
        names,
        ...job.videos.map((video) => video.title),
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => text.includes(token));
    });
  }, [boss, stage, type, keyword]);

  return (
    <div className="tab-panel">
      <div className="card filter-card">
        <div className="filter-row">
          <label className="field field--grow">
            <span>关键词</span>
            <div className="search-box">
              <Search size={16} />
              <input
                className="input"
                placeholder="搜角色、编号、标题（如：菲欧、E101、月面信号）"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </div>
          </label>
          <label className="field">
            <span>Boss</span>
            <select className="select" value={boss} onChange={(event) => setBoss(event.target.value)}>
              <option value="all">全部 Boss</option>
              {BOSS_NUMBERS.map((number) => (
                <option key={number} value={number}>
                  {number} 王
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>阶段</span>
            <select className="select" value={stage} onChange={(event) => setStage(event.target.value)}>
              <option value="all">全部阶段</option>
              {stages.map((item) => (
                <option key={item} value={item}>
                  {STAGE_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>类型</span>
            <select className="select" value={type} onChange={(event) => setType(event.target.value)}>
              <option value="all">全部类型</option>
              <option value="物理">物理</option>
              <option value="魔法">魔法</option>
              <option value="混编">混编</option>
            </select>
          </label>
        </div>
        <div className="filter-row__meta">
          命中 <strong>{filtered.length}</strong> / {clanJobs.length} 条作业
        </div>
        <div className="source-line">
          来源：
          <a className="text-link" href={clanMeta.sourceUrl} target="_blank" rel="noreferrer">
            {clanMeta.source} <ExternalLink size={12} />
          </a>{' '}
          · {clanMeta.periodLabel} · 数据更新于 {formatDateTime(clanMeta.dataUpdatedAt)} · 采集于{' '}
          {formatDateTime(clanMeta.fetchedAt)}
          {clanMeta.hiddenStageJobs > 0
            ? `（另有 ${clanMeta.hiddenStageJobs} 条隐藏阶段作业未导入）`
            : ''}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card empty">没有匹配的作业，换个筛选条件试试。</div>
      ) : (
        <div className="job-grid">
          {filtered.map((job) => (
            <article className="card job-card" key={job.id}>
              <div className="job-card__head">
                <div className="job-card__badges">
                  <span className="badge badge--boss">{job.boss} 王</span>
                  <span className="badge">{STAGE_LABELS[job.stage]}</span>
                  <span
                    className={cx(
                      'kind-pill',
                      job.type === '物理'
                        ? 'kind-clan'
                        : job.type === '魔法'
                          ? 'kind-limited'
                          : 'kind-pool',
                    )}
                  >
                    {job.type}
                  </span>
                  <span className="tag">{job.autoMode}</span>
                  <span className="tag">{job.remain ? '尾刀' : '整刀'}</span>
                </div>
                <div className="job-card__damage">
                  <strong>{formatWan(job.damage)}</strong>
                  <span>参考伤害</span>
                </div>
              </div>
              <Lineup ids={job.team} size="sm" />
              {job.note && <p className="job-card__note">{job.note}</p>}
              {job.videos.length > 0 && (
                <div className="job-links">
                  {job.videos.map((video, index) => (
                    <a
                      key={`${video.url}-${index}`}
                      className="job-video"
                      href={video.url}
                      target="_blank"
                      rel="noreferrer"
                      title={video.title}
                    >
                      {video.title}
                    </a>
                  ))}
                </div>
              )}
              <div className="job-card__source">
                {job.source} · 编号 {job.sn || job.id}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
