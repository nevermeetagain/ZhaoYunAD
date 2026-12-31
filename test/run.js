'use strict';
// 规则与确定性测试。运行：node test/run.js（或 npm test）
// 每条测试在单独的进程里跑，一条最多 120 秒：超时就报"超时"而不是让 npm test 永远卡着。
var cp = require('child_process');
var assert = require('assert');
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;
var battleMod = require('../minigame/src/core/battle.js');
var unitStats = battleMod.unitStats, unitDef = battleMod.unitDef, calcTalents = battleMod.calcTalents;
var unitCells = require('../minigame/src/core/board.js').unitCells;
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
// v0.6.23 方案 A：只推进逻辑帧并结算到期命中，不移动敌人/不扣冷却，供单测验证延迟结算时序
function resolve(b, ticks, B) {
  var i;
  B = B || b.boards[0];
  for (i = 0; i < (ticks || 100); i++) { b.tick++; b.runImpacts(B); }
  return b;
}
function noWaves(b) {
  b.boards.forEach(function (B) { B.spawnLeft = 0; B.bossLeft = 0; B.nextWaveTick = 1e9; });
  return b;
}
// 每个单位在 units 里出现一次；武将宽牌占几格就在 cellUnit 里出现几次
function consistent(B) {
  var seen = {}, i, u, cells, k;
  for (i = 0; i < B.cellUnit.length; i++) {
    u = B.cellUnit[i];
    if (!u) continue;
    assert.ok(B.units.indexOf(u) >= 0, '格子 ' + i + ' 上的单位不在单位表里');
    seen[u.id] = (seen[u.id] || 0) + 1;
  }
  for (i = 0; i < B.units.length; i++) {
    u = B.units[i];
    cells = unitCells(u, B.map.cols).length;
    assert.strictEqual(seen[u.id] || 0, cells, '单位 ' + u.id + ' 占的格子数和宽牌不符');
  }
  assert.strictEqual(Object.keys(seen).length, B.units.length, '格子上的单位数和单位表对不上');
}
function freeCells(B) { return B.freeCells(); }
// 清空棋盘上的初始单位：不能在 forEach 里边遍历边删（会被 splice 跳过一半）
function clearUnits(B) { while (B.units.length) B.removeUnit(B.units[0]); }
// 找一对横着相邻的空格（左边那个）
function pairCell(B) {
  var free = freeCells(B), i;
  var cols = B.map.cols;
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free[i] % cols < cols - 1) return free[i];
  return -1;
}
function troop(type, level) { return { kind: 'troop', type: type, level: level || 1 }; }
function char(ch, level) { return { kind: 'char', ch: ch, level: level || 1 }; }
// 用真实拼将流程在横排相邻格摆出指定武将，并设成指定等级（测试用）
function placedHero(B, id, c, level) {
  var def = cfg.units.HEROES[id], k;
  for (k = 0; k < def.chars.length; k++) {
    B.bench[k] = char(def.chars[k], 1);
    assert.strictEqual(B.doPlace(REC, k, c + k), 'ok');
  }
  if (level) B.cellUnit[c].level = level;
  return B.cellUnit[c];
}
var DUMMY = { emit: function () {} };
var events = [];
var REC = { emit: function (ev) { events.push(ev); } };

// ---------- 配置 ----------
test('配置自检：19 名武将、武器、兵种、地图完整', function () {
  assert.strictEqual(cfg.units.HERO_ORDER.length, 20, '应当是 20 名武将（D1 A：马忠保留 + 张翼回归基础 12）');
  var ids = {}, i, id, h, w;
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
    id = cfg.units.HERO_ORDER[i];
    h = cfg.units.HEROES[id];
    assert.ok(h.name && h.chars.length >= 2, id + ' 名字/字不全');
    w = cfg.units.WEAPONS[h.weapon];
    assert.ok(w, id + ' 没有武器定义');
    // 2026-12-26 v3：武器可以只有被动（大戟射程、点钢枪攻速、神臂弓/角弓连击、长弓射程），不再强制 every 技能
    assert.ok(w.skill || w.passive, id + ' 的武器既没有技能也没有被动');
    assert.ok(h.range > 0 && h.cd > 0 && (h.attack === 'single' || h.attack === 'line' || h.attack === 'ring' || h.attack === 'area'), id + ' 攻击参数不合法');
    assert.ok(!ids[h.name], '武将重名：' + h.name);
    ids[h.name] = 1;
  }
  // 2026-12-21 用户第 2 条：恢复骑兵种，六兵种并存。
  ['dao', 'gong', 'qiang', 'chui', 'mao', 'qi'].forEach(function (t) { assert.ok(cfg.units.TROOPS[t], '缺少兵种 ' + t); });
  assert.strictEqual(cfg.units.TROOPS.qi.char, '骑', '骑字牌应存在');
  // 2026-12-26 用户裁决：骑兵攻击范围按原版 1.5 格，比刀兵大、比枪兵小（WD-133）
  assert.strictEqual(cfg.units.TROOPS.qi.range, 1500, '骑兵射程应为原版 1.5 格（1500 毫格）');
  assert.ok(cfg.units.TROOPS.qi.range > cfg.units.TROOPS.dao.range && cfg.units.TROOPS.qi.range < cfg.units.TROOPS.qiang.range,
    '骑兵射程应在刀兵（1 格）与枪兵（2 格）之间');
  assert.strictEqual(cfg.units.troopAcceptsWeapon('qi', 'dao'), false, '骑兵不应开放武器装备');
  // 2026-12-27 新增第 7 兵种「弩」（80 号设计，用户裁决）
  assert.deepStrictEqual(cfg.units.TROOP_ORDER, ['dao', 'gong', 'qiang', 'chui', 'mao', 'qi', 'nu']);
  cfg.MAP_ORDER.forEach(function (m) {
    var map = cfg.MAPS[m];
    assert.strictEqual(map.cols, 8, m + ' 应当是 8 列');
    assert.strictEqual(map.rows, 10, m + ' 应当是 10 行');
    assert.strictEqual(map.cells.length, 80, m + ' 格子数不对');
    assert.strictEqual(map.start[0].length, 6, m + ' 我方开局应当 6 个白格');
    assert.strictEqual(map.start[1].length, 6, m + ' 对手开局应当 6 个白格');
    assert.strictEqual(map.paths.length, 2, m + ' 应当有两条敌人路线');
  });
});

// 8×10 内嵌路径（2026-12-19 第二轮）：原版路径在棋盘内、1 格宽、由路径格(4)组成
// 2026-12-19 需求第 8 条：移除骑，新增锤（单格单体高额伤害）与矛（直线穿透）；六系天赋配置
test('天赋序列配置：六 tab、各 6 节点、小格 5 级大格 1 级、同系两处大格同效果', function () {
  var T = cfg.talents;
  assert.deepStrictEqual(T.TAB_ORDER, ['dao', 'jian', 'qiang', 'gong', 'chui', 'mao']);
  T.TAB_ORDER.forEach(function (tab) {
    var nodes = T.TABS[tab].nodes, shape, i;
    assert.strictEqual(nodes.length, 6, tab + ' 应有 6 个节点');
    shape = nodes.map(function (n) { return [n.kind, n.stat, n.per, n.max]; });
    assert.deepStrictEqual(shape, [
      ['small', 'atk', 2, 5], ['big', 'effect', 1, 1], ['small', 'spd', 5, 5],
      ['small', 'spd', 5, 5], ['big', 'effect', 1, 1], ['small', 'spd', 5, 5]
    ], tab + ' 节点形状不对');
    assert.ok(nodes[1].effect && nodes[1].effect === nodes[4].effect, tab + ' 两处大格应同一效果');
    for (i = 0; i < nodes.length; i++) assert.ok(nodes[i].name && nodes[i].desc, tab + ' 节点缺说明');
  });
  assert.strictEqual(T.TABS.dao.nodes[1].effect, 'slow');
  assert.strictEqual(T.TABS.jian.nodes[1].effect, 'slow');
  assert.strictEqual(T.TABS.qiang.nodes[1].effect, 'pierce');
  assert.ok(T.TABS.gong.nodes[1].effect, '弓大格效果（工作默认连珠）应有配置');
  assert.strictEqual(T.TABS.chui.nodes[1].effect, 'stun');
  assert.strictEqual(T.TABS.mao.nodes[1].effect, 'trip');
});
test('五兵种配置：刀单体最高、骑范围较弱、锤单体高伤、矛直线穿透，基础兵种可装备对应类别武器', function () {
  var T = cfg.units.TROOPS;
  assert.strictEqual(T.chui.attack, 'single');
  assert.ok(T.dao.dmg > T.chui.dmg, '2026-12-28 审查 C2：刀兵单次伤害应为最高（原版定位）');
  assert.ok(T.chui.dmg > T.gong.dmg, '锤兵仍是高伤单体');
  // 2026-12-28 审查 C2：骑兵改回原版“1.5 格范围、攻击较弱”
  assert.strictEqual(T.qi.attack, 'area');
  assert.strictEqual(T.qi.range, 1500);
  assert.ok(T.qi.dmg < T.dao.dmg && T.qi.dmg < T.chui.dmg, '骑兵单次伤害应较弱');
  assert.ok(T.qi.splash > 0, '骑兵应有范围溅射');
  assert.strictEqual(T.mao.attack, 'line');
  assert.ok(T.mao.range >= 2000, '矛兵射程应够到同排');
  // 基础兵种可装备类别：刀兵可装刀/剑（所以独孤九剑有去处），弓兵只装弓
  assert.ok(cfg.units.troopAcceptsWeapon('dao', 'jian'));
  assert.ok(cfg.units.troopAcceptsWeapon('dao', 'dao'));
  assert.ok(cfg.units.troopAcceptsWeapon('gong', 'gong'));
  assert.ok(!cfg.units.troopAcceptsWeapon('gong', 'jian'));
  assert.ok(cfg.units.troopAcceptsWeapon('qiang', 'qiang') && cfg.units.troopAcceptsWeapon('qiang', 'mao'));
  assert.ok(cfg.units.troopAcceptsWeapon('chui', 'chui') && cfg.units.troopAcceptsWeapon('mao', 'mao'));
  assert.ok(cfg.units.WEAPONS.dugu && cfg.units.WEAPONS.dugu.cls === 'jian', '独孤九剑是剑类');
  assert.deepStrictEqual(cfg.units.weaponClassList('dao').sort(), ['dao', 'jian']);
});

test('路径在 8×10 棋盘内：起终点 / 长度 / 连续 / 不相交 / 斗在角落格心', function () {
  cfg.MAP_ORDER.forEach(function (m) {
    var map = cfg.MAPS[m], p0 = map.paths[0], p1 = map.paths[1], i, prev, steps, set, key;
    // 我方路径：入口左下 (500,9500) → 我方斗心 (7500,9500)；对手路径是它的 180° 旋转（入口右上 → 斗左上）
    assert.deepStrictEqual(p0[0], [500, 9500], m + ' 我方路径应当从 r9c0 入口格心出发');
    assert.deepStrictEqual(p1[0], [7500, 500], m + ' 对手路径应当从 r0c7 入口格心出发');
    assert.deepStrictEqual(map.dou[0], [7500, 9500], m + ' 我方斗应当在 r9c7 格心');
    assert.deepStrictEqual(map.dou[1], [500, 500], m + ' 对手斗应当在 r0c0 格心');
    assert.deepStrictEqual(p0[p0.length - 1], map.dou[0], m + ' 我方路径终点应是我方斗心');
    assert.deepStrictEqual(p1[p1.length - 1], map.dou[1], m + ' 对手路径终点应是对手斗心');
    assert.strictEqual(p0.length - 1, map.route.length, m + ' 我方路径格子数不对');
    [p0, p1].forEach(function (pts, side) {
      for (i = 0; i < pts.length; i++) {
        assert.ok(pts[i][0] >= 500 && pts[i][0] <= 7500 && pts[i][1] >= 500 && pts[i][1] <= 9500, m + ' 路径超出棋盘范围');
        if (i === 0) continue;
        prev = pts[i - 1]; steps = Math.abs(pts[i][0] - prev[0]) + Math.abs(pts[i][1] - prev[1]);
        assert.strictEqual(steps, 1000, m + ' 第 ' + side + ' 条路径第 ' + i + ' 步不是 4 邻接的 1 格（' + steps + '）');
      }
    });
    // 两条路径不能共用格子
    set = {};
    p0.slice(0, -1).forEach(function (pt) { set[pt[0] + ',' + pt[1]] = 1; });
    for (i = 0; i < p1.length - 1; i++) { key = p1[i][0] + ',' + p1[i][1]; assert.ok(!set[key], m + ' 两条路径在 ' + key + ' 重叠'); }
  });
});

test('路径格(4) 与路径坐标一一对应、不能放不能挖，斗格(5) 同样不可用', function () {
  cfg.MAP_ORDER.forEach(function (m) {
    var map = cfg.MAPS[m], pathCells = {}, r, c, i, b, B, freeBefore;
    // 把所有路径格收起来：数量 = 两条路径（不含斗终点）
    for (i = 0; i < map.cells.length; i++) if (map.cells[i] === 4) pathCells[i] = 1;
    assert.strictEqual(Object.keys(pathCells).length, map.route.length * 2, m + ' 路径格数量应为两条路线之和');
    [map.paths[0], map.paths[1]].forEach(function (pts) {
      for (i = 0; i < pts.length - 1; i++) {
        r = Math.floor(pts[i][1] / 1000); c = Math.floor(pts[i][0] / 1000);
        assert.ok(pathCells[r * 8 + c], m + ' 路径经过 r' + r + 'c' + c + ' 却不是路径格');
      }
    });
    // 斗格
    assert.strictEqual(map.cells[0], 5, m + ' 左上角应是斗格');
    assert.strictEqual(map.cells[79], 5, m + ' 右下角应是斗格');
    assert.ok(map.start[0].every(function (idx) { return map.cells[idx] === 3; }), m + ' 我方白格不能落在路径/斗上');
    assert.ok(map.start[1].every(function (idx) { return map.cells[idx] === 3; }), m + ' 对手白格不能落在路径/斗上');
    // 规则：路径格和斗格既不算 mine，也不能 build、不能挖、不能放兵
    b = noWaves(plain(7, m)); B = b.boards[0];
    B.gold = 999; // 农民先查馒头够不够，这里要给足才能测到"格子能不能放"
    clearUnits(B);
    freeBefore = B.freeCells().length;
    assert.strictEqual(freeBefore, 6, m + ' 开局我方可放格应只有 6 个白格');
    for (i = 0; i < B.cells.length; i++) {
      if (B.cells[i] !== 4 && B.cells[i] !== 5) continue;
      assert.strictEqual(B.mine(i), false, m + ' 路径/斗格不算任何一方');
      assert.strictEqual(B.buildable(i), false, m + ' 路径/斗格不能放');
      assert.strictEqual(B.doFarmer(REC, i), 'cell', m + ' 路径/斗格不能放农民');
      B.bench[0] = { kind: 'shovel', level: 1 };
      assert.notStrictEqual(B.doPlace(REC, 0, i), 'ok', m + ' 路径/斗格不能挖');
    }
    // 路径格也不在 wasteCells 里（否则 AI 会去挖）
    assert.ok(B.wasteCells().every(function (idx) { return B.cells[idx] === 1; }), m + ' wasteCells 只能含荒地');
  });
});

