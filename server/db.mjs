/* ══════════════════════════════════════════════════════
   db.mjs —— 数据库适配层
   一律使用 Postgres 方言（$1 占位符、now()、LEAST）。
   有 DATABASE_URL 时连真实 Postgres（Neon / Supabase），
   否则用 PGlite（同样是 Postgres，跑在本地磁盘上）。
   ══════════════════════════════════════════════════════ */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));

let adapter = null;

export async function initDb() {
  if (adapter) return adapter;

  const url = process.env.DATABASE_URL;
  if (url) {
    const pg = (await import('pg')).default;
    const needsSsl = /sslmode=require/.test(url) || process.env.PGSSL === '1';
    const pool = new pg.Pool({
      connectionString: url,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
    adapter = {
      kind: 'pg',
      all: async (sql, params = []) => (await pool.query(sql, params)).rows,
      run: async (sql, params = []) => {
        const r = await pool.query(sql, params);
        return { changes: r.rowCount, rows: r.rows };
      },
      tx: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const t = {
            all: async (s, p = []) => (await c.query(s, p)).rows,
            run: async (s, p = []) => {
              const r = await c.query(s, p);
              return { changes: r.rowCount, rows: r.rows };
            },
          };
          const out = await fn(t);
          await c.query('COMMIT');
          return out;
        } catch (e) {
          await c.query('ROLLBACK');
          throw e;
        } finally {
          c.release();
        }
      },
      exec: (sql) => pool.query(sql),
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.PGLITE_DIR || join(ROOT, 'data', 'pg');
    mkdirSync(dir, { recursive: true });
    const pglite = new PGlite(dir);
    adapter = {
      kind: 'pglite',
      all: async (sql, params = []) => (await pglite.query(sql, params)).rows,
      run: async (sql, params = []) => {
        const r = await pglite.query(sql, params);
        return { changes: r.affectedRows ?? 0, rows: r.rows };
      },
      tx: async (fn) => {
        await pglite.query('BEGIN');
        try {
          const t = {
            all: async (s, p = []) => (await pglite.query(s, p)).rows,
            run: async (s, p = []) => {
              const r = await pglite.query(s, p);
              return { changes: r.affectedRows ?? 0, rows: r.rows };
            },
          };
          const out = await fn(t);
          await pglite.query('COMMIT');
          return out;
        } catch (e) {
          await pglite.query('ROLLBACK');
          throw e;
        }
      },
      exec: (sql) => pglite.exec(sql),   // PGlite 的 query() 走预处理语句，多语句必须用 exec
      close: () => pglite.close(),
    };
  }
  return adapter;
}

export const db = {
  get kind() { return adapter?.kind ?? 'none'; },
  all: (sql, params) => adapter.all(sql, params),
  get: async (sql, params) => ((await adapter.all(sql, params))[0] ?? null),
  run: (sql, params) => adapter.run(sql, params),
  tx: (fn) => adapter.tx(fn),
  exec: (sql) => adapter.exec(sql),
  close: () => adapter.close(),
};

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  display       TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('reader','admin')),
  clearance     TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (clearance IN ('PUBLIC','INTERNAL','CONFIDENTIAL')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS records (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  en          TEXT NOT NULL,
  department  TEXT NOT NULL,
  category    TEXT NOT NULL,
  date        TEXT NOT NULL,
  lead        TEXT NOT NULL,
  level       TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (level IN ('PUBLIC','INTERNAL','CONFIDENTIAL')),
  abstract    TEXT NOT NULL,
  findings    TEXT NOT NULL,
  source      TEXT NOT NULL,
  image       TEXT,
  status      TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','archived')),
  sort        INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS access_requests (
  id            SERIAL PRIMARY KEY,
  record_id     TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason        TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ,
  decided_by    INTEGER,
  granted_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS access_logs (
  id         SERIAL PRIMARY KEY,
  record_id  TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action     TEXT NOT NULL DEFAULT 'read',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS login_attempts (
  key          TEXT PRIMARY KEY,
  failures     INTEGER NOT NULL DEFAULT 0,
  first_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_records_cat    ON records(category, sort);
CREATE INDEX IF NOT EXISTS idx_req_user       ON access_requests(user_id, status);
CREATE INDEX IF NOT EXISTS idx_req_record     ON access_requests(record_id, status);
CREATE INDEX IF NOT EXISTS idx_log_record     ON access_logs(record_id, id);
CREATE INDEX IF NOT EXISTS idx_sessions_user  ON sessions(user_id);
`;
