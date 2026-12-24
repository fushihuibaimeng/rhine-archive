/* ══════════════════════════════════════════════════════
   panels.ts —— 访问申请、审批、档案编辑
   视觉沿用主界面：暖白纸面 / 细线 / 等宽小标签
   ══════════════════════════════════════════════════════ */

type Json = Record<string, any>;

async function call(path: string, init?: RequestInit): Promise<Json> {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: {
      accept: "application/json",
      ...(init?.body && !(init.body instanceof FormData)
        ? { "content-type": "application/json" }
        : {}),
    },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `请求失败（${res.status}）`);
  return body;
}

/* ── 接口 ─────────────────────────────────────── */
export const searchRecords = (params: URLSearchParams) =>
  call(`/api/records?${params}`);

export const requestAccess = (id: string, reason: string) =>
  call(`/api/records/${id}/access-requests`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });

export const listRequests = (scope: "mine" | "all" = "mine") =>
  call(`/api/access-requests?scope=${scope}`);

export const decideRequest = (id: number, decision: "approve" | "reject") =>
  call(`/api/access-requests/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ decision }),
  });

export const accessTimeline = (id: string) =>
  call(`/api/records/${id}/access-timeline`);

export const saveRecord = (id: string | null, form: FormData) =>
  call(id ? `/api/records/${id}` : "/api/records", {
    method: id ? "PUT" : "POST",
    body: form,
  });

export const archiveRecord = (id: string) =>
  call(`/api/records/${id}`, { method: "DELETE" });

/* ── 通用浮层 ─────────────────────────────────── */
function layer(html: string, onBind: (root: HTMLElement, close: () => void) => void) {
  const el = document.createElement("div");
  el.className = "panel-layer";
  el.innerHTML = `<div class="panel-sheet">${html}</div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("is-in"));

  const close = () => {
    el.classList.remove("is-in");
    setTimeout(() => el.remove(), 320);
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  el.addEventListener("click", (e) => {
    if (e.target === el || (e.target as HTMLElement).dataset.close === "1") close();
  });
  onBind(el, close);
  return el;
}

const fmtTime = (raw?: string) => {
  if (!raw) return "";
  const iso = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return raw;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const toast = (msg: string) => {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2600);
};

/* ══ 申请表单（读者） ═══════════════════════════ */
export function openRequestForm(record: { id: string; title: string; level: string }) {
  layer(
    `<div class="panel-head">
       <span>ACCESS REQUEST / 访问申请</span>
       <button data-close="1" aria-label="关闭">CLOSE <span>×</span></button>
     </div>
     <div class="panel-body">
       <p class="panel-file"><b>${esc(record.id)}</b> ${esc(record.title ?? "")}</p>
       <p class="panel-level">REQUIRED CLEARANCE <b>${esc(record.level)}</b></p>
       <label class="panel-field">申请理由
         <textarea name="reason" rows="3" maxlength="200" placeholder="说明用途，便于管理员审核"></textarea>
       </label>
       <p class="panel-error" role="alert"></p>
       <div class="panel-actions">
         <button class="panel-btn primary" data-submit>SUBMIT REQUEST <span>→</span></button>
       </div>
     </div>`,
    (root, close) => {
      const err = root.querySelector(".panel-error") as HTMLElement;
      root.querySelector("[data-submit]")!.addEventListener("click", async (e) => {
        const btn = e.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        try {
          const reason = (root.querySelector("textarea") as HTMLTextAreaElement).value;
          await requestAccess(record.id, reason);
          toast("申请已提交，等待管理员处理");
          close();
        } catch (ex) {
          err.textContent = (ex as Error).message;
          btn.disabled = false;
        }
      });
    },
  );
}