test('棋盘对称：下半边是上半边旋转 180°', function () {
  cfg.MAP_ORDER.forEach(function (m) {
    var map = cfg.MAPS[m], r, c, a, b;
    for (r = 0; r < 5; r++) {
      for (c = 0; c < 8; c++) {
        a = map.cells[r * 8 + c];
        b = map.cells[(9 - r) * 8 + (7 - c)];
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

test('征兵事件带上新补格子 slots（升序，界面按此顺序逐个出现）', function () {
  var b = noWaves(plain(21)), B = b.boards[0], i, ev;
  for (i = 0; i < B.bench.length; i++) B.bench[i] = null;
  B.gold = 100; b.events.length = 0;
  assert.strictEqual(B.doSummon(b), 'ok');
  ev = b.events[b.events.length - 1];
  assert.strictEqual(ev.t, 'summon');
  assert.deepStrictEqual(ev.slots, [0, 1, 2, 3, 4], '全空时应按从左到右 0..4 补齐');
  B.bench[2] = null; B.gold = 100;
  assert.strictEqual(B.doSummon(b), 'ok');
  ev = b.events[b.events.length - 1];
  assert.deepStrictEqual(ev.slots, [2], '只空第 3 格时只报第 3 格');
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
  clearUnits(B);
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

test('名字字横着按顺序合成武将，武将横跨两格', function () {
  var b = noWaves(plain(9)), B = b.boards[0], c;
  clearUnits(B);
  c = pairCell(B);
  assert.ok(c >= 0, '找不到相邻空格');
  B.bench[0] = char('马'); B.bench[1] = char('超');
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  assert.strictEqual(B.doPlace(REC, 1, c + 1), 'ok');
  assert.strictEqual(B.cellUnit[c].kind, 'hero', '马+超 应当合成武将');
  assert.strictEqual(B.cellUnit[c].hero, 'machao');
  assert.strictEqual(B.cellUnit[c + 1], B.cellUnit[c], '武将是一张宽牌，第二格也归它');
  assert.strictEqual(B.cellUnit[c].ext, 2, '两字武将应当占 2 格');
  assert.strictEqual(B.cellUnit[c].dir, 0, '横着合成应当横着放');
  B.bench[2] = troop('dao', 1);
  assert.strictEqual(B.doPlace(REC, 2, c + 1), 'ok', '兵种卡可以与武将单个字格互换');
  assert.strictEqual(B.cellUnit[c + 1].kind, 'troop', '原武将字格被兵种占据');
  assert.strictEqual(B.cellUnit[c].kind, 'char', '武将拆开，剩下的姓留在原格');
  assert.strictEqual(B.cellUnit[c].ch, '马');
  assert.strictEqual(B.bench[2].kind, 'char');
  assert.strictEqual(B.bench[2].ch, '超', '被换下的名字字回到征兵栏原格');
  consistent(B);
});

test('名字字竖着按顺序也能合成武将（竖着占两格）', function () {
  var b = noWaves(plain(10)), B = b.boards[0], free = freeCells(B), c = -1, i;
  clearUnits(B);
  free = freeCells(B);
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 8) >= 0) { c = free[i]; break; }
  assert.ok(c >= 0, '找不到竖着相邻的空格');
  B.bench[0] = char('赵'); B.bench[1] = char('云');
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  assert.strictEqual(B.doPlace(REC, 1, c + 8), 'ok');
  assert.strictEqual(B.cellUnit[c].kind, 'hero');
  assert.strictEqual(B.cellUnit[c].hero, 'zhaoyun');
  assert.strictEqual(B.cellUnit[c + 8], B.cellUnit[c], '竖着的武将第二格也归它');
  assert.strictEqual(B.cellUnit[c].ext, 2);
  assert.strictEqual(B.cellUnit[c].dir, 1);
  consistent(B);
});

test('2026-12-29 D1 名单（马忠 + 张翼共 20 将）：等级上限 5/4/3、武器类别与默认武器', function () {
  var H = cfg.units.HEROES, W = cfg.units.WEAPONS, S = cfg.units.HERO_SKILLS;
  var golds = ['liubei', 'guanyu', 'zhangfei', 'machao', 'huangzhong', 'zhaoyun', 'lvbu', 'dianwei'];
  var purples = ['zhangliao', 'lvmeng', 'lidian', 'huanggai'];
  var blues = ['zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu', 'zhangyi', 'huangzu', 'mazhong'];
  assert.strictEqual(cfg.units.HERO_ORDER.length, 20);
  assert.strictEqual(H.zhangyi.weapon, 'longyuan', '张翼默认武器龙渊剑');
  assert.strictEqual(W[H.zhangyi.weapon].cls, 'jian', '张翼用剑');
  assert.strictEqual(cfg.units.heroMaxLevel.gold, 5);
  assert.strictEqual(cfg.units.heroMaxLevel.purple, 4);
  assert.strictEqual(cfg.units.heroMaxLevel.blue, 3);
  golds.forEach(function (id) { assert.strictEqual(H[id].quality, 'gold', id + ' 应为 5 级将'); });
  purples.forEach(function (id) { assert.strictEqual(H[id].quality, 'purple', id + ' 应为 4 级将'); });
  blues.forEach(function (id) { assert.strictEqual(H[id].quality, 'blue', id + ' 应为 3 级将'); });
  // 武器类别限制
  assert.strictEqual(W[H.liubei.weapon].cls, 'jian', '刘备只能用剑（现配轩辕剑）');
  assert.strictEqual(W[H.guanyu.weapon].cls, 'dao', '关羽只能用刀');
  assert.strictEqual(W[H.zhangfei.weapon].cls, 'mao', '张飞只能用矛');
  ['machao', 'zhaoyun', 'zhangliao', 'lidian', 'zhangbao', 'zhanghe', 'guanping', 'guanxing'].forEach(function (id) {
    assert.strictEqual(W[H[id].weapon].cls, 'qiang', id + ' 只能用枪');
  });
  assert.strictEqual(W[H.huangzhong.weapon].cls, 'gong', '黄忠只能用弓');
  assert.strictEqual(W[H.lvbu.weapon].cls, 'mao', '吕布只能用戟（方天画戟归 mao 系）');
  assert.strictEqual(H.lvbu.weapon, 'fangtian');
  assert.strictEqual(W[H.dianwei.weapon].cls, 'chui', '典韦只能用锤');
  assert.strictEqual(W[H.lvmeng.weapon].cls, 'jian', '吕蒙改用剑');
  assert.strictEqual(W[H.huanggai.weapon].cls, 'jian', '黄盖改用剑');
  assert.strictEqual(W[H.masu.weapon].cls, 'jian', '马谡只能用剑');
  assert.strictEqual(W[H.huangzu.weapon].cls, 'gong');
  assert.strictEqual(H.mazhong.weapon, 'zhuge', '马忠默认武器 = 诸葛连弩（用户第 6 条裁决）');
  assert.strictEqual(W[H.mazhong.weapon].cls, 'gong', '马忠是弓将');
  assert.strictEqual(H.mazhong.attack, 'single');
  assert.strictEqual(H.mazhong.range, 3000);
  // 普攻方式/射程
  assert.strictEqual(H.liubei.attack, 'area');
  assert.strictEqual(H.guanyu.attack, 'area');
  assert.strictEqual(H.zhangfei.attack, 'single');
  assert.strictEqual(H.machao.attack, 'line');
  assert.strictEqual(H.huangzhong.attack, 'single');
  assert.strictEqual(H.zhaoyun.attack, 'line');
  assert.strictEqual(H.lvbu.attack, 'line');
  assert.strictEqual(H.dianwei.attack, 'single');
  assert.strictEqual(H.dianwei.range, 1000, '典韦锤兵近战 1 格');
  assert.strictEqual(H.zhangliao.attack, 'line', '2026-12-27：张辽改枪系直刺（单一直线穿透）');
  assert.strictEqual(H.lvmeng.attack, 'single');
  assert.strictEqual(H.lvmeng.range, 1000, '吕蒙攻击范围=刀兵');
  assert.strictEqual(H.lidian.attack, 'single');
  assert.strictEqual(H.lidian.range, 2000, '李典攻击范围=枪兵');
  assert.strictEqual(H.huanggai.attack, 'single');
  assert.strictEqual(H.huanggai.range, 1000, '黄盖攻击范围=刀兵');
  assert.strictEqual(H.zhangbao.attack, 'single');
  assert.strictEqual(H.zhangbao.range, 2000, '张苞攻击范围=枪兵');
  assert.strictEqual(H.zhanghe.attack, 'line', '2026-12-27：张郃与张辽一样改枪系直刺（单一直线穿透）');
  assert.strictEqual(H.guanping.attack, 'area');
  assert.strictEqual(H.guanping.range, 2000, '关平攻击范围=枪兵');
  assert.strictEqual(H.guanxing.attack, 'single');
  assert.strictEqual(H.guanxing.range, 2000, '关兴攻击范围=枪兵');
  assert.strictEqual(H.masu.attack, 'single');
  assert.strictEqual(H.masu.range, 1000, '马谡剑近战=刀兵范围');
  assert.strictEqual(H.huangzu.attack, 'single');
  assert.strictEqual(H.huangzu.range, 3000, '黄祖射程=弓兵');
  // 2026-12-26 v3：人人有主动技能（原来 9 位是 null，见 77 号文档）
  ['lvmeng', 'lidian', 'huanggai', 'zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu', 'huangzu', 'mazhong'].forEach(function (id) {
    assert.ok(S[id] && S[id].kind && S[id].every > 0, id + ' 应有主动技能');
  });
  // 3 级将没有专属武器：默认拿兵种武器（可能是别人的专属那一件的基础版，比如张郃默认拿梨花枪、吃不到李典的专属加成），可以同类换装
  function ownOf(heroId) { var k; for (k in W) if (W[k].owner === heroId) return W[k]; return null; }
  ['liubei', 'guanyu', 'zhangfei', 'machao', 'huangzhong', 'zhaoyun', 'lvbu', 'dianwei', 'zhangliao', 'lvmeng', 'lidian', 'huanggai'].forEach(function (id) {
    assert.ok(ownOf(id), id + ' 是 4–5 级将，应有一件专属武器');
  });
  ['zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu', 'huangzu', 'mazhong'].forEach(function (id) {
    assert.ok(!ownOf(id), id + ' 是 3 级将，不该有任何武器把他写成专属武将');
  });
  // 新技能字段齐全
  assert.strictEqual(S.liubei.kind, 'slowAll'); assert.strictEqual(S.liubei.pct, 80); assert.strictEqual(S.liubei.ticks, 100);
  assert.strictEqual(S.guanyu.kind, 'warlordKill');
  assert.strictEqual(S.guanyu.ticks, 40); assert.strictEqual(S.guanyu.executePct, 50);
  assert.strictEqual(S.guanyu.heavyMult, 3); assert.strictEqual(S.guanyu.radius, 1600);
  assert.strictEqual(S.zhangfei.kind, 'feiRoar'); assert.strictEqual(S.zhangfei.ticks, 40);
  assert.strictEqual(S.zhangfei.radius, 1800); assert.strictEqual(S.zhangfei.mult, 1.5);
  // 2026-12-24 专武被动数值
  assert.strictEqual(cfg.units.WEAPONS.zhangba.passive.dmgPct, 50);
  assert.strictEqual(cfg.units.WEAPONS.zhangba.passive.lv5Thunder, true);
  assert.strictEqual(cfg.units.WEAPONS.zhangba.passive.dangerHearts, 1);
  assert.strictEqual(cfg.units.WEAPONS.qinglong.passive.kind, 'danqi');
  assert.strictEqual(cfg.units.WEAPONS.qinglong.passive.pct, 15);
  assert.strictEqual(cfg.units.WEAPONS.qinglong.passive.ticks, 100);
  assert.strictEqual(S.machao.kind, 'skySpears'); assert.strictEqual(S.machao.pct, 350); assert.strictEqual(S.machao.pctOther, 100);
  assert.strictEqual(S.machao.topN, 3); assert.strictEqual(S.machao.ticks, 40);
  assert.strictEqual(S.machao.countMin, 6); assert.strictEqual(S.machao.countMax, 22); assert.strictEqual(S.machao.countBase, 2); assert.strictEqual(S.machao.countDiv, 100);
  assert.strictEqual(cfg.units.WEAPONS.hutou.passive.kind, 'judi');
  assert.strictEqual(cfg.units.WEAPONS.hutou.passive.count, 3);
  assert.strictEqual(cfg.units.WEAPONS.hutou.passive.ticks, 100);
  assert.strictEqual(cfg.units.WEAPONS.hutou.passive.ahead, 1000);
  assert.strictEqual(S.huangzhong.kind, 'skyScatter'); assert.strictEqual(S.huangzhong.pct, 300);
  assert.strictEqual(S.zhaoyun.kind, 'qiji'); assert.strictEqual(S.zhaoyun.pct, 150); assert.strictEqual(S.zhaoyun.hits, 14);
  // 2026-12-26 v3（用户第 2 条裁决）：吕布三段 150% + 斩杀 <50%；典韦半径 1.8 格；张辽 500% 纯百分比 + 击退 1.2 格
  assert.strictEqual(S.lvbu.kind, 'wushuang'); assert.strictEqual(S.lvbu.pct, 150); assert.strictEqual(S.lvbu.execPct, 50);
  assert.strictEqual(S.dianwei.kind, 'hammerRain'); assert.strictEqual(S.dianwei.pct, 500); assert.strictEqual(S.dianwei.radius, 1800);
  assert.strictEqual(S.zhangliao.kind, 'cavalry'); assert.strictEqual(S.zhangliao.ticks, 20);
  assert.strictEqual(S.zhangliao.knock, 1200); assert.strictEqual(S.zhangliao.pct, 500);
  // 2026-12-23 品阶展示色：5★金 / 4★青菁 / 3★紫
  var TC = cfg.units.HERO_TIER_COLORS;
  assert.ok(TC.gold && TC.purple && TC.blue);
  assert.strictEqual(TC.gold.name, '金'); assert.strictEqual(TC.purple.name, '青'); assert.strictEqual(TC.blue.name, '紫');
});

test('2026-12-26 武将拖到空地只移动被拖的那一个字，不再整张搬走；拆开后可在新位置重新组合', function () {
  var b = noWaves(plain(30)), B = b.boards[0], c, dst = -1, i, free;
  clearUnits(B);
  c = pairCell(B);
  B.bench[0] = char('马'); B.bench[1] = char('超');
  B.doPlace(REC, 0, c); B.doPlace(REC, 1, c + 1);
  free = freeCells(B);
  for (i = 0; i < free.length; i++) {
    if (free[i] === c || free[i] === c + 1 || free[i] + 1 === c || free[i] + 1 === c + 1) continue;
    if (free.indexOf(free[i] + 1) >= 0 && free[i] % 8 < 7) { dst = free[i]; break; }
  }
  assert.ok(dst >= 0, '找不到第二对相邻空格');
  assert.strictEqual(B.doMove(REC, c, dst), 'ok');
  assert.strictEqual(B.cellUnit[dst].kind, 'char', '拖到空地后只是散字，不是整张武将');
  assert.strictEqual(B.cellUnit[dst].ch, '马', '只移动被拖的“马”');
  assert.strictEqual(B.cellUnit[c], null, '原格空出');
  assert.strictEqual(B.cellUnit[c + 1].kind, 'char', '武将拆开，剩下的“超”留在原格');
  assert.strictEqual(B.cellUnit[c + 1].ch, '超');
  assert.strictEqual(B.cellUnit[c + 1].level, 1, '散字继承武将等级');
  consistent(B);
  // 把“超”拖到新位置紧挨“马”的右边，按顺序重新拼回马超（组合到任意位置）
  assert.strictEqual(B.doMove(REC, c + 1, dst + 1), 'ok');
  assert.strictEqual(B.cellUnit[dst].kind, 'hero', '马+超 在新位置重新组成武将');
  assert.strictEqual(B.cellUnit[dst].hero, 'machao');
  assert.strictEqual(B.cellUnit[dst + 1], B.cellUnit[dst], '重新组合后仍横跨两格');
  assert.strictEqual(B.cellUnit[dst].ext, 2);
  assert.strictEqual(B.cellUnit[c], null);
  assert.strictEqual(B.cellUnit[c + 1], null);
  // 最右列即使能放，两格宽的牌也不能折到下一行（原版 8 列边界判断保留）
  var edge = 7 * 8 + 7;   // r7c7（下板最右列），临时改成空地来验证 fits 的折行限制
  B.cells[edge] = 2;
  assert.strictEqual(B.fits(edge, 2, 0), false, '两格宽的牌不能从最右列折到下一行');
  B.cells[edge] = 4;      // 还原成路径格，保持棋盘状态
  consistent(B);
});

test('2026-12-26 武将可按字换到征兵栏、与征兵栏的牌互换，再从征兵栏放回任意位置重新组合', function () {
  var b = noWaves(plain(31)), B = b.boards[0], c, free, a = -1, i;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'huangzhong', c, 5);
  // 把“忠”拖进征兵栏空格：只收回这一个字，武将拆开，“黄”留在原格
  assert.strictEqual(b.would(0, { t: 'back', f: c + 1, h: 0 }), 'ok', '武将单个字应能收回征兵栏');
  assert.strictEqual(B.doBack(REC, c + 1, 0), 'ok');
  assert.strictEqual(B.cellUnit[c] && B.cellUnit[c].kind, 'char');
  assert.strictEqual(B.cellUnit[c].ch, '黄');
  assert.strictEqual(B.cellUnit[c + 1], null);
  assert.strictEqual(B.bench[0] && B.bench[0].kind, 'char');
  assert.strictEqual(B.bench[0].ch, '忠');
  assert.strictEqual(B.bench[0].level, 5, '收回的字保留武将等级');
  consistent(B);
  // 征兵栏有“盖”时，把“忠”拖到那张牌上：两个字互换，黄+盖当场重组黄盖
  placedHero(B, 'huangzhong', c, 5);
  B.bench[2] = char('盖', 1);
  assert.strictEqual(b.would(0, { t: 'back', f: c + 1, h: 2 }), 'ok', '武将字可与征兵栏有牌槽位互换');
  assert.strictEqual(B.doBack(REC, c + 1, 2), 'ok');
  assert.strictEqual(B.cellUnit[c] && B.cellUnit[c].kind, 'hero', '黄+盖 应在原格重组为武将');
  assert.strictEqual(B.cellUnit[c].hero, 'huanggai');
  assert.strictEqual(B.cellUnit[c].level, 4, '黄盖紫将按品质封顶 4 级');
  assert.strictEqual(B.bench[2] && B.bench[2].ch, '忠', '被换下的“忠”进征兵栏');
  assert.strictEqual(B.bench[2] && B.bench[2].level, 5);
  consistent(B);
  // 把整名武将的两个字都收进征兵栏，再放到棋盘另一处重新组合
  clearUnits(B);
  for (i = 0; i < B.bench.length; i++) B.bench[i] = null;
  c = pairCell(B);
  placedHero(B, 'machao', c, 1);
  assert.strictEqual(B.doBack(REC, c, 0), 'ok');
  assert.strictEqual(B.cellUnit[c], null);
  assert.strictEqual(B.cellUnit[c + 1] && B.cellUnit[c + 1].ch, '超');
  assert.strictEqual(B.doBack(REC, c + 1, 1), 'ok');
  assert.strictEqual(B.cellUnit[c + 1], null);
  assert.strictEqual(B.bench[0] && B.bench[0].ch, '马');
  assert.strictEqual(B.bench[1] && B.bench[1].ch, '超');
  free = freeCells(B);
  for (i = 0; i < free.length; i++) {
    if (free[i] === c || free[i] === c + 1 || free[i] + 1 === c || free[i] + 1 === c + 1) continue;
    if (free.indexOf(free[i] + 1) >= 0 && free[i] % 8 < 7) { a = free[i]; break; }
  }
  assert.ok(a >= 0, '找不到新的相邻两格');
  assert.strictEqual(B.doPlace(REC, 0, a), 'ok');
  assert.strictEqual(B.doPlace(REC, 1, a + 1), 'ok');
  assert.strictEqual(B.cellUnit[a] && B.cellUnit[a].kind, 'hero', '从征兵栏放回新位置应重新拼成马超');
  assert.strictEqual(B.cellUnit[a].hero, 'machao');
  assert.strictEqual(B.cellUnit[a + 1], B.cellUnit[a]);
  consistent(B);
});

test('2026-12-26 武将的字拖到另一名武将格上：只换这一个字，两边各自拆分并重新组合', function () {
  var b = noWaves(plain(32)), B = b.boards[0], c, d, free, i;
  clearUnits(B);
  free = freeCells(B);
  c = -1; d = -1;
  for (i = 0; i < free.length; i++) {
    if (free.indexOf(free[i] + 1) >= 0 && free[i] % 8 < 7) {
      if (c < 0) c = free[i];
      else if (d < 0 && free[i] > c + 3) d = free[i];
    }
  }
  assert.ok(c >= 0 && d >= 0, '找不到两对不相邻的相邻空格');
  placedHero(B, 'huangzhong', c, 5);   // 黄(5) 忠(5)
  placedHero(B, 'huanggai', d, 1);     // 黄(1) 盖(1)
  // 把黄盖的“盖”拖到黄忠的“忠”格上：只换这一个字
  assert.strictEqual(B.doMove(REC, d + 1, c + 1), 'ok');
  assert.strictEqual(B.cellUnit[c] && B.cellUnit[c].kind, 'hero');
  assert.strictEqual(B.cellUnit[c].hero, 'huanggai', '黄+盖 重组为黄盖');
  assert.strictEqual(B.cellUnit[c + 1], B.cellUnit[c], '新武将仍横跨两格');
  assert.strictEqual(B.cellUnit[c].level, 4, '黄盖紫将按品质封顶 4 级');
  assert.strictEqual(B.cellUnit[d] && B.cellUnit[d].kind, 'hero');
  assert.strictEqual(B.cellUnit[d].hero, 'huangzhong', '黄+忠 在原黄盖位置重组为黄忠');
  assert.strictEqual(B.cellUnit[d + 1], B.cellUnit[d]);
  assert.strictEqual(B.cellUnit[d].level, 5, '黄忠保留金将 5 级');
  consistent(B);
});

test('武将单字换位：从马谡宽牌拖出“马”和相邻兵种互换', function () {
  var b = noWaves(plain(15)), B = b.boards[0], c = -1, i, free;
  clearUnits(B);
  free = freeCells(B);
  for (i = 0; i < free.length; i++) {
    if (free.indexOf(free[i] + 1) >= 0 && free.indexOf(free[i] + 2) >= 0 && free[i] % 8 < 6) { c = free[i]; break; }
  }
  assert.ok(c >= 0, '找不到连续三格');
  B.addUnit({ kind: 'hero', hero: 'masu', level: 1, cell: c, ext: 2, dir: 0 });
  B.addUnit({ kind: 'troop', type: 'qi', level: 1, cell: c + 2 });
  assert.strictEqual(B.doMove(b, c, c + 2), 'ok');
  assert.strictEqual(B.cellUnit[c] && B.cellUnit[c].kind, 'troop');
  assert.strictEqual(B.cellUnit[c].type, 'qi');
  assert.strictEqual(B.cellUnit[c + 1] && B.cellUnit[c + 1].kind, 'char');
  assert.strictEqual(B.cellUnit[c + 1].ch, '谡');
  assert.strictEqual(B.cellUnit[c + 2] && B.cellUnit[c + 2].kind, 'char');
  assert.strictEqual(B.cellUnit[c + 2].ch, '马');
});

test('兵营合成：征兵栏里两张同种同等级兵牌直接合成，不用放棋盘', function () {
  var b = noWaves(plain(14)), B = b.boards[0];
  B.bench[0] = { kind: 'troop', type: 'gong', level: 1 };
  B.bench[1] = { kind: 'troop', type: 'gong', level: 1 };
  assert.strictEqual(B.mergeBench(b, 0, 1), 'ok');
  assert.strictEqual(B.bench[0], null);
  assert.strictEqual(B.bench[1].level, 2);
  // 等级不同不能合
  B.bench[0] = { kind: 'troop', type: 'gong', level: 1 };
  assert.strictEqual(B.mergeBench(b, 0, 1), 'no');
  assert.strictEqual(B.bench[0].level, 1);
});

test('征兵栏自由换位：空位移动、异牌交换、同种同级优先合成，且命令预判不改原数据', function () {
  var b = noWaves(plain(141)), B = b.boards[0], i;
  for (i = 0; i < B.bench.length; i++) B.bench[i] = null;
  B.bench[4] = { kind: 'char', ch: '张', level: 1 };
  B.bench[0] = { kind: 'char', ch: '关', level: 1 };
  // 空位：第 5 格移到第 2 格
  assert.strictEqual(b.would(0, { t: 'benchMove', from: 4, to: 2 }), 'ok');
  assert.strictEqual(B.bench[4].ch, '张', '预判不改原数据');
  assert.strictEqual(B.bench[2], null, '预判不改原数据');
  assert.strictEqual(B.doBenchMove(b, 4, 2), 'ok');
  assert.strictEqual(B.bench[2].ch, '张');
  assert.strictEqual(B.bench[4], null);
  // 占用异牌：交换位置（第 5 格空着，先把“关”挪过去再与“张”换回）
  assert.strictEqual(B.doBenchMove(b, 2, 4), 'ok');
  assert.strictEqual(B.bench[4].ch, '张');
  B.bench[0] = { kind: 'char', ch: '关', level: 1 };
  assert.strictEqual(B.doBenchMove(b, 4, 0), 'ok');
  assert.strictEqual(B.bench[0].ch, '张');
  assert.strictEqual(B.bench[4].ch, '关');
  // 同兵种同等级未满级：仍优先合成，不交换
  B.bench[1] = { kind: 'troop', type: 'gong', level: 1 };
  B.bench[3] = { kind: 'troop', type: 'gong', level: 1 };
  assert.strictEqual(B.doBenchMove(b, 1, 3), 'ok');
  assert.strictEqual(B.bench[1], null);
  assert.strictEqual(B.bench[3].level, 2);
  // 等级不同：交换
  B.bench[1] = { kind: 'troop', type: 'gong', level: 1 };
  assert.strictEqual(B.doBenchMove(b, 1, 3), 'ok');
  assert.strictEqual(B.bench[1].level, 2);
  assert.strictEqual(B.bench[3].level, 1);
  // 非法参数
  assert.strictEqual(B.doBenchMove(b, 4, 4), 'none');
  assert.strictEqual(B.doBenchMove(b, 2, 0), 'none', '空位拖不出去');
  assert.strictEqual(B.doBenchMove(b, 0, 99), 'none');
});

test('同名武将一方只能有一个', function () {
  var b = noWaves(plain(12)), B = b.boards[0], free, c1 = -1, c2 = -1, i;
  clearUnits(B);
  free = freeCells(B);
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free[i] % 8 < 7) { if (c1 < 0) c1 = free[i]; else if (free[i] > c1 + 3 && c2 < 0) c2 = free[i]; }
  B.bench[0] = char('关'); B.bench[1] = char('羽');
  B.doPlace(REC, 0, c1); B.doPlace(REC, 1, c1 + 1);
  assert.strictEqual(B.cellUnit[c1].kind, 'hero');
  B.bench[0] = char('关'); B.bench[1] = char('羽');
  B.doPlace(REC, 0, c2); B.doPlace(REC, 1, c2 + 1);
  assert.notStrictEqual(B.cellUnit[c2] && B.cellUnit[c2].kind, 'hero', '同名武将不能再合一个');
});

test('武将换字：黄忠 5 级把"忠"换成 1 级"盖"，当场重组黄盖并到 4 级满级', function () {
  var b = noWaves(plain(14)), B = b.boards[0], c, hero;
  clearUnits(B);
  c = pairCell(B);
  assert.ok(c >= 0, '找不到相邻空格');
  B.bench[0] = char('黄'); B.bench[1] = char('忠');
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  assert.strictEqual(B.doPlace(REC, 1, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.hero, 'huangzhong');
  hero.level = 5;                      // 金将满级
  B.bench[2] = char('盖', 1);
  assert.strictEqual(b.would(0, { t: 'place', h: 2, c: c + 1 }), 'ok', '名字字应当能换到武将格上');
  assert.strictEqual(B.doPlace(REC, 2, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.kind, 'hero');
  assert.strictEqual(hero.hero, 'huanggai', '黄+盖 应当重组为黄盖');
  assert.strictEqual(hero.level, 4, '黄盖是 4 级紫将，等级封顶 4 级');
  assert.strictEqual(B.cellUnit[c + 1], hero, '新武将还是横跨两格');
  assert.strictEqual(B.bench[2].kind, 'char');
  assert.strictEqual(B.bench[2].ch, '忠', '被换下来的"忠"回到征兵栏原格');
  consistent(B);
});

test('武将换字：换上去拼不成名字时，武将拆成两个散字，等级继承且不超过 5 级', function () {
  var b = noWaves(plain(15)), B = b.boards[0], c, u;
  clearUnits(B);
  c = pairCell(B);
  assert.ok(c >= 0, '找不到相邻空格');
  B.bench[0] = char('黄'); B.bench[1] = char('忠');
  B.doPlace(REC, 0, c); B.doPlace(REC, 1, c + 1);
  B.cellUnit[c].level = 5;
  B.bench[2] = char('马', 1);
  assert.strictEqual(B.doPlace(REC, 2, c + 1), 'ok');
  u = B.cellUnit[c];
  assert.strictEqual(u.kind, 'char', '黄+马 拼不成名字，应当是散字');
  assert.strictEqual(u.ch, '黄');
  assert.strictEqual(u.level, 5, '散字继承武将等级');
  assert.strictEqual(B.cellUnit[c + 1].kind, 'char');
  assert.strictEqual(B.cellUnit[c + 1].ch, '马');
  assert.strictEqual(B.cellUnit[c + 1].level, 5);
  assert.strictEqual(B.bench[2].ch, '忠');
  assert.strictEqual(B.bench[2].level, 5, '换下来的"忠"保留武将等级');
  consistent(B);
});

test('武将换字：把场上的名字字拖到武将格上同样能换，原位置放被换下来的字', function () {
  var b = noWaves(plain(16)), B = b.boards[0], free, c = -1, d = -1, i, u;
  clearUnits(B);
  free = freeCells(B);
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free[i] % 8 < 7) { if (c < 0) c = free[i]; else if (d < 0 && free[i] > c + 3) d = free[i]; }
  assert.ok(c >= 0 && d >= 0, '找不到两对相邻空格');
  B.bench[0] = char('黄'); B.bench[1] = char('忠'); B.bench[2] = char('盖');
  B.doPlace(REC, 0, c); B.doPlace(REC, 1, c + 1); B.doPlace(REC, 2, d);
  B.cellUnit[c].level = 5;
  assert.strictEqual(B.doMove(REC, d, c + 1), 'ok');
  u = B.cellUnit[c];
  assert.strictEqual(u.kind, 'hero');
  assert.strictEqual(u.hero, 'huanggai');
  assert.strictEqual(u.level, 4);
  assert.strictEqual(B.cellUnit[d].kind, 'char');
  assert.strictEqual(B.cellUnit[d].ch, '忠', '被换下来的"忠"留在拖出前的位置');
  assert.strictEqual(B.cellUnit[d].level, 5);
  consistent(B);
});

test('武将同字吃字：未满级吃姓或名升 1 级，满级把拖入的字升到同级退还', function () {
  var b = noWaves(plain(17)), B = b.boards[0], c, hero;
  clearUnits(B);
  c = pairCell(B);
  hero = placedHero(B, 'zhangbao', c, 1);
  B.bench[0] = char('苞', 1);
  assert.strictEqual(b.would(0, { t: 'place', h: 0, c: c + 1 }), 'ok', '同字吃字也应判为可执行');
  assert.strictEqual(B.doPlace(REC, 0, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.kind, 'hero', '吃同字不拆武将');
  assert.strictEqual(hero.hero, 'zhangbao');
  assert.strictEqual(hero.level, 2, '1 级张苞吃同字苞升到 2 级');
  assert.strictEqual(B.bench[0], null, '未满级吃字：拖入的苞被消耗');
  assert.strictEqual(B.cellUnit[c + 1], hero, '武将仍是横跨两格');
  B.bench[0] = char('张', 1);
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok', '姓和名任意一个字都能吃');
  assert.strictEqual(B.cellUnit[c].level, 3, '2 级张苞吃张升到蓝将上限 3 级');
  B.bench[0] = char('苞', 1);
  assert.strictEqual(B.doPlace(REC, 0, c + 1), 'ok');
  assert.strictEqual(B.cellUnit[c].level, 3, '3 级张苞是蓝将满级，吃同字不再升级');
  assert.strictEqual(B.bench[0] && B.bench[0].ch, '苞');
  assert.strictEqual(B.bench[0] && B.bench[0].level, 3, '满级：替换文字升到与武将同级 3');
  consistent(B);
});

test('武将换字：5 级张飞把"飞"换成 1 级"辽"→ 4 级张辽 + 5 级飞', function () {
  var b = noWaves(plain(18)), B = b.boards[0], c, hero;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'zhangfei', c, 5);
  B.bench[3] = char('辽', 1);
  assert.strictEqual(B.doPlace(REC, 3, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.kind, 'hero');
  assert.strictEqual(hero.hero, 'zhangliao', '张+辽 应当重组为张辽');
  assert.strictEqual(hero.level, 4, '张辽是 4 级紫将，按品质封顶 4 级');
  assert.strictEqual(B.bench[3] && B.bench[3].ch, '飞');
  assert.strictEqual(B.bench[3] && B.bench[3].level, 5, '被换下的飞保留武将等级 5');
  consistent(B);
});

test('武将换字：用户例 2——3 级关平把"平"换成 1 级"羽"→ 3 级关羽 + 3 级平', function () {
  var b = noWaves(plain(19)), B = b.boards[0], c, hero;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'guanping', c, 3);
  B.bench[3] = char('羽', 1);
  assert.strictEqual(B.doPlace(REC, 3, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.hero, 'guanyu', '关+羽 应当重组为关羽');
  assert.strictEqual(hero.level, 3, '等级继承 3 级（金将上限 5，不降级）');
  assert.strictEqual(B.bench[3] && B.bench[3].ch, '平');
  assert.strictEqual(B.bench[3] && B.bench[3].level, 3, '被换下的平保留武将等级 3');
  consistent(B);
});

test('武将同字吃字：用户例 3——4 级赵云吃 1 级云 → 5 级赵云', function () {
  var b = noWaves(plain(20)), B = b.boards[0], c, hero;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'zhaoyun', c, 4);
  B.bench[3] = char('云', 1);
  assert.strictEqual(B.doPlace(REC, 3, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.kind, 'hero');
  assert.strictEqual(hero.hero, 'zhaoyun', '赵云吃云仍是赵云');
  assert.strictEqual(hero.level, 5, '未满级吃同字升 1 级');
  assert.strictEqual(B.bench[3], null, '未满级吃字：拖入的云被消耗');
  consistent(B);
});

test('武将同字吃字：用户例 4——5 级刘备吃 1 级刘 → 5 级刘备 + 5 级刘（不降级）', function () {
  var b = noWaves(plain(21)), B = b.boards[0], c, hero;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'liubei', c, 5);
  B.bench[0] = char('刘', 1);
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.hero, 'liubei');
  assert.strictEqual(hero.level, 5, '已满级的 5 级刘备绝不降级');
  assert.strictEqual(B.bench[0] && B.bench[0].ch, '刘');
  assert.strictEqual(B.bench[0] && B.bench[0].level, 5, '替换文字刘升到与刘备同级 5');
  consistent(B);
});

test('武将同字吃字：已被突破到品质上限以上的紫将吃同字不降级也不再加级', function () {
  var b = noWaves(plain(22)), B = b.boards[0], c, hero;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'zhangliao', c, 5);   // 模拟毛笔/神兵符造出的超上限紫将（4 级将）
  B.bench[0] = char('辽', 1);
  assert.strictEqual(B.doPlace(REC, 0, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.hero, 'zhangliao');
  assert.strictEqual(hero.level, 5, '超过紫将上限的既有武将不得降级');
  assert.strictEqual(B.bench[0] && B.bench[0].level, 5, '替换文字升到与武将同级 5');
  consistent(B);
});

test('武将同字吃字：场上名字字拖到武将格也能吃，满级时留在原格并升到同级', function () {
  var b = noWaves(plain(23)), B = b.boards[0], c, d, hero;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'zhaoyun', c, 4);
  d = freeCells(B)[0];
  B.addUnit({ kind: 'char', ch: '云', cell: d, level: 1 });
  assert.strictEqual(B.doMove(REC, d, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.hero, 'zhaoyun');
  assert.strictEqual(hero.level, 5, '4 级赵云吃场上云升到 5 级');
  assert.strictEqual(B.cellUnit[d], null, '未满级吃字：拖入的云被消耗，原格空出');
  // 满级后再把另一个云拖上去：武将不变，云留在原格并升到 5 级
  B.addUnit({ kind: 'char', ch: '云', cell: d, level: 1 });
  assert.strictEqual(B.doMove(REC, d, c + 1), 'ok');
  hero = B.cellUnit[c];
  assert.strictEqual(hero.hero, 'zhaoyun');
  assert.strictEqual(hero.level, 5);
  assert.strictEqual(B.cellUnit[d] && B.cellUnit[d].kind, 'char');
  assert.strictEqual(B.cellUnit[d] && B.cellUnit[d].ch, '云');
  assert.strictEqual(B.cellUnit[d] && B.cellUnit[d].level, 5, '满级：场上云留在原格并升到 5 级');
  consistent(B);
});

test('提示：武将同字吃字与满级灌等级都高亮为可执行（金框）', function () {
  var hints = require('../minigame/src/hints.js');
  var b = noWaves(plain(24)), B = b.boards[0], c, tt;
  clearUnits(B);
  c = pairCell(B);
  placedHero(B, 'zhangbao', c, 1);
  B.bench[0] = char('苞', 1);
  tt = hints.targets(b, { from: 'bench', idx: 0 });
  assert.ok(tt && tt.gold[c] && tt.gold[c + 1], '1 级张苞拿苞：武将两格都高亮为可吃字');
  assert.strictEqual(hints.rejectText(b, { from: 'bench', idx: 0 }, c + 1), '', '同字吃字不应被拒绝');
  B.cellUnit[c].level = 3;
  tt = hints.targets(b, { from: 'bench', idx: 0 });
  assert.ok(tt && tt.gold[c + 1], '满级灌等级也高亮为可执行');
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

test('兵种卡/场上兵种只和武将单个字格互换，不整张搬走（武将单字可回征兵栏见上）', function () {
  var b = noWaves(plain(14)), B = b.boards[0], c, f;
  clearUnits(B);
  c = pairCell(B);
  B.bench[0] = char('张'); B.bench[1] = char('飞');
  B.doPlace(REC, 0, c); B.doPlace(REC, 1, c + 1);
  assert.strictEqual(B.cellUnit[c].kind, 'hero');
  // 征兵栏兵种卡与武将第一格互换：只换一个字，武将拆成剩下的散字
  B.bench[2] = troop('dao', 1);
  assert.strictEqual(B.doPlace(REC, 2, c), 'ok');
  assert.strictEqual(B.cellUnit[c].kind, 'troop');
  assert.strictEqual(B.cellUnit[c].type, 'dao');
  assert.strictEqual(B.cellUnit[c + 1].kind, 'char');
  assert.strictEqual(B.cellUnit[c + 1].ch, '飞');
  assert.strictEqual(B.bench[2].kind, 'char');
  assert.strictEqual(B.bench[2].ch, '张');
  consistent(B);
  // 场上兵种与武将单个字格互换同样只换一个字
  clearUnits(B);
  B.bench[0] = char('黄'); B.bench[1] = char('忠'); B.bench[2] = troop('qi', 1);
  B.doPlace(REC, 0, c); B.doPlace(REC, 1, c + 1);
  B.doPlace(REC, 2, c + 2);
  assert.strictEqual(B.cellUnit[c].hero, 'huangzhong');
  f = c + 2;
  assert.strictEqual(B.doMove(REC, f, c), 'ok');
  assert.strictEqual(B.cellUnit[c].kind, 'troop');
  assert.strictEqual(B.cellUnit[c].type, 'qi');
  assert.strictEqual(B.cellUnit[c + 1].kind, 'char');
  assert.strictEqual(B.cellUnit[c + 1].ch, '忠');
  assert.strictEqual(B.cellUnit[f].kind, 'char');
  assert.strictEqual(B.cellUnit[f].ch, '黄');
  consistent(B);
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
  // 2026-12-21 空盘开局后 units[0] 就是农民本身，不能再把它当小兵清零 timer；
  // 让农民 timer 自然累加到产出间隔即可。
  for (var i = 0; i <= cfg.eco.farmerTicks + 2; i++) b.updateSide(B);
  assert.ok(B.gold > g, '农民应当产出馒头');
});

test('2026-12-31 抽卡权重 小兵40/名字字45/铲子15、搭档偏置20（用户裁决 10%~20%，替代 WD-169 与 95%）且不保证每次征兵出字', function () {
  var b = noWaves(plain(17)), B = b.boards[0], hits = 0, i, card, nChar = 0, nShovel = 0, nTroop = 0, N = 3000;
  assert.deepStrictEqual(cfg.eco.rollWeights, { troop: 40, char: 45, shovel: 15 }, '抽卡权重应为 40/45/15');
  assert.strictEqual(cfg.eco.partnerBiasPct, 20, '搭档偏置 20%（用户裁决上限 10%~20%）：只有 20% 的抽字给落单字的搭档');
  // 抽样 3000 张：三类比例应接近 40/45/15（允许统计波动）
  for (i = 0; i < N; i++) {
    card = B.rollCard();
    if (card.kind === 'char') nChar++;
    else if (card.kind === 'shovel') nShovel++;
    else nTroop++;
  }
  assert.ok(nChar / N > 0.40 && nChar / N < 0.50, '名字字比例应约 45%，实测 ' + (nChar / N * 100).toFixed(1) + '%');
  assert.ok(nShovel / N > 0.11 && nShovel / N < 0.19, '铲子比例应约 15%，实测 ' + (nShovel / N * 100).toFixed(1) + '%');
  assert.ok(nTroop / N > 0.35 && nTroop / N < 0.45, '小兵比例应约 40%，实测 ' + (nTroop / N * 100).toFixed(1) + '%');
  // 搭档偏置 20%：场上有一张「赵」，2000 次抽字里「云」约 20% 被强拉 + 80% 靠随机（约 1/27），
  //   总命中数应约 450 次，远低于 95% 偏置的约 1900 次（实测 448/2000）
  clearUnits(B);
  for (i = 0; i < 2000; i++) {
    clearUnits(B);
    B.addUnit({ kind: 'char', ch: '赵', level: 1, cell: freeCells(B)[0] });
    card = B.rollCharCard();
    if (card.ch === '云') hits++;
  }
  assert.ok(hits > 330 && hits < 580, '偏置 20% 下「云」应约 20%+随机（实测 ' + hits + '/2000）');
  // 不是每次征兵必出一个文字：多次整栏 5 张一起补，仍会出现“全无文字”的征兵结果
  var zeroChar = 0, withChar = 0, trial, j;
  for (trial = 0; trial < 200; trial++) {
    B.bench = [null, null, null, null, null];
    B.gold = 1000;
    assert.strictEqual(B.doSummon(b), 'ok');
    var c = 0;
    for (j = 0; j < B.bench.length; j++) if (B.bench[j] && B.bench[j].kind === 'char') c++;
    if (c === 0) zeroChar++; else withChar++;
  }
  assert.ok(zeroChar >= 1 && withChar > 100, '征兵应允许 0 文字（实测全无 ' + zeroChar + '/200）');
});

// ---------- 战斗 ----------
test('五兵种攻击方式：刀弓锤打一个（锤高伤）、枪矛打一串', function () {
  var b = noWaves(plain(18)), B = b.boards[0], c = -1, e1, e2, list, free, st;
  var cols = B.map.cols, cx, cy;
  function mk(id, x, y) {
    return { id: id, hp: 99, maxHp: 99, speed: 0, x: x, y: y, dist: 99 - id, gone: false, stun: 0, guard: 0, burn: 0, slowTicks: 0, slowPct: 0, hearts: 1, reward: 1, code: 1 };
  }
  clearUnits(B);
  free = freeCells(B);
  c = free[0];
  cx = (c % cols) * 1000 + 500; cy = Math.floor(c / cols) * 1000 + 500;
  // 枪：打同一行一串
  B.bench[0] = troop('qiang', 1);
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  e1 = mk(90, cx - 1500, cy);
  B.enemies.push(e1);
  st = unitStats(cfg, B.cellUnit[c]);
  list = b.pickTargets(B, c, cfg.units.TROOPS.qiang, st);
  assert.ok(list.length >= 1, '枪应当能打到同一行的敌人');
  assert.ok(list.every(function (e) { return Math.abs(e.y - cy) <= 500; }), '枪只打同一行');
  // 矛：同样直线穿透，同排两个敌人都能打到
  clearUnits(B); B.enemies.length = 0;
  B.bench[0] = troop('mao', 1);
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  e1 = mk(92, cx - 500, cy); e2 = mk(93, cx - 1500, cy);
  B.enemies.push(e1, e2);
  st = unitStats(cfg, B.cellUnit[c]);
  list = b.pickTargets(B, c, cfg.units.TROOPS.mao, st);
  assert.strictEqual(list.length, 2, '矛应当直线打到同排两个敌人');
  // 锤：单格内单体高额伤害（同时有两只也只打一只，单次伤害高于刀）
  clearUnits(B); B.enemies.length = 0;
  B.bench[0] = troop('chui', 1);
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  e1 = mk(94, cx - 500, cy); e2 = mk(95, cx + 500, cy - 200);
  B.enemies.push(e1, e2);
  st = unitStats(cfg, B.cellUnit[c]);
  list = b.pickTargets(B, c, unitDef(cfg, B.cellUnit[c]), st);
  assert.strictEqual(list.length, 1, '锤一次只打一个目标');
  assert.strictEqual(st.dmg, cfg.units.TROOPS.chui.dmg, '锤 1 级伤害应为配置值');
  assert.ok(st.dmg < unitStats(cfg, { kind: 'troop', type: 'dao', level: 1 }).dmg, '2026-12-28：刀单次伤害应高于锤');
});

test('天赋序列：六系按兵种/武器归类加攻击攻速，大格减速/眩晕/跌倒生效', function () {
  // 配置换算：刀系 攻击5级 + 两个大格 + 攻速2级
  var raw = { 'dao:0': 5, 'dao:1': 1, 'dao:2': 2, 'dao:4': 1 };
  var tal = calcTalents(raw, cfg), td = cfg.units.TROOPS.dao;
  assert.strictEqual(tal.dao.atk, 10, '5 级攻击每级 +2');
  assert.strictEqual(tal.dao.spd, 10, '2 级攻速每级 +5%');
  assert.deepStrictEqual(tal.dao.effects, ['slow', 'slow'], '两处大格各一份减速效果');
  var st = unitStats(cfg, { kind: 'troop', type: 'dao', level: 1 }, null, tal);
  assert.strictEqual(st.dmg, td.dmg + 10, '攻击天赋在倍率后加');
  assert.ok(st.cd < Math.floor(td.cd * 1000 * 100 / 100), '攻速天赋应缩短攻击间隔');
  // 基础兵种装了武器后按武器类别归天赋分支：刀兵拿独孤九剑（剑）吃剑系，不吃刀系
  var uSword = { kind: 'troop', type: 'dao', level: 1, weapon: 'dugu', weaponQuality: 'white' };
  var stJ = unitStats(cfg, uSword, null, calcTalents({ 'jian:0': 3, 'dao:0': 5 }, cfg));
  assert.strictEqual(stJ.talents && stJ.talents.atk, 6, '剑系 3 级攻击 +6');
  assert.strictEqual(stJ.dmg, cfg.units.TROOPS.dao.dmg + cfg.units.WEAPONS.dugu.atk + 6, '兵种底攻 + 武器攻 + 天赋攻');
  // 实战：刀系大格减速 1 秒 10%；锤眩晕 20 帧；矛 10% 概率跌到一片（确定性随机，跑多次必中）
  // 2026-12-28 审查 F1：天赋树默认关闭（OPEN=false）不参与对局；本用例要验证纯计算/效果，临时打开开关。
  var oldOpen = cfg.talents.OPEN;
  cfg.talents.OPEN = true;
  var b = noWaves(new Battle(cfg, { seed: 28, mapId: cfg.MAP_ORDER[0], controllers: [null, null], talents: [{ 'dao:1': 1, 'chui:1': 1, 'mao:1': 1 }, null] }));
  var B = b.boards[0], c, e;
  clearUnits(B);
  c = freeCells(B)[0];
  B.bench[0] = troop('dao', 1);
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  var u = B.cellUnit[c], stD = unitStats(cfg, u, null, B.talents);
  b.spawnEnemy(B, b.rollEnemy(B, false));
  e = B.enemies[B.enemies.length - 1];
  e.x = (c % 8) * 1000 + 500 - 500; e.y = Math.floor(c / 8) * 1000 + 500; e.hp = 999; e.maxHp = 999; e.speed = 10; e.dist = 0;
  b.fire(B, u, cfg.units.TROOPS.dao, stD, [e]);
  resolve(b, 30, B);
  assert.ok(e.slowTicks >= 20 && e.slowPct === 10, '刀系大格命中应减速 1 秒 10%');
  var d0 = e.dist;
  b.moveEnemy(B, e);
  assert.strictEqual(e.dist - d0, Math.floor(10 * 90 / 100), '减速期间敌人移速打 9 折');
  var stunSeen = false, tripSeen = false, i, j;
  for (i = 0; i < 40 && !(stunSeen && tripSeen); i++) {
    b.tick = i * 7 + 3;
    b.spawnEnemy(B, b.rollEnemy(B, false));
    e = B.enemies[B.enemies.length - 1];
    e.x = (c % 8) * 1000 + 500 - 500; e.y = Math.floor(c / 8) * 1000 + 500; e.hp = 999; e.maxHp = 999;
    var e2 = { id: e.id + 5000, hp: 999, maxHp: 999, speed: 0, x: e.x + 400, y: e.y, dist: 0, gone: false, stun: 0, guard: 0, burn: 0, slowTicks: 0, slowPct: 0, hearts: 1, reward: 1, code: 1 };
    B.enemies.push(e2);
    var uChui = { id: 900 + i, kind: 'troop', type: 'chui', level: 1, cell: c };
    var uMao = { id: 950 + i, kind: 'troop', type: 'mao', level: 1, cell: c };
    b.applyTalentOnHit(B, uChui, B.talents.chui, e, cfg.units.TROOPS.chui, 0);
    b.applyTalentOnHit(B, uMao, B.talents.mao, e, cfg.units.TROOPS.mao, 0);
    if (e.stun >= 20 || e2.stun >= 20) stunSeen = true;
    if (e.stun >= 30 || e2.stun >= 30) tripSeen = true;
    for (j = 0; j < B.enemies.length; j++) { B.enemies[j].stun = 0; }
  }
  assert.ok(stunSeen, '锤大格应能在多次命中内触发眩晕');
  assert.ok(tripSeen, '矛大格应能在多次命中内触发跌倒一片（30 帧）');
  // 审查 F1 断言：OPEN=false 时新对局不会计算天赋树
  cfg.talents.OPEN = false;
  var bOff = new Battle(cfg, { seed: 28, mapId: cfg.MAP_ORDER[0], controllers: [null, null], talents: [{ 'dao:0': 5 }, null] });
  assert.deepStrictEqual(bOff.talents, [{}, {}], '天赋树关闭时不应调用/带入 calcTalents 结果');
  cfg.talents.OPEN = oldOpen;
});

test('拖动攻击范围预览：圆半径=有效射程+半格，全部兵种与武将都按圆算', function () {
  var hints = require('../minigame/src/hints.js');
  var b = new Battle(cfg, { seed: 3, mapId: cfg.MAP_ORDER[0], controllers: [null, null] });
  var B = b.boards[0], c, i;
  clearUnits(B);
  // 原版 64 秒帧：拖枪得到 2.5 格圆（射程 2 格 + 半格 REACH）。六兵种按各自射程换算，枪/矛直线穿透同样给圆。
  // 骑：射程 1500（1.5 格）+ 半格 REACH = 2.0 格圆（2026-12-26 WD-133）
  // 弩（2026-12-27 直线优先；2026-12-28 补射）：同行/同列十字直线用 rangeRays 提示，同时无直线目标时 3 格（+半格=3.5）内补射
  var expect = { dao: 1.5, gong: 3.5, qiang: 2.5, chui: 1.5, mao: 2.5, qi: 2.0, nu: 3.5 };
  for (i = 0; i < cfg.units.TROOP_ORDER.length; i++) {
    var t = cfg.units.TROOP_ORDER[i];
    B.bench[0] = troop(t, 1);
    assert.strictEqual(hints.rangeCircle(b, { from: 'bench', idx: 0 }), expect[t], t + ' 拖动预览半径');
    assert.strictEqual(hints.rangeRays(b, { from: 'bench', idx: 0 }), t === 'nu' ? 1 : 0, t + ' 是否画直线射程');
  }
  // 武将按武器射程：赵云龙胆亮银枪（枪系 2000）→ 2.5 格
  B.bench[0] = { kind: 'hero', hero: 'zhaoyun', level: 1 };
  assert.strictEqual(hints.rangeCircle(b, { from: 'bench', idx: 0 }), 2.5, '武将按武器射程');
  // 从棋盘格拖起（换位）也按同一口径
  c = freeCells(B)[0];
  B.bench[0] = troop('gong', 1);
  assert.strictEqual(B.doPlace(REC, 0, c), 'ok');
  assert.strictEqual(hints.rangeCircle(b, { from: 'board', idx: c }), 3.5, '棋盘上拖起的弓兵');
  // 铲子、名字字、空格没有攻击范围
  B.bench[1] = { kind: 'shovel' };
  B.bench[2] = char('马', 1);
  assert.strictEqual(hints.rangeCircle(b, { from: 'bench', idx: 1 }), 0, '铲子不画圈');
  assert.strictEqual(hints.rangeCircle(b, { from: 'bench', idx: 2 }), 0, '名字字不画圈');
  assert.strictEqual(hints.rangeCircle(b, { from: 'bench', idx: 4 }), 0, '空格不画圈');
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

// ---------- v0.6.26 武器碎片与最小等级 ----------
function fakeBoss(id, x, y) {
  return { id: id, boss: true, name: '测试将', level: 0, hp: 10, maxHp: 10, speed: 16, hearts: 3, reward: 1,
    dist: 0, stun: 0, guard: 0, burn: 0, slowTicks: 0, slowPct: 0, gone: false, x: x || 2000, y: y || 3000 };
}
test('击败敌将掉武器碎片：只有敌将掉；我方掉落可拾取，对手掉落捡不了', function () {
  var b = noWaves(plain(31)), B = b.boards[0], B1 = b.boards[1], e0, e1, e2, dropId, oppId, evs, picked;
  e0 = fakeBoss(1, 2100, 3300);
  B.enemies.push(e0);
  b.events.length = 0;
  b.hit(B, e0, 999, null);
  assert.strictEqual(b.drops.length, 1, '击败敌将应当掉 1 个碎片');
  assert.strictEqual(b.drops[0].b, 0, '我方击杀的掉落归我方棋盘');
  assert.strictEqual(b.drops[0].x, 2100);
  assert.ok(cfg.units.WEAPONS[b.drops[0].d], '碎片对应的武器必须在配置里');
  assert.ok(b.events.some(function (ev) { return ev.t === 'drop' && ev.b === 0; }), '应当发 drop 事件');
  // 普通敌人（贼）不掉碎片
  e2 = { id: 2, boss: false, name: '', level: 2, hp: 5, maxHp: 5, speed: 26, hearts: 1, reward: 1,
    dist: 0, stun: 0, guard: 0, burn: 0, slowTicks: 0, slowPct: 0, gone: false, x: 2200, y: 3400 };
  B.enemies.push(e2);
  b.hit(B, e2, 999, null);
  assert.strictEqual(b.drops.length, 1, '普通敌人不应掉碎片');
  // 对手击杀敌将：也掉，但归对手，我方捡不了
  e1 = fakeBoss(3, 4300, 1200);
  B1.enemies.push(e1);
  b.hit(B1, e1, 999, null);
  assert.strictEqual(b.drops.length, 2);
  oppId = b.drops[1].id;
  assert.strictEqual(b.drops[1].b, 1);
  assert.strictEqual(b.would(0, { t: 'pickup', id: oppId }), 'opp', '对手碎片预判应拒绝');
  b.addCommand(0, { t: 'pickup', id: oppId }, b.tick);
  b.step();
  picked = b.events.some(function (ev) { return ev.t === 'pickup'; });
  assert.strictEqual(picked, false, '对手碎片不能被拾取');
  assert.strictEqual(b.drops.length, 2);
  // 我方碎片：命令后拾取成功、从战场移除并发 pickup 事件
  dropId = b.drops[0].id;
  var dropD = b.drops[0].d;
  assert.strictEqual(b.would(0, { t: 'pickup', id: dropId }), 'ok');
  b.addCommand(0, { t: 'pickup', id: dropId }, b.tick);
  b.events.length = 0;
  b.step();
  evs = b.events.filter(function (ev) { return ev.t === 'pickup'; });
  assert.strictEqual(evs.length, 1, '拾取应发 pickup 事件');
  assert.strictEqual(evs[0].b, 0);
  assert.strictEqual(evs[0].d, dropD, 'pickup 事件带武器 id');
  assert.strictEqual(b.drops.length, 1, '拾取后的碎片从战场移除');
  assert.ok(b.drops[0].b === 1, '只剩对手的碎片');
  // 碎片选择确定性：同种子同位置敌人得到同一种武器
  var b2 = noWaves(plain(31)), e3 = fakeBoss(1, 2100, 3300);
  b2.boards[0].enemies.push(e3);
  b2.hit(b2.boards[0], e3, 999, null);
  assert.strictEqual(b2.drops[0].d, dropD, '同种子掉落武器应一致');
});

test('碎片不捡就消失：到 expireTick（ttlTicks）自动移除并发 dropExpire', function () {
  var b = noWaves(plain(32)), B = b.boards[0], e = fakeBoss(1, 2000, 3000), ttl = cfg.meta.SHARDS.ttlTicks, i;
  B.enemies.push(e);
  b.hit(B, e, 999, null);
  assert.strictEqual(b.drops.length, 1);
  assert.strictEqual(b.drops[0].expireTick, b.tick + ttl);
  for (i = 0; i < ttl - 1; i++) b.step();
  assert.strictEqual(b.drops.length, 1, '到期前碎片还在');
  b.events.length = 0;
  b.step();
  assert.strictEqual(b.drops.length, 0, '到期后碎片消失');
  assert.ok(b.events.some(function (ev) { return ev.t === 'dropExpire'; }), '应当发 dropExpire 事件');
  assert.strictEqual(b.would(0, { t: 'pickup', id: 1 }), 'gone');
});

test('最小等级：传给 Battle 后决定出怪起始等级，并夹在 1..levelMax', function () {
  var W = cfg.enemies.WAVES, bLow, bHigh, BL, BH, lv, i;
  assert.strictEqual(plain(33).minLevel, W.levelBase, '不传时默认 levelBase=2');
  bLow = new Battle(cfg, { seed: 33, mapId: cfg.MAP_ORDER[0], controllers: [null, null], minLevel: 1 });
  bHigh = new Battle(cfg, { seed: 33, mapId: cfg.MAP_ORDER[0], controllers: [null, null], minLevel: 5 });
  BL = bLow.boards[0]; BH = bHigh.boards[0];
  BL.wave = 1; BH.wave = 1;
  for (i = 0; i < 20; i++) {
    lv = bLow.rollEnemy(BL, false).level;
    assert.ok(lv === 1 || lv === 2, '最小等级 1 时第 1 波等级应为 1 或 2，实际 ' + lv);
    lv = bHigh.rollEnemy(BH, false).level;
    assert.ok(lv === 5 || lv === 6, '最小等级 5 时第 1 波等级应为 5 或 6，实际 ' + lv);
  }
  BL.wave = 20;
  assert.ok(bLow.rollEnemy(BL, false).level <= W.levelMax, '等级不应超过 levelMax');
  assert.strictEqual(new Battle(cfg, { seed: 33, mapId: cfg.MAP_ORDER[0], controllers: [null, null], minLevel: 0 }).minLevel, 1);
  assert.strictEqual(new Battle(cfg, { seed: 33, mapId: cfg.MAP_ORDER[0], controllers: [null, null], minLevel: 99 }).minLevel, W.levelMax);
});

// 2026-12-31 v0.6.76（用户裁决：搭档偏置最多 20%、天劫裁决选 B「后段陡增、自然分胜负」）：
// 前 15 波每波血量 +4%，第 16 波起改用 hpRampPct 40%（让心被打光、在 21~28 波自然结束）。
test('对局节奏：每波血量 +4%，第 16 波起改用 hpRampPct 40%，关闭即回退', function () {
  var W = cfg.enemies.WAVES, b = plain(24), h13, h14, h15, h16, h17, h18, savedFrom, savedPct, savedStep;
  assert.strictEqual(W.hpStepPct, 4, '前段每波血量 +4%');
  assert.strictEqual(W.hpRampFromWave, 16, '第 16 波起进入后段成长');
  assert.strictEqual(W.hpRampPct, 40, '第 16 波起每波血量 +40%');
  // 用 6 级「其他」精英（血量基数大，取整误差小）验倍率
  h13 = b.enemyBaseHp(13, 6, 240);
  h14 = b.enemyBaseHp(14, 6, 240);
  h15 = b.enemyBaseHp(15, 6, 240);
  h16 = b.enemyBaseHp(16, 6, 240);
  h17 = b.enemyBaseHp(17, 6, 240);
  h18 = b.enemyBaseHp(18, 6, 240);
  assert.ok(h14 / h13 > 1.02 && h14 / h13 < 1.07, '第 14 波仍是 +4%，实际 ' + (h14 / h13).toFixed(3));
  assert.ok(h15 / h14 > 1.02 && h15 / h14 < 1.07, '第 15 波仍是 +4%，实际 ' + (h15 / h14).toFixed(3));
  assert.ok(h16 / h15 > 1.33 && h16 / h15 < 1.47, '第 16 波改用 +40%，实际 ' + (h16 / h15).toFixed(3));
  assert.ok(h17 / h16 > 1.33 && h17 / h16 < 1.47, '第 17 波继续 +40%，实际 ' + (h17 / h16).toFixed(3));
  assert.ok(h18 / h17 > 1.33 && h18 / h17 < 1.47, '第 18 波继续 +40%，实际 ' + (h18 / h17).toFixed(3));
  // 关掉后段成长就全程按 hpStepPct（缓存键必须认这两个值，不能读到旧倍率）
  savedFrom = W.hpRampFromWave; savedPct = W.hpRampPct; savedStep = W.hpStepPct;
  try {
    W.hpRampFromWave = 0; W.hpRampPct = 0;
    h15 = b.enemyBaseHp(15, 6, 240);
    h16 = b.enemyBaseHp(16, 6, 240);
    assert.ok(h16 / h15 > 1.02 && h16 / h15 < 1.07, '关闭后回到 +4%，实际 ' + (h16 / h15).toFixed(3));
    // 改 hpStepPct 也必须让缓存失效（旧缓存按 4% 算的不能复用）
    W.hpStepPct = 20;
    h15 = b.enemyBaseHp(15, 6, 240);
    h16 = b.enemyBaseHp(16, 6, 240);
    assert.ok(h16 / h15 > 1.15 && h16 / h15 < 1.25, '改 hpStepPct 后应按新值重新算，实际 ' + (h16 / h15).toFixed(3));
  } finally {
    W.hpRampFromWave = savedFrom; W.hpRampPct = savedPct; W.hpStepPct = savedStep;
  }
});

test('整局 15 分钟硬上限：到 18000 帧还没分出胜负就按裁决规则结束', function () {
  var W = cfg.enemies.WAVES, b = noWaves(plain(29, 'julu'));
  assert.strictEqual(W.maxTicks, 18000, '整局硬上限应为 18000 帧 = 15 分钟');
  b.tick = W.maxTicks - 1;
  b.step();
  assert.ok(b.ended, '到 15 分钟必须结束');
  assert.strictEqual(b.result.reason, 'final', '走天劫裁决（remaining hearts → kills → dealt → earned）');
  // 还没到 15 分钟、也没到第 30 波时不应被这条规则提前结束
  var b2 = noWaves(plain(29, 'julu'));
  b2.tick = 1000;
  b2.step();
  assert.ok(!b2.ended, '没到 15 分钟不应被硬上限结束');
});

// 2026-12-31 v0.6.76：搭档偏置降到 20% 后，开局一手可能全是名字字（不能打、也不能直接卖），
// 电脑以前会把字全扔到场上去挨打、又凑不够钱再征兵，三波就输。现在它会先把字落到场上再撤掉换钱重新征兵。
test('电脑开局一手全是名字字：会卖字换钱重新征兵，不会空场等死', function () {
  var b = noWaves(ais(88, 'julu')), B = b.boards[0], i, k, sold = false, summoned = false;
  clearUnits(B);
  B.gold = 10; B.summons = 1;   // 下一次征兵要 12 馒头（10 + 2×1），手上只有 10
  B.bench = [char('刘'), char('马'), char('黄'), char('赵'), char('张')];
  for (i = 0; i < 900 && !summoned; i++) {
    b.step();
    for (k = 0; k < b.events.length; k++) {
      if (b.events[k].b !== 0) continue;
      if (b.events[k].t === 'sell') sold = true;
      if (b.events[k].t === 'summon') summoned = true;
    }
    b.events.length = 0;
  }
  assert.ok(sold, '场上没有能打的单位时，电脑应撤掉名字字换钱');
  assert.ok(summoned, '凑够钱后电脑应重新征兵');
});

test('武器决定武将攻击力和射程，品质加攻', function () {
  var b = noWaves(plain(24)), B = b.boards[0], c, u, st;
  clearUnits(B);
  c = freeCells(B)[0];
  u = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  st = unitStats(cfg, u);
  assert.strictEqual(st.dmg, cfg.units.WEAPONS.longdan.atk);
  u.weaponQuality = 'gold';
  st = unitStats(cfg, u);
  assert.strictEqual(st.dmg, cfg.units.WEAPONS.longdan.atk + 4);
  assert.strictEqual(unitStats(cfg, u).range, cfg.units.HEROES.zhaoyun.range);
});

test('换装武器：攻击力/技能/射程随装备走，默认专属武器仍用武将新技能', function () {
  var b = noWaves(plain(24)), B = b.boards[0], c, u, st, u2, st2;
  clearUnits(B);
  c = freeCells(B)[0];
  // 黄忠默认落日弓：专属武器 → 武将新技能 skyScatter，弓射程 3000
  u = B.addUnit({ kind: 'hero', hero: 'huangzhong', level: 1, cell: c, weapon: 'luori', weaponQuality: 'white' });
  st = unitStats(cfg, u);
  assert.strictEqual(st.skill.kind, 'skyScatter');
  assert.strictEqual(st.range, 3000);
  // 换装非专属霸王弓：攻击力 6，射程仍按弓 3000。
  // 2026-12-26 v3：霸王弓改原版「每击中 50% 弹射」——按几率触发的武器技能走 proc，不占液面（st.skill 为空）
  c = freeCells(B)[0];
  u2 = B.addUnit({ kind: 'hero', hero: 'huangzhong', level: 1, cell: c, weapon: 'bawang', weaponQuality: 'white' });
  st2 = unitStats(cfg, u2);
  assert.strictEqual(st2.dmg, cfg.units.WEAPONS.bawang.atk);
  assert.strictEqual(st2.skill, null);
  assert.strictEqual(st2.proc.kind, cfg.units.WEAPONS.bawang.skill.kind);
  assert.strictEqual(st2.proc.kind, 'ricochet');
  assert.strictEqual(st2.range, 3000);
  // 张飞换装剑类倚天剑：射程跟着变 1000，武器技能改用剑类通用的 swordart（每攻击 10 次；动作分镜仍在表现层用 ha_zhangfei）
  c = freeCells(B)[0];
  var u3 = B.addUnit({ kind: 'hero', hero: 'zhangfei', level: 1, cell: c, weapon: 'yitian', weaponQuality: 'white' });
  var st3 = unitStats(cfg, u3);
  assert.strictEqual(st3.skill.kind, 'swordart');
  assert.strictEqual(st3.skill.every, 10);
  assert.strictEqual(st3.range, 1000);
});

test('武将杀敌升级，技能按攻击次数触发', function () {
  var b = noWaves(plain(25)), B = b.boards[0], c = freeCells(B)[0], u, i, sk = 0;
  clearUnits(B);
  u = B.addUnit({ kind: 'hero', hero: 'machao', level: 1, cell: c, weapon: 'hutou', weaponQuality: 'white' });
  u.cd = 0;
  b.spawnEnemy(B, b.rollEnemy(B, false));
  var e = B.enemies[0];
  e.x = (c % 8) * 1000 + 500; e.y = Math.floor(c / 8) * 1000 + 500 - 700; e.hp = 500; e.maxHp = 500; e.dist = 500;
  var orig = b.emit, fired = 0;
  b.emit = function (ev) { if (ev.t === 'skill') sk++; if (ev.t === 'shoot') fired++; orig.call(b, ev); };
  for (i = 0; i < 300 && !sk; i++) { u.cd = 0; b.unitAct(B, u); resolve(b, 40, B); }
  assert.ok(fired > 0, '武将应当出手');
  assert.ok(sk > 0, '武将应当放技能');
  // 杀敌得经验
  var expBefore = u.exp;
  b.hit(B, e, 9999, u);
  assert.ok(u.exp > expBefore || u.level > 1, '武将杀敌应当得经验');
});

test('2026-12-27 经验参考原版：击杀 +1.0、助攻 +0.1（0.1 精度），升下一级需 10×等级 经验；技能说明写当前伤害', function () {
  var b = noWaves(plain(25)), B = b.boards[0], cells = freeCells(B), u1, u2, u3, tr, e;
  clearUnits(B);
  u1 = B.addUnit({ kind: 'hero', hero: 'zhangbao', level: 1, cell: cells[0], weapon: 'diangang', weaponQuality: 'white' });
  u2 = B.addUnit({ kind: 'hero', hero: 'guanxing', level: 1, cell: cells[1], weapon: 'diangang', weaponQuality: 'white' });
  u3 = B.addUnit({ kind: 'hero', hero: 'guanping', level: 1, cell: cells[2], weapon: 'gouliang', weaponQuality: 'white' });
  tr = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: cells[3] });
  b.spawnEnemy(B, b.rollEnemy(B, false));
  e = B.enemies[0];
  e.hp = 100; e.maxHp = 100; e.dist = 500; e.x = 500; e.y = 500;
  b.hit(B, e, 10, u1);          // 张苞打了 10（没死）
  b.hit(B, e, 10, u2);          // 关兴也打了 10（没死）
  b.hit(B, e, 9999, u1);        // 张苞击杀
  assert.strictEqual(u1.exp, 10, '击杀者 +1.0 经验（存成整数 10）');
  assert.strictEqual(u2.exp, 1, '打过它的其他武将（助攻）+0.1 经验（存成整数 1）');
  assert.strictEqual(u3.exp, 0, '没打过它的武将不得经验');
  // 升级：Lv.1 升 Lv.2 需 10.0 经验（100）；差 1 点时补上击杀应升级并结转余数
  u2.exp = 95;
  b.spawnEnemy(B, b.rollEnemy(B, false));
  e = B.enemies[0]; e.hp = 10; e.maxHp = 10; e.dist = 500; e.x = 500; e.y = 500;
  b.hit(B, e, 9999, u2);
  assert.strictEqual(u2.level, 2, '攒够 10.0 经验升到 2 级');
  assert.strictEqual(u2.exp, 5, '升级后结转余数（95 + 10 - 100 = 5）');
  // 三个武将都打过、由小兵补刀：没有击杀者，但打过它的武将各得 0.1 助攻经验
  u1.exp = 0; u2.exp = 0; u3.exp = 0;
  b.spawnEnemy(B, b.rollEnemy(B, false));
  e = B.enemies[0]; e.hp = 100; e.maxHp = 100; e.dist = 500; e.x = 500; e.y = 500;
  b.hit(B, e, 10, u1); b.hit(B, e, 10, u2); b.hit(B, e, 10, u3);
  b.hit(B, e, 9999, tr);
  assert.strictEqual(u1.exp, 1, '小兵击杀时，打过它的武将也得 0.1 助攻经验');
  assert.strictEqual(u2.exp, 1, '助攻 0.1（第二个武将）');
  assert.strictEqual(u3.exp, 1, '助攻 0.1（第三个武将）');
  // 界面主动技能说明：按当前攻击力 / 间隔算出当前伤害（与结算公式一致）
  var st = unitStats(cfg, u1);
  var dsc = battleMod.skillDescFor(cfg, 'zhangbao', st.dmg, st.cd);
  assert.ok(dsc.indexOf('每下 ' + Math.floor(st.dmg * 100 / 100) + ' 伤害') >= 0, '张苞三连刺每下当前伤害：' + dsc);
  var dsc2 = battleMod.skillDescFor(cfg, 'lvbu', 24, 15);
  assert.ok(dsc2.indexOf('36 伤害') >= 0, '吕布攻击力 24 时三段每段 36 伤害：' + dsc2);
  assert.ok(battleMod.skillDescFor(cfg, 'dianwei', 20, 10).indexOf('200 伤害') >= 0, '典韦 500%攻击力×攻速 按 20/10 帧算 200 伤害');
  assert.ok(battleMod.skillDescFor(cfg, 'masu', 6, 10).indexOf('不造成伤害') >= 0, '马谡攻心不造成伤害');
});

test('全部地图都能打完，并且有胜负', function () {
  cfg.MAP_ORDER.forEach(function (m) {
    var b = finish(ais(31, m));
    assert.ok(b.ended, m + ' 没能打完');
    assert.ok(b.result.winner === 0 || b.result.winner === 1 || b.result.winner === -1, m + ' 胜负不合法');
  });
});

test('电脑只下合法命令', function () {
  var s, b, i, cmds = 0, bad = 0;
  // 8×10 内嵌路径后每方开局只有 6 个白格、其余是荒地，电脑铺场慢得多；
  // 用 5 个种子 × 4500 帧（225 秒）取样，只要求真的下过一批命令、且没有一条被拒。
  for (s = 1; s <= 5; s++) {
    b = ais(s);
    // 直接在真实执行处统计：电脑（board 1）的命令有没有被规则拒绝过。
    // 不再拿"发命令之前的棋盘"去逐条预判——同一批命令是连着执行的，后一条可能依赖前一条。
    b.onCommandResult = function (bi, cmd, ok) {
      if (bi !== 1) return;
      cmds++;
      if (!ok) bad++;
    };
    for (i = 0; i < 4500 && !b.ended; i++) b.step();
  }
  assert.strictEqual(bad, 0, '电脑有 ' + bad + ' 条命令被规则拒绝');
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

test('2026-12-31 电脑新策略：栏里成对的字能拼将，满栏无空地无铲时会卖兵解卡', function () {
  var AI = require('../minigame/src/ai/opponent.js').AI;
  // ① 征兵栏里有一对能成将的字「赵」「云」：电脑应把它们放到相邻格，拼出赵云
  var b = noWaves(plain(41, 'julu')), B = b.boards[1], ai = new AI({ difficulty: 'normal' }, cfg), i;
  clearUnits(B);
  B.bench = [char('赵', 1), char('云', 1), null, null, null];
  B.gold = 0;
  for (i = 0; i < 80 && !B.hasHero('zhaoyun'); i++) { ai.decide(b, 1); b.step(); }
  assert.ok(B.hasHero('zhaoyun'), '电脑应能把栏里的「赵」「云」拼成赵云');

  // ② 征兵栏塞满 5 个凑不成的「张」、棋盘每个可放格都被占满（兵种/等级两两不同，没法自动合并）、手里没铲子：
  //    电脑必须卖一个兵腾出格子，否则永远动不了
  var b2 = noWaves(plain(42, 'julu')), B2 = b2.boards[1], ai2 = new AI({ difficulty: 'normal' }, cfg);
  var free = freeCells(B2), types = ['dao', 'gong', 'qiang', 'chui'], combos = [], k, lv, before;
  clearUnits(B2);
  for (k = 0; k < types.length; k++) for (lv = 1; lv <= 4; lv++) combos.push([types[k], lv]);
  free = freeCells(B2);
  assert.ok(free.length >= 2 && free.length <= 8, '巨鹿开局可放格应在 2~8 个之间，实际 ' + free.length);
  for (i = 0; i < free.length; i++) B2.addUnit({ kind: 'troop', type: combos[i][0], level: combos[i][1], cell: free[i] });
  B2.bench = [char('张', 1), char('张', 1), char('张', 1), char('张', 1), char('张', 1)];
  B2.gold = 0;
  before = B2.units.length;
  var issued = 0;
  for (i = 0; i < 10 && issued === 0; i++) issued = ai2.decide(b2, 1);   // 电脑有 6% 概率发呆，多试几次
  assert.ok(issued > 0, '卡死时电脑应下出卖兵命令');
  b2.step(); b2.step();
  assert.strictEqual(B2.units.length, before - 1, '应卖掉 1 个兵');
  assert.ok(freeCells(B2).length >= 1, '卖兵后应腾出至少 1 个空格');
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

// ---------- 2026-12-21 原版复刻：开局/经济/广告铲子 ----------
test('开局空营空盘：棋盘无兵、征兵栏空、20 馒头、3 心', function () {
  var b = plain(21), B = b.boards[0];
  assert.strictEqual(B.gold, 20, '开局 20 馒头');
  assert.strictEqual(B.hearts, 3, '开局 3 颗心');
  assert.strictEqual(B.units.length, 0, '开局棋盘应无兵');
  assert.strictEqual(B.bench.filter(Boolean).length, 0, '开局征兵栏应为空');
  assert.strictEqual(B.summonCost(), 10, '第一次征兵 10 馒头');
});

test('征兵栏全满时征兵不扣钱、不计数', function () {
  var b = noWaves(plain(22)), B = b.boards[0], i;
  for (i = 0; i < B.bench.length; i++) B.bench[i] = troop('dao', 1);
  B.gold = 100;
  var gold = B.gold, n = B.summons;
  assert.strictEqual(B.doSummon(b), 'full', '满栏应返回 full');
  assert.strictEqual(B.gold, gold, '满栏不应扣钱');
  assert.strictEqual(B.summons, n, '满栏不应计数');
  assert.strictEqual(b.would(0, { t: 'summon' }), 'full', '预判也应报满栏');
});

test('广告 2 把铲子：先填征兵栏空位，装不下的挖己方荒地，同 seed 可复现', function () {
  function runAd() {
    var b = noWaves(plain(23)), B = b.boards[0], log = [];
    var orig = b.emit;
    b.emit = function (ev) { log.push(ev.t + ':' + (ev.c === undefined ? '' : ev.c)); orig.call(b, ev); };
    // 只留 1 个征兵栏空位，其余填满 -> 1 把进栏、1 把挖地
    var i;
    for (i = 1; i < B.bench.length; i++) B.bench[i] = troop('dao', 1);
    var before = B.wasteCells().length;
    var done = B.grantAdShovels(b, 2);
    assert.strictEqual(done, 2, '应处理 2 把铲子');
    assert.strictEqual(B.bench[0].kind, 'shovel', '第 1 把应进征兵栏空位');
    assert.strictEqual(B.wasteCells().length, before - 1, '第 2 把应挖开一格荒地');
    return log.join('|');
  }
  assert.strictEqual(runAd(), runAd(), '同一 seed 的广告铲子结果必须完全一致');
});

test('击杀一个普通敌人正好 +1 馒头（Boss 也 +1）', function () {
  var b = noWaves(plain(24)), B = b.boards[0], g = B.gold;
  var e = { id: 900, hp: 1, maxHp: 1, speed: 0, x: 1000, y: 1000, dist: 0, gone: false, stun: 0, guard: 0, burn: 0, slowTicks: 0, slowPct: 0, hearts: 1, reward: 1, boss: false, code: 1 };
  b.hit(B, e, 5, null);
  assert.strictEqual(B.gold, g + 1, '普通敌人击杀 +1');
  var e2 = { id: 901, hp: 1, maxHp: 1, speed: 0, x: 2000, y: 1000, dist: 0, gone: false, stun: 0, guard: 0, burn: 0, slowTicks: 0, slowPct: 0, hearts: 3, reward: 1, boss: true, code: 1 };
  b.hit(B, e2, 5, null);
  assert.strictEqual(B.gold, g + 2, 'Boss 击杀也 +1');
});

// ---------- 2026-12-21 v0.6.10 审计修复：广告铲子数量固定 2 把 ----------
test('adShovel 命令固定只发 2 把铲子，忽略伪造的 n', function () {
  var b = plain(25), B = b.boards[0], i, before;
  // 征兵栏为空：伪造 n=99 也只进 2 把铲子，不会填满 5 格，也不挖地
  before = B.wasteCells().length;
  b.exec(0, { t: 'adShovel', n: 99 });
  assert.strictEqual(B.bench.filter(function (c) { return c && c.kind === 'shovel'; }).length, 2, '空栏应只进 2 把铲子');
  assert.strictEqual(B.wasteCells().length, before, '空栏能装下 2 把铲子时不应挖地');
  // 征兵栏全满：伪造 n=99 也只挖开 2 格荒地
  for (i = 0; i < B.bench.length; i++) B.bench[i] = troop('dao', 1);
  before = B.wasteCells().length;
  b.exec(0, { t: 'adShovel', n: 99 });
  assert.strictEqual(B.wasteCells().length, before - 2, '满栏也应只按 2 把铲子挖 2 格荒地');
});

// ---------- 2026-12-21 v0.6.10 审计修复：阵法不破坏开局空营 ----------
test('前 N 次征兵免费机制：开局仍空营空盘，前 2 次不扣馒头，第 3 次恢复原价', function () {
  var b = new Battle(cfg, {
    seed: 25, mapId: cfg.MAP_ORDER[0], controllers: [null, null]
  });
  var B = b.boards[0];
  B.mods.freeSummons = 2;
  assert.strictEqual(B.units.length, 0, '免费征兵不得在开局放兵');
  assert.strictEqual(B.bench.filter(Boolean).length, 0, '免费征兵不得在开局发卡（必须空营）');
  assert.strictEqual(B.mods.freeSummons, 2, '应记前 2 次征兵免费');
  assert.strictEqual(B.summonCost(), 0, '第 1 次征兵应免费');
  assert.strictEqual(B.doSummon(b), 'ok');
  assert.strictEqual(B.gold, 20, '第 1 次免费征兵不扣馒头');
  B.bench = [null, null, null, null, null];
  assert.strictEqual(B.summonCost(), 0, '第 2 次征兵也应免费');
  assert.strictEqual(B.doSummon(b), 'ok');
  assert.strictEqual(B.gold, 20, '第 2 次免费征兵不扣馒头');
  B.bench = [null, null, null, null, null];
  assert.strictEqual(B.summonCost(), cfg.eco.summonBaseCost + cfg.eco.summonStepCost * 2, '第 3 次恢复 14 馒头');
  assert.strictEqual(B.doSummon(b), 'ok');
  assert.strictEqual(B.gold, 6, '第 3 次征兵扣 14 馒头');
});

test('2026-12-23 新设计：无技能武将在战斗中不触发技能（黄盖/张苞/张郃等）', function () {
  ['huanggai', 'zhangbao', 'zhanghe', 'lvmeng', 'lidian', 'guanping', 'guanxing', 'huangzu'].forEach(function (id) {
    var b = noWaves(plain(31)), B = b.boards[0], c = freeCells(B)[0], u, e, fired = 0, orig = b.emit, i;
    clearUnits(B);
    u = B.addUnit({ kind: 'hero', hero: id, level: 1, cell: c, weapon: cfg.units.HEROES[id].weapon, weaponQuality: 'white' });
    b.spawnEnemy(B, b.rollEnemy(B, false));
    e = B.enemies[0];
    e.x = (c % 8) * 1000 + 500; e.y = Math.floor(c / 8) * 1000 + 500 - 700;
    e.hp = 9999; e.maxHp = 9999; e.dist = 500;
    b.emit = function (ev) { if (ev.t === 'skill') fired++; orig.call(b, ev); };
    for (i = 0; i < 120; i++) { u.cd = 0; b.unitAct(B, u); }
    b.emit = orig;
    assert.strictEqual(fired, 0, id + ' 技能：暂无，不应触发技能');
  });
});

// ---------- 2026-12-23 v0.6.20 新设计武将规则回归 ----------
function oneEnemy(b, B, cx, cy, hp) {
  b.spawnEnemy(B, b.rollEnemy(B, false));
  var e = B.enemies[B.enemies.length - 1];
  e.x = cx; e.y = cy; e.hp = hp || 99999; e.maxHp = hp || 99999; e.dist = 500;
  return e;
}
function skillSpeed(st, pct) { return Math.max(1, Math.floor(st.dmg * pct * 2000 / (10000 * st.cd))); }
test('新设计：刘备普攻范围伤害 + 仁德让全体敌人移速 -80% 持续 5 秒', function () {
  var b = noWaves(plain(41)), B = b.boards[0], c, u, e1, e2, cx, cy, h1, h2;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'liubei', level: 1, cell: c, weapon: 'xuanyuan', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700); e2 = oneEnemy(b, B, cx + 500, cy - 700);
  h1 = e1.hp; h2 = e2.hp;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 40, B);
  assert.ok(e1.hp < h1 && e2.hp < h2, '刘备普通攻击应造成范围伤害（目标及其周围敌人一起掉血）');
  u.hits = cfg.units.HERO_SKILLS.liubei.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 40, B);
  assert.strictEqual(e1.slowPct, 80, '仁德应减速 80%');
  assert.ok(e1.slowTicks >= 99 && e2.slowTicks >= 99, '仁德持续 5 秒（100 帧）并作用于所有敌人');
});
test('2026-12-24 关羽：普攻范围伤害 + 技能令小兵僵直、Boss≥50% 重创、<50% 直接斩首', function () {
  var b = noWaves(plain(42)), B = b.boards[0], c, u, e1, e2, boss, cx, cy, sk = 0, orig = b.emit, h1, h2, st;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'guanyu', level: 1, cell: c, weapon: 'qinglong', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700); e2 = oneEnemy(b, B, cx + 450, cy - 700);
  // Boss 放到普攻射程/溅射之外，避免普攻干扰技能伤害读数（技能取将全图锁定）
  boss = oneEnemy(b, B, cx + 1800, cy - 800, 1000);
  boss.boss = true; boss.char = '将';
  b.emit = function (ev) { if (ev.t === 'skill' && ev.k === 'warlordKill') sk++; orig.call(b, ev); };
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 20, B);
  assert.ok(e1.hp < 99999 && e2.hp < 99999, '关羽普攻应范围伤害');
  assert.strictEqual(boss.hp, 1000, 'Boss 在普攻范围外');
  st = unitStats(cfg, u);
  u.hits = cfg.units.HERO_SKILLS.guanyu.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 8, B);            // 第二次普攻落地（第 6 帧）→ 触发技能抬手；此时技能尚未落刀
  h1 = e1.hp; h2 = e2.hp;
  resolve(b, 14, B);           // 僵直波（+4 帧）与关字取将（+12 帧）落下
  b.emit = orig;
  assert.ok(sk >= 1, '应触发关羽技能');
  assert.ok(e1.freeze > 0 && e2.freeze > 0, '全体小兵应被僵直（freeze>0）');
  assert.strictEqual(boss.freeze || 0, 0, 'Boss/将不僵直');
  assert.ok(boss.hp / 1000 >= 0.5, '前置：Boss 仍≥50% 血量');
  assert.strictEqual(boss.hp, 1000 - Math.floor(st.dmg * 3), 'Boss 当前血量≥50% 时应受 300% 攻击力重创');
  assert.strictEqual(e1.hp, h1, '有将时关字直取武将，小兵只僵直不受伤');
  assert.strictEqual(e2.hp, h2, '有将时小兵只僵直不受伤');

  // 血量 <50% 直接秒杀（不同 Boss：一局只有一个将时用新局）
  var b2 = noWaves(plain(142)), B2 = b2.boards[0], c2, u2, boss2, c2x, c2y;
  clearUnits(B2);
  c2 = freeCells(B2)[0]; c2x = (c2 % 8) * 1000 + 500; c2y = Math.floor(c2 / 8) * 1000 + 500;
  u2 = B2.addUnit({ kind: 'hero', hero: 'guanyu', level: 1, cell: c2, weapon: 'qinglong', weaponQuality: 'white' });
  boss2 = oneEnemy(b2, B2, c2x, c2y - 900, 1000); boss2.hp = 499; boss2.boss = true; boss2.char = '将';
  u2.hits = cfg.units.HERO_SKILLS.guanyu.every - 1;
  u2.cd = 0; b2.unitAct(B2, u2);
  resolve(b2, 20, B2);
  assert.ok(boss2.hp <= 0 || boss2.gone, 'Boss 当前血量<50% 应被直接斩首');
});

test('2026-12-24 关羽：无将时对身边 1.6 格小兵群范围斩，远处小兵只僵直', function () {
  var b = noWaves(plain(143)), B = b.boards[0], c, u, e1, e2, e3, cx, cy, st, per;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'guanyu', level: 1, cell: c, weapon: 'qinglong', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700);
  e2 = oneEnemy(b, B, cx + 800, cy - 700);
  e3 = oneEnemy(b, B, cx + 2200, cy - 700);
  st = unitStats(cfg, u); per = Math.floor(st.dmg * 3);
  u.hits = cfg.units.HERO_SKILLS.guanyu.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 8, B);            // 普攻落地触发技能抬手；先记下普攻后的血量，隔离技能伤害
  var a1 = e1.hp, a2 = e2.hp, a3 = e3.hp;
  resolve(b, 14, B);           // 技能落刀（+12 帧）
  assert.strictEqual(e1.hp, a1 - per, '范围内小兵受 300% 攻击力范围斩');
  assert.strictEqual(e2.hp, a2 - per, '范围内小兵受 300% 攻击力范围斩');
  assert.strictEqual(e3.hp, a3, '1.6 格以外的小兵不吃范围斩');
  assert.ok(e3.freeze > 0, '但全体小兵都被僵直');
  assert.ok(e1.freeze > 0 && e1.freeze <= 40, '僵直时长 40 帧（2 秒）');
});

test('2026-12-24 关羽专武「单骑」：击杀+15%攻击/攻速 5 秒、可叠时长（上限 15 秒）、只装备青龙偃月刀生效', function () {
  var b = noWaves(plain(144)), B = b.boards[0], c, u, e, cx, cy, st0, st1;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'guanyu', level: 1, cell: c, weapon: 'qinglong', weaponQuality: 'white' });
  st0 = unitStats(cfg, u);
  e = oneEnemy(b, B, cx, cy - 700, 1);
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 20, B);
  assert.ok(e.hp <= 0 || e.gone, '敌人应被击杀');
  assert.ok(u.danqiTicks > 0 && u.danqiTicks <= 100, '击杀后进入单骑 5 秒（100 帧）：' + u.danqiTicks);
  st1 = unitStats(cfg, u);
  assert.ok(st1.dmg > st0.dmg && st1.dmg === Math.max(1, Math.floor(10 * 115 / 100)), '单骑攻击 +15%：' + st0.dmg + '→' + st1.dmg);
  assert.ok(st1.cd < st0.cd && st1.cd === Math.max(1, Math.floor(15 * 1000 / 1000 * (100 - 15) / 100)), '单骑攻速 +15%（间隔缩短）：' + st0.cd + '→' + st1.cd);
  // 再杀 1 个只叠时长，攻击/攻速不再叠乘
  u.danqiTicks = 80;
  var e2 = oneEnemy(b, B, cx, cy - 700, 1);
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 20, B);
  assert.ok(u.danqiTicks > 80 && u.danqiTicks <= 180, '多次击杀叠加持续时间（每杀 +5 秒）');
  assert.ok(u.danqiTicks <= 300, '单骑时长上限 15 秒（工作默认）');
  assert.strictEqual(unitStats(cfg, u).dmg, st1.dmg, '攻击力不随击杀继续叠加');
  // 时长上限
  u.danqiTicks = 295;
  var e3 = oneEnemy(b, B, cx, cy - 700, 1);
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 20, B);
  assert.ok(u.danqiTicks > 280 && u.danqiTicks <= 300, '叠到上限 15 秒为止：' + u.danqiTicks);
  // 非青龙偃月刀：击杀不给单骑
  var b2 = noWaves(plain(145)), B2 = b2.boards[0], c2, u2, e4, c2x, c2y;
  clearUnits(B2);
  c2 = freeCells(B2)[0]; c2x = (c2 % 8) * 1000 + 500; c2y = Math.floor(c2 / 8) * 1000 + 500;
  u2 = B2.addUnit({ kind: 'hero', hero: 'guanyu', level: 1, cell: c2, weapon: 'changdao', weaponQuality: 'white' });
  e4 = oneEnemy(b2, B2, c2x, c2y - 700, 1);
  u2.cd = 0; b2.unitAct(B2, u2);
  resolve(b2, 20, B2);
  assert.ok(e4.hp <= 0 || e4.gone, '应击杀敌人');
  assert.strictEqual(u2.danqiTicks || 0, 0, '非青龙偃月刀不触发单骑');
});

