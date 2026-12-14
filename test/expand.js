'use strict';
// 扩展规则测试：node test/expand.js
// 覆盖 16 名武将、武器技能参数、长时间随机操作的一致性和隐藏武将的解锁。
var assert = require('assert');
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;
var unitStats = require('../minigame/src/core/battle.js').unitStats;
var unitCells = require('../minigame/src/core/board.js').unitCells;

var cases = [];
function test(name, fn) { cases.push({ name: name, fn: fn }); }
var DUMMY = { emit: function () {} };
var REC = { emit: function () {} };

function plain(seed, mapId) {
  return new Battle(cfg, { seed: seed || 1, mapId: mapId || cfg.MAP_ORDER[0], controllers: [null, null] });
}
function noWaves(b) {
  b.boards.forEach(function (B) { B.spawnLeft = 0; B.bossLeft = 0; B.nextWaveTick = 1e9; });
  return b;
}
function consistent(B) {
  var seen = {}, i, u, cells;
  for (i = 0; i < B.cellUnit.length; i++) {
    u = B.cellUnit[i];
    if (!u) continue;
    assert.ok(B.units.indexOf(u) >= 0);
    seen[u.id] = (seen[u.id] || 0) + 1;
  }
  for (i = 0; i < B.units.length; i++) {
    u = B.units[i];
    cells = unitCells(u, B.map.cols).length;
    assert.strictEqual(seen[u.id] || 0, cells);
  }
  assert.strictEqual(Object.keys(seen).length, B.units.length);
}

test('16 名武将都能用名字字按顺序合成', function () {
  cfg.units.HERO_ORDER.forEach(function (id, idx) {
    var h = cfg.units.HEROES[id], b = noWaves(plain(100 + idx)), B = b.boards[0], free, c = -1, i;
    B.units.forEach(function (x) { B.removeUnit(x); });
    B.unlocked = {}; cfg.units.HERO_ORDER.slice(12).forEach(function (x) { B.unlocked[x] = true; });
    free = B.freeCells();
    var len = h.chars.length;
    for (i = 0; i < free.length; i++) {
      var ok = true, k;
      for (k = 1; k < len; k++) if (free.indexOf(free[i] + k) < 0 || (free[i] % 7) + k >= 7) { ok = false; break; }
      if (ok) { c = free[i]; break; }
    }
    assert.ok(c >= 0, id + ' 找不到并排的空格');
    for (i = 0; i < len; i++) B.bench[i] = { kind: 'char', ch: h.chars[i], level: 1 };
    for (i = 0; i < len; i++) assert.strictEqual(B.doPlace(REC, i, c + i), 'ok', id + ' 放不下第 ' + i + ' 个字');
    assert.strictEqual(B.cellUnit[c] && B.cellUnit[c].kind, 'hero', id + ' 没有合成');
    assert.strictEqual(B.cellUnit[c].hero, id);
  });
});

test('武器技能参数完整、类型在支持列表里', function () {
  var kinds = { knock: 1, stunOne: 1, burn: 1, stun: 1, burst: 1, spears: 1 };
  cfg.units.WEAPON_ORDER.forEach(function (wid) {
    var w = cfg.units.WEAPONS[wid], s = w.skill;
    assert.ok(w.name && w.atk > 0, wid + ' 缺名字或攻击力');
    assert.ok(s && s.every > 0, wid + ' 缺技能');
    assert.ok(kinds[s.kind], wid + ' 的技能类型不支持：' + s.kind);
    if (s.kind === 'burst') assert.ok(s.mult >= 2, wid + ' burst 倍率不对');
    if (s.kind === 'spears') assert.ok(s.count >= 2, wid + ' spears 数量不对');
    if (s.kind === 'stun' || s.kind === 'stunOne') assert.ok(s.ticks >= 10, wid + ' 眩晕时间不对');
    if (s.kind === 'stun') assert.ok(s.radius >= 1000, wid + ' 眩晕半径不对');
    if (s.kind === 'burn') assert.ok(s.ticks >= 10, wid + ' 燃烧时间不对');
    if (s.kind === 'knock') assert.ok(s.cells >= 500, wid + ' 击退距离不对');
  });
});

test('武将都带专属武器，品质提高攻击力', function () {
  cfg.units.HERO_ORDER.forEach(function (id) {
    var b = noWaves(plain(7)), B = b.boards[0], c;
    B.units.forEach(function (x) { B.removeUnit(x); });
    c = B.freeCells()[0];
    var u = B.addUnit({ kind: 'hero', hero: id, level: 1, cell: c, weapon: cfg.units.HEROES[id].weapon, weaponQuality: 'white' });
    var w = unitStats(cfg, u);
    assert.ok(w.dmg >= 1 && w.range > 0);
    u.weaponQuality = 'gold';
    assert.ok(unitStats(cfg, u).dmg >= w.dmg + 4, id + ' 的品质加成没生效');
  });
});

