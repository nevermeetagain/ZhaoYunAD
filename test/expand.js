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
    B.units.slice().forEach(function (x) { B.removeUnit(x); });
    B.unlocked = {}; cfg.units.HERO_ORDER.forEach(function (x) { B.unlocked[x] = true; });
    free = B.freeCells();
    var len = h.chars.length, cols = B.map.cols;
    for (i = 0; i < free.length; i++) {
      var ok = true, k;
      for (k = 1; k < len; k++) if (free.indexOf(free[i] + k) < 0 || (free[i] % cols) + k >= cols) { ok = false; break; }
      if (ok) { c = free[i]; break; }
    }
    assert.ok(c >= 0, id + ' 找不到并排的空格');
    for (i = 0; i < len; i++) B.bench[i] = { kind: 'char', ch: h.chars[i], level: 1 };
    for (i = 0; i < len; i++) assert.strictEqual(B.doPlace(REC, i, c + i), 'ok', id + ' 放不下第 ' + i + ' 个字');
    assert.strictEqual(B.cellUnit[c] && B.cellUnit[c].kind, 'hero', id + ' 没有合成');
    assert.strictEqual(B.cellUnit[c].hero, id);
  });
});

test('武器技能参数完整：42 件（原版 41 + 弩车），每件要么有技能（写清触发条件）要么有被动', function () {
  // 2026-12-26 v3（用户第 3 条裁决）：武器表对齐原版武器库 41 件。武器技能分两种——每 N 次（every）和按条件触发
  // （chance 每次普攻几率 / firstHit 首击 / onKill 击杀 / moonmark 每次命中）；没有技能的武器必须有被动。原版没点开的要标"工作默认"。
  // 2026-12-27 弩兵新装备「弩车」是形态切换装备（nuKind:'heavy'，无主动技能也无被动），按用户裁决单独放行。
  var count = 0, proc = 0, passive = 0, equip = 0;
  cfg.units.WEAPON_ORDER.forEach(function (wid) {
    var w = cfg.units.WEAPONS[wid], s = w.skill, p = w.passive;
    assert.ok(w.name && w.atk > 0 && w.cls && w.look, wid + ' 缺名字/攻击力/类别/外观');
    assert.ok(w.desc && w.desc.length > 0, wid + ' 缺描述');
    if (w.src === 'wd') assert.ok(/工作默认/.test(w.desc), wid + ' 工作默认武器要在描述里标明，不冒充原版');
    if (wid === 'nuche') { assert.strictEqual(w.nuKind, 'heavy'); assert.strictEqual(w.cls, 'nu'); assert.ok(!s, '弩车没有额外主动技能'); equip++; return; }
    if (s && s.every) { assert.ok(s.every >= 4 && s.kind, wid + ' every 技能参数不对'); count++; }
    else if (s) { assert.ok(s.chance || s.firstHit || s.onKill || s.kind === 'moonmark', wid + ' 按条件触发的技能要写清触发条件：' + s.kind); proc++; }
    else { assert.ok(p && p.kind, wid + ' 没有技能的武器必须有被动效果'); passive++; }
    if (s && s.chance) assert.ok(s.chance > 0 && s.chance <= 100, wid + ' 触发几率不对');
  });
  assert.strictEqual(cfg.units.WEAPON_ORDER.length, 42, '原版 41 件 + 弩车 1 件');
  assert.strictEqual(count + proc + passive + equip, 42);
  // 已作废的自拟武器不再存在，旧存档里的会被迁移
  ['zhanghe_q', 'guanping_q', 'guanxing_q', 'qili'].forEach(function (wid) { assert.strictEqual(cfg.units.WEAPONS[wid], undefined, wid + ' 原版没有这件武器，应已作废'); });
  ['changqiang', 'tieqiang', 'qixingJ', 'juque', 'longquan', 'changjian', 'tiejian', 'tiedao'].forEach(function (wid) {
    assert.ok(cfg.units.WEAPONS[wid] && cfg.units.LEGACY_WEAPONS[wid] === undefined, wid + ' 应已补进武器表');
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

test('新设计 16 将全部默认解锁，所有武将的字都在抽字池里', function () {
  var b = noWaves(plain(5)), B = b.boards[0], i, card, seen = {};
  cfg.units.HERO_ORDER.forEach(function (id) {
    assert.ok(!cfg.units.HEROES[id].hidden, id + ' 新设计不再有隐藏武将，应默认可合成');
    cfg.units.HEROES[id].chars.forEach(function (ch) {
      assert.ok(cfg.units.CHARS.indexOf(ch) >= 0, id + ' 的字应进入抽字池：' + ch);
      seen[ch] = 1;
    });
  });
  var got = {};
  for (i = 0; i < 2000; i++) {
    card = B.rollCharCard();
    assert.ok(card && card.ch, '抽字卡不能为空');
    got[card.ch] = 1;
  }
  Object.keys(seen).forEach(function (ch) {
    assert.ok(got[ch], '2000 次抽字里应能抽到武将字：' + ch);
  });
});

test('连续 500 次随机合法操作后占用一致', function () {
  var b = noWaves(plain(9)), B = b.boards[0], i, r, free, c, units, pick;
  for (i = 0; i < 500; i++) {
    var op = i % 5;
    if (op === 0) {
      free = B.freeCells();
      c = free.length ? free[B.rng.int(free.length)] : -1;
      if (c >= 0) {
        B.bench[0] = B.rng.int(2) ? { kind: 'troop', type: cfg.units.TROOP_ORDER[B.rng.int(cfg.units.TROOP_ORDER.length)], level: 1 + B.rng.int(2) } : { kind: 'char', ch: cfg.units.CHARS[B.rng.int(cfg.units.CHARS.length)], level: 1 };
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

test('2026-12-29 D1：20 名武将人人有主动技能，都能在战斗中触发', function () {
  var withSkill = 0;
  cfg.units.HERO_ORDER.forEach(function (id) {
    var hs = cfg.units.HERO_SKILLS[id];
    assert.ok(hs && hs.kind && hs.every > 0, id + ' 应有主动技能（77 号 v3：人人有技能）');
    withSkill++;
    var b = noWaves(plain(11)), B = b.boards[0], c;
    B.units.forEach(function (x) { B.removeUnit(x); });
    c = B.freeCells()[0];
    var u = B.addUnit({ kind: 'hero', hero: id, level: 1, cell: c, weapon: cfg.units.HEROES[id].weapon, weaponQuality: 'white' });
    b.spawnEnemy(B, b.rollEnemy(B, false));
    var e = B.enemies[0];
    var cx = (c % 8) * 1000 + 500, cy = Math.floor(c / 8) * 1000 + 500;
    e.x = cx; e.y = cy - 700;
    e.hp = 9999; e.maxHp = 9999; e.dist = 500;
    var fired = 0, orig = b.emit;
    b.emit = function (ev) { if (ev.t === 'skill' && !ev.wp) fired++; orig.call(b, ev); };
    // v0.6.23 方案 A：攻击命中与技能触发延迟到命中帧，每轮出手后把到期命中结算掉
    for (var k = 0; k < 400 && !fired; k++) {
      b.tick++; u.cd = 0; b.unitAct(B, u);
      for (var q = 0; q < 40 && !fired; q++) { b.tick++; b.runImpacts(B); }
    }
    b.emit = orig;
    assert.ok(fired > 0, id + ' 的主动技能一次都没触发');
  });
  assert.strictEqual(withSkill, 20, '20 名武将都有主动技能');
});

test('波次越高，敌人整体血量越高', function () {
  var b = plain(13), B = b.boards[0], hp = [], i;
  // 2026-12-31 v0.6.76 起前段放缓（每波 +4%、每 6 波才升 1 级），第 10 波相对第 1 波约 2 倍，
  // 到第 16 波后段陡增（每波 +40%）才拉出大差距，所以改看第 20 波。
  for (var w = 1; w <= 20; w++) {
    B.wave = w;
    hp.push(b.rollEnemy(B, false).hp);
  }
  // 单波可能因为等级抖动略低，但整体必须明显增长
  assert.ok(hp[9] >= hp[0], '第 10 波血量不应低于第 1 波：' + hp.join(','));
  assert.ok(hp[19] > hp[0] * 3, '第 20 波血量应当远高于第 1 波：' + hp.join(','));
  for (i = 1; i < hp.length; i++) assert.ok(hp[i] > 0, '血量必须为正');
});

var failed = 0;
cases.forEach(function (c) {
  try { c.fn(); console.log('  通过  ' + c.name); }
  catch (e) { failed++; console.log('  失败  ' + c.name + '\n        ' + (e && e.message)); }
});
console.log(failed ? '\n扩展规则测试：' + failed + ' 条失败' : '\n扩展规则全部通过');
process.exit(failed ? 1 : 0);
