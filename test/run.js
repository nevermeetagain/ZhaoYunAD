'use strict';
// 规则与确定性测试。运行：node test/run.js（或 npm test）
// 任何一条失败都说明"同一局在两台设备上可能算出不同结果"或者"规则被人改坏了"。
var assert = require('assert');
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;
var runReplay = require('../minigame/src/core/replay.js').runReplay;

var cases = [];
function test(name, fn) { cases.push([name, fn]); }
function plain(seed, mapId) { return new Battle(cfg, { seed: seed || 1, mapId: mapId || 'changban', controllers: [null, null] }); }
function ais(seed, mapId) { return new Battle(cfg, { seed: seed || 1, mapId: mapId || 'changban', controllers: [{ difficulty: 'normal' }, { difficulty: 'normal' }] }); }
function finish(b) { while (!b.ended && b.tick < 30000) b.step(); return b; }
function traceOf(b) { var t = []; while (!b.ended && b.tick < 30000) { b.step(); if (b.tick % 50 === 0) t.push(b.checksum()); } return t; }

// ---------- 配置自检：数值写错时游戏不会报错，只会悄悄不对劲，所以在这里拦住 ----------
test('配置自检', function () {
  var eco = cfg.eco, U = cfg.units;
  assert.ok(cfg.MAP_ORDER.length >= 1);
  cfg.MAP_ORDER.forEach(function (id) {
    var m = cfg.MAPS[id];
    assert.strictEqual(m.pathCells.length, m.cols * m.rows, id + ' 路径格子数不对');
    assert.strictEqual(m.start.length, 6, id + ' 开局应有 6 个格子');
    m.start.forEach(function (c) { assert.strictEqual(m.pathCells[c], false, id + ' 开局格子不能在路线上'); });
    assert.ok(m.paths.length >= 1, id + ' 至少有一条路线');
    m.paths.forEach(function (pts) {
      for (var i = 0; i < pts.length; i++) {
        assert.ok(Array.isArray(pts[i]) && pts[i].length === 2 && pts[i][0] === (pts[i][0] | 0) && pts[i][1] === (pts[i][1] | 0), id + ' 路线坐标必须是整数');
        if (i > 0) assert.ok((pts[i][0] === pts[i - 1][0]) !== (pts[i][1] === pts[i - 1][1]), id + ' 路线只能横平竖直');
      }
      assert.ok(pts[pts.length - 1][1] >= m.rows * 1000, id + ' 路线终点应在棋盘下沿');
    });
  });
  assert.strictEqual(U.TROOP_ORDER.length, Object.keys(U.TROOPS).length);
  U.TROOP_ORDER.forEach(function (k) {
    var t = U.TROOPS[k];
    assert.strictEqual(t.levels.length, eco.maxLevel, k + ' 等级数不对');
    t.levels.forEach(function (lv) { assert.ok(lv.dmg > 0 && lv.cd > 0 && lv.range > 0, k + ' 数值必须为正'); });
    assert.ok(t.attack === 'single' || t.attack === 'pierce' || t.attack === 'splash', k + ' 攻击方式未知');
  });
  U.HERO_ORDER.forEach(function (k) {
    var h = U.HEROES[k], sk = h.skill;
    assert.ok(h.name.length >= 2, k + ' 名字至少两个字');
    assert.ok(U.TROOPS[h.troop], k + ' 兵种不存在');
    assert.ok(h.dmg > 0 && h.cd > 0 && h.range > 0);
    assert.ok(['aoe', 'stun', 'line', 'gold', 'passive'].indexOf(sk.kind) >= 0, k + ' 技能类型未知');
    if (sk.kind !== 'passive') assert.ok(sk.every > 0, k + ' 技能冷却必须为正');
  });
  ['troop', 'shovel', 'char'].forEach(function (k) { assert.ok(eco.itemWeights[k] > 0, '备选权重 ' + k + ' 必须为正'); });
  assert.ok(eco.traySize >= 2 && eco.handSize >= 1 && eco.adouHp >= 1 && eco.startGold >= cfg.eco.summonBaseCost, '经济参数不合理');
  Object.keys(eco.ai).forEach(function (k) { assert.ok(eco.ai[k].interval > cfg.eco.inputDelayTicks && eco.ai[k].maxCmds >= 1, 'AI 参数不合理：' + k); });
  var W = cfg.enemies.WAVES;
  assert.ok(W.count >= 1 && W.unlock.qi <= W.count && W.unlock.dun <= W.count && W.eliteEvery >= 1);
  cfg.enemies.ENEMY_ORDER.forEach(function (k) { var e = cfg.enemies.ENEMIES[k]; assert.ok(e.hp > 0 && e.speed > 0 && e.adouDamage > 0); });
});

