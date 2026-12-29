'use strict';
// 10,000 次局外事务守恒 / 幂等 fuzz（固定种子，可复现）。
// 每一步随机交错：结算、商店/抽奖双仓、选槽、背包、签到、体力、字池、碎片、跨天与回拨、后台门槛覆盖；
// 每步校验数值边界、槽位等级恒 1、背包/双仓一致性、normalize 幂等与时间回拨不触发跨天清理。
var assert = require('assert');
var M = require('../minigame/src/meta.js');
var A = require('../minigame/src/admin.js');
var C = require('../minigame/src/config/index.js');
var U = require('../minigame/src/config/units.js');
var S = require('../minigame/src/config/skills.js');

var SEED = 20261229;
var STEPS = 10000;
var T0 = new Date(2026, 11, 14, 12, 0, 0).getTime();
var DAY = 86400000;
var HOUR = 3600000;
var stat = {};
function bump(k) { stat[k] = (stat[k] || 0) + 1; }
function rngOf(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick(rnd, arr) { return arr[Math.floor(rnd() * arr.length)]; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function int(rnd, lo, hi) { return lo + Math.floor(rnd() * (hi - lo + 1)); }
function summary(p, rnd, id) {
  var hs = U.HERO_ORDER.slice(0, int(rnd, 0, 4)).map(function () { return pick(rnd, U.HERO_ORDER); });
  return { matchId: 'fuzz-' + id, win: rnd() < 0.55, wave: int(rnd, 1, 12), heroes: hs, troops: [] };
}
function invariants(raw, now, tag, act) {
  var p = M.normalize(raw, now);
  assert.ok(Number.isFinite(p.coins) && p.coins >= 0, 'coins ' + p.coins);
  assert.ok(Number.isFinite(p.heroShard) && p.heroShard >= 0, 'heroShard ' + p.heroShard);
  assert.ok(Number.isFinite(p.energy) && p.energy >= 0 && p.energy <= C.meta.META_ECON.staminaStoreMax, 'energy ' + p.energy);
  assert.ok(Number.isFinite(p.stars) && p.stars >= 0, 'stars ' + p.stars);
  assert.strictEqual(p.v, M.SAVE_VERSION);
  assert.strictEqual(p.skills.active.length, 2);
  assert.strictEqual(p.skills.passive.length, 3);
  var seen = {};
  ['active', 'passive'].forEach(function (type) {
    p.skills[type].forEach(function (sk, idx) {
      if (!sk) return;
      assert.strictEqual(sk.level, 1, type + '[' + idx + '] level ' + sk.level);
      assert.strictEqual(S.typeOf(sk.id), type, type + '[' + idx + '] 类型错 ' + sk.id);
      assert.ok(!seen[sk.id], '槽位重复 ' + sk.id);
      seen[sk.id] = true;
      assert.ok(p.skillBag.indexOf(sk.id) >= 0, '装配技能必须在背包 ' + sk.id);
    });
  });
  assert.strictEqual(new Set(p.skillBag).size, p.skillBag.length, '背包重复');
  p.skillBag.forEach(function (id) { assert.ok(S.typeOf(id), '背包非法技能 ' + id); });
  assert.strictEqual(typeof p.skillReward.open, 'boolean');
  if (!p.skillReward.open) {
    assert.strictEqual(p.skillShopOffer, null, '无机会时商店仓应空');
    assert.strictEqual(p.skillDrawResult, null, '无机会时抽中仓应空');
  }
  if (p.skillShopOffer) {
    assert.strictEqual(p.skillShopOffer.ids.length, 3);
    assert.strictEqual(new Set(p.skillShopOffer.ids).size, 3);
    assert.strictEqual(p.skillShopOffer.prices.length, 3);
  }
  if (p.skillDrawResult) {
    assert.strictEqual(p.skillDrawResult.ids.length, 8);
    assert.ok(p.skillDrawResult.pick >= 0 && p.skillDrawResult.pick < 8);
  }
  assert.strictEqual(p.roster.troops.length, 4);
  assert.strictEqual(new Set(p.roster.troops).size, 4);
  assert.ok(p.roster.heroes.length >= 12 && p.roster.heroes.length <= 15, '池 ' + p.roster.heroes.length);
  assert.strictEqual(new Set(p.roster.heroes).size, p.roster.heroes.length, '池重复');
  p.roster.heroes.forEach(function (id) {
    assert.ok(U.HEROES[id], '未知武将 ' + id);
    assert.strictEqual(M.canUseHero(p, id), true, '池内武将未获实战资格 ' + id);
  });
  Object.keys(p.heroShardUnlock).forEach(function (id) { assert.ok(U.HEROES[id]); });
  assert.ok(Object.keys(p.heroUnlocked).length >= 12 && Object.keys(p.heroUnlocked).length <= 20);
  assert.strictEqual(p.skillsDay, M.dateKey(Math.max(now, p.timeHigh)), 'skillsDay 应跟随已到达的最新本地日期');
  // 幂等：再归一化一次结果完全相同
  var p2 = M.normalize(clone(p), now);
  assert.deepStrictEqual(p2, p, 'normalize 不幂等 @ ' + tag + ' act=' + act +
    ' stars=' + p.stars + ' weapons=' + Object.keys(p.weapons).length + '->' + Object.keys(p2.weapons).length +
    ' nextId=' + p.nextWeaponId + '->' + p2.nextWeaponId +
    ' equipped=' + Object.keys(p.equipped).length + '->' + Object.keys(p2.equipped).length);
  return p;
}
function runFuzz() {
  var rnd = rngOf(SEED);
  var now = T0, prevNow = T0, prevDay = M.dateKey(T0);
  var p = M.normalize({
    uid: '12345678901234567890',
    stars: int(rnd, 0, 205),
    coins: int(rnd, 0, 200),
    heroShard: int(rnd, 0, 30),
    energy: int(rnd, 0, 10),
    energyDate: M.dateKey(T0),
    timeHigh: T0
  }, T0);
  var admin = A.normalize(null), i, act, r, id, idx, slot, nowBak, snapshot, tag;
  var samples = [];
  for (i = 0; i < STEPS; i++) {
    tag = 'step ' + i;
    nowBak = now;
    var rollback = rnd() < 0.04;
    if (rollback) now = Math.max(T0, now - int(rnd, 1, 3) * HOUR);
    else now += pick(rnd, [0, 0, 0, 16, 1000, int(rnd, 1, 23) * HOUR, DAY + int(rnd, 0, 2) * DAY]);
    if (rnd() < 0.05) {
      admin = A.normalize({ unlockOverrides: {
        heroes: { masu: int(rnd, 0, 80) },
        skills: { gongsufu: int(rnd, 0, 80) },
        troops: {}, maps: {}
      } });
    }
    var today = M.dateKey(now);
    var highBefore = Math.max(p.timeHigh || 0, p.lastAt || 0);
    var isRollback = now < highBefore, rawDay = p.skillsDay || '';
    // 先归一化再执行本步事务：跨天清理/回拨保护发生在事务之前
    p = M.normalize(p, now);
    if (isRollback) {
      assert.strictEqual(p.skillsDay, rawDay, tag + ' 回拨不应改 skillsDay');
    } else if (rawDay && today !== rawDay) {
      assert.strictEqual(p.skillsDay, today, tag + ' 跨天应切 skillsDay');
      assert.deepStrictEqual(p.skills, { active: [null, null], passive: [null, null, null] }, tag + ' 跨天应清槽');
      assert.deepStrictEqual(p.skillBag, [], tag + ' 跨天应清背包');
      assert.strictEqual(p.skillReward.open, false, tag + ' 跨天应清机会');
    }
    act = Math.floor(rnd() * 18);
    try {
      if (act === 0 || act === 1) {
        r = M.settleMatch(p, summary(p, rnd, i), now, admin);
        assert.strictEqual(r.ok, true, tag + ' settleMatch');
        bump('settleMatch');
      } else if (act === 2) {
        M.openSkillShop(p, now, admin); bump('openSkillShop');
      } else if (act === 3) {
        M.startDrawSkill(p, now, admin); bump('startDrawSkill');
      } else if (act === 4) {
        if (p.skillShopOffer) {
          idx = int(rnd, 0, p.skillShopOffer.ids.length - 1);
          slot = rnd() < 0.25 ? int(rnd, 0, 1) : null;
          M.chooseSkill(p, idx, slot, now, { source: 'shop', freeByAd: rnd() < 0.2 });
          bump('chooseShop');
        }
      } else if (act === 5) {
        if (p.skillDrawResult) {
          idx = rnd() < 0.8 ? p.skillDrawResult.pick : (p.skillDrawResult.pick + 1) % 8;
          slot = rnd() < 0.25 ? int(rnd, 0, 1) : null;
          M.chooseSkill(p, idx, slot, now, { source: 'draw' });
          bump('chooseDraw');
        }
      } else if (act === 6) {
        M.skipSkillOffer(p, now); bump('skipSkillOffer');
      } else if (act === 7) {
        M.resetSkillOffer(p, now); bump('resetSkillOffer');
      } else if (act === 8) {
        if (p.skillBag.length) {
          id = pick(rnd, p.skillBag);
          M.equipBagSkill(p, id, S.typeOf(id), int(rnd, 0, S.typeOf(id) === 'active' ? 1 : 2), now);
          bump('equipBag');
        }
      } else if (act === 9) {
        M.unequipSlot(p, pick(rnd, ['active', 'passive']), int(rnd, 0, 2), now);
        bump('unequipSlot');
      } else if (act === 10) {
        M.claimSignin(p, now); bump('claimSignin');
      } else if (act === 11) {
        M.claimSigninDouble(p, now); bump('claimSigninDouble');
      } else if (act === 12) {
        M.claimStaminaAd(p, now); bump('claimStaminaAd');
      } else if (act === 13) {
        M.spendStamina(p, now); bump('spendStamina');
      } else if (act === 14) {
        M.claimSalary(p, now, admin); bump('claimSalary');
      } else if (act === 15) {
        M.rosterAddHero(p, pick(rnd, U.HERO_ORDER), admin);
        M.rosterRemoveHero(p, pick(rnd, p.roster.heroes));
        bump('rosterAddRemove');
      } else if (act === 16) {
        id = pick(rnd, U.HERO_ORDER);
        if (rnd() < 0.4) M.addShard(p, id, int(rnd, 1, 25));
        M.unlockHeroWithShards(p, id, now);
        bump('shardUnlock');
      } else {
        M.ensureSkillsDay(p, now);
        p = M.normalize(p, now);
        bump('ensureDay');
      }
    } catch (e) {
      throw new Error(tag + ' act=' + act + ' now=' + now + ' → ' + (e && e.message || e));
    }
    p = invariants(p, now, tag, act);
    if (i % 1000 === 0 || i === STEPS - 1) samples.push(JSON.stringify(p));
    prevNow = now;
    prevDay = today;
  }
  return { final: JSON.stringify(p), samples: samples };
}
console.log('=== 10,000 次局外事务守恒 / 幂等 fuzz ===');
var a = runFuzz();
var b = runFuzz();
assert.strictEqual(a.final, b.final, '相同种子两次 fuzz 结果必须一致');
assert.deepStrictEqual(a.samples, b.samples, '相同种子采样快照必须一致');
console.log('步数：' + STEPS + '，固定种子：' + SEED);
console.log('操作分布：' + Object.keys(stat).sort().map(function (k) { return k + '=' + stat[k]; }).join(', '));
console.log('守恒 / 幂等 / 回拨 / 跨天 / 复现：全部通过（' + a.samples.length + ' 个采样快照一致）');
