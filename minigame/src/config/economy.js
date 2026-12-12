'use strict';
// 经济与节奏参数。gold 在界面上叫"馒头"。
module.exports = {
  tickMs: 50,            // 一个逻辑帧多长
  inputDelayTicks: 2,    // 命令下达后隔几帧生效（联机时给网络留的余量）
  maxLevel: 5,           // 兵种最高等级
  startGold: 12,         // 开局馒头
  summonBaseCost: 5,     // 第 1 次征兵的馒头
  summonStepCost: 2,     // 每征兵一次，下一次贵多少
  adouHitGold: 10,       // 阿斗每被碰一下补多少馒头（"卖血"机制）
  adouHp: 5,             // 阿斗的命
  handSize: 5,           // 每次征兵出几个备选
  itemWeights: { troop: 76, shovel: 10, char: 14 },   // 备选里兵种字、铲子、武将名字字的出现比例
  traySize: 6,          // 字库有几个格子（名字字放这里，不会被征兵覆盖）
  partnerBiasPct: 65,    // 已经有某个武将的一个字时，抽名字字有多大概率（%）直接抽到它名字里的下一个字

  // AI 对手的两档难度。interval：多少帧决策一次；idlePct：走神的概率（%）；targetCells：最多解锁几个格子；
  // maxCmds：一次决策最多下几条命令；summonReserve：征兵时想留住的馒头；sloppPct：选位置时随手乱放的概率（%）。
  ai: {
    easy:   { interval: 60, idlePct: 25, targetCells: 8,  maxCmds: 1, summonReserve: 0, sloppPct: 40 },
    normal: { interval: 30, idlePct: 5,  targetCells: 12, maxCmds: 2, summonReserve: 4 }
  }
};
