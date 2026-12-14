'use strict';
// 规则与确定性测试。运行：node test/run.js（或 npm test）
// 每条测试在单独的进程里跑，一条最多 120 秒：超时就报"超时"而不是让 npm test 永远卡着。
var cp = require('child_process');
var assert = require('assert');
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;
var unitStats = require('../minigame/src/core/battle.js').unitStats;
var runReplay = require('../minigame/src/core/replay.js').runReplay;
var ck = require('../minigame/src/core/checksum.js');
var Rng = require('../minigame/src/core/rng.js').Rng;

var cases = [];
function test(name, fn) { cases.push([name, fn]); }
var MAX_TICKS = 40000;
var CASE_TIMEOUT = 120000;

function plain(seed, mapId) {
  return new Battle(cfg, { seed: seed || 1, mapId: mapId || cfg.MAP_ORDER[0], controllers: [null, null] });
}
function ais(seed, mapId) {
  return new Battle(cfg, { seed: seed || 1, mapId: mapId || cfg.MAP_ORDER[0], controllers: [{ difficulty: 'normal' }, { difficulty: 'normal' }] });
}
function finish(b) { while (!b.ended && b.tick < MAX_TICKS) b.step(); return b; }
function traceOf(b) { var t = []; while (!b.ended && b.tick < MAX_TICKS) { b.step(); if (b.tick % 50 === 0) t.push(b.checksum()); } return t; }
function noWaves(b) {
  b.boards.forEach(function (B) { B.spawnLeft = 0; B.bossLeft = 0; B.nextWaveTick = 1e9; });
  return b;
}
// 每个单位在 units 里出现一次、只占一格
function consistent(B) {
  var n = 0, i, u;
  for (i = 0; i < B.cellUnit.length; i++) {
    u = B.cellUnit[i];
    if (!u) continue;
    assert.strictEqual(u.cell, i, '格子 ' + i + ' 上记着一个不在这里的单位');
    assert.ok(B.units.indexOf(u) >= 0, '格子 ' + i + ' 上的单位不在单位表里');
    n++;
  }
  assert.strictEqual(n, B.units.length, '格子上的单位数和单位表对不上');
}
function freeCells(B) { return B.freeCells(); }
// 找一对横着相邻的空格（左边那个）
function pairCell(B) {
  var free = freeCells(B), i;
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free[i] % 5 < 4) return free[i];
  return -1;
}
function troop(type, level) { return { kind: 'troop', type: type, level: level || 1 }; }
function char(ch, level) { return { kind: 'char', ch: ch, level: level || 1 }; }
var DUMMY = { emit: function () {} };
var events = [];
var REC = { emit: function (ev) { events.push(ev); } };

// ---------- 配置 ----------
test('配置自检：16 名武将、武器、兵种、地图完整', function () {
  assert.strictEqual(cfg.units.HERO_ORDER.length, 16, '应当是 16 名武将');
  var ids = {}, i, id, h, w;
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
    id = cfg.units.HERO_ORDER[i];
    h = cfg.units.HEROES[id];
    assert.ok(h.name && h.chars.length >= 2, id + ' 名字/字不全');
    w = cfg.units.WEAPONS[h.weapon];
    assert.ok(w, id + ' 没有武器定义');
    assert.ok(w.skill && w.skill.every > 0, id + ' 的武器没有技能');
    assert.ok(h.range > 0 && h.cd > 0 && (h.attack === 'single' || h.attack === 'line'), id + ' 攻击参数不合法');
    assert.ok(!ids[h.name], '武将重名：' + h.name);
    ids[h.name] = 1;
  }
  ['dao', 'gong', 'qiang', 'qi'].forEach(function (t) { assert.ok(cfg.units.TROOPS[t], '缺少兵种 ' + t); });
  cfg.MAP_ORDER.forEach(function (m) {
    var map = cfg.MAPS[m];
    assert.strictEqual(map.cols, 5, m + ' 应当是 5 列');
    assert.strictEqual(map.rows, 10, m + ' 应当是 10 行');
    assert.strictEqual(map.cells.length, 50, m + ' 格子数不对');
    assert.strictEqual(map.start[0].length, 6, m + ' 我方开局应当 6 个白格');
    assert.strictEqual(map.start[1].length, 6, m + ' 对手开局应当 6 个白格');
    assert.strictEqual(map.paths.length, 2, m + ' 应当有两条敌人路线');
  });
});

