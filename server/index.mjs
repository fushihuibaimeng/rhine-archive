import express from 'express';
import multer from 'multer';
import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { db, initDb, SCHEMA } from './db.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const UPLOADS = process.env.UPLOAD_DIR
  ? process.env.UPLOAD_DIR
  : join(ROOT, '..', 'public', 'uploads');
mkdirSync(UPLOADS, { recursive: true });

const LEVELS = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL'];
const LEVEL_RANK = { PUBLIC: 1, INTERNAL: 2, CONFIDENTIAL: 3 };

/* ── 密码 ─────────────────────────────────────── */
const hashPassword = (plain) => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(plain, salt, 64).toString('hex')}`;
};
const verifyPassword = (plain, stored) => {
  const [algo, salt, hash] = String(stored).split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const calc = scryptSync(plain, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return calc.length === known.length && timingSafeEqual(calc, known);
};

/* ── 种子 ─────────────────────────────────────── */
async function seed() {
  const userCount = Number((await db.get('SELECT COUNT(*)::int AS n FROM users')).n);
  if (userCount === 0) {
    const ins = 'INSERT INTO users (username, display, password_hash, role, clearance) VALUES ($1,$2,$3,$4,$5)';
    await db.run(ins, ['joyce', 'JOYCE MOORE', hashPassword('rhine123'), 'admin', 'CONFIDENTIAL']);
    await db.run(ins, ['observer', 'OBSERVER-04', hashPassword('observe123'), 'reader', 'INTERNAL']);
    await db.run(ins, ['guest', 'GUEST-07', hashPassword('guest123'), 'reader', 'PUBLIC']);
    console.log('[seed] 账号 joyce/rhine123 · observer/observe123 · guest/guest123');
  }

  const recCount = Number((await db.get('SELECT COUNT(*)::int AS n FROM records')).n);
  if (recCount > 0) return;

  const base = JSON.parse(readFileSync(join(ROOT, 'seed', 'records.json'), 'utf8'));
  const depts = ['总辖构件科', '工程科', '生命科学科', '能量研究科', '特别项目组'];
  const cats = ['机构档案', '工程研究', '生命科学', '能量研究', '特别项目'];
  const words = ['观测', '样本', '回路', '中继', '穹顶', '节点', '序列', '折跃', '残响', '阈值'];
  const levelOf = (i) => (i % 9 === 0 ? 'CONFIDENTIAL' : i % 3 === 0 ? 'INTERNAL' : 'PUBLIC');

  const rows = [];
  base.forEach((r, i) => rows.push({ ...r, level: levelOf(i) }));
  for (let n = rows.length + 1; n <= 120; n++) {
    const w = words[n % words.length];
    rows.push({
      id: `R-${String(n).padStart(3, '0')}`,
      title: `${w}档案 ${String(n).padStart(3, '0')}`,
      en: `${w.toUpperCase()} FILE`,
      department: depts[n % depts.length],
      category: cats[n % cats.length],
      date: '跨期资料汇编',
      lead: 'ANALYSIS OS',
      level: levelOf(n - 1),
      abstract: `${depts[n % depts.length]}归档的${w}类记录，覆盖第 ${n} 号观测周期。内容含原始读数、复核意见与后续处置建议。`,
      findings: [`第 ${n} 号周期的原始读数已复核。`, '与相邻周期比对后未见越界。', '后续处置建议留待下次评审。'],
      source: 'https://prts.wiki/',
    });
  }

  await db.tx(async (t) => {
    let sort = 0;
    for (const r of rows) {
      await t.run(
        `INSERT INTO records
         (id, title, en, department, category, date, lead, level, abstract, findings, source, image, status, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [r.id, r.title, r.en, r.department, r.category, r.date, r.lead, r.level,
         r.abstract, JSON.stringify(r.findings ?? []), r.source, null, 'published', sort++],
      );
    }
  });
  console.log(`[seed] ${rows.length} 条档案已入库`);
}

