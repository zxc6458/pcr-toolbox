/**
 * 公会战实时看板与按 Boss 一键备战纯逻辑（Box 核对、公会支援匹配、会战 EX 装备批量规划）。
 */

import {
  canEquipExItem,
  exEquipOwner,
  isExEquipRestricted,
  type ExEquipData,
  type ExEquipItem,
  type ExEquipStatMap,
  type ExEquipUnit,
} from './exequip';
import type { Character, ClanStage } from '../types';

export interface ClanBossLive {
  order_num: number;
  lap_num: number;
  phase_num: number;
  enemy_id: number;
  current_hp: number;
  max_hp: number;
  trying_count: number;
}

export interface ClanCarryOver {
  order_num: number;
  lap_num: number;
  remaining_time: number;
  battle_log_id: number;
}

export interface ClanSupportUnit {
  owner_viewer_id: number;
  owner_name: string;
  position: number;
  unit_id: number;
  char_id: number;
  level: number;
  rarity: number;
  rank: number;
  power: number;
}

export interface ClanDamageRecord {
  history_id: number;
  viewer_id: number;
  name: string;
  enemy_id: number;
  lap_num: number;
  order_num: number;
  damage: number;
  kill: number;
  create_time: number;
}

export interface ClanOwnLog {
  mylog_id: number;
  battle_log_id: number;
  battle_time: number;
  lap_num: number;
  phase_num: number;
  order_num: number;
  total_damage: number;
  is_auto: number;
  clan_battle_mode: number;
}

export interface ClanBattleLiveData {
  viewer_id: number;
  profile_error: string;
  profile: {
    viewer_id: number;
    clan_id: number;
    clan_name: string;
    clan_battle_id: number;
    clan_battle_mode: number;
    clan_battle_own_score: number;
  };
  detail: {
    available: boolean;
    error: string;
    period: number;
    lap_num: number;
    period_rank: number;
    own_rank: number;
    remaining_count: number;
    clan_battle_id: number;
    clan_current_rank: number;
    clan_info_error: string;
    bosses: ClanBossLive[];
    carry_over: ClanCarryOver[];
    used_unit_ids: number[];
    clan_supports: ClanSupportUnit[];
    clan_supports_error: string;
    damage_history: ClanDamageRecord[];
    damage_history_total: number;
    own_logs: ClanOwnLog[];
    own_logs_total: number;
    own_logs_error: string;
  };
}

export interface BoxUnitBrief {
  unit_id: number;
  char_id: number;
  level: number;
  rarity: number;
  rank: number;
  favorite: boolean;
}

export interface TeamMemberStatus {
  charId: string;
  unitId: number;
  owned: boolean;
  usedToday: boolean;
  boxUnit?: BoxUnitBrief;
  supports: ClanSupportUnit[];
}

export type TeamReadyKind = 'ready' | 'borrowable' | 'missing';

export interface TeamBoxEvaluation {
  members: TeamMemberStatus[];
  missingCount: number;
  usedCount: number;
  needBorrowCount: number;
  suggestedBorrowCharId: string | null;
  readyKind: TeamReadyKind;
}

export interface ExEquipBatchChange {
  unit_id: number;
  frame: 'clan_battle';
  position: number;
  serial_id: number;
}

export interface UnitSlotPlan {
  slot: number;
  slotCategory: number;
  currentSerial: number;
  currentItem?: ExEquipItem;
  targetSerial: number;
  targetItem?: ExEquipItem;
  status: 'keep' | 'change' | 'locked' | 'empty';
  movedFromUnitId?: number;
}

export interface UnitExPrepPlan {
  charId: string;
  unitId: number;
  slots: UnitSlotPlan[];
}

export interface TeamExPrepResult {
  units: UnitExPrepPlan[];
  changes: ExEquipBatchChange[];
  keepCount: number;
  lockedCount: number;
}

/** 把游戏周目或阶段编号映射到作业表的 B/C/D 面。 */
export function lapToStage(lapNum: number, phaseNum?: number): ClanStage {
  if (phaseNum && phaseNum >= 4) return 'D';
  if (phaseNum === 3) return 'C';
  if (lapNum >= 23) return 'D';
  if (lapNum >= 7) return 'C';
  return 'B';
}