// ---------- 确定性：同一个种子，两次模拟每一帧都一样；回放也一样 ----------
test('同种子逐帧一致', function () {
  cfg.MAP_ORDER.forEach(function (id) {
    var a = traceOf(ais(77, id)), b = traceOf(ais(77, id));
    assert.strictEqual(a.length, b.length);
    assert.deepStrictEqual(a, b, id + ' 两次模拟出现分歧');
    assert.ok(a.length > 20, id + ' 对局太短');
  });
});

test('不同种子局面不同', function () {
  var a = traceOf(ais(1)), b = traceOf(ais(2));
  assert.notDeepStrictEqual(a, b);
});

test('回放与原局一致', function () {
  var b = finish(ais(9, 'chibi')), replay = b.getReplay(), t = [];
  var again = runReplay(replay, function (x) { if (x.tick % 50 === 0) t.push(x.checksum()); });
  var orig = [];
  runReplay(replay, function (x) { if (x.tick % 50 === 0) orig.push(x.checksum()); });
  assert.strictEqual(replay.cmds.length, 0, '两个 AI 对打时没有真人命令，全靠 AI 自己重算');
  assert.deepStrictEqual(t, orig);
  assert.deepStrictEqual(again.result, b.result);
  assert.strictEqual(again.checksum(), b.checksum());
});

test('真人下达的命令也能回放', function () {
  var b = plain(5), sent = [];
  b.addCommand(1, { t: 'summon' });
  while (!b.ended && b.tick < 30000) {
    b.step();
    if (b.tick === 100) { b.addCommand(1, { t: 'place', src: 0, h: 0, c: 6 }); sent.push(b.tick); }
    if (b.tick === 160) b.addCommand(1, { t: 'place', src: 0, h: 1, c: 8 });
  }
  assert.ok(b.ended && b.log.length === 3, '应有 3 条真人命令');
  var again = runReplay(b.getReplay());
  assert.deepStrictEqual(again.result, b.result);
  assert.strictEqual(again.checksum(), b.checksum());
  assert.ok(sent.length === 1);
});

test('三张地图都能打完', function () {
  cfg.MAP_ORDER.forEach(function (id) {
    var b = finish(ais(3, id));
    assert.ok(b.ended, id + ' 没有结束');
    assert.ok(b.result.tick < 12000, id + ' 对局过长');
  });
});

// ---------- 规则 ----------
test('命令隔两帧才生效', function () {
  var b = plain(1), B = b.boards[1], eco = cfg.eco;
  assert.strictEqual(B.gold, eco.startGold);
  b.addCommand(1, { t: 'summon' });
  b.step();
  assert.strictEqual(B.gold, eco.startGold, '第一帧不应生效');
  b.step();
  assert.strictEqual(B.gold, eco.startGold - eco.summonBaseCost, '第二帧应生效');
  assert.strictEqual(B.hand.filter(function (x) { return x; }).length, eco.handSize);
});

test('征兵越来越贵，馒头不够就失败', function () {
  var b = plain(1), B = b.boards[1], eco = cfg.eco;
  assert.strictEqual(B.doSummon(b), 'ok');
  assert.strictEqual(B.summonCost(), eco.summonBaseCost + eco.summonStepCost);
  B.gold = 0;
  assert.strictEqual(B.doSummon(b), 'gold');
  assert.strictEqual(B.summons, 1);
});

test('名字字进字库，不进备选栏', function () {
  var b = plain(2), B = b.boards[1], seen = 0;
  for (var i = 0; i < 60 && !seen; i++) {
    B.gold = 999;
    B.doSummon(b);
    B.hand.forEach(function (it) { assert.ok(!it || it.kind !== 'char', '备选栏里不应出现名字字'); });
    seen = B.tray.filter(function (x) { return x; }).length;
  }
  assert.ok(seen > 0, '征兵 60 次应当抽到名字字');
});

