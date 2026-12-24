export interface ArchiveRecord {
  id: string;
  title: string;
  en: string;
  department: string;
  category: string;
  date: string;
  lead: string;
  level: "PUBLIC" | "INTERNAL" | "CONFIDENTIAL";
  clearance?: string;
  abstract: string;
  findings: string[];
  source: string;
}
// Original archive essays informed by public lore; not transcriptions of game files.
/* 数据源：由本地 Express + SQLite 提供（server/index.mjs） */
// 浏览器里走同源；Node（导出脚本）里可用 globalThis.__ARCHIVE_API__ 指到接口
const API_BASE = (globalThis as { __ARCHIVE_API__?: string }).__ARCHIVE_API__ ?? "";

async function loadRecords(): Promise<ArchiveRecord[]> {
  const res = await fetch(`${API_BASE}/api/records?pageSize=500`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`档案接口不可用（HTTP ${res.status}）`);
  const body = (await res.json()) as { data: ArchiveRecord[] };
  return body.data;
}

export const records: ArchiveRecord[] = await loadRecords();

export const categories = [
  "全部档案",
  "机构档案",
  "工程研究",
  "生命科学",
  "能量研究",
  "特别项目",
];
export const archiveColumns = [
  "工程研究",
  "生命科学",
  "机构档案",
  "能量研究",
  "特别项目",
];
export function columnFiles(lane: number) {
  return records
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => record.category === archiveColumns[lane])
    .map(({ index }) => index);
}
export function fileLocation(index: number) {
  const lane = archiveColumns.indexOf(records[index].category);
  const row = 12 + columnFiles(lane).indexOf(index);
  return { lane, row, slot: lane * 32 + row };
}
export function fileAtSlot(slot: number) {
  const files = columnFiles(Math.floor(slot / 32));
  if (!files.length) return 0;   // 空列只可能出现在数据异常时
  // 该列档案不足 8 份时循环补位，而不是把最后一份重复填满
  const offset = (slot % 32) - 12;
  return files[((offset % files.length) + files.length) % files.length];
}
