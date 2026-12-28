'use strict';
// 局内经济与节奏。界面上的"馒头"就是这个 gold。
// 2026-12-21 按原版一手证据重定口径（docs/01-产品/13 实测 A4/A5/A6 + frame-63/64 抽帧）：
//   开局 20 个馒头、征兵 10 起每次加 2、阿斗 3 颗心、征兵栏 5 格、开局空营空盘；
//   杀一只怪 +1 馒头、阿斗被打补 10 馒头。这几项原版有证据，不再是工作默认。
// 其余（农、练兵、撤兵返还）仍是工作默认，登记在 docs/02-需求/20。
module.exports = {
  tickMs: 50,             // 一个逻辑帧 50 毫秒
  inputDelayTicks: 2,     // 命令隔两帧生效（留出网络余量）
  maxLevel: 5,            // 小兵和名字字最高 5 级
  startGold: 20,          // 开局馒头（原版实测 A4）
  summonBaseCost: 10,     // 第一次征兵 10（原版实测 A4/A5/A6）
  summonStepCost: 2,      // 之后每次贵 2
  hearts: 3,              // 阿斗的命：双方各 3 颗（原版实测 A4/A5）
  maxHearts: 9,           // 道具最多加到 9 颗（原版实测 A5）
  hitGold: 10,            // 阿斗每被打一下补 10 个馒头（原版转述 C2）
  handSize: 5,            // 征兵栏 5 格
  benchStart: 0,          // 开局征兵营空白待征兵（原版 frame-63：空营）
  autoPlace: 0,           // 开局棋盘空盘（原版 frame-63：6 个白格但无兵）
  // 征兵抽卡权重：小兵 / 名字字 / 铲子
  // 2026-12-28 用户裁决（WD-169）：名字字 20%、铲子 20%、小兵 60%；每张牌独立按概率抽，不保证每次征兵都有文字。
  rollWeights: { troop: 60, char: 20, shovel: 20 },
  // 2026-12-28 用户裁决：取消“成双成对”的搭档偏置（原 70%）。原版通常一个武将很难凑齐，拿七八个文字也不一定出将。
  // 机制保留但设为 0；如以后想调回可改这里，0 = 完全随机。
  partnerBiasPct: 0,
  // 农民：原版属于被动技能体系。2026-12-21 用户裁决"暂不做农民"：
  //   玩家可见入口（营帐的"农"按钮、AI 放农民、帮助文案）关闭，底层规则保留；
  //   第二版做被动技能体系时把 farmerOpen 置 true 即可恢复。
  farmerOpen: false,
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
