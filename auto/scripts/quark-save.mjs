#!/usr/bin/env node
// 拾光游戏站 · 夸克转存脚本
// 作用：把「别人的夸克分享链接」转存到你自己的网盘「游戏资源」文件夹
// 输入：分享链接（pwd_id）一个或多个，或 --file 指向含链接的 txt
// 依赖：登录态 cookie，存 ~/.dsh/secrets/quark-cookie.env（QUARK_COOKIE=xxx）
// 用法：
//   node quark-save.mjs --find-dir                    # 列出自己网盘根目录，找「游戏资源」fid
//   node quark-save.mjs https://pan.quark.cn/s/xxx     # 转存单个链接
//   node quark-save.mjs --file links.txt               # 批量转存
'use strict';
import fs from 'fs';
import path from 'path';
import os from 'os';

// ---------- 配置 ----------
const SECRET_FILE = path.join(os.homedir(), '.dsh', 'secrets', 'quark-cookie.env');
const TARGET_FOLDER_NAME = process.env.QUARK_TARGET_FOLDER || '游戏资源';
// 目标文件夹 fid（可先用 --find-dir 查到后填这里，或每次运行时自动查）
const TARGET_FOLDER_FID = process.env.QUARK_TARGET_FID || '';
const PROJECT = process.env.GAME_STATION_DIR || 'F:/Projects/DSH/game-station';
const INVENTORY_FILE = path.join(PROJECT, 'auto', 'inventory.json');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ---------- 工具 ----------
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function loadCookie() {
  if (!fs.existsSync(SECRET_FILE)) {
    console.error('❌ 找不到 cookie 文件：' + SECRET_FILE);
    console.error('   请登录 pan.quark.cn 后 F12 复制 Cookie 值，写入该文件：');
    console.error('   QUARK_COOKIE=<整段cookie>');
    process.exit(1);
  }
  const text = fs.readFileSync(SECRET_FILE, 'utf8');
  const m = text.match(/QUARK_COOKIE\s*=\s*(.+)/);
  if (!m) { console.error('❌ cookie 文件格式错误，应包含 QUARK_COOKIE=xxx'); process.exit(1); }
  return m[1].trim();
}

const COOKIE = loadCookie();
const BASE_HEADERS = {
  'content-type': 'application/json',
  'user-agent': UA,
  'origin': 'https://pan.quark.cn',
  'referer': 'https://pan.quark.cn/',
  'cookie': COOKIE
};

// ---------- 接口 ----------
// 1. 拿分享详情（匿名也行，返回 stoken + title）
async function getShareToken(pwd_id) {
  const url = `https://drive-pc.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=${Date.now()}`;
  const res = await fetch(url, {
    method: 'POST', headers: BASE_HEADERS,
    body: JSON.stringify({ pwd_id, pdir_fid: '0', force: 0, _page: 1, _size: 50, _fetch_banner: 1, _fetch_share: 1, _fetch_total: 1, _sort: 'file_type:asc,updated_at:desc' }),
    signal: AbortSignal.timeout(15000)
  });
  const j = await res.json();
  if (j.code !== 0 || !j.data || !j.data.stoken) throw new Error('拿 stoken 失败: ' + (j.message || 'code ' + j.code));
  return { stoken: j.data.stoken, title: j.data.title, author: j.data.author && j.data.author.nick_name };
}

// 2. 拉文件列表（匿名也行，返回顶级文件/文件夹 fid + fid_token）
async function getFileList(pwd_id, stoken) {
  const url = `https://drive-pc.quark.cn/1/clouddrive/share/sharepage/detail?pr=ucpro&fr=pc&uc_param_str=&pwd_id=${pwd_id}&stoken=${encodeURIComponent(stoken)}&pdir_fid=0&force=0&_page=1&_size=100&_fetch_banner=1&_fetch_share=1&_fetch_total=1&_sort=file_type:asc,updated_at:desc&__dt=300&__t=${Date.now()}`;
  const res = await fetch(url, { headers: BASE_HEADERS, signal: AbortSignal.timeout(15000) });
  const j = await res.json();
  if (j.code !== 0) throw new Error('拉列表失败: ' + (j.message || 'code ' + j.code));
  return {
    title: j.data.share && j.data.share.title,
    path_info: j.data.path_info || '',
    list: (j.data.list || []).map(f => ({ fid: f.fid, name: f.file_name, token: f.share_fid_token, dir: !!f.dir }))
  };
}

