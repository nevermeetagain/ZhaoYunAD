'use strict';
// 数值扫描：临时改动配置里的几个数，各跑一批"两个电脑对打"，比较结果。只用来调数值，不改配置文件。
// 用法：node tools/tune.js [每档局数]
// 看什么：平均打多久、打到第几波结束、"过 10 波"的比例、每局出几个武将、两边胜负是否各半（规则对两边是一样的，偏得太多说明有问题）。
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;

var W = cfg.enemies.WAVES, E = cfg.enemies.ENEMIES, eco = cfg.eco;
var MAX_TICKS = 60000;     // 50 分钟还没分出胜负就算没打完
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
  var s = { sec: 0, wave: 0, w0: 0, w1: 0, draw: 0, r10: 0, heroes: 0, maxLv: 0, summons: 0, done: 0 }, hist = {};
  for (var m = 0; m < n; m++) {
    var b = new Battle(cfg, { seed: seed0 + m, mapId: cfg.MAP_ORDER[m % cfg.MAP_ORDER.length], controllers: [{ difficulty: diff[0] }, { difficulty: diff[1] }] });
    while (!b.ended && b.tick < MAX_TICKS) b.step();
    var r = b.result;
    if (!r) continue;
    var a = b.boards[0], d = b.boards[1], i, h = 0, lv = 0;
    for (i = 0; i < a.units.length; i++) {
      if (a.units[i].kind === 'hero') h++;
      if (a.units[i].kind === 'troop' && a.units[i].level > lv) lv = a.units[i].level;
    }
    for (i = 0; i < d.units.length; i++) {
      if (d.units[i].kind === 'hero') h++;
      if (d.units[i].kind === 'troop' && d.units[i].level > lv) lv = d.units[i].level;
    }
    var w = Math.max(a.wave, d.wave);
    s.done++;
    s.sec += b.tick / 20;
    s.wave += w;
    s.heroes += h;
    s.maxLv += lv;
    s.summons += a.summons + d.summons;
    if (w >= 10) s.r10++;
    if (r.winner === 0) s.w0++;
    else if (r.winner === 1) s.w1++;
    else s.draw++;
    hist[Math.min(a.wave, d.wave)] = (hist[Math.min(a.wave, d.wave)] || 0) + 1;
  }
  var c = s.done || 1;
  return {
    sec: s.sec / c, wave: s.wave / c, r10: s.r10 / c, heroes: s.heroes / c, maxLv: s.maxLv / c, summons: s.summons / c / 2,
    w0: s.w0, w1: s.w1, draw: s.draw, done: s.done, hist: hist
  };
}

function show(label, r) {
  console.log(label.padEnd(26) + '时长 ' + String(r.sec.toFixed(0)).padStart(4) + 's  波 ' + r.wave.toFixed(1).padStart(5) +
    '  过10波 ' + String((r.r10 * 100).toFixed(0)).padStart(3) + '%  每方征兵 ' + r.summons.toFixed(1) + '  最高级 ' + r.maxLv.toFixed(1) + '  每局武将 ' + r.heroes.toFixed(2) +
    '  胜 ' + r.w0 + ':' + r.w1 + (r.draw ? ' 平' + r.draw : '') + (r.done < matches ? '  (未结束 ' + (matches - r.done) + ')' : '') + '  结束波次 ' + JSON.stringify(r.hist));
}

var matches = parseInt(process.argv[2], 10) || 30;
// 第三个参数可以只跑名字里带这些词的几项，用逗号隔开，例如：node tools/tune.js 200 现状,搭档
var only = (process.argv[3] || '').split(',').filter(function (s) { return s; });
var weights = eco.itemWeights;
var variants = [
  ['现状', function () {}],
  ['每级生命 1', function () { E.zei.hpPerLevel = 1; }],
  ['每级生命 3', function () { E.zei.hpPerLevel = 3; }],
  ['每波生命 +16%', function () { W.hpStepPct = 16; }],
  ['每波生命 +28%', function () { W.hpStepPct = 28; }],
  ['每波再多 1 只', function () { W.countStep = 2; }],
  ['每波不多', function () { W.countStep = 0; }],
  ['波间隔 4 秒', function () { W.waveGapTicks = 80; }],
  ['波间隔 8 秒', function () { W.waveGapTicks = 160; }],
  ['征兵每次贵 3', function () { eco.summonStepCost = 3; }],
  ['征兵每次贵 1', function () { eco.summonStepCost = 1; }],
  ['名字字 20%', function () { weights.char = 20; weights.troop = 64; }],
  ['名字字 8%', function () { weights.char = 8; weights.troop = 76; }],
  ['名字字 18% 偏向 80%', function () { weights.char = 18; weights.troop = 66; eco.partnerBiasPct = 80; }],
  ['名字字 22% 偏向 80%', function () { weights.char = 22; weights.troop = 62; eco.partnerBiasPct = 80; }],
  ['名字字 18% 偏向 100%', function () { weights.char = 18; weights.troop = 66; eco.partnerBiasPct = 100; }],
  ['搭档偏向 100%', function () { eco.partnerBiasPct = 100; }],
  ['搭档偏向 80%', function () { eco.partnerBiasPct = 80; }],
  ['搭档偏向 0%', function () { eco.partnerBiasPct = 0; }],
  ['卖血补 20', function () { eco.hitGold = 20; }],
  ['卖血不补', function () { eco.hitGold = 0; }],
  ['没有开局保底', function () { eco.guaranteeSummons = 0; }],
  ['农民 8%', function () { weights.farmer = 8; weights.troop = 66; }]
];
for (var v = 0; v < variants.length; v++) {
  var hit = !only.length || only.some(function (w) { return variants[v][0].indexOf(w) >= 0; });
  reset();
  if (!hit) continue;
  variants[v][1]();
  show(variants[v][0] + ' 普通对普通', batch(['normal', 'normal'], 1, matches));
}
reset();
show('现状 简单对普通', batch(['easy', 'normal'], 200, matches));
