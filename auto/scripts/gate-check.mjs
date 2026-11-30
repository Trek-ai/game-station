#!/usr/bin/env node
// 门槛检测 CLI：node gate-check.mjs --text "文案" | --url "..." | --file page.html
import fs from 'fs';
import { check } from './gate-lib.mjs';

async function main() {
  const args = process.argv.slice(2);
  let text = '';
  const ti = args.indexOf('--text'), ui = args.indexOf('--url'), fi = args.indexOf('--file');
  if (ti >= 0 && args[ti+1]) text = args[ti+1];
  else if (fi >= 0 && args[fi+1]) text = fs.readFileSync(args[fi+1], 'utf8');
  else if (ui >= 0 && args[ui+1]) {
    console.log('抓取: ' + args[ui+1]);
    const res = await fetch(args[ui+1], { headers: { 'user-agent': 'Mozilla/5.0 Chrome/120' }, signal: AbortSignal.timeout(15000) });
    text = await res.text();
  } else { console.error('用法：node gate-check.mjs --text "文案" | --url "..." | --file page.html'); process.exit(1); }
  const r = check(text);
  console.log('');
  console.log('======== 门槛检测结果 ========');
  console.log(r.blocked ? 'X 不可用（有门槛）' : 'OK 可用（无门槛）');
  if (r.hits.length) { console.log('命中的门槛：'); r.hits.forEach(h => console.log('  - [' + h.rule + '] ' + h.hint + (h.sample ? '  例：' + h.sample : ''))); }
  if (r.codes && r.codes.length) {
    console.log('提取到的密码信息（可直接写进 dl.meta）：');
    r.codes.forEach(c => console.log('  - ' + c.type + ': ' + c.value));
  }
  console.log('正向信号命中数: ' + r.goodSignals);
  console.log('正文片段: ' + r.sample + '...');
}
main().catch(e => { console.error('出错:', e.message); process.exit(1); });