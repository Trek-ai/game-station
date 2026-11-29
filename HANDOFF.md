# 拾光游戏站 · 交接文档

更新时间：2026-11-29
当前进度：P0 + P1 + P2 已完成；P3 / P4 / P5 未开始。

## 一句话现状
前后端一体的游戏资源站。后端是 Node 原生 HTTP 服务（零 npm 依赖），
前台是已有的暗黑卡片原型（数据仍写死，P3 再改成读 API），
管理后台已可登录并增删改游戏 + 上传封面。

## 运行方式
1. 打开 PowerShell，进入项目目录：F:/Projects/DSH/game-station
2. 运行：node server.js
3. 前台：http://127.0.0.1:4510/
4. 后台：http://127.0.0.1:4510/admin
5. 默认口令：shiguang

## 目录
- server.js：后端（静态托管 + API + 封面上传）
- public/index.html：前台原型（P3 才接 API）
- public/admin.html：管理后台（P2 完成）
- data/games.json：游戏数据（gitignore，server 自动生成）
- data/config.json：管理口令（gitignore，server 自动生成）
- covers/：上传的封面图（gitignore）
- HANDOFF.md：本交接文档
- PLAN.md：完整计划书（一切以它为准）

## 数据模型
一条游戏 = data/games.json 里的一个对象，字段：
id, title, name, version, category, desc, badge, hot,
cover（两个色值数组，渐变用）,
coverImage（可选，如 /covers/xxx.png）,
dl（网盘数组，每项 name / url / meta）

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

## 下一步（P3）
把 public/index.html 改成从 GET /api/games 拉数据渲染：
- 删掉写死的 GAMES 数组，改为 fetch 拉取
- 卡片 / 详情弹层 / 搜索 / 分类筛选逻辑保留
- coverImage 有值时用图片，否则用 cover 渐变色
- 完成后 P4 用浏览器逐项验证，P5 写 README + 花生壳部署

## 给新窗口的提示词（P3，直接复制）
见文件末尾。