test('隐藏武将没解锁时不会抽到他们独有的字', function () {
  var b = noWaves(plain(5)), B = b.boards[0], i, card;
  // 只统计"只有隐藏武将才用"的字（忠、马这类和基础武将共用的字不算）
  var baseChars = {};
  cfg.units.HERO_ORDER.slice(0, 12).forEach(function (id) {
    cfg.units.HEROES[id].chars.forEach(function (ch) { baseChars[ch] = 1; });
  });
  var hiddenOnly = {};
  cfg.units.HERO_ORDER.slice(12).forEach(function (id) {
    cfg.units.HEROES[id].chars.forEach(function (ch) { if (!baseChars[ch]) hiddenOnly[ch] = id; });
  });
  for (i = 0; i < 300; i++) {
    card = B.rollCharCard();
    assert.ok(!hiddenOnly[card.ch], '没解锁却抽到了隐藏武将的字：' + card.ch);
  }
  B.unlocked.sunshangxiang = true;
  var got = false;
  for (i = 0; i < 500; i++) {
    card = B.rollCharCard();
    if (hiddenOnly[card.ch] === 'sunshangxiang') got = true;
  }
  assert.ok(got, '解锁后应当能抽到孙尚香独有的字');
});

test('连续 500 次随机合法操作后占用一致', function () {
  var b = noWaves(plain(9)), B = b.boards[0], i, r, free, c, units, pick;
  for (i = 0; i < 500; i++) {
    var op = i % 5;
    if (op === 0) {
      free = B.freeCells();
      c = free.length ? free[B.rng.int(free.length)] : -1;
      if (c >= 0) {
        B.bench[0] = B.rng.int(2) ? { kind: 'troop', type: cfg.units.TROOP_ORDER[B.rng.int(4)], level: 1 + B.rng.int(2) } : { kind: 'char', ch: cfg.units.CHARS[B.rng.int(cfg.units.CHARS.length)], level: 1 };
        r = B.doPlace(REC, 0, c);
      }
    } else if (op === 1) {
      units = B.units.slice();
      if (units.length) {
        pick = units[B.rng.int(units.length)];
        free = B.freeCells();
        if (free.length) B.doMove(REC, pick.cell, free[B.rng.int(free.length)]);
      }
    } else if (op === 2) {
      units = B.units.slice();
      if (units.length) B.doBack(REC, units[B.rng.int(units.length)].cell, B.rng.int(B.bench.length));
    } else if (op === 3) {
      B.gold += 30;
      B.doSummon(REC);
    } else {
      units = B.units.slice();
      if (units.length) B.doSell(REC, units[B.rng.int(units.length)].cell);
    }
    consistent(B);
  }
  // 500 次随机操作里难免把单位卖光，这里只要求占用表始终一致
  assert.ok(true);
});

test('每个武将的武器技能都能在战斗中触发', function () {
  cfg.units.HERO_ORDER.forEach(function (id) {
    var b = noWaves(plain(11)), B = b.boards[0], c;
    B.units.forEach(function (x) { B.removeUnit(x); });
    c = B.freeCells()[0];
    var u = B.addUnit({ kind: 'hero', hero: id, level: 1, cell: c, weapon: cfg.units.HEROES[id].weapon, weaponQuality: 'white' });
    b.spawnEnemy(B, b.rollEnemy(B, false));
    var e = B.enemies[0];
    var cx = (c % 7) * 1000 + 500, cy = Math.floor(c / 7) * 1000 + 500;
    e.x = cx; e.y = cy - 700;
    e.hp = 9999; e.maxHp = 9999; e.dist = 500;
    var fired = 0, orig = b.emit;
    b.emit = function (ev) { if (ev.t === 'skill') fired++; orig.call(b, ev); };
    for (var k = 0; k < 400 && !fired; k++) { u.cd = 0; b.unitAct(B, u); }
    b.emit = orig;
    assert.ok(fired > 0, id + ' 的技能一次都没触发');
  });
});

test('波次越高，敌人整体血量越高', function () {
  var b = plain(13), B = b.boards[0], hp = [], i;
  for (var w = 1; w <= 10; w++) {
    B.wave = w;
    hp.push(b.rollEnemy(B, false).hp);
  }
  // 单波可能因为等级抖动略低，但整体必须明显增长
  assert.ok(hp[9] > hp[0] * 2, '第 10 波血量应当远高于第 1 波：' + hp.join(','));
  for (i = 1; i < hp.length; i++) assert.ok(hp[i] > 0, '血量必须为正');
});

var failed = 0;
cases.forEach(function (c) {
  try { c.fn(); console.log('  通过  ' + c.name); }
  catch (e) { failed++; console.log('  失败  ' + c.name + '\n        ' + (e && e.message)); }
});
console.log(failed ? '\n扩展规则测试：' + failed + ' 条失败' : '\n扩展规则全部通过');
process.exit(failed ? 1 : 0);
