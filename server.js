'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const HOST = '127.0.0.1';
const PORT = 4510;

const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'games.json');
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
    dl: [
      { name: '夸克网盘', meta: '解压密码: shiguang', url: 'https://pan.quark.cn/s/XXXX' },
      { name: '百度网盘', meta: '提取码: sg88', url: 'https://pan.baidu.com/s/XXXX' }
    ]
  }
];

// 数据兜底：不存在 / 空 / 解析失败 / 空数组 → 写初始数据；有数据则原样复用
function ensureDataFile() {
  let data = null;
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    if (raw && raw.trim().length > 0) {
      data = JSON.parse(raw);
    }
  } catch (e) {
    data = null;
  }
  if (!Array.isArray(data) || data.length === 0) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(SEED_GAMES, null, 2) + '\n', 'utf8');
    return SEED_GAMES;
  }
  return data;
}

function send(res, code, headers, body) {
  res.writeHead(code, headers);
  res.end(body);
}

function sendText(res, code, text) {
  send(res, code, { 'Content-Type': 'text/plain; charset=utf-8' }, text);
}

function sendJson(res, obj) {
  send(res, 200, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify(obj));
}

function sendFile(res, filePath) {
  fs.readFile(filePath, function (err, buf) {
    if (err) {
      sendText(res, 404, 'Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': buf.length });
    res.end(buf);
  });
}

const server = http.createServer(function (req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://' + HOST).pathname);
  } catch (e) {
    sendText(res, 400, 'Bad Request');
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed');
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
    return;
  }
  if (pathname === '/admin' || pathname === '/admin.html') {
    sendFile(res, path.join(PUBLIC_DIR, 'admin.html'));
    return;
  }
  if (pathname === '/api/games') {
    sendJson(res, ensureDataFile());
    return;
  }
  if (pathname.indexOf('/covers/') === 0) {
    const file = path.basename(pathname.slice('/covers/'.length));
    if (!file || file === '..') {
      sendText(res, 400, 'Bad Request');
      return;
    }
    sendFile(res, path.join(COVERS_DIR, file));
    return;
  }

  sendText(res, 404, 'Not Found');
});

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(COVERS_DIR, { recursive: true });
ensureDataFile();

server.listen(PORT, HOST, function () {
  console.log('拾光游戏站 P1 已启动：http://' + HOST + ':' + PORT);
});
