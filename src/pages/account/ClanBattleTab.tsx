import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, ShieldCheck, Sparkles, Swords, Upload, Users } from 'lucide-react';
import { Avatar } from '../../components/Avatar';
import { Modal } from '../../components/Modal';
import { bosses as catalogBosses, clanJobs as builtinJobs, STAGE_LABELS, STAGE_ORDER } from '../../data/clanbattle';
import { characterMap } from '../../data/characters';
import { loadCustomJobs, parseImportedJobs, saveCustomJobs } from '../../lib/customJobs';
import {
  evaluateTeamBox,
  lapToStage,
  planTeamClanExEquip,
  type BoxUnitBrief,
  type ClanBattleLiveData,
  type ClanBossLive,
} from '../../lib/clanprep';
import {
  exEquipCategoryName,
  exEquipRarityName,
  exEquipStatLines,
  type ExEquipData,
} from '../../lib/exequip';
import { cx, formatInt, formatWan } from '../../lib/format';
import { showToast } from '../../lib/toast';
import { apiFetch } from '../../lib/api';
import type { ClanJob, ClanStage } from '../../types';

interface ApiEnvelope<T> {
  status?: string;
  code?: string;
  message?: string;
  data?: T;
}

interface BatchExResult {
  applied: number;
  skipped: number;
  ex_equip: ExEquipData;
}

interface ClanBattleFallback {
  clan_name: string;
  clan_battle_id: number;
  clan_battle_mode: number;
  clan_battle_own_score: number;
}

const API_BASE = '/api/account';

function formatUnixShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const date = new Date(seconds < 1e12 ? seconds * 1000 : seconds);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

