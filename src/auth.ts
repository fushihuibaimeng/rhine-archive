/* ══════════════════════════════════════════════════════
   auth.ts —— 会话与登录闸门
   界面语言与主界面一致：暖白纸面、细线、等宽小标签
   ══════════════════════════════════════════════════════ */

export interface SessionUser {
  id: number;
  username: string;
  display: string;
  role: "reader" | "admin";
}

let current: SessionUser | null = null;

export const user = () => current;
export const operatorName = () => current?.display ?? "OPERATOR";

async function call(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { accept: "application/json", ...(init?.body ? { "content-type": "application/json" } : {}) },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `请求失败（${res.status}）`);
  return body;
}

/** 取当前会话；没有就弹登录闸门，直到登录成功 */
export async function ensureSession(): Promise<SessionUser> {
  try {
    const { user: me } = await call("/api/auth/me");
    current = me;
    return me;
  } catch {
    return await gate();
  }
}

/* ── 闸门界面 ─────────────────────────────────── */
function gate(): Promise<SessionUser> {
  return new Promise((resolve, reject) => {
    const layer = document.createElement("div");
    layer.className = "gate";
    layer.innerHTML = `
      <div class="gate-brand">
        RHINE LAB<small>SYNTHESIZE INFORMATION</small><span>ANALYSIS&nbsp;&nbsp;OS</span>
      </div>
      <form class="gate-form" autocomplete="off">
        <div class="gate-eyebrow">ACCESS PERMIT <i></i> 身份验证</div>
        <label>OPERATOR ID
          <input name="username" required minlength="3" maxlength="16" placeholder="operator id" />
        </label>
        <label>PASSCODE
          <input name="password" type="password" required minlength="6" placeholder="••••••" />
        </label>
        <p class="gate-error" role="alert"></p>
        <button type="submit" class="gate-submit">AUTHORIZE <span>→</span></button>
        <p class="gate-hint">没有账号？<a data-gate="register">申请访问权限</a></p>
      </form>
      <div class="gate-foot">
        <span>SESSION AUTHORIZED REQUIRED</span>
        <span>POWERED BY RHINE LAB <b></b></span>
      </div>`;

    document.body.appendChild(layer);
    requestAnimationFrame(() => layer.classList.add("is-in"));

    const form = layer.querySelector("form") as HTMLFormElement;
    const error = layer.querySelector(".gate-error") as HTMLElement;
    const submit = layer.querySelector(".gate-submit") as HTMLButtonElement;
    let mode: "login" | "register" = "login";

    layer.querySelector('[data-gate="register"]')!.addEventListener("click", () => {
      mode = mode === "login" ? "register" : "login";
      (layer.querySelector(".gate-eyebrow") as HTMLElement).innerHTML =
        mode === "login" ? "ACCESS PERMIT <i></i> 身份验证" : "ACCESS PERMIT <i></i> 申请权限";
      submit.innerHTML = mode === "login" ? "AUTHORIZE <span>→</span>" : "REGISTER <span>→</span>";
      (layer.querySelector(".gate-hint") as HTMLElement).innerHTML =
        mode === "login" ? '没有账号？<a data-gate="register">申请访问权限</a>'
                         : '已有账号？<a data-gate="register">返回身份验证</a>';
      layer.querySelector('[data-gate="register"]')!.addEventListener("click", () => {
        (layer.querySelector("form") as HTMLFormElement).requestSubmit.call(null);
      });
      error.textContent = "";
      form.querySelector<HTMLInputElement>("input[name=username]")!.focus();
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      error.textContent = "";
      submit.disabled = true;
      try {
        const path = mode === "login" ? "/api/auth/login" : "/api/auth/register";
        const payload: Record<string, string> = {
          username: String(data.get("username")),
          password: String(data.get("password")),
        };
        if (mode === "register") payload.display = String(data.get("username")).toUpperCase();
        const { user: me } = await call(path, { method: "POST", body: JSON.stringify(payload) });
        current = me;
        layer.classList.add("is-out");
        setTimeout(() => layer.remove(), 480);
        resolve(me);
      } catch (err) {
        error.textContent = (err as Error).message;
        submit.disabled = false;
      }
    });

    form.querySelector<HTMLInputElement>("input[name=username]")!.focus();
  });
}
