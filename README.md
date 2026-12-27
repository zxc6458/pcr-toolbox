# PCR Toolbox（公主连结国服工具箱）

面向《公主连结 Re:Dive》国服玩家的独立开源网页工具箱（React + TypeScript + Vite 前端 & 零框架依赖的 Python 后端）：

- **网页直接登录**：在「个人中心」页直接输入 B 站账号密码（支持极验人机验证）登录游戏，密码仅用于当次换取登录态，不落盘；凭据在本机后端加密保存，浏览器仅持有 `HttpOnly` 会话 Cookie。
- **个人中心**：查看角色 Box、体力/宝石/资源、剧情与露娜之塔进度。
- **支援角色管理**：查看「关卡·活动 / 地下城 / 团队战·露娜之塔」支援角色、支援时长与玛那收益，支持直接上架、下架、更换。
- **EX 装备管理**：查看普通 / 会战两套 EX 装备槽位与背包属性，支持校验槽位类别与彩装天赋并跨角色移装。
- **公会战实时看板与按 Boss 一键备战**：
  - 实时查看当前周目/阶段、1~5 王剩余血量与占比、今日剩余整刀、补偿刀、个人与公会近期出刀记录；
  - 选定目标 Boss 与作业阵容 → 自动核对 Box 与今日已用角色 → 列出公会可借支援 → **单次游戏会话一键批量换好全队会战 EX 装备**。
- **公共查询页**：活动日历、角色图鉴、升星/Rank 培养计算器、公会战作业表/排刀板/轴表。

> **数据说明**：本开源仓库**不包含**任何第三方抓取数据（角色图鉴、EX 装备图鉴、公会战作业表）与个人凭据/日志。克隆后请先运行 `npm run sync:data` 自动拉取最新公开数据。

## 目录结构

```text
.
├── src/                  # React + TypeScript 前端源码
├── scripts/              # 公开数据同步脚本（青酱笔记 / 踩蘑菇作业网）
├── server/               # 独立 Python 后端（静态站 + B站登录/极验 + 游戏协议 API）
│   ├── app.py            # 统一服务入口（默认 127.0.0.1:3100）
│   ├── pcr_auth.py       # B 站游戏 SDK 登录与极验协议
│   ├── pcr_game.py       # 游戏服务器 AES-256-CBC + msgpack 会话与接口
│   ├── pcr_accounts.py   # 本机加密账号存储（Windows DPAPI / Fernet）
│   ├── pcr_web.py        # SQLite 会话管理
│   └── requirements.txt  # Python 依赖（cryptography, msgpack）
├── NOTICE.md             # 第三方协议与素材署名说明
└── LICENSE               # MIT License（部分设备指纹模板遵循 CC BY-NC-SA 4.0，见 NOTICE.md）
```

## 快速开始

### 环境要求

- Node.js 18+
- Python 3.10+

### 1. 安装依赖并拉取数据 + 构建前端

```bash
npm install
npm run sync:data
```

`npm run sync:data` 会自动：
1. 从公开资料站同步最新角色图鉴、EX 装备图鉴与最新一期公会战作业到 `src/data/`；
2. 构建前端静态文件到 `dist/`。

### 2. 安装 Python 后端依赖并启动服务

```bash
pip install -r server/requirements.txt
python server/app.py --host 127.0.0.1 --port 3100
```

启动后在浏览器打开 `http://127.0.0.1:3100/`，点击左侧「个人中心」即可使用 B 站账号直接登录。

### 3. 本地开发与测试

```bash
# 前端开发（自动代理 /api/account 到本机 3100）
npm run dev

# 前端类型检查与单元测试
npx tsc --noEmit
npm test

# 后端离线单元测试
python -m unittest server/test_server.py
```

## 安全与免责声明

- 本项目为非官方开源工具，与 Bilibili 或《公主连结》官方无任何关联；非官方协议登录存在被风控或限制的风险，请自行评估后在本人本地环境使用。
- 登录密码只在内存中用于单次 B 站 SDK 登录，绝不落盘或写入日志；`access_key` 仅在本地后端加密保存，浏览器端永远接触不到。
- 如需公网自部署，请务必通过 HTTPS 反向代理（如 Cloudflare Tunnel / Nginx）转发到 `127.0.0.1:3100`，并传入 `--public-origin https://你的域名` 以启用 `Secure` Cookie 与来源校验。
- 第三方协议参考与署名见 [NOTICE.md](NOTICE.md)。

## Android APK 构建与使用

仓库已内置 Capacitor 配置与 GitHub Actions 工作流（`.github/workflows/build-apk.yml`），**无需本机安装 Android Studio**，且构建过程**完全离线、不抓取任何第三方数据**：

1. 推送代码到 GitHub `main` 分支（或在仓库 **Actions → Build Android APK** 页面点击 **Run workflow**）。
2. 等待约 2~3 分钟构建完成，在本次运行底部的 **Artifacts** 中下载 `pcr-toolbox-android-apk`，解压得到 `app-debug.apk` 并安装到安卓手机。
3. 打开 App 后：
   - 在「个人中心」填写你的后端地址（如公网域名 `https://your-domain.example.com` 或局域网电脑 `http://192.168.1.x:3100`，局域网使用时电脑端启动 `python server/app.py --host 0.0.0.0 --port 3100`），点击保存并登录；
   - 在「角色图鉴」点击「同步国服官方主数据」直接从国服官方 `master.mdb` 读取全量角色；
   - 在个人中心「公会战」点击「导入作业」即可导入你自己的刀表（支持 JSON 或逐行文本）并使用一键备战。
