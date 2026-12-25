import { describe, expect, it } from 'vitest';
import {
  candidateExItems,
  canEquipExItem,
  exEquipCategoryName,
  exEquipOwner,
  exEquipRarityName,
  exEquipStatLines,
  exEquipStatSearchText,
  exEquipTalentName,
  isExEquipRestricted,
  type ExEquipItem,
  type ExEquipUnit,
} from './exequip';

const item = (patch: Partial<ExEquipItem> = {}): ExEquipItem => ({
  serial_id: 1,
  ex_equipment_id: 4101501,
  rank: 2,
  enhancement_pt: 6000,
  name: '残燭の刃リジル・レギオン',
  category: 101,
  rarity: 5,
  ...patch,
});

describe('exequip helpers', () => {
  it('展示主副属性（最高档）并支持按属性搜索', () => {
    const withStats = item({
      main_stat: { 物理攻击力: ['0.84%', '5%'] },
      sub_stat: { 物理暴击: ['0.8%', '4%'], 物理防御贯通: ['1', '2', '3'] },
    });
    const lines = exEquipStatLines(withStats);
    expect(lines.map((line) => line.text)).toEqual([
      '主属性：物理攻击力 5%',
      '副属性：物理暴击 4% · 物理防御贯通 3',
    ]);
    expect(lines[0].title).toBe('物理攻击力：0.84% → 5%');
    expect(lines[1].title).toBe('物理暴击：0.8% → 4%；物理防御贯通：1 → 2 → 3');
    expect(exEquipStatSearchText(withStats)).toContain('物理防御贯通');
    expect(exEquipStatLines(item())).toEqual([]);
  });

  it('只允许同类别装备进入槽位', () => {
    expect(canEquipExItem(item({ category: 101 }), 101, 1)).toBe(true);
    expect(canEquipExItem(item({ category: 101 }), 102, 1)).toBe(false);
    expect(candidateExItems(
      [item({ serial_id: 1, category: 101 }), item({ serial_id: 2, category: 102 })],
      101,
      1
    ).map((entry) => entry.serial_id)).toEqual([1]);
  });

  it('彩装天赋只对同属性角色生效', () => {
    const rainbow = item({ category: 201, talent: 2 });
    expect(canEquipExItem(rainbow, 201, 2)).toBe(true);
    expect(canEquipExItem(rainbow, 201, 1)).toBe(false);
    // 没有天赋的装备不受属性限制
    expect(canEquipExItem(item({ category: 201 }), 201, 5)).toBe(true);
  });

  it('缺槽位类别资料时放行，由游戏校验', () => {
    expect(canEquipExItem(item({ category: 101 }), 0, 0)).toBe(true);
  });

  it('按同一套栏位查找装备归属，普通/会战互不干扰', () => {
    const units: ExEquipUnit[] = [
      {
        unit_id: 100101,
        talent: 1,
        slot_categories: [107, 201, 301],
        normal: [{ ...item({ serial_id: 606 }), slot: 1 }],
        clan_battle: [{ ...item({ serial_id: 303 }), slot: 3 }],
      },
    ];
    expect(exEquipOwner(units, 'normal', 606)).toMatchObject({ slot: 1 });
    expect(exEquipOwner(units, 'clan_battle', 606)).toBeNull();
    expect(exEquipOwner(units, 'normal', 0)).toBeNull();
    expect(exEquipOwner(units, 'clan_battle', 303)).toMatchObject({ slot: 3 });
  });

  it('会战锁定按 serial 判断', () => {
    const restriction = [{ serial_id: 505, unit_id: 100301 }];
    expect(isExEquipRestricted(restriction, 505)).toBe(true);
    expect(isExEquipRestricted(restriction, 404)).toBe(false);
    expect(isExEquipRestricted(restriction, 0)).toBe(false);
  });

  it('类别/天赋/稀有度名称', () => {
    expect(exEquipCategoryName({ '107': '拳套' }, 107)).toBe('拳套');
    expect(exEquipCategoryName({}, 107)).toBe('类别 107');
    expect(exEquipTalentName(1)).toBe('火');
    expect(exEquipTalentName(9)).toBe('');
    expect(exEquipRarityName(5)).toBe('彩');
    expect(exEquipRarityName(0)).toBe('');
  });
});
