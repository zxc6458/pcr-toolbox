import { describe, expect, it } from 'vitest';
import { equipmentRules, starSteps } from '../data/rules';
import { calcRankPlan, calcStarPlan } from './calc';

describe('calcStarPlan', () => {
  it('sums fragment costs between stars', () => {
    expect(calcStarPlan(starSteps, 1, 5).total).toBe(190);
    expect(calcStarPlan(starSteps, 3, 5).total).toBe(150);
    expect(calcStarPlan(starSteps, 3, 5).breakdown).toEqual([
      { from: 3, to: 4, shards: 50 },
      { from: 4, to: 5, shards: 100 },
    ]);
  });

  it('returns an empty plan when target is not higher than current', () => {
    expect(calcStarPlan(starSteps, 5, 5)).toEqual({ total: 0, breakdown: [] });
    expect(calcStarPlan(starSteps, 5, 4)).toEqual({ total: 0, breakdown: [] });
  });

  it('throws when a rule is missing', () => {
    expect(() => calcStarPlan(starSteps, 5, 6)).toThrowError();
  });
});

describe('calcRankPlan', () => {
  it('counts pieces per rank', () => {
    const plan = calcRankPlan(equipmentRules.ranks, 8, 12);
    expect(plan.totalPieces).toBe(24);
    expect(plan.byRank.map((r) => r.rank)).toEqual([9, 10, 11, 12]);
    expect(plan.byRank.every((r) => r.pieces === 6)).toBe(true);
  });

  it('returns empty plan for invalid direction', () => {
    expect(calcRankPlan(equipmentRules.ranks, 10, 10)).toEqual({ totalPieces: 0, byRank: [] });
    expect(calcRankPlan(equipmentRules.ranks, 12, 8)).toEqual({ totalPieces: 0, byRank: [] });
  });

  it('throws when a rank is missing', () => {
    expect(() => calcRankPlan(equipmentRules.ranks, 11, 13)).toThrowError();
  });
});