/* ── 会话 ─────────────────────────────────────── */
if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.error('[fatal] 生产环境必须设置 SESSION_SECRET');
  process.exit(1);
}
const SECRET = process.env.SESSION_SECRET || 'dev-only-change-me';
const COOKIE = 'rhine_session';
const MAX_AGE = 7 * 24 * 3600 * 1000;
const sign = (body) => createHmac('sha256', SECRET).update(body).digest('base64url');

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function currentUser(req) {
  const raw = parseCookies(req)[COOKIE];
  if (!raw) return null;
  const [sid, sig] = raw.split('.');
  if (!sid || !sig || sign(sid) !== sig) return null;
  const session = await db.get(
    'SELECT * FROM sessions WHERE id = $1 AND revoked = 0 AND expires_at > now()', [sid]);
  if (!session) return null;
  return db.get(
    'SELECT id, username, display, role, clearance FROM users WHERE id = $1', [session.user_id]);
}

async function issue(row, res) {
  const sid = randomBytes(24).toString('hex');
  await db.run('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1,$2,$3)',
    [sid, row.id, new Date(Date.now() + MAX_AGE)]);
  res.setHeader('Set-Cookie',
    `${COOKIE}=${sid}.${sign(sid)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE / 1000}`);
}
async function revokeSession(req) {
  const raw = parseCookies(req)[COOKIE];
  if (!raw) return;
  await db.run('UPDATE sessions SET revoked = 1 WHERE id = $1', [raw.split('.')[0]]);
}
const revokeAllSessions = (userId) =>
  db.run('UPDATE sessions SET revoked = 1 WHERE user_id = $1', [userId]);

/* ── 登录限流 ─────────────────────────────────── */
const MAX_FAILURES = 5, WINDOW_MIN = 15, LOCK_MIN = 15;
const attemptKey = (req, username) => {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
    .toString().split(',')[0].trim();
  return `${username}|${ip}`;
};
async function checkLock(key) {
  const row = await db.get('SELECT locked_until FROM login_attempts WHERE key = $1', [key]);
  if (!row?.locked_until) return 0;
  const left = Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 1000);
  return left > 0 ? left : 0;
}
async function recordFailure(key) {
  const row = await db.get('SELECT * FROM login_attempts WHERE key = $1', [key]);
  if (!row) {
    await db.run('INSERT INTO login_attempts (key, failures) VALUES ($1, 1)', [key]);
    return;
  }
  const stale = new Date(row.first_at).getTime() < Date.now() - WINDOW_MIN * 60_000;
  const failures = stale ? 1 : Number(row.failures) + 1;
  const locked = failures >= MAX_FAILURES ? new Date(Date.now() + LOCK_MIN * 60_000) : null;
  await db.run(
    'UPDATE login_attempts SET failures=$1, first_at=$2, locked_until=$3 WHERE key=$4',
    [failures, stale ? new Date() : row.first_at, locked, key]);
}
const clearFailures = (key) => db.run('DELETE FROM login_attempts WHERE key = $1', [key]);

/* ── 权限 ─────────────────────────────────────── */
const isAdmin = (u) => u?.role === 'admin';
const canReadLevel = (u, level) => (LEVEL_RANK[level] ?? 1) <= (LEVEL_RANK[u?.clearance] ?? 0);

async function grantFor(userId, recordId) {
  const row = await db.get(
    `SELECT granted_until FROM access_requests
     WHERE record_id=$1 AND user_id=$2 AND status='approved'
       AND granted_until IS NOT NULL AND granted_until > now()
     ORDER BY id DESC LIMIT 1`, [recordId, userId]);
  return row ? { until: row.granted_until } : null;
}
async function canReadRecord(user, record) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (canReadLevel(user, record.level)) return true;
  return Boolean(await grantFor(user.id, record.id));
}
const toRecord = (row) => ({ ...row, findings: JSON.parse(row.findings || '[]') });

/* ── 应用 ─────────────────────────────────────── */
const app = express();
app.set('trust proxy', true);
app.use(express.json());