test('2026-12-24 张飞：普攻单体 + 丈八蛇矛全伤害 +50%（不显示提示文字）', function () {
  var b = noWaves(plain(43)), B = b.boards[0], c, u, e1, e2, cx, cy, st;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhangfei', level: 1, cell: c, weapon: 'zhangba', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700); e2 = oneEnemy(b, B, cx, cy - 1400);
  st = unitStats(cfg, u);
  assert.strictEqual(st.dmg, Math.floor(9 * cfg.units.heroMul[0] / 1000 * 150 / 100), '丈八蛇矛应使张飞伤害 +50%：' + st.dmg);
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 20, B);
  assert.strictEqual(e1.hp, 99999 - st.dmg, '普攻造成含 +50% 的伤害');
  assert.strictEqual(e2.hp, 99999, '张飞普攻是单体，只打首个敌人（不溅射/不贯穿）');
});

test('2026-12-24 张飞：怒吼范围伤害，击杀直接死，存活余敌眩晕 2 秒（40 帧，从命中瞬间起）', function () {
  var b = noWaves(plain(146)), B = b.boards[0], c, u, e1, e2, e3, cx, cy, st, per, h3;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhangfei', level: 1, cell: c, weapon: 'zhangba', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700, 5);            // 1.0 格内：会被秒
  e2 = oneEnemy(b, B, cx + 900, cy - 1200);        // 1.5 格内：存活 → 眩晕
  e3 = oneEnemy(b, B, cx + 2400, cy - 700);        // 2.5 格外：不受影响
  st = unitStats(cfg, u); per = Math.floor(st.dmg * 1.5); h3 = e3.hp;
  u.hits = cfg.units.HERO_SKILLS.zhangfei.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 10, B);
  assert.ok(e1.hp <= 0 || e1.gone, '被怒吼打死的敌人直接死');
  assert.strictEqual(e2.hp, 99999 - per, '存活敌人受到 150% 攻击力伤害（已含丈八蛇矛 +50%）');
  assert.ok(e2.stun > 0 && e2.stun <= 40, '存活余敌眩晕 2 秒（40 帧）：' + e2.stun);
  assert.strictEqual(e3.hp, h3, '1.8 格以外的敌人不受怒吼影响');
  assert.strictEqual(e3.stun, 0, '范围外不眩晕');
});

