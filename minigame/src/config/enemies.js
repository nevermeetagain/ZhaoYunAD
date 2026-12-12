'use strict';
// 敌人与波次。speed：每逻辑帧前进的毫格数；adouDamage：碰到阿斗扣几条命；reward：击杀得到的馒头。
module.exports = {
  ENEMY_ORDER: ['bing', 'qi', 'dun', 'jiang'],
  ENEMIES: {
    bing:  { char: '兵', hp: 40,  speed: 33, adouDamage: 1, reward: 1 },
    qi:    { char: '骑', hp: 24,  speed: 56, adouDamage: 1, reward: 1 },
    dun:   { char: '盾', hp: 150, speed: 21, adouDamage: 1, reward: 2 },
    jiang: { char: '将', hp: 650, speed: 26, adouDamage: 2, reward: 10, elite: true }
  },
  WAVES: {
    count: 12,                 // 一共几波
    sizeBase: 4, sizeStep: 2,  // 第 w 波的敌人数 = sizeBase + sizeStep * w
    sizeCap: 24,
    hpStepPct: 14,             // 第 w 波的生命 = 基础生命 × (100 + 14 × (w - 1)) %
    spawnGapTicks: 20,         // 同一波里两只敌人的出生间隔
    waveGapTicks: 120,         // 上一波最后一只出生后，到下一波开始的间隔
    unlock: { qi: 3, dun: 5 }, // 第几波开始出现快马、盾兵
    eliteEvery: 5, eliteCount: 1, // 每 5 波在队尾加一个将领
    overtimeWaves: 6,        // 打完 12 波双方剩的命一样多时进入加时赛：最多再加几波。加时赛比的是清怪速度——
                             // 每一波谁先把怪清完谁赢。（试过"多加几波让谁先失守"和"突然死亡"，都还会大量平局：
                             // 双方面对的是同一批敌人，冲垮防线的往往是同一只最肉的敌将，两边会在同一帧失守。）
    overtimeGrowthPct: 120,  // 加时赛里敌人生命每一波涨到上一波的百分之多少（120 = 每波 ×1.2）
    overtimeGapTicks: 400,   // 常规最后一波出完，到加时赛第一波之间的时间（400 帧 = 20 秒），留出清场和宣布加时的空档
    firstWaveDelayTicks: 300   // 开局准备时间（300 帧 = 15 秒）。新手要读懂提示、学会拖字，给得太短会一上来就输
  }
};
