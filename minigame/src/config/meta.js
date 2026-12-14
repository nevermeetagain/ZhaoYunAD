'use strict';
// 局外系统数值。全部是工作默认（原版没有公开），登记在 docs/02-需求/20。
// 本文件只放纯数据：不读时间、不调随机数、不碰平台接口。
var META_ECON = {
  initialCoins: 600,
  initialStamina: 30,
  maxStamina: 30,
  staminaRecoverMs: 5 * 60 * 1000,   // 每 5 分钟恢复 1 点
  matchStaminaCost: 5,
  winCoins: 80,
  lossCoins: 30,
  waveCoins: 2,        // 每打过一个波次额外给 2 刀币
  waveCoinCap: 30,
  firstHeroCoins: 100  // 图鉴里第一次召唤到某武将的奖励
};
META_ECON.staminaCost = META_ECON.matchStaminaCost;
META_ECON.staminaMax = META_ECON.maxStamina;

var QUALITY_ORDER = ['white', 'green', 'blue', 'purple', 'gold'];
var QUALITIES = {
  white:  { name: '白', color: '#e8e8e8', order: 0 },
  green:  { name: '绿', color: '#7acb6a', order: 1 },
  blue:   { name: '蓝', color: '#5aa8e8', order: 2 },
  purple: { name: '紫', color: '#b078e8', order: 3 },
  gold:   { name: '金', color: '#f0b840', order: 4 }
};

// 武器掉落：先抽品质，再在该品质里等概率抽一把武器。任何武器都能掉，品质决定实例强度。
var DROP = {
  baseRate: 1,           // 每局必掉一把（原版没有公开，先保证单机体验能看到成长）
  winBonusRate: 0,       // 胜负只影响刀币和星级
  maxRate: 1,
  pityAfter: 3,
  qualityWeights: { white: 40, green: 28, blue: 18, purple: 10, gold: 4 }
};

// 军衔：只看累计星级（赢一局 +1 星，输了不掉）。名称按原版截图"军士伍""大帝"来。
var RANKS = [
  { name: '新兵',     minStars: 0 },
  { name: '军士伍',   minStars: 5 },
  { name: '军士肆',   minStars: 12 },
  { name: '军士叁',   minStars: 22 },
  { name: '军士贰',   minStars: 35 },
  { name: '军士壹',   minStars: 50 },
  { name: '都尉',     minStars: 70 },
  { name: '校尉',     minStars: 95 },
  { name: '中郎将',   minStars: 125 },
  { name: '偏将军',   minStars: 160 },
  { name: '将军',     minStars: 200 },
  { name: '大将军',   minStars: 250 },
  { name: '大帝',     minStars: 320 }
];
RANKS.forEach(function (r, i) {
  r.index = i;
  // 每日俸禄：新兵 40，每升一段 +20，大帝 280
  r.salary = 40 + i * 20;
});

// 排行榜（离线模拟）。原版是真实省榜/总榜，这里没有服务器，用固定数据的"模拟榜单"，
// 界面会注明"本地模拟榜单"。省榜从这张表里按省份筛。
var PROVINCES = ['北京', '上海', '广东', '四川', '江苏', '浙江', '山东', '河南', '湖北', '湖南', '河北', '福建', '江西', '云南', '重庆', '陕西'];
var LEADERBOARD = [
  { name: '一页风云散', province: '四川', stars: 8399 },
  { name: '桃园小霸王', province: '上海', stars: 7429 },
  { name: '子龙护卫',   province: '云南', stars: 7237 },
  { name: '阿斗别怕',   province: '江西', stars: 7206 },
  { name: '长坂坡剑神', province: '重庆', stars: 7123 },
  { name: '常山赵子龙', province: '福建', stars: 7087 },
  { name: '锦马超',     province: '陕西', stars: 6590 },
  { name: '青龙偃月',   province: '河北', stars: 6412 },
  { name: '丈八蛇矛',   province: '河南', stars: 6230 },
  { name: '老当益壮',   province: '湖北', stars: 6018 },
  { name: '新野守城人', province: '湖南', stars: 5872 },
  { name: '单骑救主',   province: '山东', stars: 5640 },
  { name: '白袍小将',   province: '江苏', stars: 5412 },
  { name: '荆州牧',     province: '浙江', stars: 5203 },
  { name: '汉室宗亲',   province: '广东', stars: 4988 },
  { name: '八门金锁',   province: '北京', stars: 4712 }
];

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

module.exports = {
  META_ECON: META_ECON,
  QUALITY_ORDER: QUALITY_ORDER,
  QUALITIES: QUALITIES,
  DROP: DROP,
  RANKS: RANKS,
  PROVINCES: PROVINCES,
  LEADERBOARD: LEADERBOARD,
  SETTINGS: SETTINGS,
  QUALITY_SETTINGS: QUALITY_SETTINGS,
  AVATARS: AVATARS
};