test('2026-12-24 张飞 Lv5 雷蛇：阿斗只剩 1 心时清场一次，含将/Boss，每局仅限一次', function () {
  var b = noWaves(plain(147)), B = b.boards[0], c, u, e1, boss, e2, cx, cy, evs = [], orig = b.emit;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhangfei', level: 5, cell: c, weapon: 'zhangba', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 1200);
  boss = oneEnemy(b, B, cx + 600, cy - 2200, 99999); boss.boss = true; boss.char = '将';
  b.emit = function (ev) { if (ev.t === 'skill' && ev.k === 'thunderSnake') evs.push(ev); orig.call(b, ev); };
  B.hearts = 2;
  b.tryThunder(B);
  assert.ok(!B.thunderUsed && e1.hp > 0, '还有 2 心（未危急）时不触发');
  B.hearts = 1;
  b.tryThunder(B);
  assert.ok(B.thunderUsed, '阿斗只剩 1 心时触发雷蛇');
  assert.strictEqual(evs.length, 1, '应发出一次 thunderSnake 技能事件');
  assert.ok(evs[0].path && evs[0].path.length >= 2 && evs[0].pts && evs[0].pts.length === 2, '雷蛇事件应带路径与敌人落点');
  assert.ok(e1.hp <= 0 || e1.gone, '路径上小兵被毁灭');
  assert.ok(boss.hp <= 0 || boss.gone, '将/Boss 同样被毁灭');
  // 第二次：不再触发
  e2 = oneEnemy(b, B, cx, cy - 900);
  B.hearts = 1;
  b.tryThunder(B);
  assert.strictEqual(evs.length, 1, '全局仅限一次');
  assert.ok(e2.hp > 0 && !e2.gone, '已用过后不再清场');
  b.emit = orig;
});

test('2026-12-24 张飞 Lv5 雷蛇触发条件：必须满 5 级且装备丈八蛇矛', function () {
  var b = noWaves(plain(148)), B = b.boards[0], c, cx, cy, e;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  B.addUnit({ kind: 'hero', hero: 'zhangfei', level: 4, cell: c, weapon: 'zhangba', weaponQuality: 'white' });
  e = oneEnemy(b, B, cx, cy - 900);
  B.hearts = 1;
  b.tryThunder(B);
  assert.ok(!B.thunderUsed && e.hp > 0, '4 级张飞不触发雷蛇');
  var b2 = noWaves(plain(149)), B2 = b2.boards[0], c2, c2x, c2y, e2;
  clearUnits(B2);
  c2 = freeCells(B2)[0]; c2x = (c2 % 8) * 1000 + 500; c2y = Math.floor(c2 / 8) * 1000 + 500;
  B2.addUnit({ kind: 'hero', hero: 'zhangfei', level: 5, cell: c2, weapon: 'daji', weaponQuality: 'white' });
  e2 = oneEnemy(b2, B2, c2x, c2y - 900);
  B2.hearts = 1;
  b2.tryThunder(B2);
  assert.ok(!B2.thunderUsed && e2.hp > 0, '未装备丈八蛇矛不触发雷蛇');
});
test('2026-12-24 马超普攻：金枪贯穿直线射程内敌人，射程与枪兵一致（2000）', function () {
  var b = noWaves(plain(43)), B = b.boards[0], c, cx, cy, u, e1, e2, e3, st;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'machao', level: 1, cell: c, weapon: 'hutou', weaponQuality: 'white' });
  st = unitStats(cfg, u);
  assert.strictEqual(st.range, cfg.units.TROOPS.qiang.range, '马超射程应与枪兵一致');
  assert.strictEqual(st.range, 2000, '枪兵射程 2000');
  e1 = oneEnemy(b, B, cx, cy - 700, 500);
  e2 = oneEnemy(b, B, cx, cy - 1400, 500);
  e3 = oneEnemy(b, B, cx, cy - 2900, 500);
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 20, B);
  assert.strictEqual(e1.hp, 500 - st.dmg, '射程内近处敌人应被贯穿命中一次');
  assert.strictEqual(e2.hp, 500 - st.dmg, '同行射程内第二个敌人同样被贯穿');
  assert.strictEqual(e3.hp, 500, '射程外敌人不受伤');
});
test('2026-12-24 马超：漫天长矛前3名350%其余100%攻击力*攻速，全体眩晕2秒，长矛数量随攻速增多', function () {
  var b = noWaves(plain(44)), B = b.boards[0], c, u, e, es = [], i, cx, cy, st, sk = cfg.units.HERO_SKILLS.machao, ev = null, orig = b.emit;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  b.emit = function (x) { if (x.t === 'skill' && x.k === 'skySpears') ev = x; orig.call(b, x); };
  u = B.addUnit({ kind: 'hero', hero: 'machao', level: 1, cell: c, weapon: 'hutou', weaponQuality: 'white' });
  var dists = [1500, 1200, 900, 600, 300];
  for (i = 0; i < 5; i++) {
    e = oneEnemy(b, B, cx + 2000 + i * 100, cy - 1200 - i * 300, 5000);
    e.maxHp = 5000; e.dist = dists[i]; es.push(e);
  }
  st = unitStats(cfg, u);
  b.castSkill(B, u, st, sk, null);
  resolve(b, 12, B);
  var top = skillSpeed(st, 350), other = skillSpeed(st, 100);
  assert.ok(ev, '应发出 skySpears 技能事件');
  assert.strictEqual(ev.topN, 3, '事件应标明前3名');
  assert.strictEqual(ev.count, 8, 'Lv1 攻速应显示 8 支漫天长矛');
  assert.strictEqual(ev.pts.length, 5);
  for (i = 0; i < 5; i++) {
    assert.strictEqual(es[i].hp, 5000 - (i < 3 ? top : other), (i < 3 ? '前3名应吃350%' : '其余应吃100%') + '攻击力*攻速伤害');
    assert.ok(es[i].stun >= 40, '所有敌人眩晕 2 秒');
  }
  // Lv5 攻速更快（cd 更小）→ 显示的漫天长矛更多
  var b2 = noWaves(plain(45)), B2 = b2.boards[0], c2, u2, cx2, cy2, e2, ev2 = null, o2 = b2.emit;
  clearUnits(B2);
  c2 = freeCells(B2)[0]; cx2 = (c2 % 8) * 1000 + 500; cy2 = Math.floor(c2 / 8) * 1000 + 500;
  b2.emit = function (x) { if (x.t === 'skill' && x.k === 'skySpears') ev2 = x; o2.call(b2, x); };
  u2 = B2.addUnit({ kind: 'hero', hero: 'machao', level: 5, cell: c2, weapon: 'hutou', weaponQuality: 'gold' });
  e2 = oneEnemy(b2, B2, cx2, cy2 - 700);
  var st2 = unitStats(cfg, u2);
  b2.castSkill(B2, u2, st2, sk, null);
  resolve(b2, 12, B2);
  assert.ok(ev2, 'Lv5 应发出 skySpears 事件');
  assert.strictEqual(ev2.count, 22, 'Lv5 攻速更快应显示 22 支长矛');
  assert.ok(ev2.count > ev.count, '攻速越高显示长矛越多');
  assert.strictEqual(e2.hp, 99999 - skillSpeed(st2, 350), '唯一敌人属于前3名吃350%');
  assert.ok(e2.stun >= 40, 'Lv5 同样眩晕 2 秒');
  b.emit = orig; b2.emit = o2;
});
test('2026-12-24 马超专武「拒敌枪阵」：每8次命中普攻触发，三枪兵同级只打未越过的迎面敌人，持续5秒，升级同步', function () {
  var b = noWaves(plain(46)), B = b.boards[0], c, u, st, cx, cy, eFront, eMid, eFar, eNear, eHit, array, i, evs = [], orig = b.emit, p = cfg.units.WEAPONS.hutou.passive;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  b.emit = function (x) { evs.push(x); orig.call(b, x); };
  u = B.addUnit({ kind: 'hero', hero: 'machao', level: 1, cell: c, weapon: 'hutou', weaponQuality: 'white' });
  st = unitStats(cfg, u);
  eHit = oneEnemy(b, B, cx, cy - 700); eHit.dist = 500;
  eFar = oneEnemy(b, B, cx + 2000, cy - 700); eFar.dist = 1300;
  eMid = oneEnemy(b, B, cx + 3000, cy - 700); eMid.dist = 1900;
  eFront = oneEnemy(b, B, cx + 4000, cy - 700); eFront.dist = 2500;
  eNear = oneEnemy(b, B, cx + 5000, cy - 700); eNear.dist = 100;
  u.judiHits = p.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 20, B);
  assert.strictEqual(B.spearArrays.length, 1, '第 8 次命中普攻应触发枪阵');
  assert.strictEqual(u.judiHits, 0, '触发后充能清零');
  array = B.spearArrays[0];
  assert.strictEqual(array.level, 1, '枪兵初始等级=马超等级');
  var total = b.map.pathLen[0];
  assert.strictEqual(array.dist, Math.min(total, eFront.dist + 1000), '枪阵应放在最前敌人前方 1000（1格）');
  // 转角方向：若枪阵刚好落在路径拐点，三杆枪应朝“来路”（迎面敌人方向），不能朝拐弯后的下一段
  var ptsP = b.map.paths[0], accP = 0, cornerD = -1, prevSx = 0, prevSy = 0, kk, segD;
  for (kk = 0; kk + 2 < ptsP.length; kk++) {
    segD = Math.abs(ptsP[kk + 1][0] - ptsP[kk][0]) + Math.abs(ptsP[kk + 1][1] - ptsP[kk][1]);
    accP += segD;
    if ((ptsP[kk + 1][0] !== ptsP[kk][0]) !== (ptsP[kk + 2][0] !== ptsP[kk + 1][0])) {
      cornerD = accP;
      prevSx = ptsP[kk + 1][0] > ptsP[kk][0] ? 1 : (ptsP[kk + 1][0] < ptsP[kk][0] ? -1 : 0);
      prevSy = ptsP[kk + 1][1] > ptsP[kk][1] ? 1 : (ptsP[kk + 1][1] < ptsP[kk][1] ? -1 : 0);
      break;
    }
  }
  if (cornerD > 1000) {
    var bC = noWaves(plain(47)), BC = bC.boards[0], cC = freeCells(BC)[0], uC, eC;
    clearUnits(BC);
    uC = BC.addUnit({ kind: 'hero', hero: 'machao', level: 1, cell: cC, weapon: 'hutou', weaponQuality: 'white' });
    eC = oneEnemy(bC, BC, 2000, 2000); eC.dist = cornerD - 1000;
    assert.ok(bC.summonJudi(BC, uC, p), '转角枪阵应可召唤');
    var aC = BC.spearArrays[0];
    if (aC.dist === cornerD) assert.ok(aC.dx * prevSx + aC.dy * prevSy > 0, '转角处枪阵方向应朝来路（迎面敌人）');
  }
  assert.strictEqual(array.ticks, 100, '枪阵初始持续 100 帧=5秒');
  // 立即判定一次：迎面且射程内（2格+半格 REACH=2500）的敌军被三枪兵合击，已越过/太远的不管
  b.updateSpearArrays(B);
  var q1 = unitStats(cfg, { kind: 'troop', type: 'qiang', level: 1 }, B.mods, B.talents);
  var dmg1 = q1.dmg * 3;
  assert.strictEqual(eFront.hp, 99999 - dmg1, '最前敌人（阵后1格）应受3名枪兵合击');
  assert.strictEqual(eMid.hp, 99999 - dmg1, '阵后1.6格的迎面敌人受击');
  // 2026-12-27：马超普攻改为「圆形射程内最靠前」——圆内的 eFar（斜角 2.12 格、dist 1300）既是普攻目标也吃枪阵
  assert.strictEqual(eFar.hp, 99999 - dmg1 - st.dmg, '阵后2.2格的迎面敌人受枪阵合击，并吃马超本次普攻');
  assert.strictEqual(eHit.hp, 99999, 'eHit 在斜角且不是最前，既不吃普攻也不在枪阵射程内');
  assert.strictEqual(eNear.hp, 99999, '超出枪阵射程的远处敌人不受击');
  assert.ok(array.stabT > 0 && array.cd > 0, '攻击后应有穿刺动画进度与冷却');
  // 敌人越过枪阵（dist >= 阵位）后不再理它；未越过的继续受击
  array.cd = 0; array.stabT = 0;
  var frontHp = eFront.hp, midHp = eMid.hp;
  eFront.dist = array.dist;
  b.updateSpearArrays(B);
  assert.strictEqual(eFront.hp, frontHp, '越过枪阵的敌人不再被攻击');
  assert.ok(eMid.hp < midHp, '尚未越过的敌人继续被攻击');
  // 马超升级后枪兵同步升级（3级枪兵伤害）
  u.level = 3; array.cd = 0; array.stabT = 0;
  var q3 = unitStats(cfg, { kind: 'troop', type: 'qiang', level: 3 }, B.mods, B.talents);
  var farHp = eFar.hp;
  b.updateSpearArrays(B);
  assert.strictEqual(array.level, 3, '马超升级后枪阵等级应同步');
  assert.strictEqual(eFar.hp, farHp - q3.dmg * 3, '枪兵等级与马超一致（3级枪兵伤害）');
  // 持续 5 秒：新枪阵经过 99 帧仍在，第 100 帧消失
  u.level = 1;
  assert.ok(b.summonJudi(B, u, p), '可重新召唤枪阵');
  array = B.spearArrays[0];
  assert.strictEqual(array.ticks, 100);
  for (i = 0; i < 99; i++) b.updateSpearArrays(B);
  assert.strictEqual(B.spearArrays.length, 1, '99 帧（4.95秒）时枪阵仍在');
  b.updateSpearArrays(B);
  assert.strictEqual(B.spearArrays.length, 0, '100 帧（5秒）后枪阵消失');
  assert.ok(evs.some(function (x) { return x.t === 'judi'; }), '应发出枪阵召唤事件');
  assert.ok(evs.some(function (x) { return x.t === 'judiStab'; }), '应发出枪阵穿刺命中事件');
  // 期间马超正常攻击不受影响：普攻后照常进入冷却
  u.cd = 0; u.hits = 0;
  var dummy = oneEnemy(b, B, cx, cy - 700); dummy.dist = 100;
  b.unitAct(B, u);
  assert.ok(u.cd > 0, '枪阵存在/触发期间马超仍可正常普攻');
  b.emit = orig;
});
test('新设计：黄忠对天散射对每个敌人造成 3 秒总伤害(攻击力*攻速)', function () {
  var b = noWaves(plain(45)), B = b.boards[0], c, u, e1, e2, cx, cy, st, expect, h2;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'huangzhong', level: 1, cell: c, weapon: 'luori', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700); e2 = oneEnemy(b, B, cx + 100, cy - 2000);
  st = unitStats(cfg, u); expect = skillSpeed(st, 300); h2 = e2.hp;
  u.hits = cfg.units.HERO_SKILLS.huangzhong.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 80, B);
  assert.ok(e1.hp < 99999 && e2.hp <= h2 - expect, '对天散射应命中每个敌人并造成 3 秒总伤害');
});
test('新设计：赵云七进七出 14 次、每次 150%攻击力*攻速', function () {
  var b = noWaves(plain(46)), B = b.boards[0], c, u, e1, cx, cy, st, per, expect;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700);
  st = unitStats(cfg, u); per = skillSpeed(st, 150); expect = per * 14;
  u.hits = cfg.units.HERO_SKILLS.zhaoyun.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 120, B);
  assert.ok(99999 - e1.hp >= expect, '七进七出应累计造成 14×150%攻击力*攻速 伤害：实际=' + (99999 - e1.hp) + ' 期望>=' + expect);
});
test('新设计：吕布连招 350%攻击力 伤害 + 低于 50% 血量斩杀', function () {
  var b = noWaves(plain(47)), B = b.boards[0], c, u, e1, e2, e3, cx, cy, st, expect;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'lvbu', level: 1, cell: c, weapon: 'fangtian', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx + 500, cy - 700, 100000);
  e2 = oneEnemy(b, B, cx - 500, cy - 700, 400); e2.maxHp = 1000; // 连招后低于 50% 血
  e3 = oneEnemy(b, B, cx, cy - 1300, 100000);
  st = unitStats(cfg, u); expect = Math.max(1, Math.floor(st.dmg * 3.5));
  u.hits = cfg.units.HERO_SKILLS.lvbu.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 60, B);
  assert.ok(100000 - e1.hp >= expect && 100000 - e3.hp >= expect, '吕布连招应对每个敌人造成 350%攻击力 伤害');
  assert.ok(e2.hp <= 0, '低于 50% 血量的敌人应被斩杀');
  assert.ok(e1.hp > 0, '健康敌人不应被斩杀');
});
test('新设计：张辽枪尖一落 + 骑兵虚影冲锋造成 1 秒眩晕和击退', function () {
  var b = noWaves(plain(48)), B = b.boards[0], c, u, e1, cx, cy, before;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhangliao', level: 1, cell: c, weapon: 'gouliang', weaponQuality: 'white' });
  e1 = oneEnemy(b, B, cx, cy - 700); e1.dist = 1500; e1.guard = 0;
  before = e1.dist;
  u.hits = cfg.units.HERO_SKILLS.zhangliao.every - 1;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 60, B);
  assert.ok(e1.stun >= 20, '骑兵冲锋应造成 1 秒眩晕（20 帧）');
  assert.ok(e1.dist < before, '骑兵冲锋应击退敌人：' + before + ' -> ' + e1.dist);
});

// ---------- 2026-12-23 v0.6.23 方案 A：命中与动画同步 ----------
test('方案A：普攻在命中帧才扣血，事件坐标取目标当时位置；提前死亡的目标跳过', function () {
  var b = noWaves(plain(51)), B = b.boards[0], c, cx, cy, u, e, evs = [], orig = b.emit;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  e = oneEnemy(b, B, cx, cy - 700, 99999);
  b.emit = function (ev) { evs.push(ev); orig.call(b, ev); };
  u.hits = 0; u.cd = 0; b.unitAct(B, u);
  assert.strictEqual(e.hp, 99999, '开火瞬间不应先扣血');
  assert.ok(evs.some(function (v) { return v.t === 'shoot' && v.ids && v.ids[0] === e.id && v.fx !== undefined && v.interval > 0; }), 'shoot 事件应带目标 id / 出手编号 / 攻击间隔');
  assert.ok(!evs.some(function (v) { return v.t === 'damage' || v.t === 'impact'; }), '命中前不应有伤害或命中事件');
  // 模拟目标在命中前走了几步：命中帧必须按它当时的新坐标结算、发事件
  e.x = cx + 66; e.y = cy - 640;
  resolve(b, 10, B);
  assert.ok(e.hp < 99999, '命中帧才扣血');
  var dmg = evs.filter(function (v) { return v.t === 'damage' && v.x === e.x && v.y === e.y; })[0];
  var imp = evs.filter(function (v) { return v.t === 'impact' && v.x === e.x && v.y === e.y; })[0];
  assert.ok(dmg, 'damage 事件坐标应是命中帧目标当前位置');
  assert.ok(imp && imp.fx !== undefined && imp.eid === e.id, 'impact 事件应带当前坐标与目标 id');
  // 提前死亡的目标：命中帧跳过，不再扣血/掉馒头/发命中事件
  var b2 = noWaves(plain(52)), B2 = b2.boards[0], c2, e2, evs2 = [], orig2 = b2.emit;
  clearUnits(B2);
  c2 = freeCells(B2)[0];
  u = B2.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c2, weapon: 'longdan', weaponQuality: 'white' });
  e2 = oneEnemy(b2, B2, (c2 % 8) * 1000 + 500, Math.floor(c2 / 8) * 1000 + 500 - 700, 99999);
  b2.emit = function (ev) { evs2.push(ev); orig2.call(b2, ev); };
  u.hits = 0; u.cd = 0; b2.unitAct(B2, u);
  e2.hp = 0;
  var g2 = B2.gold;
  resolve(b2, 10, B2);
  assert.ok(!evs2.some(function (v) { return v.t === 'impact' || v.t === 'damage'; }), '提前死亡的目标不应再收到命中');
  assert.strictEqual(B2.gold, g2, '提前死亡的目标不应掉馒头');
});

test('方案A：多段技能按各段特效落下帧分别结算（赵云七进七出不是一口气扣完）', function () {
  var b = noWaves(plain(53)), B = b.boards[0], c, u, e, ticks = [], orig = b.emit, i, hpAtCast;
  clearUnits(B);
  c = freeCells(B)[0];
  u = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  e = oneEnemy(b, B, (c % 8) * 1000 + 500, Math.floor(c / 8) * 1000 + 500 - 700, 99999);
  b.emit = function (ev) {
    if (ev.t === 'damage' && ev.n > 0) ticks.push(b.tick);
    orig.call(b, ev);
  };
  u.hits = cfg.units.HERO_SKILLS.zhaoyun.every - 1;
  u.cd = 0; b.unitAct(B, u);
  hpAtCast = e.hp;
  assert.strictEqual(hpAtCast, 99999, '技能触发瞬间不应一次性结算全部伤害');
  resolve(b, 120, B);
  var uniq = ticks.filter(function (v, idx) { return ticks.indexOf(v) === idx; });
  assert.ok(uniq.length >= 10, '七进七出应分多帧落下（实际落到 ' + uniq.length + ' 个不同逻辑帧）');
  assert.ok(e.hp < hpAtCast, '全部段落命中后目标应掉血');
  b.emit = orig;
});

test('2026-12-24 赵云：普攻同原版频繁 4 连刺、直线贯穿，射程与枪兵一致', function () {
  var b = noWaves(plain(54)), B = b.boards[0], c, cx, cy, u, e1, e2, e3, st;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  st = unitStats(cfg, u);
  assert.strictEqual(st.range, cfg.units.TROOPS.qiang.range, '赵云射程应与枪兵一致');
  assert.strictEqual(st.range, 2000, '枪兵射程 2000');
  e1 = oneEnemy(b, B, cx, cy - 700, 500);
  e2 = oneEnemy(b, B, cx, cy - 1400, 500);
  e3 = oneEnemy(b, B, cx, cy - 2900, 500);
  u.hits = 0; u.cd = 0;
  b.unitAct(B, u);
  assert.strictEqual(e1.hp, 500, '出手瞬间不应先扣血');
  resolve(b, 20, B);
  assert.strictEqual(e1.hp, 500 - st.dmg * 4, '近处敌人应被 4 连刺贯穿命中 4 次（每刺全额）');
  assert.strictEqual(e2.hp, 500 - st.dmg * 4, '同行射程内第二只敌人同样贯穿 4 次');
  assert.strictEqual(e3.hp, 500, '射程外的第三只敌人不应受伤');
});
test('2026-12-24 赵云专武「枪出如龙」：击杀 6 名触发，路径内全体受 200% 伤害，随后每秒 5% 最大生命灼烧 5 秒', function () {
  var b = noWaves(plain(55)), B = b.boards[0], c, cx, cy, u, st, sk = 0, orig = b.emit, i, es = [], e0, base;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  st = unitStats(cfg, u);
  base = 1000;
  for (i = 0; i < 5; i++) es.push(oneEnemy(b, B, cx + (i - 2) * 650, cy - 900 - i * 250, base));
  b.emit = function (ev) { if (ev.t === 'skill' && ev.k === 'qiangchurulong') sk++; orig.call(b, ev); };
  u.longdanKills = 5;
  // 第 6 杀触发；被杀的 e0 不计入路径内剩余目标
  e0 = oneEnemy(b, B, cx + 500, cy - 700, 1);
  b.hit(B, e0, 99, u);
  assert.strictEqual(sk, 1, '累计第 6 次击杀应触发枪出如龙');
  assert.strictEqual(u.longdanKills, 0, '触发后击杀计数清零');
  assert.strictEqual(es[0].hp, base, '600ms 命中前不应先扣血');
  resolve(b, 12, B);   // 600ms 命中
  for (i = 0; i < es.length; i++) {
    assert.strictEqual(es[i].hp, base - Math.max(1, Math.floor(st.dmg * 2)), '路径内所有存活敌军都应受 200% 攻击力伤害');
    assert.ok(es[i].dragonBurn > 0, '命中后应挂上 5 秒灼烧状态');
  }
  // 让敌人停在原地、赵云不再出手，只推进 updateSide 验证灼烧每秒跳一次
  for (i = 0; i < es.length; i++) es[i].stun = 99999;
  u.cd = 99999;
  function stepSide(n) { var k; for (k = 0; k < n; k++) { b.tick++; b.updateSide(B); } }
  stepSide(20);   // 第 1 跳（命中后 1 秒）
  var tickDmg = Math.max(1, Math.floor(base * 5 / 100));
  assert.strictEqual(tickDmg, 50, '5% 最大生命 = 50');
  for (i = 0; i < es.length; i++) {
    assert.strictEqual(es[i].hp, base - Math.max(1, Math.floor(st.dmg * 2)) - tickDmg, '第 1 跳灼烧应扣 5% 最大生命');
  }
  stepSide(80);   // 余下 4 跳（共 5 跳 = 5 秒）
  for (i = 0; i < es.length; i++) {
    assert.strictEqual(es[i].hp, base - Math.max(1, Math.floor(st.dmg * 2)) - tickDmg * 5, '5 秒共 5 跳，每跳 5% 最大生命');
    assert.strictEqual(es[i].dragonBurn, 0, '5 秒后灼烧应结束');
  }
  assert.strictEqual(sk, 1, '一次击杀达标只触发一次');
  b.emit = orig;
});

