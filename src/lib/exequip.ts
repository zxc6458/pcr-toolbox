/**
 * EX 装备相关的纯函数与类型（供个人中心「EX 装备」页使用）。
 *
 * 每个角色的三个 EX 槽位有固定类别（slot_categories），装备只能装到类别一致的槽位；
 * 彩装（稀有度 5）的某些款还带天赋（talent = 1..5，对应 火/水/风/光/暗），只能给同属性角色使用。
 */

export type ExEquipStatMap = Record<string, string[]>;

export interface ExEquipItem {
  serial_id: number;
  ex_equipment_id: number;
  rank: number;
  enhancement_pt: number;
  /** 展示名：优先国服官方中文名，国服尚未实装时回退为日文原名 */
  name: string;
  /** 日文原名（青酱笔记数据） */
  name_jp?: string;
  /** 主属性：属性名 → 档位数值文本（最后一个为最高档） */
  main_stat?: ExEquipStatMap;
  /** 副属性：属性名 → 档位数值文本（最后一个为最高档） */
  sub_stat?: ExEquipStatMap;
  category: number;
  rarity: number;
  talent?: number;
}

export interface ExEquipSlot extends ExEquipItem {
  slot: number;
}

export interface ExEquipUnit {
  unit_id: number;
  talent: number;
  slot_categories: number[];
  normal: ExEquipSlot[];
  clan_battle: ExEquipSlot[];
}

export interface ExEquipRestriction {
  serial_id: number;
  unit_id: number;
}

export interface ExEquipData {
  available: boolean;
  categories: Record<string, string>;
  units: ExEquipUnit[];
  inventory: ExEquipItem[];
  restriction: ExEquipRestriction[];
}

export type ExEquipFrame = 'normal' | 'clan_battle';

export const EX_EQUIP_FRAME_LABELS: Record<ExEquipFrame, string> = {
  normal: '普通',
  clan_battle: '会战',
};

const TALENT_NAMES: Record<number, string> = { 1: '火', 2: '水', 3: '风', 4: '光', 5: '暗' };
const RARITY_NAMES: Record<number, string> = { 1: '铜', 2: '银', 3: '金', 4: '粉', 5: '彩' };

export function exEquipTalentName(talent: number): string {
  return TALENT_NAMES[talent] ?? '';
}

export function exEquipRarityName(rarity: number): string {
  return RARITY_NAMES[rarity] ?? '';
}

export function exEquipCategoryName(
  categories: Record<string, string>,
  category: number
): string {
  if (!Number.isFinite(category) || category <= 0) return '未知类别';
  return categories[String(category)] || `类别 ${category}`;
}

export interface ExEquipStatLine {
  kind: 'main' | 'sub';
  label: string;
  /** 展示文本：如「主属性：物理攻击力 5%」 */
  text: string;
  /** 悬停提示：完整档位「物理攻击力：0.84% → 5%」 */
  title: string;
}

function exEquipStatEntries(stats?: ExEquipStatMap): Array<[string, string[]]> {
  if (!stats || typeof stats !== 'object') return [];
  return Object.entries(stats)
    .map(([name, values]) => {
      const list = (Array.isArray(values) ? values : [values])
        .map((value) => String(value ?? '').trim())
        .filter(Boolean);
      return [name, list] as [string, string[]];
    })
    .filter(([, list]) => list.length > 0);
}

/** 把主/副属性整理成页面展示行（最高档值 + 完整档位提示）。 */
export function exEquipStatLines(
  item: Pick<ExEquipItem, 'main_stat' | 'sub_stat'>
): ExEquipStatLine[] {
  const result: ExEquipStatLine[] = [];
  const sections: Array<['main' | 'sub', string, ExEquipStatMap | undefined]> = [
    ['main', '主属性', item.main_stat],
    ['sub', '副属性', item.sub_stat],
  ];
  for (const [kind, label, stats] of sections) {
    const entries = exEquipStatEntries(stats);
    if (!entries.length) continue;
    const display = entries.map(([name, list]) => `${name} ${list[list.length - 1]}`).join(' · ');
    const title = entries.map(([name, list]) => `${name}：${list.join(' → ')}`).join('；');
    result.push({ kind, label, text: `${label}：${display}`, title });
  }
  return result;
}

/** 属性名/数值拼成搜索文本。 */
export function exEquipStatSearchText(
  item: Pick<ExEquipItem, 'main_stat' | 'sub_stat'>
): string {
  return [item.main_stat, item.sub_stat]
    .flatMap((stats) => exEquipStatEntries(stats))
    .flatMap(([name, list]) => [name, ...list])
    .join(' ')
    .toLowerCase();
}

/** 某件装备能否装入某类别槽位（并满足彩装天赋限制）。 */
export function canEquipExItem(item: ExEquipItem, slotCategory: number, unitTalent: number): boolean {
  if (!Number.isFinite(slotCategory) || slotCategory <= 0) return true;
  if (item.category !== slotCategory) return false;
  if (item.talent && item.talent > 0 && item.talent !== unitTalent) return false;
  return true;
}

/** 从背包中筛出能装到该槽位的候选装备（按传入顺序返回，通常已按类别/强化排序）。 */
export function candidateExItems(
  inventory: ExEquipItem[],
  slotCategory: number,
  unitTalent: number
): ExEquipItem[] {
  return inventory.filter((item) => canEquipExItem(item, slotCategory, unitTalent));
}

/** 同一套栏位内，这件装备当前挂在哪个角色的哪个槽位（无则 null）。 */
export function exEquipOwner(
  units: ExEquipUnit[],
  frame: ExEquipFrame,
  serialId: number
): { unit: ExEquipUnit; slot: number } | null {
  if (!Number.isFinite(serialId) || serialId <= 0) return null;
  for (const unit of units) {
    for (const slot of unit[frame]) {
      if (slot.serial_id === serialId) return { unit, slot: slot.slot };
    }
  }
  return null;
}

/** 这件装备是否处于会战锁定（锁定期间不能更换/卸下）。 */
export function isExEquipRestricted(restriction: ExEquipRestriction[], serialId: number): boolean {
  if (!Number.isFinite(serialId) || serialId <= 0) return false;
  return restriction.some((item) => item.serial_id === serialId);
}
