'use strict';
// 数值扫描：临时改动配置里的几个数，各跑一批 AI 对打，比较结果。只用来调数值，不改配置文件。
// 用法：node tools/tune.js [每档局数]
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;

var W = cfg.enemies.WAVES, E = cfg.enemies.ENEMIES, eco = cfg.eco;
// 开跑前把配置存一份，每档跑完原样恢复
var SNAP = JSON.parse(JSON.stringify({ W: W, E: E, eco: eco }));
function reset() {
  copy(SNAP.W, W);
  copy(SNAP.E, E);
  copy(SNAP.eco, eco);
}
function copy(from, to) {
  for (var k in from) {
    if (typeof from[k] === 'object' && from[k] !== null) { if (typeof to[k] !== 'object' || to[k] === null) to[k] = {}; copy(from[k], to[k]); }
    else to[k] = from[k];
  }
}

function batch(diff, seed0, n) {
  var s = { sec: 0, wave: 0, clear: 0, w0: 0, w1: 0, r10: 0, minWave: 99, heroes: 0, done: 0 }, hist = {};
  for (var m = 0; m < n; m++) {
    var b = new Battle(cfg, { seed: seed0 + m, mapId: cfg.MAP_ORDER[m % cfg.MAP_ORDER.length], controllers: [{ difficulty: diff[0] }, { difficulty: diff[1] }] });
    while (!b.ended && b.tick < 30000) b.step();
    var r = b.result;
    if (!r) continue;
    var a = b.boards[0], d = b.boards[1], i, h = 0;
    for (i = 0; i < a.cellUnit.length; i++) if (a.cellUnit[i] && a.cellUnit[i].kind === 'hero') h++;
    for (i = 0; i < d.cellUnit.length; i++) if (d.cellUnit[i] && d.cellUnit[i].kind === 'hero') h++;
    var w = Math.max(a.wave, d.wave);
    s.done++;
    s.sec += b.tick / 20;
    s.wave += w;
    s.heroes += h;
    if (r.reason === 'clear') s.clear++;
    if (w >= 10) s.r10++;
    if (w < s.minWave) s.minWave = w;
    if (r.winner === 0) s.w0++;
    if (r.winner === 1) s.w1++;
    if (r.reason !== 'clear') { var k = Math.min(a.wave, d.wave); hist[k] = (hist[k] || 0) + 1; }
  }
  var c = s.done || 1;
  return {
    sec: s.sec / c, wave: s.wave / c, minWave: s.minWave, r10: s.r10 / c, clear: s.clear / c,
    heroes: s.heroes / c, w0: s.w0, w1: s.w1, done: s.done, hist: hist
  };
}

function show(label, r) {
  console.log(label.padEnd(22) + '时长 ' + r.sec.toFixed(0) + 's  波 ' + r.wave.toFixed(1) + '  最浅 ' + String(r.minWave).padStart(2) +
    '  过10波 ' + (r.r10 * 100).toFixed(0) + '%  通关 ' + (r.clear * 100).toFixed(0) + '%  每局武将 ' + r.heroes.toFixed(2) +
    '  胜 ' + r.w0 + ':' + r.w1 + (r.done < matches ? '  (未结束 ' + (matches - r.done) + ')' : '') + '  失败波次 ' + JSON.stringify(r.hist));
}

var matches = parseInt(process.argv[2], 10) || 30;
var variants = [
  ['现状', function () {}],
  ['将领扣 3 条命', function () { E.jiang.adouDamage = 3; }],
  ['敌人每波血量 +14%', function () { W.hpStepPct = 14; }],
  ['将领扣3 + 血量14%', function () { E.jiang.adouDamage = 3; W.hpStepPct = 14; }],
  ['阿斗 4 条命', function () { eco.adouHp = 4; }],
  ['名字字占比 12%', function () { eco.itemWeights.char = 12; eco.itemWeights.troop = 78; }]
];
for (var v = 0; v < variants.length; v++) {
  reset();
  variants[v][1]();
  show(variants[v][0] + ' 普通对普通', batch(['normal', 'normal'], 1, matches));
  show(variants[v][0] + ' 简单对普通', batch(['easy', 'normal'], 200, matches));
}
reset();
