/* ══════════════════════════════════════════════════════
   mock.ts —— 纯前端预览模式
   不连 Express、不连数据库：拦截 /api/*，用内存数据回答。
   仅在 URL 带 ?mock=1 时由 entry.ts 动态载入。
   ══════════════════════════════════════════════════════ */

type Rec = Record<string, any>;
const RANK: Record<string, number> = { PUBLIC: 1, INTERNAL: 2, CONFIDENTIAL: 3 };

const demoUser = {
  id: 1, username: "joyce", display: "JOYCE MOORE",
  role: "admin" as const, clearance: "CONFIDENTIAL" as const,
};

let records: Rec[] = [];
let requests: Rec[] = [
  {
    id: 1, record_id: "R-004", user_id: 3, reason: "需要比对第 3 周期的读数",
    status: "pending", created_at: "2026-12-20 07:51:56",
    record_title: "能量转换", record_level: "INTERNAL", user_display: "GUEST-07",
  },
];

function buildRecords(base: Rec[]) {
  const depts = ["总辖构件科", "工程科", "生命科学科", "能量研究科", "特别项目组"];
  const cats = ["机构档案", "工程研究", "生命科学", "能量研究", "特别项目"];
  const words = ["观测", "样本", "回路", "中继", "穹顶", "节点", "序列", "折跃", "残响", "阈值"];
  const levelOf = (i: number) => (i % 9 === 0 ? "CONFIDENTIAL" : i % 3 === 0 ? "INTERNAL" : "PUBLIC");

  const out: Rec[] = base.map((r, i) => ({
    ...r,
    id: `R-${String(i + 1).padStart(3, "0")}`,
    level: levelOf(i),
    image: null,
    status: "published",
    sort: i,
  }));

  for (let n = out.length + 1; n <= 120; n++) {
    const w = words[n % words.length];
    out.push({
      id: `R-${String(n).padStart(3, "0")}`,
      title: `${w}档案 ${String(n).padStart(3, "0")}`,
      en: `${w.toUpperCase()} FILE`,
      department: depts[n % depts.length],
      category: cats[n % cats.length],
      date: "跨期资料汇编",
      lead: "ANALYSIS OS",
      level: levelOf(n - 1),
      abstract: `${depts[n % depts.length]}归档的${w}类记录，覆盖第 ${n} 号观测周期。内容含原始读数、复核意见与后续处置建议。`,
      findings: [`第 ${n} 号周期的原始读数已复核。`, "与相邻周期比对后未见越界。", "后续处置建议留待下次评审。"],
      source: "https://prts.wiki/",
      image: null,
      status: "published",
      sort: n - 1,
    });
  }
  return out;
}

function canRead(level: string) {
  return RANK[level] <= RANK[demoUser.clearance];
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export async function installMock() {
  const seed = await fetch("/server/seed/records.json").then((r) => r.json());
  records = buildRecords(seed);

  const realFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(url, location.origin);
    if (!u.pathname.startsWith("/api/")) return realFetch(input as RequestInfo, init);

    const method = (init?.method || "GET").toUpperCase();
    const path = u.pathname;

    /* 认证 */
    if (path === "/api/auth/me") return json({ user: demoUser });
    if (path === "/api/auth/login" || path === "/api/auth/register") return json({ user: demoUser });
    if (path === "/api/auth/logout" || path === "/api/auth/logout-all" || path === "/api/auth/password")
      return json({ ok: true });

    /* 目录 / 列表 */
    if (path === "/api/records") {
      const q = (u.searchParams.get("q") || "").toLowerCase();
      const category = u.searchParams.get("category") || "";
      const size = Number(u.searchParams.get("pageSize") || 20);
      const page = Number(u.searchParams.get("page") || 1);
      const includeLocked = u.searchParams.get("include") === "locked";

      let rows = records.filter((r) => r.status === "published");
      if (category && category !== "全部档案") rows = rows.filter((r) => r.category === category);
      if (q) rows = rows.filter((r) => `${r.id} ${r.title} ${r.en} ${r.department}`.toLowerCase().includes(q));
      if (!includeLocked) rows = rows.filter((r) => canRead(r.level));

      const total = rows.length;
      const totalPages = Math.max(1, Math.ceil(total / size));
      const safePage = Math.min(page, totalPages);
      const slice = rows.slice((safePage - 1) * size, safePage * size)
        .map((r) => (canRead(r.level) ? { ...r, locked: false } : { ...r, locked: true, abstract: "", findings: [] }));

      return json({ data: slice, total, page: safePage, pageSize: size, totalPages, viewer: demoUser });
    }

    /* 单条 */
    const one = path.match(/^\/api\/records\/([^/]+)$/);
    if (one && method === "GET") {
      const rec = records.find((r) => r.id === decodeURIComponent(one[1]));
      if (!rec) return json({ error: "档案不存在" }, 404);
      if (!canRead(rec.level)) return json({ error: "ACCESS DENIED：该档案密级高于你的权限", level: rec.level }, 403);
      return json({ data: rec, granted: null });
    }

    /* 时间线 */
    const tl = path.match(/^\/api\/records\/([^/]+)\/access-timeline$/);
    if (tl) {
      const rec = records.find((r) => r.id === decodeURIComponent(tl[1]));
      if (!rec) return json({ error: "档案不存在" }, 404);
      return json({
        record: { id: rec.id, title: rec.title, en: rec.en, department: rec.department, level: rec.level },
        canRead: canRead(rec.level),
        pending: requests.filter((r) => r.record_id === rec.id && r.status === "pending").length,
        myRequest: null,
        timeline: requests.filter((r) => r.record_id === rec.id).map((r) => ({ ...r, remainingHours: null })),
        reads: [],
      });
    }

    /* 申请 */
    if (/^\/api\/records\/[^/]+\/access-requests$/.test(path) && method === "POST") {
      const id = decodeURIComponent(path.split("/")[3]);
      const rec = records.find((r) => r.id === id);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const row = {
        id: requests.length + 1, record_id: id, user_id: 3, reason: body.reason || "",
        status: "pending", created_at: new Date().toISOString().slice(0, 19).replace("T", " "),
        record_title: rec?.title ?? id, record_level: rec?.level ?? "CONFIDENTIAL", user_display: "GUEST-07",
      };
      requests = [row, ...requests];
      return json({ data: row }, 201);
    }

    if (path === "/api/access-requests") return json({ data: requests });
    if (/^\/api\/access-requests\/\d+$/.test(path) && method === "PATCH") {
      const id = Number(path.split("/").pop());
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const row = requests.find((r) => r.id === id);
      if (row) row.status = body.decision === "approve" ? "approved" : "rejected";
      return json({ data: row ?? {} });
    }

    /* 档案维护：预览模式只回成功 */
    if (path.startsWith("/api/records") && ["POST", "PUT", "DELETE"].includes(method))
      return json({ ok: true, message: "预览模式：未写入数据库" });

    return json({ error: "预览模式未实现该接口" }, 404);
  };
}
