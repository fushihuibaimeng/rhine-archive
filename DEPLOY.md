# 部署（两个方案，选一个）

| | 方案 A · Fly.io | 方案 B · Render + Neon |
|---|---|---|
| 平台数 | **1 个** | 3 个（GitHub + Neon + Render） |
| 需要 Git 仓库 | 不需要 | 需要 |
| 需要绑卡 | **需要** | 不需要 |
| 花费 | 约 $2–4 / 月 | 0 |
| 数据库 | PGlite 跑在持久卷上 | Neon Postgres |
| 上手时间 | ~15 分钟 | ~25 分钟 |

两者数据都不会丢。**能绑卡就选 A，一分钱不想花选 B。**

---

# 方案 A · Fly.io（推荐）

数据库直接用 **PGlite**（跑在持久卷上的 Postgres），不需要额外买数据库服务。

## 1. 装命令行工具（Windows PowerShell）

```powershell
iwr https://fly.io/install.ps1 -useb | iex
```

装完重启终端，确认：

```bash
fly version
```

## 2. 注册并登录

```bash
fly auth signup      # 或 fly auth login
```

按提示绑卡（会被扣 $1 验证，随后退回）。

## 3. 部署（在本目录执行）

```bash
fly launch --no-deploy --copy-config --name rhine-archive-你的名字
fly volumes create rhine_data --size 1 --region nrt
fly secrets set SESSION_SECRET=<在这里填一串 64 位十六进制>
fly deploy
```

生成密钥可以用：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

第一次部署会构建 Docker 镜像，约 3–5 分钟。成功后：

```bash
fly open      # 直接用浏览器打开公网地址
```

地址形如 `https://rhine-archive-xxx.fly.dev`。

## 4. 验证

```bash
fly logs      # 应该能看到 [seed] 120 条档案已入库 / [archive-api] ... (pglite)
```

浏览器里登录 `joyce / rhine123` → 新建一条档案 → **F5 刷新** → 数据还在。

## 5. 注意

- `fly.toml` 里设了 `min_machines_running = 0`，空闲会挂起，下次访问自动唤醒（首次约 2–5 秒）
- **只能跑一台机器**（PGlite 不能被多实例同时写），`fly scale count 1` 保持默认即可
- 卷只有 1GB，够存几千条档案和图片

---

# 方案 B · Render + Neon（全免费，不需绑卡）

```
浏览器 ──HTTPS──▶ Render Web Service（Node，免费）
                        │
                        └──▶ Neon Postgres（免费，数据持久）
```

## 1. 创建数据库（Neon）

1. 注册 [neon.tech](https://neon.tech)，新建 Project，区域选 **Singapore**
2. 复制 **Connection string**，形如：

```
postgresql://neondb_owner:xxxx@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
```

> 表结构不用手动建，服务首次启动会自己建表并灌入 120 条档案。

## 2. 推到 GitHub

```bash
git init
git add .
git commit -m "rhine archive system"
git branch -M main
git remote add origin https://github.com/你的用户名/rhine-archive.git
git push -u origin main
```

> 免费版 Render 只支持公开仓库（或用 GitHub App 授权私有仓库）。
> `.gitignore` 已排除 `node_modules`、`dist`、`server/data`。

## 3. 在 Render 部署

**New → Web Service** → 选仓库，然后：

| 项 | 值 |
|---|---|
| Name | `rhine-archive` |
| Region | Singapore |
| Runtime | Node |
| Build Command | `npm install && npm run build` |
| Start Command | `node server/index.mjs` |
| Instance Type | **Free** |

环境变量加四条：

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `DATABASE_URL` | 第 1 步的 Neon 连接串 |
| `SESSION_SECRET` | 随机 64 位十六进制 |

部署成功后在日志里应看到 `[archive-api] http://0.0.0.0:10000 (pg)`，访问地址形如
`https://rhine-archive-xxxx.onrender.com`。

> 免费实例 15 分钟无访问会休眠，下次打开要等 30–60 秒。**录屏前先访问一次唤醒它。**

---

# 两个方案都要做的验收

关掉本地所有服务，只用公网地址：

1. 打开地址 → 出现登录界面
2. `joyce / rhine123` 登录 → 进入档案阵列
3. 点 `+ NEW ARCHIVE` 新建一条 → 保存
4. **按 F5 刷新 → 新档案还在** ✅（作业的评分点，录屏务必拍到刷新）
5. `guest / guest123` 登录 → 看不到那条机密档案 → 提交访问申请
6. 切回 `joyce` → `REQUESTS` → 批准
7. 再切 `guest` → 能读了

**报告和录屏里不要出现密码、密钥。**

---

## 关于上传的图片

图片保存在 `UPLOAD_DIR`（Fly 上是卷，Render 免费版是临时盘）。

- Fly：图片也在卷上，重部署不丢
- Render：档案文本在 Neon 里不会丢，但**上传的封面图会在重新部署后丢失**

作业只要求新增/修改的数据刷新后还在（文本已满足）。若录屏涉及上传图片，建议在 Render 上避开这一步，或改用 Fly。
