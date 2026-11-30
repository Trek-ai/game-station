#!/usr/bin/env node
// 拾光游戏站 · 每日自动上架总控（无跨进程调用）
// 流程：读候选源 → 判门槛 → 去重 → 转存夸克「游戏资源」→ 汇报
// 用法：node daily.mjs --source <url> | --links file.txt [--dry] [--find-dir]
import fs from 'fs';
import path from 'path';
import os from 'os';
import { check as gateCheck } from './scripts/gate-lib.mjs';

const PROJECT = process.env.GAME_STATION_DIR || 'F:/Projects/DSH/game-station';
const INVENTORY = path.join(PROJECT, 'auto', 'inventory.json');
const SECRET_FILE = path.join(os.homedir(), '.dsh', 'secrets', 'quark-cookie.env');
const TARGET_FOLDER = process.env.QUARK_TARGET_FOLDER || '游戏资源';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36';

function sleep(ms){ return new Promise(r=>setTimeout(r,ms)); }


// ---- 夸克接口清单（转存+建分享，需 cookie）----
// 列根目录:      GET  /1/clouddrive/file/sort?pdir_fid=0&_page=1&_size=200
// 分享详情(token):POST /1/clouddrive/share/sharepage/token  body:{pwd_id,...}
// 分享文件列表:  POST /1/clouddrive/share/sharepage/detail body:{pwd_id,stoken,...}
// 转存:          POST /1/clouddrive/share/sharepage/save   body:{fid_list,fid_token_list,to_pdir_fid,pwd_id,stoken,...}
// 新建分享:      POST /1/clouddrive/share                  body:{fid_list,title,expire_type} → 返回 share_id/pwd_id
// 我的分享列表:  POST /1/clouddrive/share/list
// ---- 夸克接口（与 quark-save.mjs 同源）----
function loadCookie() {
  if (!fs.existsSync(SECRET_FILE)) return null;
  const m = fs.readFileSync(SECRET_FILE,'utf8').match(/QUARK_COOKIE\s*=\s*(.+)/);
  return m ? m[1].trim() : null;
}
async function quarkGet(url, cookie, body) {
  const headers = { 'content-type':'application/json', 'user-agent':UA, 'origin':'https://pan.quark.cn', 'referer':'https://pan.quark.cn/' };
  if (cookie) headers.cookie = cookie;
  const opt = { method: body ? 'POST' : 'GET', headers, signal: AbortSignal.timeout(15000) };
  if (body) opt.body = JSON.stringify(body);
  const res = await fetch(url, opt);
  return await res.json();
}
async function getShareToken(pwd_id, cookie) {
  const j = await quarkGet(`https://drive-pc.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=${Date.now()}`, cookie, { pwd_id, pdir_fid:'0', force:0, _page:1, _size:50, _fetch_banner:1, _fetch_share:1, _fetch_total:1, _sort:'file_type:asc,updated_at:desc' });
  if (j.code !== 0 || !j.data?.stoken) throw new Error('拿 stoken 失败: ' + (j.message||j.code));
  return { stoken: j.data.stoken, title: j.data.title, author: j.data.author?.nick_name };
}
async function getFileList(pwd_id, stoken, cookie) {
  const j = await quarkGet(`https://drive-pc.quark.cn/1/clouddrive/share/sharepage/detail?pr=ucpro&fr=pc&uc_param_str=&pwd_id=${pwd_id}&stoken=${encodeURIComponent(stoken)}&pdir_fid=0&force=0&_page=1&_size=100&_fetch_banner=1&_fetch_share=1&_fetch_total=1&_sort=file_type:asc,updated_at:desc&__dt=300&__t=${Date.now()}`, cookie);
  if (j.code !== 0) throw new Error('拉列表失败: ' + (j.message||j.code));
  return { title: j.data.share?.title, path_info: j.data.path_info || '', list: (j.data.list||[]).map(f=>({ fid:f.fid, name:f.file_name, token:f.share_fid_token, dir:!!f.dir })) };
}
async function saveShare(pwd_id, stoken, fidList, tokenList, to_fid, cookie) {
  const j = await quarkGet(`https://drive-pc.quark.cn/1/clouddrive/share/sharepage/save?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=${Date.now()}`, cookie, { fid_list:fidList, fid_token_list:tokenList, to_pdir_fid:to_fid, pwd_id, stoken, pdir_fid:'0', scene:'drive' });
  if (j.code !== 0) throw new Error('转存失败: ' + (j.message||j.code));
  return j.data;
}
// 新建分享（公开链接，永久有效）→ 返回 task_id
async function createShare(fidList, title, cookie) {
  const j = await quarkGet(`https://drive-pc.quark.cn/1/clouddrive/share?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=${Date.now()}`, cookie, { fid_list: fidList, title: title || '分享', url_type: 1, expired_type: 1 });
  if (j.code !== 0) throw new Error('新建分享失败: ' + (j.message||j.code));
  return j.data?.task_id;
}

