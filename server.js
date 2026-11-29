'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const HOST = '127.0.0.1';
const PORT = 4510;

const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'games.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const COVERS_DIR = path.join(ROOT, 'covers');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// 初始示例数据：字段结构复用 index.html 原型的 GAMES 数组
const SEED_GAMES = [
  {
    id: 1,
    title: '艾尔登法环',
    name: '艾尔登法环',
    version: 'v1.12',
    category: '角色扮演',
    desc: '开放世界魂系巨作，褪色者踏上破碎的交界地，挑战半神、夺回艾尔登法环。',
    cover: ['#1a2f2a', '#0f7a5c'],
    hot: true,
    badge: '热门',
    dl: [
      { name: '夸克网盘', meta: '解压密码: shiguang', url: 'https://pan.quark.cn/s/XXXX' },
      { name: '百度网盘', meta: '提取码: sg88', url: 'https://pan.baidu.com/s/XXXX' }
    ]
  },
  {
    id: 2,
    title: '荒野大镖客2',
    name: '荒野大镖客：救赎 2',
    version: 'Build 1436.28',
    category: '动作',
    desc: '西部题材开放世界，扮演亚瑟·摩根，在时代洪流中挣扎求生。',
    cover: ['#2a1c10', '#8a5a2b'],
    hot: true,
    badge: '热门',
    dl: [
      { name: '夸克网盘', meta: '解压密码: shiguang', url: 'https://pan.quark.cn/s/XXXX' },
      { name: '百度网盘', meta: '提取码: sg88', url: 'https://pan.baidu.com/s/XXXX' }
    ]
  }
];

// ---- 配置（管理口令） ----
const DEFAULT_PASSWORD = 'shiguang';

function loadConfig() {
  let cfg = {};
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    if (raw && raw.trim()) cfg = JSON.parse(raw);
  } catch (e) {
    cfg = {};
  }
  const password = process.env.ADMIN_PASSWORD || cfg.adminPassword || DEFAULT_PASSWORD;
  if (!cfg.adminPassword) {
    cfg.adminPassword = DEFAULT_PASSWORD;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  }
  return password;
}
const ADMIN_PASSWORD = loadConfig();

// ---- 会话（内存，重启后失效需重新登录） ----
const sessions = new Set();
function newToken() {
  return crypto.randomBytes(24).toString('hex');
}

// ---- 数据兜底与读写 ----
function ensureDataFile() {
  let exists = false;
  try { exists = fs.existsSync(DATA_FILE); } catch (e) { exists = false; }
  let data = null;
  if (exists) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      if (raw && raw.trim().length > 0) data = JSON.parse(raw);
    } catch (e) {
      data = null;
    }
  }
  // 仅当文件不存在 / 内容为空 / 解析失败时生成初始数据；合法空数组 [] 尊重原样
  if (data == null) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(SEED_GAMES, null, 2));
    return SEED_GAMES.slice();
  }
  return Array.isArray(data) ? data : [];
}

function loadGames() {
  try {
    const arr = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function saveGames(games) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(games, null, 2));
}

function nextId(games) {
  let max = 0;
  games.forEach(function (g) {
    if (typeof g.id === 'number' && g.id > max) max = g.id;
  });
  return max + 1;
}

function normalizeGame(input, id, games) {
  const title = String((input && input.title) || '').trim();
  if (!title) throw new Error('标题不能为空');
  const g = {
    id: id != null ? id : nextId(games),
    title: title,
    name: String((input && input.name) || title).trim(),
    version: String((input && input.version) || '').trim(),
    category: String((input && input.category) || '').trim(),
    desc: String((input && input.desc) || '').trim(),
    badge: String((input && input.badge) || '').trim(),
    hot: !!(input && input.hot),
    cover: ['#1a1a1a', '#333333'],
    coverImage: String((input && input.coverImage) || '').trim(),
    dl: []
  };
  if (input && Array.isArray(input.cover)) {
    g.cover = [String(input.cover[0] || '#1a1a1a'), String(input.cover[1] || '#333333')];
  }
  if (input && Array.isArray(input.dl)) {
    g.dl = input.dl.map(function (d) {
      return {
        name: String((d && d.name) || '').trim(),
        meta: String((d && d.meta) || '').trim(),
        url: String((d && d.url) || '').trim()
      };
    }).filter(function (d) { return d.name || d.url; });
  }
  return g;
}

// ---- HTTP 工具 ----
function send(res, code, headers, body) {
  res.writeHead(code, headers);
  res.end(body);
}
function sendText(res, code, text) {
  send(res, code, { 'Content-Type': 'text/plain; charset=utf-8' }, text);
}
function sendJson(res, obj, code) {
  send(res, code || 200, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify(obj));
}
function sendFile(res, filePath) {
  fs.readFile(filePath, function (err, buf) {
    if (err) { sendText(res, 404, 'Not Found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': buf.length });
    res.end(buf);
  });
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req, 1024 * 1024);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}

function isAuthed(req) {
  const h = req.headers.authorization || '';
  if (h.indexOf('Bearer ') !== 0) return false;
  const token = h.slice(7);
  return !!token && sessions.has(token);
}

