import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const out = join(ROOT, '..', 'server', 'seed');
mkdirSync(out, { recursive: true });

const bundle = await build({
  entryPoints: [join(ROOT, '..', 'src', 'data.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  target: 'node20'
});

const code = bundle.outputFiles[0].text;
const mod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

writeFileSync(join(out, 'records.json'), JSON.stringify(mod.records, null, 2), 'utf8');
console.log(`导出 ${mod.records.length} 条档案 → server/seed/records.json`);
console.log('分类：', [...new Set(mod.records.map(r => r.category))].join(' / '));
