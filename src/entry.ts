/* 入口：先过身份验证，再加载主程序。
   data.ts 在登录之后才求值，所以它的顶层 await 一定带着会话 cookie。 */
import "./style.css";   // 登录闸门在 main 之前出现，样式必须先行
import { ensureSession } from "./auth";

// 纯前端预览：?mock=1 时装一套内存接口，不需要后端
if (new URLSearchParams(location.search).has("mock")) {
  const { installMock } = await import("./mock");
  await installMock();
}

await ensureSession();
await import("./main");
