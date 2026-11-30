// 门槛检测核心逻辑（可被 gate-check.mjs 和 daily.mjs 复用）
// 核心原则：解压码/提取码本身不是门槛，用户能不能「拿到」才是门槛
//   - 解压码直接写在文案里（如「解压码：xxx」）→ 可用，不算门槛
//   - 解压码在转存的文件包说明文档里 → 可用，不算门槛
//   - 解压码要加群/付费/关注/回复才能拿 → 门槛，不可用

// 先剥离「支持正版/免责声明/论坛UI」等噪音，避免误判
export function stripNoise(text) {
  let t = String(text || '');
  t = t.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ');
  // 剥离「支持正版/开发者」套话段落
  t = t.replace(/支持[^。\n]{0,30}(正版|开发者|游戏开发者)/gi, ' ');
  t = t.replace(/如果你觉得.{0,20}(不错|喜欢).{0,10}(支持|购买)/gi, ' ');
  t = t.replace(/Steam\s*官方购买[^。\n]{0,60}/gi, ' ');
  t = t.replace(/支持正版软件.{0,30}(购买注册|正版服务)/gi, ' ');
  t = t.replace(/请支持正版[^。\n]{0,40}/gi, ' ');
  // 剥离论坛 UI 噪音
  t = t.replace(/关注TA|不关注|发消息|电梯直达|只看(该)?作者|发表于/g, ' ');
  t = t.replace(/注册登录后.{0,40}(查看|下载)|立即注册/g, ' ');
  t = t.replace(/星币|星辰|好评|威望|积分|声望/g, ' ');
  return t;
}

// 阻断规则：只有「需要外部动作才能拿到密码/资源」才是门槛
export const BLOCK_RULES = [
  { key: '加群', re: /(加群|进群|q群|qq群|微信群|群号|扫码.{0,6}群|群内|群里)/i, hint: '要求加群获取' },
  { key: '付费', re: /(付费购买|付费下载|需付费|收费下载|购买后|售价|收费|下单购买|支付[。，\s]{0,4}元)/i, hint: '要求付费获取' },
  { key: '回复可见', re: /(回复可见|回帖可见|回复后|评论后.{0,10}可见|需要登录才可以(下载|查看))/i, hint: '要求回复/登录获取' },
  { key: '关注', re: /(关注.{0,12}(公众号|博主|up主|作者|才能|获取|领取)|三连|点赞.{0,10}关注)/i, hint: '要求关注/三连获取' },
  { key: '会员', re: /(会员|vip|svip|超级会员).{0,10}(专享|专属|才能|方可|下载|资源|获取)/i, hint: '要求会员获取' },
  { key: '私聊', re: /(私聊|私信|联系.{0,6}(我|作者|博主|站长)).{0,12}(获取|领取|密码|解压码|提取码)/i, hint: '要求私聊获取' }
];

// 提取「直接给出的密码」信息（解压码/提取码/密码 直接写出来 = 可用 + 值得记录给用户）
export function extractCodes(text) {
  const clean = stripNoise(text);
  const codes = [];
  // 解压码：xxx / 解压密码：xxx / 提取码：xxxx
  const re = /(解压码|解压密码|提取码|压缩密码|密码)\s*[:：]\s*([^\s<>&|，。;；]{1,40})/gi;
  let m;
  while ((m = re.exec(clean)) !== null) {
    const val = m[2];
    // 排除「加群/付费/关注/回复」这类不是密码值的词
    if (!/(加群|进群|付费|购买|关注|回复|私聊|见|群内|群里|公众号|会员)/i.test(val)) {
      codes.push({ type: m[1], value: val });
    }
  }
  return codes;
}

export const GOOD_SIGNALS = [
  /免解压[码密码]{0,2}/i, /无解压[码密码]{0,2}/i, /无密码/i, /解压即玩/i, /免安装/i, /绿色版/i, /直装/i
];

export function check(text) {
  const clean = stripNoise(text);
  const hits = [];
  for (const r of BLOCK_RULES) {
    if (r.re.test(clean)) {
      const m = clean.match(r.re);
      hits.push({ rule: r.key, sample: (m && m[0]) ? m[0].slice(0, 40) : '', hint: r.hint });
    }
  }
  const codes = extractCodes(clean);
  const good = GOOD_SIGNALS.filter(r => r.test(clean)).length;
  return { blocked: hits.length > 0, hits, codes, goodSignals: good, sample: clean.slice(0, 300) };
}