import type { GachaPool, GameEvent } from '../types';

/**
 * 官方「活动半月刊（12月下）」结构化数据（人工整理）。
 *
 * 来源：公主连结ReDive 官方 B 站动态
 *   https://www.bilibili.com/opus/1278945055636193305
 * 该帖的排期全部写在一张长图里，正文没有开始/结束时间；这里的日期是逐项读图后整理的。
 * 每次官方发布新一期半月刊后需要人工更新，时效性以官方原帖和游戏内公告为准。
 *
 * 范围：活动/福利与扭蛋卡池。礼包、商店上架、内容更新、家具等非活动条目未收录，
 * 完整内容请查看官方原帖图片。
 */
export const calendarMeta = {
  label: '活动半月刊（12月下）',
  sourceName: '公主连结ReDive 官方 B 站动态',
  sourceUrl: 'https://www.bilibili.com/opus/1278945055636193305',
  imageUrl:
    'https://i0.hdslb.com/bfs/new_dyn/7dc6a9bd66c6a49367918fb6f5036bf2353840826.png',
  publishedAt: '2026-12-07T12:00:00+08:00',
  organizedAt: '2026-12-20T11:10:00+08:00',
} as const;

export const events: GameEvent[] = [
  {
    id: 'official-202612-02-free-ten',
    title: '每日一次免费十连',
    kind: '福利',
    start: '2026-12-20T05:00:00+08:00',
    end: '2027-01-03T04:59:00+08:00',
    description: '活动期间每天可免费进行一次十连，最高可免费 140 抽。',
  },
  {
    id: 'official-202612-16-normal-drop',
    title: '「普通关卡」装备道具掉落量 3 倍、玛那掉落量 2 倍庆典',
    kind: '福利',
    start: '2026-12-14T05:00:00+08:00',
    end: '2026-12-26T04:59:00+08:00',
    description: '普通关卡装备道具掉落量 3 倍，玛那掉落量 2 倍。',
  },
  {
    id: 'official-202612-17-dungeon-mana',
    title: '「地下城」玛那 2 倍庆典',
    kind: '福利',
    start: '2026-12-14T05:00:00+08:00',
    end: '2027-01-06T04:59:00+08:00',
    description: '地下城玛那掉落量 2 倍。',
  },
  {
    id: 'official-202612-18-luna-tower-lost-dimension',
    title: '「露娜之塔 次元断层」',
    kind: '露娜之塔',
    start: '2026-12-16T00:00:00+08:00',
    end: '2026-12-21T23:59:00+08:00',
    description: '限时开放的露娜之塔「次元断层」，记得挑战。',
  },
  {
    id: 'official-202612-19-hard-drop-1',
    title: '「困难关卡」掉落量 2 倍庆典',
    kind: '福利',
    start: '2026-12-16T05:00:00+08:00',
    end: '2026-12-19T04:59:00+08:00',
    description: '困难关卡掉落量 2 倍。',
  },
  {
    id: 'official-202612-20-hard-drop-2',
    title: '「困难关卡」掉落量 2 倍庆典',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2026-12-26T04:59:00+08:00',
    description: '困难关卡掉落量 2 倍。',
  },
  {
    id: 'official-202612-21-hard-challenge-plus3',
    title: '「困难关卡」挑战次数 +3 庆典活动',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2026-12-26T04:59:00+08:00',
    description: '困难关卡挑战次数 +3。',
  },
  {
    id: 'official-202612-22-very-hard-drop-2',
    title: '「高难关卡」掉落量 2 倍庆典',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2026-12-26T04:59:00+08:00',
    description: '高难关卡掉落量 2 倍。',
  },
  {
    id: 'official-202612-23-very-hard-challenge-plus3',
    title: '「高难关卡」挑战次数 +3 庆典活动',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2026-12-26T04:59:00+08:00',
    description: '高难关卡挑战次数 +3。',
  },
  {
    id: 'official-202612-24-sanctuary-temple-drop',
    title: '「圣迹调查」「神殿调查」掉落量 3 倍庆典',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2026-12-26T04:59:00+08:00',
    description: '圣迹调查与神殿调查掉落量 3 倍。',
  },
  {
    id: 'official-202612-25-explore-drop',
    title: '「探索」掉落量 3 倍庆典',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2027-01-06T04:59:00+08:00',
    description: '探索掉落量 3 倍。',
  },
  {
    id: 'official-202612-26-master-coin',
    title: '大师币获得量 2.5 倍庆典活动',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2027-01-06T04:59:00+08:00',
    description: '大师币获得量 2.5 倍。',
  },
  {
    id: 'official-202612-27-stamina-x2',
    title: '每日体力获得量 2 倍庆典',
    kind: '福利',
    start: '2026-12-21T05:00:00+08:00',
    end: '2027-01-06T04:59:00+08:00',
    description: '每日获得的体力为平时的 2 倍。',
  },
  {
    id: 'official-202612-28-player-exp-x2',
    title: '「消耗体力时」获得 2 倍玩家经验值',
    kind: '福利',
    start: '2026-12-24T05:00:00+08:00',
    end: '2027-01-06T04:59:00+08:00',
    description: '消耗体力时获得的玩家经验值为平时的 2 倍。',
  },
  {
    id: 'official-202612-30-team-battle',
    title: '「12月团队战」即将开启 & 训练模式开放',
    kind: '公会战',
    start: '2026-12-25T05:00:00+08:00',
    end: '2026-12-29T23:59:00+08:00',
    description: '与行会成员合作讨伐首领魔物，训练模式同步开放。',
  },
  {
    id: 'official-202612-31-hard-drop-x3',
    title: '「困难关卡」掉落量 3 倍庆典',
    kind: '福利',
    start: '2026-12-26T05:00:00+08:00',
    end: '2027-01-06T04:59:00+08:00',
    description: '困难关卡掉落量 3 倍。',
  },
  {
    id: 'official-202612-32-very-hard-drop-x3',
    title: '「高难关卡」掉落量 3 倍庆典',
    kind: '福利',
    start: '2026-12-26T05:00:00+08:00',
    end: '2027-01-06T04:59:00+08:00',
    description: '高难关卡掉落量 3 倍。',
  },
  {
    id: 'official-202612-33-dawn-realm-maze',
    title: '「黎明界迷宫」通行证获得量 +1 庆典',
    kind: '福利',
    start: '2026-12-26T00:00:00+08:00',
    end: '2027-01-01T23:59:00+08:00',
    description: '黎明界迷宫通行证获得量 +1。',
  },
];

export const gachaPools: GachaPool[] = [
  {
    id: 'official-202612-01-pool-misora',
    title: '精选扭蛋·美空（圣诞节）',
    type: '精选',
    start: '2026-12-14T11:00:00+08:00',
    end: '2026-12-20T10:59:00+08:00',
    featured: ['1363'],
    note: '★3「美空（圣诞节）」出现概率提升！官方图中开始时间为“维护后”。',
  },
  {
    id: 'official-202612-03-pool-bonus-select',
    title: '自选附奖扭蛋',
    type: '附奖',
    start: '2026-12-20T11:00:00+08:00',
    end: '2026-12-30T08:59:00+08:00',
    featured: [],
    note: '附奖可自由选择出现率提升的角色。',
  },
  {
    id: 'official-202612-04-pool-bonus-guaranteed',
    title: '★3必得附奖扭蛋（圣诞节）',
    type: '必得',
    start: '2026-12-20T11:00:00+08:00',
    end: '2026-12-30T08:59:00+08:00',
    featured: [],
    note: '只限 1 次，10 连必得圣诞节角色。',
  },
];
