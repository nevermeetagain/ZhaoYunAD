'use strict';
// 局外系统数值。全部是工作默认（原版没有公开），登记在 docs/02-需求/20、36。
// 本文件只放纯数据：不读时间、不调随机数、不碰平台接口。
// 2026-12-19 用户裁决：
//   新玩家 0 刀币；体力每天 0 点回满，上限 10 点，每局花 1 点；胜 10 刀币、负 0 刀币；
//   每局结束可技能抽奖（20 刀币/次，分享或看广告也可抽），主动 2 栏、被动 5 栏。
var META_ECON = {
  initialCoins: 0,
  mapsDefaultId: 'julu',
  initialStamina: 10,
  maxStamina: 10,
  matchStaminaCost: 1,
  winCoins: 10,
  lossCoins: 0,
  waveCoins: 0,        // 已按新规则取消波次奖励（保留字段为 0，避免旧引用出错）
  waveCoinCap: 0,
  firstHeroCoins: 0,   // 已取消"首次召唤武将送刀币"
  skillDrawCost: 20,   // 旧字段保留兼容（现行规则：每局补给机会内看广告抽 1 次，不花刀币抽）
  skillDrawCap: 9,     // 旧字段保留兼容
  duelCoins: 10,       // 好友约战胜者同样 10 刀币（由 winCoins 结算）
  staminaAdAdd: 5,     // D7 A：看广告补体力每次 +5
  staminaAdDailyMax: 3,// D7 A：广告补体力每日最多 3 次（白名单免播广告也计次数）
  staminaStoreMax: 30  // 体力存储上限 30：0 点回满到至少 10，签到/广告/购买多出的体力可暂存到 30
};
META_ECON.staminaCost = META_ECON.matchStaminaCost;
META_ECON.staminaMax = META_ECON.maxStamina;

// 匹配规则：校尉及以上进入外部匹配通道；等待超时或低段直接由本地生成对手。
// 2026-12-29 D6 用户裁决：所有玩家可见文案统一写「匹配实力相近的对手」，不写「电脑/镜像/没有真人」。
var META_MATCH = {
  realMinRankIndex: 5,   // 校尉在 RANKS 里的下标
  waitMs: 5000,          // 外部匹配最长等待
  revealMs: 3000         // 展示双方横幅时长：低段直入、等待超时、外部回调三路统一（工作默认 3 秒）
};

var QUALITY_ORDER = ['white', 'green', 'blue', 'purple', 'gold'];
var QUALITIES = {
  white:  { name: '白', color: '#e8e8e8', order: 0 },
  green:  { name: '绿', color: '#7acb6a', order: 1 },
  blue:   { name: '蓝', color: '#5aa8e8', order: 2 },
  purple: { name: '紫', color: '#b078e8', order: 3 },
  gold:   { name: '金', color: '#f0b840', order: 4 }
};

// 武器掉落：v0.6.26 起整把武器不再每局直接送，改为击败敌方武将掉「武器碎片」；
// 碎片满 SHARDS.perCraft 个自动合成 1 把武器，合成时的品质仍按 qualityWeights 抽。
var DROP = {
  baseRate: 1,           // 旧规则字段（每局必掉一把），v0.6.26 起结算不再使用
  winBonusRate: 0,       // 胜负只影响刀币和星级
  maxRate: 1,
  pityAfter: 3,
  qualityWeights: { white: 40, green: 28, blue: 18, purple: 10, gold: 4 }
};

// 2026-12-23 用户新规则（WD-119 工作默认，待确认）：
//   1. 武器碎片由击败的敌方武将（boss/“将”）掉落，对手掉落的我方捡不到；
//   2. 不捡就消失（过期或对局结束）；同一种碎片满 10 个自动合成 1 把武器。
var SHARDS = {
  perCraft: 10,          // 满 10 个同种碎片自动合成 1 把武器
  dropPerBoss: 1,        // 每击败 1 个敌方武将掉 1 个碎片
  ttlTicks: 300,         // 掉落后 300 逻辑帧（15 秒，20 帧/秒）不捡就消失
  pickupRadiusPx: 46     // 点击拾取判定半径（屏幕逻辑像素，只给画面层用）
};