/** 核对一套 5 人作业阵容在本人 Box 中的持有、今日已用与公会可借支援情况。 */
export function evaluateTeamBox(
  teamCharIds: string[],
  boxUnits: BoxUnitBrief[],
  usedUnitIds: number[],
  clanSupports: ClanSupportUnit[],
  viewerId = 0,
): TeamBoxEvaluation {
  const boxByCharId = new Map<string, BoxUnitBrief>();
  for (const unit of boxUnits) {
    boxByCharId.set(String(unit.char_id), unit);
  }
  const usedSet = new Set<number>(usedUnitIds);
  const supportsByChar = new Map<string, ClanSupportUnit[]>();
  for (const sup of clanSupports) {
    if (viewerId > 0 && sup.owner_viewer_id === viewerId) continue;
    const key = String(sup.char_id);
    const list = supportsByChar.get(key) ?? [];
    list.push(sup);
    supportsByChar.set(key, list);
  }

  const members: TeamMemberStatus[] = teamCharIds.map((charId) => {
    const boxUnit = boxByCharId.get(charId);
    const unitId = boxUnit?.unit_id ?? Number(charId) * 100 + 1;
    const owned = Boolean(boxUnit);
    const usedToday = owned && usedSet.has(unitId);
    return {
      charId,
      unitId,
      owned,
      usedToday,
      boxUnit,
      supports: supportsByChar.get(charId) ?? [],
    };
  });

  const missingCount = members.filter((m) => !m.owned).length;
  const usedCount = members.filter((m) => m.owned && m.usedToday).length;
  const needBorrowMembers = members.filter((m) => !m.owned || m.usedToday);
  const needBorrowCount = needBorrowMembers.length;
  const suggestedBorrowCharId =
    needBorrowCount === 1 ? needBorrowMembers[0].charId : null;

  let readyKind: TeamReadyKind = 'ready';
  if (needBorrowCount === 0) {
    readyKind = 'ready';
  } else if (needBorrowCount === 1) {
    readyKind = 'borrowable';
  } else {
    readyKind = 'missing';
  }

  return {
    members,
    missingCount,
    usedCount,
    needBorrowCount,
    suggestedBorrowCharId,
    readyKind,
  };
}

const NUMBER_RE = /-?\d+(?:\.\d+)?/g;

function maxStatNumber(values: string[] | undefined): number {
  if (!values || values.length === 0) return 0;
  let best = 0;
  for (const raw of values) {
    const matches = String(raw).match(NUMBER_RE);
    if (!matches) continue;
    for (const token of matches) {
      const parsed = Number(token);
      if (Number.isFinite(parsed) && parsed > best) best = parsed;
    }
  }
  return best;
}

function collectStatValues(stats?: ExEquipStatMap): Record<string, number> {
  const result: Record<string, number> = {};
  if (!stats) return result;
  for (const [name, list] of Object.entries(stats)) {
    const value = maxStatNumber(list);
    if (value > 0) result[name] = (result[name] ?? 0) + value;
  }
  return result;
}

const ATTACK_WEIGHTS: Record<'物理' | '魔法', Record<string, number>> = {
  物理: {
    物理攻击力: 5.0,
    物理暴击: 1.5,
    物理防御贯通: 2.0,
    TP上升: 0.6,
    HP: 0.01,
  },
  魔法: {
    魔法攻击力: 5.0,
    魔法暴击: 1.5,
    魔法防御贯通: 2.0,
    TP上升: 0.6,
    HP: 0.01,
  },
};

/** 按角色攻击类型计算单件 EX 装备的进攻评分（与插件端 pcr_assistant.py 口径一致）。 */
export function exEquipAttackScore(
  item: ExEquipItem,
  attackType: '物理' | '魔法' = '物理',
): number {
  const weights = ATTACK_WEIGHTS[attackType] ?? ATTACK_WEIGHTS.物理;
  const main = collectStatValues(item.main_stat);
  const sub = collectStatValues(item.sub_stat);
  const merged: Record<string, number> = { ...main };
  for (const [key, value] of Object.entries(sub)) {
    merged[key] = (merged[key] ?? 0) + value;
  }
  let score = 0;
  for (const [name, weight] of Object.entries(weights)) {
    score += (merged[name] ?? 0) * weight;
  }
  return Math.round(score * 1000) / 1000;
}

/**
 * 为一支备战队伍规划「会战 EX 装备」（frame = clan_battle）：
 * - 优先保留已锁定槽位；
 * - 同一件装备（serial_id）不会分配给队伍里两个槽位；
 * - 按角色攻击类型评分 + 稀有度/Rank/强化值择优挑选。
 */