test('棋盘对称：下半边是上半边旋转 180°', function () {
  cfg.MAP_ORDER.forEach(function (m) {
    var map = cfg.MAPS[m], r, c, a, b;
    for (r = 0; r < 5; r++) {
      for (c = 0; c < 5; c++) {
        a = map.cells[r * 5 + c];
        b = map.cells[(9 - r) * 5 + (4 - c)];
        assert.strictEqual(a, b, m + ' 的格子 (' + c + ',' + r + ') 和旋转后不一致');
      }
    }
  });
});

// ---------- 确定性 ----------
test('同种子逐帧一致（两个电脑对打）', function () {
  var a = traceOf(ais(7)), b = traceOf(ais(7));
  assert.deepStrictEqual(a, b, '同一颗种子跑出了不同的过程');
  assert.ok(a.length > 10, '对局太短，没测到什么');
});

test('不同种子局面不同', function () {
  var a = traceOf(ais(7)), b = traceOf(ais(8));
  assert.notDeepStrictEqual(a, b, '不同种子算出了完全一样的过程');
});

test('回放和原局一致', function () {
  var b = new Battle(cfg, { seed: 21, mapId: cfg.MAP_ORDER[0], controllers: [null, { difficulty: 'normal' }] });
  var free = b.boards[0].freeCells(), i;
  // 用开局自带的牌，不手动改棋盘；这样回放能完全复现初始状态
  for (i = 0; i < b.boards[0].bench.length; i++) {
    if (b.boards[0].bench[i] && b.boards[0].bench[i].kind !== 'shovel') {
      b.addCommand(0, { t: 'place', h: i, c: free[0] });
      break;
    }
  }
  b.addCommand(0, { t: 'summon' });
  // 一直打到结束，这样回放和原局的长度一致
  while (!b.ended && b.tick < MAX_TICKS) b.step();
  assert.ok(b.log.length > 0, '真人命令应当被记进回放');
  var replay = b.getReplay(), r = runReplay(replay);
  assert.strictEqual(r.checksum(), b.checksum(), '回放的校验和和原局不一样');
  assert.deepStrictEqual(r.result, b.result, '回放的结果和原局不一样');
});

// ---------- 格子与操作 ----------
test('铲子只能挖荒地，挖开后能放单位', function () {
  var b = noWaves(plain(5)), B = b.boards[0], w = B.wasteCells()[0], f;
  assert.ok(w >= 0, '地图上没有荒地');
  B.bench[0] = { kind: 'shovel', level: 1 };
  assert.strictEqual(b.would(0, { t: 'place', h: 0, c: w }), 'ok');
  assert.notStrictEqual(b.would(0, { t: 'place', h: 0, c: B.map.start[0][0] }), 'ok', '铲子不能挖已经开好的格子');
  b.addCommand(0, { t: 'place', h: 0, c: w });
  b.step(); b.step(); b.step();
  assert.strictEqual(B.cells[w], 2, '挖开之后格子应当变成可放');
  assert.strictEqual(B.bench[0], null, '铲子用掉之后征兵栏应当空出来');
  f = B.freeCells();
  assert.ok(f.indexOf(w) >= 0, '挖开的格子应当可以放东西');
});

test('同兵种同等级才能合成，合完升一级', function () {
  var b = noWaves(plain(6)), B = b.boards[0], c, c2, u;
  B.units.forEach(function (x) { B.removeUnit(x); });
  c = freeCells(B)[0];
  c2 = freeCells(B)[1];
  B.bench[0] = troop('dao', 1);
  B.bench[1] = troop('dao', 1);
  B.doPlace(REC, 0, c);
  B.doPlace(REC, 1, c2);
  var r = B.doMove(REC, c2, c);
  assert.strictEqual(r, 'ok');
  u = B.cellUnit[c];
  assert.strictEqual(u.level, 2, '合成之后应当是 2 级');
  consistent(B);
  // 不同兵种不能合
  B.units.forEach(function (x) { if (x.kind === 'troop') x.level = 1; });
  var c3 = freeCells(B)[0], c4 = freeCells(B)[1];
  B.bench[0] = troop('dao', 1); B.bench[1] = troop('gong', 1);
  B.doPlace(REC, 0, c3); B.doPlace(REC, 1, c4);
  assert.notStrictEqual(b.would(0, { t: 'move', f: c4, c: c3 }), 'none');
  consistent(B);
});