const ALLOWED = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const upload = multer({
  storage: multer.diskStorage({
    destination: (_q, _f, cb) => cb(null, UPLOADS),
    filename: (_q, file, cb) =>
      cb(null, `${Date.now()}-${randomBytes(4).toString('hex')}${extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_q, file, cb) => {
    if (!ALLOWED.has(extname(file.originalname).toLowerCase()))
      return cb(new Error('只允许 jpg / png / webp'));
    cb(null, true);
  },
});
const uploadOne = (req, res, next) =>
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({
      error: err.code === 'LIMIT_FILE_SIZE' ? '图片不能超过 2MB' : err.message,
    });
    next();
  });

const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ══ 认证 ══════════════════════════════════════ */
app.post('/api/auth/register', h(async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const display = String(req.body?.display || username).trim().slice(0, 24).toUpperCase();
  if (!/^[a-z0-9_]{3,16}$/.test(username))
    return res.status(400).json({ error: '账号需 3–16 位小写字母、数字或下划线' });
  if (password.length < 6) return res.status(400).json({ error: '密码至少 6 位' });
  if (await db.get('SELECT id FROM users WHERE username = $1', [username]))
    return res.status(409).json({ error: '该账号已存在' });

  const ins = await db.run(
    `INSERT INTO users (username, display, password_hash, role, clearance)
     VALUES ($1,$2,$3,'reader','PUBLIC') RETURNING id, username, display, role, clearance`,
    [username, display, hashPassword(password)]);
  const row = ins.rows[0];
  await issue(row, res);
  res.status(201).json({ user: row });
}));

app.post('/api/auth/login', h(async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const key = attemptKey(req, username);

  const locked = await checkLock(key);
  if (locked > 0) {
    res.setHeader('Retry-After', String(locked));
    return res.status(429).json({ error: `尝试次数过多，请 ${Math.ceil(locked / 60)} 分钟后再试` });
  }

  const row = await db.get('SELECT * FROM users WHERE username = $1', [username]);
  if (!row || !verifyPassword(password, row.password_hash)) {
    await recordFailure(key);
    return res.status(401).json({ error: '账号或密码不正确' });
  }

  await clearFailures(key);
  await issue(row, res);
  res.json({ user: { id: row.id, username: row.username, display: row.display, role: row.role, clearance: row.clearance } });
}));

app.post('/api/auth/logout', h(async (req, res) => {
  await revokeSession(req);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
  res.json({ ok: true });
}));

app.post('/api/auth/password', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '请先登录' });

  const current = String(req.body?.current || '');
  const next = String(req.body?.next || '');
  const row = await db.get('SELECT * FROM users WHERE id = $1', [user.id]);
  if (!verifyPassword(current, row.password_hash))
    return res.status(403).json({ error: '当前密码不正确' });
  if (next.length < 6) return res.status(400).json({ error: '新密码至少 6 位' });
  if (next === current) return res.status(400).json({ error: '新密码不能与当前相同' });

  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(next), user.id]);
  await revokeAllSessions(user.id);
  await issue(row, res);
  res.json({ ok: true });
}));

app.post('/api/auth/logout-all', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '请先登录' });
  await revokeAllSessions(user.id);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
  res.json({ ok: true });
}));

app.get('/api/auth/me', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '未登录' });
  res.json({ user });
}));

/* ══ 档案列表 ══════════════════════════════════ */
app.get('/api/records', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '请先登录' });

  const { category, q, level, include } = req.query;
  const asked = Number(req.query.pageSize);
  const size = Number.isFinite(asked) && asked >= 1 ? Math.min(500, Math.floor(asked)) : 20;
  const pageNo = Math.max(1, Number(req.query.page) || 1);
  const listAll = include === 'locked';

  const where = ["status = 'published'"];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };

  if (category && category !== '全部档案') where.push(`category = ${p(category)}`);
  if (level) where.push(`level = ${p(level)}`);
  if (q) {
    const k = p(`%${q}%`);
    where.push(`(id ILIKE ${k} OR title ILIKE ${k} OR en ILIKE ${k} OR department ILIKE ${k})`);
  }
  if (!isAdmin(user) && !listAll) {
    const own = LEVEL_RANK[user.clearance] ?? 0;
    const readable = LEVELS.filter((l) => LEVEL_RANK[l] <= own);
    const inList = readable.map((l) => p(l)).join(',');
    where.push(`(level IN (${inList}) OR id IN (
      SELECT record_id FROM access_requests
      WHERE user_id = ${p(user.id)} AND status='approved' AND granted_until > now()))`);
  }

  const clause = `WHERE ${where.join(' AND ')}`;
  const total = Number((await db.get(`SELECT COUNT(*)::int AS n FROM records ${clause}`, params)).n);
  const totalPages = Math.max(1, Math.ceil(total / size));
  const safePage = Math.min(pageNo, totalPages);
  const rows = await db.all(
    `SELECT * FROM records ${clause} ORDER BY sort LIMIT ${p(size)} OFFSET ${p((safePage - 1) * size)}`,
    params);

  const data = [];
  for (const row of rows) {
    const readable = await canReadRecord(user, row);
    const rec = toRecord(row);
    data.push(readable ? { ...rec, locked: false } : { ...rec, locked: true, abstract: '', findings: [] });
  }

  res.json({
    data, total, page: safePage, pageSize: size, totalPages,
    viewer: { clearance: user.clearance, role: user.role },
  });
}));

app.get('/api/records/categories', h(async (_req, res) => {
  const rows = await db.all(
    `SELECT category, COUNT(*)::int AS n FROM records
     WHERE status='published' GROUP BY category ORDER BY MIN(sort)`);
  res.json({ data: rows, total: rows.reduce((a, r) => a + Number(r.n), 0) });
}));

app.get('/api/records/:id', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '请先登录' });
  const row = await db.get('SELECT * FROM records WHERE id = $1', [req.params.id]);
  if (!row) return res.status(404).json({ error: '档案不存在' });
  if (!(await canReadRecord(user, row)))
    return res.status(403).json({ error: 'ACCESS DENIED：该档案密级高于你的权限，请提交访问申请', level: row.level });

  await db.run("INSERT INTO access_logs (record_id, user_id, action) VALUES ($1,$2,'read')",
    [row.id, user.id]);

  const granted = isAdmin(user) || canReadLevel(user, row.level) ? null : await grantFor(user.id, row.id);
  res.json({ data: toRecord(row), granted });
}));

/* ── 档案维护 ─────────────────────────────────── */
function parseRecord(body) {
  const v = {
    title: String(body.title || '').trim(),
    en: String(body.en || '').trim(),
    department: String(body.department || '').trim(),
    category: String(body.category || '').trim(),
    level: String(body.level || 'PUBLIC').toUpperCase(),
    abstract: String(body.abstract || '').trim(),
    date: String(body.date || '跨期资料汇编').trim(),
    lead: String(body.lead || 'ANALYSIS OS').trim(),
  };
  if (!v.title) return { error: '标题必填' };
  if (!v.department) return { error: '科室必填' };
  if (!v.category) return { error: '分类必填' };
  if (!LEVELS.includes(v.level)) return { error: '密级只能是 PUBLIC / INTERNAL / CONFIDENTIAL' };
  return { value: v };
}

app.post('/api/records', uploadOne, h(async (req, res) => {
  const user = await currentUser(req);
  if (!isAdmin(user)) return res.status(403).json({ error: '只有管理员能新建档案' });
  const parsed = parseRecord(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const v = parsed.value;

  const maxSort = Number((await db.get('SELECT COALESCE(MAX(sort),0)::int AS m FROM records')).m);
  let num = maxSort + 1;
  let id = `R-${String(num).padStart(3, '0')}`;
  while (await db.get('SELECT id FROM records WHERE id = $1', [id])) {
    num += 1;
    id = `R-${String(num).padStart(3, '0')}`;
  }

  const image = req.file ? `uploads/${req.file.filename}` : null;
  const out = await db.run(
    `INSERT INTO records (id,title,en,department,category,date,lead,level,abstract,findings,source,image,status,sort)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'[]','',$10,'published',$11) RETURNING *`,
    [id, v.title, v.en || v.title.toUpperCase(), v.department, v.category, v.date, v.lead,
     v.level, v.abstract, image, num]);
  res.status(201).json({ data: toRecord(out.rows[0]) });
}));

app.put('/api/records/:id', uploadOne, h(async (req, res) => {
  const user = await currentUser(req);
  if (!isAdmin(user)) return res.status(403).json({ error: '只有管理员能修改档案' });
  const row = await db.get('SELECT * FROM records WHERE id = $1', [req.params.id]);
  if (!row) return res.status(404).json({ error: '档案不存在' });
  const parsed = parseRecord(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const v = parsed.value;
  const image = req.file ? `uploads/${req.file.filename}` : row.image;

  const out = await db.run(
    `UPDATE records SET title=$1, en=$2, department=$3, category=$4, level=$5,
       abstract=$6, date=$7, lead=$8, image=$9, updated_at=now() WHERE id=$10 RETURNING *`,
    [v.title, v.en, v.department, v.category, v.level, v.abstract, v.date, v.lead, image, row.id]);
  res.json({ data: toRecord(out.rows[0]) });
}));

app.delete('/api/records/:id', h(async (req, res) => {
  const user = await currentUser(req);
  if (!isAdmin(user)) return res.status(403).json({ error: '只有管理员能删除档案' });
  const row = await db.get('SELECT * FROM records WHERE id = $1', [req.params.id]);
  if (!row) return res.status(404).json({ error: '档案不存在' });

  const pending = Number((await db.get(
    "SELECT COUNT(*)::int AS n FROM access_requests WHERE record_id=$1 AND status='pending'",
    [row.id])).n);
  if (pending > 0)
    return res.status(409).json({ error: `还有 ${pending} 条待审访问申请，不能删除；请先处理申请或改为归档` });

  if (row.status === 'published') {
    await db.run("UPDATE records SET status='archived', updated_at=now() WHERE id=$1", [row.id]);
    return res.json({ ok: true, archived: true, message: '档案已归档（不物理删除，保留访问记录）' });
  }
  await db.run('DELETE FROM records WHERE id = $1', [row.id]);
  res.json({ ok: true, deleted: true });
}));

/* ══ 访问申请 ══════════════════════════════════ */
const GRANT_HOURS = 72, REJECT_COOLDOWN_HOURS = 24;

app.post('/api/records/:id/access-requests', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '请先登录' });
  const record = await db.get('SELECT * FROM records WHERE id = $1', [req.params.id]);
  if (!record) return res.status(404).json({ error: '档案不存在' });
  if (canReadLevel(user, record.level))
    return res.status(400).json({ error: '你的权限已经可以读取该档案，无需申请' });

  if (await db.get("SELECT id FROM access_requests WHERE record_id=$1 AND user_id=$2 AND status='pending'",
    [record.id, user.id]))
    return res.status(409).json({ error: '你已经有一条待审申请，请等待处理' });

  const rejected = await db.get(
    `SELECT id FROM access_requests WHERE record_id=$1 AND user_id=$2 AND status='rejected'
       AND created_at > now() - interval '${REJECT_COOLDOWN_HOURS} hours'
     ORDER BY id DESC LIMIT 1`, [record.id, user.id]);
  if (rejected)
    return res.status(429).json({ error: `申请被驳回后 ${REJECT_COOLDOWN_HOURS} 小时内不能重复提交` });

  const out = await db.run(
    `INSERT INTO access_requests (record_id, user_id, reason) VALUES ($1,$2,$3) RETURNING *`,
    [record.id, user.id, String(req.body?.reason || '').slice(0, 200)]);
  res.status(201).json({ data: out.rows[0] });
}));

app.get('/api/access-requests', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '请先登录' });
  const scope = String(req.query.scope || 'mine');

  const rows = isAdmin(user) && scope === 'all'
    ? await db.all(`SELECT r.*, u.display AS user_display, rec.title AS record_title, rec.level AS record_level
        FROM access_requests r
        JOIN users u ON u.id = r.user_id
        JOIN records rec ON rec.id = r.record_id
        ORDER BY (r.status='pending') DESC, r.id DESC`)
    : await db.all(`SELECT r.*, rec.title AS record_title, rec.level AS record_level
        FROM access_requests r JOIN records rec ON rec.id = r.record_id
        WHERE r.user_id = $1 ORDER BY r.id DESC`, [user.id]);

  res.json({ data: rows });
}));

app.patch('/api/access-requests/:id', h(async (req, res) => {
  const user = await currentUser(req);
  if (!isAdmin(user)) return res.status(403).json({ error: '只有管理员能处理申请' });
  const row = await db.get('SELECT * FROM access_requests WHERE id = $1', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '申请不存在' });
  if (row.status !== 'pending') return res.status(409).json({ error: '该申请已处理过' });

  const decision = String(req.body?.decision || '');
  if (!['approve', 'reject'].includes(decision))
    return res.status(400).json({ error: 'decision 只能是 approve 或 reject' });

  const out = decision === 'approve'
    ? await db.run(
      `UPDATE access_requests SET status='approved', decided_at=now(), decided_by=$1,
         granted_until=now() + interval '${GRANT_HOURS} hours' WHERE id=$2 RETURNING *`,
      [user.id, row.id])
    : await db.run(
      `UPDATE access_requests SET status='rejected', decided_at=now(), decided_by=$1
       WHERE id=$2 RETURNING *`, [user.id, row.id]);

  res.json({ data: out.rows[0] });
}));

/* ══ 访问时间线 ════════════════════════════════ */
app.get('/api/records/:id/access-timeline', h(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '请先登录' });
  const record = await db.get('SELECT id, title, en, department, level FROM records WHERE id = $1',
    [req.params.id]);
  if (!record) return res.status(404).json({ error: '档案不存在' });

  const admin = isAdmin(user);
  const timeline = admin
    ? await db.all(`SELECT r.id, r.status, r.created_at, r.decided_at, r.granted_until,
          u.display AS user_display
        FROM access_requests r JOIN users u ON u.id = r.user_id
        WHERE r.record_id = $1 ORDER BY r.id DESC`, [record.id])
    : await db.all(`SELECT r.id, r.status, r.created_at, r.decided_at, r.granted_until,
          u.display AS user_display
        FROM access_requests r JOIN users u ON u.id = r.user_id
        WHERE r.record_id = $1 AND r.user_id = $2 ORDER BY r.id DESC`, [record.id, user.id]);

  const reads = admin
    ? await db.all(`SELECT l.id, l.action, l.created_at, u.display AS user_display
        FROM access_logs l JOIN users u ON u.id = l.user_id
        WHERE l.record_id = $1 ORDER BY l.id DESC LIMIT 20`, [record.id])
    : await db.all(`SELECT l.id, l.action, l.created_at, u.display AS user_display
        FROM access_logs l JOIN users u ON u.id = l.user_id
        WHERE l.record_id = $1 AND l.user_id = $2 ORDER BY l.id DESC LIMIT 20`,
      [record.id, user.id]);

  const now = Date.now();
  const withHours = timeline.map((t) => ({
    ...t,
    remainingHours: t.granted_until
      ? Math.max(0, Math.round((new Date(t.granted_until).getTime() - now) / 36e5))
      : null,
  }));

  res.json({
    record,
    canRead: await canReadRecord(user, await db.get('SELECT * FROM records WHERE id=$1', [record.id])),
    pending: withHours.filter((t) => t.status === 'pending').length,
    myRequest: withHours.find((t) => t.status === 'pending' && t.user_display === user.display) ?? null,
    timeline: withHours,
    reads,
  });
}));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在' }));

/* 前端构建产物 */
const DIST = join(ROOT, '..', 'dist');
if (existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(DIST, 'index.html')));
  console.log('[static] 已挂载 dist/');
}

if (process.env.DEV_LOGIN === '1') {
  app.get('/dev-login/:username', h(async (req, res) => {
    const row = await db.get('SELECT * FROM users WHERE username = $1', [req.params.username]);
    if (!row) return res.status(404).send('no such user');
    await issue(row, res);
    res.type('text/plain').send(`logged in as ${row.username} (${row.display}, ${row.clearance})`);
  }));
  console.log('[dev] /dev-login/:username');
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: '服务器内部错误' });
});

/* ── 启动 ─────────────────────────────────────── */
const PORT = Number(process.env.PORT || 3200);
const HOST = process.env.HOST || '127.0.0.1';

await initDb();
await db.exec(SCHEMA);
await db.run("DELETE FROM sessions WHERE expires_at < now() - interval '1 day'");
await seed();

app.listen(PORT, HOST, () => console.log(`[archive-api] http://${HOST}:${PORT} (${db.kind})`));
