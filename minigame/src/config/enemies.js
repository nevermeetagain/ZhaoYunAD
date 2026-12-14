'use strict';
// 敌人与波次。数值是工作默认（原版没有公开），用 tools/sim.js 调出来的。
// 等级：敌人头上的小数字；hpPerLevel 每级生命；speed 每帧前进的毫格（1000 = 1 格）；
// hearts 走到阿斗面前扣几颗心；reward 击杀得到的馒头。
module.exports = {
  ENEMY_ORDER: ['zei', 'boss'],
  ENEMIES: {
    zei:  { char: '贼', hpPerLevel: 3, speed: 26, hearts: 1, reward: 1 },
    boss: { char: '将', hpMult: 10, speed: 16, hearts: 3, reward: 6 }
  },
  WAVES: {
    firstDelayTicks: 100,   // 开局准备 5 秒，先看清棋盘
    spawnGapBase: 42,       // 同一波两只敌人出生间隔
    spawnGapStep: 2,
    spawnGapMin: 10,
    waveGapTicks: 360,      // 上一波出完后到下一波开始（18 秒，视频第 2/3 波间隔约 15-20 秒）
    countBase: 3,
    countStep: 1,
    countCap: 18,
    countJitter: 2,
    levelBase: 2,
    levelStepWaves: 4,
    levelMax: 6,
    levelJitterPct: 35,
    hpStepPct: 20,          // 每波生命复利增长 20%
    bossEvery: 5,
    knockGuardTicks: 100
  }
};