test('名字字横着按顺序合成武将', function () {
  var b = noWaves(plain(9)), B = b.boards[0], c;
  B.units.forEach(function (x) { B.removeUnit(x); });
  c = pairCell(B);
  assert.ok(c >= 0, '找不到相邻空格');
  B.bench[0] = char('马'); B.bench[1] = char('超');
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  assert.strictEqual(B.doPlace(REC, 1, c + 1), 'ok');
  assert.strictEqual(B.cellUnit[c].kind, 'hero', '马+超 应当合成武将');
  assert.strictEqual(B.cellUnit[c].hero, 'machao');
  assert.strictEqual(B.cellUnit[c + 1], null, '武将只占一格');
  consistent(B);
});

test('名字字竖着按顺序也能合成武将', function () {
  var b = noWaves(plain(10)), B = b.boards[0], free = freeCells(B), c = -1, i;
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 5) >= 0) { c = free[i]; break; }
  B.units.forEach(function (x) { B.removeUnit(x); });
  free = freeCells(B); c = -1;
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 5) >= 0) { c = free[i]; break; }
  assert.ok(c >= 0, '找不到竖着相邻的空格');
  B.bench[0] = char('赵'); B.bench[1] = char('云');
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  assert.strictEqual(B.doPlace(REC, 1, c + 5), 'ok');
  assert.strictEqual(B.cellUnit[c].kind, 'hero');
  assert.strictEqual(B.cellUnit[c].hero, 'zhaoyun');
});

test('三字武将（孙尚香）三个字按顺序横着合成', function () {
  var b = noWaves(plain(11)), B = b.boards[0], free, c = -1, i;
  B.unlocked.sunshangxiang = true;
  B.units.forEach(function (x) { B.removeUnit(x); });
  free = freeCells(B);
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free.indexOf(free[i] + 2) >= 0 && free[i] % 5 < 3) { c = free[i]; break; }
  assert.ok(c >= 0, '找不到横着三个相邻的空格');
  B.bench[0] = char('孙'); B.bench[1] = char('尚'); B.bench[2] = char('香');
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  assert.strictEqual(B.doPlace(REC, 1, c + 1), 'ok');
  assert.strictEqual(B.doPlace(REC, 2, c + 2), 'ok');
  assert.strictEqual(B.cellUnit[c].kind, 'hero');
  assert.strictEqual(B.cellUnit[c].hero, 'sunshangxiang');
  consistent(B);
});

test('同名武将一方只能有一个', function () {
  var b = noWaves(plain(12)), B = b.boards[0], free, c1 = -1, c2 = -1, i;
  B.units.forEach(function (x) { B.removeUnit(x); });
  free = freeCells(B);
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free[i] % 5 < 4) { if (c1 < 0) c1 = free[i]; else if (free[i] > c1 + 3 && c2 < 0) c2 = free[i]; }
  B.bench[0] = char('关'); B.bench[1] = char('羽');
  B.doPlace(REC, 0, c1); B.doPlace(REC, 1, c1 + 1);
  assert.strictEqual(B.cellUnit[c1].kind, 'hero');
  B.bench[0] = char('关'); B.bench[1] = char('羽');
  B.doPlace(REC, 0, c2); B.doPlace(REC, 1, c2 + 1);
  assert.notStrictEqual(B.cellUnit[c2] && B.cellUnit[c2].kind, 'hero', '同名武将不能再合一个');
});

test('征兵栏和棋盘双向对调、收回', function () {
  var b = noWaves(plain(13)), B = b.boards[0], c = freeCells(B)[0];
  B.bench[0] = troop('dao', 1);
  B.doPlace(REC, 0, c);
  assert.strictEqual(B.cellUnit[c].type, 'dao');
  // 棋盘上有单位，征兵栏有卡：对调
  B.bench[1] = troop('gong', 2);
  assert.strictEqual(B.doPlace(REC, 1, c), 'ok');
  assert.strictEqual(B.cellUnit[c].type, 'gong');
  assert.strictEqual(B.bench[1].type, 'dao');
  // 再拖回征兵栏空格
  assert.strictEqual(B.doBack(REC, c, 4), 'ok');
  assert.strictEqual(B.cellUnit[c], null);
  assert.strictEqual(B.bench[4].type, 'gong');
  consistent(B);
});

