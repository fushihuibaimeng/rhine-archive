# 莱茵生命 · 档案管理系统（ANALYSIS OS）

基于《明日方舟》特别映像「莱茵生命：访问」的终端界面，做成一个**可登录、可管理、有密级审批**的档案管理系统。

视觉、开场动画与三维阵列沿用同目录的 RhineLabUI 工程（还原原片 5–40 秒），在其上补了后端、数据库、权限与表单。

---

## 快速开始

双击 **`启动终端.cmd`**，它会依次装依赖、起接口（:3200）、起前端（:5181）、打开浏览器。

手动：

```bash
npm install          # 国内网络可加 --registry=https://registry.npmmirror.com
npm run api          # 档案接口 http://127.0.0.1:3200
npm run dev          # 前端     http://127.0.0.1:5181
```

数据库在首次启动时自动建表并灌入 120 条档案。
本地默认用 **PGlite**（一个跑在磁盘上的 Postgres，数据在 `server/data/pg/`）；
设置 `DATABASE_URL` 就切换到真实 Postgres。

## 账号

| 账号 | 密码 | 角色 | 密级 | 可见档案 |
|---|---|---|---|---|
| `joyce` | `rhine123` | 管理员 | CONFIDENTIAL | 全部 120 条，可审批、可增删改 |
| `observer` | `observe123` | 读者 | INTERNAL | 106 条，机密档需申请 |
| `guest` | `guest123` | 读者 | PUBLIC | 80 条，机密与内部档需申请 |

## 演示路径（录屏顺序）

1. 用 `guest` 登录 → 开场 → 阵列显示 `01 / 17`（PUBLIC 档）
2. 按 `/` 打开目录 → 翻到标着 `REQUEST` 的档案 → 点开**目录卡**（正文遮蔽）
3. `REQUEST ACCESS` → 填理由 → 提交
4. 退出，用 `joyce` 登录 → 顶栏 `REQUESTS` → `APPROVE`
5. 回到 `guest` → 同一份档案变成 `AUTHORIZED`，可以读正文
6. 详情页点 `ACCESS LOG` → 看到申请与读取记录、剩余授权小时数

## 功能对照（对应作业要求）

| 要求 | 实现 |
|---|---|
| Node.js + Express + 数据库 | Express 4 + **Postgres**（生产用 Neon，本地用 PGlite，同一套 SQL） |
| 两张关联业务表 | `records` ↔ `access_requests`（外键 + 索引） |
| 100+ 初始化数据 | 120 条档案，5 个分类、5 个科室、3 个密级 |
| 增删改查 | 管理端 `NEW ARCHIVE` / 修订 / 归档；列表、详情、检索 |
| 业务流程 + 可验证规则 | 申请 → 审批 → 授权，5 条规则见下 |
| 注册 / 登录 / 权限 | scrypt 加盐 + HMAC 签名 cookie；角色 + 密级双重校验 |
| 实时筛选 + 服务端分页 | 目录检索：220ms 防抖、请求序号、每页 10 条、`PAGE 01 / 12` |
| 图片上传 | `multipart/form-data`，限 jpg/png/webp 且 ≤2MB |
| 主题 API | `GET /api/records/:id/access-timeline`（授权剩余时间 + 时间线） |

## 业务规则

| # | 规则 | 拒绝时 |
|---|---|---|
| R1 | 密级高于自己权限的档案，直接请求接口也读不到 | `403` |
| R2 | 同一用户对同一档案只能有一条待审申请 | `409` |
| R3 | 批准后授权 72 小时，到期自动失效（读时判断，不用定时任务） | `403` |
| R4 | 被驳回后 24 小时内不能重复申请 | `429` |
| R5 | 有未处理申请的档案不能删除，只能归档 | `409` |

权限校验在 SQL 与路由两层：列表按密级过滤，单条读取再判一次，**不依赖前端隐藏**。

## 数据模型

```
users          id, username UNIQUE, display, password_hash, role, clearance
sessions       id, user_id, created_at, expires_at, revoked
login_attempts key(username|ip), failures, first_at, locked_until
records        id, title, en, department, category, date, lead, level,
               abstract, findings(JSON), source, image, status, sort
access_requests id, record_id→records, user_id→users, reason, status,
                created_at, decided_at, decided_by, granted_until
access_logs    id, record_id→records, user_id→users, action, created_at
```

密级等级：`PUBLIC (1) < INTERNAL (2) < CONFIDENTIAL (3)`。

## 接口

| 方法 | 路径 | 权限 |
|---|---|---|
| POST | `/api/auth/register` · `/login` · `/logout` | — |
| POST | `/api/auth/password` | 登录（改密后其余会话立即失效） |
| POST | `/api/auth/logout-all` | 登录（退出全部设备） |
| GET | `/api/auth/me` | 登录 |
| GET | `/api/records` | 登录（按密级过滤；`include=locked` 用于目录） |
| GET | `/api/records/:id` | 有权限 |
| POST/PUT/DELETE | `/api/records[/:id]` | 管理员 |
| POST | `/api/records/:id/access-requests` | 读者 |
| GET | `/api/access-requests?scope=mine\|all` | 读者 / 管理员 |
| PATCH | `/api/access-requests/:id` | 管理员 |
| GET | `/api/records/:id/access-timeline` | 登录（读者只看自己的记录） |

## 目录结构

```
index.html            入口（加载 /src/entry.ts）
src/entry.ts          先登录，再加载主程序
src/auth.ts           会话与登录闸门
src/main.ts           界面状态机、阵列交互、检索
src/panels.ts         申请 / 审批 / 编辑 / 目录卡 / 访问记录
src/scene.ts          三维阵列（原始工程）
src/data.ts           从接口取档案（顶层 await）
server/index.mjs      Express 全部接口（Postgres 方言）
server/db.mjs         数据库适配层（pg / PGlite）
server/seed/          records.json（120 条的种子来源）
art/                  Blender 源文件与生成脚本
public/assets/        档案盒与拆解模型 GLB
public/fonts/         MiSans（小米开源字体，附 NOTICE）
```

## 安全相关

| 项 | 做法 |
|---|---|
| 密码存储 | scrypt + 16 字节随机盐，`timingSafeEqual` 比对 |
| 会话 | 服务端 `sessions` 表；cookie 只放 session id + HMAC 签名 |
| 登出 | 服务端标记 `revoked`，旧 cookie 立即失效 |
| 改密 | 吊销该用户全部会话，仅当前设备续期 |
| 登录限流 | 同一「账号+IP」15 分钟内失败 5 次，锁定 15 分钟，返回 `429 + Retry-After` |
| 越权 | 列表 SQL 层过滤密级；单条读取再判一次；上传限类型与大小 |

## 部署

见 `DEPLOY.md`：Neon（免费 Postgres）+ Render（免费 Node 托管）。

## 已知限制

- 限流是内存外的 SQLite 表，单机够用；多实例部署需要移到 Redis
- 三维阵列固定五列，某列档案少于 8 份时按列内循环补位
- `?panel=requests|new|search|password|settings|locked:R-001|log:R-001` 是演示用深链，方便录屏直接跳到某个面板
- `DEV_LOGIN=1` 时接口会挂载 `/dev-login/:username` 免密登录，**部署时不要开**

## 素材说明

- 视觉与动效：同目录 RhineLabUI 工程（原片 5–40 秒逐帧还原）
- 三维模型：Blender 制作，源文件在 `art/`
- 字体：MiSans（小米），许可见 `public/fonts/NOTICE.txt`
- 档案文本为基于公开设定的档案式写作，非游戏原文
