# 拾光游戏站 · 自动上架管线（auto/）

> 目标：去资源站找游戏 → 判解压码/门槛 → 去重 → 转存夸克「游戏资源」→ 建分享 → 上架网站

## 一句话现状

链路已经能跑「**找源 → 判门槛 → 去重 → 转存**」四步，最后「**建分享 + 上架**」因缺夸克登录态（cookie）停在待实测。判门槛和去重已用真实资源站验证通过。

## 目录结构

```
auto/
├─ daily.mjs               # 总控：一条命令跑完「找源→判门槛→去重→转存」
├─ inventory.json          # 去重表（已上架 11 款的名称/别名/链接）
└─ scripts/
   ├─ gate-lib.mjs         # 门槛检测核心逻辑（可复用）
   ├─ gate-check.mjs       # 门槛检测 CLI（单测用）
   └─ quark-save.mjs       # 夸克转存（独立脚本，可单独跑）
```

## 使用方式

### 1. 找源 + 判门槛 + 去重（不需要 cookie，先看结果）

```powershell
cd F:/Projects/DSH/game-station
node auto/daily.mjs --source "https://资源站帖子链接" --dry
```

`--dry` = 只筛选不转存，输出「OK 无门槛 / GATE 有门槛 / SKIP 已存在」三类结果。

### 2. 转存到夸克「游戏资源」（需要 cookie）

```powershell
node auto/daily.mjs --source "https://资源站帖子链接"
```

转存前会自动：
- 读 \`~/.dsh/secrets/quark-cookie.env\` 拿登录态；
- 查根目录找「游戏资源」文件夹（或设 \`QUARK_TARGET_FID\` 环境变量直给）；
- 按 inventory.json 去重，已上架的跳过。

### 3. 查自己网盘「游戏资源」的 fid

```powershell
node auto/daily.mjs --find-dir
```

### 4. 批量从本地链接清单处理

```powershell
node auto/daily.mjs --links links.txt --dry
```

links.txt 每行一个夸克/百度分享链接。

## 门槛判断规则（gate-lib.mjs）

**核心原则：解压码/提取码本身不是门槛，用户能不能「拿到」才是门槛。**

- ✅ **解压码直接给出 = 可用**：解压码写在正文里，或文件包里有说明文档给出 → 不算门槛；
- ❌ **要加群/付费/关注/回复/私聊才能拿到 = 门槛** → 不可用。

判「不可用」的门槛（命中任一即拦截）：

| 规则 | 关键词 |
|---|---|
| 加群 | 加群 / 进群 / qq群 / 群号 / 群内 |
| 付费 | 付费购买 / 需付费 / 售价 / 购买后 |
| 回复可见 | 回复可见 / 需登录查看 |
| 关注 | 关注公众号 / 三连获取 |
| 会员 | 会员专享 / VIP专属 |
| 私聊 | 私聊获取 / 私信拿密码 |

**自动提取密码**：直接给出的「解压码/提取码/密码」会被提取出来，上架时写进 dl.meta 供用户查看。

**关键防误判**：自动剥离「支持正版/购买注册/关注TA/发消息」等论坛 UI 和免责声明噪音。

## 已验证（2026-11-30 全部打通）

- ✅ **登录态**：浏览器扫码登录 → CDP 读 cookie → 存 \`~/.dsh/secrets/quark-cookie.env\`（ctoken/isg/b-user-id 齐全）；
- ✅ **读网盘目录**：\`--find-dir\` 能列出根目录，找到「游戏资源」fid=fa2e49d74c4f43bfbb0b3a3c81a9a4b1；
- ✅ **转存**：第三方分享 → save 接口 code=0 成功，文件真实进入「游戏资源」；
- ✅ **建分享**：createShare（url_type=1, expired_type=1）→ queryTask 拿 share_id → mypage/detail 反查 pwd_id → 拼出 share_url；
- ✅ **门槛检测**：真实资源站「标题写解压即玩、正文藏解压码」被正确拦截；支持正版/免责声明/论坛UI噪音不误报；
- ✅ **去重**：已上架 11 款 + 网盘文件夹名别名，能正确识别跳过。

## 夸克接口清单（已实测）

| 接口 | 方法 | 作用 | 状态 |
|---|---|---|---|
| \`/1/clouddrive/share/sharepage/token\` | POST | 拿分享 stoken（匿名也行） | ✅ |
| \`/1/clouddrive/share/sharepage/detail\` | POST | 分享文件列表（匿名也行） | ✅ |
| \`/1/clouddrive/share/sharepage/save\` | POST | 转存（需 cookie） | ✅ |
| \`/1/clouddrive/file/sort\` | GET | 列目录（需 cookie） | ✅ |
| \`/1/clouddrive/share\` | POST | 新建分享（url_type+expired_type） | ✅ |
| \`/1/clouddrive/task\` | GET | 查任务结果（拿 share_id） | ✅ |
| \`/1/clouddrive/share/mypage/detail\` | GET | 我的分享列表（拿 pwd_id/share_url） | ✅ |

## 待办（P5 部署前补全）

- ✅ 门槛检测：真实资源站「标题写解压即玩、正文藏解压码」被正确拦截；
- ✅ 支持正版/免责声明噪音不误报；
- ✅ 去重：已上架 11 款能正确识别并跳过；
- ✅ 夸克分享详情接口：匿名可拿 stoken + 文件列表（转存需登录）；
- ✅ 转存接口路径已确认（401 require login，等 cookie）。

## 待办（P5 部署前补全）

1. **拿到夸克 cookie**：登录 pan.quark.cn → F12 → 复制 Cookie → 写入 \`~/.dsh/secrets/quark-cookie.env\`（格式 \`QUARK_COOKIE=xxx\`）；
2. 实测 \`--find-dir\` 确认「游戏资源」fid；
3. 实测转存 + 新建分享接口，补全「转存后自动建分享链接」；
4. 转存成功后，用 \`game-station-listing\` skill 上架（目前上架仍需人工喂「游戏名|分享链接」）。

## 重要提醒

- **cookie 是账号控制权**：只存本机 secrets 目录，不进 git，不打印，不写记忆文件；夸克会周期性失效，失效重拿。
- **"免解压码"供给有天花板**：夸克盘无门槛资源少，别按「每天永久 5 款」设计，按「有货就跑，断供补库存」。
- **转存佣金规则常变**：夸克转存奖励计划是否仍开放，待确认。
