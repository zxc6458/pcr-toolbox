/**
 * 用户自定义公会战作业导入与本地持久化（localStorage）。
 *
 * 支持两种导入格式：
 * 1. JSON：ClanJob[] 数组，或包含 `jobs: ClanJob[]` 的对象；
 * 2. 简洁文本（每行一条）：
 *    `1王 D面 物理 42000万 1346,1812,1295,1330,1351 自动 备注`
 */

import type { AutoMode, ClanJob, ClanStage, JobType } from '../types';

const CUSTOM_JOBS_KEY = 'pcr.customClanJobs.v1';

export function loadCustomJobs(): ClanJob[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_JOBS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ClanJob[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomJobs(jobs: ClanJob[]): void {
  try {
    window.localStorage.setItem(CUSTOM_JOBS_KEY, JSON.stringify(jobs));
  } catch {
    // ignore storage errors
  }
}

function normalizeStage(raw: unknown): ClanStage {
  const text = String(raw || 'D').toUpperCase().replace('面', '').trim();
  if (text === 'B' || text === 'C' || text === 'D') return text;
  return 'D';
}

function normalizeJobType(raw: unknown): JobType {
  const text = String(raw || '');
  if (text.includes('魔')) return '魔法';
  if (text.includes('混')) return '混编';
  return '物理';
}

function normalizeAutoMode(raw: unknown): AutoMode {
  const text = String(raw || '');
  if (text.includes('手')) return '手动';
  if (text.includes('半')) return '半自动';
  if (text.includes('自') || text.toUpperCase().includes('AUTO') || text.toUpperCase().includes('SET')) {
    return '自动/半自动';
  }
  return '未知';
}

function parseDamage(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  const text = String(raw || '').trim().toLowerCase();
  const num = parseFloat(text.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num)) return 0;
  if (text.includes('亿') || text.includes('e')) return Math.round(num * 100_000_000);
  if (text.includes('万') || text.includes('w')) return Math.round(num * 10_000);
  return Math.round(num);
}

/** 解析用户粘贴的 JSON 或逐行文本为 ClanJob 列表。 */
export function parseImportedJobs(input: string): ClanJob[] {
  const trimmed = String(input || '').trim();
  if (!trimmed) return [];

  // 1) 尝试 JSON
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { jobs?: unknown }).jobs)
        ? (parsed as { jobs: unknown[] }).jobs
        : [];
    const result: ClanJob[] = [];
    list.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const item = raw as Record<string, unknown>;
      const boss = Number(item.boss);
      const team = Array.isArray(item.team)
        ? item.team.map((id) => String(id).trim()).filter(Boolean)
        : [];
      if (!(boss >= 1 && boss <= 5) || team.length === 0) return;
      result.push({
        id: String(item.id || `custom-${Date.now()}-${idx}`),
        sn: String(item.sn || `自导${boss}0${idx + 1}`),
        boss,
        stage: normalizeStage(item.stage),
        team: team.slice(0, 5),
        damage: parseDamage(item.damage),
        type: normalizeJobType(item.type),
        autoMode: normalizeAutoMode(item.autoMode),
        remain: Boolean(item.remain),
        videos: Array.isArray(item.videos) ? (item.videos as ClanJob['videos']) : [],
        note: String(item.note || ''),
        source: String(item.source || '用户导入'),
      });
    });
    return result;
  }

  // 2) 逐行简洁文本：如 "1王 D面 物理 42000w 1346,1812,1295,1330,1351 自动 备注"
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const result: ClanJob[] = [];
  lines.forEach((line, idx) => {
    const bossMatch = line.match(/([1-5])\s*王/) || line.match(/\bB?([1-5])\b/i);
    const boss = bossMatch ? Number(bossMatch[1]) : 1;
    const stageMatch = line.match(/\b([BCD])\s*面?/i);
    const stage = normalizeStage(stageMatch ? stageMatch[1] : 'D');
    const dmgMatch = line.match(/(\d+(?:\.\d+)?)\s*(?:亿|万|w|e)/i);
    const damage = dmgMatch ? parseDamage(dmgMatch[0]) : 0;
    const ids = (line.match(/\b1\d{3}\b/g) ?? []).slice(0, 5);
    if (ids.length === 0) return;
    result.push({
      id: `custom-${Date.now()}-${idx}`,
      sn: `自导${boss}0${idx + 1}`,
      boss,
      stage,
      team: ids,
      damage,
      type: normalizeJobType(line),
      autoMode: normalizeAutoMode(line),
      remain: line.includes('尾刀'),
      videos: [],
      note: line,
      source: '用户导入',
    });
  });
  return result;
}
