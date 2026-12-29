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
test('新档：0 刀币、10 体力、12 件武器全部装备、基础 12 名武将可用、默认阵容 4 兵种', function () {
  var p = fresh();
  assert.strictEqual(p.v, 6);
  assert.strictEqual(p.v, M.SAVE_VERSION);
  assert.strictEqual(p.coins, 0);
  assert.strictEqual(p.coins, C.META_ECON.initialCoins);
  assert.strictEqual(p.energy, C.META_ECON.initialStamina);
  assert.strictEqual(p.energy, 10);
  assert.deepStrictEqual(p.skills, { active: [null, null], passive: [null, null, null] });
  assert.deepStrictEqual(p.skillBag, []);
  assert.deepStrictEqual(p.skillReward, { open: false, mode: '' });
  // D1 A（工作默认）：补张翼入基础 12（0 星、蓝将、龙渊剑），马谡移到 60 星
  assert.strictEqual(Object.keys(p.weapons).length, 12, '新档应当有 12 把默认武器');
  assert.strictEqual(Object.keys(p.equipped).length, 12, '12 名基础武将都应当装备好');
  assert.strictEqual(Object.keys(p.heroUnlocked).length, 12);
  assert.ok(p.heroUnlocked.zhangyi && p.equipped.zhangyi, '张翼是基础 12 将之一，默认解锁并配龙渊剑');
  assert.strictEqual(U.HEROES.zhangyi.quality, 'blue');
  assert.strictEqual(U.WEAPONS[U.HEROES.zhangyi.weapon].name, '龙渊剑');
  assert.strictEqual(M.canUseHero(p, 'zhangyi'), true);
  assert.strictEqual(M.canUseHero(p, 'masu'), false, '马谡 60 星解锁，不在基础 12 将内');
  assert.strictEqual(p.heroUnlocked.masu, undefined);
  assert.strictEqual(M.unlockAt('heroes', 'masu'), 60);
  assert.strictEqual(p.heroUnlocked.mazhong, undefined, '马忠按总兵 120 星解锁或 20 碎片兑换');
  assert.strictEqual(p.heroUnlocked.lvbu, undefined, '吕布按大将军 165 星解锁');
  assert.strictEqual(p.heroUnlocked.zhangliao, undefined, '张辽按都尉 90 星解锁');
  assert.strictEqual(p.heroUnlocked.zhanghe, undefined, '张郃按什长 30 星解锁');
  assert.deepStrictEqual(p.roster.troops, ['dao', 'gong', 'qiang', 'chui'], '默认上阵 4 兵种');
  assert.strictEqual(p.roster.heroes.length, 12, '默认武将池 = 基础 12 将');
  assert.strictEqual(p.roster.heroes[0], 'zhaoyun', '池顺序沿用 rosterPriority（赵云打头）');
  assert.ok(p.roster.heroes.indexOf('zhangyi') >= 0 && p.roster.heroes.indexOf('masu') === -1);
  assert.ok(/^\d{10,}$/.test(p.uid), 'uid 应当是长数字串');
  assert.strictEqual(p.settings.damage, true);
  assert.strictEqual(p.settings.smooth, true);
  // 每把武器都和武将的默认武器一致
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
    assert.ok(p.energy >= 0 && p.energy <= C.META_ECON.staminaStoreMax, '体力夹在 0..暂存上限 30');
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

// ---------- 体力（D7 A） ----------
test('体力：每天 0 点补到至少 10、暂存上限 30，广告 +5 每日 3 次，时间回拨不恢复', function () {
  var p = fresh();
  assert.strictEqual(p.energy, 10);
  assert.strictEqual(M.spendStamina(p, T0).ok, true);
  assert.strictEqual(p.energy, 9);
  assert.strictEqual(M.spendStamina(p, T0 + 1000).ok, true);
  assert.strictEqual(p.energy, 8);
  // 同一天继续消耗，不会自动恢复（中午 12 点 + 6 小时仍是同一天）
  var sameDay = M.normalize(p, T0 + 6 * HOUR);
  assert.strictEqual(sameDay.energy, 8, '同一天不应恢复体力');
  // 过了本地 0 点补到至少 10
  var nextDay = M.normalize(p, T0 + DAY);
  assert.strictEqual(nextDay.energy, 10, '第二天 0 点后低于 10 补到 10');
  // 体力不足时不扣（必须是同一天，否则会按规则跨日补满再扣）
  p.energy = 0;
  assert.strictEqual(M.spendStamina(p, T0 + 1000).ok, false);
  assert.strictEqual(p.energy, 0);
  // 跨日后再开局：先补到 10，再扣 1 点，剩 9 点
  assert.strictEqual(M.spendStamina(p, T0 + DAY).ok, true);
  assert.strictEqual(p.energy, 9);
  // 回拨：不恢复
  var p2 = M.normalize({ energy: 3, energyDate: M.dateKey(T0), timeHigh: T0 + 10 * HOUR }, T0 - HOUR);
  assert.strictEqual(p2.energy, 3, '时间回拨不能恢复体力');
  // 暂存上限 30：同日保留 30，跨日已超过 10 不扣回 10
  var p3 = M.normalize({ energy: 30, energyDate: M.dateKey(T0) }, T0);
  assert.strictEqual(p3.energy, 30);
  assert.strictEqual(M.normalize({ energy: 25, energyDate: M.dateKey(T0), timeHigh: T0 }, T0 + DAY).energy, 25, '暂存的 25 点跨日保留');
  assert.strictEqual(M.normalize({ energy: 3, energyDate: M.dateKey(T0), timeHigh: T0 }, T0 + DAY).energy, 10, '只有 3 点跨日补到 10');
  assert.strictEqual(M.staminaInfo({ energy: 2, energyDate: M.dateKey(T0), timeHigh: T0 }, T0 + DAY).cur, 10);
  var stI = M.staminaInfo({ energy: 30, energyDate: M.dateKey(T0), timeHigh: T0 }, T0);
  assert.strictEqual(stI.full, true); assert.strictEqual(stI.storeMax, 30);

  // 广告补体力：+5、每日 3 次、满 30 拒绝、回拨拒绝
  var pa = M.normalize({ energy: 0, energyDate: M.dateKey(T0), timeHigh: T0 }, T0);
  var ai = M.staminaAdInfo(pa, T0);
  assert.deepStrictEqual([ai.add, ai.max, ai.remaining, ai.canClaim], [5, 3, 3, true]);
  assert.strictEqual(M.claimStaminaAd(pa, T0).energy, 5, '同日 0 点体力看广告 +5');
  assert.strictEqual(M.claimStaminaAd(pa, T0 + 1000).energy, 10);
  assert.strictEqual(M.claimStaminaAd(pa, T0 + 2000).energy, 15);
  assert.strictEqual(M.claimStaminaAd(pa, T0 + 3000).error, 'ad_limit', '每日最多 3 次');
  assert.strictEqual(M.staminaAdInfo(pa, T0 + DAY).remaining, 3, '跨日广告次数重置');
  var pf = M.normalize({ energy: 29, energyDate: M.dateKey(T0), timeHigh: T0 }, T0);
  assert.strictEqual(M.claimStaminaAd(pf, T0).add, 1, '29 点时只补到 30 不加超');
  assert.strictEqual(pf.energy, 30);
  assert.strictEqual(M.claimStaminaAd(pf, T0 + 1000).error, 'stamina_full', '满 30 拒绝看广告补体力');
  var pr = M.normalize({ energy: 5, energyDate: M.dateKey(T0), timeHigh: T0 + HOUR }, T0);
  assert.strictEqual(M.claimStaminaAd(pr, T0).error, 'time_rollback');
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

test('军衔：大将军段位正常升星，165 星全 20 将可用，179 星硬顶取消（180+ 显示 ★N）', function () {
  var p = fresh();
  p.stars = C.RANKS[C.RANKS.length - 1].minStars;
  assert.strictEqual(M.rankOf(p).name, '大将军');
  p = M.normalize(p, T0);
  assert.strictEqual(U.HERO_ORDER.length, 20);
  U.HERO_ORDER.forEach(function (id) {
    assert.strictEqual(p.heroUnlocked[id], true, id + ' 165 星图鉴应已点亮');
    assert.strictEqual(M.canUseHero(p, id), true, id + ' 165 星实战资格应已达成');
  });
  assert.strictEqual(M.rankOf({ stars: 179 }).label, '大将军 5-3');
  assert.strictEqual(M.rankOf({ stars: 179 }).topped, false);
  assert.strictEqual(M.rankOf({ stars: 180 }).label, '大将军 · ★180');
  assert.strictEqual(M.rankOf({ stars: 180 }).topped, true);
  assert.strictEqual(M.rankOf({ stars: 205 }).label, '大将军 · ★205');
  var p205 = M.normalize({ stars: 205 }, T0);
  assert.strictEqual(p205.stars, 205, 'stars 不被截回 179');
});

test('段位解锁：技能/武将/兵种/地图按星数解锁，结算点亮图鉴配武器但不自动改字池（D3）', function () {
  var p = fresh();
  assert.strictEqual(M.unlockedHero('zhangliao', 89), false, '89 星还没到张辽');
  assert.strictEqual(M.unlockedHero('zhangliao', 90), true, '都尉 90 星解锁张辽');
  assert.strictEqual(M.unlockedSkill('gongsufu', 59), false, '千户 60 星前攻速符不在池里');
  assert.strictEqual(M.unlockedSkill('gongsufu', 60), true);
  assert.strictEqual(M.unlockedTroop('nu', 119), false);
  assert.strictEqual(M.unlockedTroop('nu', 120), true, '总兵 120 星解锁弩兵');
  assert.strictEqual(M.unlockedMap('jiange', 149), false);
  assert.strictEqual(M.unlockedMap('jiange', 150), true, '将军 150 星解锁剑阁');
  assert.strictEqual(M.unlockAt('heroes', 'lvbu'), 165);
  assert.strictEqual(M.unlockAt('troops', 'dao'), 0);
  assert.strictEqual(M.unlockAt('skills', 'gongsufu'), 60);
  assert.strictEqual(M.unlockAt('maps', 'julu'), 0);
  // 59 → 60 星获胜：解锁马谡 + 攻速符 + 定军山，进候补不自动入池
  var p2 = fresh();
  p2.stars = 59;
  var r = M.settleMatch(p2, summary({ matchId: 'unlock-60', win: true }), T0);
  assert.deepStrictEqual(r.unlocks.heroes, ['masu']);
  assert.deepStrictEqual(r.unlocks.skills, ['gongsufu']);
  assert.deepStrictEqual(r.unlocks.troops, []);
  assert.deepStrictEqual(r.unlocks.maps, ['dingjunshan']);
  assert.strictEqual(p2.heroUnlocked.masu, true);
  assert.ok(p2.equipped.masu && M.canUseHero(p2, 'masu'));
  assert.strictEqual(p2.roster.heroes.indexOf('masu'), -1, 'D3：新解锁武将不自动塞进玩家字池');
  // 74 → 75 星：吕蒙解锁、配图鉴武器，但 74 星池已满 15，绝不挤掉池内成员
  var p3 = M.normalize({ stars: 74 }, T0);
  assert.strictEqual(p3.roster.heroes.length, 15);
  var poolBefore = p3.roster.heroes.slice();
  var r3 = M.settleMatch(p3, summary({ matchId: 'unlock-75', win: true }), T0);
  assert.deepStrictEqual(r3.unlocks.heroes, ['lvmeng']);
  assert.strictEqual(p3.heroUnlocked.lvmeng, true);
  assert.ok(p3.equipped.lvmeng, '新解锁武将自动配武器');
  assert.deepStrictEqual(p3.roster.heroes, poolBefore, '75 星后原字池原样保留');
  assert.strictEqual(p3.roster.heroes.indexOf('lvmeng'), -1);
  // 89 → 90 星：张辽同理只进候补
  var p4 = M.normalize({ stars: 89 }, T0);
  var r4 = M.settleMatch(p4, summary({ matchId: 'unlock-90', win: true }), T0);
  assert.deepStrictEqual(r4.unlocks.heroes, ['zhangliao']);
  assert.strictEqual(p4.roster.heroes.length, 15);
  assert.strictEqual(p4.roster.heroes.indexOf('zhangliao'), -1, '张辽需玩家在阵容页自主加入/替换');
});

test('阵容：兵种恒 4、武将字池 12~15 人自主增减与替换（D2/D3）', function () {
  var p = fresh();
  assert.strictEqual(M.setRosterTroops(p, ['dao', 'gong', 'qiang']).error, 'bad_count', '必须正好 4 种');
  assert.strictEqual(M.setRosterTroops(p, ['dao', 'gong', 'qiang', 'nu']).error, 'locked_troop', '未解锁兵种不能上阵');
  assert.ok(M.setRosterTroops(p, ['dao', 'gong', 'qiang', 'chui']).ok);
  assert.deepStrictEqual(p.roster.troops, ['dao', 'gong', 'qiang', 'chui']);
  assert.ok(M.setRosterTroops(p, ['chui', 'qiang', 'gong', 'dao']).ok, '顺序可换');
  // 武将池：碎片兑换获得实战资格（heroShardUnlock），不靠 heroUnlocked 放行
  var p2 = fresh();
  p2.heroUnlocked.zhangliao = true;
  assert.strictEqual(M.rosterAddHero(p2, 'zhangliao').error, 'locked_hero', 'D2：只改图鉴 heroUnlocked 不能获得实战资格');
  p2.heroShardUnlock.zhangliao = true;
  assert.strictEqual(M.canUseHero(p2, 'zhangliao'), true);
  assert.ok(M.rosterAddHero(p2, 'zhangliao').ok, '未满 15 且有实战资格可直接加入');
  assert.strictEqual(p2.roster.heroes.length, 13);
  assert.strictEqual(M.rosterAddHero(p2, 'zhangliao').already, true, '已在池不重复加');
  assert.strictEqual(M.rosterAddHero(p2, 'lvbu').error, 'locked_hero', '未解锁不能入池');
  // 撤出到候补：13→12 成功，12→11 拒绝 min_pool
  var rem = M.rosterRemoveHero(p2, 'zhangliao');
  assert.strictEqual(rem.ok, true);
  assert.strictEqual(p2.roster.heroes.length, 12);
  assert.strictEqual(M.rosterRemoveHero(p2, 'zhangliao').error, 'not_in_pool');
  assert.strictEqual(M.rosterRemoveHero(p2, 'zhangbao').error, 'min_pool', '字池最低 12 人，不能再撤');
  assert.strictEqual(p2.roster.heroes.length, 12);
  // 满 15：拒绝直接加入，支持原位替换
  var p3 = M.normalize({ stars: 165 }, T0);
  assert.strictEqual(p3.roster.heroes.length, 15, '高段位默认池 = 前 15 名已解锁武将');
  assert.strictEqual(M.rosterAddHero(p3, 'mazhong').error, 'pool_full', '满 15 拒绝直接加入');
  var oldIdx = p3.roster.heroes.indexOf('zhangbao');
  assert.ok(M.rosterReplaceHero(p3, 'zhangbao', 'mazhong').ok, '替换允许');
  assert.strictEqual(p3.roster.heroes.indexOf('mazhong'), oldIdx, '原位替换且人数不变');
  assert.strictEqual(M.rosterReplaceHero(p3, 'zhangfei', 'mazhong').error, 'already_in_pool', '不能换进已在池的');
  assert.strictEqual(M.rosterReplaceHero(p3, 'mazhong', 'zhangbao').ok, true, '可再换回原将');
  assert.strictEqual(M.rosterReplaceHero(p3, 'liubei', 'zhanghe').error, 'already_in_pool');
  assert.strictEqual(M.rosterReplaceHero(p3, 'mazhong', 'lvmeng').error, 'not_in_pool');
  // 推荐池恢复
  assert.ok(M.applyRecommendedRoster(p3).ok);
  assert.strictEqual(p3.roster.heroes.length, 15);
  // 存档归一化：池不足 12 自动补足；坏的兵种/未解锁项被清洗
  var raw = { v: 5, stars: 30, roster: { troops: ['dao', 'gong'], heroes: ['liubei', 'guanyu'] } };
  var q = M.normalize(raw, T0);
  assert.strictEqual(q.roster.troops.length, 4, '兵种不足 4 回默认');
  assert.strictEqual(q.roster.heroes.length >= 12, true, '池下限 12，坏存档自动补足');
  assert.strictEqual(q.roster.heroes.indexOf('lvbu'), -1, '未解锁的不会混进池');
  // D2 老档：heroUnlocked 保留为图鉴荣誉，但 90 星不能因此获得 165 星吕布的实战资格
  var old = { v: 4, stars: 90, heroUnlocked: { lvbu: true, zhanghe: true, dianwei: true, mazhong: true } };
  var q2 = M.normalize(old, T0);
  assert.strictEqual(q2.heroUnlocked.lvbu, true, '老档图鉴荣誉保留');
  assert.strictEqual(M.canUseHero(q2, 'lvbu'), false, '90 星吕布星数未达且无碎片兑换标记，实战不可用');
  assert.strictEqual(M.canUseHero(q2, 'mazhong'), false, '马忠 90 星未达 120 且未走碎片兑换');
  assert.strictEqual(q2.roster.heroes.length, 15, '90 星可用将足够，池为 15 人');
  assert.ok(q2.roster.heroes.indexOf('lvbu') < 0 && q2.roster.heroes.indexOf('mazhong') < 0);
});

test('图鉴解锁：召唤已解锁武将不改变解锁数；结算解锁走段位表（不再召唤即解锁）', function () {
  var p = fresh();
  assert.strictEqual(Object.keys(p.heroUnlocked).length, 12, '新档默认解锁基础 12 将');
  var weaponCount = Object.keys(p.weapons).length;
  var equippedCount = Object.keys(p.equipped).length;
  M.settleMatch(p, summary({ matchId: 'newhero-1', heroes: ['liubei', 'guanyu', 'masu'] }), T0);
  assert.strictEqual(Object.keys(p.heroUnlocked).length, 12, '召唤未达星武将不再绕过段位点亮图鉴');
  assert.strictEqual(Object.keys(p.weapons).length, weaponCount, '结算不再直接送整把武器');
  assert.strictEqual(Object.keys(p.equipped).length, equippedCount, '已解锁武将数量不变');
  // 段位解锁的新武将当场配图鉴武器（与 refreshStarUnlocks 一致）
  var p2 = fresh();
  p2.stars = 29;
  var r = M.settleMatch(p2, summary({ matchId: 'newhero-30', win: true, heroes: [] }), T0);
  assert.strictEqual(r.unlocks.heroes[0], 'zhanghe', '什长 30 星解锁张郃');
  assert.ok(p2.equipped.zhanghe, '张郃自动配梨花枪');
});

test('每局结束最多持有 1 次补给机会（D5）：未用机会结转不叠加；胜 +10 刀币，负 +0', function () {
  var p = fresh();
  var r = M.settleMatch(p, summary({ matchId: 'd1', win: true, wave: 9 }), T0);
  assert.strictEqual(r.coins, 10, '赢一局固定 +10 刀币，没有波次币/首将币');
  assert.strictEqual(r.stars, 1);
  assert.strictEqual(r.draws, 1);
  assert.strictEqual(r.skillReward, 1);
  assert.strictEqual(r.skillCarryOver, false);
  assert.deepStrictEqual(p.skillReward, { open: true, mode: '' }, '结算后出现补给机会');
  // 已有候选仓时也结转不覆盖
  M.openSkillShop(p, T0);
  var shopIds = p.skillShopOffer.ids.slice(), before = p.coins;
  var r2 = M.settleMatch(p, summary({ matchId: 'd2', win: false, wave: 20 }), T0 + 1000);
  assert.strictEqual(r2.coins, 0, '输一局 +0 刀币');
  assert.strictEqual(r2.stars, 0);
  assert.strictEqual(r2.draws, 0, '上局机会未用，本局不再叠加发第二次机会');
  assert.strictEqual(r2.skillReward, 0);
  assert.strictEqual(r2.skillCarryOver, true);
  assert.deepStrictEqual(p.skillShopOffer.ids, shopIds, '结转时保留原商店候选不洗');
  assert.strictEqual(p.coins, before);
  var i;
  for (i = 0; i < 5; i++) {
    var rc = M.settleMatch(p, summary({ matchId: 'cap-' + i, win: false }), T0 + 2000 + i * 1000);
    assert.strictEqual(rc.draws, 0);
    assert.strictEqual(rc.skillCarryOver, true);
    assert.strictEqual(p.skillReward.open, true);
    assert.strictEqual(p.skillReward.mode, 'shop', '结转时保留已展开商店对应的 mode 标记');
  }
  // 另一份新档首局就输：也发 1 次机会
  var pLoss = fresh();
  var rl = M.settleMatch(pLoss, summary({ matchId: 'loss-1', win: false, wave: 3 }), T0);
  assert.strictEqual(rl.draws, 1);
  assert.strictEqual(pLoss.skillReward.open, true);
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
  assert.strictEqual(Object.keys(q.weapons).length, 12);
  assert.notStrictEqual(q.weapons, p.weapons);
});

// ---------- 技能获取（2026-12-29 新版：每局结束二选一） ----------
test('新版技能获取：抽奖 = 随机 8 候选抽 1 张入结果仓，只能确认抽中的那张（D5 不自动装槽）', function () {
  var p = fresh();
  assert.strictEqual(M.startDrawSkill(p, T0).error, 'no_reward', '没有局后奖励不能抽');
  assert.strictEqual(M.openSkillShop(p, T0).error, 'no_reward', '没有局后奖励不能开商店');
  M.settleMatch(p, summary({ matchId: 'sk1', win: true }), T0);
  var st = M.skillState(p, T0);
  assert.strictEqual(st.reward.open, true);
  assert.deepStrictEqual(st.slots, { active: 2, passive: 3 }, '2 主动 + 3 被动');
  assert.strictEqual(M.canStartDraw(p, T0).ok, true);
  var r = M.startDrawSkill(p, T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.offer.mode, 'draw');
  assert.strictEqual(r.offer.ids.length, 8, '0 星初始 14 技能 ≥ 8，抽奖出 8 候选');
  assert.strictEqual(new Set(r.offer.ids).size, 8, '8 候选不能重复');
  assert.strictEqual(r.offer.pick >= 0 && r.offer.pick < 8, true, '有抽中下标');
  assert.strictEqual(p.skillDrawResult.ids.length, 8, '抽中结果写进 skillDrawResult 仓');
  assert.strictEqual(p.skillShopOffer, null);
  assert.deepStrictEqual(p.skills, { active: [null, null], passive: [null, null, null] }, '抽中未确认前不装槽');
  assert.strictEqual(p.skillReward.open, true, '抽中未确认前机会仍保留');
  assert.strictEqual(M.startDrawSkill(p, T0).error, 'draw_pending', '结果没确认不能重抽（防洗结果）');
  assert.strictEqual(M.canStartDraw(p, T0).error, 'draw_pending');
  var id0 = r.offer.ids[r.offer.pick], info = M.skillInfo(id0);
  assert.ok(info && info.name && info.desc && info.price > 0);
  var type = info.type;
  var wrong = M.chooseSkill(p, (r.offer.pick + 1) % 8, null, T0, { source: 'draw' });
  assert.strictEqual(wrong.error, 'not_picked', '8 候选里只能领抽中的那一张');
  assert.strictEqual(p.skillReward.open, true);
  // 双仓共存：已有抽中结果仍可展开商店候选，互不清洗；一次成交清两仓
  var sh = M.openSkillShop(p, T0);
  assert.strictEqual(sh.ok, true);
  assert.ok(p.skillShopOffer && p.skillDrawResult, '商店仓与抽中结果仓并存');
  var pick = M.chooseSkill(p, r.offer.pick, null, T0, { source: 'draw' });
  assert.strictEqual(pick.ok, true);
  assert.strictEqual(pick.action, 'equipped');
  assert.strictEqual(pick.paid, 0, '转盘抽中确认不再扣刀币');
  assert.strictEqual(p.skills[type][0].id, id0);
  assert.strictEqual(p.skills[type][0].level, 1);
  assert.ok(p.skillBag.indexOf(id0) >= 0, '装槽技能进今日背包');
  assert.strictEqual(p.skillDrawResult, null);
  assert.strictEqual(p.skillShopOffer, null, '成交后商店候选也一并清空');
  assert.strictEqual(p.skillOffer, null);
  assert.deepStrictEqual(p.skillReward, { open: false, mode: '' }, '成交后机会关闭');
  assert.strictEqual(M.startDrawSkill(p, T0).error, 'no_reward');
  assert.strictEqual(M.openSkillShop(p, T0).error, 'no_reward');
  // 再打一局重新发 1 次机会（输局未持有机会时也发）
  M.settleMatch(p, summary({ matchId: 'sk2', win: false }), T0 + 1000);
  assert.strictEqual(p.skillReward.open, true);
  assert.strictEqual(p.skillReward.mode, '');
});

test('新版技能获取：已装配技能不再进候选池（不重复获得）；段位未到不进池', function () {
  var p = fresh();
  p.skills.active = [{ id: 'gongsufu', level: 1 }, { id: 'shenbingfu', level: 1 }];
  p.skills.passive = [{ id: 'luoyangchan', level: 1 }, null, null];
  M.settleMatch(p, summary({ matchId: 'pool1', win: true }), T0);
  p.coins = 100;
  var r = M.openSkillShop(p, T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.offer.ids.indexOf('gongsufu'), -1, '已装配主动不进商店候选');
  assert.strictEqual(r.offer.ids.indexOf('shenbingfu'), -1);
  assert.strictEqual(r.offer.ids.indexOf('luoyangchan'), -1, '已装配被动不进商店候选');
  assert.strictEqual(M.chooseSkill(p, 0, null, T0).ok, true);
  var p2 = fresh();
  p2.stars = 59;
  M.settleMatch(p2, summary({ matchId: 'pool2', win: true }), T0);
  var r2 = M.openSkillShop(p2, T0);
  assert.strictEqual(r2.offer.ids.indexOf('gongsufu'), -1, '59 星攻速符未解锁不进池');
  var p3 = fresh();
  p3.stars = 60;
  M.settleMatch(p3, summary({ matchId: 'pool3', win: true }), T0);
  var r3 = M.openSkillShop(p3, T0);
  assert.strictEqual(r3.ok, true, '60 星攻速符已解锁，商店照常开');
});

test('新版技能获取：商店 3 候选分仓、花刀币买 1 个、广告免费、取消购买保留机会、取消不替换耗机会（D5）', function () {
  var p = fresh();
  M.settleMatch(p, summary({ matchId: 'shop1', win: true }), T0);
  p.coins = 100;
  var r = M.openSkillShop(p, T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.offer.mode, 'shop');
  assert.strictEqual(r.offer.ids.length, 3);
  assert.strictEqual(new Set(r.offer.ids).size, 3, '3 个候选不能重复');
  assert.strictEqual(r.offer.prices.length, 3);
  assert.ok(p.skillShopOffer && !p.skillDrawResult);
  // 双仓共存：商店已展开也可去抽奖，只写抽中结果仓；resetSkillOffer 只清抽中仓
  var dr = M.startDrawSkill(p, T0);
  assert.strictEqual(dr.ok, true, 'D5：商店候选与抽奖可切换并存，不报 offer_pending');
  assert.ok(p.skillShopOffer && p.skillDrawResult);
  assert.deepStrictEqual(M.openSkillShop(p, T0).already, true, '已有商店候选重复打开直接复用不重洗');
  assert.strictEqual(M.resetSkillOffer(p, T0).ok, true, 'resetSkillOffer 只清抽中结果仓');
  assert.strictEqual(p.skillDrawResult, null);
  assert.ok(p.skillShopOffer, '商店候选保留');
  assert.strictEqual(p.skillReward.open, true, '机会保留');
  assert.strictEqual(M.resetSkillOffer(p, T0).error, 'no_offer', '没有抽中仓时 resetSkillOffer 返回 no_offer');
  var buyIdx = r.offer.adFree === 0 ? 1 : 0;
  var price = r.offer.prices[buyIdx], id0 = r.offer.ids[buyIdx];
  var pick = M.chooseSkill(p, buyIdx, null, T0, { source: 'shop' });
  assert.strictEqual(pick.ok, true);
  assert.strictEqual(p.coins, 100 - price, '按该候选标价扣刀币');
  assert.strictEqual(pick.paid, price);
  assert.strictEqual(pick.id, id0);
  assert.strictEqual(p.skills[pick.type][pick.slot].level, 1, '买到手固定 1 级');
  assert.strictEqual(p.skillReward.open, false);
  assert.strictEqual(p.skillShopOffer, null);
  // 广告免费：没看广告（无 freeByAd 凭证、未标记 adFreePaid）不能白拿
  var p2 = fresh();
  M.settleMatch(p2, summary({ matchId: 'shop2', win: true }), T0);
  p2.coins = 0;
  var r2 = M.openSkillShop(p2, T0);
  assert.strictEqual(r2.ok, true);
  p2.skillShopOffer.adFree = 1;
  p2.skillShopOffer.adFreePaid = false;
  var rr = M.chooseSkill(p2, 1, null, T0, { source: 'shop' });
  assert.strictEqual(rr.error, 'coins', '没看广告又没钱，不能白拿');
  assert.strictEqual(p2.skillReward.open, true);
  assert.strictEqual(M.markAdFreePaid(p2, 1).ok, true);
  var freePick = M.chooseSkill(p2, 1, null, T0, { source: 'shop' });
  assert.strictEqual(freePick.ok, true);
  assert.strictEqual(freePick.freeByAd, true);
  assert.strictEqual(freePick.paid, 0);
  assert.strictEqual(p2.coins, 0);
  // game.js 主流程使用的一次性 freeByAd 凭证（满槽取消后不提前核销 adFreePaid）
  var p2b = fresh();
  M.settleMatch(p2b, summary({ matchId: 'shop2b', win: true }), T0);
  p2b.coins = 0;
  M.openSkillShop(p2b, T0);
  p2b.skillShopOffer.adFree = 2;
  var freeB = M.chooseSkill(p2b, 2, null, T0, { source: 'shop', freeByAd: true });
  assert.strictEqual(freeB.ok && freeB.freeByAd && freeB.paid === 0 && p2b.coins === 0, true);
  // 「取消购买 / 退出界面」保留机会与双仓（不走 skipSkillOffer）
  var pCancel = fresh();
  M.settleMatch(pCancel, summary({ matchId: 'shopCancel', win: true }), T0);
  pCancel.coins = 88;
  M.openSkillShop(pCancel, T0);
  var shopIdsCancel = pCancel.skillShopOffer.ids.slice();
  M.skillState(pCancel, T0);
  var reNorm = M.normalize(JSON.parse(JSON.stringify(pCancel)), T0);
  assert.strictEqual(reNorm.skillReward.open, true, '退出商店再读档机会仍在');
  assert.deepStrictEqual(reNorm.skillShopOffer.ids, shopIdsCancel, '商店候选不因退出而重洗');
  assert.strictEqual(reNorm.coins, 88, '取消购买不扣刀币');
  // 「取消不替换」才消耗本次机会并清双仓
  var p3 = fresh();
  M.settleMatch(p3, summary({ matchId: 'shop3', win: true }), T0);
  M.openSkillShop(p3, T0);
  var coins3 = p3.coins;
  assert.strictEqual(M.skipSkillOffer(p3, T0).ok, true);
  assert.strictEqual(p3.skillReward.open, false, '取消不替换 = 消耗本次机会');
  assert.strictEqual(p3.skillShopOffer, null);
  assert.strictEqual(p3.coins, coins3, '取消不替换不扣刀币');
  assert.strictEqual(M.startDrawSkill(p3, T0).error, 'no_reward', '消耗后本次没有奖励可再抽');
  assert.strictEqual(M.skipSkillOffer(p3, T0).error, 'no_offer');
  var p5 = fresh();
  M.settleMatch(p5, summary({ matchId: 'shop5', win: true }), T0);
  M.startDrawSkill(p5, T0);
  assert.strictEqual(M.skipSkillOffer(p5, T0).ok, true, '抽奖结果也可取消不替换');
  assert.strictEqual(p5.skillDrawResult, null);
  assert.strictEqual(p5.skillReward.open, false);
});

test('新版技能：满槽选槽替换、同名不升级（恒 1 级进背包）、背包对调卸下保留下标、约战 Lv.1', function () {
  var p = fresh();
  p.skills.active = [{ id: 'gongsufu', level: 1 }, { id: 'shenbingfu', level: 1 }];
  p.skills.passive = [{ id: 'nongmin', level: 1 }, null, null];
  p.skillReward = { open: true, mode: 'shop' };
  p.skillShopOffer = { ids: ['maobi', 'baozi', 'dilei'], mode: 'shop', source: 'shop', prices: [30, 30, 30], adFree: -1, adFreePaid: false };
  p.coins = 100;
  var r = M.chooseSkill(p, 0, null, T0, { source: 'shop' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'slots_full');
  assert.strictEqual(r.need, 'active');
  assert.strictEqual(p.coins, 100, '满槽未选槽前不扣钱');
  assert.ok(p.skillShopOffer && p.skillReward.open, '满槽没选槽时候选与机会保留');
  assert.strictEqual(M.chooseSkill(p, 0, 5, T0, { source: 'shop' }).error, 'bad_slot');
  assert.strictEqual(p.coins, 100);
  r = M.chooseSkill(p, 0, 0, T0, { source: 'shop' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.action, 'replaced');
  assert.deepStrictEqual(p.skills.active[0], { id: 'maobi', level: 1 });
  assert.strictEqual(r.replaced, 'gongsufu');
  assert.strictEqual(p.coins, 70, '替换成功才扣钱');
  assert.ok(p.skillBag.indexOf('maobi') >= 0, '新技能进背包');
  assert.ok(p.skillBag.indexOf('gongsufu') >= 0, '换下的旧技能仍在背包不丢');
  assert.strictEqual(p.skillShopOffer, null);
  // 同名不再升级：返回 already_owned，等级恒 1
  p.skillReward = { open: true, mode: 'shop' };
  p.skillShopOffer = { ids: ['nongmin', 'yuni', 'yunshi'], mode: 'shop', source: 'shop', prices: [30, 30, 25], adFree: -1, adFreePaid: false };
  p.coins = 100;
  r = M.chooseSkill(p, 0, null, T0, { source: 'shop' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'already_owned');
  assert.strictEqual(p.skills.passive[0].level, 1, '同名技能等级不被提升');
  assert.strictEqual(p.coins, 100, '拒绝重复购买不扣钱');
  assert.strictEqual(p.skillReward.open, true);
  assert.strictEqual(M.skillInfo('nongmin', 3).level, 1);
  assert.strictEqual(M.skillInfo('nongmin', 3).maxLevel, 1);
  // 背包装槽 / 对调 / 卸下：按下标保留空位，不向前压缩
  var pb = fresh();
  pb.skillBag = ['nongmin', 'yuni', 'yunshi'];
  assert.strictEqual(M.equipBagSkill(pb, 'yuni', 'active', 0, T0).error, 'wrong_slot_type');
  assert.strictEqual(M.equipBagSkill(pb, 'nongmin', 'passive', 0, T0).ok, true);
  assert.strictEqual(M.equipBagSkill(pb, 'yuni', 'passive', 2, T0).ok, true);
  assert.strictEqual(M.equipBagSkill(pb, 'yunshi', 'passive', 1, T0).ok, true);
  assert.deepStrictEqual(pb.skills.passive.map(function (x) { return x && x.id; }), ['nongmin', 'yunshi', 'yuni']);
  var sw = M.equipBagSkill(pb, 'yuni', 'passive', 0, T0);
  assert.strictEqual(sw.ok && sw.action === 'swapped' && sw.fromSlot === 2, true);
  assert.deepStrictEqual(pb.skills.passive.map(function (x) { return x && x.id; }), ['yuni', 'yunshi', 'nongmin']);
  assert.strictEqual(M.unequipSlot(pb, 'passive', 1, T0).ok, true);
  assert.deepStrictEqual(pb.skills.passive.map(function (x) { return x && x.id; }), ['yuni', null, 'nongmin'], '卸下中间槽留空位不前移');
  var q = M.normalize(JSON.parse(JSON.stringify(pb)), T0);
  assert.deepStrictEqual(q.skills, pb.skills, '持久化归一化仍保留空槽下标与 1 级');
  // 约战码技能往返（恒 1 级）
  p.skills.active = [{ id: 'gongsufu', level: 2 }, null];
  p.skills.passive = [{ id: 'nongmin', level: 3 }, null, { id: 'luoyangchan', level: 1 }];
  var d = M.parseDuelPayload(M.makeDuelPayload(p, 'julu', 9));
  assert.deepStrictEqual(d.skills, { active: [{ id: 'gongsufu', level: 1 }, null], passive: [{ id: 'nongmin', level: 1 }, null, { id: 'luoyangchan', level: 1 }] });
});

test('新版技能获取：相同档案同序号结果相同，下一轮换一组', function () {
  var a = fresh(), b = fresh();
  M.settleMatch(a, summary({ matchId: 'det', win: true }), T0);
  M.settleMatch(b, summary({ matchId: 'det', win: true }), T0);
  var ra = M.openSkillShop(a, T0), rb = M.openSkillShop(b, T0);
  assert.deepStrictEqual(ra.offer.ids, rb.offer.ids, '相同档案同一序号结果相同');
  assert.deepStrictEqual(ra.offer.prices, rb.offer.prices);
  assert.strictEqual(ra.offer.adFree, rb.offer.adFree);
  M.skipSkillOffer(a, T0); M.skipSkillOffer(b, T0);
  M.settleMatch(a, summary({ matchId: 'det2', win: true }), T0 + 1000);
  M.settleMatch(b, summary({ matchId: 'det2', win: true }), T0 + 1000);
  var ra2 = M.openSkillShop(a, T0 + 1000), rb2 = M.openSkillShop(b, T0 + 1000);
  assert.deepStrictEqual(ra2.offer.ids, rb2.offer.ids);
  assert.notDeepStrictEqual(ra2.offer.ids, ra.offer.ids, '下一轮应当换一组');
});

test('道具仅当天有效：同一天保留槽位/背包/双仓并归一 Lv.1，跨天 0 点全清，时间回拨不重置', function () {
  var p = fresh();
  p.skills.active = [{ id: 'gongsufu', level: 2 }, null];
  p.skills.passive = [{ id: 'nongmin', level: 3 }, null, null];
  p.skillBag = ['maobi'];
  p.skillReward = { open: true, mode: '' };
  M.openSkillShop(p, T0);
  M.startDrawSkill(p, T0);
  var shopSnap = p.skillShopOffer.ids.slice(), drawSnap = p.skillDrawResult.ids.slice();
  // 同一天保留技能（等级归一为 1）、背包、机会与双仓
  var same = M.normalize(p, T0 + 3 * HOUR);
  assert.deepStrictEqual(same.skills, { active: [{ id: 'gongsufu', level: 1 }, null], passive: [{ id: 'nongmin', level: 1 }, null, null] });
  assert.ok(same.skillBag.indexOf('maobi') >= 0 && same.skillBag.indexOf('gongsufu') >= 0);
  assert.strictEqual(same.skillsDay, M.dateKey(T0));
  assert.strictEqual(same.skillReward.open, true);
  assert.deepStrictEqual(same.skillShopOffer.ids, shopSnap);
  assert.deepStrictEqual(same.skillDrawResult.ids, drawSnap);
  // 跨天后清空槽位、背包、未用机会和双仓，记录新日期
  var next = M.normalize(same, T0 + DAY);
  assert.deepStrictEqual(next.skills, { active: [null, null], passive: [null, null, null] });
  assert.deepStrictEqual(next.skillBag, []);
  assert.strictEqual(next.skillsDay, M.dateKey(T0 + DAY));
  assert.strictEqual(next.skillReward.open, false);
  assert.strictEqual(next.skillShopOffer, null);
  assert.strictEqual(next.skillDrawResult, null);
  assert.strictEqual(next.skillOffer, null);
  // 时间回拨不重置（与体力同规则），等级仍归一 1 级
  var back = M.normalize(p, T0 - HOUR);
  assert.deepStrictEqual(back.skills, same.skills);
  assert.strictEqual(back.skillsDay, M.dateKey(T0));
  assert.strictEqual(back.skillReward.open, true);
  // 旧存档没有 skillsDay：把现有技能归一后保留到今天，之后跨天才清
  var legacy = M.normalize({ skills: { active: [{ id: 'gongsufu', level: 3 }, null], passive: [null, null, null] } }, T0);
  assert.deepStrictEqual(legacy.skills.active, [{ id: 'gongsufu', level: 1 }, null]);
  assert.strictEqual(legacy.skillsDay, M.dateKey(T0));
  // 在线跨天：ensureSkillsDay 立即清空背包与双仓，跨天后的新结算重新发机会但不继承昨天技能
  var q = fresh();
  q.skills.active[0] = { id: 'gongsufu', level: 1 };
  q.skillBag = ['gongsufu'];
  q.skillReward = { open: true, mode: '' };
  M.openSkillShop(q, T0);
  q.timeHigh = T0;
  assert.strictEqual(M.ensureSkillsDay(q, T0 + DAY), true);
  assert.deepStrictEqual(q.skills, { active: [null, null], passive: [null, null, null] });
  assert.deepStrictEqual(q.skillBag, []);
  assert.strictEqual(q.skillShopOffer, null);
  assert.strictEqual(q.skillReward.open, false);
  assert.strictEqual(M.ensureSkillsDay(q, T0 + DAY), false);
  M.settleMatch(q, summary({ matchId: 'newday', win: true }), T0 + DAY + 1000);
  assert.strictEqual(q.skillReward.open, true);
  assert.deepStrictEqual(q.skills, { active: [null, null], passive: [null, null, null] });
});

// ---------- 好友约战码（d2 新格式 + d1 兼容） ----------
test('约战码：d2 编码/解析往返一致（技能 Lv.1 + 4 兵种 + 12~15 将），兼容 d1，坏码一律拒绝', function () {
  var p = fresh();
  p.stars = 31;
  p.skills.active = [{ id: 'gongsufu', level: 2 }, null];
  p.skills.passive = [{ id: 'nongmin', level: 3 }, { id: 'luoyangchan', level: 1 }, null];
  var payload = M.makeDuelPayload(p, 'xiangyang', 12345);
  assert.ok(/^d2\|/.test(payload) && payload.split('|').length === 9, '新约战码为 d2 共 9 段');
  var d = M.parseDuelPayload(payload);
  assert.ok(d && d.v === 2);
  assert.strictEqual(d.uid, p.uid);
  assert.strictEqual(d.stars, 31);
  assert.strictEqual(d.mapId, 'xiangyang');
  assert.strictEqual(d.seed, 12345);
  assert.deepStrictEqual(d.skills, { active: [{ id: 'gongsufu', level: 1 }, null], passive: [{ id: 'nongmin', level: 1 }, { id: 'luoyangchan', level: 1 }, null] });
  assert.deepStrictEqual(d.roster.troops, p.roster.troops);
  assert.deepStrictEqual(d.roster.heroes, p.roster.heroes);
  // 槽位留空时也要保留位置（不能把后面的技能往前挤）
  p.skills.active = [null, { id: 'shenbingfu', level: 1 }];
  p.skills.passive = [null, { id: 'nongmin', level: 2 }, { id: 'yunshi', level: 1 }];
  var d2 = M.parseDuelPayload(M.makeDuelPayload(p, 'julu', 9));
  assert.deepStrictEqual(d2.skills, { active: [null, { id: 'shenbingfu', level: 1 }], passive: [null, { id: 'nongmin', level: 1 }, { id: 'yunshi', level: 1 }] });
  // 旧 d1 七段码兼容：可解析，技能等级压为 1，roster 为 null
  var d1 = M.parseDuelPayload('d1|' + p.uid + '|31|xiangyang|12345|gongsufu.3,-|nongmin.2,-,-');
  assert.ok(d1 && d1.v === 1 && d1.roster === null);
  assert.deepStrictEqual(d1.skills.active, [{ id: 'gongsufu', level: 1 }, null]);
  // 坏码
  var partsBad = payload.split('|');
  partsBad[8] = 'zhaoyun,guanyu,zhangfei,liubei,machao,huangzhong,zhangyi,guanping,guanxing,zhangbao,huanggai'; // 只有 11 将
  var payloadBadHero = partsBad.join('|');
  ['', 'd1|x', payload.replace(/^d2/, 'd9'), payload.replace('xiangyang', 'nowhere'), payload + '|extra', 'd1|1|2|chibi|3|-|-', payloadBadHero].forEach(function (bad) {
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
  // 新档不受影响：仍 12 件武器分别装给 12 名基础武将
  var f = fresh();
  assert.strictEqual(Object.keys(f.equipped).length, 12);
  assert.deepStrictEqual(U.TROOP_WEAPON_CLASSES.dao, { dao: true, jian: true });
});

test('每日地图轮换：按星数解锁池内一天一张、相邻两天不重复、同一天内不变、0 点后更新', function () {
  var CFG = require('../minigame/src/config/index.js'), day = DAY, i, prev = null, seen = {}, id;
  assert.strictEqual(CFG.MAP_ORDER.length, 12, '应有 12 张可用地图（原版 2 + 新设计 10）');
  for (i = 0; i < 24; i++) {
    id = M.dailyMapId(T0 + i * day, null, 150);   // 150 星解锁全部 12 图
    assert.ok(CFG.MAPS[id], '未知地图 ' + id);
    if (prev !== null) assert.notStrictEqual(id, prev, '相邻两天地图不能重复');
    seen[id] = 1;
    prev = id;
  }
  assert.strictEqual(Object.keys(seen).length, 12, '150 星 12 天应轮遍全部 12 张地图');
  assert.strictEqual(M.dailyMapId(T0, null, 150), M.dailyMapId(T0 + 12 * day, null, 150), '12 天一轮');
  assert.strictEqual(M.dailyMapId(T0, null, 150), M.dailyMapId(T0 + 11 * HOUR, null, 150), '同一天不同时刻一致');
  // 0 星只解锁 julu/yunmeng，轮换只能在这 2 张之间
  var seen0 = {};
  for (i = 0; i < 8; i++) seen0[M.dailyMapId(T0 + i * day, null, 0)] = 1;
  assert.deepStrictEqual(Object.keys(seen0).sort(), ['julu', 'yunmeng'], '0 星只在已解锁的巨鹿/云梦间轮换');
  // 玩家档案缓存：同日缓存不变，跨天换一张且避开昨天
  var prof = M.normalize({ stars: 0 }, T0), m1 = M.dailyMapForProfile(prof, T0);
  assert.ok(m1 === 'julu' || m1 === 'yunmeng');
  assert.strictEqual(M.dailyMapForProfile(prof, T0 + 6 * HOUR), m1, '同日缓存不跳图');
  var m2 = M.dailyMapForProfile(prof, T0 + DAY);
  assert.notStrictEqual(m2, m1, '跨天避开昨天换另一张 0 星图');
  // 0 点边界：本地 23:59:59 与次日 00:00:01 必不同（不能按 UTC 跨天）
  var before = new Date(2026, 11, 27, 23, 59, 59).getTime(), after = new Date(2026, 11, 28, 0, 0, 1).getTime();
  assert.notStrictEqual(M.dailyMapId(before, null, 150), M.dailyMapId(after, null, 150), '过了本地 0 点应换图');
  assert.strictEqual(M.dailyMapId(before, null, 150), M.dailyMapId(new Date(2026, 11, 27, 0, 0, 1).getTime(), null, 150), '同一本地日期内不变');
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
  // 后台顺序下相邻两天依然不同，且按新顺序取模（传 150 星使三张图均已解锁）
  var cfg = { order: ['jiange', 'guandu', 'julu'] }, a = M.dailyMapId(T0, cfg, 150), b = M.dailyMapId(T0 + DAY, cfg, 150), c = M.dailyMapId(T0 + 2 * DAY, cfg, 150), a3 = M.dailyMapId(T0 + 3 * DAY, cfg, 150);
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

test('网页预览广告开关：默认 adReady=false，只有 #ad=1 才模拟看完激励视频', function () {
  var WP = require('../minigame/src/platform/web.js').WebPlatform;
  global.window = { location: { hash: '' }, localStorage: { getItem: function () { return null; }, setItem: function () {} } };
  try {
    assert.strictEqual(new WP().adReady, false, '默认不假发广告奖励');
    global.window.location.hash = '#map=julu&seed=5&ad=1&auto=1';
    assert.strictEqual(new WP().adReady, true, '加 #ad=1 时开启预览模拟广告');
    global.window.location.hash = '#ad=10';
    assert.strictEqual(new WP().adReady, false, '只认 ad=1');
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
