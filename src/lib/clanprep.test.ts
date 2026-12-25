import { describe, expect, it } from 'vitest';
import {
  evaluateTeamBox,
  exEquipAttackScore,
  lapToStage,
  planTeamClanExEquip,
  type BoxUnitBrief,
  type ClanSupportUnit,
} from './clanprep';
import type { ExEquipData } from './exequip';
import type { Character } from '../types';

function makeChar(id: string, name: string, attackType: '物理' | '魔法'): Character {
  return {
    id,
    name,
    nameJp: name,
    attribute: '火',
    attackType,
    role: '攻击',
    position: '前卫',
    limitedType: '常驻角色',
    sixStar: true,
    weapon1: 1,
    weapon2: 0,
    implementDate: '2020-01-01',
    avatar: ['#000', '#111'],
  };
}

describe('clanprep', () => {
  it('maps lap and phase to stage B/C/D', () => {
    expect(lapToStage(1)).toBe('B');
    expect(lapToStage(6)).toBe('B');
    expect(lapToStage(7)).toBe('C');
    expect(lapToStage(22)).toBe('C');
    expect(lapToStage(23)).toBe('D');
    expect(lapToStage(5, 4)).toBe('D');
  });

  it('evaluates box ownership, used units, and clan supports', () => {
    const box: BoxUnitBrief[] = [
      { unit_id: 100101, char_id: 1001, level: 300, rarity: 6, rank: 33, favorite: false },
      { unit_id: 100201, char_id: 1002, level: 300, rarity: 5, rank: 33, favorite: false },
      { unit_id: 100301, char_id: 1003, level: 300, rarity: 5, rank: 33, favorite: false },
      { unit_id: 100401, char_id: 1004, level: 300, rarity: 5, rank: 33, favorite: false },
    ];
    const supports: ClanSupportUnit[] = [
      {
        owner_viewer_id: 999,
        owner_name: '公会成员A',
        position: 3,
        unit_id: 100501,
        char_id: 1005,
        level: 330,
        rarity: 5,
        rank: 34,
        power: 50000,
      },
      // 自己的支援应被过滤
      {
        owner_viewer_id: 1,
        owner_name: '本人',
        position: 3,
        unit_id: 100501,
        char_id: 1005,
        level: 330,
        rarity: 5,
        rank: 34,
        power: 50000,
      },
    ];
    const res = evaluateTeamBox(['1001', '1002', '1003', '1004', '1005'], box, [], supports, 1);
    expect(res.readyKind).toBe('borrowable');
    expect(res.missingCount).toBe(1);
    expect(res.suggestedBorrowCharId).toBe('1005');
    expect(res.members[4].supports).toHaveLength(1);
    expect(res.members[4].supports[0].owner_name).toBe('公会成员A');

    // 如果还有 1 个角色今日已用 → 共缺/已用 2 人 → missing
    const res2 = evaluateTeamBox(['1001', '1002', '1003', '1004', '1005'], box, [100101], supports, 1);
    expect(res2.readyKind).toBe('missing');
    expect(res2.usedCount).toBe(1);
  });

  it('plans clan_battle EX equips without duplicates and respects locks', () => {
    const characters: Record<string, Character> = {
      '1001': makeChar('1001', '物理A', '物理'),
      '1002': makeChar('1002', '物理B', '物理'),
    };
    const exData: ExEquipData = {
      available: true,
      categories: { '1': '剑', '2': '防具', '3': '饰品' },
      restriction: [{ serial_id: 101, unit_id: 100101 }],
      inventory: [
        {
          serial_id: 101,
          ex_equipment_id: 1,
          rank: 5,
          enhancement_pt: 100,
          name: '锁定剑',
          category: 1,
          rarity: 4,
          main_stat: { 物理攻击力: ['2%'] },
        },
        {
          serial_id: 102,
          ex_equipment_id: 2,
          rank: 5,
          enhancement_pt: 100,
          name: '强力剑',
          category: 1,
          rarity: 5,
          talent: 1,
          main_stat: { 物理攻击力: ['6%'] },
        },
        {
          serial_id: 201,
          ex_equipment_id: 3,
          rank: 5,
          enhancement_pt: 100,
          name: '强力甲',
          category: 2,
          rarity: 4,
          main_stat: { 物理暴击: ['4%'] },
        },
      ],
      units: [
        {
          unit_id: 100101,
          talent: 1,
          slot_categories: [1, 2, 3],
          normal: [],
          clan_battle: [
            {
              slot: 1,
              serial_id: 101,
              ex_equipment_id: 1,
              rank: 5,
              enhancement_pt: 100,
              name: '锁定剑',
              category: 1,
              rarity: 4,
            },
            { slot: 2, serial_id: 0, ex_equipment_id: 0, rank: 0, enhancement_pt: 0, name: '', category: 0, rarity: 0 },
            { slot: 3, serial_id: 0, ex_equipment_id: 0, rank: 0, enhancement_pt: 0, name: '', category: 0, rarity: 0 },
          ],
        },
        {
          unit_id: 100201,
          talent: 1,
          slot_categories: [1, 2, 3],
          normal: [],
          clan_battle: [
            { slot: 1, serial_id: 0, ex_equipment_id: 0, rank: 0, enhancement_pt: 0, name: '', category: 0, rarity: 0 },
            { slot: 2, serial_id: 0, ex_equipment_id: 0, rank: 0, enhancement_pt: 0, name: '', category: 0, rarity: 0 },
            { slot: 3, serial_id: 0, ex_equipment_id: 0, rank: 0, enhancement_pt: 0, name: '', category: 0, rarity: 0 },
          ],
        },
      ],
    };

    expect(exEquipAttackScore(exData.inventory[1], '物理')).toBeGreaterThan(
      exEquipAttackScore(exData.inventory[0], '物理'),
    );

    const plan = planTeamClanExEquip(['1001', '1002'], exData, characters, null);
    expect(plan.lockedCount).toBe(1);
    // 1001 槽1 被锁定保持 101，槽2 分配 201；1002 槽1 分配 102，槽2 无剩余防具
    expect(plan.changes).toEqual([
      { unit_id: 100101, frame: 'clan_battle', position: 2, serial_id: 201 },
      { unit_id: 100201, frame: 'clan_battle', position: 1, serial_id: 102 },
    ]);
  });
});