export function ClanBattleTab({
  units,
  fallback,
  onUnauthorized,
}: {
  units: BoxUnitBrief[];
  fallback: ClanBattleFallback;
  onUnauthorized: () => void;
}) {
  const [live, setLive] = useState<ClanBattleLiveData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [exData, setExData] = useState<ExEquipData | null>(null);
  const [exLoading, setExLoading] = useState(false);
  const [exError, setExError] = useState('');
  const [applyingEx, setApplyingEx] = useState(false);

  const [selectedBoss, setSelectedBoss] = useState<number>(1);
  const [stageFilter, setStageFilter] = useState<'all' | ClanStage>('all');
  const [onlyUsable, setOnlyUsable] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [borrowCharId, setBorrowCharId] = useState<string>('');
  const [customJobs, setCustomJobs] = useState<ClanJob[]>(() => loadCustomJobs());
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');

  const clanJobs = useMemo(() => [...customJobs, ...builtinJobs], [customJobs]);

  function handleImportJobs(): void {
    try {
      const parsed = parseImportedJobs(importText);
      if (parsed.length === 0) {
        showToast({
          title: '未解析到有效作业',
          message: '请粘贴 JSON 数组，或每行一条（如：1王 D面 物理 42000w 1346,1812,1295,1330,1351 自动）。',
          tone: 'warn',
        });
        return;
      }
      const next = [...parsed, ...customJobs];
      setCustomJobs(next);
      saveCustomJobs(next);
      setImportText('');
      setImportOpen(false);
      showToast({ title: `已导入 ${parsed.length} 条作业`, tone: 'success' });
    } catch (err) {
      showToast({
        title: '导入作业失败',
        message: err instanceof Error ? err.message : '格式解析出错',
        tone: 'warn',
      });
    }
  }

  function handleClearCustomJobs(): void {
    setCustomJobs([]);
    saveCustomJobs([]);
    setSelectedJobId('');
    showToast({ title: '已清空自定义导入的作业', tone: 'success' });
  }

  async function loadClanBattle(): Promise<void> {
    setLoading(true);
    setError('');
    let response: Response;
    try {
      response = await apiFetch(`${API_BASE}/clan_battle`, {
        method: 'GET',
      });
    } catch {
      setError('无法连接个人中心公会战接口，请稍后再试。');
      setLoading(false);
      return;
    }
    if (response.status === 401) {
      onUnauthorized();
      setLoading(false);
      return;
    }
    let payload: ApiEnvelope<ClanBattleLiveData> | null = null;
    try {
      payload = (await response.json()) as ApiEnvelope<ClanBattleLiveData>;
    } catch {
      payload = null;
    }
    if (!response.ok || !payload?.data) {
      setError(payload?.message || `读取公会战看板失败（HTTP ${response.status}）。`);
      setLoading(false);
      return;
    }
    setLive(payload.data);
    if (payload.data.detail.lap_num > 0) {
      setStageFilter(lapToStage(payload.data.detail.lap_num, payload.data.detail.period));
    }
    setLoading(false);
  }

  async function ensureExData(): Promise<void> {
    if (exData || exLoading) return;
    setExLoading(true);
    setExError('');
    try {
      const response = await apiFetch(`${API_BASE}/ex_equip`, {
        method: 'GET',
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json()) as ApiEnvelope<ExEquipData>;
      if (!response.ok || !payload?.data) {
        setExError(payload?.message || `读取 EX 装备失败（HTTP ${response.status}）。`);
        return;
      }
      setExData(payload.data);
    } catch {
      setExError('无法读取 EX 装备数据，请稍后再试。');
    } finally {
      setExLoading(false);
    }
  }

  useEffect(() => {
    void loadClanBattle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const detail = live?.detail;
  const profile = live?.profile;
  const usedUnitIds = detail?.used_unit_ids ?? [];
  const clanSupports = detail?.clan_supports ?? [];
  const viewerId = live?.viewer_id ?? 0;

  const bossCards = useMemo(() => {
    const liveByOrder = new Map<number, ClanBossLive>();
    for (const boss of detail?.bosses ?? []) {
      liveByOrder.set(boss.order_num, boss);
    }
    return [1, 2, 3, 4, 5].map((order) => {
      const catalog = catalogBosses.find((b) => b.number === order);
      const liveBoss = liveByOrder.get(order);
      return {
        order,
        name: catalog?.name ?? `${order} 王`,
        live: liveBoss,
      };
    });
  }, [detail]);

  const evaluatedJobs = useMemo(() => {
    return clanJobs
      .filter((job) => {
        if (job.boss !== selectedBoss) return false;
        if (stageFilter !== 'all' && job.stage !== stageFilter) return false;
        return true;
      })
      .map((job) => ({
        job,
        eval: evaluateTeamBox(job.team, units, usedUnitIds, clanSupports, viewerId),
      }))
      .filter((entry) => (!onlyUsable ? true : entry.eval.readyKind !== 'missing'))
      .sort((a, b) => {
        const rank = { ready: 0, borrowable: 1, missing: 2 };
        const diff = rank[a.eval.readyKind] - rank[b.eval.readyKind];
        if (diff !== 0) return diff;
        return b.job.damage - a.job.damage;
      });
  }, [clanJobs, selectedBoss, stageFilter, onlyUsable, units, usedUnitIds, clanSupports, viewerId]);

  const selectedEntry = useMemo(
    () => evaluatedJobs.find((entry) => entry.job.id === selectedJobId) ?? null,
    [evaluatedJobs, selectedJobId],
  );

  function handleSelectJob(job: ClanJob, suggestedBorrow: string | null): void {
    setSelectedJobId(job.id);
    setBorrowCharId(suggestedBorrow ?? '');
    void ensureExData();
  }

  const exPlan = useMemo(() => {
    if (!selectedEntry || !exData) return null;
    return planTeamClanExEquip(
      selectedEntry.job.team,
      exData,
      characterMap,
      borrowCharId || null,
    );
  }, [selectedEntry, exData, borrowCharId]);

  async function handleApplyBatchEx(): Promise<void> {
    if (!exPlan || exPlan.changes.length === 0) return;
    setApplyingEx(true);
    try {
      const response = await apiFetch(`${API_BASE}/ex_equip/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes: exPlan.changes }),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      let payload: ApiEnvelope<BatchExResult> | null = null;
      try {
        payload = (await response.json()) as ApiEnvelope<BatchExResult>;
      } catch {
        payload = null;
      }
      if (!response.ok || !payload?.data) {
        showToast({
          title: '一键更换会战 EX 失败',
          message: payload?.message || `修改失败（HTTP ${response.status}）。`,
          tone: 'warn',
        });
        return;
      }
      setExData(payload.data.ex_equip);
      showToast({
        title: '会战 EX 装备已就绪',
        message: `本次更换 ${payload.data.applied} 个槽位${
          payload.data.skipped > 0 ? `，${payload.data.skipped} 个槽位原本已就位` : ''
        }。`,
        tone: 'success',
      });
    } catch {
      showToast({
        title: '一键更换会战 EX 失败',
        message: '无法连接个人中心接口，请稍后再试。',
        tone: 'warn',
      });
    } finally {
      setApplyingEx(false);
    }
  }

  const clanName = profile?.clan_name || fallback.clan_name;
  const battleId = profile?.clan_battle_id || fallback.clan_battle_id;
  const ownScore = profile?.clan_battle_own_score ?? fallback.clan_battle_own_score;
  const remainingCount = detail?.remaining_count ?? -1;
  const carryOverList = detail?.carry_over ?? [];

  return (
    <div className="tab-panel">
      {/* 1. 实时看板 */}
      <section className="card cb-live-card">
        <div className="cb-live-head">
          <div>
            <h3 className="cb-live-title">
              <Swords size={18} />
              公会战实时看板
            </h3>
            <p className="account-hint">
              {clanName ? `公会：${clanName}` : '未读取到公会名（可能未加入公会）'}
              {battleId > 0 ? ` · 期次 ${formatInt(battleId)}` : ''}
              {detail?.clan_current_rank ? ` · 当前排名 第 ${formatInt(detail.clan_current_rank)} 名` : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            disabled={loading}
            onClick={() => void loadClanBattle()}
          >
            <RefreshCw size={14} />
            {loading ? '读取中…' : '刷新看板'}
          </button>
        </div>

        {error ? <p className="account-alert">{error}</p> : null}
        {detail && !detail.available && detail.error ? (
          <p className="account-hint">实时接口提示：{detail.error}</p>
        ) : null}

        <div className="account-stat-grid">
          <div className="account-stat">
            <div className="account-stat__label">当前周目 / 阶段</div>
            <div className="account-stat__value">
              {detail && detail.lap_num > 0 ? `第 ${formatInt(detail.lap_num)} 周目` : '—'}
            </div>
            {detail && detail.lap_num > 0 ? (
              <div className="account-stat__hint">
                {STAGE_LABELS[lapToStage(detail.lap_num, detail.period)]}
              </div>
            ) : null}
          </div>
          <div className="account-stat">
            <div className="account-stat__label">今日剩余整刀</div>
            <div className="account-stat__value">
              {remainingCount >= 0 ? `${remainingCount} / 3` : '—'}
            </div>
            {usedUnitIds.length > 0 ? (
              <div className="account-stat__hint">今日已用 {usedUnitIds.length} 名角色</div>
            ) : null}
          </div>
          <div className="account-stat">
            <div className="account-stat__label">补偿刀</div>
            <div className="account-stat__value">
              {carryOverList.length > 0 ? `${carryOverList.length} 刀` : '0 刀'}
            </div>
            {carryOverList.length > 0 ? (
              <div className="account-stat__hint">
                {carryOverList
                  .map((item) => `${item.order_num > 0 ? `${item.order_num}王 ` : ''}${item.remaining_time}s`)
                  .join(' / ')}
              </div>
            ) : null}
          </div>
          <div className="account-stat">
            <div className="account-stat__label">个人会战分数</div>
            <div className="account-stat__value">{formatInt(ownScore)}</div>
            {detail && detail.own_rank > 0 ? (
              <div className="account-stat__hint">会内第 {formatInt(detail.own_rank)} 名</div>
            ) : null}
          </div>
        </div>

        {/* 1~5 王血量卡片 */}
        <div className="cb-boss-grid">
          {bossCards.map(({ order, name, live: liveBoss }) => {
            const active = selectedBoss === order;
            const hpPct =
              liveBoss && liveBoss.max_hp > 0
                ? Math.max(0, Math.min(100, (liveBoss.current_hp / liveBoss.max_hp) * 100))
                : null;
            return (
              <button
                type="button"
                key={order}
                className={cx('cb-boss-card', active && 'is-active')}
                onClick={() => {
                  setSelectedBoss(order);
                  setSelectedJobId('');
                  setBorrowCharId('');
                }}
              >
                <div className="cb-boss-card__top">
                  <span className="badge badge--boss">{order} 王</span>
                  {liveBoss && liveBoss.lap_num > 0 ? (
                    <span className="cb-boss-card__lap">{liveBoss.lap_num} 周目</span>
                  ) : null}
                </div>
                <div className="cb-boss-card__name">{name}</div>
                {hpPct !== null && liveBoss ? (
                  <>
                    <div className="cb-boss-bar">
                      <span className="cb-boss-bar__fill" style={{ width: `${hpPct.toFixed(1)}%` }} />
                    </div>
                    <div className="cb-boss-card__hp">
                      <span>{formatWan(liveBoss.current_hp)}</span>
                      <span>{hpPct.toFixed(0)}%</span>
                    </div>
                    {liveBoss.trying_count > 0 ? (
                      <div className="cb-boss-card__trying">{liveBoss.trying_count} 人出刀中</div>
                    ) : null}
                  </>
                ) : (
                  <div className="cb-boss-card__idle">点击查看 {order} 王备战作业</div>
                )}
              </button>
            );
          })}
        </div>

        {detail && (detail.own_logs.length > 0 || detail.damage_history.length > 0) ? (
          <details className="cb-logs-details">
            <summary>
              最近出刀记录（个人 {detail.own_logs_total} 条 · 公会 {detail.damage_history_total} 条）
            </summary>
            <div className="cb-logs-grid">
              <div>
                <h4>我的出刀</h4>
                {detail.own_logs.length === 0 ? (
                  <p className="muted">暂无个人出刀记录。</p>
                ) : (
                  <ul className="cb-log-list">
                    {detail.own_logs.slice(0, 6).map((log) => (
                      <li key={log.mylog_id || `${log.battle_time}-${log.order_num}`}>
                        <span>
                          {log.lap_num}周目 {log.order_num}王 ·{' '}
                          <strong>{formatWan(log.total_damage)}</strong>
                        </span>
                        <span className="muted">{formatUnixShort(log.battle_time)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h4>公会近期出刀</h4>
                {detail.damage_history.length === 0 ? (
                  <p className="muted">暂无公会出刀记录。</p>
                ) : (
                  <ul className="cb-log-list">
                    {detail.damage_history.slice(0, 6).map((rec) => (
                      <li key={rec.history_id || `${rec.create_time}-${rec.viewer_id}`}>
                        <span>
                          {rec.name || `成员 ${rec.viewer_id}`} · {rec.lap_num}周目 {rec.order_num}王 ·{' '}
                          <strong>{formatWan(rec.damage)}</strong>
                          {rec.kill ? '（尾刀）' : ''}
                        </span>
                        <span className="muted">{formatUnixShort(rec.create_time)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </details>
        ) : null}
      </section>

      {/* 2. 按 Boss 一键备战 */}
      <section className="card cb-prep-card">
        <div className="cb-prep-head">
          <div>
            <h3 className="cb-live-title">
              <Sparkles size={18} />
              {selectedBoss} 王 · 一键备战
            </h3>
            <p className="account-hint">
              自动核对你的 Box 与今日已用角色；选中一套作业后，可查看公会可借支援并一键换好 5 人会战 EX 装备。
            </p>
          </div>
          <div className="cb-prep-filters">
            <select
              className="select"
              aria-label="筛选阶段"
              value={stageFilter}
              onChange={(event) => setStageFilter(event.target.value as 'all' | ClanStage)}
            >
              <option value="all">全部阶段</option>
              {STAGE_ORDER.map((stage) => (
                <option key={stage} value={stage}>
                  {STAGE_LABELS[stage]}
                </option>
              ))}
            </select>
            <label className="account-ex-detail-switch">
              <input
                type="checkbox"
                checked={onlyUsable}
                onChange={(event) => setOnlyUsable(event.target.checked)}
              />
              <span>仅看可出 / 可借</span>
            </label>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => setImportOpen(true)}
            >
              <Upload size={14} />
              导入作业{customJobs.length > 0 ? ` (${customJobs.length})` : ''}
            </button>
          </div>
        </div>

        {evaluatedJobs.length === 0 ? (
          <p className="account-empty">
            当前没有 {selectedBoss} 王作业。点击右上角「导入作业」即可粘贴你自己的刀表或 JSON。
          </p>
        ) : (
          <div className="cb-job-list">
            {evaluatedJobs.map(({ job, eval: evaluation }) => {
              const isSelected = selectedJobId === job.id;
              return (
                <article
                  key={job.id}
                  className={cx('cb-job-item', isSelected && 'is-selected')}
                >
                  <div className="cb-job-item__top">
                    <div className="job-card__badges">
                      <span className="badge badge--boss">{job.boss} 王</span>
                      <span className="badge">{job.stage}面</span>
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
                      {job.remain ? <span className="tag">尾刀</span> : null}
                      {evaluation.readyKind === 'ready' ? (
                        <span className="cb-ready-pill cb-ready-pill--ok">Box 齐备</span>
                      ) : evaluation.readyKind === 'borrowable' ? (
                        <span className="cb-ready-pill cb-ready-pill--borrow">借 1 人可出</span>
                      ) : (
                        <span className="cb-ready-pill cb-ready-pill--miss">
                          缺/已用 {evaluation.needBorrowCount} 人
                        </span>
                      )}
                    </div>
                    <div className="cb-job-item__right">
                      <div className="job-card__damage">
                        <strong>{formatWan(job.damage)}</strong>
                        <span>{job.sn || job.id}</span>
                      </div>
                      <button
                        type="button"
                        className={cx('btn btn-sm', isSelected ? 'btn-primary' : 'btn-soft')}
                        onClick={() =>
                          handleSelectJob(job, evaluation.suggestedBorrowCharId)
                        }
                      >
                        {isSelected ? '正在备战' : '备战此阵容'}
                      </button>
                    </div>
                  </div>

                  {/* 5 人 Box 核对条 */}
                  <div className="cb-team-check">
                    {evaluation.members.map((member) => {
                      const char = characterMap[member.charId];
                      return (
                        <div
                          key={member.charId}
                          className={cx(
                            'cb-member-chip',
                            !member.owned && 'is-missing',
                            member.usedToday && 'is-used',
                          )}
                        >
                          {char ? (
                            <Avatar char={char} size="sm" />
                          ) : (
                            <span className="avatar avatar--sm account-avatar--missing">?</span>
                          )}
                          <div className="cb-member-chip__info">
                            <div className="cb-member-chip__name">
                              {char?.name ?? `角色 ${member.charId}`}
                            </div>
                            <div className="cb-member-chip__meta">
                              {!member.owned ? (
                                <span className="cb-tag-miss">未持有</span>
                              ) : member.usedToday ? (
                                <span className="cb-tag-used">今日已用</span>
                              ) : (
                                <span>
                                  Lv.{member.boxUnit?.level ?? 0} · ★{member.boxUnit?.rarity ?? 0} · R
                                  {member.boxUnit?.rank ?? 0}
                                </span>
                              )}
                              {member.supports.length > 0 ? (
                                <span className="cb-tag-sup">
                                  公会可借 {member.supports.length}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {job.videos.length > 0 ? (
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
                          {video.title} <ExternalLink size={11} />
                        </a>
                      ))}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. 选中作业后的备战面板（借支援 + 一键换会战 EX） */}
      {selectedEntry ? (
        <section className="card cb-action-panel">
          <div className="cb-prep-head">
            <div>
              <h3 className="cb-live-title">
                <ShieldCheck size={18} />
                备战方案：{selectedEntry.job.boss} 王 · {selectedEntry.job.sn || selectedEntry.job.id}
              </h3>
              <p className="account-hint">
                先选择需要借用的支援位（可选），再核对下方自动规划的「会战 EX 装备」方案并一键应用。
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={applyingEx || exLoading || !exPlan || exPlan.changes.length === 0}
              onClick={() => void handleApplyBatchEx()}
            >
              {applyingEx
                ? '正在批量更换…'
                : exPlan && exPlan.changes.length > 0
                  ? `一键换好会战 EX（${exPlan.changes.length} 处变动）`
                  : '会战 EX 已全部就位'}
            </button>
          </div>

          {/* 3.1 公会可借支援 */}
          <div className="cb-subblock">
            <h4 className="cb-subblock__title">
              <Users size={15} />
              公会可借支援（点击选择本刀要借的角色）
            </h4>
            {detail?.clan_supports_error ? (
              <p className="account-hint">
                读取公会支援列表失败：{detail.clan_supports_error}（非会战期游戏服务器可能不返回此列表）。
              </p>
            ) : null}
            <div className="cb-borrow-row">
              <button
                type="button"
                className={cx('btn btn-sm', !borrowCharId ? 'btn-primary' : 'btn-soft')}
                onClick={() => setBorrowCharId('')}
              >
                全部自出（不借人）
              </button>
              {selectedEntry.eval.members.map((member) => {
                const char = characterMap[member.charId];
                const active = borrowCharId === member.charId;
                return (
                  <button
                    type="button"
                    key={member.charId}
                    className={cx('btn btn-sm', active ? 'btn-primary' : 'btn-soft')}
                    onClick={() => setBorrowCharId(member.charId)}
                  >
                    借 {char?.name ?? member.charId}
                    {member.supports.length > 0 ? ` (${member.supports.length})` : ''}
                  </button>
                );
              })}
            </div>

            {borrowCharId ? (
              <div className="cb-support-matches">
                {(() => {
                  const target = selectedEntry.eval.members.find((m) => m.charId === borrowCharId);
                  const list = target?.supports ?? [];
                  if (list.length === 0) {
                    return (
                      <p className="account-hint">
                        公会会战支援列表里暂未匹配到「{characterMap[borrowCharId]?.name ?? borrowCharId}」，
                        可在群里喊公会成员挂上支援。
                      </p>
                    );
                  }
                  return list.map((sup) => (
                    <div
                      key={`${sup.owner_viewer_id}-${sup.unit_id}-${sup.position}`}
                      className="cb-support-pill"
                    >
                      <strong>{sup.owner_name || `成员 ${sup.owner_viewer_id}`}</strong>
                      <span>
                        Lv.{sup.level} · ★{sup.rarity} · R{sup.rank}
                        {sup.power > 0 ? ` · 战力 ${formatInt(sup.power)}` : ''}
                      </span>
                    </div>
                  ));
                })()}
              </div>
            ) : null}
          </div>

          {/* 3.2 会战 EX 装备批量规划预览 */}
          <div className="cb-subblock">
            <h4 className="cb-subblock__title">会战 EX 装备方案预览</h4>
            {exLoading ? <p className="muted">正在读取你的 EX 装备与背包…</p> : null}
            {exError ? <p className="account-alert">{exError}</p> : null}
            {exPlan && exData ? (
              <>
                <p className="account-hint">
                  共规划 {exPlan.units.length} 名自出角色：需更换{' '}
                  <strong>{exPlan.changes.length}</strong> 个槽位，保持不动 {exPlan.keepCount} 个
                  {exPlan.lockedCount > 0 ? `，会战锁定 ${exPlan.lockedCount} 个` : ''}。
                  点击上方「一键换好会战 EX」将在单次游戏登录中完成全部换装。
                </p>
                <div className="cb-ex-plan-grid">
                  {exPlan.units.map((unitPlan) => {
                    const char = characterMap[unitPlan.charId];
                    return (
                      <div key={unitPlan.unitId} className="cb-ex-unit">
                        <div className="cb-ex-unit__head">
                          {char ? <Avatar char={char} size="sm" /> : null}
                          <strong>{char?.name ?? `角色 ${unitPlan.charId}`}</strong>
                          <span className="muted">{char?.attackType ?? ''}</span>
                        </div>
                        <div className="cb-ex-unit__slots">
                          {unitPlan.slots.map((slot) => {
                            const catName = exEquipCategoryName(exData.categories, slot.slotCategory);
                            const targetStat = slot.targetItem
                              ? exEquipStatLines(slot.targetItem)[0]?.text ?? ''
                              : '';
                            const movedChar = slot.movedFromUnitId
                              ? characterMap[String(Math.floor(slot.movedFromUnitId / 100))]?.name ??
                                `角色 ${Math.floor(slot.movedFromUnitId / 100)}`
                              : '';
                            return (
                              <div
                                key={slot.slot}
                                className={cx(
                                  'cb-ex-slot',
                                  slot.status === 'change' && 'is-change',
                                  slot.status === 'locked' && 'is-locked',
                                )}
                              >
                                <div className="cb-ex-slot__head">
                                  <span>
                                    槽{slot.slot} · {catName}
                                  </span>
                                  <span className="cb-ex-slot__badge">
                                    {slot.status === 'change'
                                      ? '将更换'
                                      : slot.status === 'locked'
                                        ? '锁定'
                                        : slot.status === 'keep'
                                          ? '已就位'
                                          : '无可用'}
                                  </span>
                                </div>
                                <div className="cb-ex-slot__name">
                                  {slot.targetItem ? (
                                    <>
                                      <span className={`ex-rarity ex-rarity--${slot.targetItem.rarity}`}>
                                        {exEquipRarityName(slot.targetItem.rarity) || 'EX'}
                                      </span>
                                      <span>{slot.targetItem.name || `EX ${slot.targetItem.ex_equipment_id}`}</span>
                                    </>
                                  ) : (
                                    <span className="muted">空</span>
                                  )}
                                </div>
                                {targetStat ? <div className="cb-ex-slot__stat">{targetStat}</div> : null}
                                {movedChar ? (
                                  <div className="cb-ex-slot__move">将从「{movedChar}」移过来</div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="导入自定义公会战作业" wide>
        <div className="account-login-form">
          <p className="account-hint">
            支持粘贴 JSON（<code>ClanJob[]</code>）或逐行文本（每行一条，用 4 位角色 ID，例如：
            <code>1王 D面 物理 42000w 1346,1812,1295,1330,1351 自动</code>）。数据仅保存在本机浏览器/App 中。
          </p>
          <textarea
            className="input"
            rows={8}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
            placeholder={'1王 D面 物理 42000w 1346,1812,1295,1330,1351 自动\n2王 D面 魔法 38000w 1071,1295,1330,1351,1043 半自动'}
          />
          <div className="account-login-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!importText.trim()}
              onClick={handleImportJobs}
            >
              确认导入
            </button>
            {customJobs.length > 0 ? (
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={handleClearCustomJobs}
              >
                清空已导入 ({customJobs.length})
              </button>
            ) : null}
          </div>
        </div>
      </Modal>
    </div>
  );
}
