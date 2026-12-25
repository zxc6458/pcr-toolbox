import type { EquipmentRules, StarStep } from '../types';

/**
 * 培养规则（示例数值，可替换）。
 * 升星碎片为每段单独消耗：1→2、2→3、3→4、4→5。
 * 装备为通用模板：每提升 1 个 Rank 需要该 Rank 的 6 件装备；
 * 正式数据若区分角色/具体装备，可在 ranks 中替换为真实条目，计算逻辑不变。
 */
export const starSteps: StarStep[] = [
  { from: 1, to: 2, shards: 10 },
  { from: 2, to: 3, shards: 30 },
  { from: 3, to: 4, shards: 50 },
  { from: 4, to: 5, shards: 100 },
];

export const equipmentRules: EquipmentRules = {
  maxRank: 12,
  ranks: Array.from({ length: 12 }, (_, index) => {
    const rank = index + 1;
    return { rank, pieces: 6, label: `R${rank} 阶装备` };
  }),
};