// 3. 转存（必须登录态）
async function saveShare(pwd_id, stoken, fidList, tokenList, to_fid) {
  const url = `https://drive-pc.quark.cn/1/clouddrive/share/sharepage/save?pr=ucpro&fr=pc&uc_param_str=&__dt=300&__t=${Date.now()}`;
  const res = await fetch(url, {
    method: 'POST', headers: BASE_HEADERS,
    body: JSON.stringify({
      fid_list: fidList, fid_token_list: tokenList,
      to_pdir_fid: to_fid, pwd_id, stoken, pdir_fid: '0', scene: 'drive'
    }),
    signal: AbortSignal.timeout(30000)
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error('转存失败: ' + (j.message || 'code ' + j.code) + ' (status ' + res.status + ')');
  return j.data;
}

// 4. 列自己网盘根目录（找「游戏资源」fid）
async function listMyRoot() {
  const url = `https://drive-pc.quark.cn/1/clouddrive/file/sort?pr=ucpro&fr=pc&uc_param_str=&pdir_fid=0&_page=1&_size=200&_sort=file_type:asc,updated_at:desc&__dt=300&__t=${Date.now()}`;
  const res = await fetch(url, { headers: BASE_HEADERS, signal: AbortSignal.timeout(15000) });
  const j = await res.json();
  if (j.code !== 0) throw new Error('列根目录失败: ' + (j.message || 'code ' + j.code));
  return (j.data && j.data.list) || [];
}

// ---------- 去重 ----------
function loadInventory() {
  try {
    const inv = JSON.parse(fs.readFileSync(INVENTORY_FILE, 'utf8'));
    return inv.games || [];
  } catch { return []; }
}
// 返回是否已存在（按游戏名/别名/链接去重）
function isDuplicate(name, existing) {
  const n = String(name).toLowerCase().replace(/\s+/g, '');
  if (!n) return false;
  for (const g of existing) {
    const keys = [g.title, g.name, ...(g.aliases || [])].map(k => String(k).toLowerCase().replace(/\s+/g, ''));
    if (keys.some(k => k && (k === n || n.includes(k) || k.includes(n)))) return true;
  }
  return false;
}

// ---------- 主流程 ----------
async function main() {
  const args = process.argv.slice(2);

  // --find-dir 模式：列根目录找目标文件夹
  if (args.includes('--find-dir')) {
    console.log('列出自己网盘根目录（找「' + TARGET_FOLDER_NAME + '」文件夹）...');
    const list = await listMyRoot();
    for (const f of list) {
      const isDir = f.dir === true || f.file === false || f.fid;
      const mark = f.file_name === TARGET_FOLDER_NAME ? '  ← 目标文件夹' : '';
      console.log('  ' + (f.dir ? '[目录]' : '[文件]') + ' ' + f.file_name + '  fid=' + f.fid + mark);
    }
    return;
  }

  // 收集链接
  let links = [];
  const fileIdx = args.indexOf('--file');
  if (fileIdx >= 0 && args[fileIdx + 1]) {
    const txt = fs.readFileSync(args[fileIdx + 1], 'utf8');
    links = txt.split(/\s+/).filter(x => /pan\.quark\.cn\/s\//.test(x)).map(x => x.match(/([a-f0-9]{8,})/i)?.[1]).filter(Boolean);
  } else {
    links = args.filter(a => /pan\.quark\.cn\/s\//.test(a)).map(a => a.match(/([a-f0-9]{8,})/i)?.[1]).filter(Boolean);
    // 也支持直接给 pwd_id
    if (!links.length) links = args.filter(a => /^[a-f0-9]{8,}$/i.test(a));
  }
  if (!links.length) {
    console.error('用法：node quark-save.mjs <夸克分享链接> [更多链接...]');
    console.error('      node quark-save.mjs --file links.txt');
    console.error('      node quark-save.mjs --find-dir');
    process.exit(1);
  }

  // 目标文件夹 fid：优先环境变量，否则查根目录
  let to_fid = TARGET_FOLDER_FID;
  if (!to_fid) {
    console.log('未设目标文件夹 fid，查根目录找「' + TARGET_FOLDER_NAME + '」...');
    const root = await listMyRoot();
    const dir = root.find(f => f.file_name === TARGET_FOLDER_NAME && (f.dir || f.file === false));
    if (!dir) {
      console.error('❌ 根目录没找到「' + TARGET_FOLDER_NAME + '」文件夹，请先手动建好，或用 --find-dir 确认');
      process.exit(1);
    }
    to_fid = dir.fid;
    console.log('  找到目标文件夹 fid=' + to_fid);
  }

  const existing = loadInventory();
  console.log('库存去重：已加载 ' + existing.length + ' 款游戏');
  console.log('开始转存 ' + links.length + ' 个链接到「' + TARGET_FOLDER_NAME + '」(fid=' + to_fid + ')...\n');

  const results = [];
  for (let i = 0; i < links.length; i++) {
    const pwd_id = links[i];
    console.log('[' + (i + 1) + '/' + links.length + '] pwd_id=' + pwd_id);
    try {
      const { stoken, title, author } = await getShareToken(pwd_id);
      console.log('  分享标题: ' + (title || '(无)') + (author ? '  分享者: ' + author : ''));
      const { list, path_info } = await getFileList(pwd_id, stoken);
      if (!list.length) { console.log('  ⚠️ 空分享，跳过'); results.push({ pwd_id, status: 'empty' }); continue; }

      // 去重：顶级文件名或分享标题命中库存就跳过
      const hitName = isDuplicate(title, existing) || list.some(f => isDuplicate(f.name, existing));
      if (hitName) {
        console.log('  ⏭️ 已存在（去重命中），跳过：' + title);
        results.push({ pwd_id, title, status: 'duplicate' });
        continue;
      }

      const fidList = list.map(f => f.fid);
      const tokenList = list.map(f => f.token);
      await saveShare(pwd_id, stoken, fidList, tokenList, to_fid);
      console.log('  ✅ 已转存 ' + list.length + ' 项 → 「' + TARGET_FOLDER_NAME + '」');
      results.push({ pwd_id, title, status: 'saved', files: list.length });
    } catch (e) {
      console.log('  ❌ ' + e.message);
      results.push({ pwd_id, status: 'error', error: e.message });
    }
    await sleep(800); // 限速
  }

  console.log('\n======== 转存汇总 ========');
  const saved = results.filter(r => r.status === 'saved');
  const dup = results.filter(r => r.status === 'duplicate');
  const err = results.filter(r => r.status === 'error');
  console.log('成功: ' + saved.length + ' | 去重跳过: ' + dup.length + ' | 失败: ' + err.length);
  if (saved.length) {
    console.log('\n已转存（可建分享链接上架）：');
    saved.forEach(r => console.log('  - ' + r.title + '（' + r.files + ' 项）'));
  }
  if (err.length) {
    console.log('\n失败清单：');
    err.forEach(r => console.log('  - ' + r.pwd_id + ': ' + r.error));
  }
}

main().catch(e => { console.error('出错:', e.message); process.exit(1); });
