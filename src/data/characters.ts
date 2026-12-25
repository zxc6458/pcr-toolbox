import rawCharacters from './characters.json';
import type {
  AttackType,
  Attribute,
  Character,
  CharacterRole,
  LimitedType,
  Position,
} from '../types';

/**
 * 角色数据：来自青酱笔记（priwiki.aochan.top）的 static/chara_data.json，
 * 由 scripts/sync-pcr-data.mjs 归一化生成；页面不直接依赖网络。
 */
export const characters = rawCharacters as Character[];

export const characterMap: Record<string, Character> = Object.fromEntries(
  characters.map((character) => [character.id, character]),
);

export const allAttributes: Attribute[] = ['火', '水', '风', '光', '暗'];
export const allAttackTypes: AttackType[] = ['物理', '魔法'];
export const allRoles: CharacterRole[] = [
  '攻击',
  '破防',
  '增益',
  '减益',
  '速充',
  '治疗',
  '坦克',
  '妨害',
];
export const allPositions: Position[] = ['前卫', '中卫', '后卫'];
export const allLimitedTypes: LimitedType[] = [
  '常驻角色',
  '季节限定',
  'FES限定',
  '活动限定',
  '兑换角色',
];

export const WEAPON1_LABELS: Record<number, string> = {
  0: '未实装',
  1: '已实装',
  2: 'SP',
};

export const WEAPON2_LABELS: Record<number, string> = {
  0: '未实装',
  1: '已实装',
};

export function weapon1Label(value: number): string {
  return WEAPON1_LABELS[value] ?? String(value);
}

export function weapon2Label(value: number): string {
  return WEAPON2_LABELS[value] ?? String(value);
}