// 段位（2026-12-19 用户裁决）：
//   士兵 → 伍长 → 什长 → 百户 → 千户 → 校尉 → 都尉 → 指挥使 → 总兵 → 都统 → 将军 → 大将军
//   每个段位 5 个级别，每个级别 3 颗星；每赢一场 +1 星，输了不扣星。
//   例：伍长 5-3 星再赢一场 → 什长 1-1 星。
var RANK_RULES = { levelsPerRank: 5, starsPerLevel: 3 };
var RANKS = [
  { name: '士兵' },
  { name: '伍长' },
  { name: '什长' },
  { name: '百户' },
  { name: '千户' },
  { name: '校尉' },
  { name: '都尉' },
  { name: '指挥使' },
  { name: '总兵' },
  { name: '都统' },
  { name: '将军' },
  { name: '大将军' }
];
var STARS_PER_RANK = RANK_RULES.levelsPerRank * RANK_RULES.starsPerLevel;   // 15
var MAX_STARS = RANKS.length * STARS_PER_RANK - 1;                         // 179：段位刻度上限（大将军 5-3）
var MAX_STAR_VALUE = 999999;                                               // D6 A：玩家星数存储硬顶（防溢出，不设 179 封顶）

// 每日签到（D8 + 用户「每日登录活动应该保留」裁决）：
//   每日领 +10 体力、按连续天数发刀币；抽奖池 50% 3 碎片 / 25% 6 碎片 / 25% 15 刀币，连 2 次未中碎片第 3 次必中 6 碎片；
//   累计每满 3 天送 1 件蓝品武器（吸收原版第 3 天武器里程碑，轮换无专属主限制的三把蓝武）；今日领完可广告双倍 1 次。
var SIGNIN = {
  staminaDaily: 10,
  coinsByDay: [20, 30, 40, 40, 50, 60, 80],
  shardChances: [
    { shards: 3, weight: 50 },
    { shards: 6, weight: 25 },
    { coins: 15, weight: 25 }
  ],
  pityMisses: 2,
  pityShards: 6,
  milestoneEvery: 3,
  milestoneWeapons: ['guding', 'huxiao', 'tietai'],
  doubleAdDailyMax: 1
};
RANKS.forEach(function (r, i) {
  r.index = i;
  r.minStars = i * STARS_PER_RANK;
  // 每日俸禄：士兵 40，每升一段 +20，大将军 260（保留原版排行榜里的俸禄功能）
  r.salary = 40 + i * 20;
});

// 排行榜：2026-12-28 审查 E1（落实 WD-30）：删除 16 条固定假玩家。
// 原型没有服务端榜单，界面只展示本机玩家的真实战绩，并明确标注“本机真实战绩 · 未联网”。
// 星级按新段位刻度（0–179）换算。
var PROVINCES = ['北京', '上海', '广东', '四川', '江苏', '浙江', '山东', '河南', '湖北', '湖南', '河北', '福建', '江西', '云南', '重庆', '陕西'];

var SETTINGS = {
  vibrate: true,
  quality: 'auto',      // auto | high | medium | low
  music: 70,
  sound: 80,
  damage: true,         // 显示伤害数字
  smooth: true          // 流畅模式
};
var QUALITY_SETTINGS = ['auto', 'high', 'medium', 'low'];
var AVATARS = ['zhaoyun', 'guanyu', 'zhangfei', 'huangzhong'];
var AVATAR_NAMES = { zhaoyun: '赵云', guanyu: '关羽', zhangfei: '张飞', huangzhong: '黄忠' };

module.exports = {
  META_ECON: META_ECON,
  META_MATCH: META_MATCH,
  QUALITY_ORDER: QUALITY_ORDER,
  QUALITIES: QUALITIES,
  DROP: DROP,
  SHARDS: SHARDS,
  RANK_RULES: RANK_RULES,
  STARS_PER_RANK: STARS_PER_RANK,
  MAX_STARS: MAX_STARS,
  MAX_STAR_VALUE: MAX_STAR_VALUE,
  SIGNIN: SIGNIN,
  RANKS: RANKS,
  PROVINCES: PROVINCES,
  SETTINGS: SETTINGS,
  QUALITY_SETTINGS: QUALITY_SETTINGS,
  AVATARS: AVATARS,
  AVATAR_NAMES: AVATAR_NAMES,
  MAPS_DEFAULT_ID: META_ECON.mapsDefaultId
};
