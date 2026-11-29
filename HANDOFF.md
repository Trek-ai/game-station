# 拾光游戏站 · 交接文档

更新时间：2026-11-29
当前进度：P0–P4 已完成；已上 GitHub Pages 静态站（https://trek-ai.github.io/game-station/），P5（香港 VPS 正式部署）未开始。

## 一句话现状
前后端一体的游戏资源站。后端是 Node 原生 HTTP 服务（零 npm 依赖），
前台为浅色高级感 UI（读 games.json 静态渲染，含搜索/详情弹层/滚动渐显/卡片扫光等动效，已去热门区/分类/版本号/emoji），
管理后台已可登录并增删改游戏 + 上传封面。

## 运行方式
1. 打开 PowerShell，进入项目目录：F:/Projects/DSH/game-station
2. 运行：node server.js
3. 前台：http://127.0.0.1:4510/
4. 后台：http://127.0.0.1:4510/admin
5. 默认口令：shiguang

## 目录
- server.js：后端（静态托管 + API + 封面上传）
- public/index.html：前台（已接 /api/games 动态渲染）
- public/admin.html：管理后台（P2 完成）
- data/games.json：游戏数据（已进库，GitHub Pages 静态站直接读它）
- data/config.json：管理口令（gitignore，server 自动生成）
- covers/：封面图（已进库，静态站直接引用）
- HANDOFF.md：本交接文档
- PLAN.md：完整计划书（一切以它为准）

## 数据模型
一条游戏 = data/games.json 里的一个对象，字段：
id, title, name, version, category, desc, badge, hot,
cover（两个色值数组，渐变用）,
coverImage（可选，如 /covers/xxx.png）,
dl（网盘数组，每项 name / url / meta）

## 上架流程（重要）
当前正式站是 GitHub Pages 静态站，不是本机 server。上架新游戏 = 改数据文件 + push：
1. 拿到夸克链接 → 去 Steam 找官方封面（appid 核验）→ 下载到 covers/
2. 往 data/games.json 和根 games.json 各加一条（两份内容一致）
3. git add -A && git commit && git push
4. GitHub Pages 自动部署，约 1-10 分钟生效；游戏数据因 cache-bust 已实时，访客刷新即见

## 线上站
- 地址：https://trek-ai.github.io/game-station/
- 仓库：github.com/Trek-ai/game-station（公开）
- 当前已上架 10 款游戏
- 说明：GitHub Pages 国内访问不稳，正式运营建议迁香港 VPS（见 P5）

## 接口清单
公开接口（无需登录）：
- GET /                  → public/index.html
- GET /admin             → public/admin.html
- GET /api/games         → 游戏数组（JSON）
- GET /covers/文件名      → 封面图

需要登录（请求头 Authorization: Bearer 令牌）：
- POST /api/login          请求体 { password } → { ok, token }
- POST /api/games          新增，请求体为游戏对象 → { ok, game }
- PUT /api/games/编号       修改 → { ok, game }
- DELETE /api/games/编号    删除 → { ok }
- POST /api/upload?ext=png 原始二进制图片体 → { ok, url }

## 口令怎么改
- 临时：启动前设环境变量 ADMIN_PASSWORD
- 永久：编辑 data/config.json 里的 adminPassword 字段（server 首次启动会自动生成该文件）
- 默认口令 shiguang，暴露公网前务必改强。

## 会话机制
登录成功返回随机 token，存内存 Set；重启 server 后失效，需重新登录。
后台页把 token 存 localStorage，每次请求带 Authorization 头，401 时自动退回登录页。

## 已提交
- P0：初始化（计划书 + 前端原型 + gitignore）
- P1：后端骨架（端口 4510，托管 / 与 /admin 与 /api/games 与 /covers）
- P2：管理后台（口令登录 + 增删改 + 封面上传 + 数据持久化）
- P3：前台接 API（删除写死 GAMES 数组，fetch /api/games 渲染，保留全部交互与封面渐变/图片逻辑）
- P4：浏览器逐项验证前台（列表/搜索/分类筛选/详情弹层/封面渐变与图片/后台增删改同步），全部通过

## 下一步（P5）
正式部署到香港 VPS（解决 GitHub Pages 国内访问不稳）：
- 本机 node server.js 监听 4510
- 花生壳客户端新增内网穿透：内网主机 127.0.0.1，端口 4510，协议 HTTP
- 用花生壳分配的域名访问；免费版带宽低，适合自用/小范围分享
- /admin 暴露公网前必须把默认口令 shiguang 改为强口令（临时设 ADMIN_PASSWORD 环境变量，或改 data/config.json）