// 查 task 结果（拿 share_id）
async function queryTask(taskId, cookie) {
  const j = await quarkGet(`https://drive-pc.quark.cn/1/clouddrive/task?pr=ucpro&fr=pc&uc_param_str=&task_id=${taskId}&retry_index=0&__dt=300&__t=${Date.now()}`, cookie);
  if (j.code !== 0) throw new Error('查 task 失败: ' + (j.message||j.code));
  return j.data;
}

// 通过 title 反查分享链接（mypage/detail 列表匹配）
async function getShareUrlByTitle(title, cookie) {
  const j = await quarkGet(`https://drive-pc.quark.cn/1/clouddrive/share/mypage/detail?pr=ucpro&fr=pc&uc_param_str=&_page=1&_size=50&_order_field=created_at&_order_type=desc&_fetch_total=1&_fetch_notify_follow=1&_filter=all&_share_type=0,1&__dt=300&__t=${Date.now()}`, cookie);
  if (j.code !== 0) return null;
  const list = j.data?.list || [];
  const hit = list.find(s => (s.title || s.share?.title) === title);
  return hit ? (hit.share_url || 'https://pan.quark.cn/s/' + hit.pwd_id) : null;
}

async function listMyRoot(cookie) {
  const j = await quarkGet(`https://drive-pc.quark.cn/1/clouddrive/file/sort?pr=ucpro&fr=pc&uc_param_str=&pdir_fid=0&_page=1&_size=200&_sort=file_type:asc,updated_at:desc&__dt=300&__t=${Date.now()}`, cookie);
  if (j.code !== 0) throw new Error('列根目录失败: ' + (j.message||j.code));
  return j.data?.list || [];
}

// ---- 去重 ----
function loadInventory() { try { return JSON.parse(fs.readFileSync(INVENTORY,'utf8')).games || []; } catch { return []; } }
function isDup(name, inv) {
  const n = String(name||'').toLowerCase().replace(/\s+/g,'');
  if (!n) return false;
  return inv.some(g => { const keys = [g.title, g.name, ...(g.aliases||[])].map(k=>String(k).toLowerCase().replace(/\s+/g,'')); return keys.some(k=>k&&(k===n||n.includes(k)||k.includes(n))); });
}