/* ══ 申请列表 / 审批 ════════════════════════════ */
export async function openRequests(isAdmin: boolean) {
  const scope = isAdmin ? "all" : "mine";
  let data: Json[] = [];
  try {
    data = (await listRequests(scope as "all" | "mine")).data;
  } catch (e) {
    toast((e as Error).message);
    return;
  }
  const pending = data.filter((r) => r.status === "pending");

  const row = (r: Json) => `
    <div class="req-row" data-id="${r.id}">
      <div class="req-main">
        <span class="req-id">${esc(r.record_id)}</span>
        <span class="req-title">${esc(r.record_title ?? "")}</span>
        <span class="req-level">${esc(r.record_level ?? "")}</span>
      </div>
      <div class="req-meta">
        ${isAdmin ? `<span>${esc(r.user_display ?? "")}</span>` : ""}
        <span>${esc(fmtTime(r.created_at))}</span>
        <span class="req-status ${r.status}">${r.status.toUpperCase()}</span>
      </div>
      ${isAdmin && r.status === "pending"
        ? `<div class="req-actions">
             <button class="panel-btn" data-decide="approve" data-id="${r.id}">APPROVE</button>
             <button class="panel-btn" data-decide="reject" data-id="${r.id}">REJECT</button>
           </div>`
        : ""}
      ${r.granted_until ? `<div class="req-grant">GRANTED UNTIL ${esc(r.granted_until)}</div>` : ""}
    </div>`;

  layer(
    `<div class="panel-head">
       <span>${isAdmin ? "ACCESS QUEUE / 待审申请" : "MY REQUESTS / 我的申请"}</span>
       <button data-close="1" aria-label="关闭">CLOSE <span>×</span></button>
     </div>
     <div class="panel-body">
       <p class="panel-count">${String(pending.length).padStart(2, "0")} PENDING · ${data.length} TOTAL</p>
       <div class="req-list">${data.length ? data.map(row).join("") : '<p class="panel-empty">暂无申请记录</p>'}</div>
     </div>`,
    (root, close) => {
      root.addEventListener("click", async (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-decide]");
        if (!btn) return;
        btn.disabled = true;
        try {
          await decideRequest(Number(btn.dataset.id), btn.dataset.decide as "approve" | "reject");
          toast(btn.dataset.decide === "approve" ? "已批准" : "已驳回");
          close();
          void openRequests(isAdmin);
        } catch (ex) {
          toast((ex as Error).message);
          btn.disabled = false;
        }
      });
    },
  );
}

/* ══ 档案编辑（管理员） ══════════════════════════ */
export async function openEditor(record?: Json) {
  const isEdit = Boolean(record);
  const v = record ?? {};
  layer(
    `<div class="panel-head">
       <span>${isEdit ? "REVISE ARCHIVE / 修订档案" : "NEW ARCHIVE / 新建档案"}</span>
       <button data-close="1" aria-label="关闭">CLOSE <span>×</span></button>
     </div>
     <div class="panel-body">
       <form class="panel-form" autocomplete="off">
         <label class="panel-field">标题
           <input name="title" required maxlength="40" value="${esc(v.title ?? "")}" />
         </label>
         <label class="panel-field">英文名
           <input name="en" maxlength="48" value="${esc(v.en ?? "")}" />
         </label>
         <div class="panel-grid">
           <label class="panel-field">科室
             <input name="department" required maxlength="20" value="${esc(v.department ?? "")}" />
           </label>
           <label class="panel-field">分类
             <select name="category">
               ${["机构档案", "工程研究", "生命科学", "能量研究", "特别项目"]
                 .map((c) => `<option ${v.category === c ? "selected" : ""}>${c}</option>`).join("")}
             </select>
           </label>
           <label class="panel-field">密级
             <select name="level">
               ${["PUBLIC", "INTERNAL", "CONFIDENTIAL"]
                 .map((l) => `<option ${v.level === l ? "selected" : ""}>${l}</option>`).join("")}
             </select>
           </label>
           <label class="panel-field">编目范围
             <input name="date" maxlength="24" value="${esc(v.date ?? "跨期资料汇编")}" />
           </label>
         </div>
         <label class="panel-field">摘要
           <textarea name="abstract" rows="4" maxlength="400">${esc(v.abstract ?? "")}</textarea>
         </label>
         <label class="panel-field">封面图（jpg / png / webp，≤2MB）
           <input name="image" type="file" accept="image/jpeg,image/png,image/webp" />
         </label>
         <p class="panel-error" role="alert"></p>
         <div class="panel-actions">
           ${isEdit ? `<button type="button" class="panel-btn danger" data-archive>ARCHIVE</button>` : ""}
           <button type="button" class="panel-btn primary" data-save>${isEdit ? "SAVE CHANGES" : "CREATE"} <span>→</span></button>
         </div>
       </form>
     </div>`,
    (root, close) => {
      const form = root.querySelector("form") as HTMLFormElement;
      const err = root.querySelector(".panel-error") as HTMLElement;

      root.querySelector("[data-save]")!.addEventListener("click", async (e) => {
        const btn = e.currentTarget as HTMLButtonElement;
        err.textContent = "";
        if (!form.reportValidity()) return;
        btn.disabled = true;
        try {
          const fd = new FormData(form);
          await saveRecord(isEdit ? record!.id : null, fd);
          toast(isEdit ? "已保存" : "档案已创建");
          close();
          setTimeout(() => location.reload(), 400);
        } catch (ex) {
          err.textContent = (ex as Error).message;
          btn.disabled = false;
        }
      });

      root.querySelector("[data-archive]")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget as HTMLButtonElement;
        if (!confirm("归档后将从阵列中移出，访问记录保留。继续？")) return;
        btn.disabled = true;
        try {
          const res = await archiveRecord(record!.id);
          toast(res.message ?? "已归档");
          close();
          setTimeout(() => location.reload(), 400);
        } catch (ex) {
          err.textContent = (ex as Error).message;
          btn.disabled = false;
        }
      });
    },
  );
}

