# 部署到 Neon + Render（免费方案）

最终形态：

```
浏览器 ──HTTPS──▶ Render Web Service（Node，免费）
                        │
                        └──▶ Neon Postgres（免费，数据持久）
```

数据库不在本地磁盘上，所以 Render 免费实例休眠、重启、重新部署都**不会丢数据**——这正是作业（四）“刷新后数据还在”的要求。

---

## 一、准备两个免费账号

| 服务 | 用途 | 免费额度 |
|---|---|---|
| [neon.tech](https://neon.tech) | Postgres 数据库 | 0.5 GB 存储，够用 |
| [render.com](https://render.com) | 跑 Node 服务 | 免费 Web Service |

Render 需要从一个 Git 仓库拉代码，所以还需要一个 **GitHub 账号**（如果已有就跳过）。

---

## 二、创建数据库（Neon）

1. 注册后新建 Project，区域选 **Singapore**（离得近）
2. 建好后在 Dashboard 找到 **Connection string**，形如：

```
postgresql://neondb_owner:xxxxx@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
```

3. 复制这串，**注意保留末尾的 `?sslmode=require`**——代码靠它启用 SSL

> 表结构不用手动建。服务第一次启动会自己建表，并灌入 120 条档案和 3 个账号。

---

## 三、把代码推到 GitHub

在本目录执行（把 `你的用户名` 换成自己的）：

```bash
git init
git add .
git commit -m "rhine archive system"
git branch -M main
git remote add origin https://github.com/你的用户名/rhine-archive.git
git push -u origin main
```

> 仓库要**公开**（Render 免费版只支持公开仓库），或者用 Render 的 GitHub App 授权私有仓库。
> `.gitignore` 已经排除了 `node_modules`、`dist`、`server/data`，不会把依赖和本地库传上去。

---

## 四、在 Render 部署

1. 登录 Render → **New → Web Service** → 选刚才的 GitHub 仓库
2. 填这几项（其余默认）：

| 项 | 值 |
|---|---|
| Name | `rhine-archive` |
| Region | Singapore |
| Runtime | Node |
| Build Command | `npm install && npm run build` |
| Start Command | `node server/index.mjs` |
| Instance Type | **Free** |

3. 展开 **Environment Variables**，加三条：

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `DATABASE_URL` | 第二步复制的那串 Neon 连接串 |
| `SESSION_SECRET` | 随便一串 64 位十六进制，例如用 `openssl rand -hex 32` 生成 |

4. 点 **Create Web Service**，等 3–5 分钟构建

构建日志里看到这两行就成功了：

```
[seed] 120 条档案已入库
[archive-api] http://0.0.0.0:10000 (pg)
```

5. 拿到的地址形如 `https://rhine-archive-xxxx.onrender.com`——**这就是公网访问地址**，不用买域名

---

## 五、验收（对应作业要求）

关掉本地所有服务，只用公网地址：

1. 打开 `https://xxx.onrender.com` → 出现登录界面
2. 用 `joyce / rhine123` 登录 → 进入档案阵列
3. 点 `+ NEW ARCHIVE` 新建一条档案 → 保存
4. **按 F5 刷新** → 新档案还在 ✅
5. 用 `guest / guest123` 登录 → 看不到刚才那条机密档案 → 提交访问申请
6. 切回 `joyce` → `REQUESTS` → 批准
7. 再切 `guest` → 能读了

第 4 步就是作业里「确认数据已保存」的证据，录屏时**一定要拍到刷新动作**。

---

## 六、免费版的注意事项

- **冷启动**：15 分钟没人访问会休眠，下一次打开要等 30–60 秒。录屏前先访问一次“唤醒”它
- **别开 `DEV_LOGIN`**：那个免密登录接口只用于本地截图
- **报告里别写密码**：截图和录屏里出现密码框时，用圆点遮住或先清空

---

## 七、备选：不想用 GitHub

Render 也支持 **Deploy from a Dockerfile**，但仍需 Git 仓库。
如果完全不想碰 Git，可以改用 **Fly.io**（本目录的 `fly.toml` + `Dockerfile` 已备好，`fly deploy` 一条命令，但需要绑卡）。
