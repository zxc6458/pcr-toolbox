import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Copy, Info, Star, Users } from 'lucide-react';
import { characters as staticCharacters } from '../data/characters';
import { equipmentRules, starSteps } from '../data/rules';
import { Avatar } from '../components/Avatar';
import { PageHeader } from '../components/PageHeader';
import { calcRankPlan, calcStarPlan } from '../lib/calc';
import { cx } from '../lib/format';
import { showToast } from '../lib/toast';
import type { Character } from '../types';

const MASTER_CACHE_KEY = 'pcr.officialMasterChars.v1';

function loadAvailableCharacters(): Character[] {
  const byId = new Map<string, Character>();
  for (const item of staticCharacters) {
    byId.set(item.id, item);
  }
  try {
    const raw = window.localStorage.getItem(MASTER_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { characters?: Character[] };
      if (parsed && Array.isArray(parsed.characters)) {
        for (const item of parsed.characters) {
          if (item && item.id) byId.set(item.id, item);
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return [...byId.values()];
}

function positionClass(position: string): string {
  if (position === '前卫') return 'front';
  if (position === '中卫') return 'mid';
  return 'back';
}

export function CalculatorPage() {
  const [params, setParams] = useSearchParams();
  const characters = useMemo(() => loadAvailableCharacters(), []);
  const requestedId = params.get('char');
  const selected =
    (requestedId ? characters.find((c) => c.id === requestedId) : undefined) ?? characters[0] ?? null;

  const maxRank = equipmentRules.maxRank;
  const [fromStar, setFromStar] = useState<number>(3);
  const [toStar, setToStar] = useState(5);
  const [fromRank, setFromRank] = useState(Math.min(8, maxRank - 1));
  const [toRank, setToRank] = useState(maxRank);

  useEffect(() => {
    setFromStar(3);
    setToStar(5);
  }, [selected?.id]);

  const starPlan = useMemo(
    () => calcStarPlan(starSteps, fromStar, toStar),
    [fromStar, toStar],
  );
  const rankPlan = useMemo(
    () => calcRankPlan(equipmentRules.ranks, fromRank, toRank),
    [fromRank, toRank],
  );

  if (!selected) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="CALCULATOR"
          title="培养计算器"
          desc="选择角色，估算升星碎片与 Rank 装备需求。"
        />
        <section className="card empty">
          <p>当前还没有角色数据。请先前往「角色图鉴」同步国服官方主数据后再使用培养计算器。</p>
          <div style={{ marginTop: 12 }}>
            <Link to="/characters" className="btn btn-primary btn-sm">
              <Users size={15} />
              前往角色图鉴
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const selectCharacter = (id: string) => {
    setParams({ char: id }, { replace: true });
  };

  const handleFromStar = (value: number) => {
    setFromStar(value);
    if (toStar <= value) setToStar(Math.min(5, value + 1));
  };

  const handleFromRank = (value: number) => {
    setFromRank(value);
    if (toRank <= value) setToRank(Math.min(maxRank, value + 1));
  };

  const starPresets = [
    { label: '1★ → 5★', from: 1, to: 5 },
    { label: '3★ → 5★', from: 3, to: 5 },
    { label: '4★ → 5★', from: 4, to: 5 },
  ];

  const copySummary = async () => {
    const breakdown = starPlan.breakdown
      .map((step) => `${step.from}→${step.to} ${step.shards}`)
      .join('，');
    const ranks = rankPlan.byRank.map((rule) => `R${rule.rank}×${rule.pieces}`).join('、');
    const text = [
      `【${selected.name}】培养清单（示例数据）`,
      `星级：${fromStar}★ → ${toStar}★，记忆碎片 ${starPlan.total} 片${
        breakdown ? `（${breakdown}）` : ''
      }`,
      `Rank：R${fromRank} → R${toRank}，装备 ${rankPlan.totalPieces} 件${
        ranks ? `（${ranks}）` : ''
      }`,
    ].join('\n');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      showToast({ title: '已复制培养清单', message: `${selected.name} · ${starPlan.total} 碎片 / ${rankPlan.totalPieces} 件装备`, tone: 'success' });
    } catch {
      showToast({ title: '复制失败', message: '浏览器未授权剪贴板，请手动选择文本复制。', tone: 'warn' });
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="CALCULATOR"
        title="培养计算器"
        desc="选择角色，估算升星碎片与 Rank 装备需求。规则为示例数值，可在 src/data/rules.ts 中调整。"
      />

      <div className="calc-layout">
        <div className="calc-main stack">
          <section className="card">
            <div className="card-section-head">
              <h2>选择角色</h2>
              <span className="muted">数据来自角色图鉴</span>
            </div>
            <div className="char-picker">
              <Avatar char={selected} size="lg" />
              <div className="char-picker__body">
                <label className="field">
                  <span>角色</span>
                  <select
                    className="select select--wide"
                    value={selected.id}
                    onChange={(event) => selectCharacter(event.target.value)}
                  >
                    {characters.map((character) => (
                      <option key={character.id} value={character.id}>
                        {character.name}（{character.attribute} · {character.position} · {character.role}）
                      </option>
                    ))}
                  </select>
                </label>
                <div className="char-picker__meta">
                  <span className={cx('attr-pill', `attr-${selected.attribute}`)}>{selected.attribute}</span>
                  <span className="tag">{selected.attackType}</span>
                  <span className="tag">{selected.role}</span>
                  <span className={cx('pos-pill', `pos-pill--${positionClass(selected.position)}`)}>
                    {selected.position}
                  </span>
                  <span className="muted">#{selected.id}</span>
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-section-head">
              <h2>
                <Star size={17} />
                星级培养
              </h2>
              <span className="muted">记忆碎片</span>
            </div>
            <div className="calc-controls">
              <label className="field">
                <span>当前星级</span>
                <select
                  className="select"
                  value={fromStar}
                  onChange={(event) => handleFromStar(Number(event.target.value))}
                >
                  {[1, 2, 3, 4].map((star) => (
                    <option key={star} value={star}>
                      {star}★
                    </option>
                  ))}
                </select>
              </label>
              <span className="calc-arrow">→</span>
              <label className="field">
                <span>目标星级</span>
                <select
                  className="select"
                  value={toStar}
                  onChange={(event) => setToStar(Number(event.target.value))}
                >
                  {Array.from({ length: 5 - fromStar }, (_, index) => fromStar + 1 + index).map(
                    (star) => (
                      <option key={star} value={star}>
                        {star}★
                      </option>
                    ),
                  )}
                </select>
              </label>
              <div className="preset-row">
                {starPresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={cx('preset-btn', fromStar === preset.from && toStar === preset.to && 'is-active')}
                    onClick={() => {
                      setFromStar(preset.from);
                      setToStar(preset.to);
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="calc-result">
              <div className="calc-result__big">
                <strong>{starPlan.total}</strong>
                <span>记忆碎片</span>
              </div>
              <div className="calc-result__detail">
                {starPlan.breakdown.length > 0 ? (
                  starPlan.breakdown.map((step) => (
                    <span className="calc-step" key={step.from}>
                      {step.from}★ → {step.to}★：<strong>{step.shards}</strong> 片
                    </span>
                  ))
                ) : (
                  <span className="muted">目标星级需高于当前星级。</span>
                )}
              </div>
            </div>
            <p className="calc-note">
              <Info size={14} />
              升星碎片按阶段累加（1→2、2→3、3→4、4→5），数值从规则文件读取。
            </p>
          </section>

          <section className="card">
            <div className="card-section-head">
              <h2>装备 / Rank</h2>
              <span className="muted">每阶 6 件（示例模板）</span>
            </div>
            <div className="calc-controls">
              <label className="field">
                <span>当前 Rank</span>
                <select
                  className="select"
                  value={fromRank}
                  onChange={(event) => handleFromRank(Number(event.target.value))}
                >
                  {Array.from({ length: maxRank - 1 }, (_, index) => index + 1).map((rank) => (
                    <option key={rank} value={rank}>
                      R{rank}
                    </option>
                  ))}
                </select>
              </label>
              <span className="calc-arrow">→</span>
              <label className="field">
                <span>目标 Rank</span>
                <select
                  className="select"
                  value={toRank}
                  onChange={(event) => setToRank(Number(event.target.value))}
                >
                  {Array.from({ length: maxRank - fromRank }, (_, index) => fromRank + 1 + index).map(
                    (rank) => (
                      <option key={rank} value={rank}>
                        R{rank}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>

            <div className="calc-result">
              <div className="calc-result__big">
                <strong>{rankPlan.totalPieces}</strong>
                <span>装备件数</span>
              </div>
              <div className="calc-result__detail">
                {rankPlan.byRank.length > 0 ? (
                  rankPlan.byRank.map((rule) => (
                    <span className="calc-step" key={rule.rank}>
                      {rule.label}：<strong>{rule.pieces}</strong> 件
                    </span>
                  ))
                ) : (
                  <span className="muted">目标 Rank 需高于当前 Rank。</span>
                )}
              </div>
            </div>
            <p className="calc-note">
              <Info size={14} />
              演示版按“每提升 1 阶需要该阶 6 件”的通用模板计算，不区分角色专属装备。
            </p>
          </section>
        </div>

        <aside className="calc-aside">
          <section className="card summary-card">
            <div className="summary-card__head">
              <Avatar char={selected} size="md" />
              <div>
                <h2>{selected.name}</h2>
                <div className="char-picker__meta">
                  <span className={cx('attr-pill', `attr-${selected.attribute}`)}>{selected.attribute}</span>
                  <span className="tag">{selected.attackType}</span>
                  <span className="muted">#{selected.id}</span>
                </div>
              </div>
            </div>
            <dl className="summary-list">
              <div>
                <dt>星级</dt>
                <dd>
                  {fromStar}★ → {toStar}★
                </dd>
              </div>
              <div>
                <dt>记忆碎片</dt>
                <dd>{starPlan.total} 片</dd>
              </div>
              <div>
                <dt>Rank</dt>
                <dd>
                  R{fromRank} → R{toRank}
                </dd>
              </div>
              <div>
                <dt>装备</dt>
                <dd>{rankPlan.totalPieces} 件</dd>
              </div>
            </dl>
            <button type="button" className="btn btn-primary btn-block" onClick={copySummary}>
              <Copy size={16} />
              复制培养清单
            </button>
            <Link className="btn btn-soft btn-block" to="/characters">
              <Users size={16} />
              查看角色图鉴
            </Link>
            <p className="calc-note">数值为示例规则，具体以游戏内为准。</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
