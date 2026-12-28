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
test('新档：0 刀币、10 体力、19 件武器全部装备、19 名武将解锁', function () {
  var p = fresh();
  assert.strictEqual(p.v, 4);
  assert.strictEqual(p.coins, 0);
  assert.strictEqual(p.coins, C.META_ECON.initialCoins);
  assert.strictEqual(p.energy, C.META_ECON.initialStamina);
  assert.strictEqual(p.energy, 10);
  assert.deepStrictEqual(p.skills, { active: [null, null], passive: [null, null, null, null, null] });
  assert.strictEqual(p.skillDraws, 0);
  assert.strictEqual(Object.keys(p.weapons).length, 19, '新档应当有 19 把默认武器');
  assert.strictEqual(Object.keys(p.equipped).length, 19, '19 名武将都应当装备好');
  assert.strictEqual(Object.keys(p.heroUnlocked).length, 19);
  assert.ok(p.heroUnlocked.mazhong && p.equipped.mazhong, '马忠 2026-12-26 正式进名单，默认解锁并配诸葛连弩');
  assert.ok(p.heroUnlocked.lvbu && p.heroUnlocked.zhangliao && p.heroUnlocked.zhanghe, '新设计 16 将全部默认解锁，不再有隐藏武将');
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
    assert.strictEqual(Object.keys(p.weapons).length >= 16, true);
    assert.strictEqual(Object.keys(p.equipped).length, 19);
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
test('体力：每天 0 点自动回满 10 点，每局扣 1 点，时间回拨不恢复', function () {
  var p = fresh();
  assert.strictEqual(p.energy, 10);
  assert.strictEqual(M.spendStamina(p, T0).ok, true);
  assert.strictEqual(p.energy, 9);
  assert.strictEqual(M.spendStamina(p, T0 + 1000).ok, true);
  assert.strictEqual(p.energy, 8);
  // 同一天继续消耗，不会自动恢复（中午 12 点 + 6 小时仍是同一天）
  var sameDay = M.normalize(p, T0 + 6 * HOUR);
  assert.strictEqual(sameDay.energy, 8, '同一天不应恢复体力');
  // 过了本地 0 点自动回满
  var nextDay = M.normalize(p, T0 + DAY);
  assert.strictEqual(nextDay.energy, 10, '第二天 0 点后应回满');
  // 体力不足时不扣（必须是同一天，否则会按规则跨日回满再扣）
  p.energy = 0;
  assert.strictEqual(M.spendStamina(p, T0 + 1000).ok, false);
  assert.strictEqual(p.energy, 0);
  // 跨日后再开局：先自动回满 10 点，再扣 1 点，剩 9 点
  assert.strictEqual(M.spendStamina(p, T0 + DAY).ok, true);
  assert.strictEqual(p.energy, 9);
  // 回拨：不恢复
  var p2 = M.normalize({ energy: 3, energyDate: M.dateKey(T0), timeHigh: T0 + 10 * HOUR }, T0 - HOUR);
  assert.strictEqual(p2.energy, 3, '时间回拨不能恢复体力');
  // 满体力上限 10，旧档 30 会截断
  var p3 = M.normalize({ energy: 30, energyDate: M.dateKey(T0) }, T0);
  assert.strictEqual(p3.energy, 10);
  // 跨天时 staminaInfo 也按回满显示
  assert.strictEqual(M.staminaInfo({ energy: 2, energyDate: M.dateKey(T0), timeHigh: T0 }, T0 + DAY).cur, 10);
});

// ---------- 结算 ----------
test('结算：胜利给刀币、星级，且只发一次（不再直接送整把武器）', function () {
  var p = fresh(), before = p.coins;
  var r = M.settleMatch(p, summary({ heroes: ['zhaoyun'], win: true, wave: 8 }), T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.stars, 1);
  assert.strictEqual(p.coins, before + C.META_ECON.winCoins + 8 * C.META_ECON.waveCoins + C.META_ECON.firstHeroCoins);
  assert.strictEqual(r.drops.length, 0, 'v0.6.26 起整把武器改由碎片合成，结算不再掉落');
  assert.strictEqual(p.newWeapons.length, 0);
  // v0.6.26 用户第 3 条：敌方最小等级胜 +1
  assert.strictEqual(r.minLevelBefore, 2);
  assert.strictEqual(r.minLevel, 3);
  assert.strictEqual(r.minLevelDelta, 1);
  assert.strictEqual(p.minLevel, 3);
  // 幂等
  var coins2 = p.coins, stars2 = p.stars, lv2 = p.minLevel;
  var r2 = M.settleMatch(p, summary({ heroes: ['zhaoyun'], win: true, wave: 8 }), T0 + 1000);
  assert.strictEqual(r2.duplicate, true);
  assert.strictEqual(p.coins, coins2);
  assert.strictEqual(p.stars, stars2);
  assert.strictEqual(p.minLevel, lv2);
  // 没 matchId 直接拒绝
  assert.strictEqual(M.settleMatch(p, {}, T0).ok, false);
});

test('结算：输了也有保底刀币，星级不掉，敌方最小等级 -1', function () {
  var p = fresh(), stars = p.stars, before = p.coins;
  var r = M.settleMatch(p, summary({ win: false, wave: 3 }), T0);
  assert.strictEqual(r.stars, 0);
  assert.strictEqual(p.stars, stars);
  assert.strictEqual(p.coins, before + C.META_ECON.lossCoins + 3 * C.META_ECON.waveCoins);
  assert.strictEqual(r.minLevelBefore, 2);
  assert.strictEqual(r.minLevel, 1);
  assert.strictEqual(p.minLevel, 1);
});

test('最小等级：胜 +1 / 负 -1 / 平局不变，限制在 1..6', function () {
  var p = fresh(), i;
  assert.strictEqual(p.minLevel, 2);
  M.settleMatch(p, summary({ matchId: 'ml-1', win: true }), T0);
  assert.strictEqual(p.minLevel, 3);
  M.settleMatch(p, summary({ matchId: 'ml-2', win: false }), T0);
  assert.strictEqual(p.minLevel, 2);
  M.settleMatch(p, summary({ matchId: 'ml-3', win: false, draw: true }), T0);
  assert.strictEqual(p.minLevel, 2, '平局不应改变最小等级');
  M.settleMatch(p, summary({ matchId: 'ml-4', win: false }), T0);
  assert.strictEqual(p.minLevel, 1);
  M.settleMatch(p, summary({ matchId: 'ml-5', win: false }), T0);
  assert.strictEqual(p.minLevel, 1, '最小等级下限是 1');
  for (i = 0; i < 8; i++) M.settleMatch(p, summary({ matchId: 'ml-up-' + i, win: true }), T0 + i * 1000);
  assert.strictEqual(p.minLevel, 6, '最小等级上限是 WAVES.levelMax=6');
  var rDup = M.settleMatch(p, summary({ matchId: 'ml-up-0', win: true }), T0);
  assert.strictEqual(rDup.duplicate, true);
  assert.strictEqual(rDup.minLevelDelta, 0);
  assert.strictEqual(p.minLevel, 6);
});

test('结算：started 标记避免重复记局数', function () {
  var p = fresh();
  M.settleMatch(p, summary({ matchId: 'a', started: true }), T0);
  assert.strictEqual(p.plays, 0, 'started=true 时不应再加局数');
  M.settleMatch(p, summary({ matchId: 'b' }), T0);
  assert.strictEqual(p.plays, 1);
});

// ---------- 段位 ----------
test('段位：12 个段位、每段 5 级 ×3 星，赢一局 +1 星', function () {
  var names = ['士兵', '伍长', '什长', '百户', '千户', '校尉', '都尉', '指挥使', '总兵', '都统', '将军', '大将军'];
  assert.deepStrictEqual(C.RANKS.map(function (r) { return r.name; }), names);
  var p = fresh(), r = M.rankOf(p);
  assert.strictEqual(r.label, '士兵 1-1');
  assert.strictEqual(r.index, 0);
  // 士兵 1-3（2 星）再赢一场 → 士兵 2-1
  p.stars = 3;
  assert.strictEqual(M.rankOf(p).label, '士兵 2-1');
  // 伍长 5-3 = 15 + 14 = 29 星；再赢一场 → 什长 1-1
  p.stars = 29;
  assert.strictEqual(M.rankOf(p).label, '伍长 5-3');
  M.settleMatch(p, summary({ matchId: 'rank-up', win: true }), T0);
  assert.strictEqual(M.rankOf(p).label, '什长 1-1', '伍长 5-3 再赢一场应升到什长 1-1');
  // 校尉段位下标是 5（真人匹配门槛）
  assert.strictEqual(C.RANKS[5].name, '校尉');
  assert.strictEqual(C.META_MATCH.realMinRankIndex, 5);
  // 最高段位
  p.stars = C.MAX_STARS;
  assert.strictEqual(M.rankOf(p).label, '大将军 5-3');
  assert.strictEqual(C.MAX_STARS, 179);
});

test('军衔：大将军段位正常升星，19 将全部已解锁', function () {
  var p = fresh();
  p.stars = C.RANKS[C.RANKS.length - 1].minStars;
  assert.strictEqual(M.rankOf(p).name, '大将军');
  p = M.normalize(p, T0);
  assert.strictEqual(U.HERO_ORDER.length, 19);
  U.HERO_ORDER.forEach(function (id) { assert.strictEqual(p.heroUnlocked[id], true, id + ' 应默认解锁'); });
});

test('图鉴解锁：19 将全部解锁，对局召唤新将不改变解锁与装备数', function () {
  var p = fresh();
  assert.strictEqual(Object.keys(p.heroUnlocked).length, 19, '19 将全部默认解锁');
  var weaponCount = Object.keys(p.weapons).length;
  var equippedCount = Object.keys(p.equipped).length;
  M.settleMatch(p, summary({ matchId: 'newhero-1', heroes: ['lvbu', 'zhangliao', 'zhanghe'] }), T0);
  assert.strictEqual(p.heroUnlocked.lvbu, true);
  assert.strictEqual(p.heroUnlocked.zhangliao, true);
  assert.ok(p.equipped.lvbu && p.equipped.zhangliao && p.equipped.zhanghe, '新将应有专属武器');
  assert.strictEqual(Object.keys(p.weapons).length, weaponCount, '结算不再直接送整把武器');
  assert.strictEqual(Object.keys(p.equipped).length, equippedCount, '已解锁武将数量不变');
});

test('每局结束 +1 次技能抽奖，最多攒 9 次；胜 +10 刀币，负 +0', function () {
  var p = fresh();
  var r = M.settleMatch(p, summary({ matchId: 'd1', win: true, wave: 9 }), T0);
  assert.strictEqual(r.coins, 10, '赢一局固定 +10 刀币，没有波次币/首将币');
  assert.strictEqual(r.stars, 1);
  assert.strictEqual(r.draws, 1);
  assert.strictEqual(p.skillDraws, 1);
  var before = p.coins;
  var r2 = M.settleMatch(p, summary({ matchId: 'd2', win: false, wave: 20 }), T0);
  assert.strictEqual(r2.coins, 0, '输一局 +0 刀币');
  assert.strictEqual(r2.stars, 0);
  assert.strictEqual(r2.draws, 1, '输了也给技能抽奖次数');
  assert.strictEqual(p.coins, before);
  var i;
  for (i = 0; i < 12; i++) M.settleMatch(p, summary({ matchId: 'cap-' + i, win: false }), T0 + i * 1000);
  assert.strictEqual(p.skillDraws, 9, '待用抽奖最多攒 9 次');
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
test('装备：专属武器才能装（3 级将可装同类）、一人一把、可以卸下', function () {
  var p = fresh();
  var own = p.equipped.zhaoyun;
  assert.strictEqual(M.equipWeapon(p, 'zhaoyun', null).ok, true);
  assert.strictEqual(p.equipped.zhaoyun, undefined);
  assert.strictEqual(M.equipWeapon(p, 'zhaoyun', own).ok, true);
  // 张飞的武器不能装给赵云
  assert.strictEqual(M.equipWeapon(p, 'zhaoyun', p.equipped.zhangfei).ok, false);
  // 2026-12-26 v3：关平/关兴都是 3 级将，没有专属武器，默认拿兵种武器（关平 = 钩镰枪），可以在枪类里换装；
  // 一把武器同一时间只能装在一个人身上，所以别人正用着时不能转给关兴
  var guding = p.equipped.guanping;
  assert.strictEqual(U.WEAPONS[p.weapons[guding].d].name, '钩镰枪');
  assert.strictEqual(U.WEAPONS[p.weapons[guding].d].cls, 'qiang', '关平只能用枪');
  assert.strictEqual(M.equipWeapon(p, 'guanxing', guding).ok, false, '关平正用着的武器不能同时装给关兴');
  assert.strictEqual(M.equipWeapon(p, 'zhaoyun', guding).ok, false, '有专属武器的赵云不能装别的枪');
  assert.strictEqual(M.equipWeapon(p, 'guanping', null).ok, true);
  assert.strictEqual(M.equipWeapon(p, 'guanxing', guding).ok, true, '同为枪系的 3 级将关兴可以换装钩镰枪');
  assert.strictEqual(M.equipWeapon(p, 'guanxing', null).ok, true);
  assert.strictEqual(M.equipWeapon(p, 'guanping', guding).ok, true);
  assert.strictEqual(p.equipped.guanping, guding);
  // 2026-12-23 刘备专项：用户明确「只能使用剑」，轩辕剑是唯一可装武器；
  // 即使是同为近战的刀（关羽青龙偃月刀）也必须拒绝，不能退回旧的「刀或剑」口径。
  var liubei = p.equipped.liubei, guanyuDao = p.equipped.guanyu;
  assert.strictEqual(U.WEAPONS[p.weapons[liubei].d].cls, 'jian', '刘备专属武器必须是剑');
  assert.strictEqual(M.equipWeapon(p, 'liubei', null).ok, true);
  assert.strictEqual(M.equipWeapon(p, 'liubei', guanyuDao).ok, false, '刘备不能装刀（关羽的青龙偃月刀）');
  assert.strictEqual(M.equipWeapon(p, 'liubei', liubei).ok, true, '刘备只能装回自己的轩辕剑');
  // 2026-12-24 马超专项：用户要求「只能使用枪」，虎头湛金枪是唯一可装武器
  var machaoW = p.equipped.machao, zhaoyunLongdan = p.equipped.zhaoyun;
  assert.strictEqual(U.WEAPONS[p.weapons[machaoW].d].name, '虎头湛金枪');
  assert.strictEqual(U.WEAPONS[p.weapons[machaoW].d].cls, 'qiang', '马超专属武器必须是枪');
  assert.strictEqual(M.equipWeapon(p, 'machao', zhaoyunLongdan).ok, false, '马超不能装赵云的龙胆亮银枪');
  assert.strictEqual(M.equipWeapon(p, 'machao', machaoW).ok, true, '马超只能装回自己的虎头湛金枪');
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

test('武器碎片：不满 10 个留在背包；同种满 10 自动合成 1 把武器（品质合法、确定性）', function () {
  var p = fresh(), beforeW = Object.keys(p.weapons).length;
  var r1 = M.addShard(p, 'longdan', 1);
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.count, 1);
  assert.strictEqual(r1.crafted.length, 0);
  assert.strictEqual(p.shards.longdan, 1);
  assert.strictEqual(Object.keys(p.weapons).length, beforeW);
  var r2 = M.addShard(p, 'longdan', 9);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.count, 0, '满 10 后不应再剩碎片');
  assert.strictEqual(p.shards.longdan, undefined);
  assert.strictEqual(r2.crafted.length, 1);
  var c0 = r2.crafted[0], inst = p.weapons[c0.id];
  assert.ok(inst, '合成的武器必须进入背包');
  assert.strictEqual(inst.d, 'longdan');
  assert.ok(C.QUALITY_ORDER.indexOf(inst.q) >= 0, '合成品质必须合法');
  assert.ok(p.newWeapons.indexOf(c0.id) >= 0, '合成的新武器进入“新武器”提示');
  assert.strictEqual(Object.keys(p.weapons).length, beforeW + 1);
  assert.strictEqual(p.stats.drops, 1, '合成计入统计 drops');
  // 同样的输入得到同样的品质（确定性）
  var pa = fresh(), pb = fresh();
  assert.strictEqual(M.addShard(pa, 'dugu', 10).crafted[0].q, M.addShard(pb, 'dugu', 10).crafted[0].q);
  // 非配置武器、非法数量拒绝
  assert.strictEqual(M.addShard(p, 'nope', 1).ok, false);
  assert.strictEqual(M.addShard(p, 'dugu', 0).ok, false);
  // 一次给 25 个 → 合成 2 把，剩 5 个
  var p2 = fresh(), r3 = M.addShard(p2, 'dugu', 25);
  assert.strictEqual(r3.crafted.length, 2);
  assert.strictEqual(r3.count, 5);
  assert.strictEqual(p2.shards.dugu, 5);
});

test('碎片与最小等级存档归一化：脏数据丢弃、范围受限', function () {
  var p = M.normalize({ shards: { longdan: 3, nope: 5, dugu: 10, qixing: -2 }, minLevel: 99 }, T0);
  assert.strictEqual(p.shards.longdan, 3);
  assert.strictEqual(p.shards.nope, undefined);
  assert.strictEqual(p.shards.dugu, C.SHARDS.perCraft - 1, '越界数量夹到 9');
  assert.strictEqual(p.shards.qixing, undefined);
  assert.strictEqual(p.minLevel, 6, '超过上限夹到 WAVES.levelMax');
  assert.strictEqual(M.normalize({ minLevel: -5 }, T0).minLevel, 1);
  assert.strictEqual(fresh().minLevel, 2);
  // 再归一化一次不改结果
  assert.deepStrictEqual(M.normalize(p, T0), p);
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
  assert.strictEqual(Object.keys(q.weapons).length, 19);
  assert.notStrictEqual(q.weapons, p.weapons);
});

// ---------- 技能抽奖 ----------
test('技能抽奖：免费/刀币/分享/广告四种来源、3 个不重复候选、3 选 1 入槽', function () {
  var p = fresh();
  assert.strictEqual(M.drawSkill(p, 'free', T0).ok, false, '没有次数不能免费抽');
  assert.strictEqual(M.drawSkill(p, 'coin', T0).ok, false, '0 刀币不能花钱抽');
  // 打完一局得到 1 次免费抽奖
  M.settleMatch(p, summary({ matchId: 'sk1', win: true }), T0);
  assert.strictEqual(p.skillDraws, 1);
  var r = M.drawSkill(p, 'free', T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.offer.ids.length, 3);
  assert.strictEqual(new Set(r.offer.ids).size, 3, '3 个候选不能重复');
  assert.strictEqual(p.skillDraws, 0);
  assert.ok(p.skillOffer && p.skillOffer.ids.length === 3);
  // 候选未选完时不能再抽
  assert.strictEqual(M.drawSkill(p, 'share', T0).ok, false);
  // 选第 1 个
  var id0 = r.offer.ids[0], info = M.skillInfo(id0);
  assert.ok(info && info.name && info.desc);
  var type = info.type;
  var pick = M.chooseSkill(p, 0, null, T0);
  assert.strictEqual(pick.ok, true);
  assert.strictEqual(pick.action, 'equipped');
  assert.strictEqual(p.skills[type][0].id, id0);
  assert.strictEqual(p.skillOffer, null);
  // 分享 / 广告抽奖：每天次数有限
  assert.strictEqual(M.drawSkill(p, 'coin', T0).ok, false);
  p.coins = 50;
  var rc = M.drawSkill(p, 'coin', T0);
  assert.strictEqual(rc.ok, true);
  assert.strictEqual(p.coins, 30, '花 20 刀币');
  assert.strictEqual(M.chooseSkill(p, 0, 0, T0).ok, true);
  // 分享每天 1 次
  var rs = M.drawSkill(p, 'share', T0);
  assert.strictEqual(rs.ok, true);
  M.skipSkillOffer(p);
  assert.strictEqual(M.drawSkill(p, 'share', T0).ok, false, '分享每天只有 1 次');
  // 广告每天 3 次
  var k;
  for (k = 0; k < 3; k++) {
    assert.strictEqual(M.drawSkill(p, 'ad', T0).ok, true);
    M.skipSkillOffer(p);
  }
  assert.strictEqual(M.drawSkill(p, 'ad', T0).ok, false, '广告每天只有 3 次');
  // 第二天次数重置
  var next = M.normalize(p, T0 + DAY);
  assert.strictEqual(next.skillDaily.share, 0);
  assert.strictEqual(next.skillDaily.ad, 0);
  assert.strictEqual(M.drawSkill(next, 'share', T0 + DAY).ok, true);
});

test('技能抽奖：同名升级（最高 3 级）、槽满需替换、候选被放弃', function () {
  var p = fresh();
  // 主动 2 槽放满
  p.skills.active = [{ id: 'feijian', level: 1 }, { id: 'leiting', level: 1 }];
  p.skills.passive = [{ id: 'qiangbing', level: 2 }, null, null, null, null];
  p.skillOffer = { ids: ['jiliang', 'qiangbing', 'jiansu'], source: 'coin' };
  // 主动槽满了：不给 replaceSlot 提示替换
  var r = M.chooseSkill(p, 0, null, T0);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'slots_full');
  assert.strictEqual(r.need, 'active');
  assert.ok(p.skillOffer, '槽满没换上时候选还保留');
  // 指定替换 0 号槽
  r = M.chooseSkill(p, 0, 0, T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.action, 'replaced');
  assert.strictEqual(p.skills.active[0].id, 'jiliang');
  assert.strictEqual(r.replaced, 'feijian');
  // 已拥有的被动升 1 级
  p.skillOffer = { ids: ['jiliang', 'qiangbing', 'jiansu'], source: 'coin' };
  r = M.chooseSkill(p, 1, null, T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.action, 'levelup');
  assert.strictEqual(p.skills.passive[0].level, 3);
  // 满级不能再选
  p.skillOffer = { ids: ['jiliang', 'qiangbing', 'jiansu'], source: 'coin' };
  r = M.chooseSkill(p, 1, null, T0);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'skill_max');
  // 放弃
  assert.strictEqual(M.skipSkillOffer(p).ok, true);
  assert.strictEqual(p.skillOffer, null);
  // 持久化：normalize 保留技能槽与等级
  p.status = 'x';
  var q = M.normalize(p, T0);
  assert.deepStrictEqual(q.skills, p.skills);
});

test('技能抽奖：抽奖结果确定性且随序号变化', function () {
  var a = fresh(), b = fresh();
  a.coins = 100; b.coins = 100;
  var ra = M.drawSkill(a, 'coin', T0), rb = M.drawSkill(b, 'coin', T0);
  assert.deepStrictEqual(ra.offer.ids, rb.offer.ids, '相同档案同一序号结果相同');
  M.skipSkillOffer(a); M.skipSkillOffer(b);
  var ra2 = M.drawSkill(a, 'coin', T0), rb2 = M.drawSkill(b, 'coin', T0);
  assert.deepStrictEqual(ra2.offer.ids, rb2.offer.ids);
  assert.notDeepStrictEqual(ra2.offer.ids, ra.offer.ids, '下一抽应当换一组');
});

// ---------- 好友约战码 ----------
test('约战码：编码/解析往返一致，坏码一律拒绝', function () {
  var p = fresh();
  p.stars = 31;
  p.skills.active = [{ id: 'feijian', level: 2 }, null];
  p.skills.passive = [{ id: 'qiangbing', level: 3 }, { id: 'jiansu', level: 1 }, null, null, null];
  var payload = M.makeDuelPayload(p, 'xiangyang', 12345);
  assert.ok(payload.indexOf('|') > 0 && /^d1\|/.test(payload));
  var d = M.parseDuelPayload(payload);
  assert.ok(d);
  assert.strictEqual(d.uid, p.uid);
  assert.strictEqual(d.stars, 31);
  assert.strictEqual(d.mapId, 'xiangyang');
  assert.strictEqual(d.seed, 12345);
  assert.deepStrictEqual(d.skills, p.skills);
  // 槽位留空时也要保留位置（不能把后面的技能往前挤）
  p.skills.active = [null, { id: 'leiting', level: 1 }];
  p.skills.passive = [null, { id: 'qiangbing', level: 2 }, null, null, { id: 'huichun', level: 1 }];
  var d2 = M.parseDuelPayload(M.makeDuelPayload(p, 'julu', 9));
  assert.deepStrictEqual(d2.skills, p.skills);
  // 坏码
  ['', 'd1|x', payload.replace('d1', 'd9'), payload.replace('xiangyang', 'nowhere'), payload + '|extra', 'd1|1|2|chibi|3|-|-'].forEach(function (bad) {
    assert.strictEqual(M.parseDuelPayload(bad), null, bad);
  });
  // 应战结果码
  var res = M.makeDuelResultPayload(p.uid, 31, 'xiangyang', 12345, true, 12);
  var rr = M.parseDuelResult(res);
  assert.ok(rr && rr.win === 1 && rr.wave === 12 && rr.uid === p.uid && rr.mapId === 'xiangyang');
  assert.strictEqual(M.parseDuelResult('r1|bad'), null);
});

test('好友约战记录：最多保留 12 条，新记录在最前', function () {
  var p = fresh(), i;
  for (i = 0; i < 15; i++) {
    M.addDuelRecord(p, { kind: 'result', uid: '104000000000' + i, stars: 10 + i, mapId: 'xiangyang', seed: 100 + i, win: i % 2, wave: i + 1 }, T0 + i * 1000);
  }
  assert.strictEqual(p.duels.length, 12);
  assert.strictEqual(p.duels[0].wave, 15);
  var q = M.normalize(p, T0 + 20000);
  assert.deepStrictEqual(q.duels, p.duels, 'normalize 应当保留约战记录');
});

// ---------- 天赋序列 / 基础兵种装备 / 每日地图（2026-12-19） ----------
test('天赋序列：技能点=已晋升大段位数、不能跨级、小格 5 级大格 1 级、存档保留', function () {
  var p = fresh();
  assert.deepStrictEqual(p.talents, {});
  var st = M.talentState(p);
  assert.strictEqual(st.earned, 0);
  assert.strictEqual(st.points, 0);
  assert.strictEqual(st.tabs.length, 6);
  assert.strictEqual(M.upgradeTalent(p, 'dao', 0).error, 'points');
  // 升 1 个大段位（伍长）= 1 技能点
  p.stars = 15;
  st = M.talentState(p);
  assert.strictEqual(st.earned, 1);
  assert.strictEqual(st.points, 1);
  // 不能跨级：第 2 格（大格）即使有点也点不了
  assert.strictEqual(M.upgradeTalent(p, 'dao', 1).error, 'locked');
  var r = M.upgradeTalent(p, 'dao', 0);
  assert.ok(r.ok && r.level === 1 && r.points === 0);
  assert.strictEqual(M.talentState(p).points, 0);
  assert.strictEqual(M.upgradeTalent(p, 'dao', 0).error, 'points');
  // 给 6 点：把小格点满 5 级后，大格可升 1 级，再点提示满级
  p.stars = 90;
  var i;
  for (i = 0; i < 4; i++) assert.ok(M.upgradeTalent(p, 'dao', 0).ok);
  assert.strictEqual(M.talentState(p).points, 1);
  assert.strictEqual(M.upgradeTalent(p, 'dao', 0).error, 'max', '小格最多 5 级');
  assert.ok(M.upgradeTalent(p, 'dao', 1).ok, '小格满后可点大格');
  assert.strictEqual(M.upgradeTalent(p, 'dao', 1).error, 'max', '大格只能 1 级');
  // 跨分支仍要按顺序：剑系第 2 格必须等第 1 格满
  p.stars = 165;
  assert.strictEqual(M.upgradeTalent(p, 'jian', 1).error, 'locked');
  // 存档往返保留合法天赋
  var q = M.normalize(JSON.parse(JSON.stringify(p)), T0 + 1000);
  assert.deepStrictEqual(q.talents, p.talents);
  // 脏存档：越界等级截断、超预算截断、跳级被丢弃
  assert.deepStrictEqual(M.normalizeTalents({ 'dao:0': 9, 'dao:1': 1 }, 15), { 'dao:0': 1 });
  var nt = M.normalizeTalents({ 'dao:0': 5, 'dao:1': 1 }, 15 * 6);
  assert.deepStrictEqual(nt, { 'dao:0': 5, 'dao:1': 1 });
  assert.deepStrictEqual(M.normalizeTalents({ 'chui:3': 2 }, 15 * 9), {}, '前面没满时后面的格要丢掉');
  assert.strictEqual(M.upgradeTalent(p, 'nope', 0).error, 'bad_tab');
  assert.strictEqual(M.upgradeTalent(p, 'dao', 99).error, 'bad_node');
});

test('基础兵种装备：刀兵可装剑（独孤九剑有去处）、类别不符拒绝、存档保留 troop 键', function () {
  var p = fresh();
  p.weapons.w9001 = { d: 'dugu', q: 'blue' };
  p.weapons.w9002 = { d: 'dugu', q: 'white' };
  p.weapons.w9003 = { d: 'zhangba', q: 'white' };
  p.nextWeaponId = 9004;
  var r = M.equipWeapon(p, 'troop:dao', 'w9001');
  assert.ok(r.ok, '刀兵应可装备剑类武器（独孤九剑）');
  assert.strictEqual(p.equipped['troop:dao'], 'w9001');
  assert.strictEqual(M.equipWeapon(p, 'troop:gong', 'w9002').error, 'wrong_weapon', '弓兵不能装剑');
  assert.ok(M.equipWeapon(p, 'troop:qiang', 'w9003').ok, '枪兵可装矛类');
  assert.strictEqual(M.equipWeapon(p, 'troop:nope', 'w9003').error, 'bad_target');
  // 同一把武器正在刀兵身上时，不能同时装到另一个刀类目标（如另一件同类武器实例被占用）
  var p2 = fresh();
  p2.weapons.w9010 = { d: 'changdao', q: 'white' };
  delete p2.equipped.zhaoyun;
  var r2 = M.equipWeapon(p2, 'troop:dao', 'w9010');
  assert.ok(r2.ok);
  var used = M.equipWeapon(p2, 'zhaoyun', 'w9010');
  assert.strictEqual(used.error, 'wrong_weapon');
  // 卸下基础兵种武器
  assert.ok(M.equipWeapon(p, 'troop:dao', null).ok && !p.equipped['troop:dao']);
  assert.ok(M.equipWeapon(p, 'troop:dao', 'w9001').ok);
  // normalize 保留合法 troop 键，丢弃非法兵种键；非法类别也会被丢弃
  var raw = JSON.parse(JSON.stringify(p));
  raw.equipped['troop:nope'] = 'w9001';
  raw.weapons.w9011 = { d: 'changdao', q: 'white' };
  raw.equipped['troop:gong'] = 'w9011';
  var q = M.normalize(raw, T0 + 1000);
  assert.strictEqual(q.equipped['troop:dao'], 'w9001');
  assert.strictEqual(q.equipped['troop:qiang'], 'w9003');
  assert.strictEqual(q.equipped['troop:nope'], undefined);
  assert.strictEqual(q.equipped['troop:gong'], undefined, '弓兵不能保留刀类装备');
  // 新档不受影响：仍 16 件武器分别装给 16 名武将
  var f = fresh();
  assert.strictEqual(Object.keys(f.equipped).length, 19);
  assert.deepStrictEqual(U.TROOP_WEAPON_CLASSES.dao, { dao: true, jian: true });
});

test('每日地图轮换：12 张图按顺序一天一张、相邻两天不重复、同一天内不变、0 点后更新', function () {
  var CFG = require('../minigame/src/config/index.js'), day = DAY, i, prev = null, seen = {}, id;
  assert.strictEqual(CFG.MAP_ORDER.length, 12, '应有 12 张可用地图（原版 2 + 新设计 10）');
  for (i = 0; i < 24; i++) {
    id = M.dailyMapId(T0 + i * day);
    assert.ok(CFG.MAPS[id], '未知地图 ' + id);
    if (prev !== null) assert.notStrictEqual(id, prev, '相邻两天地图不能重复');
    seen[id] = 1;
    prev = id;
  }
  assert.strictEqual(Object.keys(seen).length, 12, '12 天应轮遍全部 12 张地图');
  assert.strictEqual(M.dailyMapId(T0), M.dailyMapId(T0 + 12 * day), '12 天一轮');
  assert.strictEqual(M.dailyMapId(T0), M.dailyMapId(T0 + 11 * HOUR), '同一天不同时刻一致');
  // 0 点边界：本地 23:59:59 与次日 00:00:01 必不同（不能按 UTC 跨天）
  var before = new Date(2026, 11, 27, 23, 59, 59).getTime(), after = new Date(2026, 11, 28, 0, 0, 1).getTime();
  assert.notStrictEqual(M.dailyMapId(before), M.dailyMapId(after), '过了本地 0 点应换图');
  assert.strictEqual(M.dailyMapId(before), M.dailyMapId(new Date(2026, 11, 27, 0, 0, 1).getTime()), '同一本地日期内不变');
});

test('后台控制地图启停与顺序：order 排顺序、enabled 单独停用、非法/重复项过滤、全停用回落默认图', function () {
  var CFG = require('../minigame/src/config/index.js');
  // 只给顺序：按后台顺序轮换，未知和重复地图被忽略
  assert.deepStrictEqual(M.resolveMapRotation({ order: ['hefei', 'nope', 'julu', 'hefei'] }), ['hefei', 'julu']);
  // 只给 enabled：沿默认顺序，把停用图剔掉（julu/yunmeng 停用）
  assert.deepStrictEqual(M.resolveMapRotation({ enabled: { julu: false, yunmeng: false } }), CFG.MAP_ORDER.slice(2));
  // 顺序 + enabled 同时给：顺序过滤停用
  assert.deepStrictEqual(M.resolveMapRotation({ order: ['julu', 'hefei', 'jiange'], enabled: { julu: false } }), ['hefei', 'jiange']);
  // 后台下发字符串 JSON（真实后台/本地存储都是字符串）
  assert.deepStrictEqual(M.resolveMapRotation('{"order":["jiange","guandu"]}'), ['jiange', 'guandu']);
  // 非法 JSON / 空配置：回落默认顺序
  assert.deepStrictEqual(M.resolveMapRotation('{bad'), CFG.MAP_ORDER.slice());
  assert.deepStrictEqual(M.resolveMapRotation({ order: ['x', 'y'], enabled: {} }), ['julu']);
  // 后台顺序下相邻两天依然不同，且按新顺序取模
  var cfg = { order: ['jiange', 'guandu', 'julu'] }, a = M.dailyMapId(T0, cfg), b = M.dailyMapId(T0 + DAY, cfg), c = M.dailyMapId(T0 + 2 * DAY, cfg), a3 = M.dailyMapId(T0 + 3 * DAY, cfg);
  assert.notStrictEqual(a, b); assert.notStrictEqual(b, c); assert.notStrictEqual(a, c);
  assert.strictEqual(a, a3, '3 天后回到同一张');
  assert.ok(cfg.order.indexOf(a) >= 0 && cfg.order.indexOf(b) >= 0 && cfg.order.indexOf(c) >= 0);
});


test('后台配置入口：网页平台从本地存储 zyad_map_rotation 读 JSON，未配置时回落默认顺序', function () {
  var CFG = require('../minigame/src/config/index.js'), store = { zyad_map_rotation: JSON.stringify({ order: ['hefei', 'jiange'], enabled: {} }) };
  global.window = { localStorage: { getItem: function (k) { return store[k] || null; } } };
  try {
    var WP = require('../minigame/src/platform/web.js').WebPlatform;
    var p = new WP();
    assert.strictEqual(p.getMapRotationConfig(), store.zyad_map_rotation, '读取后台下发的字符串');
    assert.deepStrictEqual(M.resolveMapRotation(p.getMapRotationConfig()), ['hefei', 'jiange']);
    delete store.zyad_map_rotation;
    assert.strictEqual(p.getMapRotationConfig(), null, '无后台配置返回 null');
    assert.deepStrictEqual(M.resolveMapRotation(p.getMapRotationConfig()), CFG.MAP_ORDER.slice(), '回落默认顺序');
  } finally {
    delete global.window;
  }
});

// ---------- 运行 ----------
var failed = 0;
cases.forEach(function (c) {
  try { c.fn(); console.log('ok - ' + c.name); }
  catch (e) { failed++; console.log('FAIL - ' + c.name + '\n  ' + (e && e.message)); }
});
console.log(failed ? '\n局外测试：' + (cases.length - failed) + '/' + cases.length + ' 通过，' + failed + ' 失败' : '\n局外测试：' + cases.length + '/' + cases.length + ' 通过');
process.exit(failed ? 1 : 0);
