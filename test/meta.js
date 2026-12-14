'use strict';
// 局外系统独立测试：node test/meta.js
// 不使用测试框架，也不用真实随机数；时间统一取本地 2026-12-14 中午。
var assert = require('assert');
var M = require('../minigame/src/meta.js');
var C = require('../minigame/src/config/meta.js');
var U = require('../minigame/src/config/units.js');

var cases = [];
function test(name, fn) { cases.push({ name: name, fn: fn }); }

var T0 = new Date(2026, 11, 14, 12, 0, 0).getTime();
var DAY = 24 * 60 * 60 * 1000;
var HOUR = 60 * 60 * 1000;
var RECOVER = C.META_ECON.staminaRecoverMs;
function fresh() { return M.normalize({}, T0); }
function summary(extra) {
  var s = { matchId: 'match-1', win: true, wave: 5, heroes: ['zhaoyun'], kills: 7, summons: 6 };
  if (extra) Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
  return s;
}
function snapshot(v) { return JSON.stringify(v); }

// ---------- 新档 ----------
test('新档：刀币、体力、12 件武器全部装备、12 名基础武将解锁', function () {
  var p = fresh();
  assert.strictEqual(p.v, 3);
  assert.strictEqual(p.coins, C.META_ECON.initialCoins);
  assert.strictEqual(p.energy, C.META_ECON.initialStamina);
  assert.strictEqual(Object.keys(p.weapons).length, 12, '新档应当有 12 把专属武器');
  assert.strictEqual(Object.keys(p.equipped).length, 12, '12 名武将都应当装备好');
  assert.strictEqual(Object.keys(p.heroUnlocked).length, 12);
  assert.ok(!p.heroUnlocked.sunshangxiang, '隐藏武将初始不解锁');
  assert.ok(/^\d{10,}$/.test(p.uid), 'uid 应当是长数字串');
  assert.strictEqual(p.settings.damage, true);
  assert.strictEqual(p.settings.smooth, true);
  // 每把武器都和武将的专属武器一致
  var heroId, inst;
  for (heroId in p.equipped) {
    inst = p.weapons[p.equipped[heroId]];
    assert.strictEqual(inst.d, U.HEROES[heroId].weapon, heroId + ' 装备了别人的武器');
  }
});

test('normalize：缺字段、脏数据、损坏输入都返回完整结构', function () {
  var cases2 = [null, undefined, {}, { coins: -5, stars: -1, energy: 999 }, { weapons: { w1: { d: 'nope' } } }, { equipped: { zhaoyun: 'w999' } }];
  cases2.forEach(function (raw) {
    var p = M.normalize(raw, T0);
    assert.strictEqual(typeof p.coins, 'number');
    assert.ok(p.coins >= 0);
    assert.ok(p.energy >= 0 && p.energy <= C.META_ECON.maxStamina);
    assert.strictEqual(Object.keys(p.weapons).length >= 12, true);
    assert.strictEqual(Object.keys(p.equipped).length, 12);
  });
  // 再规范化一次不改变结果
  var p = M.normalize({ coins: 321, stars: 9 }, T0);
  assert.deepStrictEqual(M.normalize(p, T0), p);
});

test('normalize：旧存档的战绩和刀币保留', function () {
  var p = M.normalize({ v: 2, coins: 999, stars: 42, plays: 10, wins: 6, bestWave: 9 }, T0);
  assert.strictEqual(p.coins, 999);
  assert.strictEqual(p.stars, 42);
  assert.strictEqual(p.wins, 6);
  assert.strictEqual(p.bestWave, 9);
});

// ---------- 体力 ----------
test('体力：扣费、定时恢复、封顶、时间回拨不恢复', function () {
  var p = fresh();
  assert.strictEqual(M.spendStamina(p, T0).ok, true);
  assert.strictEqual(p.energy, C.META_ECON.initialStamina - C.META_ECON.matchStaminaCost);
  // 过 5 分钟恢复 1 点
  var p2 = M.normalize(p, T0 + RECOVER);
  assert.strictEqual(p2.energy, p.energy + 1);
  // 封顶
  var p3 = M.normalize({ energy: 29, energyAt: T0 }, T0 + RECOVER * 100);
  assert.strictEqual(p3.energy, C.META_ECON.maxStamina);
  // 回拨：电量不恢复
  var p4 = M.normalize({ energy: 10, energyAt: T0, timeHigh: T0 + 10 * HOUR }, T0 - HOUR);
  assert.strictEqual(p4.energy, 10, '时间回拨不能恢复体力');
  // 体力不足时不扣
  p.energy = 1;
  assert.strictEqual(M.spendStamina(p, T0).ok, false);
  assert.strictEqual(p.energy, 1);
});

