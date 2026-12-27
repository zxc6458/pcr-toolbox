/**
 * 为无第三方数据的纯离线构建（如 GitHub Actions 编译 APK）初始化空数据占位文件。
 * 角色图鉴在运行时从国服官方 master.mdb 同步，公会战作业由用户自行导入。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, '..', 'src', 'data');

const defaults = {
  'characters.json': [],
  'exequipment.json': {
    meta: { source: 'game_server', fetchedAt: '' },
    categories: {},
    items: [],
    slots: {},
  },
  'clanbattle.generated.json': {
    meta: {
      source: '用户自定义导入',
      sourceUrl: '',
      periodLabel: '自定义',
      dataUpdatedAt: '',
      fetchedAt: '',
      characterSource: '国服官方 master.mdb',
      characterSourceUrl: '',
      totalJobs: 0,
      hiddenStageJobs: 0,
      bossHpIsSample: true,
    },
    bosses: [
      { id: 'b1', number: 1, name: '1 王', hp: 6000000 },
      { id: 'b2', number: 2, name: '2 王', hp: 8000000 },
      { id: 'b3', number: 3, name: '3 王', hp: 10000000 },
      { id: 'b4', number: 4, name: '4 王', hp: 12000000 },
      { id: 'b5', number: 5, name: '5 王', hp: 15000000 },
    ],
    jobs: [],
  },
};

await fs.mkdir(dataDir, { recursive: true });
for (const [name, payload] of Object.entries(defaults)) {
  const filePath = path.join(dataDir, name);
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(`initialized empty ${name}`);
  }
}