test('合成：同兵种同等级升一级，满级不再合', function () {
  var b = plain(1), B = b.boards[1];
  B.hand[0] = { kind: 'troop', type: 'dao', code: 1 };
  B.hand[1] = { kind: 'troop', type: 'dao', code: 1 };
  B.hand[2] = { kind: 'troop', type: 'gong', code: 4 };
  assert.strictEqual(B.doPlace(b, 0, 0, 6), 'ok');
  assert.strictEqual(B.doPlace(b, 0, 2, 6), 'cell');             // 不同兵种不能合
  assert.strictEqual(B.doPlace(b, 0, 1, 6), 'ok');               // 拖到同兵种 1 级上
  assert.strictEqual(B.cellUnit[6].level, 2);
  B.cellUnit[8] = null;
  B.addUnit({ kind: 'troop', type: 'dao', level: 2, cell: 8 });
  assert.strictEqual(B.doMove(b, 8, 6), 'ok');
  assert.strictEqual(B.cellUnit[6].level, 3);
  assert.strictEqual(B.cellUnit[8], null);
  B.addUnit({ kind: 'troop', type: 'dao', level: cfg.eco.maxLevel, cell: 8 });
  B.cellUnit[6].level = cfg.eco.maxLevel;
  assert.strictEqual(B.doMove(b, 8, 6), 'ok');                   // 满级对满级：换位而不是合成
  assert.strictEqual(B.cellUnit[6].level, cfg.eco.maxLevel);
  assert.ok(B.cellUnit[8]);
});

test('拖到不同单位上会换位', function () {
  var b = plain(1), B = b.boards[1];
  B.hand[0] = { kind: 'troop', type: 'dao', code: 1 };
  B.hand[1] = { kind: 'troop', type: 'gong', code: 4 };
  B.doPlace(b, 0, 0, 6);
  B.doPlace(b, 0, 1, 8);
  assert.strictEqual(B.doMove(b, 6, 8), 'ok');
  assert.strictEqual(B.cellUnit[8].type, 'dao');
  assert.strictEqual(B.cellUnit[6].type, 'gong');
  assert.strictEqual(B.doMove(b, 6, 7), 'cell');                 // 路线上不能放
});

test('铲子只能开锁定的格子', function () {
  var b = plain(1), B = b.boards[1];
  B.hand[0] = { kind: 'shovel', code: 9 };
  assert.strictEqual(B.doPlace(b, 0, 0, 6), 'cell');
  var locked = -1;
  for (var i = 0; i < B.cells.length; i++) if (B.cells[i] === 0) { locked = i; break; }
  assert.strictEqual(B.doPlace(b, 0, 0, locked), 'ok');
  assert.strictEqual(B.cells[locked], 1);
});

test('拼字：后一个字在前一个字右边或下边才召唤武将', function () {
  var b = plain(1), B = b.boards[1], cols = B.map.cols;
  // 0=(0,0) 1=(1,0) 5=(0,1) 6=(1,1) 10=(0,2) 15=(0,3)
  [0, 1, 5, 10, 15].forEach(function (c) { B.cells[c] = 1; });
  // 倒着摆（羽在左，关在右）：不召唤
  B.addUnit({ kind: 'char', hero: 'guanyu', charIdx: 1, cell: 0 });
  B.addUnit({ kind: 'char', hero: 'guanyu', charIdx: 0, cell: 1 });
  assert.strictEqual(B.tryFormHero(b), false);
  assert.strictEqual(B.units.length, 2);
  // 交换之后变成"关"左"羽"右：召唤，武将落在第一个字的位置
  assert.strictEqual(B.doMove(b, 0, 1), 'ok');
  assert.strictEqual(B.cellUnit[0].kind, 'hero');
  assert.strictEqual(B.cellUnit[0].hero, 'guanyu');
  assert.strictEqual(B.cellUnit[1], null);
  // 隔了一格不算
  B.addUnit({ kind: 'char', hero: 'zhangfei', charIdx: 0, cell: 5 });
  B.addUnit({ kind: 'char', hero: 'zhangfei', charIdx: 1, cell: 15 });
  assert.strictEqual(B.tryFormHero(b), false);
  // 把"飞"挪到"张"正下方：召唤
  assert.strictEqual(B.doMove(b, 15, 10), 'ok');
  assert.strictEqual(B.cellUnit[5].kind, 'hero');
  assert.strictEqual(B.cellUnit[5].hero, 'zhangfei');
});