export function planTeamClanExEquip(
  teamCharIds: string[],
  exData: ExEquipData,
  characters: Record<string, Character>,
  borrowCharId?: string | null,
): TeamExPrepResult {
  const exUnitByCharId = new Map<string, ExEquipUnit>();
  for (const unit of exData.units) {
    exUnitByCharId.set(String(Math.floor(unit.unit_id / 100)), unit);
  }
  const invBySerial = new Map<number, ExEquipItem>();
  for (const item of exData.inventory) {
    invBySerial.set(item.serial_id, item);
  }

  // 已被本次队伍占用或因会战锁定不可挪用的 serial_id
  const reservedSerials = new Set<number>();
  for (const item of exData.restriction) {
    if (item.serial_id > 0) reservedSerials.add(item.serial_id);
  }

  const targetUnits: Array<{ charId: string; exUnit: ExEquipUnit; attackType: '物理' | '魔法' }> = [];
  for (const charId of teamCharIds) {
    if (borrowCharId && charId === borrowCharId) continue;
    const exUnit = exUnitByCharId.get(charId);
    if (!exUnit) continue;
    const char = characters[charId];
    targetUnits.push({
      charId,
      exUnit,
      attackType: char?.attackType === '魔法' ? '魔法' : '物理',
    });
  }

  const units: UnitExPrepPlan[] = [];
  const changes: ExEquipBatchChange[] = [];
  let keepCount = 0;
  let lockedCount = 0;

  for (const { charId, exUnit, attackType } of targetUnits) {
    const slots: UnitSlotPlan[] = [];
    for (let position = 1; position <= 3; position += 1) {
      const slotCategory = exUnit.slot_categories[position - 1] ?? 0;
      const currentSlot = exUnit.clan_battle.find((s) => s.slot === position);
      const currentSerial = currentSlot?.serial_id ?? 0;
      const currentItem = currentSerial > 0 ? invBySerial.get(currentSerial) ?? currentSlot : undefined;

      // 当前槽位装备被会战锁定 → 保持不动
      if (currentSerial > 0 && isExEquipRestricted(exData.restriction, currentSerial)) {
        reservedSerials.add(currentSerial);
        lockedCount += 1;
        slots.push({
          slot: position,
          slotCategory,
          currentSerial,
          currentItem,
          targetSerial: currentSerial,
          targetItem: currentItem,
          status: 'locked',
        });
        continue;
      }

      const candidates = exData.inventory
        .filter((item) => {
          if (reservedSerials.has(item.serial_id)) return false;
          return canEquipExItem(item, slotCategory, exUnit.talent);
        })
        .sort((a, b) => {
          const scoreDiff = exEquipAttackScore(b, attackType) - exEquipAttackScore(a, attackType);
          if (scoreDiff !== 0) return scoreDiff;
          if (b.rarity !== a.rarity) return b.rarity - a.rarity;
          if (b.rank !== a.rank) return b.rank - a.rank;
          if (b.enhancement_pt !== a.enhancement_pt) return b.enhancement_pt - a.enhancement_pt;
          // 同分时优先保留当前已装的那件，减少无意义换装
          if (a.serial_id === currentSerial) return -1;
          if (b.serial_id === currentSerial) return 1;
          return a.serial_id - b.serial_id;
        });

      const best = candidates[0];
      if (!best) {
        slots.push({
          slot: position,
          slotCategory,
          currentSerial,
          currentItem,
          targetSerial: currentSerial,
          targetItem: currentItem,
          status: currentSerial > 0 ? 'keep' : 'empty',
        });
        if (currentSerial > 0) keepCount += 1;
        continue;
      }

      reservedSerials.add(best.serial_id);
      if (best.serial_id === currentSerial) {
        keepCount += 1;
        slots.push({
          slot: position,
          slotCategory,
          currentSerial,
          currentItem,
          targetSerial: best.serial_id,
          targetItem: best,
          status: 'keep',
        });
      } else {
        const owner = exEquipOwner(exData.units, 'clan_battle', best.serial_id);
        const movedFromUnitId =
          owner && owner.unit.unit_id !== exUnit.unit_id ? owner.unit.unit_id : undefined;
        changes.push({
          unit_id: exUnit.unit_id,
          frame: 'clan_battle',
          position,
          serial_id: best.serial_id,
        });
        slots.push({
          slot: position,
          slotCategory,
          currentSerial,
          currentItem,
          targetSerial: best.serial_id,
          targetItem: best,
          status: 'change',
          movedFromUnitId,
        });
      }
    }
    units.push({
      charId,
      unitId: exUnit.unit_id,
      slots,
    });
  }

  return { units, changes, keepCount, lockedCount };
}