/* ══ 锁定档案的目录卡（读者） ═══════════════════ */
export async function openLockedDetail(record: { id: string; title?: string; en?: string; department?: string; level?: string }) {
  let info: Json | null = null;
  try { info = await accessTimeline(record.id); } catch { /* 未登录或接口异常时按未申请处理 */ }
  if (info?.record) {
    record = {
      id: record.id,
      title: record.title || info.record.title,
      en: record.en || info.record.en,
      department: record.department || info.record.department,
      level: record.level || info.record.level,
    };
  }

  const mine = info?.myRequest ?? null;
  const canRead = Boolean(info?.canRead);
  const status = canRead ? "AUTHORIZED" : mine?.status ?? "NOT REQUESTED";
  const statusClass = canRead ? "approved" : mine?.status ?? "none";

  layer(
    `<div class="panel-head">
       <span>CATALOG ENTRY / 目录条目</span>
       <button data-close="1" aria-label="关闭">CLOSE <span>×</span></button>
     </div>
     <div class="panel-body">
       <p class="panel-eyebrow">INTERNAL DATABASE <i></i> ${esc(record.department ?? "")}</p>
       <h2 class="panel-title">${esc(record.title ?? "")}</h2>
       <p class="panel-file"><b>${esc(record.id)}</b>${esc(record.en ?? "")}</p>

       <div class="panel-rule"></div>

       <dl class="panel-kv">
         <dt>CLEARANCE</dt><dd class="warn">${esc(record.level ?? "CONFIDENTIAL")}</dd>
         <dt>STATUS</dt><dd class="req-status ${statusClass}">${esc(status)}</dd>
         <dt>ACCESS</dt><dd>CONTENT REDACTED — 目录可见，正文需授权</dd>
       </dl>

       <div class="redact-block" aria-label="内容已遮蔽">
         <span class="redact" style="width:92%"></span>
         <span class="redact" style="width:86%"></span>
         <span class="redact" style="width:64%"></span>
         <span class="redact" style="width:78%"></span>
       </div>

       ${canRead
         ? `<p class="panel-note ok">授权仍然有效，可直接从阵列读取。</p>`
         : mine?.status === "pending"
           ? `<p class="panel-note">申请已提交，等待管理员处理。</p>`
           : `<div class="panel-actions"><button class="panel-btn primary" data-ask>REQUEST ACCESS <span>→</span></button></div>`}
     </div>`,
    (root, close) => {
      root.querySelector("[data-ask]")?.addEventListener("click", () => {
        close();
        openRequestForm({ id: record.id, title: record.title ?? "", level: record.level ?? "CONFIDENTIAL" });
      });
    },
  );
}

