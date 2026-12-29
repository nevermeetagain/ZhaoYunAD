'use strict';
// 新版玩家技能（2026-12-29 用户裁决）：
//   · 主动 2 槽 + 被动 3 槽；每局结束二选一（随机技能池抽奖 / 3 选 1 购买），只能选一种；
//   · 从原版调研清单里去掉御敌千里、墨汁、双刀；升职令改为新版概率；新增攻速战格、攻击战格两个被动；
//   · 原版未公开数值的部分在 docs/02-需求/80 登记为工作默认，数值集中改这里。
// 纯数据：不读时间、不调随机数、不碰平台接口。
var SLOTS = { active: 2, passive: 3 };
var MAX_LEVEL = 3;       // 引擎内技能等级上限（供平衡模拟/规则单测）；D4 B 玩家实战固定 1 级由 meta 存档层与 game 入口强制
var DRAW = {
  count: 3,              // 三选一商店每次给 3 个候选
  shopPrice: 30,         // 三选一购买默认价格（有原版价格的按原版折半）
  adFreeChancePct: 40,   // 三选一商店每次有 40% 概率出现 1 个“看广告免费拿”
  pendingCap: 1          // 每局最多持有 1 次补给机会（购买与抽奖共用）
};

// 主动技能：kind 对应 core/board.js 的 castActive 分支；base/step 是 1 级/每级增量；cd 单位帧（50ms）。
var ACTIVE_ORDER = ['gongsufu', 'shenbingfu', 'maobi', 'lianbingfu', 'baozi', 'yantai', 'lajitong', 'dilei', 'xianjing', 'baimabingfu'];
var ACTIVE = {
  gongsufu:     { name: '攻速符',     price: 40, kind: 'hasteOne',  base: 40, step: 10, cd: 1000, desc: '自动强化己方当前等级最高的单位：攻速 +40%（本场对局有效）' },
  shenbingfu:   { name: '神兵符',     kind: 'upgrade',    base: 1,  step: 0,  cd: 900, desc: '己方等级最低的单位升 1 级（小兵/武将都可）' },
  maobi:        { name: '毛笔',       kind: 'rewrite',    base: 1,  step: 0,  cd: 1100, desc: '随机改写场上一张名字字（可重新拼成武将）' },
  lianbingfu:   { name: '练兵符',     kind: 'train',      base: 1,  step: 0,  cd: 700, desc: '随机 1 个己方单位：50% 升 1 级、50% 降 1 级（最低 1 级）' },
  baozi:        { name: '包子',       price: 25, kind: 'luckyHeal', base: 1, step: 0, cd: 900, desc: '55% 给阿斗 +1 条命，45% 扣 1 条命' },
  yantai:       { name: '砚台',       kind: 'slowAll',    base: 30, step: 10, cd: 900, ticks: 200, desc: '泼墨：全场敌人移速降低 30%，持续 10 秒' },
  lajitong:     { name: '垃圾桶',     kind: 'recycle',    base: 8,  step: 4,  cd: 600, desc: '回收己方等级最低的小兵，换 8 个馒头' },
  dilei:        { name: '地雷',       kind: 'frontDamage', base: 35, step: 15, cd: 500, count: 1, desc: '地雷炸最靠前的 1 个敌人，造成 35 伤害' },
  xianjing:     { name: '陷阱',       kind: 'trap',       base: 30, step: 15, cd: 700, count: 3, desc: '陷阱困住最靠前的 3 个敌人 1.5 秒' },
  baimabingfu:  { name: '白马兵符',   kind: 'upgradeQi',  base: 1,  step: 0,  cd: 900, desc: '优先让己方 1 个骑兵升 1 级（没有骑兵时改为其他小兵）' }
};

