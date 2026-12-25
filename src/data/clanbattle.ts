import generated from './clanbattle.generated.json';
import statics from './clan-static.json';
import type {
  BossConfig,
  ClanBattleMeta,
  ClanJob,
  ClanStage,
  ClanTimeline,
  ScheduleRow,
} from '../types';

/**
 * 公会战作业数据：来自踩蘑菇作业网（caimogu.cc/gzlj.html）最新一期，
 * 由 scripts/sync-pcr-data.mjs 归一化生成。
 * 轴表与示例排刀仍是演示数据（clan-static.json）。
 */
export const clanMeta = generated.meta as ClanBattleMeta;
export const bosses = generated.bosses as BossConfig[];
export const clanJobs = generated.jobs as ClanJob[];
export const sampleScheduleRows = statics.sampleScheduleRows as ScheduleRow[];
export const clanTimelines = statics.clanTimelines as ClanTimeline[];

export const STAGE_LABELS: Record<ClanStage, string> = {
  B: 'B面（1~6周目）',
  C: 'C面（7~22周目）',
  D: 'D面（23+周目）',
};

export const STAGE_ORDER: ClanStage[] = ['B', 'C', 'D'];
