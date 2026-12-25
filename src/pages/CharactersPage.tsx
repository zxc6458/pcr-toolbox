import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, ExternalLink, Search } from 'lucide-react';
import {
  allAttackTypes,
  allAttributes,
  allLimitedTypes,
  allPositions,
  allRoles,
  characters,
  weapon1Label,
  weapon2Label,
} from '../data/characters';
import type { AttackType, Attribute, CharacterRole, LimitedType, Position } from '../types';
import { Avatar } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { cx } from '../lib/format';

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
  const [selectedId, setSelectedId] = useState<string | null>(null);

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
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => text.includes(token));
    });
  }, [keyword, attribute, attackType, role, position, limitedType, sixStar, weapon1, weapon2]);

  const selected = selectedId ? characters.find((character) => character.id === selectedId) ?? null : null;

  return (
    <div className="page">
      <PageHeader
        eyebrow="CHARACTERS"
        title="角色图鉴"
        desc="按属性、类型、定位、站位、获取类型与专武筛选角色。角色数据来自青酱笔记（priwiki.aochan.top），共 356 名；技能与详细资料可前往来源页查看。"
      >
        <span className="soft-badge">共 {characters.length} 位角色</span>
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
        </div>

        <div className="filter-row__meta">
          显示 <strong>{filtered.length}</strong> / {characters.length} 位角色 · 数据来自{' '}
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

            <div className="detail-block">
              <h4>数据来源</h4>
              <p>
                属性、类型、定位、站位、获取类型、专武、六星与实装日期来自青酱笔记。技能与其他详细资料请前往来源站的角色页查看。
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