// ---------- 2026-12-25 黄忠专项（74 号方案落地）：落日被动 + 贯日箭 ----------
test('黄忠落日被动：1 格内不加成、每远 1 格 +5%、封顶 +50%，纯整数确定性', function () {
  var p = cfg.units.WEAPONS.luori.passive;
  assert.strictEqual(p.kind, 'luori');
  assert.strictEqual(p.step, 1000);
  assert.strictEqual(p.perStep, 5);
  assert.strictEqual(p.cap, 50);
  assert.strictEqual(battleMod.luoriBonusPct(5000, 5500, 5500, 5500, p), 0, '0.5 格不加成');
  assert.strictEqual(battleMod.luoriBonusPct(5000, 5500, 6500, 5500, p), 0, '1.5 格不加成');
  assert.strictEqual(battleMod.luoriBonusPct(5000, 5500, 7500, 5500, p), 5, '2.5 格 +5%');
  assert.strictEqual(battleMod.luoriBonusPct(5000, 5500, 8500, 5500, p), 10, '3.5 格 +10%');
  assert.strictEqual(battleMod.luoriBonusPct(5000, 5500, 16000, 5500, p), 50, '封顶 +50%');
  assert.strictEqual(battleMod.luoriBonusPct(5000, 5500, 7500, 5500, p),
    battleMod.luoriBonusPct(5000, 5500, 7500, 5500, p), '同输入同输出');
});
test('黄忠贯日箭：每6次命中独立充能、横向宽1格射程3000、200%+落日加成、无状态', function () {
  var b = noWaves(plain(45)), B = b.boards[0], c, u, e0, e1, e2, off, cx, cy, st, p, base, atk0, d0, d1, evs = [], orig, gj;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'huangzhong', level: 5, cell: c, weapon: 'luori', weaponQuality: 'white' });
  e0 = oneEnemy(b, B, cx - 1500, cy, 99999);
  e1 = oneEnemy(b, B, cx - 2500, cy, 99999);
  e2 = oneEnemy(b, B, cx - 3500, cy, 99999); // 射程 3000 外
  off = oneEnemy(b, B, cx - 1500, cy + 1200, 99999); // 宽 1 格（±500）外
  st = unitStats(cfg, u);
  p = cfg.units.WEAPONS.luori.passive;
  base = skillSpeed(st, 200);
  atk0 = Math.floor(st.dmg * (100 + battleMod.luoriBonusPct(cx, cy, e0.x, e0.y, p)) / 100);
  d0 = Math.floor(base * (100 + battleMod.luoriBonusPct(cx, cy, e0.x, e0.y, p)) / 100);
  d1 = Math.floor(base * (100 + battleMod.luoriBonusPct(cx, cy, e1.x, e1.y, p)) / 100);
  u.guanjianHits = 5;
  u.hits = 0;
  orig = b.emit; b.emit = function (ev) { evs.push(ev); orig.call(b, ev); };
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 80, B);
  b.emit = orig;
  gj = evs.filter(function (ev) { return ev.t === 'skill' && ev.k === 'guanjian'; });
  assert.strictEqual(gj.length, 1, '第 6 次有命中普攻应触发一次贯日箭');
  assert.strictEqual(gj[0].dirX, -1, '目标在左侧，主方向朝左');
  assert.strictEqual(gj[0].dirY, 0);
  assert.strictEqual(gj[0].x + gj[0].dirX * gj[0].range, cx - 3000, '箭尖硬停在射程 3000 末端');
  assert.strictEqual(u.guanjianHits, 0, '触发后贯日箭充能清零');
  assert.strictEqual(u.hits, 1, '贯日箭不消耗对天散射充能');
  assert.ok(d1 > d0, '2.5 格目标落日加成应高于 1.5 格：' + d1 + ' > ' + d0);
  assert.strictEqual(99999 - e0.hp, atk0 + d0, '1.5 格目标吃普攻+贯日箭(200%×+0%)');
  assert.strictEqual(99999 - e1.hp, d1, '2.5 格目标吃贯日箭(200%×+5%)，普攻单体只打 1.5 格目标');
  assert.strictEqual(e2.hp, 99999, '射程 3000 外目标满血');
  assert.strictEqual(off.hp, 99999, '宽 1 格外目标满血');
  assert.strictEqual(e0.stun + e0.burn + e0.freeze + e1.stun + e1.burn + e1.freeze, 0, '贯日箭不附加状态');
});
test('黄忠贯日箭竖向吸附：|dy|>|dx| 时沿竖向贯穿且射程不越界', function () {
  var b = noWaves(plain(46)), B = b.boards[0], c, u, e0, e1, cx, cy, evs = [], orig, gj;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  u = B.addUnit({ kind: 'hero', hero: 'huangzhong', level: 5, cell: c, weapon: 'luori', weaponQuality: 'white' });
  e0 = oneEnemy(b, B, cx + 100, cy - 1500, 99999);
  e1 = oneEnemy(b, B, cx + 100, cy - 2500, 99999);
  u.guanjianHits = 5;
  orig = b.emit; b.emit = function (ev) { evs.push(ev); orig.call(b, ev); };
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 80, B);
  b.emit = orig;
  gj = evs.filter(function (ev) { return ev.t === 'skill' && ev.k === 'guanjian'; });
  assert.strictEqual(gj.length, 1);
  assert.strictEqual(gj[0].dirX, 0);
  assert.strictEqual(gj[0].dirY, -1, '应吸附竖向');
  assert.strictEqual(gj[0].y + gj[0].dirY * gj[0].range, cy - 3000, '竖向射程末端 3000');
  assert.ok(e0.hp < 99999 && e1.hp < 99999, '竖直线内两敌均被贯穿');
});

// ===================== 2026-12-27 新兵种「弩」（80 号设计，用户裁决） =====================
test('弩兵：轻弩/重弩只看装备，武器适性与天赋映射正确，升级倍率沿用', function () {
  var U = cfg.units, m, nuZh, nuCh, lv5, lv5h, maz;
  assert.strictEqual(U.TROOPS.nu.char, '弩');
  assert.strictEqual(U.TROOPS.nu.name, '弩兵');
  assert.strictEqual(U.TROOPS.nu.attack, 'nu');
  assert.strictEqual(U.TROOPS.nu.dmg, 4); assert.strictEqual(U.TROOPS.nu.cd, 18);
  assert.strictEqual(U.TROOPS.nu.heavy.dmg, 3); assert.strictEqual(U.TROOPS.nu.heavy.cd, 24);
  assert.strictEqual(U.TROOPS.nu.heavy.pierce, 3); assert.strictEqual(U.TROOPS.nu.heavy.knock, 2000);
  // 适性：弩兵只收带 nuKind 标签的武器；弓兵不得装带弩标签的武器（诸葛连弩归弩兵）
  assert.strictEqual(U.troopAcceptsWeapon('nu', 'gong', 'zhuge'), true, '弩兵可装诸葛连弩（轻弩）');
  assert.strictEqual(U.troopAcceptsWeapon('nu', 'nu', 'nuche'), true, '弩兵可装弩车（重弩）');
  assert.strictEqual(U.troopAcceptsWeapon('nu', 'gong', 'bawang'), false, '弩兵不能装普通弓');
  assert.strictEqual(U.troopAcceptsWeapon('gong', 'gong', 'zhuge'), false, '弓兵不得装备带弩标签武器');
  assert.strictEqual(U.troopAcceptsWeapon('gong', 'gong', 'bawang'), true, '弓兵仍可装普通弓');
  assert.strictEqual(U.troopAcceptsWeapon('dao', 'gong', 'zhuge'), false);
  assert.strictEqual(U.troopAcceptsWeapon('qi', 'nu', 'nuche'), false, '骑兵仍不开放装备');
  // 形态/数值：无装备=轻弩（4/18 帧）；诸葛连弩=轻弩（4+6=10）；弩车=重弩（3+5=8 且 24 帧）
  var base = { kind: 'troop', type: 'nu', level: 1 };
  assert.strictEqual(unitStats(cfg, base).dmg, 4); assert.strictEqual(unitStats(cfg, base).cd, 18);
  nuZh = { kind: 'troop', type: 'nu', level: 1, weapon: 'zhuge', weaponQuality: 'white' };
  assert.strictEqual(unitStats(cfg, nuZh).dmg, 10); assert.strictEqual(unitStats(cfg, nuZh).cd, 18);
  nuCh = { kind: 'troop', type: 'nu', level: 1, weapon: 'nuche', weaponQuality: 'white' };
  assert.strictEqual(unitStats(cfg, nuCh).dmg, 8); assert.strictEqual(unitStats(cfg, nuCh).cd, 24);
  // 升级同步：2026-12-28 审查 C1 后 Lv5 倍率 3.276：
  // 轻弩（无装备）floor(4×3.276)=13 伤 / round(18/3.276)=5 帧；重弩（弩车）floor(8×3.276)=26 伤 / round(24/3.276)=7 帧
  lv5 = { kind: 'troop', type: 'nu', level: 5 };
  assert.strictEqual(unitStats(cfg, lv5).dmg, 13); assert.strictEqual(unitStats(cfg, lv5).cd, 5);
  lv5h = { kind: 'troop', type: 'nu', level: 5, weapon: 'nuche', weaponQuality: 'white' };
  assert.strictEqual(unitStats(cfg, lv5h).dmg, 26); assert.strictEqual(unitStats(cfg, lv5h).cd, 7);
  // 天赋分支先并入弓（WD-N11）：无装备轻弩、诸葛连弩、弩车都归 gong
  assert.strictEqual(battleMod.unitTalentTab(cfg, base), 'gong');
  assert.strictEqual(battleMod.unitTalentTab(cfg, nuZh), 'gong');
  assert.strictEqual(battleMod.unitTalentTab(cfg, nuCh), 'gong');
  // 马忠默认诸葛连弩与弓类属性不动（已裁决的口径不破坏）
  assert.strictEqual(U.HEROES.mazhong.weapon, 'zhuge');
  maz = { kind: 'hero', hero: 'mazhong', level: 1, weapon: 'zhuge', weaponQuality: 'white' };
  assert.ok(unitStats(cfg, maz).range > 0 && unitStats(cfg, maz).dmg > 0, '马忠仍按弓类正常出箭');
  // 2026-12-28 审查 C5：取消“电脑不征弩兵”的不对称，双方兵种池都包含弩兵
  var b = noWaves(plain(61)), B0 = b.boards[0], B1 = b.boards[1];
  assert.ok(B0.troopPool().indexOf('nu') >= 0, '玩家征兵池应有弩');
  assert.ok(B1.troopPool().indexOf('nu') >= 0, '电脑/对手征兵池也应有弩（对称化）');
  var k, c1, nuSeen = false;
  for (k = 0; k < 160; k++) { c1 = B1.rollTroopCard(); if (c1.type === 'nu') nuSeen = true; }
  assert.ok(nuSeen, '电脑应能抽到弩兵');
});

test('弩兵选敌：同行/同列直线优先（方向取最靠前、并列更近/id 小），无直线目标时 3 格内补射', function () {
  var b = noWaves(plain(62)), B = b.boards[0], c, cx, cy, u, def, eUpFar, eUpNear, eRight, eOff, eOff2, list;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  B.troopWeapons.nu = { d: null, q: 'white' };
  u = B.addUnit({ kind: 'troop', type: 'nu', level: 1, cell: c });
  def = cfg.units.TROOPS.nu;
  // 线外（斜线/错行错列）即使最靠前也不算候选
  eOff = oneEnemy(b, B, cx + 1000, cy - 700); eOff.dist = 9900; eOff.x = cx + 700; eOff.y = cy - 700;
  eUpFar = oneEnemy(b, B, cx, cy - 4000); eUpFar.dist = 7000;
  eUpNear = oneEnemy(b, B, cx, cy - 1000); eUpNear.dist = 3000;
  eRight = oneEnemy(b, B, cx + 3000, cy); eRight.dist = 6000;
  // 轻弩：方向＝dist 最大的 eUpFar 所在的上方射线；只打该射线最靠前 1 名（远处的 eUpFar），近处同伴/别的射线/线外都不中
  list = b.nuTargets(B, cx, cy, false, def);
  assert.deepStrictEqual(list.map(function (e) { return e.id; }), [eUpFar.id], '轻弩只打最靠前 1 名');
  // 重弩：同上方射线由近到远（eUpNear 在前）
  list = b.nuTargets(B, cx, cy, true, def);
  assert.deepStrictEqual(list.map(function (e) { return e.id; }), [eUpNear.id, eUpFar.id], '重弩由近到远');
  // 并列规则：上方 dist 7000 距 3000；右方 dist 7000 距 1000 → 右方更近，射线应选右方
  eUpFar.dist = 7000; eUpFar.x = cx; eUpFar.y = cy - 3000;
  eRight.x = cx + 1000; eRight.y = cy; eRight.dist = 7000;
  list = b.nuTargets(B, cx, cy, false, def);
  assert.deepStrictEqual(list.map(function (e) { return e.id; }), [eRight.id], '并列取离弩更近者所在射线');
  // 再并列（同 dist、同距离）：取 id 小的
  eUpFar.x = cx; eUpFar.y = cy - 1000;
  eRight.x = cx + 1000; eRight.y = cy;
  eUpFar.dist = 7000; eRight.dist = 7000;
  eOff2 = eUpFar.id < eRight.id ? eUpFar : eRight;
  list = b.nuTargets(B, cx, cy, false, def);
  assert.deepStrictEqual(list.map(function (e) { return e.id; }), [eOff2.id], '再并列取敌人 id 小者');
  // 只算存活：把最靠前的设死，方向应换到下一个候选
  eOff2.hp = 0;
  var other = eOff2 === eUpFar ? eRight : eUpFar;
  list = b.nuTargets(B, cx, cy, false, def);
  assert.deepStrictEqual(list.map(function (e) { return e.id; }), [other.id], '死亡敌人不算候选');
  // 2026-12-28：直线上没有敌人时，3 格内最靠前的近敌会被补射；但如果连补射范围都没有才空放
  [eUpFar, eUpNear, eRight, eOff2].forEach(function (e) { e.hp = 0; });
  eOff.hp = 99999; eOff.x = cx + 3500; eOff.y = cy - 3500; eOff.dist = 100;
  u.cd = 0;
  b.unitAct(B, u);
  assert.strictEqual(u.cd, 0, '直线与 3 格补射范围内都没有敌人时弩兵不空放');
  eOff.x = cx + 700; eOff.y = cy - 700; eOff.dist = 9900; // 斜线错位（约 1.22 格）
  u.cd = 0;
  var fbEvs = [], origEmit = b.emit;
  b.emit = function (ev) { fbEvs.push(ev); origEmit.call(b, ev); };
  b.unitAct(B, u);
  b.emit = origEmit;
  var fbShoot = fbEvs.filter(function (ev) { return ev.t === 'shoot'; });
  assert.strictEqual(u.cd, 18, '无直线目标时弩兵对 3 格内近敌补射一箭');
  assert.ok(fbShoot.length === 1 && fbShoot[0].ids.length === 1 && fbShoot[0].ids[0] === eOff.id, '补射只锁定 3 格内最靠前的那名近敌');
});

test('轻弩普攻：只打直线上最靠前 1 名，命中帧扣血、间隔 18 帧/900ms', function () {
  var b = noWaves(plain(63)), B = b.boards[0], c, cx, cy, u, st, eFar, eNear, eOff, evs = [], orig, sh, h0, hn;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  B.troopWeapons.nu = { d: 'zhuge', q: 'white' };
  B.placeNew(b, { kind: 'troop', type: 'nu', level: 1 }, c);
  u = B.cellUnit[c];
  st = unitStats(cfg, u);
  assert.strictEqual(st.dmg, 10); assert.strictEqual(st.cd, 18);
  eFar = oneEnemy(b, B, cx, cy - 4000); eFar.dist = 9000;
  eNear = oneEnemy(b, B, cx, cy - 1000); eNear.dist = 5000;
  eOff = oneEnemy(b, B, cx + 1000, cy - 700); eOff.dist = 9500;
  h0 = eFar.hp; hn = eNear.hp;
  orig = b.emit; b.emit = function (ev) { evs.push(ev); orig.call(b, ev); };
  u.cd = 0; b.unitAct(B, u);
  assert.strictEqual(u.cd, 18, '轻弩攻击间隔 18 帧 = 900ms');
  sh = evs.filter(function (ev) { return ev.t === 'shoot'; });
  assert.strictEqual(sh.length, 1);
  assert.strictEqual(sh[0].mode, 'nu');
  assert.strictEqual(sh[0].weapon, 'zhuge');
  assert.strictEqual(sh[0].ids.length, 1, '轻弩只锁定 1 个目标');
  assert.strictEqual(sh[0].ids[0], eFar.id);
  assert.strictEqual(sh[0].interval, 900);
  // 命中前不扣血：推进 11 帧（580ms/50≈12 帧，第 11 帧尚未到）
  resolve(b, 11, B);
  assert.strictEqual(eFar.hp, h0, '命中帧之前不扣血');
  resolve(b, 1, B);
  assert.strictEqual(eFar.hp, h0 - 10, '命中帧扣一次完整伤害 10');
  assert.strictEqual(eNear.hp, hn, '同射线更近的敌人轻弩不打');
  assert.strictEqual(eOff.hp, 99999, '不在同行同列的敌人不打');
  assert.strictEqual(evs.filter(function (ev) { return ev.t === 'impact'; }).length, 1);
  b.emit = orig;
});

test('重弩普攻：由近到远穿刺最多 3 人、各受一次完整伤害、分段命中并击退 2 格（防连退 100 帧）', function () {
  var b = noWaves(plain(64)), B = b.boards[0], c, cx, cy, u, st, es = [], e4, i, k, impacts, orig, evs = [], G;
  clearUnits(B);
  c = freeCells(B)[0]; cx = (c % 8) * 1000 + 500; cy = Math.floor(c / 8) * 1000 + 500;
  B.troopWeapons.nu = { d: 'nuche', q: 'white' };
  B.placeNew(b, { kind: 'troop', type: 'nu', level: 1 }, c);
  u = B.cellUnit[c];
  st = unitStats(cfg, u);
  assert.strictEqual(st.dmg, 8); assert.strictEqual(st.cd, 24);
  // 同列上方 4 名敌人（由近到远 e0..e3，dist 逐级增加保证方向选上方）
  for (i = 0; i < 4; i++) {
    es.push(oneEnemy(b, B, cx, cy - (i + 1) * 1000));
    es[i].dist = 5000 + i * 1000;
    es[i].x = cx; es[i].y = cy - (i + 1) * 1000;
  }
  e4 = es[3];
  G = cfg.enemies.WAVES.knockGuardTicks;
  orig = b.emit; b.emit = function (ev) { evs.push(ev); orig.call(b, ev); };
  u.cd = 0; b.unitAct(B, u);
  assert.strictEqual(u.cd, 24, '重弩攻击间隔 24 帧 = 1200ms');
  // 分段命中（560/610/660ms → 逻辑帧 11/12/13）：每过 1 帧依次多 1 人中招
  resolve(b, 11, B);
  assert.strictEqual(es[0].hp, 99999 - 8, '第 1 名（最近）先中招');
  assert.strictEqual(es[1].hp, 99999, '第 2 名还没到命中帧');
  resolve(b, 1, B);
  assert.strictEqual(es[1].hp, 99999 - 8, '第 2 名随后中招');
  resolve(b, 1, B);
  assert.strictEqual(es[2].hp, 99999 - 8, '第 3 名随后中招');
  assert.strictEqual(e4.hp, 99999, '第 4 名超过上限 3 人不打');
  impacts = evs.filter(function (ev) { return ev.t === 'impact'; });
  assert.strictEqual(impacts.length, 3, '重弩只结算 3 段命中');
  // 每名中招者各被击退 2000 毫格（1600? 用 4 帧滑退到目标 dist），并上 100 帧防连退
  for (i = 0; i < 3; i++) {
    var d0 = 5000 + i * 1000;
    assert.ok(es[i].retreat, '第 ' + (i + 1) + ' 名应进入击退滑退');
    assert.strictEqual(es[i].guard, G, '防连退 guard=' + G);
    for (k = 0; k < 6 && es[i].retreat; k++) b.retreatEnemy(B, es[i]);
    assert.strictEqual(es[i].retreat, null, '4 帧内滑退结束');
    assert.strictEqual(es[i].dist, d0 - 2000, '最终距离 = 原 dist - 2000');
  }
  assert.ok(!e4.retreat, '超出上限的第 4 名不中招也不击退');
  // 防连退：guard 未消前再次命中只扣血不再退
  var dBefore = es[0].dist;
  b.nuKnock(B, es[0], 2000);
  assert.strictEqual(es[0].retreat, null, 'guard 期间不重复击退');
  for (k = 0; k < 6; k++) b.retreatEnemy(B, es[0]);
  assert.strictEqual(es[0].dist, dBefore, 'guard 期间距离不变');
  // 撞到入口：击退不超过 0
  var b2 = noWaves(plain(65)), B2 = b2.boards[0], e0;
  clearUnits(B2);
  e0 = oneEnemy(b2, B2, 500, 500, 99999);
  e0.dist = 800; b2.placeEnemy(B2, e0);
  b2.nuKnock(B2, e0, 2000);
  for (k = 0; k < 6 && e0.retreat; k++) b2.retreatEnemy(B2, e0);
  assert.strictEqual(e0.dist, 0, '击退后 dist 不小于 0');
  // guard 未消时中招：受伤但不击退
  es[1].guard = 0;
  var eGuard = es[1];
  eGuard.retreat = null; eGuard.guard = 5; eGuard.dist = 4000;
  b.nuKnock(B, eGuard, 2000);
  assert.strictEqual(eGuard.retreat, null);
  assert.strictEqual(eGuard.dist, 4000, 'guard>0 时不击退');
  b.emit = orig;
});

test('弩兵校验和与克隆：带弩兵的棋盘逐帧确定性一致，克隆保留弩兵与装备', function () {
  var b1 = noWaves(plain(66)), b2 = noWaves(plain(66)), B1 = b1.boards[0], B2 = b2.boards[0], c, k, i;
  clearUnits(B1); clearUnits(B2);
  c = freeCells(B1)[0];
  B1.troopWeapons.nu = { d: 'nuche', q: 'white' };
  B2.troopWeapons.nu = { d: 'nuche', q: 'white' };
  B1.placeNew(b1, { kind: 'troop', type: 'nu', level: 1 }, c);
  B2.placeNew(b2, { kind: 'troop', type: 'nu', level: 1 }, c);
  var ex = (c % 8) * 1000 + 500, ey = Math.floor(c / 8) * 1000 + 500;
  [b1, b2].forEach(function (b) {
    var B = b.boards[0], e = oneEnemy(b, B, ex, ey - 1000); e.dist = 9000;
    e.x = ex; e.y = ey - 1000;
  });
  for (i = 0; i < 40; i++) {
    b1.tick++; b1.runImpacts(B1);
    b2.tick++; b2.runImpacts(B2);
    assert.strictEqual(b1.checksum(), b2.checksum(), '第 ' + i + ' 帧校验和应一致');
  }
  var clone = B1.clone();
  assert.ok(clone.troopWeapons.nu && clone.troopWeapons.nu.d === 'nuche', '克隆保留弩兵装备');
  assert.ok(clone.cellUnit[c] && clone.cellUnit[c].type === 'nu' && clone.cellUnit[c].weapon === 'nuche', '克隆保留弩兵与武器');
});

// ---------- 2026-12-27 波次难度 × 守关将出厂顺序 × 14 个敌方技能 ----------
function bossWith(b, B, skill, tier, hp) {
  return b.spawnEnemy(B, { boss: true, type: 'boss', char: '将', name: '测试将', skill: skill, skillTier: tier || 0,
    level: 0, hp: hp || 1000, speed: 16, hearts: 3, reward: 1 });
}
function startCast(b, B, e) {
  e.skillCd = 0;
  b.updateBoss(B, e);
  return e.cast;
}
function finishCast(b, B, e) {
  var guard = 0;
  while (e.cast && guard++ < 300) b.updateBoss(B, e);
  return guard < 300;
}
function castBoss(b, B, e) {
  startCast(b, B, e);
  return finishCast(b, B, e);
}
function troopAt(B, type, level, cell) {
  return B.addUnit({ kind: 'troop', type: type, level: level || 1, cell: cell });
}

test('2026-12-28 敌方阵容配置：12 图 × 3 将 36 名不重名、不撞我方 19 将；15 技能与兵种配比合法', function () {
  var heroNames = {}, seen = {}, i, j, id, map, sk, tot, t;
  cfg.units.HERO_ORDER.forEach(function (hid) { heroNames[cfg.units.HEROES[hid].name] = 1; });
  assert.deepStrictEqual(cfg.enemies.ENEMY_TYPE_ORDER, ['zei', 'zu', 'bing', 'other']);
  ['zei', 'zu', 'bing', 'other'].forEach(function (k) { assert.ok(cfg.enemies.ENEMY_TYPES[k], '缺兵种 ' + k); });
  assert.strictEqual(Object.keys(cfg.enemies.BOSS_SKILLS).length, 15, '应有 15 个敌方技能（2026-12-28 新增铁骑号令）');
  ['meihuo', 'shibing', 'hunluan', 'xuanyun', 'fengyin', 'suoge', 'fuhuo', 'huangtian', 'jiangyu', 'yaji', 'duanliang', 'jushou', 'qixi', 'huoqong', 'tieji']
    .forEach(function (k) { assert.ok(cfg.enemies.BOSS_SKILLS[k], '缺技能 ' + k); });
  assert.deepStrictEqual(cfg.enemies.ENEMY_MIXES.map(function (x) { return [x.from, x.to]; }),
    [[1, 2], [3, 5], [6, 8], [9, 11], [12, 14], [15, 17], [18, 9999]]);
  cfg.enemies.ENEMY_MIXES.forEach(function (mx) {
    tot = 0;
    for (i = 0; i < 4; i++) { assert.ok(mx.w[i] >= 0); tot += mx.w[i]; }
    assert.strictEqual(tot, 100, '配比权重之和应为 100');
    if (mx.to < 9999) assert.ok(mx.to - mx.from + 1 >= 2 && mx.to - mx.from + 1 <= 3, '配比应按 2–3 波一档');
  });
  assert.strictEqual(cfg.MAP_ORDER.length, 12);
  cfg.MAP_ORDER.forEach(function (mid) {
    map = cfg.MAPS[mid];
    assert.strictEqual(map.bosses.length, 3, mid + ' 应有 3 名守关将');
    assert.strictEqual(map.bossSkills.length, 3, mid + ' 应有 3 个对应技能');
    assert.ok(map.tier >= 1 && map.tier <= 4, mid + ' 档位应为 1..4');
    assert.strictEqual(map.hpPct, [100, 108, 116, 124][map.tier - 1], mid + ' 血量系数应跟档位对应');
    assert.ok(map.otherChar && map.otherChar.length === 1, mid + ' 缺其他精英字');
    for (j = 0; j < 3; j++) {
      assert.ok(!heroNames[map.bosses[j]], mid + ' 守关将 ' + map.bosses[j] + ' 撞了我方现役武将');
      assert.ok(!seen[map.bosses[j]], '守关将重名：' + map.bosses[j]);
      seen[map.bosses[j]] = 1;
      assert.ok(cfg.enemies.BOSS_SKILLS[map.bossSkills[j]], mid + ' 技能不存在：' + map.bossSkills[j]);
    }
  });
  // 设计总览里的 12 图出厂顺序抽查
  assert.deepStrictEqual(cfg.MAPS.julu.bosses, ['张梁', '张宝', '张角']);
  assert.deepStrictEqual(cfg.MAPS.yunmeng.bosses, ['孙尚香', '甄宓', '貂蝉']);
  assert.deepStrictEqual(cfg.MAPS.hefei.bosses, ['朱光', '满宠', '薛悌']);
  assert.deepStrictEqual(cfg.MAPS.hanshui.bosses, ['曹仁', '于禁', '曹操']);
  assert.deepStrictEqual(cfg.MAPS.jiange.bosses, ['诸葛绪', '邓艾', '钟会']);
  assert.deepStrictEqual(cfg.MAPS.jiange.bossSkills, ['yaji', 'qixi', 'fengyin']);
  assert.strictEqual(cfg.MAPS.hanshui.bossSkills[2], 'shibing', '曹操应带噬兵回血');
  // 12 张图档位分布：Ⅰ 2 张、Ⅱ 3 张、Ⅲ 3 张、Ⅳ 4 张
  var tiers = [0, 0, 0, 0];
  cfg.MAP_ORDER.forEach(function (m2) { tiers[cfg.MAPS[m2].tier - 1]++; });
  assert.deepStrictEqual(tiers, [2, 3, 3, 4]);
});

test('2026-12-27 波次兵种配比逐波递增 + 地图血量系数 + 守关将顺序每 5 波循环', function () {
  var b = noWaves(plain(71, 'julu')), B = b.boards[0], i, k, e, cnt, w, allowed, otherCharSeen, zero;
  B.wave = 1;
  assert.strictEqual(b.enemyBaseHp(1, 2, 100), 4, '第 1 波 2 级基准血量 4（每级系数 2）');
  assert.strictEqual(b.enemyBaseHp(1, 2, 240), 9, '其他精英 ×2.40 取整=9');
  var bj = noWaves(plain(71, 'jiange')), Bj = bj.boards[0];
  Bj.wave = 1;
  assert.strictEqual(b.enemyBaseHp(1, 3, 100), 6, '巨鹿 Ⅰ 档 3 级基准血量 6');
  assert.strictEqual(bj.enemyBaseHp(1, 3, 100), 7, 'Ⅳ 档地图血量 ×1.24：floor(6×1.24)=7');
  // 2026-12-28（WD-170）：同一波内 60 次抽取必须是同一个兵种；重新开波（清空 waveType）再抽 400 次，配比 0 绝不出现、>0 都出现
  [1, 3, 6, 9, 12, 15, 18].forEach(function (wv) {
    B.wave = wv; B.waveType = '';
    w = b.cfg.enemies.ENEMY_MIXES.filter(function (mx) { return wv >= mx.from && wv <= mx.to; })[0].w;
    allowed = ['zei', 'zu', 'bing', 'other'];
    e = b.rollEnemy(B, false);
    var wt = e.type;
    if (wt === 'other') assert.strictEqual(e.char, cfg.MAPS.julu.otherChar, '其他精英应使用地图特色字');
    for (i = 0; i < 60; i++) {
      e = b.rollEnemy(B, false);
      assert.strictEqual(e.type, wt, '第 ' + wv + ' 波整波只能出一种兵种');
    }
    cnt = { zei: 0, zu: 0, bing: 0, other: 0 }; otherCharSeen = false;
    for (i = 0; i < 400; i++) {
      B.waveType = ''; // 模拟重新开波，验证权重分布
      e = b.rollEnemy(B, false);
      cnt[e.type]++;
      if (e.type === 'other' && e.char === cfg.MAPS.julu.otherChar) otherCharSeen = true;
    }
    for (k = 0; k < 4; k++) {
      if (w[k] === 0) assert.strictEqual(cnt[allowed[k]], 0, '第 ' + wv + ' 波不应出现 ' + allowed[k]);
      else assert.ok(cnt[allowed[k]] > 0, '第 ' + wv + ' 波应出现 ' + allowed[k]);
    }
    if (w[3] > 0) assert.ok(otherCharSeen, '其他精英应使用地图特色字 ' + cfg.MAPS.julu.otherChar);
  });
  // 守关将顺序按地图表 5/10/15 波循环
  var b2 = noWaves(plain(72, 'jiange')), B2 = b2.boards[0];
  B2.wave = 5; B2.bossCount = 0;
  e = b2.rollEnemy(B2, true);
  assert.strictEqual(e.name, '诸葛绪'); assert.strictEqual(e.skill, 'yaji');
  e = b2.rollEnemy(B2, true);
  assert.strictEqual(e.name, '邓艾'); assert.strictEqual(e.skill, 'qixi');
  e = b2.rollEnemy(B2, true);
  assert.strictEqual(e.name, '钟会'); assert.strictEqual(e.skill, 'fengyin');
  e = b2.rollEnemy(B2, true);
  assert.strictEqual(e.name, '诸葛绪', '第 20 波起循环第 1 名守关将');
  assert.strictEqual(e.skillTier, 3, '剑阁为 Ⅳ 档（tierIndex 3）');
});

test('2026-12-28 每波只出一种兵种（井然有序）+ 出怪间隔/数量按 20261228 实机视频校准（WD-170/WD-171）', function () {
  var W = cfg.enemies.WAVES, b = noWaves(plain(74, 'julu')), B = b.boards[0], i, e, types = {};
  assert.strictEqual(W.spawnGapBase, 32); assert.strictEqual(W.spawnGapStep, 1); assert.strictEqual(W.spawnGapMin, 8);
  assert.strictEqual(W.waveGapTicks, 180, '波与波间隔应为 9 秒（2026-12-31 第二轮调参：8→9 秒，配合每波兵数 4→3）');
  assert.strictEqual(W.countCap, 12, '每波上限应为 12 只');
  assert.strictEqual(W.countBase, 3); assert.strictEqual(W.countStepWaves, 2);
  assert.strictEqual(W.hpPerLevel, 2, '每级生命系数 2（2026-12-31 由 3 下调）');
  assert.strictEqual(W.levelStepWaves, 6, '每 6 波升 1 级（2026-12-31 由 4 改 6）');
  // 真实走一次开波：第 10 波 7~8 只、间隔 22 帧
  B.wave = 9; B.nextWaveTick = b.tick; B.spawnLeft = 0; B.bossLeft = 0;
  b.step();
  assert.strictEqual(B.wave, 10);
  assert.ok(B.waveType === 'zei' || B.waveType === 'zu' || B.waveType === 'bing' || B.waveType === 'other', '开波应定下一个本波兵种');
  assert.ok(B.spawnLeft >= 6 && B.spawnLeft <= 7, '第 10 波共 7~8 只（已出 1 只后剩 ' + B.spawnLeft + '）');
  for (i = 0; i < 40; i++) { e = b.rollEnemy(B, false); types[e.type] = true; }
  assert.strictEqual(Object.keys(types).length, 1, '整波 40 次抽取只能出现 1 种兵种');
  assert.ok(types[B.waveType], '抽到的兵种应等于开波定下的 B.waveType');
  // 2026-12-28 WD-178：开波后第一只出生时设置的下一只间隔取「基础间隔」和「至少走 950 毫格」的较大值
  var spd10 = cfg.enemies.ENEMY_TYPES[B.waveType].speed;
  var expGap10 = Math.max(8, 32 - 10, Math.ceil(cfg.enemies.WAVES.spawnSpacingMilli / spd10));
  assert.strictEqual(B.spawnTick - b.tick, expGap10, '第 10 波同波间隔应保证队列间距');
  // 上一波最后一只出完后的等待：nextWaveTick 与当前 tick 相差 180 帧（9 秒）
  B.spawnLeft = 1; B.bossLeft = 0; B.spawnTick = b.tick; B.nextWaveTick = b.tick + 9999;
  b.step();
  assert.strictEqual(B.nextWaveTick - b.tick, 180, '波间等待应为 9 秒');
  // 每波数量曲线（2026-12-31 第二轮：countBase 4→3）：第1波3~4、第5波5~6、第10波7~8、第15波10~11
  B.wave = 1; for (i = 0; i < 30; i++) { var n1 = b.waveSize(B); assert.ok(n1 >= 3 && n1 <= 4, '第 1 波应为 3~4 只（实际 ' + n1 + '）'); }
  B.wave = 5; for (i = 0; i < 30; i++) { var n5 = b.waveSize(B); assert.ok(n5 >= 5 && n5 <= 6, '第 5 波应为 5~6 只（实际 ' + n5 + '）'); }
  B.wave = 10; for (i = 0; i < 30; i++) { var n10 = b.waveSize(B); assert.ok(n10 >= 7 && n10 <= 8, '第 10 波应为 7~8 只（实际 ' + n10 + '）'); }
  B.wave = 15; for (i = 0; i < 30; i++) { var n15 = b.waveSize(B); assert.ok(n15 >= 10 && n15 <= 11, '第 15 波应为 10~11 只（实际 ' + n15 + '）'); }
  B.wave = 20; assert.strictEqual(b.waveSize(B), 12, '封顶 12 只');
});
test('2026-12-28 敌方小兵受击摇晃（WD-171）：命中写入 6 帧倒计时、逐帧衰减；Boss 不摇晃；守关将名字从第 15 波起显示', function () {
  assert.strictEqual(cfg.enemies.BOSS_NAME_FROM_WAVE, 15, '第 15 波起守关将直接显示竖排姓名');
  var b = noWaves(plain(75, 'julu')), B = b.boards[0], e, boss;
  clearUnits(B);
  e = oneEnemy(b, B, 2000, 3000, 100);
  b.hit(B, e, 1, null);
  assert.strictEqual(e.hitTicks, 6, '小兵受击应写入 6 帧摇晃');
  b.step(); b.step();
  assert.strictEqual(e.hitTicks, 4, '摇晃倒计时应每帧衰减');
  boss = fakeBoss(2, 4200, 3000);
  b.hit(B, boss, 1, null);
  assert.ok(!boss.hitTicks, 'Boss 不受小兵文字摇晃影响');
});

