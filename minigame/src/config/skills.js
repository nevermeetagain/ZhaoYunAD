'use strict';
// 局外技能（每局结束后技能抽奖）：主动 2 栏、被动 5 栏。
// 纯数据：不读时间、不调随机数、不碰平台接口。数值为工作默认，登记在 docs/02-需求/36。
// 主动技能在战斗中由玩家点右上角技能钮释放（按 cd 帧冷却）；被动技能整局生效。
var SLOTS = { active: 2, passive: 5 };
var MAX_LEVEL = 3;
var DRAW = {
  count: 3,           // 每次抽 3 个候选，玩家任选 1 个
  cost: 20,           // 花刀币抽一次
  sharePerDay: 1,     // 每天分享抽奖次数上限
  adPerDay: 3,        // 每天看广告抽奖次数上限
  pendingCap: 9       // 最多攒几次未用的抽奖（每完成一局 +1）
};

// 主动技能：kind 决定 core/battle.js 里 castActive 的分支；base 是 1 级效果，step 是每升 1 级的增量；cd 单位帧（50ms）。
var ACTIVE_ORDER = ['feijian', 'leiting', 'jiliang', 'yuanjun', 'bingfeng', 'gubing', 'tieshan', 'qudi'];
var ACTIVE = {
  feijian:  { name: '万剑归宗', kind: 'allDamage',   base: 30,   step: 15,   cd: 600, desc: '万剑齐落，对场上所有敌人造成 30 点伤害（每级 +15）' },
  leiting:  { name: '雷霆一击', kind: 'frontDamage', base: 45,   step: 20,   cd: 500, count: 3, desc: '雷劈最靠前的 3 个敌人，每个 45 点伤害（每级 +20）' },
  jiliang:  { name: '粮草先行', kind: 'gold',        base: 30,   step: 20,   cd: 700, desc: '立刻获得 30 个馒头（每级 +20）' },
  yuanjun:  { name: '天降援军', kind: 'reinforce',   base: 2,    step: 1,    cd: 800, desc: '在己方空格召唤 2 个 1 级小兵（每级 +1）' },
  bingfeng: { name: '冰封千里', kind: 'freeze',      base: 80,   step: 40,   cd: 800, desc: '冻结场上所有敌人 80 帧（每级 +40）' },
  gubing:   { name: '擂鼓助威', kind: 'haste',       base: 25,   step: 10,   cd: 700, ticks: 200, desc: '全军攻速提升 25%，持续 10 秒（每级 +10%）' },
  tieshan:  { name: '固守待援', kind: 'heal',        base: 2,    step: 1,    cd: 900, desc: '阿斗回复 2 颗心（每级 +1，最多 10 颗）' },
  qudi:     { name: '一夫当关', kind: 'knock',       base: 1500, step: 500,  cd: 700, desc: '把场上所有敌人击退 1.5 格（每级 +0.5 格）' }
};

// 被动技能：stat 对应 core/battle.js 里 mods 的字段；per 是每级增量。
var PASSIVE_ORDER = ['qiangbing', 'jiansu', 'jiedian', 'zhunbei', 'nongzhuang', 'shenxing', 'lianjin', 'kuangbao', 'jubao', 'shouxin', 'zhenfa', 'huichun'];
var PASSIVE = {
  qiangbing:   { name: '强兵',   stat: 'dmgPct',         per: 10, desc: '全军伤害 +10%（每级 +10%）' },
  jiansu:      { name: '疾攻',   stat: 'cdPct',          per: 8,  desc: '全军攻速提升 8%（每级 +8%）' },
  jiedian:     { name: '节俭',   stat: 'summonCut',      per: 2,  desc: '征兵费用 -2 馒头（每级 -2，最低 4）' },
  zhunbei:     { name: '屯粮',   stat: 'startGold',      per: 10, desc: '开局多 10 个馒头（每级 +10）' },
  // 2026-12-21 农民暂不做（见 economy.js farmerOpen），农庄依赖农民产出，先标 off 退出抽奖池。
  nongzhuang:  { name: '农庄',   stat: 'farmerPct',      per: 25, off: true, desc: '农民产馒头加快 25%（每级 +25%）' },
  shenxing:    { name: '神行',   stat: 'rangePct',       per: 10, desc: '全军射程 +10%（每级 +10%）' },
  lianjin:     { name: '连击',   stat: 'skillEveryCut',  per: 1,  desc: '武将武器技能触发少 1 次攻击（每级 -1，最低 2 次）' },
  kuangbao:    { name: '狂暴',   stat: 'heroDmgPct',     per: 12, desc: '武将伤害 +12%（每级 +12%）' },
  jubao:       { name: '聚宝',   stat: 'killBonus',      per: 1,  desc: '击杀敌人多掉 1 个馒头（每级 +1）' },
  shouxin:     { name: '守心',   stat: 'hitBonus',       per: 3,  desc: '阿斗被碰时多补 3 个馒头（每级 +3）' },
  // 2026-12-21 v0.6.10：原版开局空营空盘，阵法改为"前 N 次征兵免费"（不破坏开局空营空盘）。
  zhenfa:      { name: '阵法',   stat: 'freeSummons',    per: 1,  desc: '开局前 N 次征兵不花馒头（N=等级）' },
  huichun:     { name: '回春',   stat: 'healPer5',       per: 1,  desc: '每 5 波阿斗回复 1 颗心（每级 +1）' }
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

module.exports = {
  SLOTS: SLOTS,
  MAX_LEVEL: MAX_LEVEL,
  DRAW: DRAW,
  ACTIVE: ACTIVE,
  PASSIVE: PASSIVE,
  ACTIVE_ORDER: ACTIVE_ORDER,
  PASSIVE_ORDER: PASSIVE_ORDER,
  ALL_ORDER: ALL_ORDER,
  typeOf: typeOf
};