// ---- 页面提取 ----
async function extractFromUrl(url) {
  const res = await fetch(url, { headers:{'user-agent':UA}, signal: AbortSignal.timeout(15000) });
  const html = await res.text();
  const title = (html.match(/<title>([^<]+)<\/title>/i)?.[1] || '').replace(/\s*[-–—].*$/,'').trim();
  const quarks = [...new Set(html.match(/https:\/\/pan\.quark\.cn\/s\/[a-zA-Z0-9]+/g) || [])];
  const baidus = [...new Set(html.match(/https:\/\/pan\.baidu\.com\/s\/[a-zA-Z0-9_-]+/g) || [])];
  // 正文：优先取 Discuz 帖子正文区（t_f / postmessage），否则退回整页文本
  let body = (html.match(/class="t_f"[^>]*>([\s\S]*?)<\/td>/i)?.[1] || html.match(/postmessage[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
  if (!body) body = html;
  const text = body.replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ');
  return { title, quarks, baidus, text };
}
function guessTitle(raw) {
  if (!raw) return '';
  let t = raw;
  // 优先取第一个方括号里的内容（资源站标题通常是 [游戏名 版本号][平台][语言]...）
  const bracket = t.match(/^\[([^\]]+)\]/);
  if (bracket) t = bracket[1];
  // 去版本号
  t = t.replace(/[vV]?\d+(\.\d+)+.*$/, ' ').replace(/[vV]\d+.*$/, ' ');
  // 去平台/语言/类型后缀
  t = t.replace(/(PC|安卓|手机|手游|单机|破解|中文|汉化|官方中文|官中|全DLC|完整版|重制版|学习版|免安装|硬盘版|解压即玩|放置|角色扮演|独立|休闲).*$/gi, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  return t;
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const findDir = args.includes('--find-dir');
  const cookie = loadCookie();

  if (findDir) {
    if (!cookie) { console.error('需要 cookie：登录 pan.quark.cn → F12 → 复制 Cookie 写入 ' + SECRET_FILE + '（QUARK_COOKIE=xxx）'); process.exit(1); }
    console.log('列自己网盘根目录（找「' + TARGET_FOLDER + '」）...');
    const list = await listMyRoot(cookie);
    list.forEach(f => console.log('  ' + (f.dir?'[目录]':'[文件]') + ' ' + f.file_name + '  fid=' + f.fid + (f.file_name===TARGET_FOLDER?'  ← 目标':'') ));
    return;
  }

  const srcIdx = args.indexOf('--source'), fileIdx = args.indexOf('--links');
  let candidates = [];
  if (srcIdx>=0 && args[srcIdx+1]) {
    console.log('从来源页提取: ' + args[srcIdx+1]);
    const ex = await extractFromUrl(args[srcIdx+1]);
    console.log('页面标题: ' + ex.title);
    const links = ex.quarks.length ? ex.quarks : ex.baidus;
    console.log('夸克链接 ' + ex.quarks.length + ' 个 | 百度链接 ' + ex.baidus.length + ' 个');
    candidates = links.map(l => ({ url:l, title: guessTitle(ex.title), text: ex.text }));
  } else if (fileIdx>=0 && args[fileIdx+1]) {
    const txt = fs.readFileSync(args[fileIdx+1],'utf8');
    const links = [...new Set(txt.match(/https:\/\/pan\.(quark|baidu)\.cn\/s\/[a-zA-Z0-9_-]+/g) || [])];
    candidates = links.map(l => ({ url:l, title:'', text:txt }));
  } else { console.error('用法：node daily.mjs --source <url> | --links file.txt [--dry] [--find-dir]'); process.exit(1); }

  if (!candidates.length) { console.log('未提取到链接'); return; }
  const inv = loadInventory();
  console.log('库存去重表: ' + inv.length + ' 款已上架\n');

  const ok = [];
  for (const c of candidates) {
    if (isDup(c.title, inv)) { console.log('SKIP 已存在: ' + c.title); continue; }
        const g = gateCheck(c.text);
    if (g.blocked) { console.log('GATE 有门槛: ' + (c.title||'(未命名)') + '  [' + g.hits.map(h=>h.rule).join(',') + ']'); continue; }
    c.codes = g.codes || [];
    const codeStr = c.codes.length ? '  密码:' + c.codes.map(x=>x.type+'='+x.value).join(',') : '';
    console.log('OK 可用: ' + (c.title||'(未命名)') + codeStr + '  ' + c.url);
    ok.push(c);
  }

  console.log('\n筛选结果：' + ok.length + ' 款可转存');
  if (!ok.length) { console.log('本批无可用资源'); return; }
  if (dry) { console.log('DRY 模式，跳过转存。清单：'); ok.forEach(c=>console.log('  - '+(c.title||'(未命名)')+(c.codes&&c.codes.length?'  密码:'+c.codes.map(x=>x.type+'='+x.value).join(','):'')+'  '+c.url)); return; }

  if (!cookie) { console.error('转存需要 cookie，未找到 ' + SECRET_FILE); console.log('可先 --dry 看筛选结果。'); process.exit(1); }

  // 找目标文件夹 fid
  let to_fid = process.env.QUARK_TARGET_FID || '';
  if (!to_fid) {
    const root = await listMyRoot(cookie);
    const dir = root.find(f => f.file_name === TARGET_FOLDER && (f.dir || f.file === false));
    if (!dir) { console.error('根目录没找到「' + TARGET_FOLDER + '」文件夹，请先建好或用 --find-dir 确认'); process.exit(1); }
    to_fid = dir.fid;
  }
  console.log('目标文件夹 fid=' + to_fid + '\n');

  const results = [];
  for (let i=0;i<ok.length;i++) {
    const c = ok[i];
    const pwd_id = c.url.match(/([a-f0-9]{8,})/i)?.[1];
    console.log('['+(i+1)+'/'+ok.length+'] 转存 ' + (c.title||pwd_id));
    try {
      const { stoken, title } = await getShareToken(pwd_id, cookie);
      const { list } = await getFileList(pwd_id, stoken, cookie);
      if (!list.length) { console.log('  空分享，跳过'); results.push({pwd_id,status:'empty'}); continue; }
      await saveShare(pwd_id, stoken, list.map(f=>f.fid), list.map(f=>f.token), to_fid, cookie);
      console.log('  OK 已转存 ' + list.length + ' 项 → 「' + TARGET_FOLDER + '」');
      // 转存成功后，对转存进来的文件夹建分享链接
      let shareUrl = null;
      try {
        const myTitle = title || list[0].name;
        const taskId = await createShare(list.map(f=>f.fid), myTitle, cookie);
        await sleep(1500);
        if (taskId) await queryTask(taskId, cookie);
        shareUrl = await getShareUrlByTitle(myTitle, cookie);
        if (shareUrl) console.log('  分享链接: ' + shareUrl);
      } catch(e) { console.log('  (建分享跳过) ' + e.message); }
      results.push({ pwd_id, title, status:'saved', files:list.length, shareUrl });
    } catch(e) { console.log('  失败: ' + e.message); results.push({pwd_id,status:'error',error:e.message}); }
    await sleep(800);
  }

  const saved = results.filter(r=>r.status==='saved');
  console.log('\n======== 汇总 ========');
  console.log('转存成功 ' + saved.length + ' 款。下一步：夸克网页对每个游戏生成分享链接，再用 listing skill 上架。');
  saved.forEach(r=>console.log('  - ' + r.title + '（' + r.files + ' 项）' + (r.shareUrl ? '  → ' + r.shareUrl : '')));
}

main().catch(e => { console.error('出错:', e.message); process.exit(1); });