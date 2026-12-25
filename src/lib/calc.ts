import type { RankEquipmentRule, StarStep } from '../types';

export interface StarPlan {
  total: number;
  breakdown: { from: number; to: number; shards: number }[];
}

/** 计算从 from 升到 to 需要的记忆碎片总数与分段明细。 */
export function calcStarPlan(steps: StarStep[], from: number, to: number): StarPlan {
  if (to <= from) return { total: 0, breakdown: [] };
  const breakdown: StarPlan['breakdown'] = [];
  let total = 0;
  for (let star = from; star < to; star += 1) {
    const step = steps.find((s) => s.from === star && s.to === star + 1);
    if (!step) throw new Error(`缺少 ${star}★ → ${star + 1}★ 的升星规则`);
    breakdown.push({ from: step.from, to: step.to, shards: step.shards });
    total += step.shards;
  }
  return { total, breakdown };
}

export interface RankPlan {
  totalPieces: number;
  byRank: { rank: number; label: string; pieces: number }[];
}

/** 计算从 currentRank 提升到 targetRank 需要的装备数量（按阶汇总）。 */
export function calcRankPlan(
  ranks: RankEquipmentRule[],
  currentRank: number,
  targetRank: number,
): RankPlan {
  if (targetRank <= currentRank) return { totalPieces: 0, byRank: [] };
  const byRank: RankPlan['byRank'] = [];
  for (let rank = currentRank + 1; rank <= targetRank; rank += 1) {
    const rule = ranks.find((r) => r.rank === rank);
    if (!rule) throw new Error(`缺少 R${rank} 的装备规则`);
    byRank.push({ rank: rule.rank, label: rule.label, pieces: rule.pieces });
  }
  return { totalPieces: byRank.reduce((sum, item) => sum + item.pieces, 0), byRank };
}