/* ══ 访问时间线 + 读取日志 ══════════════════════ */
export async function openAccessTimeline(record: { id: string; title?: string }) {
  let info: Json;
  try {
    info = await accessTimeline(record.id);
  } catch (e) {
    toast((e as Error).message);
    return;
  }

  const title = record.title || info.record?.title || "";
  const rows = (info.timeline ?? []).map((t: Json) => `
    <div class="req-row">
      <div class="req-main">
        <span class="req-id">${esc(t.status.toUpperCase())}</span>
        <span class="req-title">${esc(t.user_display)}</span>
      </div>
      <div class="req-meta">
        <span>申请 ${esc(fmtTime(t.created_at))}</span>
        ${t.decided_at ? `<span>处理 ${esc(fmtTime(t.decided_at))}</span>` : ""}
        ${t.granted_until ? `<span class="req-grant">授权至 ${esc(fmtTime(t.granted_until))}（剩 ${t.remainingHours}h）</span>` : ""}
      </div>
    </div>`).join("");

  const reads = (info.reads ?? []).map((r: Json) => `
    <div class="req-row">
      <div class="req-main">
        <span class="req-id">READ</span>
        <span class="req-title">${esc(r.user_display)}</span>
      </div>
      <div class="req-meta"><span>${esc(fmtTime(r.created_at))}</span></div>
    </div>`).join("");

  layer(
    `<div class="panel-head">
       <span>ACCESS TIMELINE / 访问记录</span>
       <button data-close="1" aria-label="关闭">CLOSE <span>×</span></button>
     </div>
     <div class="panel-body">
       <p class="panel-file"><b>${esc(record.id)}</b>${esc(title)}</p>
       <p class="panel-level">CURRENT STATUS <b class="${info.canRead ? "ok" : "warn"}">${info.canRead ? "AUTHORIZED" : "RESTRICTED"}</b></p>
       <p class="panel-count">${String(info.timeline?.length ?? 0).padStart(2, "0")} REQUESTS · ${String(info.reads?.length ?? 0).padStart(2, "0")} READS</p>
       <div class="req-list">${rows || '<p class="panel-empty">暂无访问申请</p>'}</div>
       <p class="panel-count" style="margin-top:22px">READ LOG / 读取记录</p>
       <div class="req-list">${reads || '<p class="panel-empty">暂无读取记录</p>'}</div>
     </div>`,
    () => {},
  );
}

/* ══ 修改密码 ═══════════════════════════════════ */
export function openPasswordForm() {
  layer(
    `<div class="panel-head">
       <span>PASSCODE / 修改密码</span>
       <button data-close="1" aria-label="关闭">CLOSE <span>×</span></button>
     </div>
     <div class="panel-body">
       <form class="panel-form" autocomplete="off">
         <label class="panel-field">当前密码
           <input name="current" type="password" required minlength="6" placeholder="••••••" />
         </label>
         <label class="panel-field">新密码
           <input name="next" type="password" required minlength="6" placeholder="至少 6 位" />
         </label>
         <p class="panel-note">修改后，其他设备上的会话会立即失效。</p>
         <p class="panel-error" role="alert"></p>
         <div class="panel-actions">
           <button type="button" class="panel-btn primary" data-save>UPDATE PASSCODE <span>→</span></button>
         </div>
       </form>
     </div>`,
    (root, close) => {
      const form = root.querySelector("form") as HTMLFormElement;
      const err = root.querySelector(".panel-error") as HTMLElement;
      root.querySelector("[data-save]")!.addEventListener("click", async (e) => {
        const btn = e.currentTarget as HTMLButtonElement;
        err.textContent = "";
        if (!form.reportValidity()) return;
        btn.disabled = true;
        try {
          await call("/api/auth/password", {
            method: "POST",
            body: JSON.stringify({
              current: (form.querySelector("input[name=current]") as HTMLInputElement).value,
              next: (form.querySelector("input[name=next]") as HTMLInputElement).value,
            }),
          });
          toast("密码已更新，其他设备已退出");
          close();
        } catch (ex) {
          err.textContent = (ex as Error).message;
          btn.disabled = false;
        }
      });
    },
  );
}

export async function signOutAll() {
  try {
    await call("/api/auth/logout-all", { method: "POST" });
    location.reload();
  } catch (e) {
    toast((e as Error).message);
  }
}