test('2026-12-27 敌方技能参数按地图档位 Ⅰ–Ⅳ 缩放（CD↓ / 持续↑ / 幅度↑ / 多目标+1）', function () {
  var b1 = noWaves(plain(73, 'yunmeng')), B1 = b1.boards[0], e1, b4, B4, e4, c1, c4, i;
  B1.wave = 1;
  clearUnits(B1);
  c1 = freeCells(B1)[0];
  troopAt(B1, 'dao', 1, c1);
  e1 = bossWith(b1, B1, 'jiangyu', 0);
  assert.ok(castBoss(b1, B1, e1));
  assert.strictEqual(B1.rainTicks, 120, 'Ⅰ 档降雨持续 6 秒');
  assert.strictEqual(B1.rainPct, 12, 'Ⅰ 档降雨幅度 12%');
  assert.strictEqual(e1.skillCd, 85, 'Ⅰ 档降雨 CD 85 帧（WD-174 重排后）');
  // 火攻（WD-175）：按要求固定攻速 -50%、持续 3 秒（不随档位放大）；弹道飞行 11 帧计入冷却
  clearUnits(B1);
  troopAt(B1, 'dao', 1, c1);
  e1 = bossWith(b1, B1, 'huoqong', 0);
  assert.ok(castBoss(b1, B1, e1));
  assert.strictEqual(B1.units[0].fireTicks, 60, '火攻持续 3 秒');
  assert.strictEqual(B1.units[0].firePct, 50, '火攻攻速 -50%');
  assert.strictEqual(e1.skillCd, 59, 'Ⅰ 档火攻冷却 = 70 - 飞行 11 帧（总循环不变）');

  b4 = noWaves(plain(73, 'wuzhangyuan')); B4 = b4.boards[0]; B4.wave = 1;
  clearUnits(B4);
  c4 = freeCells(B4)[0];
  troopAt(B4, 'dao', 1, c4);
  e4 = bossWith(b4, B4, 'jiangyu', 3);
  assert.ok(castBoss(b4, B4, e4));
  assert.strictEqual(B4.rainTicks, 180, 'Ⅳ 档降雨持续 6+3 秒');
  assert.strictEqual(B4.rainPct, 21, 'Ⅳ 档降雨幅度 12+9%');
  assert.strictEqual(e4.skillCd, 79, 'Ⅳ 档 CD 85-6 帧（每档 -2 帧）');
  clearUnits(B4);
  troopAt(B4, 'dao', 1, c4);
  e4 = bossWith(b4, B4, 'huoqong', 3);
  assert.ok(castBoss(b4, B4, e4));
  assert.strictEqual(B4.units[0].fireTicks, 60, 'Ⅳ 档火攻仍固定 3 秒（WD-175 flatDur）');
  assert.strictEqual(B4.units[0].firePct, 50, 'Ⅳ 档火攻仍固定 -50%（WD-175 flatMag）');
  // Ⅲ 档起多目标 +1（火攻 1→2），Ⅱ 档仍为 1
  clearUnits(B4);
  for (i = 0; i < 3 && freeCells(B4).length; i++) troopAt(B4, 'dao', 1, freeCells(B4)[0]);
  e4 = bossWith(b4, B4, 'huoqong', 2);
  assert.ok(castBoss(b4, B4, e4));
  assert.strictEqual(B4.units.filter(function (u) { return u.fireTicks > 0; }).length, 2, 'Ⅲ 档火攻应同时命中 2 名小兵');
  // Ⅳ 档锁格：目标 +1（2 格/次），同时上限 3 格
  clearUnits(B4);
  e4 = bossWith(b4, B4, 'suoge', 3);
  assert.ok(castBoss(b4, B4, e4));
  assert.strictEqual(Object.keys(B4.locked).length, 2, 'Ⅳ 档锁格一次锁 2 格');
  assert.ok(castBoss(b4, B4, e4));
  assert.strictEqual(Object.keys(B4.locked).length, 3, '同时最多 3 格');
  assert.strictEqual(startCast(b4, B4, e4), null, '达到 3 格上限后不再起手');
});

test('2026-12-27 魅惑：优先 ≤2 级小兵、桃红预警 2 秒、转成敌兵；升级/拖回打断', function () {
  var b = noWaves(plain(74, 'yunmeng')), B = b.boards[0], cells, uHigh, uLow, e, conv, nBefore, ev, h;
  B.wave = 1;
  clearUnits(B);
  cells = freeCells(B);
  uHigh = troopAt(B, 'dao', 5, cells[0]);
  uLow = troopAt(B, 'gong', 2, cells[1]);
  e = bossWith(b, B, 'meihuo', 0);
  b.events.length = 0;
  assert.ok(startCast(b, B, e));
  assert.strictEqual(e.cast.ticks, 40, '魅惑桃花预警 2 秒（40 帧）');
  assert.ok(b.events.some(function (x) { return x.t === 'enemySkillWarn' && x.skill === 'meihuo'; }));
  assert.ok(finishCast(b, B, e));
  assert.strictEqual(B.units.indexOf(uLow), -1, '2 级弓兵应被魅惑带走');
  assert.ok(B.units.indexOf(uHigh) >= 0, '5 级刀兵不在优先范围且不是最低级，应留下');
  conv = B.enemies.filter(function (en) { return en.type === 'converted'; })[0];
  assert.ok(conv, '应刷出转化敌兵');
  assert.strictEqual(conv.char, cfg.units.TROOPS.gong.char);
  assert.strictEqual(conv.level, 2);
  assert.strictEqual(conv.hp, b.enemyBaseHp(B.wave, 2, 100) * 2);
  assert.strictEqual(conv.speed, 20);
  assert.strictEqual(conv.hearts, 1);
  // 预警期间升级目标 → 打断
  clearUnits(B);
  uLow = troopAt(B, 'dao', 1, cells[2]);
  assert.ok(startCast(b, B, e));
  uLow.level += 1;
  nBefore = B.enemies.length;
  b.events.length = 0;
  assert.ok(finishCast(b, B, e));
  assert.ok(B.units.indexOf(uLow) >= 0, '升级后目标还在场上');
  assert.strictEqual(B.enemies.length, nBefore, '打断后不应刷出转化敌兵');
  ev = b.events.filter(function (x) { return x.t === 'enemySkill'; })[0];
  assert.ok(ev && ev.interrupted, '应发出 interrupted 事件');
  // 预警期间拖回兵营 → 打断
  assert.ok(startCast(b, B, e));
  h = B.bench.indexOf(null);
  if (h < 0) { B.bench[0] = null; h = 0; }
  assert.strictEqual(B.doBack(b, uLow.cell, h), 'ok');
  b.events.length = 0;
  assert.ok(finishCast(b, B, e));
  ev = b.events.filter(function (x) { return x.t === 'enemySkill'; })[0];
  assert.ok(ev && ev.interrupted, '拖回兵营也应打断魅惑');
});

test('2026-12-27 噬兵回血 / 混乱 / 眩晕：效果、无法攻击与合成、练兵升级解除', function () {
  var b = noWaves(plain(75, 'julu')), B = b.boards[0], cells, u, e, fired, orig, cx, cy;
  B.wave = 1;
  clearUnits(B);
  cells = freeCells(B);
  u = troopAt(B, 'dao', 1, cells[0]);
  e = bossWith(b, B, 'shibing', 0, 1000);
  e.hp = 500;
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(B.units.indexOf(u), -1, '最低级小兵被吞噬');
  assert.strictEqual(e.hp, 500 + 80, '吞噬回复 8% 最大生命');

  // 混乱：不能攻击/合成；练兵升级立即解除
  clearUnits(B);
  u = troopAt(B, 'dao', 1, cells[0]);
  cx = (u.cell % 8) * 1000 + 500; cy = Math.floor(u.cell / 8) * 1000 + 500;
  oneEnemy(b, B, cx, cy - 700, 99999);
  e = bossWith(b, B, 'hunluan', 0);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(u.chaosTicks, 60, 'Ⅰ 档混乱 3 秒');
  // 2026-12-28 审查 B4：混乱只禁用攻击，仍可正常合成；眩晕才禁止合成（下面断言）
  assert.strictEqual(B.canStack({ kind: 'troop', type: 'dao', level: 1 }, u, u.cell), true, '混乱期间仍可合成（与眩晕区分）');
  fired = 0; orig = b.emit;
  b.emit = function (ev) { if (ev.t === 'shoot' || ev.t === 'skill') fired++; orig.call(b, ev); };
  u.cd = 0;
  b.unitAct(B, u);
  assert.strictEqual(fired, 0, '混乱期间不能攻击');
  assert.strictEqual(u.cd, 0, '混乱期间不进入攻击冷却');
  // 练兵升级解除混乱
  B.trainLeft = 2;
  assert.strictEqual(B.doTrain(b), 'ok');
  assert.strictEqual(u.level, 2);
  assert.strictEqual(u.chaosTicks, 0, '升级立即解除混乱');
  u.cd = 0;
  b.unitAct(B, u);
  assert.ok(fired > 0, '解除后可以正常攻击');
  b.emit = orig;

  // 眩晕：只命中最高级，不能攻击，练兵升级或倒计时解除
  clearUnits(B);
  var u1 = troopAt(B, 'dao', 1, cells[0]);
  var u2 = troopAt(B, 'gong', 4, cells[1]);
  e = bossWith(b, B, 'xuanyun', 0);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(u2.stunTicks, 80, 'Ⅰ 档眩晕 4 秒');
  assert.strictEqual(u1.stunTicks, 0, '低等级小兵不被眩晕');
  u1.stunTicks = 10;
  assert.strictEqual(B.canStack({ kind: 'troop', type: 'gong', level: 4 }, u1, u1.cell), false, '眩晕期间不能合成');
  u1.stunTicks = 0;
  u1.stunTicks = 2; u1.chaosTicks = 2; u1.fireTicks = 2;
  for (var i = 0; i < 2; i++) b.updateBoardStatuses(B);
  assert.strictEqual(u1.stunTicks, 0, '眩晕倒计时到点自解');
  assert.strictEqual(u1.chaosTicks, 0, '混乱倒计时到点自解');
  assert.strictEqual(u1.fireTicks, 0, '火攻倒计时到点自解');
  B.trainLeft = 2;
  // 练兵选最低级：这里 u1 是 1 级（未晕），先手动把 u1 移开，再验证 u2 被练兵解除
  clearUnits(B);
  u2 = troopAt(B, 'gong', 4, cells[1]);
  u2.stunTicks = 80;
  B.trainLeft = 2;
  assert.strictEqual(B.doTrain(b), 'ok');
  assert.strictEqual(u2.level, 5);
  assert.strictEqual(u2.stunTicks, 0, '练兵升级立即解除眩晕');
});

test('2026-12-27 封印 / 锁格：永久封印只能拖回解除；锁格到点自解、击杀敌将全解', function () {
  var b = noWaves(plain(76, 'hefei')), B = b.boards[0], cells, u, e, c, i, lockedCell, benchSlot, benchCard, mover;
  B.wave = 1;
  clearUnits(B);
  cells = freeCells(B);
  u = troopAt(B, 'dao', 3, cells[0]);
  troopAt(B, 'gong', 1, cells[1]);
  e = bossWith(b, B, 'fengyin', 0);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(u.seal, true, '最高级小兵被永久封印');
  assert.strictEqual(B.units[1].seal, false, '低等级小兵不被封');
  assert.strictEqual(B.canStack({ kind: 'troop', type: 'dao', level: 3 }, u, u.cell), false);
  B.trainLeft = 2;
  assert.strictEqual(B.doTrain(b), 'ok');
  assert.strictEqual(u.level, 3, '封印的小兵不能被练兵升级');
  // 已有封印时不再继续封
  assert.strictEqual(startCast(b, B, e), null, '已有封印时不应起手第二个封印');
  // 拖回兵营解除（卡上不再带封印）
  benchSlot = 0; B.bench[benchSlot] = null;
  assert.strictEqual(B.doBack(b, u.cell, benchSlot), 'ok');
  benchCard = B.bench[benchSlot];
  assert.ok(benchCard && benchCard.kind === 'troop' && !benchCard.seal, '拖回后卡牌不再带封印');
  c = freeCells(B)[0];
  assert.strictEqual(B.doPlace(REC, benchSlot, c), 'ok');
  assert.strictEqual(B.cellUnit[c].seal, false, '重新下场的新单位没有封印');

  // 锁格：空格封锁、不能放兵/挪入；到点自解
  clearUnits(B);
  mover = troopAt(B, 'dao', 1, freeCells(B)[0]);
  e = bossWith(b, B, 'suoge', 0);
  assert.ok(castBoss(b, B, e));
  lockedCell = -1;
  for (c in B.locked) if (B.locked[c] && B.locked[c].ticks > 0) { lockedCell = parseInt(c, 10); break; }
  assert.ok(lockedCell >= 0, '应锁住 1 个空格');
  assert.strictEqual(B.isLocked(lockedCell), true);
  assert.strictEqual(B.buildable(lockedCell), false, '被锁格不算可放置');
  B.bench[0] = { kind: 'troop', type: 'dao', level: 1 };
  assert.strictEqual(B.doPlace(REC, 0, lockedCell), 'cell', '不能往被锁的格放兵');
  assert.strictEqual(B.doMove(b, mover.cell, lockedCell), 'cell', '也不能把单位挪进被锁的格');
  for (i = 0; i < 120; i++) b.updateBoardStatuses(B);
  assert.strictEqual(B.isLocked(lockedCell), false, '6 秒后锁格自动解除');
  // 击杀施法敌将：立刻解锁它锁住的格子
  assert.ok(castBoss(b, B, e));
  assert.ok(Object.keys(B.locked).length > 0);
  b.hit(B, e, 99999, null);
  assert.strictEqual(Object.keys(B.locked).length, 0, '击杀敌将应立即全部解锁');
});

test('2026-12-28 招魂 / 黄天 / 降雨：亡魂变「尸」更快更厚、每波最多 2 次、移速 +12% 自回血、我方攻速 -12%', function () {
  var b = noWaves(plain(77, 'julu')), B = b.boards[0], e, en, i, revived, b4, B4, e4, total, d50;
  B.wave = 1;
  clearUnits(B);
  // 杀 3 只小兵进本波死亡池
  for (i = 0; i < 3; i++) {
    b.spawnEnemy(B, b.rollEnemy(B, false));
    en = B.enemies[B.enemies.length - 1];
    en.hp = 40; en.maxHp = 40;
    b.hit(B, en, 99, null);
  }
  assert.strictEqual(B.waveDead.length, 3, '本波死亡池记录 3 只');
  e = bossWith(b, B, 'fuhuo', 0);
  assert.ok(castBoss(b, B, e));
  revived = B.enemies.filter(function (x) { return x.revived; });
  assert.strictEqual(revived.length, 1, '招魂 1 只');
  // 2026-12-28 用户补充：复活的小兵变「尸」字，速度变快（150%）、血量变厚（150%）
  assert.strictEqual(revived[0].char, '尸', '亡魂显示为「尸」字');
  assert.strictEqual(revived[0].hp, Math.max(1, Math.floor(40 * 150 / 100)), '尸 150% 最大生命');
  assert.strictEqual(revived[0].maxHp, 60);
  assert.strictEqual(revived[0].speed, Math.max(1, Math.floor(26 * 150 / 100)), '尸移速为原兵 150%');
  assert.strictEqual(revived[0].corpse, true);
  assert.strictEqual(revived[0].dist, 0, '从路径入口出现');
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(B.enemies.filter(function (x) { return x.revived; }).length, 2, '每波最多复活 2 次');
  assert.strictEqual(startCast(b, B, e), null, '超过 2 次不再起手');

  // 黄天：敌方普通小兵移速 +12%，敌将每秒回 0.8% 最大生命
  clearUnits(B);
  e = bossWith(b, B, 'huangtian', 0, 1000);
  e.hp = 500;
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(B.htTicks, 100);
  assert.strictEqual(B.htPct, 12);
  assert.strictEqual(e.htTicks, 100);
  b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 100, speed: 26, hearts: 1, reward: 1, dist: 0 });
  en = B.enemies[B.enemies.length - 1];
  b.moveEnemy(B, en);
  assert.strictEqual(en.dist, Math.floor(26 * 112 / 100), '黄天期间普通敌兵移速 +12%');
  e.htRegenTicks = 1;
  e.skillCd = 999;
  b.updateBoss(B, e);
  assert.strictEqual(e.hp, 500 + Math.max(1, Math.floor(1000 * 0.8 / 100)), '每秒回复 0.8% 最大生命');
  for (i = 0; i < 100; i++) b.updateBoardStatuses(B);
  assert.strictEqual(B.htTicks, 0, '黄天持续结束后加速消失');
  en.dist = 0;
  b.moveEnemy(B, en);
  assert.strictEqual(en.dist, 26, '结束时移速回到基础值');

  // 降雨：我方攻速 -12%（按乘法拉长间隔），6 秒后恢复
  var b1 = noWaves(plain(78, 'yunmeng')), B1 = b1.boards[0];
  B1.wave = 1;
  e = bossWith(b1, B1, 'jiangyu', 0);
  assert.strictEqual(B1.cdFor({ cd: 18 }), 18, '未降雨时攻击间隔不变');
  assert.ok(castBoss(b1, B1, e));
  assert.strictEqual(B1.cdFor({ cd: 18 }), Math.ceil(18 * 100 / 88), '降雨后攻击间隔按 100/88 拉长');
  for (i = 0; i < 120; i++) b1.updateBoardStatuses(B1);
  assert.strictEqual(B1.rainTicks, 0);
  assert.strictEqual(B1.cdFor({ cd: 18 }), 18, '降雨结束恢复');
});

test('2026-12-27 压级 / 断粮 / 据守 / 奇袭 / 火攻：效果与解除', function () {
  var b = noWaves(plain(79, 'yiling')), B = b.boards[0], cells, u1, u2, e, en, i, before, gold0, fired, orig, cx, cy, total, d50;
  B.wave = 1;
  clearUnits(B);
  cells = freeCells(B);
  // 降级变形（WD-175）：最高级小兵变成另一个兵种并降 1 级；没有 >1 级的小兵时不起手
  u1 = troopAt(B, 'dao', 4, cells[0]);
  u2 = troopAt(B, 'gong', 2, cells[1]);
  e = bossWith(b, B, 'yaji', 0);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(u1.level, 3, '最高级小兵降 1 级（4→3）');
  assert.strictEqual(u1.type, 'gong', '刀按固定对照变成弓');
  assert.strictEqual(u1.code, 12, '变形后 code 同步更新（弓 = 10 + TROOP_CODE.gong(2)）');
  assert.strictEqual(u1.hitPop, 8, '命中带受击弹跳倒计时');
  assert.strictEqual(u2.level, 2, '其他小兵不受影响');
  assert.strictEqual(u2.type, 'gong', '其他小兵兵种不变');
  u2.level = 1;
  u1.level = 1;
  assert.strictEqual(startCast(b, B, e), null, '全员 1 级时降级变形不起手');

  // 断粮：期间击杀不掉馒头（含敌将），结束后恢复
  clearUnits(B);
  e = bossWith(b, B, 'duanliang', 0);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(B.famineTicks, 100, 'Ⅰ 档断粮 5 秒');
  gold0 = B.gold;
  b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 4, maxHp: 4, speed: 26, hearts: 1, reward: 1, dist: 0 });
  en = B.enemies[B.enemies.length - 1];
  b.hit(B, en, 99, null);
  assert.strictEqual(B.gold, gold0, '断粮期间击杀不掉馒头');
  B.famineTicks = 0;
  b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 4, maxHp: 4, speed: 26, hearts: 1, reward: 1, dist: 0 });
  en = B.enemies[B.enemies.length - 1];
  b.hit(B, en, 99, null);
  assert.strictEqual(B.gold, gold0 + 1, '断粮结束后击杀恢复 +1 馒头');

  // 据守：护盾先吃伤害，破盾后正常掉血，不免疫控制
  clearUnits(B);
  e = bossWith(b, B, 'jushou', 0, 1000);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(e.shield, 100, '护盾 = 10% 最大生命');
  assert.strictEqual(e.shieldTicks, 160, '护盾 8 秒');
  b.events.length = 0;
  b.hit(B, e, 30, null);
  assert.strictEqual(e.hp, 1000, '护盾抵消全部伤害');
  assert.strictEqual(e.shield, 70);
  b.hit(B, e, 100, null);
  assert.strictEqual(e.shield, 0);
  assert.strictEqual(e.shieldTicks, 0);
  assert.strictEqual(e.hp, 970, '破盾后溢出伤害正常结算');
  assert.ok(b.events.some(function (x) { return x.t === 'shieldBreak'; }), '破盾应发事件');

  // 奇袭：路径 50% 处刷 2 个卒
  clearUnits(B);
  e = bossWith(b, B, 'qixi', 0);
  assert.ok(castBoss(b, B, e));
  var zu = B.enemies.filter(function (x) { return !x.boss && x.type === 'zu'; });
  total = b.map.pathLen[0];
  d50 = Math.floor(total * 50 / 100);
  assert.strictEqual(zu.length, 2, '奇袭应刷 2 个卒');
  zu.forEach(function (z) {
    assert.strictEqual(z.char, '卒');
    assert.strictEqual(z.level, b.waveLevel(B));
    assert.strictEqual(z.hp, b.enemyBaseHp(B.wave, b.waveLevel(B), cfg.enemies.ENEMY_TYPES.zu.hpPct));
    assert.strictEqual(z.dist, d50, '落在路径 50% 处');
  });

  // 火攻（WD-175）：攻速 -50% 持续 3 秒，升级可扑灭；拖回兵营也可解除
  clearUnits(B);
  u1 = troopAt(B, 'dao', 1, cells[0]);
  cx = (u1.cell % 8) * 1000 + 500; cy = Math.floor(u1.cell / 8) * 1000 + 500;
  oneEnemy(b, B, cx, cy - 700, 99999);
  e = bossWith(b, B, 'huoqong', 0);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(u1.fireTicks, 60);
  assert.strictEqual(u1.firePct, 50);
  var st = unitStats(cfg, u1), expCd = Math.max(1, Math.ceil(B.cdFor(st) * 100 / 50));
  fired = 0; orig = b.emit;
  b.emit = function (ev) { if (ev.t === 'shoot' || ev.t === 'skill') fired++; orig.call(b, ev); };
  u1.cd = 0;
  b.unitAct(B, u1);
  assert.ok(fired > 0, '火攻不阻止攻击');
  assert.strictEqual(u1.cd, expCd, '火攻后攻击间隔按 100/50 拉长');
  b.emit = orig;
  // 合成升级扑灭火攻
  B.bench[0] = { kind: 'troop', type: 'dao', level: 1 };
  assert.strictEqual(B.doPlace(REC, 0, u1.cell), 'ok');
  assert.strictEqual(u1.level, 2);
  assert.strictEqual(u1.fireTicks, 0, '升级后火攻清除');
  assert.strictEqual(u1.firePct, 0);
  // 拖回兵营解除状态
  u1.chaosTicks = 50; u1.stunTicks = 50; u1.fireTicks = 50;
  var h = B.bench.indexOf(null);
  if (h < 0) { B.bench[1] = null; h = 1; }
  assert.strictEqual(B.doBack(b, u1.cell, h), 'ok');
  assert.ok(!B.bench[h].chaosTicks && !B.bench[h].stunTicks && !B.bench[h].fireTicks, '拖回兵营卡牌清空状态');
});

test('2026-12-27 敌方技能确定性：同种子两局同帧校验和一致', function () {
  function setup() {
    var b = noWaves(plain(81, 'julu')), B = b.boards[0], cells, i;
    B.wave = 1;
    clearUnits(B);
    cells = freeCells(B);
    for (i = 0; i < 4; i++) troopAt(B, i % 2 ? 'dao' : 'gong', 1 + (i % 3), cells[i]);
    var e = bossWith(b, B, 'hunluan', 0);
    return { b: b, B: B, e: e };
  }
  var s1 = setup(), s2 = setup(), i;
  // WD-175：混乱弹道飞行 12 帧后落地才生效，持续 60 帧；120 帧内正好能看到命中状态
  for (i = 0; i < 120; i++) {
    s1.b.tick++; s1.b.updateBoardStatuses(s1.B); s1.b.updateBoss(s1.B, s1.e);
    s2.b.tick++; s2.b.updateBoardStatuses(s2.B); s2.b.updateBoss(s2.B, s2.e);
    assert.strictEqual(s1.b.checksum(), s2.b.checksum(), '第 ' + i + ' 帧校验和应一致');
  }
  assert.ok(s1.B.units.some(function (u) { return u.chaosTicks > 0; }), '应至少命中过一次混乱');
});

test('2026-12-28 82号：守关将四档速度/步态、12图36将分配、西凉骑兵与累乘倍率配置齐全', function () {
  var T = cfg.enemies.BOSS_SPEED_TIERS, G = cfg.enemies.BOSS_GAIT, E = cfg.enemies.ENEMY_TYPES;
  assert.strictEqual(T.fast.speed, 36, '快档 36');
  assert.strictEqual(T.mid.speed, 24, '中档 24');
  assert.strictEqual(T.slow.speed, 16, '慢档 16');
  assert.strictEqual(T.heavy.speed, 12, '极慢档 12');
  assert.ok(T.fast.speed > E.zu.speed, '快档守关将应快过最快的普通小兵（卒 34）');
  assert.ok(T.slow.speed < E.other.speed, '慢档守关将应慢过最慢的普通小兵（其他 20）');
  assert.ok(E.qibing && E.qibing.speed === 44 && E.qibing.char === '骑' && E.qibing.hpPct === 70, '西凉骑兵配置');
  ['fast', 'mid', 'slow', 'heavy'].forEach(function (k) {
    assert.ok(G[k] && G[k].ampMilli > 0 && G[k].tilt > 0 && G[k].bob > 0 && G[k].periodTicks >= 16, '步态 ' + k + ' 应完整');
  });
  var total = 0, used = {};
  cfg.MAP_ORDER.forEach(function (mid) {
    var m = cfg.MAPS[mid];
    assert.ok(m.bossTiers && m.bossTiers.length === 3, mid + ' 应有 3 个守关将速度档');
    m.bossTiers.forEach(function (k) { assert.ok(T[k], mid + ' 出现未知速度档 ' + k); used[k] = 1; });
    total += m.bossTiers.length;
  });
  assert.strictEqual(total, 36, '12 图 × 3 将 = 36 名守关将全部有速度档');
  assert.ok(used.fast && used.mid && used.slow, '现有 12 图至少用到快/中/慢三档');
  assert.deepStrictEqual(cfg.units.levelMul, [1000, 1500, 2100, 2730, 3276], '审查 C1：按原版累乘 1.5/1.4/1.3/1.2');
});

test('2026-12-28 82号：守关将按档取速度、左右摆只在 ox/oy 不改 x/y，同种子可重演', function () {
  var b = noWaves(plain(91, 'julu')), B = b.boards[0], e, x0, y0, ox0, oy0, b2, B2, e2, i;
  B.wave = 5; B.bossCount = 0;
  e = b.rollEnemy(B, true);
  assert.strictEqual(e.speed, 36); assert.strictEqual(e.gait, 'fast'); assert.strictEqual(e.speedTier, 'fast');
  e = b.rollEnemy(B, true);
  assert.strictEqual(e.speed, 16); assert.strictEqual(e.gait, 'slow'); assert.strictEqual(e.speedTier, 'slow');
  e = b.rollEnemy(B, true);
  assert.strictEqual(e.speed, 24); assert.strictEqual(e.gait, 'mid'); assert.strictEqual(e.speedTier, 'mid');
  clearUnits(B); B.enemies = [];
  var boss = bossWith(b, B, 'tieji', 0, 99999);
  boss.dist = 1500; boss.walkTick = 20; b.placeEnemy(B, boss);
  x0 = boss.x; y0 = boss.y; ox0 = boss.ox; oy0 = boss.oy;
  assert.ok(ox0 !== 0 || oy0 !== 0, '走到一定帧数后应产生左右/上下摆偏移');
  boss.walkTick = 0; b.placeEnemy(B, boss);
  assert.strictEqual(boss.x, x0, '摆偏移不改变规则用 x');
  assert.strictEqual(boss.y, y0, '摆偏移不改变规则用 y');
  // 同种子重演：走 40 帧后校验和与偏移量完全一致
  function runOne() {
    var bb = noWaves(plain(93, 'julu')), BB = bb.boards[0], ee;
    clearUnits(BB); BB.enemies = [];
    BB.wave = 5;
    ee = bossWith(bb, BB, 'tieji', 0, 99999);
    ee.dist = 200; ee.speed = 36; ee.gait = 'fast';
    for (var k = 0; k < 36; k++) bb.moveEnemy(BB, ee);
    return { sum: bb.checksum(), ox: ee.ox, oy: ee.oy, x: ee.x, y: ee.y };
  }
  var r1 = runOne(), r2 = runOne();
  assert.deepStrictEqual(r1, r2, '同种子两局的守关将步态与校验和应完全一致');
  assert.ok(r1.ox !== 0 || r1.oy !== 0, '走 36 帧应出现摆偏移');
});

test('2026-12-28 82号：铁骑号令按波次召 1–5 只西凉骑兵、从后方出现、有上限且不进招魂池', function () {
  function castTieji(wave, preAlive) {
    var b = noWaves(plain(92, 'dingjunshan')), B = b.boards[0], i, e, before, ev, orig;
    clearUnits(B); B.enemies = []; B.wave = wave; B.waveDead = [];
    for (i = 0; i < (preAlive || 0); i++) {
      b.spawnEnemy(B, { boss: false, type: 'qibing', char: '骑', name: '', level: 1, hp: 10, speed: 44, hearts: 1, reward: 1, dist: 100, summoned: true });
    }
    e = bossWith(b, B, 'tieji', 0, 999999);
    e.dist = 2000; b.placeEnemy(B, e);
    before = B.enemies.length;
    b.castEvents = []; orig = b.emit;
    b.emit = function (x) { if (x.t === 'enemySkill') b.castEvents.push(x); orig.call(b, x); };
    assert.ok(castBoss(b, B, e), '铁骑号令应能完成一次预警+结算');
    b.emit = orig;
    ev = b.castEvents[b.castEvents.length - 1];
    return { b: b, B: B, boss: e, ev: ev, added: B.enemies.slice(before) };
  }
  var expect = { 5: 1, 10: 2, 15: 3, 20: 4, 25: 5, 30: 5 };
  Object.keys(expect).forEach(function (wv) {
    var r = castTieji(Number(wv), 0), qs = r.added.filter(function (x) { return x.type === 'qibing'; }), i, lvl;
    assert.strictEqual(qs.length, expect[wv], '第 ' + wv + ' 波应召 ' + expect[wv] + ' 只西凉骑兵');
    assert.strictEqual(r.ev.amount, expect[wv]);
    assert.strictEqual(r.ev.count, expect[wv]);
    lvl = r.b.waveLevel(r.B);
    for (i = 0; i < qs.length; i++) {
      assert.strictEqual(qs[i].char, '骑');
      assert.strictEqual(qs[i].speed, 44, '西凉骑兵速度 44（全场最快）');
      assert.strictEqual(qs[i].summoned, true, '标记为召唤物');
      assert.strictEqual(qs[i].level, lvl, '骑兵等级随当波成长');
      assert.strictEqual(qs[i].maxHp, r.b.enemyBaseHp(Number(wv), lvl, 70), '骑兵血量随当波成长');
      assert.strictEqual(qs[i].dist, 2000 - 70 - i * 40, '第 ' + i + ' 只从守关将身后 70+40i 毫格出现');
    }
  });
  // 场上已有 7 只时第 25 波最多再召 1 只（maxAlive=8）；已有 8 只时被打断
  var r7 = castTieji(25, 7), q7 = r7.added.filter(function (x) { return x.type === 'qibing'; });
  assert.strictEqual(q7.length, 1, '场上上限 8：已有 7 只只补 1 只');
  assert.strictEqual(r7.ev.amount, 1); assert.strictEqual(r7.ev.count, 5);
  var r8 = castTieji(25, 8), q8 = r8.added.filter(function (x) { return x.type === 'qibing'; });
  assert.strictEqual(q8.length, 0, '场上已有 8 只不再召');
  assert.strictEqual(r8.ev.interrupted, true);
  // 西凉骑兵被击杀不进本波死亡池（不会被招魂反复拉成尸字）
  var rk = castTieji(5, 0), qk = rk.added.filter(function (x) { return x.type === 'qibing'; })[0];
  rk.b.hit(rk.B, qk, 999999, null, null);
  assert.strictEqual(rk.B.waveDead.length, 0, '召唤的西凉骑兵不进招魂池');
});

