'use strict';
// 局内经济与节奏。界面上的"馒头"就是这个 gold。
// 来自原版视频/报道：开局 10 个馒头、征兵 12 起每次加 2、阿斗 10 颗心（两排各 5 颗）、征兵栏 5 格；
// 其余（击杀奖励、卖血补偿、农、练兵）是工作默认，登记在 docs/02-需求/20。
module.exports = {
  tickMs: 50,             // 一个逻辑帧 50 毫秒
  inputDelayTicks: 2,     // 命令隔两帧生效（留出网络余量）
  maxLevel: 5,            // 小兵和名字字最高 5 级
  startGold: 10,          // 开局馒头
  summonBaseCost: 12,     // 第一次征兵 12
  summonStepCost: 2,      // 之后每次贵 2
  hearts: 10,             // 阿斗的命：视频里是两排红果，共 10 颗
  maxHearts: 10,
  hitGold: 2,             // 阿斗每被打一下补 2 个馒头（卖血经济）
  handSize: 5,            // 征兵栏 5 格
  benchStart: 4,          // 开局送 4 张卡
  autoPlace: 3,           // 开局自动布 3 个单位
  // 征兵抽卡权重：小兵 / 名字字 / 铲子
  rollWeights: { troop: 62, char: 28, shovel: 10 },
  // 抽名字字时，有多大比例直接抽"场上落单的字"的搭档（%）。不设这个值很难凑出武将。
  partnerBiasPct: 70,
  // 农民：点"农"花 20 个馒头放一个农民，每 15 秒产 1 个馒头
  farmerCost: 20,
  farmerTicks: 300,
  // 练兵：每局 2 次，点一次把场上等级最低的一个兵升 1 级
  lianbingCharges: 2,
  // 撤兵：把一个单位收回，退还等级 × 2 个馒头
  sellRefundPerLevel: 2,
  // 编队自动摆放时优先选离敌人路线近的格子
  ai: {
    easy:   { interval: 55, idlePct: 20, maxCmds: 1, summonReserve: 4 },
    normal: { interval: 28, idlePct: 6,  maxCmds: 2, summonReserve: 2 }
  }
};