// ---------- 结算 ----------
test('结算：胜利给刀币、星级、首通奖励和掉落，且只发一次', function () {
  var p = fresh(), before = p.coins;
  var r = M.settleMatch(p, summary({ heroes: ['sunshangxiang'], win: true, wave: 8 }), T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.stars, 1);
  assert.strictEqual(p.coins, before + C.META_ECON.winCoins + 8 * C.META_ECON.waveCoins + C.META_ECON.firstHeroCoins);
  assert.strictEqual(p.heroUnlocked.sunshangxiang, true, '第一次召唤的武将应当解锁');
  assert.ok(p.equipped.sunshangxiang, '解锁的隐藏武将应当自动装上武器');
  assert.strictEqual(r.drops.length, 1);
  assert.strictEqual(p.newWeapons.length, 1, '掉落应当出现在“新武器”提示里');
  assert.strictEqual(p.newWeapons[0], r.drops[0].id);
  // 幂等
  var coins2 = p.coins, stars2 = p.stars;
  var r2 = M.settleMatch(p, summary({ heroes: ['sunshangxiang'], win: true, wave: 8 }), T0 + 1000);
  assert.strictEqual(r2.duplicate, true);
  assert.strictEqual(p.coins, coins2);
  assert.strictEqual(p.stars, stars2);
  // 没 matchId 直接拒绝
  assert.strictEqual(M.settleMatch(p, {}, T0).ok, false);
});

test('结算：输了也有保底刀币，星级不掉', function () {
  var p = fresh(), stars = p.stars, before = p.coins;
  var r = M.settleMatch(p, summary({ win: false, wave: 3 }), T0);
  assert.strictEqual(r.stars, 0);
  assert.strictEqual(p.stars, stars);
  assert.strictEqual(p.coins, before + C.META_ECON.lossCoins + 3 * C.META_ECON.waveCoins);
});

test('结算：started 标记避免重复记局数', function () {
  var p = fresh();
  M.settleMatch(p, summary({ matchId: 'a', started: true }), T0);
  assert.strictEqual(p.plays, 0, 'started=true 时不应再加局数');
  M.settleMatch(p, summary({ matchId: 'b' }), T0);
  assert.strictEqual(p.plays, 1);
});

// ---------- 军衔与俸禄 ----------
test('军衔：按星级递进，大帝解锁隐藏武将', function () {
  var p = fresh(), r = M.rankOf(p);
  assert.strictEqual(r.name, '新兵');
  p.stars = 5;
  assert.strictEqual(M.rankOf(p).name, '军士伍');
  p.stars = C.RANKS[C.RANKS.length - 1].minStars;
  assert.strictEqual(M.rankOf(p).name, '大帝');
  p = M.normalize(p, T0);
  assert.strictEqual(p.heroUnlocked.sunshangxiang, true, '大帝段应当解锁隐藏武将');
  assert.strictEqual(p.heroUnlocked.diaochan, true);
  assert.ok(!p.heroUnlocked.mazhong, '马忠按原版显示“头像解锁”，不随大帝解锁');
});

test('俸禄：每天一次，金额按段位，时间回拨不能领', function () {
  var p = fresh(), r = M.claimSalary(p, T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.coins, C.RANKS[0].salary);
  assert.strictEqual(M.claimSalary(p, T0 + HOUR).ok, false, '同一天不能领两次');
  var nextDay = M.claimSalary(p, T0 + DAY);
  assert.strictEqual(nextDay.ok, true, '第二天可以再领');
  p = M.normalize({ timeHigh: T0 + HOUR }, T0);
  assert.strictEqual(M.claimSalary(p, T0).ok, false, '时间回拨不能领俸禄');
  // 未来时间超过 7 天当作坏档修复，而不是永久锁死
  p = M.normalize({ timeHigh: T0 + 30 * DAY, energy: 10, energyAt: T0 + 30 * DAY }, T0);
  assert.strictEqual(p.timeHigh, T0, '超远未来时间应当被修掉');
  assert.strictEqual(p.energy >= 10, true);
});