test('阿斗先倒的一方输', function () {
  var b = plain(1);
  b.boards[1].adouHp = 2;
  var b2 = finish(b);
  assert.ok(b2.ended && b2.result.reason === 'adou' && b2.result.winner === 0);
  var c = plain(1);
  c.boards[0].adouHp = 1;
  c.boards[1].adouHp = 1;
  var c2 = finish(c);
  assert.ok(c2.ended && c2.result.winner === -1, '同一帧双方倒下应是平局');
});

test('双方面对同样的敌人', function () {
  var b = plain(4);
  for (var i = 0; i < 700; i++) b.step();
  var a = b.boards[0].enemies, d = b.boards[1].enemies;
  assert.strictEqual(a.length, d.length);
  for (var k = 0; k < a.length; k++) {
    assert.strictEqual(a[k].type, d[k].type);
    assert.strictEqual(a[k].hp, d[k].hp);
    assert.strictEqual(a[k].x, d[k].x);
    assert.strictEqual(a[k].y, d[k].y);
  }
});

test('对局结束后不再接受命令', function () {
  var b = plain(1);
  b.boards[0].adouHp = 1;
  finish(b);
  assert.strictEqual(b.addCommand(1, { t: 'summon' }), false);
});

test('命一样多时进入加时赛，比谁清怪快，几乎不会再平局', function () {
  var W = cfg.enemies.WAVES, went = [], byRace = 0, stillTie = 0, s;
  assert.ok(W.overtimeWaves >= 1, '应当配置加时波次');
  for (s = 1; s <= 24; s++) {
    var b = ais(s, 'changban'), sawOvertime = false, orig = b.emit;
    b.emit = function (ev) { if (ev.t === 'overtime') sawOvertime = true; orig.call(b, ev); };
    while (!b.ended && b.tick < 30000) b.step();
    assert.ok(b.ended, '第 ' + s + ' 局没有结束');
    assert.ok(b.result.tick < 12000, '第 ' + s + ' 局过长');
    assert.ok(typeof b.result.wave === 'number', '结果里应记录打到第几波');
    if (b.phase === 2) {
      went.push(s);
      assert.ok(sawOvertime, '进入加时赛时应发出通知');
      assert.ok(b.result.reason === 'adou' || b.result.reason === 'race', '加时赛只能以失守或比出清怪快慢结束，实际 ' + b.result.reason);
      if (b.result.reason === 'race') {
        byRace++;
        if (b.result.winner === -1) stillTie++;
        else {
          // 赢的一方先清完了最后一波（或者对手那一波根本没清完）
          var fw = b.result.wave, cw = b.boards[b.result.winner].clearTick[fw], cl = b.boards[1 - b.result.winner].clearTick[fw];
          assert.ok(cw !== undefined && (cl === undefined || cw < cl), '赢的一方应当先清完最后一波');
        }
      }
    } else if (b.result.reason === 'clear') {
      assert.notStrictEqual(b.result.winner, -1, '常规波打完且命不同，不该是平局');
    }
  }
  assert.ok(went.length >= 1, '24 局里应当有进入加时赛的对局（否则这条规则没被测到）');
  assert.strictEqual(stillTie, 0, '加时赛后仍有平局：' + stillTie + '/' + went.length);
  assert.ok(byRace >= 1, '应当有靠"比清怪速度"分出胜负的对局');
  console.log('        （24 局中 ' + went.length + ' 局进入加时，其中 ' + byRace + ' 局比出了清怪快慢，加时后平局 ' + stillTie + ' 局）');
});

test('加时赛最后一波同帧清完，对局也必须结束', function () {
  // 回归测试。曾经的问题：双方同一帧清完最后一波，规则停在"这一波打平"，不再检查出怪表是否走完，对局永远不结束。
  // 模拟 400 局里出现过 1 次（种子 12043，赤壁）。
  var b = plain(12043, 'chibi'), W = cfg.enemies.WAVES, i;
  b.phase = 2;
  b.boards.forEach(function (B) {
    B.enemies.length = 0;
    B.spawnPtr = b.schedule.length;                          // 出怪表已经全部出完
    B.wave = b.schedule[b.schedule.length - 1].wave;
  });
  for (i = 0; i < 5 && !b.ended; i++) b.step();
  assert.ok(b.ended, '同帧清完最后一波后对局没有结束');
  assert.strictEqual(b.result.reason, 'race');
  // 中间某一波同帧清完：不应该结束，记下"这一波打平"，等下一波
  var c = plain(1, 'chibi');
  c.phase = 2;
  c.boards.forEach(function (B) { B.wave = W.count + 1; B.enemies.length = 0; B.spawnPtr = c.schedule.length; });
  c.step();
  assert.ok(!c.ended, '中间一波同帧清完不该结束');
  assert.strictEqual(c.raceWave, W.count + 1);
  // 自然打出来的那一局（种子 12043）现在也要能结束
  var real = ais(12043, 'chibi');
  finish(real);
  assert.ok(real.ended && real.result.tick < 12000, '种子 12043 这局应当能结束');
});