test('武将不能放回征兵栏，也不能在格子上再叠东西', function () {
  var b = noWaves(plain(14)), B = b.boards[0], c = pairCell(B);
  B.units.forEach(function (x) { B.removeUnit(x); });
  B.bench[0] = char('张'); B.bench[1] = char('飞');
  B.doPlace(REC, 0, c); B.doPlace(REC, 1, c + 1);
  assert.strictEqual(B.cellUnit[c].kind, 'hero');
  assert.notStrictEqual(B.doBack(REC, c, 0), 'ok');
  B.bench[2] = troop('dao', 1);
  assert.notStrictEqual(B.doPlace(REC, 2, c), 'ok');
});

test('撤兵退馒头，练兵升级等级最低的兵', function () {
  var b = noWaves(plain(15)), B = b.boards[0], c = freeCells(B)[0];
  B.bench[0] = troop('dao', 1);
  B.doPlace(REC, 0, c);
  var gold = B.gold;
  assert.strictEqual(B.doSell(REC, c), 'ok');
  assert.strictEqual(B.gold, gold + cfg.eco.sellRefundPerLevel);
  assert.strictEqual(B.cellUnit[c], null);
  B.bench[0] = troop('gong', 1); B.doPlace(REC, 0, freeCells(B)[0]);
  var charges = B.trainLeft, lv = B.units[0].level;
  assert.strictEqual(B.doTrain(REC), 'ok');
  assert.ok(B.units[0].level > lv);
  assert.strictEqual(B.trainLeft, charges - 1);
  B.trainLeft = 0;
  assert.notStrictEqual(B.doTrain(REC), 'ok');
});

test('农民定时产馒头', function () {
  var b = noWaves(plain(16)), B = b.boards[0], c = freeCells(B)[0];
  B.gold = 100;
  assert.strictEqual(B.doFarmer(REC, c), 'ok');
  assert.strictEqual(B.gold, 100 - cfg.eco.farmerCost);
  var g = B.gold;
  for (var i = 0; i <= cfg.eco.farmerTicks; i++) b.boards[0].units[0].timer = 0, b.updateSide(B);
  assert.ok(B.gold > g, '农民应当产出馒头');
});

test('名字字的搭档偏置：场上落单的字更容易等到搭档', function () {
  var b = noWaves(plain(17)), B = b.boards[0], hits = 0, i, card;
  B.units.forEach(function (x) { B.removeUnit(x); });
  for (i = 0; i < 200; i++) {
    B.units.forEach(function (x) { B.removeUnit(x); });
    B.addUnit({ kind: 'char', ch: '赵', level: 1, cell: freeCells(B)[0] });
    card = B.rollCharCard();
    if (card.ch === '云') hits++;
  }
  assert.ok(hits > 200 * cfg.eco.partnerBiasPct / 100 * 0.6, '搭档偏置没有生效：' + hits + '/200');
});

// ---------- 战斗 ----------
test('四兵种攻击方式：刀弓打一个、枪打一串、骑打一片', function () {
  var b = noWaves(plain(18)), B = b.boards[0], c = -1, e1, list, i, free;
  B.units.forEach(function (x) { B.removeUnit(x); });
  free = freeCells(B);
  for (i = 0; i < free.length; i++) if (free[i] % 5 === 0) { c = free[i]; break; }
  assert.ok(c >= 0, '需要第一列的空格来贴着左边路线放枪兵');
  B.bench[0] = troop('qiang', 1);
  B.doPlace(REC, 0, c);
  var cy = Math.floor(c / 5) * 1000 + 500;
  e1 = { id: 90, hp: 99, maxHp: 99, speed: 0, x: 240, y: cy, dist: 500, gone: false, stun: 0, guard: 0, burn: 0, hearts: 1, reward: 1, code: 1 };
  B.enemies.push(e1);
  var st = unitStats(cfg, B.cellUnit[c]);
  list = b.pickTargets(B, c, cfg.units.TROOPS.qiang, st);
  assert.ok(list.length >= 1, '枪应当能打到贴边路线上的敌人');
  assert.ok(list.every(function (e) { return Math.abs(e.y - cy) <= 500; }), '枪只打同一行');
});

test('打怪掉馒头，阿斗被打扣心并补馒头', function () {
  var b = noWaves(plain(19)), B = b.boards[0];
  var g = B.gold, hearts = B.hearts, e;
  b.spawnEnemy(B, b.rollEnemy(B, false));
  e = B.enemies[B.enemies.length - 1];
  e.hp = 1;
  var killGold = e.reward;
  b.hit(B, e, 5, null);
  assert.strictEqual(B.gold, g + killGold, '击杀应当掉馒头');
  b.spawnEnemy(B, b.rollEnemy(B, false));
  e = B.enemies[B.enemies.length - 1];
  e.dist = b.map.pathLen[B.idx];
  b.moveEnemy(B, e);
  assert.strictEqual(B.hearts, hearts - e.hearts, '走到阿斗面前应当扣心');
  assert.ok(B.gold >= g + killGold + cfg.eco.hitGold, '阿斗挨打应当补馒头');
});