function isDigits(s) {
  if (!s) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

const ALLOWED_EXT = { '.png': 1, '.jpg': 1, '.jpeg': 1, '.gif': 1, '.webp': 1 };

// ---- 主服务 ----
const server = http.createServer(async function (req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://' + HOST);
  } catch (e) {
    sendText(res, 400, 'Bad Request');
    return;
  }
  const pathname = decodeURIComponent(url.pathname);
  const method = req.method;

  // 静态资源与公开 GET
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/' || pathname === '/index.html') { sendFile(res, path.join(PUBLIC_DIR, 'index.html')); return; }
    if (pathname === '/admin' || pathname === '/admin.html') { sendFile(res, path.join(PUBLIC_DIR, 'admin.html')); return; }
    if (pathname === '/api/games') { sendJson(res, ensureDataFile()); return; }
    if (pathname === '/games.json') { sendJson(res, loadGames()); return; }
    if (pathname === '/favicon.svg') { sendFile(res, path.join(PUBLIC_DIR, pathname.slice(1))); return; }
    if (pathname.indexOf('/covers/') === 0) {
      const file = path.basename(pathname.slice('/covers/'.length));
      if (!file || file === '..') { sendText(res, 400, 'Bad Request'); return; }
      sendFile(res, path.join(COVERS_DIR, file));
      return;
    }
    sendText(res, 404, 'Not Found');
    return;
  }

  // 登录
  if (method === 'POST' && pathname === '/api/login') {
    let body;
    try { body = await readJson(req); } catch (e) { sendJson(res, { ok: false, error: '请求格式错误' }, 400); return; }
    if (body.password === ADMIN_PASSWORD) {
      const token = newToken();
      sessions.add(token);
      sendJson(res, { ok: true, token: token });
    } else {
      sendJson(res, { ok: false, error: '口令错误' }, 401);
    }
    return;
  }

  // 以下接口需要登录
  if (!isAuthed(req)) { sendJson(res, { ok: false, error: '未登录或登录已过期' }, 401); return; }

  // 新增游戏
  if (method === 'POST' && pathname === '/api/games') {
    let input;
    try { input = await readJson(req); } catch (e) { sendJson(res, { ok: false, error: '请求格式错误' }, 400); return; }
    try {
      const games = loadGames();
      const g = normalizeGame(input, null, games);
      games.push(g);
      saveGames(games);
      sendJson(res, { ok: true, game: g });
    } catch (e) {
      sendJson(res, { ok: false, error: e.message }, 400);
    }
    return;
  }

  // 修改 / 删除游戏
  if (pathname.indexOf('/api/games/') === 0) {
    const idStr = pathname.slice('/api/games/'.length);
    if (!isDigits(idStr)) { sendText(res, 404, 'Not Found'); return; }
    const id = parseInt(idStr, 10);
    const games = loadGames();
    const idx = games.findIndex(function (g) { return g.id === id; });
    if (idx === -1) { sendJson(res, { ok: false, error: '游戏不存在' }, 404); return; }

    if (method === 'PUT') {
      let input;
      try { input = await readJson(req); } catch (e) { sendJson(res, { ok: false, error: '请求格式错误' }, 400); return; }
      try {
        games[idx] = normalizeGame(input, id, games);
        saveGames(games);
        sendJson(res, { ok: true, game: games[idx] });
      } catch (e) {
        sendJson(res, { ok: false, error: e.message }, 400);
      }
      return;
    }
    if (method === 'DELETE') {
      games.splice(idx, 1);
      saveGames(games);
      sendJson(res, { ok: true });
      return;
    }
    sendText(res, 405, 'Method Not Allowed');
    return;
  }

  // 封面上传（原始二进制 + ?ext=）
  if (method === 'POST' && pathname === '/api/upload') {
    let ext = (url.searchParams.get('ext') || 'png').toLowerCase();
    if (ext.charAt(0) !== '.') ext = '.' + ext;
    if (!ALLOWED_EXT[ext]) { sendJson(res, { ok: false, error: '只支持 png/jpg/gif/webp' }, 400); return; }
    let buf;
    try { buf = await readBody(req, 10 * 1024 * 1024); } catch (e) { sendJson(res, { ok: false, error: '文件过大' }, 400); return; }
    if (!buf.length) { sendJson(res, { ok: false, error: '空文件' }, 400); return; }
    const name = 'cover_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex') + ext;
    fs.mkdirSync(COVERS_DIR, { recursive: true });
    fs.writeFileSync(path.join(COVERS_DIR, name), buf);
    sendJson(res, { ok: true, url: '/covers/' + name });
    return;
  }

  sendText(res, 404, 'Not Found');
});

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(COVERS_DIR, { recursive: true });
ensureDataFile();

server.listen(PORT, HOST, function () {
  console.log('拾光游戏站已启动：http://' + HOST + ':' + PORT);
  console.log('管理后台：http://' + HOST + ':' + PORT + '/admin（默认口令：' + ADMIN_PASSWORD + '）');
});
