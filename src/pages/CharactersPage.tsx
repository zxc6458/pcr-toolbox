import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, Database, ExternalLink, RefreshCw, Search } from 'lucide-react';
import {
  allAttackTypes,
  allAttributes,
  allLimitedTypes,
  allPositions,
  allRoles,
  characters as staticCharacters,
  weapon1Label,
  weapon2Label,
} from '../data/characters';
import type { AttackType, Attribute, Character, CharacterRole, LimitedType, Position } from '../types';
import { Avatar } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { cx } from '../lib/format';
import { showToast } from '../lib/toast';

interface CharacterEntry extends Character {
  comment?: string;
}

interface OfficialMasterPayload {
  manifest_ver: string;
  fetched_at: string;
  total: number;
  characters: CharacterEntry[];
}

interface BoxOverlayUnit {
  char_id: number;
  level: number;
  rarity: number;
  rank: number;
}

const MASTER_CACHE_KEY = 'pcr.officialMasterChars.v1';
const BOX_CACHE_KEY = 'pcr.boxOverlay.v1';

function loadCachedMaster(): OfficialMasterPayload | null {
  try {
    const raw = window.localStorage.getItem(MASTER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfficialMasterPayload;
    if (parsed && Array.isArray(parsed.characters)) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function loadCachedBox(): Record<string, BoxOverlayUnit> | null {
  try {
    const raw = window.localStorage.getItem(BOX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, BoxOverlayUnit>;
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // ignore
  }
  return null;
}

type OwnershipFilter = 'all' | 'owned' | 'unowned';

type AttributeFilter = 'all' | Attribute;
type AttackFilter = 'all' | AttackType;
type RoleFilter = 'all' | CharacterRole;
type PositionFilter = 'all' | Position;
type LimitedFilter = 'all' | LimitedType;
type TriFilter = 'all' | 'yes' | 'no';
type Weapon1Filter = 'all' | '0' | '1' | '2';
type Weapon2Filter = 'all' | '0' | '1';

function positionClass(position: Position): string {
  if (position === '前卫') return 'front';
  if (position === '中卫') return 'mid';
  return 'back';
}

export function CharactersPage() {
  const [keyword, setKeyword] = useState('');
  const [attribute, setAttribute] = useState<AttributeFilter>('all');
  const [attackType, setAttackType] = useState<AttackFilter>('all');
  const [role, setRole] = useState<RoleFilter>('all');
  const [position, setPosition] = useState<PositionFilter>('all');
  const [limitedType, setLimitedType] = useState<LimitedFilter>('all');
  const [sixStar, setSixStar] = useState<TriFilter>('all');
  const [weapon1, setWeapon1] = useState<Weapon1Filter>('all');
  const [weapon2, setWeapon2] = useState<Weapon2Filter>('all');
  const [ownership, setOwnership] = useState<OwnershipFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [masterData, setMasterData] = useState<OfficialMasterPayload | null>(() => loadCachedMaster());
  const [boxMap, setBoxMap] = useState<Record<string, BoxOverlayUnit> | null>(() => loadCachedBox());
  const [syncingMaster, setSyncingMaster] = useState(false);
  const [syncingBox, setSyncingBox] = useState(false);

  const characters = useMemo<CharacterEntry[]>(() => {
    const baseById = new Map<string, CharacterEntry>();
    for (const item of staticCharacters) {
      baseById.set(item.id, { ...item });
    }
    if (masterData) {
      for (const official of masterData.characters) {
        const existing = baseById.get(official.id);
        if (existing) {
          baseById.set(official.id, {
            ...existing,
            name: official.name || existing.name,
            attribute: official.attribute || existing.attribute,
            comment: official.comment || existing.comment,
          });
        } else {
          baseById.set(official.id, official);
        }
      }
    }
    return [...baseById.values()].sort(
      (a, b) =>
        (b.implementDate || '').localeCompare(a.implementDate || '') ||
        Number(b.id) - Number(a.id),
    );
  }, [masterData]);

  async function syncOfficialMaster(): Promise<void> {
    setSyncingMaster(true);
    try {
      const response = await fetch('/api/master/characters', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        data?: OfficialMasterPayload;
      } | null;
      if (!response.ok || !payload?.data) {
        showToast({
          title: '同步国服官方主数据失败',
          message: payload?.message || `读取失败（HTTP ${response.status}）。`,
          tone: 'warn',
        });
        return;
      }
      setMasterData(payload.data);
      try {
        window.localStorage.setItem(MASTER_CACHE_KEY, JSON.stringify(payload.data));
      } catch {
        // ignore
      }
      showToast({
        title: '已同步国服官方 master.mdb',
        message: `版本 ${payload.data.manifest_ver}，共解析 ${payload.data.total} 名国服官方角色与简介。`,
        tone: 'success',
      });
    } catch {
      showToast({
        title: '同步国服官方主数据失败',
        message: '无法连接后端接口，请确认后端服务正在运行。',
        tone: 'warn',
      });
    } finally {
      setSyncingMaster(false);
    }
  }

  async function syncMyBox(): Promise<void> {
    setSyncingBox(true);
    try {
      const response = await fetch('/api/account/data', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (response.status === 401) {
        showToast({
          title: '请先登录个人中心',
          message: '请先在左侧「个人中心」登录账号，再同步你的角色 Box。',
          tone: 'warn',
        });
        return;
      }
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        data?: { box?: { units?: BoxOverlayUnit[] } };
      } | null;
      const units = payload?.data?.box?.units;
      if (!response.ok || !Array.isArray(units)) {
        showToast({
          title: '同步我的 Box 失败',
          message: payload?.message || `读取失败（HTTP ${response.status}）。`,
          tone: 'warn',
        });
        return;
      }
      const next: Record<string, BoxOverlayUnit> = {};
      for (const u of units) {
        next[String(u.char_id)] = {
          char_id: u.char_id,
          level: u.level,
          rarity: u.rarity,
          rank: u.rank,
        };
      }
      setBoxMap(next);
      try {
        window.localStorage.setItem(BOX_CACHE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      showToast({
        title: '已叠加你的游戏 Box',
        message: `已读取 ${units.length} 名已持有角色，可直接按持有状态筛选。`,
        tone: 'success',
      });
    } catch {
      showToast({
        title: '同步我的 Box 失败',
        message: '无法连接后端接口，请稍后再试。',
        tone: 'warn',
      });
    } finally {
      setSyncingBox(false);
    }
  }

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    const tokens = query.split(/\s+/).filter(Boolean);
    return characters.filter((character) => {
      if (attribute !== 'all' && character.attribute !== attribute) return false;
      if (attackType !== 'all' && character.attackType !== attackType) return false;
      if (role !== 'all' && character.role !== role) return false;
      if (position !== 'all' && character.position !== position) return false;
      if (limitedType !== 'all' && character.limitedType !== limitedType) return false;
      if (sixStar !== 'all' && character.sixStar !== (sixStar === 'yes')) return false;
      if (weapon1 !== 'all' && character.weapon1 !== Number(weapon1)) return false;
      if (weapon2 !== 'all' && character.weapon2 !== Number(weapon2)) return false;
      if (boxMap && ownership === 'owned' && !boxMap[character.id]) return false;
      if (boxMap && ownership === 'unowned' && boxMap[character.id]) return false;
      if (tokens.length === 0) return true;
      const text = [
        character.id,
        character.name,
        character.nameJp,
        character.attribute,
        character.attackType,
        character.role,
        character.position,
        character.limitedType,
        character.comment ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => text.includes(token));
    });
  }, [
    characters,
    keyword,
    attribute,
    attackType,
    role,
    position,
    limitedType,
    sixStar,
    weapon1,
    weapon2,
    boxMap,
    ownership,
  ]);

  const selected = selectedId ? characters.find((character) => character.id === selectedId) ?? null : null;
  const ownedCount = boxMap ? characters.filter((c) => Boolean(boxMap[c.id])).length : 0;

  return (
    <div className="page">
      <PageHeader
        eyebrow="CHARACTERS"
        title="角色图鉴"
        desc="支持同步国服官方 master.mdb（获取最新角色名与官方简介）并叠加你的游戏 Box 持有状态与练度。"
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            disabled={syncingMaster}
            onClick={() => void syncOfficialMaster()}
          >
            <Database size={14} />
            {syncingMaster ? '正在拉取官方主数据…' : masterData ? `更新官方主数据 (${masterData.manifest_ver})` : '同步国服官方主数据'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={syncingBox}
            onClick={() => void syncMyBox()}
          >
            <RefreshCw size={14} />
            {syncingBox ? '正在同步 Box…' : boxMap ? `刷新我的 Box (${ownedCount}/${characters.length})` : '同步我的 Box'}
          </button>
        </div>
      </PageHeader>

      <div className="card filter-card">
        <div className="filter-row">
          <label className="field field--grow">
            <span>搜索</span>
            <div className="search-box">
              <Search size={16} />
              <input
                className="input"
                placeholder="角色名 / 日文名 / ID（如：真琴、1043、圣诞节）"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </div>
          </label>
          <label className="field">
            <span>属性</span>
            <select
              className="select"
              value={attribute}
              onChange={(event) => setAttribute(event.target.value as AttributeFilter)}
            >
              <option value="all">全部属性</option>
              {allAttributes.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>类型</span>
            <select
              className="select"
              value={attackType}
              onChange={(event) => setAttackType(event.target.value as AttackFilter)}
            >
              <option value="all">全部类型</option>
              {allAttackTypes.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>定位</span>
            <select
              className="select"
              value={role}
              onChange={(event) => setRole(event.target.value as RoleFilter)}
            >
              <option value="all">全部定位</option>
              {allRoles.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>站位</span>
            <select
              className="select"
              value={position}
              onChange={(event) => setPosition(event.target.value as PositionFilter)}
            >
              <option value="all">全部站位</option>
              {allPositions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="filter-row">
          <label className="field">
            <span>获取类型</span>
            <select
              className="select"
              value={limitedType}
              onChange={(event) => setLimitedType(event.target.value as LimitedFilter)}
            >
              <option value="all">全部获取类型</option>
              {allLimitedTypes.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>★6 解放</span>
            <select
              className="select"
              value={sixStar}
              onChange={(event) => setSixStar(event.target.value as TriFilter)}
            >
              <option value="all">全部</option>
              <option value="yes">已解放</option>
              <option value="no">未解放</option>
            </select>
          </label>
          <label className="field">
            <span>专武 1</span>
            <select
              className="select"
              value={weapon1}
              onChange={(event) => setWeapon1(event.target.value as Weapon1Filter)}
            >
              <option value="all">全部</option>
              <option value="0">未实装</option>
              <option value="1">已实装</option>
              <option value="2">SP</option>
            </select>
          </label>
          <label className="field">
            <span>专武 2</span>
            <select
              className="select"
              value={weapon2}
              onChange={(event) => setWeapon2(event.target.value as Weapon2Filter)}
            >
              <option value="all">全部</option>
              <option value="0">未实装</option>
              <option value="1">已实装</option>
            </select>
          </label>
          {boxMap ? (
            <label className="field">
              <span>Box 持有</span>
              <select
                className="select"
                value={ownership}
                onChange={(event) => setOwnership(event.target.value as OwnershipFilter)}
              >
                <option value="all">全部 ({characters.length})</option>
                <option value="owned">已持有 ({ownedCount})</option>
                <option value="unowned">未持有 ({characters.length - ownedCount})</option>
              </select>
            </label>
          ) : null}
        </div>

        <div className="filter-row__meta">
          显示 <strong>{filtered.length}</strong> / {characters.length} 位角色
          {masterData ? ` · 已合并国服官方 master.mdb (${masterData.manifest_ver})` : ''}
          {' · '}基础图鉴来自{' '}
          <a className="text-link" href="https://priwiki.aochan.top/characters" target="_blank" rel="noreferrer">
            青酱笔记
          </a>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card empty">没有匹配的角色，换个关键词或筛选条件试试。</div>
      ) : (
        <div className="char-grid">
          {filtered.map((character) => (
            <button
              type="button"
              key={character.id}
              className="char-card"
              onClick={() => setSelectedId(character.id)}
              aria-label={`查看 ${character.name} 详情`}
            >
              <span className="char-card__top">
                <Avatar char={character} size="md" />
                <span className="char-card__title">
                  <span className="char-card__name">
                    {character.name}
                    {character.limitedType !== '常驻角色' && (
                      <span className="tag tag--limited">{character.limitedType}</span>
                    )}
                  </span>
                  <span className="char-card__sub">
                    #{character.id} · {character.nameJp}
                  </span>
                </span>
              </span>
              <span className="char-card__meta">
                <span className={cx('attr-pill', `attr-${character.attribute}`)}>{character.attribute}</span>
                <span className="tag">{character.attackType}</span>
                <span className="tag">{character.role}</span>
                <span className={cx('pos-pill', `pos-pill--${positionClass(character.position)}`)}>
                  {character.position}
                </span>
              </span>
              <span className="char-card__traits">
                {boxMap ? (
                  boxMap[character.id] ? (
                    <span className="cb-ready-pill cb-ready-pill--ok">
                      已持有 Lv.{boxMap[character.id].level} · ★{boxMap[character.id].rarity} · R
                      {boxMap[character.id].rank}
                    </span>
                  ) : (
                    <span className="trait">未持有</span>
                  )
                ) : null}
                {character.sixStar && <span className="trait">★6 已解放</span>}
                <span className="trait">专武1 {weapon1Label(character.weapon1)}</span>
                <span className="trait">专武2 {weapon2Label(character.weapon2)}</span>
                <span className="trait">实装 {character.implementDate}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        title={selected?.name ?? ''}
        wide
      >
        {selected && (
          <div className="char-detail">
            <div className="char-detail__hero">
              <Avatar char={selected} size="xl" />
              <div className="char-detail__info">
                <div className="char-detail__name">
                  <h3>{selected.name}</h3>
                  <span className="tag">{selected.limitedType}</span>
                </div>
                <div className="char-detail__sub">
                  {selected.nameJp} · ID {selected.id}
                </div>
                <div className="char-card__meta">
                  <span className={cx('attr-pill', `attr-${selected.attribute}`)}>{selected.attribute}</span>
                  <span className="tag">{selected.attackType}</span>
                  <span className="tag">{selected.role}</span>
                  <span className={cx('pos-pill', `pos-pill--${positionClass(selected.position)}`)}>
                    {selected.position}
                  </span>
                </div>
                <div className="tag-row">
                  <span className="trait">{selected.sixStar ? '★6 已解放' : '★6 未解放'}</span>
                  <span className="trait">专武 1：{weapon1Label(selected.weapon1)}</span>
                  <span className="trait">专武 2：{weapon2Label(selected.weapon2)}</span>
                  <span className="trait">实装 {selected.implementDate}</span>
                </div>
              </div>
            </div>

            {boxMap && boxMap[selected.id] ? (
              <div className="detail-block">
                <h4>我的 Box 练度</h4>
                <p>
                  已持有 · Lv.{boxMap[selected.id].level} · ★{boxMap[selected.id].rarity} · Rank{' '}
                  {boxMap[selected.id].rank}
                </p>
              </div>
            ) : null}

            {selected.comment ? (
              <div className="detail-block">
                <h4>国服官方简介（master.mdb）</h4>
                <p style={{ whiteSpace: 'pre-line' }}>{selected.comment}</p>
              </div>
            ) : null}

            <div className="detail-block">
              <h4>数据来源</h4>
              <p>
                {masterData
                  ? `已合并国服官方 master.mdb（${masterData.manifest_ver}）与青酱笔记数据。`
                  : '属性、类型、定位、站位、获取类型、专武、六星与实装日期来自青酱笔记。点击页面上方「同步国服官方主数据」可补充国服官方简介与最新角色。'}
              </p>
            </div>

            <div className="char-detail__actions">
              <Link to={`/calculator?char=${selected.id}`} className="btn btn-primary">
                <Calculator size={16} />
                去算培养
              </Link>
              <a
                className="btn btn-soft"
                href={`https://priwiki.aochan.top/characters/${selected.id}`}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} />
                来源详情页
              </a>
              <button type="button" className="btn btn-soft" onClick={() => setSelectedId(null)}>
                关闭
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
