import type { GuildWarSeason, ProgressBoard } from '../types';

/** 示例榜单数据（演示用，非真实排名）。 */
export const guildWarSeasons: GuildWarSeason[] = [
  {
    id: '2026-12',
    label: '2026 年 12 月',
    dateRange: '12/18 05:00 - 12/24 05:00',
    updatedAt: '2026-12-20T06:00:00+08:00',
    rows: [
      { rank: 1, name: '星尘旅团', server: 'B服', score: 1_286_430_000, members: 30, trend: 'same', change: 0 },
      { rank: 2, name: '兰德索尔骑士团', server: 'B服', score: 1_251_980_000, members: 30, trend: 'up', change: 1 },
      { rank: 3, name: '佩可的饭团铺', server: 'B服', score: 1_207_650_000, members: 30, trend: 'down', change: 1 },
      { rank: 4, name: '月下茶会', server: 'B服', score: 1_164_320_000, members: 30, trend: 'up', change: 2 },
      { rank: 5, name: '苍蓝之刃', server: 'B服', score: 1_128_760_000, members: 30, trend: 'down', change: 1 },
      { rank: 6, name: '雪落之境', server: 'B服', score: 1_095_410_000, members: 30, trend: 'up', change: 3 },
      { rank: 7, name: '白夜极光', server: 'B服', score: 1_061_980_000, members: 30, trend: 'same', change: 0 },
      { rank: 8, name: '羊驼牧场', server: 'B服', score: 1_028_540_000, members: 30, trend: 'down', change: 2 },
      { rank: 9, name: '似似花的花园', server: 'B服', score: 995_120_000, members: 30, trend: 'up', change: 1 },
      { rank: 10, name: '咕咕咕', server: 'B服', score: 963_870_000, members: 29, trend: 'down', change: 1 },
      { rank: 11, name: '隔壁老王后援会', server: 'B服', score: 932_450_000, members: 30, trend: 'up', change: 1 },
      { rank: 12, name: '黎明之翼', server: 'B服', score: 901_230_000, members: 30, trend: 'same', change: 0 },
    ],
  },
  {
    id: '2026-11',
    label: '2026 年 11 月',
    dateRange: '11/20 05:00 - 11/26 05:00',
    updatedAt: '2026-11-26T06:00:00+08:00',
    rows: [
      { rank: 1, name: '兰德索尔骑士团', server: 'B服', score: 1_198_760_000, members: 30, trend: 'up', change: 1 },
      { rank: 2, name: '星尘旅团', server: 'B服', score: 1_181_450_000, members: 30, trend: 'down', change: 1 },
      { rank: 3, name: '苍蓝之刃', server: 'B服', score: 1_132_040_000, members: 30, trend: 'same', change: 0 },
      { rank: 4, name: '佩可的饭团铺', server: 'B服', score: 1_108_970_000, members: 30, trend: 'down', change: 2 },
      { rank: 5, name: '月下茶会', server: 'B服', score: 1_074_330_000, members: 30, trend: 'up', change: 3 },
      { rank: 6, name: '雪落之境', server: 'B服', score: 1_041_220_000, members: 30, trend: 'up', change: 1 },
      { rank: 7, name: '白夜极光', server: 'B服', score: 1_009_880_000, members: 30, trend: 'down', change: 1 },
      { rank: 8, name: '黎明之翼', server: 'B服', score: 978_560_000, members: 30, trend: 'same', change: 0 },
    ],
  },
];

export const progressBoards: ProgressBoard[] = [
  {
    id: 'xmas-score',
    label: '圣诞活动·积分榜',
    description: '活动期间累计积分排名（示例）',
    unit: '分',
    updatedAt: '2026-12-20T06:00:00+08:00',
    totalProgress: 68,
    rows: [
      { rank: 1, name: '星野', server: 'B服', score: 1_280_000, progress: 92 },
      { rank: 2, name: '饭团战士', server: 'B服', score: 1_196_000, progress: 86 },
      { rank: 3, name: '凯露的尾巴', server: 'B服', score: 1_105_000, progress: 79 },
      { rank: 4, name: '佩可亲卫队', server: 'B服', score: 1_030_000, progress: 74 },
      { rank: 5, name: '真步的茶会', server: 'B服', score: 958_000, progress: 69 },
      { rank: 6, name: '充电宝', server: 'B服', score: 884_000, progress: 63 },
      { rank: 7, name: '白夜', server: 'B服', score: 812_000, progress: 58 },
      { rank: 8, name: '咕咕', server: 'B服', score: 746_000, progress: 53 },
      { rank: 9, name: '月下茶会', server: 'B服', score: 682_000, progress: 49 },
      { rank: 10, name: '可可萝的尾巴', server: 'B服', score: 614_000, progress: 44 },
    ],
  },
  {
    id: 'luna-clear',
    label: '露娜之塔·攻略进度',
    description: '本回露娜之塔全服攻略进度（示例）',
    unit: '层',
    updatedAt: '2026-12-20T06:00:00+08:00',
    totalProgress: 61,
    rows: [
      { rank: 1, name: '星野', server: 'B服', score: 452, progress: 90 },
      { rank: 2, name: '真步的茶会', server: 'B服', score: 438, progress: 88 },
      { rank: 3, name: '佩可亲卫队', server: 'B服', score: 421, progress: 84 },
      { rank: 4, name: '凯露的尾巴', server: 'B服', score: 405, progress: 81 },
      { rank: 5, name: '白夜', server: 'B服', score: 389, progress: 78 },
      { rank: 6, name: '饭团战士', server: 'B服', score: 372, progress: 74 },
      { rank: 7, name: '月下茶会', server: 'B服', score: 355, progress: 71 },
      { rank: 8, name: '咕咕', server: 'B服', score: 341, progress: 68 },
      { rank: 9, name: '充电宝', server: 'B服', score: 320, progress: 64 },
      { rank: 10, name: '可可萝的尾巴', server: 'B服', score: 298, progress: 60 },
    ],
  },
];
