import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { Avatar } from '../../components/Avatar';
import { Modal } from '../../components/Modal';
import { characterMap } from '../../data/characters';
import {
  candidateExItems,
  exEquipCategoryName,
  exEquipOwner,
  exEquipRarityName,
  exEquipStatLines,
  exEquipStatSearchText,
  exEquipTalentName,
  isExEquipRestricted,
  EX_EQUIP_FRAME_LABELS,
  type ExEquipData,
  type ExEquipFrame,
  type ExEquipSlot,
  type ExEquipUnit,
} from '../../lib/exequip';
import { formatInt } from '../../lib/format';
import { showToast } from '../../lib/toast';

interface BoxUnitLite {
  unit_id: number;
  char_id: number;
  level: number;
  rarity: number;
  rank: number;
  favorite: boolean;
}

interface ApiEnvelope<T> {
  status?: string;
  code?: string;
  message?: string;
  data?: T;
}

const API_BASE = '/api/account';

function exCategoryLabel(categories: Record<string, string>, category: number): string {
  return exEquipCategoryName(categories, category);
}

export function ExEquipTab({
  units,
  onUnauthorized,
}: {
  units: BoxUnitLite[];
  onUnauthorized: () => void;
}) {
  const [data, setData] = useState<ExEquipData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unitKeyword, setUnitKeyword] = useState('');
  const [busy, setBusy] = useState('');
  const [picker, setPicker] = useState<{
    unitId: number;
    frame: ExEquipFrame;
    slot: number;
  } | null>(null);
  const [pickerKeyword, setPickerKeyword] = useState('');
  const [showDetails, setShowDetails] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pcr.exEquip.showDetails') === '1';
    } catch {
      return false;
    }
  });

  function toggleShowDetails(checked: boolean): void {
    setShowDetails(checked);
    try {
      window.localStorage.setItem('pcr.exEquip.showDetails', checked ? '1' : '0');
    } catch {
      // 隐私模式等无法写入 localStorage 时忽略，仅本次页面生效。
    }
  }

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    let response: Response;
    try {
      response = await fetch(`${API_BASE}/ex_equip`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
    } catch (err) {
      setData(null);
      setError('无法连接个人中心接口，请稍后再试。');
      setLoading(false);
      return;
    }
    if (response.status === 401) {
      onUnauthorized();
      setLoading(false);
      return;
    }
    let payload: ApiEnvelope<ExEquipData> | null = null;
    try {
      payload = (await response.json()) as ApiEnvelope<ExEquipData>;
    } catch (err) {
      payload = null;
    }
    if (!response.ok || !payload?.data) {
      setData(null);
      setError(payload?.message || `读取 EX 装备失败（HTTP ${response.status}）。`);
      setLoading(false);
      return;
    }
    setData(payload.data);
    setLoading(false);
  }

  useEffect(() => {
    void load();
    // 仅在进入该页签时读取一次；之后的刷新由用户点击刷新按钮触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function changeExEquip(
    unitId: number,
    frame: ExEquipFrame,
    slot: number,
    serialId: number
  ): Promise<void> {
    setBusy(`${unitId}:${frame}:${slot}`);
    try {
      let response: Response;
      try {
        response = await fetch(`${API_BASE}/ex_equip`, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unit_id: unitId, frame, position: slot, serial_id: serialId }),
        });
      } catch (err) {
        showToast({ title: '修改 EX 装备失败', message: '无法连接个人中心接口，请稍后再试。', tone: 'warn' });
        return;
      }
      let payload: ApiEnvelope<ExEquipData> | null = null;
      try {
        payload = (await response.json()) as ApiEnvelope<ExEquipData>;
      } catch (err) {
        payload = null;
      }
      if (!response.ok || !payload?.data) {
        if (response.status === 401) {
          onUnauthorized();
        }
        showToast({
          title: '修改 EX 装备失败',
          message: payload?.message || `修改失败（HTTP ${response.status}）。`,
          tone: 'warn',
        });
        return;
      }
      setData(payload.data);
      setPicker(null);
      showToast({
        title: serialId > 0 ? '已更换 EX 装备' : '已卸下 EX 装备',
        message: serialId > 0 ? '若该装备原本在别的角色上，已自动从其槽位撤下。' : undefined,
        tone: 'success',
      });
    } finally {
      setBusy('');
    }
  }

  const boxByUnitId = useMemo(() => {
    const map = new Map<number, BoxUnitLite>();
    for (const unit of units) map.set(unit.unit_id, unit);
    return map;
  }, [units]);

  const orderedUnits = useMemo(() => {
    if (!data) return [];
    const index = new Map<number, number>();
    units.forEach((unit, position) => index.set(unit.unit_id, position));
    return [...data.units].sort(
      (a, b) => (index.get(a.unit_id) ?? Number.MAX_SAFE_INTEGER) - (index.get(b.unit_id) ?? Number.MAX_SAFE_INTEGER)
    );
  }, [data, units]);

  const filteredUnits = useMemo(() => {
    const keyword = unitKeyword.trim().toLowerCase();
    if (!keyword) return orderedUnits;
    return orderedUnits.filter((unit) => {
      const boxUnit = boxByUnitId.get(unit.unit_id);
      const character = boxUnit ? characterMap[String(boxUnit.char_id)] : undefined;
      return (
        (character?.name.toLowerCase().includes(keyword) ?? false) ||
        String(unit.unit_id).includes(keyword) ||
        (boxUnit ? String(boxUnit.char_id).includes(keyword) : false)
      );
    });
  }, [orderedUnits, unitKeyword, boxByUnitId]);

  const pickerUnit = picker ? data?.units.find((unit) => unit.unit_id === picker.unitId) : undefined;
  const pickerBoxUnit = picker ? boxByUnitId.get(picker.unitId) : undefined;
  const pickerCharacter = pickerBoxUnit ? characterMap[String(pickerBoxUnit.char_id)] : undefined;
  const pickerSlotCategory = pickerUnit
    ? pickerUnit.slot_categories[picker ? picker.slot - 1 : 0] ?? 0
    : 0;
  const pickerTalent = pickerUnit?.talent ?? 0;

  const pickerItems = useMemo(() => {
    if (!data || !picker) return [];
    const keyword = pickerKeyword.trim().toLowerCase();
    const candidates = candidateExItems(data.inventory, pickerSlotCategory, pickerTalent);
    const filtered = candidates.filter((item) => {
      if (!keyword) return true;
      return (
        item.name.toLowerCase().includes(keyword) ||
        (item.name_jp?.toLowerCase().includes(keyword) ?? false) ||
        exEquipStatSearchText(item).includes(keyword) ||
        exCategoryLabel(data.categories, item.category).toLowerCase().includes(keyword) ||
        String(item.ex_equipment_id).includes(keyword) ||
        String(item.serial_id).includes(keyword) ||
        exEquipRarityName(item.rarity).includes(keyword)
      );
    });
    return [...filtered].sort(
      (a, b) =>
        b.rarity - a.rarity ||
        b.rank - a.rank ||
        b.enhancement_pt - a.enhancement_pt ||
        a.serial_id - b.serial_id
    );
  }, [data, picker, pickerKeyword, pickerSlotCategory, pickerTalent]);

  if (loading && !data) {
    return (
      <div className="card empty">
        <p>正在读取 EX 装备，请稍候…</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="tab-panel">
        <p className="account-alert">{error}</p>
        <button type="button" className="btn btn-soft btn-sm account-retry" onClick={() => void load()}>
          <RefreshCw size={15} />
          重新读取 EX 装备
        </button>
      </div>
    );
  }
  if (!data || !data.available) {
    return (
      <div className="tab-panel">
        <p className="account-alert">游戏服务器没有返回 EX 装备数据。</p>
      </div>
    );
  }

  const exData = data;

  function renderSlot(unit: ExEquipUnit, frame: ExEquipFrame, slot: ExEquipSlot) {
    const slotCategory = unit.slot_categories[slot.slot - 1] ?? 0;
    const slotBusy = busy === `${unit.unit_id}:${frame}:${slot.slot}`;
    const locked = isExEquipRestricted(exData.restriction, slot.serial_id);
    const categoryLabel = exCategoryLabel(exData.categories, slotCategory);
    const slotKey = `${unit.unit_id}:${frame}:${slot.slot}`;
    return (
      <article
        className={`account-ex-slot${slot.serial_id > 0 ? '' : ' account-ex-slot--empty'}`}
        key={slotKey}
      >
        <div className="account-ex-slot__head">
          <span className="account-ex-slot__pos">
            槽位 {slot.slot}
            {slotCategory > 0 ? ` · ${categoryLabel}` : ''}
          </span>
          <div className="account-ex-slot__actions">
            {slot.serial_id > 0 ? (
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={slotBusy || locked}
                onClick={() => {
                  setPickerKeyword('');
                  setPicker({ unitId: unit.unit_id, frame, slot: slot.slot });
                }}
              >
                更换
              </button>
            ) : null}
            {slot.serial_id > 0 ? (
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={slotBusy || locked}
                onClick={() => void changeExEquip(unit.unit_id, frame, slot.slot, 0)}
              >
                {slotBusy ? '处理中…' : '卸下'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={slotBusy}
                onClick={() => {
                  setPickerKeyword('');
                  setPicker({ unitId: unit.unit_id, frame, slot: slot.slot });
                }}
              >
                装备
              </button>
            )}
          </div>
        </div>
        {slot.serial_id > 0 ? (
          <div className="account-ex-slot__body">
            <div className="account-ex-slot__name">
              <span className={`ex-rarity ex-rarity--${slot.rarity}`}>
                {exEquipRarityName(slot.rarity) || 'EX'}
              </span>
              <span title={slot.name_jp || undefined}>
                {slot.name || `EX 装备 ${slot.ex_equipment_id}`}
              </span>
              {locked ? <span className="account-ex-lock">会战锁定</span> : null}
            </div>
            <div className="account-ex-slot__meta">
              <span>Rank {formatInt(slot.rank)}</span>
              <span>强化 {formatInt(slot.enhancement_pt)}</span>
              {slot.talent ? <span>{exEquipTalentName(slot.talent)}属性限定</span> : null}
              {slot.category > 0 ? <span>{categoryLabel}</span> : null}
            </div>
            {exEquipStatLines(slot).map((line) => (
              <div className={`account-ex-slot__stat account-ex-slot__stat--${line.kind}`} key={line.kind} title={line.title}>
                {line.text}
              </div>
            ))}
            {showDetails ? (
              <div className="account-ex-slot__detail">
                {slot.name_jp && slot.name_jp !== slot.name ? `日服名：${slot.name_jp} · ` : ''}
                serial {slot.serial_id} · ID {slot.ex_equipment_id}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="account-ex-slot__empty">未装备</div>
        )}
      </article>
    );
  }

  return (
    <div className="tab-panel">
      <p className="account-hint">
        以下为游戏内 EX 装备槽位（每个角色有「普通」与「会战」两套，各自 3 个槽位）。每个槽位的装备类别固定，
        彩装（稀有度 5）可能带有属性天赋限制；这里只列出能装到该槽位的背包装备。同一件装备可以在普通和会战里各挂一次，
        移装时会自动先撤下原角色的装备；会战锁定期间不能更换。
      </p>
      <div className="account-box-head">
        <div className="search-box account-search">
          <Search size={16} />
          <input
            className="input"
            value={unitKeyword}
            onChange={(event) => setUnitKeyword(event.target.value)}
            placeholder="搜索角色名或 unit_id"
            aria-label="搜索角色"
          />
        </div>
        <button type="button" className="btn btn-soft btn-sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={15} />
          {loading ? '读取中…' : '刷新 EX 装备'}
        </button>
        <label className="account-ex-detail-switch" title="显示日服名、serial、ID 等详细信息">
          <input
            type="checkbox"
            checked={showDetails}
            onChange={(event) => toggleShowDetails(event.target.checked)}
          />
          显示详情
        </label>
      </div>
      {filteredUnits.length === 0 ? (
        <p className="account-empty">没有匹配的角色。</p>
      ) : (
        <div className="account-ex-units">
          {filteredUnits.map((unit) => {
            const boxUnit = boxByUnitId.get(unit.unit_id);
            const character = boxUnit ? characterMap[String(boxUnit.char_id)] : undefined;
            return (
              <section className="account-ex-unit" key={unit.unit_id}>
                <div className="account-ex-unit__head">
                  {character ? (
                    <Avatar char={character} size="sm" />
                  ) : (
                    <span className="avatar avatar--sm account-avatar--missing" aria-hidden="true">
                      <span className="avatar__glyph">?</span>
                    </span>
                  )}
                  <div className="account-ex-unit__title">
                    <div className="account-ex-unit__name">
                      {character?.name ?? `角色 ${boxUnit?.char_id ?? unit.unit_id}`}
                    </div>
                    <div className="account-ex-unit__meta">
                      {boxUnit ? <span>Lv.{formatInt(boxUnit.level)}</span> : null}
                      {unit.talent > 0 ? <span>{exEquipTalentName(unit.talent)}属性</span> : null}
                      <span>ID {unit.unit_id}</span>
                    </div>
                  </div>
                </div>
                {(['normal', 'clan_battle'] as ExEquipFrame[]).map((frame) => (
                  <div className="account-ex-frame" key={frame}>
                    <div className="account-ex-frame__title">{EX_EQUIP_FRAME_LABELS[frame]} EX</div>
                    <div className="account-ex-slots">
                      {unit[frame].map((slot) => renderSlot(unit, frame, slot))}
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}
      <Modal
        open={Boolean(picker)}
        onClose={() => setPicker(null)}
        title={
          picker
            ? `${pickerCharacter?.name ?? `角色 ${picker?.unitId}`} · ${EX_EQUIP_FRAME_LABELS[picker.frame]} · 槽位 ${picker.slot} · 选择 EX 装备`
            : '选择 EX 装备'
        }
        wide
      >
        {picker && pickerUnit ? (
          <div className="account-picker">
            <p className="account-hint">
              {pickerSlotCategory > 0
                ? `该槽位只能装「${exCategoryLabel(data.categories, pickerSlotCategory)}」`
                : '该角色没有槽位类别资料，候选由游戏服务器校验'}
              {pickerTalent > 0 ? `；角色属性为「${exEquipTalentName(pickerTalent)}」` : ''}。
              背包装备共 {pickerItems.length} 件可装。
            </p>
            <div className="search-box account-picker__search">
              <Search size={16} />
              <input
                className="input"
                value={pickerKeyword}
                onChange={(event) => setPickerKeyword(event.target.value)}
                placeholder="搜索装备名、属性、类别、稀有度或编号"
                aria-label="搜索 EX 装备"
              />
            </div>
            <label className="account-ex-detail-switch account-ex-detail-switch--inline" title="显示日服名、serial、ID 等详细信息">
              <input
                type="checkbox"
                checked={showDetails}
                onChange={(event) => toggleShowDetails(event.target.checked)}
              />
              显示日服名 / serial / ID
            </label>
            {pickerItems.length === 0 ? (
              <p className="account-empty">没有可装到该槽位的 EX 装备。</p>
            ) : (
              <div className="account-picker__list">
                {pickerItems.map((item) => {
                  const owner = exEquipOwner(data.units, picker.frame, item.serial_id);
                  const ownerNote =
                    owner && !(owner.unit.unit_id === picker.unitId && owner.slot === picker.slot)
                      ? owner.unit.unit_id === picker.unitId
                        ? `当前在该角色的槽位 ${owner.slot}`
                        : `当前在 ${characterMap[String(boxByUnitId.get(owner.unit.unit_id)?.char_id ?? '')]?.name ?? `角色 ${owner.unit.unit_id}`} · 槽位 ${owner.slot}`
                      : '';
                  const locked = isExEquipRestricted(data.restriction, item.serial_id);
                  const itemBusy = busy === `${picker.unitId}:${picker.frame}:${picker.slot}`;
                  return (
                    <button
                      type="button"
                      className="account-picker__item account-ex-picker__item"
                      key={item.serial_id}
                      disabled={itemBusy || locked}
                      onClick={() =>
                        void changeExEquip(picker.unitId, picker.frame, picker.slot, item.serial_id)
                      }
                    >
                      <span className={`ex-rarity ex-rarity--${item.rarity}`}>
                        {exEquipRarityName(item.rarity) || 'EX'}
                      </span>
                      <span className="account-picker__body">
                        <span className="account-picker__name">{item.name || `EX 装备 ${item.ex_equipment_id}`}</span>
                        <span className="account-picker__meta">
                          Rank {formatInt(item.rank)} · 强化 {formatInt(item.enhancement_pt)} ·{' '}
                          {exCategoryLabel(data.categories, item.category)}
                          {item.talent ? ` · ${exEquipTalentName(item.talent)}属性限定` : ''}
                        </span>
                        {exEquipStatLines(item).map((line) => (
                          <span
                            className={`account-ex-picker__stat account-ex-picker__stat--${line.kind}`}
                            key={line.kind}
                            title={line.title}
                          >
                            {line.text}
                          </span>
                        ))}
                        {showDetails && item.name_jp && item.name_jp !== item.name ? (
                          <span className="account-picker__meta">日服名：{item.name_jp}</span>
                        ) : null}
                        {ownerNote ? (
                          <span className="account-ex-picker__note">{ownerNote}</span>
                        ) : null}
                        {locked ? <span className="account-ex-picker__note">会战锁定，暂不可更换</span> : null}
                        {showDetails ? (
                          <span className="account-picker__meta">
                            serial {item.serial_id} · ID {item.ex_equipment_id}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