// 被动技能：base 是 1 级值，step 是每升 1 级的增量；enemyStat/enemyBase/enemyStep 是同时给对方的效果。
var PASSIVE_ORDER = ['luoyangchan', 'nongmin', 'jinchanchan', 'zhaoxianbang', 'mojinxiaowei', 'qitoubingjin', 'gongsufuquant', 'yuni', 'yunshi', 'jiangyaofu', 'xumingdan', 'dabuwan', 'shengzhiling', 'gongsuzhange', 'gongjizhange'];
var PASSIVE = {
  luoyangchan:  { name: '洛阳铲',       stat: 'shovelLv',     base: 1,  step: 1,  desc: '每 60 秒自动获得 1 把铲子' },
  nongmin:      { name: '农民',         stat: 'farmerLv',     base: 1,  step: 1,  desc: '自动产馒头：每 5 秒 +1 个馒头' },
  jinchanchan:  { name: '金铲铲',       stat: 'goldShovelLv', base: 1,  step: 1,  desc: '每次用铲子开荒地额外 +2 个馒头' },
  zhaoxianbang: { name: '招贤榜',       stat: 'zhaoxianLv',   base: 1,  step: 1,  desc: '征兵营抽到名字字的权重翻倍' },
  mojinxiaowei: { name: '摸金校尉',     stat: 'digGoldLv',    base: 1,  step: 1,  desc: '每次铲地额外获得 1～10 个馒头' },
  qitoubingjin: { name: '齐头并进',     price: 45, stat: 'cdPct', base: 50, step: 10, enemyStat: 'enemyCdPct', enemyBase: 30, enemyStep: 6, desc: '我方全体攻速 +50%，敌方全体攻速 +30%' },
  gongsufuquant:{ name: '攻速符（全体）', price: 30, stat: 'cdPct', base: 10, step: 4, enemyStat: 'enemyCdPct', enemyBase: 10, enemyStep: 4, desc: '双方全体攻速 +10%' },
  yuni:         { name: '淤泥',         stat: 'enemySlowPct', base: 10, step: 5,  desc: '敌方全体移速 -10%' },
  yunshi:       { name: '陨石',         stat: 'meteorLv',     base: 1,  step: 1,  desc: '敌人接近阿斗时自动落陨石：秒杀普通敌兵，对敌将造成 15% 最大生命伤害（冷却 15 秒）' },
  jiangyaofu:   { name: '降妖符',       stat: 'subdueBossLv', base: 1,  step: 1,  desc: '敌将登场时最大生命 -15%' },
  xumingdan:    { name: '续命丹',       price: 25, stat: 'selfHearts', base: 5, step: 1, enemyStat: 'enemyHearts', enemyBase: 3, enemyStep: 0, desc: '我方阿斗 +5 条命，敌方阿斗 +3 条命' },
  dabuwan:      { name: '大补丸',       price: 20, stat: 'selfHearts', base: 3, step: 1, desc: '我方阿斗 +3 条命' },
  shengzhiling: { name: '升职令',       stat: 'promoteLv',    base: 1,  step: 1,  desc: '征兵营小兵 15% 概率直接 2 级、5% 概率直接 3 级' },
  gongsuzhange: { name: '攻速战格',     stat: 'cellSpeedLv',  base: 1,  step: 1,  desc: '开局随机 1 个白格为攻速战格：格上单位每参与击杀 +1% 攻速' },
  gongjizhange: { name: '攻击战格',     stat: 'cellAtkLv',    base: 1,  step: 1,  desc: '开局随机 1 个白格为攻击战格：格上单位每参与击杀 +1% 攻击力' }
};

var ALL_ORDER = [];
(function () {
  var i;
  for (i = 0; i < ACTIVE_ORDER.length; i++) ALL_ORDER.push(ACTIVE_ORDER[i]);
  for (i = 0; i < PASSIVE_ORDER.length; i++) ALL_ORDER.push(PASSIVE_ORDER[i]);
})();

function typeOf(id) {
  if (ACTIVE[id]) return 'active';
  if (PASSIVE[id]) return 'passive';
  return '';
}
function priceOf(id) {
  var d = ACTIVE[id] || PASSIVE[id];
  return d && d.price ? d.price : DRAW.shopPrice;
}
// 2026-12-29 神秘商人品质标签：有原版资料/截图的按资料，其余为工作默认（待核实）。
var RARITY = {
  gongsufu: '史诗', shenbingfu: '传说', maobi: '传说', lianbingfu: '卓越', baozi: '卓越',
  yantai: '卓越', lajitong: '稀有', dilei: '卓越', xianjing: '稀有', baimabingfu: '传说',
  luoyangchan: '史诗', nongmin: '史诗', jinchanchan: '史诗', zhaoxianbang: '史诗', mojinxiaowei: '卓越',
  qitoubingjin: '史诗', gongsufuquant: '卓越', yuni: '稀有', yunshi: '史诗', jiangyaofu: '卓越',
  xumingdan: '稀有', dabuwan: '稀有', shengzhiling: '卓越', gongsuzhange: '卓越', gongjizhange: '卓越'
};
function rarityOf(id) {
  return RARITY[id] || '卓越';
}

module.exports = {
  SLOTS: SLOTS,
  MAX_LEVEL: MAX_LEVEL,
  DRAW: DRAW,
  ACTIVE: ACTIVE,
  PASSIVE: PASSIVE,
  ACTIVE_ORDER: ACTIVE_ORDER,
  PASSIVE_ORDER: PASSIVE_ORDER,
  ALL_ORDER: ALL_ORDER,
  typeOf: typeOf,
  priceOf: priceOf,
  rarityOf: rarityOf
};
