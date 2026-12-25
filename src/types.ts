export type Attribute = '火' | '水' | '风' | '光' | '暗';
export type AttackType = '物理' | '魔法';
export type CharacterRole = '攻击' | '破防' | '增益' | '减益' | '速充' | '治疗' | '坦克' | '妨害';
export type Position = '前卫' | '中卫' | '后卫';
export type LimitedType = '常驻角色' | '季节限定' | 'FES限定' | '活动限定' | '兑换角色';

export interface Character {
  id: string;
  name: string;
  nameJp: string;
  attribute: Attribute;
  attackType: AttackType;
  role: CharacterRole;
  position: Position;
  limitedType: LimitedType;
  sixStar: boolean;
  weapon1: number;
  weapon2: number;
  implementDate: string;
  avatar: [string, string];
}

export type EventKind = '活动' | '公会战' | '露娜之塔' | '福利' | '复刻';

export interface GameEvent {
  id: string;
  title: string;
  kind: EventKind;
  start: string;
  end: string;
  description: string;
}

export type PoolType = '精选' | '限定' | '复刻' | '新手' | '必得' | '常驻' | '附奖';

export interface GachaPool {
  id: string;
  title: string;
  type: PoolType;
  start: string;
  end: string;
  featured: string[];
  note?: string;
}

export interface Reminder {
  targetId: string;
  label: string;
  remindAt: string;
  reason: string;
}

export interface GuildRankRow {
  rank: number;
  name: string;
  server: string;
  score: number;
  members: number;
  trend: 'up' | 'down' | 'same';
  change: number;
}

export interface GuildWarSeason {
  id: string;
  label: string;
  dateRange: string;
  updatedAt: string;
  rows: GuildRankRow[];
}

export interface ProgressRow {
  rank: number;
  name: string;
  server: string;
  score: number;
  progress: number;
}

export interface ProgressBoard {
  id: string;
  label: string;
  description: string;
  unit: string;
  updatedAt: string;
  totalProgress: number;
  rows: ProgressRow[];
}

export interface ArenaCounter {
  team: string[];
  note: string;
  winRate?: number;
}

export interface ArenaDefenseTeam {
  id: string;
  mode: '普通竞技场' | '公主竞技场';
  server: string;
  rankRange: string;
  defense: string[];
  counters: ArenaCounter[];
  tags: string[];
  updatedAt: string;
}

export interface BlindAttack {
  id: string;
  name: string;
  team: string[];
  target: string;
  notes: string[];
  tags: string[];
}

export type JobType = '物理' | '魔法' | '混编';
export type AutoMode = '手动' | '自动/半自动' | '半自动' | '未知';
export type ClanStage = 'B' | 'C' | 'D';

export interface ClanVideo {
  title: string;
  url: string;
}

export interface ClanJob {
  id: string;
  sn: string;
  boss: number;
  stage: ClanStage;
  team: string[];
  damage: number;
  type: JobType;
  autoMode: AutoMode;
  remain: boolean;
  videos: ClanVideo[];
  note: string;
  source: string;
}

export interface BossConfig {
  id: string;
  number: number;
  name: string;
  hp: number;
}

export interface ClanBattleMeta {
  source: string;
  sourceUrl: string;
  periodLabel: string;
  dataUpdatedAt: string;
  fetchedAt: string;
  characterSource: string;
  characterSourceUrl: string;
  totalJobs: number;
  hiddenStageJobs: number;
  bossHpIsSample: boolean;
}

export interface TimelineEntry {
  time: number;
  charId: string;
  action: string;
}

export interface ClanTimeline {
  id: string;
  title: string;
  boss: string;
  team: string[];
  notes: string;
  entries: TimelineEntry[];
  custom?: boolean;
}

export interface ScheduleRow {
  id: string;
  member: string;
  bossId: string;
  damageWan: number;
  note: string;
}

export interface StarStep {
  from: number;
  to: number;
  shards: number;
}

export interface RankEquipmentRule {
  rank: number;
  pieces: number;
  label: string;
}

export interface EquipmentRules {
  maxRank: number;
  ranks: RankEquipmentRule[];
}