test('2026-12-28 审查 B2/B3/C3/F2/F4：蓝将可换装、武将免疫指向技能、杀将 +10、旧表合并、clone 隔离', function () {
  var U = cfg.units, i, j, hid, h, n, w, hid2;
  // B2：3 级紫将（quality='blue'）默认武器是别人专属时也能换同类其他武器，可换装数 > 1
  U.HERO_ORDER.forEach(function (id) {
    if (U.HEROES[id].quality !== 'blue') return;
    var own = U.WEAPONS[U.HEROES[id].weapon], cnt = 0;
    Object.keys(U.WEAPONS).forEach(function (wid) {
      if (U.heroAcceptsWeapon(id, wid) && U.WEAPONS[wid].cls === own.cls) cnt++;
    });
    assert.ok(cnt > 1, '蓝将 ' + id + ' 应能换同类武器（可换 ' + cnt + ' 件）');
  });
  // B3：武将不吃指向性敌方技能（魅惑/封印等只选小兵）
  var b = noWaves(plain(94, 'julu')), B = b.boards[0], c = freeCells(B)[0], e;
  clearUnits(B);
  var hero = B.addUnit({ kind: 'hero', hero: 'zhaoyun', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' });
  assert.strictEqual(b.livingTroops(B).length, 0);
  e = bossWith(b, B, 'meihuo', 0, 99999);
  var cast = b.buildBossCast(B, e, cfg.enemies.BOSS_SKILLS.meihuo);
  assert.strictEqual(cast, null, '场上只有武将时魅惑没有合法目标');
  var tcell = freeCells(B)[0];
  var tr = troopAt(B, 'dao', 1, tcell);
  e = bossWith(b, B, 'hunluan', 0, 99999);
  cast = b.buildBossCast(B, e, cfg.enemies.BOSS_SKILLS.hunluan);
  assert.ok(cast && cast.targets.length === 1 && cast.targets[0].id === tr.id, '指向技能只选小兵，不选武将');
  // C3：守关将击杀 +10 馒头
  clearUnits(B); B.enemies = [];
  var b3 = noWaves(plain(95, 'julu')), B3 = b3.boards[0], gold0, e3;
  clearUnits(B3); B3.enemies = []; B3.gold = 0; B3.wave = 5; B3.bossCount = 0;
  e3 = b3.rollEnemy(B3, true);
  assert.strictEqual(e3.reward, 10, '守关将奖励 +10');
  b3.spawnEnemy(B3, e3);
  gold0 = B3.gold;
  b3.hit(B3, B3.enemies[B3.enemies.length - 1], 99999999, null, null);
  assert.strictEqual(B3.gold - gold0, 10, '击杀守关将实际到手 +10 馒头');
  // F2：旧 ENEMIES 表已合并删除
  assert.strictEqual(cfg.enemies.ENEMIES, undefined, '旧 ENEMIES 表不应再存在');
  assert.ok(cfg.enemies.BOSS_CFG && cfg.enemies.BOSS_CFG.reward === 10);
  // F4：Board.clone() 深拷贝 enemies，改副本不影响原局
  var b4 = noWaves(plain(96, 'julu')), B4 = b4.boards[0], en;
  clearUnits(B4); B4.enemies = [];
  en = bossWith(b4, B4, 'tieji', 0, 500);
  var cpB = B4.clone();
  cpB.enemies[0].hp = 1;
  cpB.enemies.push({ hp: 9 });
  assert.strictEqual(B4.enemies[0].hp, 500, 'clone 改敌人血量不影响原局');
  assert.strictEqual(B4.enemies.length, 1, 'clone 改敌人数组不影响原局');
});

test('2026-12-28 审查 B6/C2：锁格上限读 maxTargets 配置；刀攻击最高、骑范围攻击且较弱', function () {
  var Sp = cfg.enemies.BOSS_SKILLS.suoge, B = null, b, e, before;
  // B6：临时把 maxTargets 改小，Ⅲ 档锁格数应跟着变
  var oldT = Sp.targets, oldM = Sp.maxTargets;
  try {
    Sp.targets = 5; Sp.maxTargets = 2;
    b = noWaves(plain(97, 'julu')); B = b.boards[0];
    clearUnits(B); B.enemies = []; B.locked = {}; B.wave = 5;
    e = bossWith(b, B, 'suoge', 2, 99999);
    castBoss(b, B, e);
    var locked = 0;
    Object.keys(B.locked).forEach(function (k) { if (B.locked[k] && B.locked[k].ticks > 0) locked++; });
    assert.strictEqual(locked, 2, 'Ⅲ 档上限应读 maxTargets=2');
  } finally {
    Sp.targets = oldT; Sp.maxTargets = oldM;
  }
  // C2：兵种定位
  var T = cfg.units.TROOPS;
  Object.keys(T).forEach(function (k) {
    if (k === 'dao') return;
    assert.ok(T.dao.dmg >= T[k].dmg, '刀兵攻击应最高（dao=' + T.dao.dmg + ', ' + k + '=' + T[k].dmg + '）');
  });
  assert.strictEqual(T.qi.attack, 'area', '骑兵应为范围攻击');
  assert.ok(T.qi.splash > 0, '骑兵范围半径 > 0');
  assert.ok(T.qi.dmg < T.dao.dmg && T.qi.dmg < T.chui.dmg, '骑兵攻击应比刀/锤弱');
  // 骑兵范围攻击实测能同时打中相邻的两个敌人
  b = noWaves(plain(98, 'julu')); B = b.boards[0];
  clearUnits(B); B.enemies = [];
  var c = freeCells(B)[0], cx = (c % 8) * 1000 + 500, cy = Math.floor(c / 8) * 1000 + 500;
  var u = B.addUnit({ kind: 'troop', type: 'qi', level: 1, cell: c });
  var e1 = oneEnemy(b, B, cx, cy - 800, 99999), e2 = oneEnemy(b, B, cx + 500, cy - 800, 99999);
  e1.dist = 900; e2.dist = 800;
  u.cd = 0; b.unitAct(B, u);
  resolve(b, 40, B);
  assert.ok(e1.hp < 99999 && e2.hp < 99999, '骑兵范围攻击应同时打中主目标及周围 1 格的敌人');
});

// ---------- 2026-12-28 WD-173：技能节奏 / 控制抗性 / 击退递减 / 推进保底 / 第30波裁决 ----------
test('WD-173 技能三道门：命中攒满+冷却+每波上限；第10波黄忠最多1次，第18波起每波2次；硬控30秒且每波1次', function () {
  var P = cfg.enemies.HERO_PACE, k;
  function mk(id, lv) {
    var b = noWaves(plain(111)), B = b.boards[0];
    clearUnits(B);
    var c = freeCells(B)[0], cx = (c % 8) * 1000 + 500, cy = Math.floor(c / 8) * 1000 + 500;
    var u = B.addUnit({ kind: 'hero', hero: id, level: lv, cell: c, weapon: cfg.units.HEROES[id].weapon, weaponQuality: 'white' });
    var e = oneEnemy(b, B, cx, cy - 700, 1e9);
    return { b: b, B: B, u: u, e: e, st: unitStats(cfg, u) };
  }
  // 冷却/上限曲线配置
  var h0 = mk('huangzhong', 5);
  assert.strictEqual(h0.b.isCtrlSkill(h0.st.skill), false, '黄忠对天散射是输出技能，不是硬控');
  h0.B.wave = 10; assert.strictEqual(h0.b.heroSkillCdTicks(h0.B, h0.st.skill), P.cdEarlyTicks, '1~12 波冷却 24 秒');
  assert.strictEqual(h0.b.heroSkillWaveCap(h0.B, h0.st.skill), P.outCapEarly);
  h0.B.wave = 13; assert.strictEqual(h0.b.heroSkillCdTicks(h0.B, h0.st.skill), P.cdMidTicks, '13~17 波冷却 18 秒');
  assert.strictEqual(h0.b.heroSkillWaveCap(h0.B, h0.st.skill), P.outCapMid);
  h0.B.wave = 18; assert.strictEqual(h0.b.heroSkillCdTicks(h0.B, h0.st.skill), P.cdLateTicks, '18 波起冷却 14 秒');
  assert.strictEqual(h0.b.heroSkillWaveCap(h0.B, h0.st.skill), P.outCapLate);
  // 命中没攒满不放
  for (k = 0; k < 120; k++) { h0.b.tick++; h0.u.hits = 0; h0.b.chargeActive(h0.B, h0.u, h0.st, h0.e); }
  assert.strictEqual(h0.u.skillCasts || 0, 0, '命中未攒满时不应放技能');
  // 第 10 波：每帧都把充能顶满，440 帧（22 秒）内也最多 1 次
  var h = mk('huangzhong', 5);
  h.B.wave = 10;
  for (k = 0; k < 440; k++) { h.b.tick++; h.u.hits = h.st.skill.every - 1; h.b.chargeActive(h.B, h.u, h.st, h.e); }
  assert.strictEqual(h.u.skillCasts, 1, '第 10 波黄忠最多放 1 次技能');
  // 第 18 波：440 帧内冷却 280 帧，可放 2 次（至少 2 次 × 每波 22 秒）
  h.B.wave = 18; h.u.skillWave = -1; h.u.skillCasts = 0; h.u.skillNextTick = 0; h.u.hits = 0;
  for (k = 0; k < 440; k++) { h.b.tick++; h.u.hits = h.st.skill.every - 1; h.b.chargeActive(h.B, h.u, h.st, h.e); }
  assert.strictEqual(h.u.skillCasts, 2, '第 18 波起黄忠每波至少放 2 次技能');
  // 硬控类（刘备仁德）：30 秒冷却 + 每波 1 次，第 18 波也不涨
  var lb = mk('liubei', 5);
  assert.strictEqual(lb.b.isCtrlSkill(lb.st.skill), true, '仁德属于硬控/减速类');
  lb.B.wave = 5;
  assert.strictEqual(lb.b.heroSkillCdTicks(lb.B, lb.st.skill), P.ctrlCdTicks, '硬控冷却固定 30 秒');
  for (k = 0; k < 800; k++) { lb.b.tick++; lb.u.hits = lb.st.skill.every - 1; lb.b.chargeActive(lb.B, lb.u, lb.st, lb.e); }
  assert.strictEqual(lb.u.skillCasts, 1, '硬控每波最多 1 次');
  lb.B.wave = 18; lb.u.skillWave = -1; lb.u.skillCasts = 0; lb.u.skillNextTick = 0;
  for (k = 0; k < 800; k++) { lb.b.tick++; lb.u.hits = lb.st.skill.every - 1; lb.b.chargeActive(lb.B, lb.u, lb.st, lb.e); }
  assert.strictEqual(lb.u.skillCasts, 1, '第 18 波硬控仍然每波最多 1 次');
  // 四个硬控类都在清单里
  var kinds = ['slowAll', 'warlordKill', 'feiRoar', 'skySpears'];
  for (k = 0; k < kinds.length; k++) assert.strictEqual(h0.b.isCtrlSkill({ kind: kinds[k] }), true, kinds[k] + ' 应为硬控类');
});

test('WD-173 控制抗性：控制中不可刷新、结束后免疫、波次衰减、第30波免疫、Boss 21波起免疫', function () {
  var W = cfg.enemies.WAVES;
  var b = noWaves(plain(112)), B = b.boards[0];
  clearUnits(B); B.enemies = [];
  function spawnOne(boss) {
    return b.spawnEnemy(B, boss ? { boss: true, type: 'boss', char: '将', name: '测试将', level: 0, hp: 1e9, speed: 16, hearts: 3, reward: 1 }
      : { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 1e9, speed: 10, hearts: 1, reward: 1 });
  }
  // 1~10 波：100% 时长；控制中不可刷新；结束后进入 8 秒免疫
  B.wave = 10;
  var e = spawnOne(false);
  assert.strictEqual(b.stunEnemy(B, e, 40), 40, '第 10 波眩晕 40 帧全额生效');
  assert.strictEqual(e.stun, 40);
  assert.strictEqual(e.ccImm, 40 + W.ccImmTicks, '控制结束后还要免疫 8 秒（160 帧）');
  assert.strictEqual(b.stunEnemy(B, e, 40), 0, '眩晕中不能刷新/续控');
  e.stun = 0;
  assert.strictEqual(b.stunEnemy(B, e, 40), 0, '控制刚结束的免疫期内不能再控');
  assert.strictEqual(b.freezeEnemy(B, e, 40), 0, '免疫期内也不能被冻结');
  e.ccImm = 0;
  assert.strictEqual(b.stunEnemy(B, e, 40), 40, '免疫期过后可以再次被控');
  // 11~20 波：控制时长 75%
  B.wave = 11;
  var e2 = spawnOne(false);
  assert.strictEqual(b.stunEnemy(B, e2, 40), 30, '第 11 波起控制时长 75%');
  // 21~25 波：50%；Boss 21 波起免疫硬控
  B.wave = 21;
  var e3 = spawnOne(false);
  assert.strictEqual(b.freezeEnemy(B, e3, 40), 20, '第 21 波起控制时长 50%');
  assert.strictEqual(e3.freeze, 20);
  assert.strictEqual(e3.ccImm, 20 + W.ccImmMidTicks, '第 21 波起免疫期 10 秒（200 帧）');
  var boss = spawnOne(true);
  assert.strictEqual(b.stunEnemy(B, boss, 40), 0, '第 21 波起 Boss 免疫硬控');
  assert.strictEqual(b.freezeEnemy(B, boss, 40), 0, 'Boss 第 21 波起也免疫冻结');
  // 10 波时 Boss 只吃一半控制；带 bossTicks 的专属控制不二次减半
  B.wave = 10;
  var boss2 = spawnOne(true);
  assert.strictEqual(b.stunEnemy(B, boss2, 40), 20, 'Boss 控制时长再减半');
  boss2.stun = 0; boss2.ccImm = 0;
  assert.strictEqual(b.stunEnemy(B, boss2, 40, true), 40, '技能自带的 bossTicks 不再二次减半');
  // 26~29 波：25%，免疫期 12 秒
  B.wave = 26;
  var e4 = spawnOne(false);
  assert.strictEqual(b.stunEnemy(B, e4, 40), 10, '第 26 波起控制时长 25%');
  assert.strictEqual(e4.ccImm, 10 + W.ccImmHighTicks, '第 26 波起免疫期 12 秒（240 帧）');
  // 第 30 波：所有敌人免疫硬控
  B.wave = 30;
  var e5 = spawnOne(false);
  assert.strictEqual(b.stunEnemy(B, e5, 40), 0, '第 30 波普通敌人免疫硬控');
  assert.strictEqual(b.freezeEnemy(B, e5, 40), 0, '第 30 波普通敌人免疫冻结');
  assert.strictEqual(e5.stun, 0); assert.strictEqual(e5.freeze, 0);
  // 破军状态中免疫控制
  B.wave = 5;
  var e6 = spawnOne(false);
  e6.rushTicks = 5;
  assert.strictEqual(b.stunEnemy(B, e6, 40), 0, '破军推进中的敌人免疫控制');
});

test('WD-173 击退防锁：连续击退 100%→50%→25%→0，12 秒不挨推后重置，8 秒防连退', function () {
  var W = cfg.enemies.WAVES;
  var b = noWaves(plain(113)), B = b.boards[0];
  clearUnits(B); B.enemies = [];
  var e = b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 1e9, speed: 10, hearts: 1, reward: 1 });
  e.dist = 5000; e.guard = 0; e.knockRes = 0; e.knockResAt = 0;
  b.tick = 100;
  b.knockBack(B, e, 1000);
  assert.strictEqual(e.dist, 4000, '第 1 次击退 100%（推 1 格）');
  assert.strictEqual(e.guard, W.knockGuardTicks, '防连退 8 秒（160 帧）');
  b.knockBack(B, e, 1000);
  assert.strictEqual(e.dist, 4000, '防连退期间再推无效');
  e.guard = 0;
  b.knockBack(B, e, 1000);
  assert.strictEqual(e.dist, 3500, '第 2 次击退 50%（推 0.5 格）');
  e.guard = 0;
  b.knockBack(B, e, 1000);
  assert.strictEqual(e.dist, 3250, '第 3 次击退 25%（推 0.25 格）');
  e.guard = 0;
  b.knockBack(B, e, 1000);
  assert.strictEqual(e.dist, 3250, '第 4 次起不再后退（0%）');
  // 12 秒（240 帧）不挨推后重新从 100% 起算
  b.tick += W.knockResetTicks + 1;
  e.guard = 0;
  b.knockBack(B, e, 1000);
  assert.strictEqual(e.dist, 2250, '12 秒不挨推后击退倍率重置为 100%');
  // 弩兵重弩击退走同一套递减（nuKnock 只登记倒退量，不越界）
  var e2 = b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 1e9, speed: 10, hearts: 1, reward: 1 });
  e2.dist = 5000; e2.guard = 0; e2.knockRes = 0; e2.knockResAt = 0;
  b.nuKnock(B, e2, 1000);
  assert.ok(e2.retreat && e2.retreat.left === 1000, '重弩第 1 次击退 100%');
  b.retreatEnemy(B, e2); b.retreatEnemy(B, e2); b.retreatEnemy(B, e2); b.retreatEnemy(B, e2);
  assert.strictEqual(e2.dist, 4000, '重弩击退 4 帧滑退后仍落后 1 格');
});

test('WD-173 推进保底：连续 8 秒没向前推进即触发 6 秒破军，清控免控并加速 130%', function () {
  var W = cfg.enemies.WAVES;
  var b = noWaves(plain(114)), B = b.boards[0];
  clearUnits(B); B.enemies = [];
  var e = b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 1e9, speed: 20, hearts: 1, reward: 1 });
  assert.ok(W.stallSpeedPct > 100 && W.stallRushTicks > 0);
  var k, d0, d1;
  // 模拟一直被控：每帧把眩晕顶回去，敌人原地不动
  for (k = 0; k < W.stallAfterTicks - 1; k++) { e.stun = 50; b.tick++; b.updateSide(B); }
  assert.strictEqual(e.rushTicks || 0, 0, '还没到 8 秒不应触发破军');
  e.stun = 50; b.tick++; b.updateSide(B);
  assert.ok(e.rushTicks > 0, '连续 8 秒没推进应触发破军');
  assert.strictEqual(e.stun, 0, '破军清掉当前眩晕');
  assert.strictEqual(b.stunEnemy(B, e, 30), 0, '破军期间免疫控制');
  d0 = e.dist;
  for (k = 0; k < 10; k++) { b.tick++; b.updateSide(B); }
  d1 = e.dist;
  assert.ok(d1 > d0, '破军期间持续向前推进：' + d0 + ' -> ' + d1);
  assert.ok(d1 - d0 >= 20 * 10, '破军期间移速至少 ×130%（10 帧至少走 260 毫格，实际 ' + (d1 - d0) + '）');
  // 正常前进的敌人不会被误判为停滞（不会无故触发破军）
  var e2 = b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 1e9, speed: 20, hearts: 1, reward: 1 });
  for (k = 0; k < W.stallAfterTicks + 20; k++) { b.tick++; b.updateSide(B); }
  assert.strictEqual(e2.rushTicks || 0, 0, '正常前进的敌人不应触发破军');
  assert.ok(e2.dist > 0);
});

test('WD-173 第 30 波天劫裁决：不再开第 31 波；最后一只出完 25 秒强制裁决；心→击杀→伤害→馒头→种子先手', function () {
  var W = cfg.enemies.WAVES;
  assert.strictEqual(W.finalWave, 30);
  assert.strictEqual(W.finalJudgeDelayTicks, 500);
  // 第 30 波出完后不再开下一波，并登记 25 秒强制裁决
  var b = noWaves(plain(115)), B = b.boards[0];
  clearUnits(B); B.enemies = [];
  B.wave = 30; B.spawnLeft = 1; B.bossLeft = 0; B.spawnTick = 0; B.nextWaveTick = 0; B.finalJudgeTick = 0;
  b.tick = 50;
  b.updateWaves(B);
  assert.strictEqual(B.spawnLeft, 0, '第 30 波最后一只已出完');
  assert.strictEqual(B.finalJudgeTick, 50 + W.finalJudgeDelayTicks, '最后一只出完登记 25 秒后强制裁决');
  assert.strictEqual(B.nextWaveTick, 0, '第 30 波不再预约下一波');
  B.enemies = [];
  b.tick = 300;
  b.updateWaves(B);
  assert.strictEqual(B.wave, 30, '第 30 波时间到了也不开第 31 波');
  // 裁决顺序（每项各造一局，均无存活敌人、双方都已在第 30 波出完）
  function judge(seed, setup) {
    var bt = plain(seed), i;
    for (i = 0; i < 2; i++) {
      bt.boards[i].wave = 30; bt.boards[i].spawnLeft = 0; bt.boards[i].bossLeft = 0; bt.boards[i].enemies = [];
      bt.boards[i].dead = false; bt.boards[i].finalJudgeTick = 0;
      bt.boards[i].hearts = 10; bt.boards[i].kills = 0; bt.boards[i].dealt = 0; bt.boards[i].earned = 0;
    }
    setup(bt.boards[0], bt.boards[1]);
    bt.tick = 100;
    bt.checkFinalJudge();
    assert.strictEqual(bt.ended, true, '第 30 波结束后必须分胜负');
    assert.strictEqual(bt.result.reason, 'final', '裁决写 reason=final');
    assert.ok(bt.result.winner === 0 || bt.result.winner === 1, '绝不判平');
    return bt.result.winner;
  }
  assert.strictEqual(judge(1, function (A, C) { A.hearts = 5; C.hearts = 6; }), 1, '先比剩余心：心多者胜');
  assert.strictEqual(judge(1, function (A, C) { A.hearts = 8; C.hearts = 8; A.kills = 3; C.kills = 9; }), 1, '心相同比击杀数');
  assert.strictEqual(judge(1, function (A, C) { A.hearts = 8; C.hearts = 8; A.kills = 5; C.kills = 5; A.dealt = 100; C.dealt = 50; }), 0, '击杀相同比累计伤害');
  assert.strictEqual(judge(1, function (A, C) { A.hearts = 8; C.hearts = 8; A.kills = 5; C.kills = 5; A.dealt = 100; C.dealt = 100; A.earned = 12; C.earned = 40; }), 1, '伤害相同比累计获得馒头');
  var oddWin = judge(117, function () {});
  assert.strictEqual(oddWin, 117 & 1, '全同则按本局种子奇偶定先手（确定性、绝不判平）');
  // 有敌人还活着且没到强制裁决点：不提前裁决
  var bt2 = plain(118);
  for (var i2 = 0; i2 < 2; i2++) {
    bt2.boards[i2].wave = 30; bt2.boards[i2].spawnLeft = 0; bt2.boards[i2].bossLeft = 0; bt2.boards[i2].enemies = [];
    bt2.boards[i2].dead = false; bt2.boards[i2].finalJudgeTick = 150; bt2.boards[i2].hearts = 10;
  }
  bt2.boards[0].enemies = [{ hp: 100, gone: false }];
  bt2.boards[1].enemies = [{ hp: 100, gone: false }];
  bt2.tick = 120;
  bt2.checkFinalJudge();
  assert.strictEqual(bt2.ended, false, '场上还有敌人、未到 25 秒强制点时不裁决');
  bt2.tick = 150;
  bt2.checkFinalJudge();
  assert.strictEqual(bt2.ended, true, '到 25 秒强制裁决点必须结束');
  // 累计伤害/馒头随克隆一起复制
  var cp = bt2.boards[0].clone();
  cp.dealt = 321; cp.earned = 77;
  assert.ok(cp.dealt === 321 && cp.earned === 77, 'clone 保留 dealt/earned 字段');
});

test('2026-12-28 WD-174：守关将 15 技能重排为平均约 5 秒一次；档位每档 -2 帧；孙尚香横排名单', function () {
  var S = cfg.enemies.BOSS_SKILLS, T = cfg.enemies.BOSS_TIER, keys = Object.keys(S), sum = 0, slowest = 0, fastest = 999, i, k, cyc;
  assert.strictEqual(keys.length, 15, '15 个守关将技能');
  for (i = 0; i < keys.length; i++) {
    k = keys[i];
    cyc = S[k].cd + S[k].warn;
    sum += cyc;
    if (cyc > slowest) slowest = cyc;
    if (cyc < fastest) fastest = cyc;
    assert.ok(cyc >= 80 && cyc <= 125, k + ' 单次循环应在 4~6.25 秒（80~125 帧），实际 ' + cyc);
  }
  var avg = sum / keys.length;
  assert.ok(Math.abs(avg - 101) < 1, 'Ⅰ 档 15 技能平均循环 ≈101 帧 ≈5.05 秒，实际 ' + avg.toFixed(2));
  assert.strictEqual(T.cdCut, 2, '每高一档冷却 -2 帧（-0.1 秒）');
  assert.strictEqual(T.cdMin, 40, 'Ⅳ 档冷却下限 40 帧，不能沿用旧的 120 把新 CD 全部抬高');
  // 实际跑：黄天（自身增益，不依赖目标）两次施放的间隔应 = cd(80) + warn(20) + 1 帧边界
  var b = noWaves(plain(96, 'julu')), B = b.boards[0], e, evs = [], t;
  clearUnits(B); B.enemies = [];
  e = bossWith(b, B, 'huangtian', 0, 999999);
  for (t = 1; t <= 320; t++) {
    b.tick = t;
    b.events.length = 0;
    b.updateBoss(B, e);
    if (b.events.length) {
      var last = b.events[b.events.length - 1];
      if (last.t === 'enemySkill') evs.push(t);
    }
  }
  assert.ok(evs.length >= 2, '320 帧内应至少施放 2 次黄天，实际 ' + evs.length);
  assert.strictEqual(evs[1] - evs[0], 101, '黄天两次施放间隔应为 101 帧（5.05 秒），实际 ' + (evs[1] - evs[0]));
  // 孙尚香横排：只有她在横排名单里
  assert.deepStrictEqual(cfg.enemies.BOSS_HORIZONTAL_NAMES, ['孙尚香']);
  assert.ok(cfg.MAPS.yunmeng.bosses.indexOf('孙尚香') >= 0, '云梦图应配置孙尚香');
  assert.ok(cfg.enemies.BOSS_HORIZONTAL_NAMES.indexOf('张角') < 0, '其余守关将（如张角）不在横排名单，仍竖排');
});

test('2026-12-28 WD-175：技能命中对齐弹道、魅惑/噬兵/变形/火攻/击晕/招魂命中效果', function () {
  // 魅惑：预警结束只发 enemySkillLaunch，目标在飞行期间仍在原位；飞行 lag 帧后才真正变成敌兵
  var b = noWaves(plain(95, 'yunmeng')), B = b.boards[0], cells, u, e, t, i, evs, launchT = -1, hitT = -1, aliveDuring = true, hitEv = null, launchEv = null;
  B.wave = 1;
  clearUnits(B);
  cells = freeCells(B);
  u = troopAt(B, 'gong', 2, cells[0]);
  e = bossWith(b, B, 'meihuo', 0);
  for (t = 1; t <= 200 && hitT < 0; t++) {
    b.tick = t;
    b.events.length = 0;
    b.updateBoss(B, e);
    for (i = 0; i < b.events.length; i++) {
      evs = b.events[i];
      if (evs.t === 'enemySkillLaunch') { launchT = t; launchEv = evs; }
      if (evs.t === 'enemySkill') { hitT = t; hitEv = evs; }
    }
    if (launchT > 0 && hitT < 0 && B.units.indexOf(u) < 0) aliveDuring = false;
  }
  assert.ok(launchEv && hitEv, '应先发起飞事件、再发命中事件');
  assert.strictEqual(launchEv.travelTicks, cfg.enemies.BOSS_SKILLS.meihuo.lag, '起飞事件带飞行帧数');
  assert.strictEqual(hitT - launchT, cfg.enemies.BOSS_SKILLS.meihuo.lag, '飞行 lag 帧后落地结算');
  assert.ok(aliveDuring, '弹道飞行期间目标小兵仍站在原位（不再提前消失）');
  assert.strictEqual(B.units.indexOf(u), -1, '命中后原小兵才被转化移除');
  assert.strictEqual(hitEv.oldCh, '弓', '命中事件带原兵种字用于转化动画');
  assert.strictEqual(hitEv.oldLevel, 2);
  assert.strictEqual(B.enemies.filter(function (x) { return x.type === 'converted' && x.char === '弓'; }).length, 1, '转化成带原字的敌兵');
  // 冷却已扣掉飞行帧，总循环不变
  assert.strictEqual(e.skillCd, cfg.enemies.BOSS_SKILLS.meihuo.cd - cfg.enemies.BOSS_SKILLS.meihuo.lag, '魅惑冷却扣除飞行帧');

  // 击晕：改名 + 有飞行帧；命中后 hitPop 8 帧并逐帧衰减
  assert.strictEqual(cfg.enemies.BOSS_SKILLS.xuanyun.name, '击晕');
  clearUnits(B);
  u = troopAt(B, 'dao', 1, cells[0]);
  e = bossWith(b, B, 'xuanyun', 0);
  assert.ok(castBoss(b, B, e));
  assert.ok(u.stunTicks > 0 && u.hitPop === 8, '击晕命中写入眩晕与受击弹跳');
  for (i = 0; i < 8; i++) b.updateBoardStatuses(B);
  assert.strictEqual(u.hitPop, 0, '受击弹跳 8 帧后归零');

  // 降级变形：事件带旧/新字与等级，兵种固定对照、等级 -1、code 重算
  clearUnits(B);
  u = troopAt(B, 'qiang', 3, cells[1]);
  e = bossWith(b, B, 'yaji', 0);
  b.events.length = 0;
  assert.ok(castBoss(b, B, e));
  hitEv = b.events.filter(function (x) { return x.t === 'enemySkill'; })[0];
  assert.ok(hitEv && hitEv.fromCh && hitEv.toCh, '变形事件带旧/新兵种字');
  assert.strictEqual(hitEv.fromCh, '枪');
  assert.strictEqual(hitEv.toCh, '矛');
  assert.strictEqual(hitEv.fromLevel, 3);
  assert.strictEqual(hitEv.toLevel, 2);
  assert.strictEqual(u.type, 'mao', '枪按固定对照变成矛');
  assert.strictEqual(u.level, 2);
  assert.strictEqual(u.code, 15, '矛 code = 10 + 5');

  // 火攻：固定 50% / 3 秒（含高地图档位），命中带弹跳
  clearUnits(B);
  u = troopAt(B, 'dao', 1, cells[2]);
  e = bossWith(b, B, 'huoqong', 3);
  assert.ok(castBoss(b, B, e));
  assert.strictEqual(u.firePct, 50);
  assert.strictEqual(u.fireTicks, 60, 'Ⅳ 档火攻仍是 3 秒');
  assert.strictEqual(u.hitPop, 8, '火攻命中带受击弹跳');

  // 招魂：命中事件带尸字，亡魂更高血更快
  clearUnits(B);
  B.waveDead = [{ type: 'zei', level: 2, hp: 100, maxHp: 180, speed: 26, hearts: 1, reward: 1, revived: false }];
  e = bossWith(b, B, 'fuhuo', 0);
  b.events.length = 0;
  assert.ok(castBoss(b, B, e));
  hitEv = b.events.filter(function (x) { return x.t === 'enemySkill'; })[0];
  var corpse = B.enemies.filter(function (x) { return x.char === '尸'; })[0];
  assert.ok(hitEv && hitEv.corpseCh === '尸' && corpse, '招魂生成尸字并带命中提示');
  assert.ok(corpse.hp === Math.floor(180 * 150 / 100) && corpse.speed === Math.floor(26 * 150 / 100), '尸 1.5 倍血、1.5 倍速');
});

test('2026-12-28 WD-176：15 个守关将技能都有登场提示效果文案，提示 3 秒；bossSpawn 带波数', function () {
  var keys = Object.keys(cfg.enemies.BOSS_SKILLS), i, k, sk;
  assert.strictEqual(cfg.enemies.BOSS_CAST.hintMs, 3000, '提示 3 秒自动关闭');
  assert.strictEqual(cfg.enemies.WAVES.bossEvery, 5, '每 5 波有守关将（5/10/15/20/25/30 波）');
  assert.strictEqual(cfg.enemies.WAVES.finalWave, 30, '最多第 30 波');
  for (i = 0; i < keys.length; i++) {
    k = keys[i]; sk = cfg.enemies.BOSS_SKILLS[k];
    assert.ok(typeof sk.hint === 'string' && sk.hint.length >= 10, k + ' 需要一句可读的效果提示');
    assert.ok(sk.name && sk.name.length >= 2, k + ' 需要技能名');
  }
  var b = noWaves(plain(96, 'julu')), B = b.boards[0];
  B.wave = 5; B.bossCount = 0; b.events.length = 0;
  var s = b.rollEnemy(B, true), e = b.spawnEnemy(B, s), evs = b.events.filter(function (x) { return x.t === 'bossSpawn'; });
  assert.strictEqual(evs.length, 1, '第 5 波会有守关将登场事件');
  assert.strictEqual(evs[0].wave, 5, 'bossSpawn 带当前波数 5');
  assert.strictEqual(evs[0].name, '张梁', '巨鹿第 5 波守关将张梁');
  assert.strictEqual(evs[0].skillName, '混乱');
  assert.ok(/无法出手/.test(cfg.enemies.BOSS_SKILLS[evs[0].skill].hint), '提示写明张梁混乱的效果');
  B.wave = 10; b.events.length = 0;
  s = b.rollEnemy(B, true); b.spawnEnemy(B, s);
  evs = b.events.filter(function (x) { return x.t === 'bossSpawn'; });
  assert.strictEqual(evs[0].wave, 10, '第 10 波也有守关将提示');
  assert.strictEqual(evs[0].name, '张宝', '巨鹿第 10 波守关将张宝');
});

test('2026-12-28 WD-177：守关将波次的 wave 事件带主将名与技能名（横幅不再只写敌将来袭）', function () {
  var b = noWaves(plain(97, 'julu')), B = b.boards[0], evs;
  B.wave = 4; B.spawnTick = 1e9; B.nextWaveTick = 0; b.events.length = 0;
  b.updateWaves(B);
  evs = b.events.filter(function (x) { return x.t === 'wave'; });
  assert.strictEqual(evs.length, 1, '第 5 波开波应发 1 次 wave 事件');
  assert.strictEqual(evs[0].n, 5);
  assert.strictEqual(evs[0].bossName, '张梁');
  assert.strictEqual(evs[0].bossSkill, 'hunluan');
  assert.strictEqual(evs[0].bossSkillName, '混乱');
  // 第 6 波不是守关将波：三个字段为空
  B.spawnLeft = 0; B.bossLeft = 0; B.nextWaveTick = 0; b.events.length = 0;
  b.updateWaves(B);
  evs = b.events.filter(function (x) { return x.t === 'wave'; });
  assert.strictEqual(evs[0].n, 6);
  assert.strictEqual(evs[0].bossName, '');
  assert.strictEqual(evs[0].bossSkill, '');
  assert.strictEqual(evs[0].bossSkillName, '');
  // 第 10 波（bossCount 已走到 1）：张宝 + 招魂，证明按轮换序号提前预测
  B.wave = 9; B.bossCount = 1; B.spawnLeft = 0; B.bossLeft = 0; B.nextWaveTick = 0; b.events.length = 0;
  b.updateWaves(B);
  evs = b.events.filter(function (x) { return x.t === 'wave'; });
  assert.strictEqual(evs[0].n, 10);
  assert.strictEqual(evs[0].bossName, '张宝');
  assert.strictEqual(evs[0].bossSkill, 'fuhuo');
  assert.strictEqual(evs[0].bossSkillName, '招魂');
});