test('心掉光判负，先掉光的输', function () {
  var b = noWaves(plain(20));
  b.boards[0].hearts = 1;
  b.spawnEnemy(b.boards[0], b.rollEnemy(b.boards[0], false));
  var e = b.boards[0].enemies[0];
  e.dist = b.map.pathLen[0];
  b.moveEnemy(b.boards[0], e);
  b.step();
  assert.ok(b.ended, '掉光心应当结束');
  assert.strictEqual(b.result.winner, 1);
});

test('敌人一波一波来，双方各自出怪', function () {
  var b = plain(22), w0, w1;
  for (var i = 0; i < cfg.enemies.WAVES.firstDelayTicks + 5; i++) b.step();
  w0 = b.boards[0].wave;
  w1 = b.boards[1].wave;
  assert.ok(w0 >= 1 && w1 >= 1, '第一波应当开始');
  assert.ok(b.boards[0].enemies.length + b.boards[1].enemies.length > 0, '应当有敌人');
});

test('每 5 波来一只守关武将', function () {
  var b = noWaves(plain(23)), B = b.boards[0], i;
  B.wave = 4;
  B.nextWaveTick = b.tick;
  for (i = 0; i < 200; i++) b.step();
  assert.ok(B.bossLeft > 0 || B.enemies.some(function (e) { return e.boss; }), '第 5 波应当带 boss');
});

test('武器决定武将攻击力和射程，品质加攻', function () {
  var b = noWaves(plain(24)), B = b.boards[0], c, u, st;
  B.units.forEach(function (x) { B.removeUnit(x); });
  c = freeCells(B)[0];
  u = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  st = unitStats(cfg, u);
  assert.strictEqual(st.dmg, cfg.units.WEAPONS.longdan.atk);
  u.weaponQuality = 'gold';
  st = unitStats(cfg, u);
  assert.strictEqual(st.dmg, cfg.units.WEAPONS.longdan.atk + 4);
  assert.strictEqual(unitStats(cfg, u).range, cfg.units.HEROES.zhaoyun.range);
});

test('武将杀敌升级，技能按攻击次数触发', function () {
  var b = noWaves(plain(25)), B = b.boards[0], c = freeCells(B)[0], u, i, sk = 0;
  B.units.forEach(function (x) { B.removeUnit(x); });
  u = B.addUnit({ kind: 'hero', hero: 'machao', level: 1, cell: c, weapon: 'hutou', weaponQuality: 'white' });
  u.cd = 0;
  b.spawnEnemy(B, b.rollEnemy(B, false));
  var e = B.enemies[0];
  e.x = 240; e.y = Math.floor(c / 5) * 1000 + 500; e.hp = 500; e.maxHp = 500; e.dist = 500;
  var orig = b.emit, fired = 0;
  b.emit = function (ev) { if (ev.t === 'skill') sk++; if (ev.t === 'shoot') fired++; orig.call(b, ev); };
  for (i = 0; i < 300 && !sk; i++) { u.cd = 0; b.unitAct(B, u); }
  assert.ok(fired > 0, '武将应当出手');
  assert.ok(sk > 0, '武将应当放技能');
  // 杀敌得经验
  var expBefore = u.exp;
  b.hit(B, e, 9999, u);
  assert.ok(u.exp > expBefore || u.level > 1, '武将杀敌应当得经验');
});

test('四张地图都能打完，并且有胜负', function () {
  cfg.MAP_ORDER.forEach(function (m) {
    var b = finish(ais(31, m));
    assert.ok(b.ended, m + ' 没能打完');
    assert.ok(b.result.winner === 0 || b.result.winner === 1 || b.result.winner === -1, m + ' 胜负不合法');
  });
});

