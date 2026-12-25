/**
 * 从公开资料站同步「角色图鉴」「EX 装备图鉴」与「公会战作业」数据：
 *   - 青酱笔记（priwiki.aochan.top）：static/chara_data.json
 *     static/exequipment_data.json（装备名称/类别/天赋）与 static/exequipment_slot.json（角色三槽位类别）
 *   - 踩蘑菇作业网（caimogu.cc/gzlj.html）：/gzlj/data 与 /gzlj/data/icon
 *
 * 输出：
 *   src/data/characters.json            356 名角色（不含 4xxxxx 隐藏角色）
 *   src/data/exequipment.json           300 件 EX 装备 + 356 名角色的槽位类别表
 *   src/data/clanbattle.generated.json  最新一期公会战 Boss、作业与来源元数据
 *
 * 用法：npm run sync:data
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outDir = path.join(root, 'src', 'data');
const cacheDir = path.join(here, '.cache', 'pcr');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const CAIMOGU_HOME = 'https://www.caimogu.cc/gzlj.html';
const CAIMOGU_ICON_API = 'https://www.caimogu.cc/gzlj/data/icon?date=&lang=zh-cn';
const CAIMOGU_DATA_API = 'https://www.caimogu.cc/gzlj/data?date=&lang=zh-cn';
const PRIWIKI_CHARA_URL = 'https://priwiki-assets.aochan.top/static/chara_data.json';
const PRIWIKI_CHARA_PAGE = 'https://priwiki.aochan.top/characters';
const PRIWIKI_EX_DATA_URL = 'https://priwiki-assets.aochan.top/static/exequipment_data.json';
const PRIWIKI_EX_SLOT_URL = 'https://priwiki-assets.aochan.top/static/exequipment_slot.json';
const PRIWIKI_EX_PAGE = 'https://priwiki.aochan.top/exequipments';

const ATTRIBUTES = { 1: '火', 2: '水', 3: '风', 4: '光', 5: '暗' };
const ATTACKS = { 1: '物理', 2: '魔法' };
const ROLES = {
  1: '攻击',
  2: '破防',
  3: '增益',
  4: '减益',
  5: '速充',
  6: '治疗',
  7: '坦克',
  8: '妨害',
};
const POSITIONS = { 1: '前卫', 2: '中卫', 3: '后卫' };
const LIMITED = { 0: '常驻角色', 1: '季节限定', 2: 'FES限定', 3: '活动限定', 4: '兑换角色' };
const AVATAR_COLORS = {
  火: ['#ff9a76', '#e8503a'],
  水: ['#7cc7ff', '#2f7dd8'],
  风: ['#86e3a5', '#2fa36b'],
  光: ['#ffe08a', '#d9a520'],
  暗: ['#b79cff', '#5b3fd6'],
};
const STAGES = { 2: 'B', 3: 'C', 5: 'D' };
// 仅用于刀型筛选的参考血量（万），不是真实血量；页面上会标注为示例。
const SAMPLE_BOSS_HP = [6_000_000, 8_000_000, 10_000_000, 12_000_000, 15_000_000];

const SHANGHAI_OFFSET = 8 * 3600 * 1000;

function shanghaiIso(date = new Date()) {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET);
  return shifted.toISOString().replace(/\.\d{3}Z$/, '+08:00');
}

async function request(url, headers = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', ...headers },
    redirect: 'follow',
  });
  return res;
}

async function fetchText(url, headers = {}) {
  const res = await request(url, headers);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return { res, text: await res.text() };
}

async function fetchCaimoguCookie() {
  const res = await request(CAIMOGU_HOME, { Accept: 'text/html,application/xhtml+xml' });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${CAIMOGU_HOME}`);
  await res.arrayBuffer();
  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);
  const cookie = setCookies
    .map((item) => String(item).split(';')[0].trim())
    .filter((item) => item.includes('CAIMOGU='))
    .join('; ');
  if (!cookie) throw new Error('踩蘑菇首页没有返回 CAIMOGU cookie');
  return cookie;
}

async function fetchCaimoguJson(url, cookie) {
  const res = await request(url, {
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'X-Requested-With': 'XMLHttpRequest',
    Referer: CAIMOGU_HOME,
    Origin: 'https://www.caimogu.cc',
    Cookie: cookie,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`接口返回的不是 JSON（可能被风控/接口变更）：${url}`);
  }
  return { parsed, lastModified: res.headers.get('last-modified') || '' };
}

function normalizeCharacters(raw) {
  const list = [];
  for (const item of raw) {
    const id = String(item.id ?? '').trim();
    if (!id || id.startsWith('4')) continue;
    const attributes = Array.isArray(item.attributes) ? item.attributes : [];
    const attribute = ATTRIBUTES[Number(attributes[0])];
    const attackType = ATTACKS[Number(attributes[1])];
    const role = ROLES[Number(attributes[2])];
    const position = POSITIONS[Number(attributes[3])];
    const limitedType = LIMITED[Number(item.isLimited)];
    const name = String(item.nameCn ?? '').trim();
    const nameJp = String(item.name ?? '').trim();
    if (!attribute || !attackType || !role || !position || !limitedType || !name) {
      throw new Error(`角色 ${id || '?'} 字段无法解析：${JSON.stringify(item)}`);
    }
    list.push({
      id,
      name,
      nameJp,
      attribute,
      attackType,
      role,
      position,
      limitedType,
      sixStar: Boolean(item.sixStar),
      weapon1: Number(item.weapon1 ?? 0),
      weapon2: Number(item.weapon2 ?? 0),
      implementDate: String(item.implementDate ?? '').slice(0, 10),
      avatar: AVATAR_COLORS[attribute],
    });
  }
  list.sort(
    (a, b) => b.implementDate.localeCompare(a.implementDate) || Number(b.id) - Number(a.id),
  );
  return list;
}

function normalizeExEquipment(dataPayload, slotPayload, fetchedAt, cnNames = {}) {
  if (!Array.isArray(dataPayload) || dataPayload.length === 0) {
    throw new Error('青酱笔记 EX 装备数据不符合预期');
  }
  if (!slotPayload || typeof slotPayload !== 'object' || Array.isArray(slotPayload)) {
    throw new Error('青酱笔记 EX 装备槽位数据不符合预期');
  }
  const categories = {};
  const items = [];
  for (const group of dataPayload) {
    const category = Number(group?.category);
    const label = String(group?.name ?? '').trim();
    if (!Number.isFinite(category) || !label || !Array.isArray(group?.items)) {
      throw new Error(`EX 装备分类无法解析：${JSON.stringify(group)?.slice(0, 120)}`);
    }
    categories[String(category)] = label;
    for (const item of group.items) {
      const id = Number(item?.id);
      const nameJp = String(item?.name ?? '').trim();
      if (!Number.isFinite(id) || !nameJp) {
        throw new Error(`EX 装备条目无法解析：${JSON.stringify(item)?.slice(0, 120)}`);
      }
      // 优先用国服官方中文名（src/data/exequipment_cn.json）；国服尚未实装的回退日文原名。
      const nameCn = typeof cnNames[String(id)] === 'string' ? cnNames[String(id)].trim() : '';
      const entry = {
        id,
        name: nameCn || nameJp,
        nameJp,
        category,
        rarity: Number(item?.rarity ?? 0),
      };
      if (item?.talent !== undefined) entry.talent = Number(item.talent);
      // 主/副属性（用于「有没有 24 贯穿」「怎么配最暴力」这类问答与推荐）。
      if (item?.main_stat && typeof item.main_stat === 'object') entry.mainStat = item.main_stat;
      if (item?.sub_stat && typeof item.sub_stat === 'object') entry.subStat = item.sub_stat;
      items.push(entry);
    }
  }
  items.sort((a, b) => a.id - b.id);
  const slots = {};
  for (const [key, value] of Object.entries(slotPayload)) {
    const parsed = (Array.isArray(value) ? value : []).map(Number);
    if (parsed.length !== 4 || parsed.some((entry) => !Number.isFinite(entry) || entry <= 0)) {
      throw new Error(`角色 ${key} 的 EX 槽位类别无法解析`);
    }
    slots[String(key)] = parsed;
  }
  return {
    meta: {
      source: '青酱笔记',
      sourceUrl: PRIWIKI_EX_PAGE,
      dataUrl: PRIWIKI_EX_DATA_URL,
      slotUrl: PRIWIKI_EX_SLOT_URL,
      nameSource: '公主连结国服主数据（exequipment_cn.json 叠加官方中文名）',
      fetchedAt,
    },
    categories,
    items,
    slots,
  };
}

function normalizeClanBattle(iconPayload, dataPayload, characters, metaDates) {
  const icons = iconPayload?.data;
  const rows = dataPayload?.data;
  if (!Array.isArray(icons) || icons.length < 4 || !Array.isArray(rows)) {
    throw new Error('踩蘑菇接口结构不符合预期');
  }
  const bossIcons = icons[3];
  const bossNumberById = new Map();
  const bossNameById = new Map();
  bossIcons.forEach((item, index) => {
    bossNumberById.set(String(item.id), index + 1);
    bossNameById.set(String(item.id), String(item.iconValue ?? '').trim());
  });
  const characterById = new Map(characters.map((item) => [item.id, item]));

  let hiddenStageJobs = 0;
  const jobs = [];
  for (const row of rows) {
    const bossNumber = bossNumberById.get(String(row.id));
    if (!bossNumber) throw new Error(`未知 Boss ID：${row.id}`);
    const stage = STAGES[Number(row.stage)];
    const homework = Array.isArray(row.homework) ? row.homework : [];
    if (!stage) {
      hiddenStageJobs += homework.length;
      continue;
    }
    for (const hw of homework) {
      const team = (Array.isArray(hw.unit) ? hw.unit : []).map((unit) => String(unit));
      for (const charId of team) {
        if (!characterById.has(charId)) {
          throw new Error(`作业 ${hw.id} 引用了角色库中不存在的角色 ${charId}`);
        }
      }
      const attacks = new Set(team.map((charId) => characterById.get(charId).attackType));
      const type = attacks.size === 1 ? [...attacks][0] : '混编';
      const autoMode = { 2: '手动', 1: '自动/半自动', 0: '半自动' }[Number(hw.auto)] ?? '未知';
      const videos = (Array.isArray(hw.video) ? hw.video : [])
        .filter((video) => video && String(video.url ?? '').trim())
        .map((video) => ({
          title: String(video.text ?? '').trim() || '作业链接',
          url: String(video.url).trim(),
        }));
      const damageWan = Number(hw.damage);
      if (!Number.isFinite(damageWan)) throw new Error(`作业 ${hw.id} 伤害不是数字`);
      jobs.push({
        id: `cm-${hw.id}`,
        sn: String(hw.sn ?? '').trim(),
        boss: bossNumber,
        stage,
        team,
        damage: Math.round(damageWan * 10000),
        type,
        autoMode,
        remain: Number(hw.remain) === 1,
        videos,
        note: String(hw.info ?? '')
          .replace(/<br\s*\/?>/gi, '\n')
          .trim(),
        source: '踩蘑菇作业网',
      });
    }
  }

  const bosses = bossIcons.map((item, index) => ({
    id: `b${index + 1}`,
    number: index + 1,
    name: String(item.iconValue ?? '').trim(),
    hp: SAMPLE_BOSS_HP[index] ?? 6_000_000,
  }));

  return {
    meta: {
      source: '踩蘑菇作业网',
      sourceUrl: CAIMOGU_HOME,
      periodLabel: '最新一期',
      dataUpdatedAt: metaDates.dataUpdatedAt,
      fetchedAt: metaDates.fetchedAt,
      characterSource: '青酱笔记',
      characterSourceUrl: PRIWIKI_CHARA_PAGE,
      totalJobs: jobs.length,
      hiddenStageJobs,
      bossHpIsSample: true,
    },
    bosses,
    jobs,
  };
}

/** 读取国服官方 EX 装备中文名叠加表（src/data/exequipment_cn.json）；没有则返回空表。 */
async function readExEquipmentCnNames() {
  try {
    const raw = await fs.readFile(path.join(outDir, 'exequipment_cn.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.names === 'object' && parsed.names) return parsed.names;
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn(`读取 exequipment_cn.json 失败，EX 装备将使用日文名：${error.message}`);
    }
  }
  return {};
}

async function main() {
  await fs.mkdir(cacheDir, { recursive: true });
  console.log('→ 获取踩蘑菇首页 cookie…');
  const cookie = await fetchCaimoguCookie();
  console.log('→ 获取踩蘑菇图标与作业数据…');
  const iconResult = await fetchCaimoguJson(CAIMOGU_ICON_API, cookie);
  const dataResult = await fetchCaimoguJson(CAIMOGU_DATA_API, cookie);
  console.log('→ 获取青酱笔记角色数据…');
  const priwiki = await fetchText(PRIWIKI_CHARA_URL, { Referer: PRIWIKI_CHARA_PAGE, Accept: 'application/json' });
  const rawCharacters = JSON.parse(priwiki.text);
  if (!Array.isArray(rawCharacters)) throw new Error('青酱笔记角色数据不是数组');
  console.log('→ 获取青酱笔记 EX 装备数据…');
  const exData = await fetchText(PRIWIKI_EX_DATA_URL, { Referer: PRIWIKI_EX_PAGE, Accept: 'application/json' });
  const exSlot = await fetchText(PRIWIKI_EX_SLOT_URL, { Referer: PRIWIKI_EX_PAGE, Accept: 'application/json' });
  const cnNames = await readExEquipmentCnNames();
  const exEquipment = normalizeExEquipment(
    JSON.parse(exData.text),
    JSON.parse(exSlot.text),
    shanghaiIso(new Date()),
    cnNames,
  );

  const characters = normalizeCharacters(rawCharacters);
  const fetchedAt = shanghaiIso(new Date());
  const dataUpdatedAt = dataResult.lastModified
    ? shanghaiIso(new Date(dataResult.lastModified))
    : '';
  const clan = normalizeClanBattle(
    iconResult.parsed,
    dataResult.parsed,
    characters,
    { fetchedAt, dataUpdatedAt },
  );

  await fs.writeFile(
    path.join(outDir, 'characters.json'),
    `${JSON.stringify(characters, null, 2)}\n`,
    'utf8',
  );
  await fs.writeFile(
    path.join(outDir, 'exequipment.json'),
    `${JSON.stringify(exEquipment, null, 2)}\n`,
    'utf8',
  );
  await fs.writeFile(
    path.join(outDir, 'clanbattle.generated.json'),
    `${JSON.stringify(clan, null, 2)}\n`,
    'utf8',
  );

  // 缓存原始响应，便于排查接口变化（不参与构建）。
  await fs.writeFile(path.join(cacheDir, 'caimogu-icons.json'), JSON.stringify(iconResult.parsed), 'utf8');
  await fs.writeFile(path.join(cacheDir, 'caimogu-data.json'), JSON.stringify(dataResult.parsed), 'utf8');
  await fs.writeFile(path.join(cacheDir, 'priwiki-chara-data.json'), priwiki.text, 'utf8');
  await fs.writeFile(path.join(cacheDir, 'priwiki-exequipment-data.json'), exData.text, 'utf8');
  await fs.writeFile(path.join(cacheDir, 'priwiki-exequipment-slot.json'), exSlot.text, 'utf8');
  await fs.writeFile(
    path.join(cacheDir, 'meta.json'),
    JSON.stringify({ fetchedAt, dataUpdatedAt, headers: { 'last-modified': dataResult.lastModified } }, null, 2),
    'utf8',
  );

  const byStage = clan.jobs.reduce((acc, job) => {
    acc[job.stage] = (acc[job.stage] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`角色：${characters.length} 名（已排除 4xxxxx 隐藏角色）`);
  console.log(
    `EX 装备：${exEquipment.items.length} 件（${Object.keys(exEquipment.categories).length} 个类别），角色槽位类别 ${Object.keys(exEquipment.slots).length} 名`,
  );
  console.log(
    `公会战：${clan.jobs.length} 条可见作业，阶段 ${JSON.stringify(byStage)}；来源更新于 ${dataUpdatedAt || '未知'}，抓取于 ${fetchedAt}`,
  );
  if (clan.meta.hiddenStageJobs > 0) {
    console.log(`另有 ${clan.meta.hiddenStageJobs} 条作业位于页面隐藏阶段，未导入`);
  }
  console.log(`已写入 ${outDir}`);
}

main().catch((error) => {
  console.error('同步失败：', error);
  process.exitCode = 1;
});