test('2026-12-28 WD-178：同波敌兵留队列间距（慢速兵/后期/守关将前不再挤成一排）', function () {
  var W = cfg.enemies.WAVES, T = cfg.enemies.ENEMY_TYPES, b = noWaves(plain(98, 'julu')), B = b.boards[0];
  assert.strictEqual(W.spawnSpacingMilli, 950);
  assert.strictEqual(W.bossSpawnSpacingMilli, 1300);
  // 慢速「兵」（speed 21，第 6 波起）旧版间隔 26 帧只走 546 毫格；现在至少 46 帧 = 966 毫格
  B.wave = 6; B.waveType = 'bing'; B.spawnLeft = 1; B.bossLeft = 0;
  var eb = b.spawnEnemy(B, { boss: false, type: 'bing', char: '兵', level: 1, hp: 10, speed: T.bing.speed, hearts: 1, reward: 1 });
  var gapB = b.spawnIntervalTicks(B, eb);
  assert.strictEqual(gapB, Math.ceil(950 / T.bing.speed), '兵间隔至少 ceil(950/21)=46 帧');
  assert.ok(gapB * eb.speed >= 950, '一只兵走出至少 950 毫格（约 0.95 格）');
  // 最快小兵「贼」第 1 波也从 31 帧抬到 37 帧（≥ 950 毫格）
  B.wave = 1; B.waveType = 'zei'; B.spawnLeft = 1; B.bossLeft = 0;
  var ez = b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', level: 1, hp: 10, speed: T.zei.speed, hearts: 1, reward: 1 });
  var gapZ = b.spawnIntervalTicks(B, ez);
  assert.strictEqual(gapZ, Math.ceil(950 / T.zei.speed));
  assert.ok(gapZ * ez.speed >= 950);
  // 同一只之后若轮到守关将登场，按更宽的 1300 毫格留空
  B.wave = 5; B.waveType = 'bing'; B.spawnLeft = 0; B.bossLeft = 1;
  var gapBoss = b.spawnIntervalTicks(B, eb);
  assert.strictEqual(gapBoss, Math.ceil(1300 / T.bing.speed), '守关将前留 1300 毫格');
  assert.ok(gapBoss > gapB);
});

test('2026-12-28 WD-179：魅惑原地化作带粉心敌兵、穿越格子走向貂蝉身后再沿路径进攻；招魂从阵亡处变尸继续走', function () {
  var b = noWaves(plain(99, 'julu')), B = b.boards[0], cells, u, e, conv, ev, i, cx, cy, jd, total, wpts, snap, ex, ey, ed, corpse, guard;
  B.wave = 1;
  clearUnits(B);
  B.enemies = [];
  cells = freeCells(B);
  // ---- 魅惑：命中即原地变敌兵，跨格走向貂蝉身后 ----
  u = troopAt(B, 'gong', 2, cells[0]);
  cx = (u.cell % B.map.cols) * 1000 + 500;
  cy = Math.floor(u.cell / B.map.cols) * 1000 + 500;
  e = bossWith(b, B, 'meihuo', 0, 99999);
  e.dist = 3000;
  b.placeEnemy(B, e);
  total = B.map.pathLen[0];
  b.events.length = 0;
  assert.ok(castBoss(b, B, e));
  ev = b.events.filter(function (x) { return x.t === 'enemySkill'; })[0];
  conv = B.enemies.filter(function (en) { return en.type === 'converted'; })[0];
  assert.ok(conv, '命中后应生成转化敌兵');
  assert.strictEqual(B.units.indexOf(u), -1, '原小兵被转化移除');
  assert.strictEqual(conv.x, cx, '敌兵就在原小兵格心 x 出现（不再从入口出现）');
  assert.strictEqual(conv.y, cy, '敌兵就在原小兵格心 y 出现');
  assert.strictEqual(ev.pts[0][0], cx, '命中特效落点仍在原小兵处');
  assert.strictEqual(ev.pts[0][1], cy);
  assert.ok(conv.cross && conv.cross.total > 0, '带跨格状态（穿越棋盘）');
  jd = Math.max(0, e.dist - cfg.enemies.BOSS_SKILLS.meihuo.joinBehind);
  assert.strictEqual(conv.dist, jd, '目标落点 = 貂蝉身后 1 格的路径距离');
  assert.strictEqual(conv.cross.joinDist, jd);
  assert.ok(total > jd, '落点在路径范围内');
  // 跨格期间：坐标逐帧变化、dist 不变、不会提前走到阿斗扣心
  var hearts0 = B.hearts, moved = false, prevX = conv.x, prevY = conv.y;
  for (i = 0; conv.cross && i < 1000; i++) {
    b.updateCross(B, conv);
    if (conv.x !== prevX || conv.y !== prevY) moved = true;
    assert.strictEqual(conv.dist, jd, '跨格途中路径距离保持落点');
    assert.strictEqual(B.hearts, hearts0, '跨格途中不会走到阿斗');
    prevX = conv.x; prevY = conv.y;
  }
  assert.ok(moved, '跨格途中坐标应逐帧移动');
  assert.strictEqual(conv.cross, null, '到达貂蝉身后后结束跨格');
  assert.strictEqual(conv.dist, jd, '踏上路径后 dist 对齐路径');
  // 走到路径上后：作为普通敌人继续沿路径进攻
  var d0 = conv.dist;
  b.moveEnemy(B, conv);
  assert.ok(conv.dist > d0, '踏上路径后继续沿路径推进');
  conv.dist = total - 5;
  b.placeEnemy(B, conv);
  b.moveEnemy(B, conv);
  assert.ok(B.hearts < hearts0, '作为敌人走到斗会扣心');

  // ---- 招魂：从阵亡处直接变成尸体并继续沿路径走 ----
  clearUnits(B); B.enemies = []; B.waveDead = []; B.waveRevives = 0;
  var en = b.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 2, hp: 100, maxHp: 100,
                             speed: 26, hearts: 1, reward: 1, dist: 0 });
  en.dist = 4200;
  b.placeEnemy(B, en);
  ex = en.x; ey = en.y; ed = en.dist;
  b.hit(B, en, 99999, null);
  snap = B.waveDead[B.waveDead.length - 1];
  assert.strictEqual(snap.dist, ed, '死亡快照记录阵亡时的路径距离');
  assert.strictEqual(snap.x, ex);
  assert.strictEqual(snap.y, ey);
  e = bossWith(b, B, 'fuhuo', 0, 99999);
  b.events.length = 0;
  assert.ok(startCast(b, B, e));
  ev = b.events.filter(function (x) { return x.t === 'enemySkillWarn'; })[0];
  assert.ok(ev && ev.pts[0][0] === ex && ev.pts[0][1] === ey, '招魂预警标在亡魂阵亡处');
  assert.ok(finishCast(b, B, e));
  ev = b.events.filter(function (x) { return x.t === 'enemySkill'; })[0];
  corpse = B.enemies.filter(function (x) { return x.revived; })[0];
  assert.ok(corpse && corpse.char === '尸', '招魂生成「尸」字尸体');
  assert.strictEqual(corpse.dist, ed, '尸体出现在原单位阵亡处（不再回到入口）');
  assert.strictEqual(corpse.x, ex, '尸体 x 对齐阵亡处');
  assert.strictEqual(corpse.y, ey, '尸体 y 对齐阵亡处');
  assert.ok(ev && ev.pts[0][0] === corpse.x && ev.pts[0][1] === corpse.y, '招魂命中特效落在阵亡处');
  guard = corpse.dist;
  b.moveEnemy(B, corpse);
  assert.ok(corpse.dist > guard, '变成尸体后继续沿路径进攻');
});

test('2026-12-29 WD-183：后台管理配置——资料库启用/禁用、活动时间、免广告用户真实生效', function () {
  var A = require('../minigame/src/admin.js');
  var hero = cfg.units.HERO_ORDER[0], troop = cfg.units.TROOP_ORDER[0],
    ac = cfg.skills.ACTIVE_ORDER[0], pa = cfg.skills.PASSIVE_ORDER[0],
    wp = cfg.units.WEAPON_ORDER[0], mapId = cfg.MAP_ORDER[0];
  var bMapId = null, bBoss = null, mi, mm;
  for (mi = 0; mi < cfg.MAP_ORDER.length; mi++) {
    mm = cfg.MAPS[cfg.MAP_ORDER[mi]];
    if (mm.bosses && mm.bosses.length) { bMapId = cfg.MAP_ORDER[mi]; bBoss = mm.bosses[0]; break; }
  }
  assert.ok(bMapId && bBoss, '应当存在带守关将的地图');
  var raw = {
    heroes: {}, troops: {}, activeSkills: {}, passiveSkills: {}, weapons: {}, maps: {}, enemyHeroes: {}, enemyTroops: {},
    activities: [
      { id: 'a_on', name: '进行中活动', desc: '测试', enabled: true, startAt: 1000, endAt: 5000 },
      { id: 'a_off', name: '已停用活动', enabled: false },
      { id: 'a_future', name: '未开始活动', enabled: true, startAt: 9000, endAt: 10000 }
    ],
    adFreeUsers: ['u_me', ' u_friend ', 'u_me'],
    adFreeGlobal: false, freeStamina: true, noticeExtra: '测试公告'
  };
  raw.heroes[hero] = false; raw.troops[troop] = false; raw.activeSkills[ac] = false; raw.passiveSkills[pa] = false;
  raw.weapons[wp] = false; raw.maps[mapId] = false; raw.enemyHeroes[bBoss] = false; raw.enemyTroops['zu'] = false;
  var admin = A.normalize(raw);
  assert.strictEqual(admin.adFreeUsers.length, 2, '白名单去重并去空格');
  assert.ok(A.adFreeFor(admin, 'u_me') && A.adFreeFor(admin, 'u_friend') && !A.adFreeFor(admin, 'u_other'), '白名单命中规则');
  assert.ok(!A.heroOn(admin, hero) && !A.troopOn(admin, troop) && !A.weaponOn(admin, wp), '启停表读取');
  assert.ok(!A.skillOn(admin, ac) && !A.skillOn(admin, pa), '主动/被动技能禁用');
  assert.strictEqual(A.activeActivities(admin, 2000).length, 1, '活动时间窗内只出现进行中活动');
  assert.strictEqual(A.activeActivities(admin, 2000)[0].id, 'a_on');
  assert.strictEqual(A.activeActivities(admin, 6000).length, 0, '窗口外活动不生效');
  assert.strictEqual(A.activeActivities(admin, 9500)[0].id, 'a_future', '未开始活动到点生效');
  assert.strictEqual(A.mapRotationCfg(admin).enabled[mapId], false, '地图禁用写入轮换配置');
  // 对局：配置传进 Battle 后各池被过滤
  var b = new Battle(cfg, { seed: 7, mapId: bMapId, controllers: [null, null], admin: raw,
    skills: [{ active: [{ id: ac, lv: 1 }], passive: [{ id: pa, lv: 1 }] }, { active: [], passive: [] }] });
  var B = b.boards[0];
  assert.strictEqual(B.charPool().indexOf(hero), -1, '禁用的玩家武将不在名字发牌池');
  assert.strictEqual(B.troopPool().indexOf(troop), -1, '禁用的玩家兵种不在征兵/增援池');
  assert.strictEqual(b.enemyOrder.indexOf('zu'), -1, '禁用的进攻方兵种不再刷新');
  assert.strictEqual(b.bossList.filter(function (x) { return x.name === bBoss; }).length, 0, '禁用的进攻方武将不再出场');
  assert.ok(b.skills[0].active.every(function (x) { return !x; }), '禁用的主动技能不带入对局');
  assert.ok(b.skills[0].passive.every(function (x) { return !x; }), '禁用的被动技能不带入对局');
  assert.strictEqual(A.filterWeapons(admin).indexOf(wp), -1, '禁用的武器不进掉落池');
  // 兜底：全部禁用同一池时至少保留 1 项（防止无法发牌/出怪）
  var allOff = {}, k;
  for (k = 0; k < cfg.units.TROOP_ORDER.length; k++) allOff[cfg.units.TROOP_ORDER[k]] = false;
  assert.strictEqual(A.filterTroops(A.normalize({ troops: allOff })).length, 1, '兵种全禁时自动保留 1 种');
  var eh = {};
  for (k = 0; k < mm.bosses.length; k++) eh[mm.bosses[k]] = false;
  assert.strictEqual(A.bossListForMap(mm, A.normalize({ enemyHeroes: eh })).length, 0, '守关将全禁时返回空（守关波退化普通波）');
});

// ---------- 2026-12-29 新版玩家技能：2 主动 + 3 被动、每局二选一、P-14、攻速/攻击战格 ----------
function skillBattle(active, passive, seed) {
  return new Battle(cfg, {
    seed: seed || 31, mapId: cfg.MAP_ORDER[0], controllers: [null, null],
    skills: [{ active: active || [], passive: passive || [] }, null]
  });
}
function freeWhiteCell(B) {
  var i;
  for (i = 0; i < B.cells.length; i++) if (B.mine(i) && B.cells[i] === 3 && !B.cellUnit[i]) return i;
  return -1;
}

test('2026-12-29 新版技能配置：主动 10 个 / 被动 15 个、2+3 槽、去掉御敌千里/墨汁/双刀、新增两战格', function () {
  var S = cfg.skills, names = [], i, k, p, kinds = {}, okStat = {};
  assert.deepStrictEqual(S.SLOTS, { active: 2, passive: 3 }, '新版 2 主动 + 3 被动');
  assert.strictEqual(S.MAX_LEVEL, 3, '技能最高 3 级');
  assert.strictEqual(S.ACTIVE_ORDER.length, 10, '主动 10 个');
  assert.strictEqual(S.PASSIVE_ORDER.length, 15, '被动 15 个');
  for (i = 0; i < S.ACTIVE_ORDER.length; i++) {
    p = S.ACTIVE[S.ACTIVE_ORDER[i]];
    names.push(p.name);
    kinds[p.kind] = 1;
    assert.ok(S.priceOf(S.ACTIVE_ORDER[i]) > 0 && p.cd > 0, '主动技能要有价格和冷却：' + p.name);
    assert.strictEqual(S.typeOf(S.ACTIVE_ORDER[i]), 'active');
  }
  for (i = 0; i < S.PASSIVE_ORDER.length; i++) {
    p = S.PASSIVE[S.PASSIVE_ORDER[i]];
    names.push(p.name);
    assert.ok(S.priceOf(S.PASSIVE_ORDER[i]) > 0, '被动技能要有价格：' + p.name);
    assert.strictEqual(S.typeOf(S.PASSIVE_ORDER[i]), 'passive');
    if (p.stat) okStat[p.stat] = 1;
    if (p.enemyStat) okStat[p.enemyStat] = 1;
  }
  ['御敌千里', '墨汁', '双刀'].forEach(function (bad) {
    assert.strictEqual(names.indexOf(bad), -1, '新版不要：' + bad);
  });
  ['升职令', '攻速战格', '攻击战格', '攻速符', '攻速符（全体）'].forEach(function (nm) {
    assert.ok(names.indexOf(nm) >= 0, '新版应包含：' + nm);
  });
  assert.ok(S.ACTIVE[ 'maobi' ] && S.ACTIVE.maobi.kind === 'rewrite', '毛笔在主动里');
  assert.ok(S.PASSIVE.shengzhiling && S.PASSIVE.gongsuzhange && S.PASSIVE.gongjizhange, '升职令/攻速战格/攻击战格都在被动里');
  ['hasteOne', 'upgrade', 'rewrite', 'train', 'luckyHeal', 'slowAll', 'recycle', 'frontDamage', 'trap', 'upgradeQi'].forEach(function (kd) {
    assert.ok(kinds[kd], '主动 kind 缺分支：' + kd);
  });
  var b = skillBattle([], [{ id: 'gongsuzhange', level: 1 }]);
  ['shovelLv', 'farmerLv', 'goldShovelLv', 'zhaoxianLv', 'digGoldLv', 'enemyCdPct', 'enemySlowPct', 'meteorLv', 'subdueBossLv',
    'selfHearts', 'enemyHearts', 'promoteLv', 'cellSpeedLv', 'cellAtkLv', 'cdPct'].forEach(function (st) {
    assert.strictEqual(typeof b.boards[0].mods[st], 'number', 'mods 缺字段：' + st);
  });
});

test('2026-12-29 P-14 升职令：征兵营小兵 1 级 15% 直接 2 级 / 5% 直接 3 级；2 级 20%/8%（确定性抽样）', function () {
  var b = skillBattle([], [{ id: 'shengzhiling', level: 1 }], 77), B = b.boards[0], n = 6000, c2 = 0, c3 = 0, i, card;
  assert.strictEqual(B.mods.promoteLv, 1);
  B.rng = new Rng(20261229);
  for (i = 0; i < n; i++) {
    card = B.rollTroopCard();
    if (card.level === 2) c2++;
    else if (card.level === 3) c3++;
    else assert.strictEqual(card.level, 1, '升职令只能出 1/2/3 级');
  }
  assert.ok(c2 / n > 0.12 && c2 / n < 0.18, '2 级概率应接近 15%，实际 ' + (c2 / n * 100).toFixed(1) + '%');
  assert.ok(c3 / n > 0.03 && c3 / n < 0.07, '3 级概率应接近 5%，实际 ' + (c3 / n * 100).toFixed(1) + '%');
  // 每升 1 级 +5% / +3%
  var b2 = skillBattle([], [{ id: 'shengzhiling', level: 2 }], 78), B2 = b2.boards[0];
  assert.strictEqual(B2.mods.promoteLv, 2);
  B2.rng = new Rng(20261230);
  c2 = 0; c3 = 0;
  for (i = 0; i < n; i++) {
    card = B2.rollTroopCard();
    if (card.level === 2) c2++;
    else if (card.level === 3) c3++;
  }
  assert.ok(c2 / n > 0.17 && c2 / n < 0.23, '2 级升职令应接近 20%，实际 ' + (c2 / n * 100).toFixed(1) + '%');
  assert.ok(c3 / n > 0.06 && c3 / n < 0.10, '2 级升职令应接近 8%，实际 ' + (c3 / n * 100).toFixed(1) + '%');
  // 没有升职令时全部 1 级
  var b0 = skillBattle([], [], 79), B0 = b0.boards[0];
  for (i = 0; i < 200; i++) assert.strictEqual(B0.rollTroopCard().level, 1, '没升职令时小兵都是 1 级');
});

test('2026-12-29 新版战格：6 个默认白格中随机出攻速/攻击战格；小兵站上去参与击杀每杀 +1 层、离格清零', function () {
  var b = skillBattle([], [{ id: 'gongsuzhange', level: 1 }, { id: 'gongjizhange', level: 2 }], 88), B = b.boards[0];
  var white = 0, i;
  // 初始白格数（地图配置里的默认白格）
  for (i = 0; i < B.cells.length; i++) if (B.mine(i) && B.cells[i] === 3) white++;
  assert.strictEqual(white, 6, '每方默认 6 个白格');
  var keys = Object.keys(B.buffCells);
  assert.strictEqual(keys.length, 2, '攻速、攻击两个战格各占 1 格');
  var spd = -1, atk = -1;
  keys.forEach(function (k) {
    var c = +k;
    assert.ok(B.mine(c) && B.cells[c] === 3, '战格必须在己方白格里');
    if (B.buffCells[c] === 'spd') spd = c; else if (B.buffCells[c] === 'atk') atk = c;
  });
  assert.ok(spd >= 0 && atk >= 0 && spd !== atk, '两个战格不能落在同一格');
  // 同种子重演一致
  var b2 = skillBattle([], [{ id: 'gongsuzhange', level: 1 }, { id: 'gongjizhange', level: 2 }], 88);
  assert.deepStrictEqual(b2.boards[0].buffCells, B.buffCells, '同种子战格位置相同');
  // 攻速战格：小兵站上去击杀一个敌人 +1 层，攻速提高；离开清零
  var u = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: spd });
  assert.strictEqual(u.cellBuff, 'spd', '放到攻速战格应记下 buff');
  assert.strictEqual(u.cellBuffStacks, 0);
  var before = unitStats(cfg, u, B.mods);
  b.spawnEnemy(B, b.rollEnemy(B, false));
  var e = B.enemies[0];
  e.hp = 5; e.maxHp = 5;
  b.hit(B, e, 10, u);
  assert.strictEqual(u.cellBuffStacks, 1, '参与击杀 1 个敌人叠 1 层');
  u.cellBuffStacks = 60; // 放大到能穿过取整看出差别：60 层 = +60% 攻速
  var after = unitStats(cfg, u, B.mods);
  assert.ok(after.cd < before.cd, '攻速战格叠层后攻击间隔应缩短');
  var empty = freeWhiteCell(B);
  B.moveOne(b, spd, empty);
  assert.strictEqual(u.cellBuff, '', '离开战格清掉攻击战格加成');
  assert.strictEqual(u.cellBuffStacks, 0, '离开战格层数清零');
  // 攻击战格：小兵站上去击杀一个敌人 +1 层，攻击力提高（2 级战格每层 2%）
  var u2 = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: atk });
  assert.strictEqual(u2.cellBuff, 'atk', '放到攻击战格应记下 buff');
  var atkBefore = unitStats(cfg, u2, B.mods);
  b.spawnEnemy(B, b.rollEnemy(B, false));
  var e2 = B.enemies[B.enemies.length - 1];
  e2.hp = 5; e2.maxHp = 5;
  b.hit(B, e2, 10, u2);
  assert.strictEqual(u2.cellBuffStacks, 1, '攻击战格参与击杀也叠 1 层');
  u2.cellBuffStacks = 200; // 放大到能穿过取整看出差别
  var atkAfter = unitStats(cfg, u2, B.mods);
  assert.ok(atkAfter.dmg > atkBefore.dmg, '攻击战格叠层后攻击力应提高');
});

test('2026-12-29 新版 10 个主动技能都能释放并产生对应效果', function () {
  var A = cfg.skills.ACTIVE_ORDER, i, id, b, B, u, u2, e, r, cell, cell2, def, h, oldCh, chars;
  function fresh(id) {
    var bb = skillBattle([{ id: id, level: 1 }], [], 96);
    bb.boards.forEach(function (x) { x.spawnLeft = 0; x.bossLeft = 0; x.nextWaveTick = 1e9; });
    return bb;
  }
  function enemy(bb, B, hp) {
    bb.spawnEnemy(B, bb.rollEnemy(B, false));
    var ee = B.enemies[B.enemies.length - 1];
    ee.hp = hp || 1000; ee.maxHp = hp || 1000;
    return ee;
  }
  assert.strictEqual(A.length, 10);
  for (i = 0; i < A.length; i++) {
    id = A[i]; def = cfg.skills.ACTIVE[id]; b = fresh(id); B = b.boards[0]; cell = freeWhiteCell(B);
    if (id === 'gongsufu') {
      u = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: cell });
      r = B.castActive(b, 0);
      assert.strictEqual(r, 'ok', id + ' 应释放成功');
      assert.strictEqual(u.skillSpdPct, 40, '攻速符给最强单位 +40% 攻速');
    } else if (id === 'shenbingfu') {
      u = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: cell });
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.strictEqual(u.level, 2, '神兵符让 1 个 1 级小兵升到 2 级');
    } else if (id === 'maobi') {
      h = cfg.units.HEROES[B.charPool()[0]];
      oldCh = h.chars[0];
      B.bench[0] = { kind: 'char', ch: oldCh, level: 1 };
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.notStrictEqual(B.bench[0].ch, oldCh, '毛笔把征兵栏的字改成另一个字');
      chars = [];
      B.charPool().forEach(function (hid) {
        cfg.units.HEROES[hid].chars.forEach(function (c) { if (chars.indexOf(c) < 0) chars.push(c); });
      });
      assert.ok(chars.indexOf(B.bench[0].ch) >= 0, '改出来的必须是武将用字');
    } else if (id === 'lianbingfu') {
      u = B.addUnit({ kind: 'troop', type: 'dao', level: 2, cell: cell });
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.ok(u.level === 1 || u.level === 3, '练兵符让目标升 1 级或降 1 级');
    } else if (id === 'baozi') {
      B.hearts = 3;
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.ok(B.hearts === 2 || B.hearts === 4, '包子 55% +1 命 / 45% -1 命');
    } else if (id === 'yantai') {
      e = enemy(b, B, 1000);
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.ok(e.slowTicks > 0 && e.slowPct >= 30, '砚台让全场敌人减速');
    } else if (id === 'lajitong') {
      u = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: cell });
      B.gold = 20;
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.strictEqual(B.units.indexOf(u), -1, '垃圾桶回收 1 个小兵');
      assert.strictEqual(B.gold, 28, '垃圾桶回收 1 级小兵 +8 馒头');
    } else if (id === 'dilei') {
      e = enemy(b, B, 1000);
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.ok(e.hp < 1000, '地雷对最靠前敌人造成伤害');
    } else if (id === 'xianjing') {
      var j, dists = [300, 900, 500, 700], es = [];
      for (j = 0; j < 4; j++) {
        e = enemy(b, B, 1000);
        e.dist = dists[j];
        es.push(e);
      }
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.ok(es[1].stun > 0 && es[3].stun > 0 && es[2].stun > 0, '陷阱冻住最靠前的 3 个敌人');
      assert.ok(!(es[0].stun > 0), '最远的第 4 个敌人不受影响');
    } else if (id === 'baimabingfu') {
      u = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: cell });
      cell2 = freeWhiteCell(B);
      u2 = B.addUnit({ kind: 'troop', type: 'qi', level: 1, cell: cell2 });
      assert.strictEqual(B.castActive(b, 0), 'ok');
      assert.strictEqual(u2.level, 2, '白马兵符优先升骑兵');
      assert.strictEqual(u.level, 1, '有骑兵时先不升刀兵');
    } else assert.fail('未覆盖的新主动：' + id);
    assert.strictEqual(B.activeSkills[0].cd, def.cd, id + ' 释放后进入冷却');
    assert.strictEqual(B.castActive(b, 0), 'cd', id + ' 冷却中不能连放');
  }
});

test('2026-12-29 新版被动：续命丹/大补丸/齐头并进/农民/洛阳铲/铲地被动/招贤榜/淤泥/陨石/降妖符', function () {
  var baseMax = cfg.eco.maxHearts, baseHearts = cfg.eco.hearts, i, b, B, eb, gold0, ok, e;
  // 续命丹 + 大补丸 + 齐头并进
  b = skillBattle([], [{ id: 'xumingdan', level: 1 }, { id: 'dabuwan', level: 1 }, { id: 'qitoubingjin', level: 1 }], 101);
  B = b.boards[0]; eb = b.boards[1];
  assert.strictEqual(B.maxHearts, baseMax + 8, '我方上限 = 基础 + 5 + 3');
  assert.strictEqual(B.hearts, baseHearts + 8, '我方命数 = 基础 + 5 + 3');
  assert.strictEqual(eb.maxHearts, baseMax + 3, '续命丹给对方阿斗 +3 条命（同时抬上限）');
  assert.strictEqual(eb.hearts, baseHearts + 3);
  assert.strictEqual(B.mods.cdPct, 50, '齐头并进我方攻速 +50%');
  assert.strictEqual(eb.mods.cdPct, 30, '齐头并进对方攻速 +30%');
  // 农民：按间隔自动产 1 馒头（工作默认）；3 级更快
  b = skillBattle([], [{ id: 'nongmin', level: 1 }], 102); B = b.boards[0];
  gold0 = B.gold;
  for (i = 0; i < 99; i++) b.updatePassiveSkills(B);
  assert.strictEqual(B.gold, gold0, '农民 1 级 100 帧内还没产馒头');
  b.updatePassiveSkills(B);
  assert.strictEqual(B.gold, gold0 + 1, '农民 1 级 100 帧 +1 馒头');
  b = skillBattle([], [{ id: 'nongmin', level: 3 }], 103); B = b.boards[0];
  gold0 = B.gold;
  for (i = 0; i < 120; i++) b.updatePassiveSkills(B);
  assert.strictEqual(B.gold, gold0 + 3, '农民 3 级 40 帧 1 个，120 帧 +3');
  // 洛阳铲：每 60 秒给 1 把铲子
  b = skillBattle([], [{ id: 'luoyangchan', level: 1 }], 104); B = b.boards[0];
  for (i = 0; i < 1200; i++) b.updatePassiveSkills(B);
  ok = B.bench.filter(function (x) { return x && x.kind === 'shovel'; }).length;
  assert.strictEqual(ok, 1, '洛阳铲 60 秒后给 1 把铲子');
  // 金铲铲 + 摸金校尉：铲地额外馒头
  b = skillBattle([], [{ id: 'jinchanchan', level: 1 }, { id: 'mojinxiaowei', level: 1 }], 105); B = b.boards[0];
  var wastes = B.wasteCells();
  assert.ok(wastes.length > 0, '地图应有可挖荒地');
  gold0 = B.gold;
  assert.strictEqual(B.dig(b, wastes[0]), 'ok');
  var gain = B.gold - gold0;
  assert.ok(gain >= 3 && gain <= 12, '金铲铲 +2 与摸金校尉 1~10，合计 3~12，实际 ' + gain);
  // 招贤榜：名字字权重翻倍
  b = skillBattle([], [], 106); B = b.boards[0];
  var bz = skillBattle([], [{ id: 'zhaoxianbang', level: 1 }], 106), Bz = bz.boards[0];
  B.rng = new Rng(555); Bz.rng = new Rng(555);
  var c0 = 0, c1 = 0, card;
  for (i = 0; i < 3000; i++) {
    if (B.rollCard().kind === 'char') c0++;
    if (Bz.rollCard().kind === 'char') c1++;
  }
  assert.ok(c1 > c0 * 1.25, '招贤榜后名字字明显变多：' + c0 + ' → ' + c1);
  // 淤泥：敌方移动变慢
  b = skillBattle([], [], 107); B = b.boards[0];
  var by = skillBattle([], [{ id: 'yuni', level: 1 }], 107), By = by.boards[0];
  b.spawnEnemy(B, b.rollEnemy(B, false));
  by.spawnEnemy(By, by.rollEnemy(By, false));
  var e0 = B.enemies[0], e1 = By.enemies[0];
  e0.dist = 0; e1.dist = 0;
  b.moveEnemy(B, e0); by.moveEnemy(By, e1);
  assert.ok(e0.dist > 0 && e1.dist > 0, '敌人应当向前走');
  assert.ok(e1.dist < e0.dist, '淤泥让敌人走得更慢：' + e1.dist + ' < ' + e0.dist);
  // 陨石：靠近终点自动触发；普通怪秒杀、敌将扣 15% 最大生命，冷却 300 帧
  b = skillBattle([], [{ id: 'yunshi', level: 1 }], 108); B = b.boards[0];
  b.spawnEnemy(B, b.rollEnemy(B, false));
  e = B.enemies[0];
  e.dist = b.map.pathLen[B.idx] - 1100;
  e.hp = 500; e.maxHp = 500;
  b.updatePassiveSkills(B);
  assert.ok(e.hp <= 0, '陨石秒杀靠近阿斗的普通敌人');
  assert.strictEqual(B.meteorCd, 300, '陨石触发后 15 秒冷却');
  // 陨石对 Boss 按最大生命百分比
  b = skillBattle([], [{ id: 'yunshi', level: 1 }], 109); B = b.boards[0];
  e = bossWith(b, B, 'huangtian', 0, 1000);
  B.enemies.forEach(function (x) { if (x !== e) { x.hp = 0; x.gone = true; } });
  e.dist = b.map.pathLen[B.idx] - 1100;
  B.meteorCd = 0;
  b.updatePassiveSkills(B);
  assert.strictEqual(e.maxHp, 1000, 'Boss 最大生命不被降妖符改，只吃陨石伤害');
  assert.strictEqual(e.hp, 850, '1 级陨石对敌将造成 15% 最大生命伤害');
  // 降妖符：守关将登场最大生命降低 15%/级
  b = skillBattle([], [{ id: 'jiangyaofu', level: 1 }], 110); B = b.boards[0];
  e = bossWith(b, B, 'huangtian', 0, 1000);
  assert.strictEqual(e.maxHp, 850, '1 级降妖符让守关将最大生命 -15%');
  assert.strictEqual(e.hp, 850, '守关将按降低后的最大生命满血登场');
});

// ---------- 运行 ----------
// ---------- 2026-12-29 WD-185 段位解锁与阵容：名字字池 = 武将池、征兵池 = 上阵 4 兵种 ----------
test('阵容进对局：名字字池=武将池、征兵池=上阵 4 兵种；未传 roster 回落全量；后台禁用优先于池', function () {
  var roster = {
    troops: ['dao', 'gong', 'qiang', 'chui'],
    heroes: ['liubei', 'guanyu', 'zhangfei', 'machao', 'huangzhong', 'zhaoyun', 'huanggai', 'zhangbao', 'guanping', 'guanxing', 'masu', 'huangzu']
  };
  var b = new Battle(cfg, { seed: 9, mapId: cfg.MAP_ORDER[0], roster: [roster, null] });
  var B0 = b.boards[0], B1 = b.boards[1];
  assert.strictEqual(B0.charPool().length, 12, '名字字池 = 玩家武将池 12 名');
  assert.strictEqual(B0.charPool().indexOf('lvbu'), -1, '池外的吕布不出现在名字字');
  assert.strictEqual(B0.troopPool().length, 4, '征兵池 = 上阵 4 兵种');
  assert.strictEqual(B0.troopPool().indexOf('nu'), -1, '未上阵的弩兵不进征兵池');
  assert.strictEqual(B1.charPool().length, cfg.units.HERO_ORDER.length, '对手没传 roster → 全量（旧行为）');
  assert.strictEqual(B1.troopPool().length, cfg.units.TROOP_ORDER.length, '对手征兵池全量');
  // 后台禁用优先于池
  var admin = { heroes: { guanyu: false }, troops: { gong: false } };
  var b2 = new Battle(cfg, { seed: 9, mapId: cfg.MAP_ORDER[0], roster: [roster, null], admin: admin });
  assert.strictEqual(b2.boards[0].charPool().indexOf('guanyu'), -1, '后台禁用优先于池');
  assert.strictEqual(b2.boards[0].troopPool().indexOf('gong'), -1);
  // 回放快照带上 roster，重放用同一阵容仍确定性
  var rp = b2.getReplay();
  assert.ok(rp.roster && rp.roster[0].heroes.length === 12, '回放记录双方阵容');
  var bt2 = runReplay(rp);
  assert.strictEqual(bt2.boards[0].charPool().join(','), b2.boards[0].charPool().join(','), '重放用同一阵容');
});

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