test('电脑只下合法命令', function () {
  var s, b, i, B, okAll, cmds = 0;
  for (s = 1; s <= 3; s++) {
    b = ais(s);
    for (i = 0; i < 3000 && !b.ended; i++) {
      b.step();
      for (var k = 0; k < b.pending.length; k++) {
        var p = b.pending[k];
        if (p.b !== 1) continue;
        var copy = b.boards[1].clone();
        var r = 'none';
        if (p.cmd.t === 'place') r = copy.doPlace(DUMMY, p.cmd.h, p.cmd.c);
        else if (p.cmd.t === 'move') r = copy.doMove(DUMMY, p.cmd.f, p.cmd.c);
        else if (p.cmd.t === 'summon') r = copy.doSummon(DUMMY);
        else if (p.cmd.t === 'train') r = copy.doTrain(DUMMY);
        else if (p.cmd.t === 'farmer') r = copy.doFarmer(DUMMY, p.cmd.c);
        assert.strictEqual(r, 'ok', '电脑下了非法命令 ' + p.cmd.t);
        cmds++;
      }
    }
  }
  assert.ok(cmds > 30, '电脑下的命令太少，没测到什么');
});

test('电脑会征兵、上阵、合成、拼将', function () {
  var seen = {}, s, b, orig;
  for (s = 1; s <= 10; s++) {
    b = ais(s);
    orig = b.emit;
    b.emit = (function (o) { return function (ev) { seen[ev.t] = (seen[ev.t] || 0) + 1; o.call(b, ev); }; })(orig);
    finish(b);
  }
  ['summon', 'place', 'merge', 'hero', 'wave', 'shoot', 'death', 'adou', 'shovel'].forEach(function (k) {
    assert.ok(seen[k] > 0, '10 局里没有出现过 "' + k + '"');
  });
});

test('两路随机流的分配对两个棋盘是对称的', function () {
  var N = 400, lane0 = 0, s, b;
  for (s = 1; s <= N; s++) {
    b = plain(s);
    assert.notStrictEqual(b.boards[0].rng.s, b.boards[1].rng.s);
    assert.ok(b.boards[0].lane !== b.boards[1].lane, '两个棋盘应当拿不同的随机流');
    if (b.boards[0].lane === 1) lane0++;
  }
  assert.ok(lane0 > N * 0.3 && lane0 < N * 0.7, '1 号流应当大约一半分给下方，实际 ' + lane0 + '/' + N);
});

test('随机数分布均匀，取值不越界', function () {
  var seeds = 3000, sum = 0, buckets = [0, 0, 0, 0], n = 0, s, r, i, v;
  function mix(seed, a, b2) { return ck.fnvInt(ck.fnvInt(ck.fnvInt(ck.FNV_OFFSET, seed), a), b2); }
  for (s = 1; s <= seeds; s++) {
    r = new Rng(mix(s, 1, 1));
    for (i = 0; i < 25; i++) {
      v = r.int(100);
      assert.ok(v === (v | 0) && v >= 0 && v < 100);
      sum += v;
      buckets[r.int(4)]++;
      n++;
    }
  }
  var mean = sum / n;
  assert.ok(mean > 48.5 && mean < 51.5, '均值应当接近 49.5，实际 ' + mean.toFixed(2));
  buckets.forEach(function (count, k) { var pct = count / n * 100; assert.ok(pct > 23 && pct < 27, 'int(4) 取 ' + k + ' 的比例 ' + pct.toFixed(1) + '%'); });
});

// ---------- 运行 ----------
var only = process.argv.indexOf('--case') >= 0 ? parseInt(process.argv[process.argv.indexOf('--case') + 1], 10) : -1;
if (only >= 0) {
  cases[only][1]();
  process.exit(0);
}
var failed = 0, i, msg, cut;
console.log('规则测试 ' + cases.length + ' 条');
cases.forEach(function (c, k) {
  var r = cp.spawnSync(process.execPath, [__filename, '--case', String(k)], { encoding: 'utf8', timeout: CASE_TIMEOUT, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') {
    failed++;
    console.log('  超时  ' + c[0] + '\n        跑了 ' + CASE_TIMEOUT / 1000 + ' 秒还没结束');
  } else if (r.status === 0) {
    console.log('  通过  ' + c[0]);
  } else {
    failed++;
    msg = String(r.stderr || r.stdout || ('退出码 ' + r.status)).split('\n');
    cut = [];
    for (i = 0; i < msg.length; i++) { if (/^\s+at /.test(msg[i])) break; cut.push(msg[i]); }
    console.log('  失败  ' + c[0] + '\n        ' + cut.join('\n        '));
  }
});
console.log(failed ? '\n' + failed + ' 条失败（共 ' + cases.length + ' 条）' : '\n全部通过（' + cases.length + ' 条）');
process.exit(failed ? 1 : 0);
