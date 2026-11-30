#!/usr/bin/env node
// 拾光游戏站 · 一体化管线总控
// 用法：node auto/pipeline.mjs --source <url1> --source <url2> ... [--count N] [--dry]
// 流程：抓详情 → 判门槛 → 去重 → 转存 → 建分享 → 输出待上架清单
// 说明：判门槛(解压码是否直接给出)和写简介仍需模型参与，其余全自动
import fs from 'fs';
import path from 'path';
import os from 'os';
import { check as gateCheck } from './scripts/gate-lib.mjs';

const PROJECT = process.env.GAME_STATION_DIR || 'F:/Projects/DSH/game-station';
const INVENTORY = path.join(PROJECT, 'auto', 'inventory.json');
const SECRET_FILE = path.join(os.homedir(), '.dsh', 'secrets', 'quark-cookie.env');
const TARGET_FID = process.env.QUARK_TARGET_FID || 'fa2e49d74c4f43bfbb0b3a3c81a9a4b1';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36';

function sleep(ms){ return new Promise(r=>setTimeout(r,ms)); }

function loadCookie() {
  if (!fs.existsSync(SECRET_FILE)) return null;
  const m = fs.readFileSync(SECRET_FILE,'utf8').match(/QUARK_COOKIE\s*=\s*(.+)/);
  return m ? m[1].trim() : null;
}

async function quarkGet(url, cookie, body) {
  const headers = { 'content-type':'application/json', 'user-agent':UA, 'origin':'https://pan.quark.cn', 'referer':'https://pan.quark.cn/', 'cookie': cookie };
  const opt = { method: body ? 'POST' : 'GET', headers, signal: AbortSignal.timeout(20000) };
  if (body) opt.body = JSON.stringify(body);
  const res = await fetch(url, opt);
  return await res.json();
}

async function getShareToken(pwd_id, cookie) {
  const j = await quarkGet('https://drive-pc.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=' + Date.now(), cookie, { pwd_id, pdir_fid:'0', force:0, _page:1, _size:50, _fetch_banner:1, _fetch_share:1, _fetch_total:1, _sort:'file_type:asc,updated_at:desc' });
  if (j.code !== 0 || !j.data?.stoken) throw new Error('拿 stoken 失败');
  return { stoken: j.data.stoken, title: j.data.title };
}

async function getFileList(pwd_id, stoken, cookie) {
  const j = await quarkGet('https://drive-pc.quark.cn/1/clouddrive/share/sharepage/detail?pr=ucpro&fr=pc&uc_param_str=&pwd_id=' + pwd_id + '&stoken=' + encodeURIComponent(stoken) + '&pdir_fid=0&force=0&_page=1&_size=100&_fetch_banner=1&_fetch_share=1&_fetch_total=1&_sort=file_type:asc,updated_at:desc&__dt=300&__t=' + Date.now(), cookie);
  if (j.code !== 0) throw new Error('拉列表失败');
  return { list: (j.data.list||[]).map(f=>({ fid:f.fid, name:f.file_name, token:f.share_fid_token })) };
}

async function saveShare(pwd_id, stoken, fidList, tokenList, to_fid, cookie) {
  const j = await quarkGet('https://drive-pc.quark.cn/1/clouddrive/share/sharepage/save?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=' + Date.now(), cookie, { fid_list:fidList, fid_token_list:tokenList, to_pdir_fid:to_fid, pwd_id, stoken, pdir_fid:'0', scene:'drive' });
  if (j.code !== 0) throw new Error('转存失败: ' + (j.message||j.code));
  return j.data;
}

async function listMyDir(fid, cookie) {
  const j = await quarkGet('https://drive-pc.quark.cn/1/clouddrive/file/sort?pr=ucpro&fr=pc&uc_param_str=&pdir_fid=' + fid + '&_page=1&_size=200&_sort=file_type:asc,updated_at:desc&__dt=300&__t=' + Date.now(), cookie);
  if (j.code !== 0) throw new Error('列目录失败');
  return j.data?.list || [];
}

async function createShare(fidList, title, cookie) {
  const j = await quarkGet('https://drive-pc.quark.cn/1/clouddrive/share?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=' + Date.now(), cookie, { fid_list: fidList, title: title || '分享', url_type: 1, expired_type: 1 });
  if (j.code !== 0) throw new Error('建分享失败: ' + (j.message||j.code));
  return j.data?.task_id;
}

async function getShareUrl(title, cookie) {
  const j = await quarkGet('https://drive-pc.quark.cn/1/clouddrive/share/mypage/detail?pr=ucpro&fr=pc&uc_param_str=&_page=1&_size=50&_order_field=created_at&_order_type=desc&_fetch_total=1&_fetch_notify_follow=1&_filter=all&_share_type=0,1&__dt=300&__t=' + Date.now(), cookie);
  if (j.code !== 0) return null;
  const hit = (j.data?.list||[]).find(s => (s.title || s.share?.title) === title);
  return hit ? (hit.share_url || 'https://pan.quark.cn/s/' + hit.pwd_id) : null;
}

function loadInventory() { try { return JSON.parse(fs.readFileSync(INVENTORY,'utf8')).games || []; } catch { return []; } }