test('加时赛的波次编号从 13 开始，且双方出怪表相同', function () {
  var b = ais(1, 'julu'), W = cfg.enemies.WAVES, waves = {}, i, maxWave = 0;
  for (i = 0; i < b.schedule.length; i++) { waves[b.schedule[i].wave] = true; if (b.schedule[i].wave > maxWave) maxWave = b.schedule[i].wave; }
  assert.strictEqual(maxWave, W.count + W.overtimeWaves, '出怪表应当正好包含常规波和加时波');
  for (i = 1; i <= maxWave; i++) assert.ok(waves[i], '第 ' + i + ' 波没有敌人');
});

// ---------- 公平性：两个棋盘拿到的随机流必须对称 ----------
// 背景：同样难度的两个电脑对打，曾经出现某一侧胜率 56% 的情况。把两路随机流对调，偏差正好反过来——
// 也就是说偏差来自"谁拿了哪一路随机数"。现在的做法是每局随机决定分配，所以这里盯住两件事：
// 两边的随机流必须不同，且 1 号流大约一半的对局给上方。
var ck = require('../minigame/src/core/checksum.js');
var Rng = require('../minigame/src/core/rng.js').Rng;
function mix(seed, a, b) { return ck.fnvInt(ck.fnvInt(ck.fnvInt(ck.FNV_OFFSET, seed), a), b); }

test('两路随机流的分配对两个棋盘是对称的', function () {
  var N = 600, lane0 = 0, s, b;
  for (s = 1; s <= N; s++) {
    b = plain(s);
    assert.notStrictEqual(b.boards[0].rng.s, b.boards[1].rng.s, '第 ' + s + ' 局：两个棋盘拿到了同一股随机流');
    assert.notStrictEqual(b.boards[0].aiRng.s, b.boards[1].aiRng.s, '第 ' + s + ' 局：两个电脑拿到了同一股随机流');
    if (b.boards[0].rng.s === mix(s, 1, 1)) lane0++;
  }
  assert.ok(lane0 > N * 0.35 && lane0 < N * 0.65, '1 号随机流应当大约一半的对局分给上方，实际 ' + lane0 + '/' + N);
});

test('随机数分布均匀，取值不越界', function () {
  var seeds = 4000, sum = 0, buckets = [0, 0, 0, 0], n = 0, s, r, i, v;
  for (s = 1; s <= seeds; s++) {
    r = new Rng(mix(s, 1, 1));
    for (i = 0; i < 25; i++) {
      v = r.int(100);
      assert.ok(v === (v | 0) && v >= 0 && v < 100, 'int(100) 越界：' + v);
      sum += v;
      buckets[r.int(4)]++;
      n++;
    }
  }
  var mean = sum / n;
  assert.ok(mean > 48.5 && mean < 51.5, 'int(100) 的平均值应当接近 49.5，实际 ' + mean.toFixed(2));
  buckets.forEach(function (c, k) { var pct = c / n * 100; assert.ok(pct > 23 && pct < 27, 'int(4) 取到 ' + k + ' 的比例应当接近 25%，实际 ' + pct.toFixed(1) + '%'); });
});

// ---------- 运行 ----------
var failed = 0;
cases.forEach(function (c) {
  try {
    c[1]();
    console.log('  通过  ' + c[0]);
  } catch (e) {
    failed++;
    console.log('  失败  ' + c[0] + '\n        ' + String(e.message || e).split('\n').join('\n        '));
  }
});
console.log(failed ? '\n' + failed + ' 条失败（共 ' + cases.length + ' 条）' : '\n全部通过（' + cases.length + ' 条）');
process.exit(failed ? 1 : 0);