// ---------- 武器 ----------
test('装备：专属武器才能装、一人一把、可以卸下', function () {
  var p = fresh();
  var own = p.equipped.zhaoyun;
  assert.strictEqual(M.equipWeapon(p, 'zhaoyun', null).ok, true);
  assert.strictEqual(p.equipped.zhaoyun, undefined);
  assert.strictEqual(M.equipWeapon(p, 'zhaoyun', own).ok, true);
  // 张飞的武器不能装给赵云
  assert.strictEqual(M.equipWeapon(p, 'zhaoyun', p.equipped.zhangfei).ok, false);
  // 一把武器不能同时给两个人：关平正在用的方天画戟不能直接给关兴
  var fangtian = p.equipped.guanping;
  assert.strictEqual(U.WEAPONS[p.weapons[fangtian].d].name, '方天画戟');
  assert.strictEqual(M.equipWeapon(p, 'guanxing', fangtian).ok, false, '正在被关平装备的武器不能再给关兴');
  // 关平卸下后，关兴可以接手
  assert.strictEqual(M.equipWeapon(p, 'guanping', null).ok, true);
  assert.strictEqual(M.equipWeapon(p, 'guanxing', fangtian).ok, true);
  assert.strictEqual(p.equipped.guanxing, fangtian);
});

test('回收：只回收没装备的武器，按品质退刀币', function () {
  var p = fresh(), before = p.coins, k, used = {};
  delete p.equipped.zhangfei;
  // 张飞卸下后，他那把丈八蛇矛成为唯一一件没装备的武器
  var freeIds = [], equippedCount = 0;
  for (k in p.equipped) used[p.equipped[k]] = 1;
  for (k in p.weapons) { if (used[k]) equippedCount++; else freeIds.push(k); }
  assert.strictEqual(freeIds.length, 1, '应当正好有一件可回收');
  var r = M.recycleWeapons(p, Object.keys(p.weapons));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.count, 1);
  assert.ok(r.coins > 0);
  assert.strictEqual(p.coins, before + r.coins);
  assert.strictEqual(Object.keys(p.weapons).length, equippedCount, '装备中的武器不能被回收');
});

test('掉落：每局一把，品质合法，武器在配置里', function () {
  var p = fresh(), r = M.settleMatch(p, summary({ matchId: 'drop-1' }), T0);
  assert.strictEqual(r.drops.length, 1);
  var d = r.drops[0];
  assert.ok(U.WEAPONS[d.d], '掉落的武器必须存在');
  assert.ok(C.QUALITY_ORDER.indexOf(d.q) >= 0, '品质必须合法');
});

// ---------- 排行榜 ----------
test('排行榜：总榜按星级排序，包含自己；省榜只保留本省', function () {
  var p = fresh();
  p.stars = 7000;
  var total = M.leaderboardRows(p, 'total', '北京');
  var i, found = false;
  for (i = 1; i < total.length; i++) assert.ok(total[i - 1].stars >= total[i].stars, '总榜没有按星级排序');
  for (i = 0; i < total.length; i++) if (total[i].me) found = true;
  assert.ok(found, '总榜必须包含自己');
  var prov = M.leaderboardRows(p, 'province', '北京');
  prov.forEach(function (row) { assert.strictEqual(row.province, '北京'); });
  assert.ok(prov.some(function (row) { return row.me; }), '省榜必须包含自己');
  // 同一个档案每次得到一样的榜
  assert.deepStrictEqual(M.leaderboardRows(p, 'total', '北京'), total);
});

// ---------- 清除 ----------
test('resetProfile：返回全新存档，不共享旧对象', function () {
  var p = fresh();
  p.coins = 1; p.weapons = {}; p.equipped = {};
  var q = M.resetProfile(T0);
  assert.strictEqual(q.coins, C.META_ECON.initialCoins);
  assert.strictEqual(Object.keys(q.weapons).length, 12);
  assert.notStrictEqual(q.weapons, p.weapons);
});

// ---------- 运行 ----------
var failed = 0;
cases.forEach(function (c) {
  try { c.fn(); console.log('ok - ' + c.name); }
  catch (e) { failed++; console.log('FAIL - ' + c.name + '\n  ' + (e && e.message)); }
});
console.log(failed ? '\n局外测试：' + (cases.length - failed) + '/' + cases.length + ' 通过，' + failed + ' 失败' : '\n局外测试：' + cases.length + '/' + cases.length + ' 通过');
process.exit(failed ? 1 : 0);