function isDup(name, inv) {
  const n = String(name||'').toLowerCase().replace(/\s+/g,'');
  if (!n) return false;
  return inv.some(g => { const keys=[g.title,g.name,...(g.aliases||[])].map(k=>String(k).toLowerCase().replace(/\s+/g,'')); return keys.some(k=>k&&(k===n||n.includes(k)||k.includes(n))); });
}

async function fetchDetail(url) {
  const res = await fetch(url, { headers:{'user-agent':UA}, signal: AbortSignal.timeout(15000) });
  const html = await res.text();
  const title = (html.match(/<title>([^<]+)<\/title>/i)?.[1] || '').split(' - ')[0].trim();
  const quarks = [...new Set(html.match(/https:\/\/pan\.quark\.cn\/s\/[a-zA-Z0-9]+/g) || [])];
  const body = (html.match(/class="t_f"[^>]*>([\s\S]*?)<\/td>/i)?.[1] || html).replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ');
  return { title, quarks, body };
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const srcIdx = args.indexOf('--source');
  if (srcIdx < 0 || !args[srcIdx+1]) {
    console.error('用法：node auto/pipeline.mjs --source <url1> --source <url2> ... [--dry]');
    console.error('（搜源由模型用 web_search 完成，本脚本专注抓详情→判门槛→去重→转存→建分享）');
    process.exit(1);
  }
  // 收集所有 --source
  const sources = [];
  for (let i=0;i<args.length;i++) { if (args[i]==='--source' && args[i+1]) sources.push(args[++i]); }

  const cookie = loadCookie();
  if (!cookie) { console.error('缺少夸克 cookie：' + SECRET_FILE); process.exit(1); }
  const inv = loadInventory();
  console.log('去重表: ' + inv.length + ' 款 | 来源 ' + sources.length + ' 个' + (dry?' (DRY)':''));

  // 抓详情
  const candidates = [];
  for (const s of sources) {
    try {
      const d = await fetchDetail(s);
      if (d.quarks.length) candidates.push({ url: d.quarks[0], title: d.title, body: d.body });
      else console.log('无夸克链接: ' + s);
    } catch(e) { console.log('抓取失败: ' + s + ' ' + e.message); }
    await sleep(500);
  }

  console.log('');
  // 判门槛 + 去重
  const okList = [];
  for (const c of candidates) {
    if (isDup(c.title, inv)) { console.log('SKIP 已存在: ' + c.title); continue; }
    const g = gateCheck(c.body);
    if (g.blocked) { console.log('GATE 门槛: ' + c.title + ' [' + g.hits.map(h=>h.rule).join(',') + ']'); continue; }
    c.codes = g.codes || [];
    const codeStr = c.codes.length ? ' 密码:' + c.codes.map(x=>x.type+'='+x.value).join(',') : '';
    console.log('OK: ' + c.title + codeStr + '  ' + c.url);
    okList.push(c);
  }

  console.log('');
  if (!okList.length) { console.log('无可用资源'); return; }
  if (dry) {
    console.log('DRY 模式，跳过转存。可转存清单：');
    okList.forEach(c=>console.log('  - '+c.title+'  '+c.url));
    return;
  }

  // 转存 + 建分享
  const results = [];
  for (const c of okList) {
    const pwd_id = c.url.match(/([a-f0-9]{8,})/i)?.[1];
    console.log('转存: ' + c.title);
    try {
      const { stoken } = await getShareToken(pwd_id, cookie);
      const { list } = await getFileList(pwd_id, stoken, cookie);
      if (!list.length) { console.log('  空分享跳过'); continue; }
      await saveShare(pwd_id, stoken, list.map(f=>f.fid), list.map(f=>f.token), TARGET_FID, cookie);
      console.log('  OK 已转存 ' + list.length + ' 项');
      await sleep(1500);
      const newDir = await listMyDir(TARGET_FID, cookie);
      const targetName = list[0].name;
      const newItem = newDir.find(f => f.file_name === targetName);
      let shareUrl = null;
      if (newItem) {
        const taskId = await createShare([newItem.fid], targetName, cookie);
        await sleep(1500);
        shareUrl = await getShareUrl(targetName, cookie);
        if (shareUrl) console.log('  分享链接: ' + shareUrl);
      } else {
        console.log('  (未找到转存后新fid，建分享需手动)');
      }
      results.push({ title: c.title, url: shareUrl, codes: c.codes, files: list.length });
    } catch(e) { console.log('  失败: ' + e.message); }
    await sleep(800);
  }

  console.log('');
  console.log('======== 待上架清单 ========');
  results.filter(r=>r.url).forEach(r => {
    const codeStr = r.codes && r.codes.length ? '  解压码:' + r.codes.map(x=>x.type+'='+x.value).join(',') : '';
    console.log('  ' + r.title + '  →  ' + r.url + codeStr);
  });
  console.log('');
  console.log('下一步：把上面的「游戏名|链接」走 listing 上架（搜封面→写简介→写games.json→push）');
}

main().catch(e => { console.error('出错:', e.message); process.exit(1); });
