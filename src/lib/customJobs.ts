/**
 * 用户自定义公会战作业导入与本地持久化（localStorage）。
 *
 * 支持三种导入方式：
 * 1. 网页 / 链接导入：支持直接填入踩蘑菇作业网（https://www.caimogu.cc/gzlj.html）或任意 JSON/文本链接；
 *    在 Android APK 中通过原生 PcrHttp 请求，无 CORS 限制；
 * 2. JSON：ClanJob[] 数组，或包含 `jobs: ClanJob[]` 的对象；
 * 3. 简洁文本（每行一条）：
 *    `1王 D面 物理 42000万 1346,1812,1295,1330,1351 自动 备注`
 */

import type { AutoMode, Character, ClanJob, ClanStage, JobType } from '../types';
import { characterMap as staticCharacterMap } from '../data/characters';
import { nativeHttpText } from './pcrNative';

const CUSTOM_JOBS_KEY = 'pcr.customClanJobs.v1';
const CUSTOM_BOSSES_KEY = 'pcr.customClanBosses.v1';
const MASTER_CACHE_KEY = 'pcr.officialMasterChars.v1';

/** 合并内置静态角色图鉴与手机缓存的国服官方 master.mdb 角色图鉴。 */
export function loadEffectiveCharacterMap(): Record<string, Character> {
  const merged: Record<string, Character> = { ...staticCharacterMap };
  try {
    const raw = window.localStorage.getItem(MASTER_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { characters?: Character[] };
      if (parsed && Array.isArray(parsed.characters)) {
        for (const item of parsed.characters) {
          if (item && item.id) {
            merged[item.id] = merged[item.id] ? { ...merged[item.id], ...item } : item;
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return merged;
}

export function loadCachedBossNames(): Record<number, string> {
  try {
    const raw = window.localStorage.getItem(CUSTOM_BOSSES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<number, string>) : {};
  } catch {
    return {};
  }
}

export function saveCachedBossNames(names: Record<number, string>): void {
  try {
    window.localStorage.setItem(CUSTOM_BOSSES_KEY, JSON.stringify(names));
  } catch {
    // ignore storage errors
  }
}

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

function isNativePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location?.protocol ?? '';
  const host = window.location?.hostname ?? '';
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return true;
  }
  return proto === 'capacitor:' || (host === 'localhost' && proto === 'https:' && !window.location.port);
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

const CAIMOGU_STAGES: Record<number, ClanStage> = { 2: 'B', 3: 'C', 5: 'D' };
const CAIMOGU_UA =
  'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

async function fetchCaimoguJobs(url: string): Promise<ClanJob[]> {
  if (!isNativePlatform()) {
    throw new Error('浏览器受跨域限制无法直接读取踩蘑菇网页，请在 Android APK 内使用，或改用粘贴 JSON / 文本导入。');
  }
  const homeResp = await nativeHttpText(url.startsWith('http') ? url : 'https://www.caimogu.cc/gzlj.html', {
    headers: { 'User-Agent': CAIMOGU_UA, Accept: 'text/html,application/xhtml+xml' },
  });
  if (homeResp.status >= 400) {
    throw new Error(`访问踩蘑菇首页失败（HTTP ${homeResp.status}）`);
  }
  const rawSetCookie = homeResp.headers['set-cookie'] || '';
  const cookie = rawSetCookie
    .split(/\r?\n/)
    .map((line) => line.split(';')[0].trim())
    .filter((pair) => pair.includes('CAIMOGU='))
    .join('; ');

  const apiHeaders: Record<string, string> = {
    'User-Agent': CAIMOGU_UA,
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'X-Requested-With': 'XMLHttpRequest',
    Referer: 'https://www.caimogu.cc/gzlj.html',
    Origin: 'https://www.caimogu.cc',
  };
  if (cookie) apiHeaders.Cookie = cookie;

  const iconResp = await nativeHttpText('https://www.caimogu.cc/gzlj/data/icon?date=&lang=zh-cn', {
    headers: apiHeaders,
  });
  const dataResp = await nativeHttpText('https://www.caimogu.cc/gzlj/data?date=&lang=zh-cn', {
    headers: apiHeaders,
  });
  if (iconResp.status >= 400 || dataResp.status >= 400) {
    throw new Error(`拉取踩蘑菇作业接口失败（HTTP ${iconResp.status}/${dataResp.status}）`);
  }

  let iconJson: { data?: unknown };
  let dataJson: {
    data?: Array<{
      id?: string | number;
      stage?: number;
      homework?: Array<{
        id?: string | number;
        sn?: string;
        unit?: Array<string | number>;
        damage?: number;
        auto?: number;
        remain?: number;
        info?: string;
        video?: Array<{ text?: string; url?: string }>;
      }>;
    }>;
  };
  try {
    iconJson = JSON.parse(iconResp.text) as { data?: unknown };
    dataJson = JSON.parse(dataResp.text);
  } catch {
    const preview = (dataResp.text || iconResp.text || '').replace(/\s+/g, ' ').slice(0, 80);
    throw new Error(`踩蘑菇接口未返回有效 JSON（可能触发风控或网络异常）：${preview}`);
  }

  // /gzlj/data/icon 返回 data: [icon0, icon1, icon2, bossIcons]（长度 >= 4，第 4 项为 1~5 王列表）
  const iconArrays = iconJson?.data;
  const bossNumberById = new Map<string, number>();
  const bossNames: Record<number, string> = {};
  if (Array.isArray(iconArrays) && Array.isArray(iconArrays[3])) {
    (iconArrays[3] as Array<{ id?: string | number; iconValue?: string }>).forEach((item, idx) => {
      const bossNum = idx + 1;
      bossNumberById.set(String(item.id ?? ''), bossNum);
      const name = String(item.iconValue ?? '').trim();
      if (name) bossNames[bossNum] = name;
    });
    saveCachedBossNames(bossNames);
  }

  const rows = Array.isArray(dataJson?.data) ? dataJson.data : [];
  if (bossNumberById.size === 0 && rows.length > 0) {
    // 兜底：若 icon 结构变化，按 rows 中出现的 Boss ID 顺序编号 1..5
    let nextBoss = 1;
    for (const row of rows) {
      const key = String(row.id ?? '');
      if (key && !bossNumberById.has(key) && nextBoss <= 5) {
        bossNumberById.set(key, nextBoss);
        nextBoss += 1;
      }
    }
  }

  const charMap = loadEffectiveCharacterMap();
  const jobs: ClanJob[] = [];
  for (const row of rows) {
    const boss = bossNumberById.get(String(row.id ?? '')) ?? 0;
    const stage = CAIMOGU_STAGES[Number(row.stage)];
    if (!boss || !stage) continue;
    const homework = Array.isArray(row.homework) ? row.homework : [];
    for (const hw of homework) {
      const team = (Array.isArray(hw.unit) ? hw.unit : []).map((u) => String(u)).slice(0, 5);
      if (team.length === 0) continue;
      const attacks = new Set(
        team.map((cid) => charMap[cid]?.attackType).filter((t): t is '物理' | '魔法' => Boolean(t)),
      );
      const jobType: JobType =
        attacks.size === 1 ? [...attacks][0] : attacks.size > 1 ? '混编' : '物理';
      const damageWan = Number(hw.damage ?? 0);
      const autoMode: AutoMode =
        Number(hw.auto) === 2 ? '手动' : Number(hw.auto) === 1 ? '自动/半自动' : Number(hw.auto) === 0 ? '半自动' : '未知';
      const videos = (Array.isArray(hw.video) ? hw.video : [])
        .filter((v) => v && String(v.url ?? '').trim())
        .map((v) => ({ title: String(v.text ?? '').trim() || '作业链接', url: String(v.url).trim() }));
      jobs.push({
        id: `cm-${hw.id ?? `${boss}-${stage}-${jobs.length}`}`,
        sn: String(hw.sn ?? '').trim(),
        boss,
        stage,
        team,
        damage: Number.isFinite(damageWan) ? Math.round(damageWan * 10000) : 0,
        type: jobType,
        autoMode,
        remain: Number(hw.remain) === 1,
        videos,
        note: String(hw.info ?? '').replace(/<br\s*\/?>/gi, '\n').trim(),
        source: '踩蘑菇网页导入',
      });
    }
  }
  return jobs;
}

/** 从网页链接（支持踩蘑菇作业网或任意 JSON/文本链接）拉取并解析公会战作业。 */
export async function importJobsFromUrl(rawUrl: string): Promise<ClanJob[]> {
  const url = String(rawUrl || '').trim();
  if (!url) throw new Error('请输入网页或 JSON 链接');
  if (!/^https?:\/\//i.test(url)) throw new Error('链接必须以 http:// 或 https:// 开头');

  if (/caimogu\.cc\/gzlj/i.test(url)) {
    return fetchCaimoguJobs(url);
  }

  let text = '';
  if (isNativePlatform()) {
    const resp = await nativeHttpText(url, {
      headers: { 'User-Agent': CAIMOGU_UA, Accept: 'application/json,text/plain,*/*' },
    });
    if (resp.status >= 400) throw new Error(`请求链接失败（HTTP ${resp.status}）`);
    text = resp.text;
  } else {
    const resp = await fetch(url, { method: 'GET', cache: 'no-store' });
    if (!resp.ok) throw new Error(`请求链接失败（HTTP ${resp.status}）`);
    text = await resp.text();
  }
  return parseImportedJobs(text);
}
