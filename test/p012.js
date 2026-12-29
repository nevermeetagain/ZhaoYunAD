'use strict';
// 2026-12-29 P0→P1→P2 裁决落地专项回归（D1~D8）。
// 与 test/meta.js / test/ui.js 口径一致，但只锁定本轮新增规则，防止旧规则回潮。
var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var http = require('http');
var M = require('../minigame/src/meta.js');
var A = require('../minigame/src/admin.js');
var CFG = require('../minigame/src/config/index.js');
var C = CFG.meta;
var U = require('../minigame/src/config/units.js');
var S = require('../minigame/src/config/skills.js');
var ANIM = require('../minigame/src/config/anim.js');
var BATTLE = require('../minigame/src/core/battle.js');
var REPLAY = require('../minigame/src/core/replay.js');
var boot = require('../minigame/src/main.js').boot;
var srv = require('../tools/admin-server.js');

var T0 = new Date(2026, 11, 14, 12, 0, 0).getTime();
var DAY = 86400000;
var pass = 0, fail = 0;
function check(name, fn) {
  try {
    var r = fn();
    if (r === false) throw new Error('断言返回 false');
    pass++;
    console.log('  ok  ' + name);
  } catch (e) {
    fail++;
    console.log('  NG  ' + name + ' → ' + (e && e.stack ? e.stack.split('\n').slice(0, 6).join(' | ') : String(e)));
  }
}
function fresh(raw) { return M.normalize(raw || {}, T0); }
var seq = 0;
function summary(p, extra) {
  seq++;
  var s = { matchId: 'p012-' + seq, win: true, wave: 5, heroes: [], troops: [] };
  if (extra) Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
  return s;
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function StubCtx() {}
['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'closePath', 'fill', 'stroke', 'clip',
  'fillRect', 'strokeRect', 'drawImage', 'fillText', 'strokeText', 'setLineDash', 'translate', 'rotate', 'scale',
  'setTransform', 'clearRect', 'bezierCurveTo', 'quadraticCurveTo', 'ellipse'
].forEach(function (n) { StubCtx.prototype[n] = function () {}; });
StubCtx.prototype.measureText = function (s) { return { width: String(s).length * 12 }; };
StubCtx.prototype.createLinearGradient = function () { return { addColorStop: function () {} }; };
StubCtx.prototype.createRadialGradient = function () { return { addColorStop: function () {} }; };
function Platform() {
  this.h = {}; this.store = {}; this.t = T0; this.frameCb = null; this.dbg = null;
}
Platform.prototype.createCanvas = function () { return { width: 0, height: 0, getContext: function () { return new StubCtx(); } }; };
Platform.prototype.stage = function () { return { width: 390, height: 844, pixelRatio: 3, safeTop: 47, safeBottom: 34, platform: 'stub', benchmarkLevel: 50 }; };
Platform.prototype.now = function () { return this.t; };
Platform.prototype.requestFrame = function (cb) { this.frameCb = cb; };
Platform.prototype.onTouchStart = function (cb) { this.h.down = cb; };
Platform.prototype.onTouchMove = function (cb) { this.h.move = cb; };
Platform.prototype.onTouchEnd = function (cb) { this.h.up = cb; };
Platform.prototype.onTouchCancel = function (cb) { this.h.cancel = cb; };
Platform.prototype.onShow = function (cb) { this.h.show = cb; };
Platform.prototype.onHide = function (cb) { this.h.hide = cb; };
Platform.prototype.onResize = function (cb) { this.h.resize = cb; };
Platform.prototype.storageGet = function (k) { return this.store[k] || null; };
Platform.prototype.storageSet = function (k, v) { this.store[k] = v; return true; };
Platform.prototype.vibrate = function () {};
Platform.prototype.setupShare = function () {};
Platform.prototype.share = function () { return true; };
Platform.prototype.copyText = function () { return true; };
Platform.prototype.debugOptions = function () { return this.dbg; };
Platform.prototype.run = function (ms) {
  var n = Math.round(ms / 16), i, cb;
  for (i = 0; i < n; i++) { this.t += 16; cb = this.frameCb; this.frameCb = null; if (cb) cb(); }
};
Platform.prototype.touch = function (type, x, y) {
  var cb = this.h[type];
  if (cb) cb([{ x: x * 390 / 750, y: y * 390 / 750, id: 1 }]);
};
function center(r) { return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
function tapButton(p, g, id) {
  p.run(32);
  var bs = g.buttons, i, c;
  for (i = 0; i < bs.length; i++) if (bs[i].id === id) {
    c = bs[i].r !== undefined ? { x: bs[i].x, y: bs[i].y } : center(bs[i]);
    p.touch('down', c.x, c.y); p.touch('up', c.x, c.y);
    return true;
  }
  return false;
}
function bootGame(raw) {
  var p = new Platform();
  if (raw) p.store.zyad_save = JSON.stringify(raw);
  var g = boot(p);
  p.run(64);
  return { p: p, g: g };
}

console.log('=== P0~P2 裁决落地专项回归 ===');

// ---------- D1：20 将、张翼入基础 12、马谡 60 星 ----------
console.log('[D1 名单与张翼]');
check('D1：总名单 20 将，张翼在基础 12，马谡 60 星解锁', function () {
  assert.strictEqual(U.HERO_ORDER.length, 20);
  assert.ok(U.HERO_ORDER.indexOf('zhangyi') >= 0);
  assert.strictEqual(M.unlockAt('heroes', 'zhangyi'), 0);
  assert.strictEqual(M.unlockAt('heroes', 'masu'), 60);
  var p = fresh();
  assert.strictEqual(Object.keys(p.heroUnlocked).length, 12);
  assert.strictEqual(p.heroUnlocked.zhangyi, true);
  assert.strictEqual(p.heroUnlocked.masu, undefined);
  assert.strictEqual(p.roster.heroes.length, 12);
  assert.ok(p.equipped.zhangyi && p.weapons[p.equipped.zhangyi].d === 'longyuan');
});
check('D1：张翼蓝将、龙渊剑无专属 owner、跳斩 leapslash 击退 300 毫格、动画齐全', function () {
  assert.strictEqual(U.HEROES.zhangyi.quality, 'blue');
  assert.strictEqual(U.HEROES.zhangyi.weapon, 'longyuan');
  assert.strictEqual(U.WEAPONS.longyuan.owner, undefined);
  assert.strictEqual(U.HERO_SKILL_NAMES.zhangyi, '跳斩');
  assert.strictEqual(U.HERO_SKILLS.zhangyi.kind, 'leapslash');
  assert.strictEqual(U.HERO_SKILLS.zhangyi.knock, 300);
  assert.strictEqual(Object.keys(ANIM.heroAtk).length, 20);
  assert.ok(ANIM.heroAtk.zhangyi && ANIM.heroAtk.zhangyi.cls === 'jian');
});
check('D1：马谡中段 60 星，达星后自动配白武器但不自动塞进字池', function () {
  var p = fresh({ stars: 59 });
  assert.strictEqual(M.canUseHero(p, 'masu'), false);
  var r = M.settleMatch(p, summary(p, { win: true }), T0);
  assert.deepStrictEqual(r.unlocks.heroes, ['masu']);
  assert.strictEqual(M.canUseHero(p, 'masu'), true);
  assert.ok(p.equipped.masu);
  assert.strictEqual(p.roster.heroes.indexOf('masu'), -1, 'D3：新解锁只进候补');
});

// ---------- D2：图鉴与实战资格分离 ----------
console.log('[D2 图鉴 vs 实战资格]');
check('D2：老档 heroUnlocked 保留为图鉴荣誉，不按图鉴放行实战', function () {
  var p = fresh({ v: 4, stars: 90, heroUnlocked: { lvbu: true, zhangliao: true, dianwei: true, mazhong: true } });
  assert.strictEqual(p.heroUnlocked.lvbu, true, '图鉴记录保留');
  assert.strictEqual(M.canUseHero(p, 'lvbu'), false, '90 星不能实战吕布');
  assert.strictEqual(M.canUseHero(p, 'zhangliao'), true, '90 星可实战张辽');
  assert.strictEqual(p.heroUnlocked.zhangliao, true);
  assert.strictEqual(p.roster.heroes.indexOf('lvbu'), -1);
});
check('D2 + D8：马忠保留 120 星与 20 碎片双轨，碎片兑换写 heroShardUnlock 且不自动入池', function () {
  assert.strictEqual(M.shardCostAt('mazhong'), 20);
  var p = fresh({ stars: 0, heroShard: 19 });
  assert.strictEqual(M.unlockHeroWithShards(p, 'mazhong', T0).error, 'shards');
  p.heroShard = 20;
  var r = M.unlockHeroWithShards(p, 'mazhong', T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(p.heroShardUnlock.mazhong, true);
  assert.strictEqual(M.canUseHero(p, 'mazhong'), true);
  assert.ok(p.equipped.mazhong);
  assert.strictEqual(p.roster.heroes.indexOf('mazhong'), -1);
  assert.strictEqual(M.unlockHeroWithShards(p, 'mazhong', T0).error, 'already_unlocked');
  var q = fresh({ stars: 120 });
  assert.strictEqual(M.canUseHero(q, 'mazhong'), true, '120 星仍可解锁马忠');
});

// ---------- D3：12~15 人自主字池 ----------
console.log('[D3 自主字池]');
check('D3：撤出下限 12、加入上限 15、原位替换与错误码', function () {
  var p = fresh();
  assert.strictEqual(M.rosterRemoveHero(p, p.roster.heroes[0]).error, 'min_pool');
  assert.strictEqual(p.roster.heroes.length, 12);
  assert.strictEqual(M.rosterAddHero(p, 'zhanghe').error, 'locked_hero');
  p.stars = 165;
  p = M.normalize(p, T0);
  ['zhanghe', 'lidian', 'masu'].forEach(function (id) {
    assert.ok(M.rosterAddHero(p, id).ok, '加 ' + id);
  });
  assert.strictEqual(p.roster.heroes.length, 15);
  assert.strictEqual(M.rosterAddHero(p, 'mazhong').error, 'pool_full');
  assert.ok(M.rosterReplaceHero(p, 'zhangbao', 'mazhong').ok);
  assert.strictEqual(p.roster.heroes[p.roster.heroes.indexOf('mazhong')], 'mazhong');
  assert.strictEqual(M.rosterReplaceHero(p, 'zhangfei', 'mazhong').error, 'already_in_pool');
  var q = fresh({ stars: 30, roster: { troops: ['dao', 'gong', 'qiang', 'chui'], heroes: ['zhaoyun'] } });
  assert.strictEqual(q.roster.heroes.length, 12, '坏档补足至少 12 人');
  assert.ok(M.applyRecommendedRoster(q).ok);
  assert.ok(q.roster.heroes.length >= 12 && q.roster.heroes.length <= 15);
});
check('D3：开局净化不把池撑过 15 或缩破 12，并剔除未获实战资格武将', function () {
  var g = bootGame().g;
  g.data.stars = 0;
  g.data.roster.heroes = g.data.roster.heroes.slice(0, 11).concat(['lvbu', 'mazhong', 'zhanghe']);
  g.startMatch();
  g.beginBattle();
  var pool = g.battle.roster[0].heroes;
  assert.ok(pool.length >= 12 && pool.length <= 15, '池人数 ' + pool.length);
  assert.strictEqual(pool.indexOf('lvbu'), -1);
  assert.strictEqual(pool.indexOf('mazhong'), -1);
});

// ---------- D4：固定 1 级、跨日清空 ----------
console.log('[D4 固定 1 级与跨日清空]');
check('D4：normalize 幂等且按下标保留空位，所有非空槽强制 Lv.1', function () {
  var p = fresh({
    skills: { active: [null, { id: 'gongsufu', level: 3 }], passive: [{ id: 'nongmin', level: 2 }, null, null] }
  });
  assert.deepStrictEqual(p.skills.active, [null, { id: 'gongsufu', level: 1 }]);
  assert.deepStrictEqual(p.skills.passive, [{ id: 'nongmin', level: 1 }, null, null]);
  assert.deepStrictEqual(M.normalize(clone(p), T0), p);
});
check('D4：跨天 0 点清空槽位、背包与双仓候选/机会；时间回拨不清', function () {
  var p = fresh({ stars: 60 });
  p.skills.active[0] = { id: 'gongsufu', level: 1 };
  p.skillBag = ['gongsufu'];
  M.settleMatch(p, summary(p, { win: true }), T0);
  M.openSkillShop(p, T0);
  M.startDrawSkill(p, T0);
  assert.ok(p.skillBag.length > 0 && p.skillShopOffer && p.skillDrawResult && p.skillReward.open);
  assert.strictEqual(M.ensureSkillsDay(p, T0 + 3600000), false);
  assert.strictEqual(M.ensureSkillsDay(p, T0 - 3600000), false, '回拨不清空');
  assert.strictEqual(M.ensureSkillsDay(p, T0 + DAY), true);
  assert.deepStrictEqual(p.skills, { active: [null, null], passive: [null, null, null] });
  assert.deepStrictEqual(p.skillBag, []);
  assert.strictEqual(p.skillShopOffer, null);
  assert.strictEqual(p.skillDrawResult, null);
  assert.strictEqual(p.skillReward.open, false);
});
check('D4：玩家结算入口（约战/镜像/外部匹配）实战全部压为 Lv.1，引擎仍可测 2/3 级', function () {
  // 约战码解码后恒 Lv.1
  var p = fresh({ stars: 45 });
  p.skills.active = [{ id: 'gongsufu', level: 3 }, null];
  var duel = M.parseDuelPayload(M.makeDuelPayload(p, 'julu', 99));
  var gd = bootGame().g;
  gd.startMatch({ duel: duel });
  gd.beginBattle();
  assert.strictEqual(gd.battle.boards[1].activeSkills[0].level, 1);
  // 外部匹配回调传入 Lv.3 技能，applyRealOpp 归一化为 Lv.1
  var ext = bootGame({ stars: 75 });
  var extCb = null;
  ext.p.findRealMatch = function (opts, cb) { extCb = cb; };
  tapButton(ext.p, ext.g, 'start');
  assert.ok(extCb, '校尉以上进入外部匹配队列');
  extCb({ stars: 80, rate: '61.5', skills: { active: [{ id: 'gongsufu', level: 3 }, null], passive: [{ id: 'nongmin', level: 2 }, null, null] } });
  ext.p.run(3200);
  assert.strictEqual(ext.g.screen, 'battle');
  assert.strictEqual(ext.g.battle.boards[1].activeSkills[0].level, 1);
  assert.strictEqual(ext.g.battle.boards[1].passives[0].level, 1);
  var b = new BATTLE.Battle(CFG, {
    seed: 7, mapId: 'julu',
    skills: [
      { active: [{ id: 'gongsufu', level: 2 }, null], passive: [] },
      { active: [{ id: 'shenbingfu', level: 3 }, null], passive: [{ id: 'nongmin', level: 2 }, null, null] }
    ]
  });
  assert.strictEqual(b.boards[1].passives[0].level, 2);
  assert.strictEqual(b.boards[0].activeSkills[0].level, 2, 'core 引擎不硬压等级');
  assert.strictEqual(b.boards[1].activeSkills[0].level, 3);
});

// ---------- D5：商店/转盘共用机会与双仓 ----------
console.log('[D5 补给状态机]');
check('D5：每局最多 1 次机会，未用结转不叠加，双仓独立互不清洗', function () {
  var p = fresh();
  var r1 = M.settleMatch(p, summary(p, { win: true }), T0);
  assert.strictEqual(r1.draws, 1);
  assert.strictEqual(r1.skillCarryOver, false);
  var sh = M.openSkillShop(p, T0);
  assert.strictEqual(sh.ok, true);
  assert.strictEqual(sh.offer.ids.length, 3);
  var dr = M.startDrawSkill(p, T0);
  assert.strictEqual(dr.ok, true);
  assert.strictEqual(dr.offer.ids.length, 8);
  assert.ok(p.skillShopOffer && p.skillDrawResult, '双仓并存');
  var r2 = M.settleMatch(p, summary(p, { win: true }), T0 + 1000);
  assert.strictEqual(r2.draws, 0, '未用机会不重发');
  assert.strictEqual(r2.skillCarryOver, true);
  assert.strictEqual(p.skillReward.open, true);
  assert.ok(p.skillShopOffer && p.skillDrawResult, '结转不清双仓');
  assert.strictEqual(M.chooseSkill(p, (dr.offer.pick + 1) % 8, null, T0 + 2000, { source: 'draw' }).error, 'not_picked');
  var pick = M.chooseSkill(p, dr.offer.pick, null, T0 + 2000, { source: 'draw' });
  assert.strictEqual(pick.ok, true);
  assert.strictEqual(pick.paid, 0);
  assert.strictEqual(pick.id, dr.offer.ids[dr.offer.pick]);
  assert.strictEqual(p.skillShopOffer, null);
  assert.strictEqual(p.skillDrawResult, null);
  assert.strictEqual(p.skillReward.open, false);
  assert.ok(p.skillBag.indexOf(pick.id) >= 0);
});
check('D5：取消不替换消耗机会；商店取消购买/切 tab/离开页面保留机会', function () {
  var p = fresh();
  M.settleMatch(p, summary(p, { win: false }), T0, null);
  assert.strictEqual(p.skillReward.open, true, '输局首次也给 1 次');
  M.openSkillShop(p, T0);
  assert.strictEqual(M.skipSkillOffer(p, T0).ok, true);
  assert.strictEqual(p.skillReward.open, false);
  assert.strictEqual(p.skillShopOffer, null);
  assert.strictEqual(M.startDrawSkill(p, T0).error, 'no_reward');
  var q = fresh();
  M.settleMatch(q, summary(q, { win: true }), T0);
  q.coins = 100;
  q.skills.active = [{ id: 'gongsufu', level: 1 }, { id: 'shenbingfu', level: 1 }];
  q.skillBag = ['gongsufu', 'shenbingfu'];
  q.skillShopOffer = { ids: ['maobi', 'nongmin', 'dilei'], mode: 'shop', prices: [30, 30, 30], adFree: -1, adFreePaid: false };
  var full = M.chooseSkill(q, 0, null, T0 + 1000, { source: 'shop' });
  assert.strictEqual(full.error, 'slots_full');
  assert.strictEqual(q.coins, 100, '满槽未选槽不扣钱');
  assert.ok(q.skillShopOffer, '满槽候选保留');
  assert.ok(M.chooseSkill(q, 0, 0, T0 + 1000, { source: 'shop' }).ok, '指定主动槽成交');
  assert.strictEqual(q.skills.active[0].id, 'maobi');
  assert.strictEqual(q.skills.active[0].level, 1);
});
check('D5：广告未接入或没看完不抽不扣机会；看完才出转盘，确认才装槽', function () {
  var g = bootGame().g;
  assert.strictEqual(tapButton(g.p, g, 'skills'), true);
  g.data.skillReward = { open: true, mode: '' };
  g.data.skillShopOffer = null;
  g.data.skillDrawResult = null;
  pRun(g, 32);
  assert.strictEqual(tapButton(g.p, g, 'skillTabDraw'), true);
  tapButton(g.p, g, 'postDraw');
  assert.ok(/广告暂未接入/.test(g.toastMsg || ''));
  assert.strictEqual(g.wheelSpin, null);
  assert.strictEqual(g.data.skillDrawResult, null);
  assert.strictEqual(g.data.skillReward.open, true);
  g.p.adReady = true;
  g.p.showAd = function (cb) { cb(false); };
  tapButton(g.p, g, 'postDraw');
  assert.ok(/广告没看完/.test(g.toastMsg || ''));
  assert.strictEqual(g.data.skillDrawResult, null);
  var skillsBefore = JSON.stringify(g.data.skills);
  g.p.showAd = function (cb) { cb(true); };
  tapButton(g.p, g, 'postDraw');
  assert.ok(g.wheelSpin && g.data.skillDrawResult, '看完广告才出转盘与结果仓');
  assert.strictEqual(JSON.stringify(g.data.skills), skillsBefore, '未确认不装槽');
  tapButton(g.p, g, 'wheelSkip');
  assert.ok(tapButton(g.p, g, 'skillDrawConfirm'));
  assert.strictEqual(g.data.skillReward.open, false);
  assert.strictEqual(g.data.skillDrawResult, null);
  assert.ok(g.data.skillBag.length > 0);
});
function pRun(g, ms) { g.p.run(ms); }

// ---------- 签到与体力 ----------
console.log('[D8 每日签到与 D7 体力]');
check('D7：体力每日 0 点补到至少 10、暂存 30；广告 +5 日限 3 次、回拨拒绝', function () {
  var p = fresh({ energy: 25, energyDate: M.dateKey(T0), timeHigh: T0 });
  assert.strictEqual(M.staminaInfo(p, T0 + DAY).cur, 25, '暂存不截断');
  assert.strictEqual(M.staminaInfo(fresh({ energy: 3, energyDate: M.dateKey(T0), timeHigh: T0 }), T0 + DAY).cur, 10);
  var q = fresh({ energy: 0, energyDate: M.dateKey(T0), timeHigh: T0 });
  assert.strictEqual(M.claimStaminaAd(q, T0 - 1000).error, 'time_rollback');
  for (var i = 1; i <= 3; i++) {
    var r = M.claimStaminaAd(q, T0 + i * 1000);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.add, 5);
    assert.strictEqual(r.count, i);
  }
  assert.strictEqual(M.claimStaminaAd(q, T0 + 4000).error, 'ad_limit');
  assert.strictEqual(q.energy, 15);
  var full = fresh({ energy: 30, energyDate: M.dateKey(T0), timeHigh: T0 });
  assert.strictEqual(M.claimStaminaAd(full, T0).error, 'stamina_full');
});
check('D7：刀币 30 买 +5、满 30 拒绝；体力页无分享入口', function () {
  var g = bootGame({ coins: 60, energy: 5 }).g;
  tapButton(g.p, g, 'stamina');
  g.p.run(32);
  assert.ok(g.buttons.some(function (b) { return b.id === 'buyStamina'; }));
  assert.ok(!g.buttons.some(function (b) { return b.id === 'staminaShare'; }));
  tapButton(g.p, g, 'buyStamina');
  assert.strictEqual(g.data.coins, 30);
  assert.strictEqual(g.data.energy, 10);
  g.data.energy = 30;
  tapButton(g.p, g, 'buyStamina');
  assert.strictEqual(g.data.coins, 30, '满 30 不扣币');
});
check('D8：签到体力 +10（暂存 30）、7 日刀币循环、同日/回拨拒绝、双倍日限 1', function () {
  var p = fresh({ energy: 2 });
  assert.strictEqual(C.SIGNIN.coinsByDay.length, 7);
  var r = M.claimSignin(p, T0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.stamina, 10);
  assert.strictEqual(p.energy, 12);
  assert.strictEqual(M.claimSignin(p, T0 + 1000).error, 'already_claimed');
  var d = M.claimSigninDouble(p, T0 + 2000);
  assert.strictEqual(d.ok, true);
  assert.strictEqual(d.coins, r.coins);
  assert.strictEqual(M.claimSigninDouble(p, T0 + 3000).error, 'already_doubled');
  var rb = fresh({ energy: 2, timeHigh: T0 + DAY });
  assert.strictEqual(M.claimSignin(rb, T0).error, 'time_rollback');
  var coinSeq = [];
  var q = fresh();
  for (var i = 0; i < 9; i++) {
    var rr = M.claimSignin(q, T0 + i * DAY);
    assert.strictEqual(rr.ok, true);
    coinSeq.push(rr.baseCoins);
  }
  assert.deepStrictEqual(coinSeq.slice(0, 7), C.SIGNIN.coinsByDay);
  assert.strictEqual(coinSeq[7], C.SIGNIN.coinsByDay[0]);
});
check('D8：相同档案同日签到可复现、连空 2 次第 3 次保底碎片、每 3 天蓝武里程碑', function () {
  var a = fresh(), b = fresh();
  var ra = M.claimSignin(a, T0), rb = M.claimSignin(b, T0);
  assert.strictEqual(ra.shards, rb.shards);
  assert.strictEqual(ra.coins, rb.coins);
  assert.strictEqual(ra.stamina, rb.stamina);
  var p = fresh({ signin: { date: M.dateKey(T0 - DAY), streak: 1, total: 2, missStreak: 2, doubleDate: '', lastCoins: 0, lastShards: 0, lastStamina: 0 } });
  assert.strictEqual(M.signinInfo(p, T0).milestoneReady, true);
  var r = M.claimSignin(p, T0);
  assert.strictEqual(r.pity, true);
  assert.strictEqual(r.shards, C.SIGNIN.pityShards);
  assert.ok(r.milestoneWeapon && r.milestoneWeapon.q === 'blue');
  assert.ok(p.newWeapons.indexOf(r.milestoneWeapon.id) >= 0);
});

// ---------- D6：星数软顶、文案与后台门槛 ----------
console.log('[D6 星数软顶、文案与门槛热配]');
check('D6：179 星仍为满段刻度，180/205 星显示「大将军 · ★N」，不封顶', function () {
  assert.strictEqual(M.rankOf({ stars: 179 }).label, '大将军 5-3');
  assert.strictEqual(M.rankOf({ stars: 179 }).topped, false);
  assert.strictEqual(M.rankOf({ stars: 180 }).label, '大将军 · ★180');
  assert.strictEqual(M.rankOf({ stars: 180 }).topped, true);
  assert.strictEqual(M.rankOf({ stars: 205 }).label, '大将军 · ★205');
  var p = fresh({ stars: 179 });
  var r = M.settleMatch(p, summary(p, { win: true }), T0);
  assert.strictEqual(p.stars, 180);
  assert.strictEqual(r.rank.label, '大将军 · ★180');
});
check('D6：玩家可见文案不出现电脑/镜像/没有真人，匹配口径统一', function () {
  var files = ['minigame/src/game.js', 'minigame/src/render/draw.js', 'minigame/src/hints.js'];
  files.forEach(function (f) {
    var lines = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n');
    lines.forEach(function (l, i) {
      var strs = l.match(/'[^']*'|"[^"]*"/g) || [];
      strs.forEach(function (s) {
        assert.ok(!/镜像|没有真人|对面是电脑|机器人|人机|真人/.test(s), f + ':' + (i + 1) + ' ' + s);
      });
    });
  });
  var g = bootGame().g;
  g.startMatch();
  g.p.run(64);
  var txt = (g.visibleText || '').replace(/\|/g, '');
  assert.ok(/匹配实力相近的对手|正在进入战场/.test(txt), txt.slice(0, 160));
  assert.ok(!/电脑|镜像|没有真人|机器人/.test(txt));
});
check('D6：后台解锁门槛覆盖生效，非法/空值被清洗且 0 星覆盖有效', function () {
  var ad = A.normalize({ unlockOverrides: { heroes: { masu: '12', badid: '5', zhangyi: '' }, skills: { gongsufu: 0 }, maps: { julu: '-3' } } });
  assert.deepStrictEqual(ad.unlockOverrides, { heroes: { masu: 12 }, troops: {}, skills: { gongsufu: 0 }, maps: {} });
  assert.strictEqual(M.starsUnlockHero('masu', 30, ad), true);
  assert.strictEqual(M.starsUnlockHero('masu', 11, ad), false);
  assert.strictEqual(M.starsUnlockSkill('gongsufu', 0, ad), true);
  assert.strictEqual(ad.unlockOverrides.maps.julu, undefined, '负数覆盖被丢弃');
});

// ---------- 约战码、弹窗栈与确定性 ----------
console.log('[约战 d2 / 弹窗栈 / 回放确定性]');
check('约战码：d2 9 段往返、技能恒 Lv.1、保留槽位下标与 roster，兼容旧 d1', function () {
  var p = fresh({ stars: 31 });
  p.skills.active = [null, { id: 'shenbingfu', level: 3 }];
  p.skills.passive = [null, { id: 'nongmin', level: 2 }, { id: 'yunshi', level: 1 }];
  var payload = M.makeDuelPayload(p, 'xiangyang', 12345);
  assert.ok(/^d2\|/.test(payload));
  assert.strictEqual(payload.split('|').length, 9);
  var d = M.parseDuelPayload(payload);
  assert.deepStrictEqual(d.skills, {
    active: [null, { id: 'shenbingfu', level: 1 }],
    passive: [null, { id: 'nongmin', level: 1 }, { id: 'yunshi', level: 1 }]
  });
  assert.strictEqual(d.roster.troops.length, 4);
  assert.ok(d.roster.heroes.length >= 12 && d.roster.heroes.length <= 15);
  ['', 'd9|' + payload.split('|').slice(1).join('|'), payload + '|extra', 'd1|1|2|chibi|3|-|-'].forEach(function (bad) {
    assert.strictEqual(M.parseDuelPayload(bad), null);
  });
  var legacy = M.parseDuelPayload('d1|123456|31|julu|9|gongsufu.1|-');
  assert.ok(legacy && legacy.roster === null && legacy.skills.active[0].level === 1);
});
check('约战 d2 的 roster 在开局后用于对手发牌池', function () {
  var p = fresh({ stars: 45 });
  var payload = M.makeDuelPayload(p, 'julu', 999);
  var decoded = M.parseDuelPayload(payload);
  var g = bootGame().g;
  g.startMatch({ duel: decoded });
  g.beginBattle();
  assert.deepStrictEqual(g.battle.roster[1], decoded.roster);
});
check('多级弹窗栈：战报→阵容→解锁表与武器页→阵容→详情均可原路返回', function () {
  var g = bootGame().g;
  g.startMatch();
  g.beginBattle();
  g.result = { winner: 0, metaReward: { coins: 10, stars: 1 } };
  g.overlay = 'result';
  g.p.run(32);
  assert.strictEqual(tapButton(g.p, g, 'roster'), true);
  assert.strictEqual(g.overlay, 'roster');
  assert.strictEqual(tapButton(g.p, g, 'unlocksBook'), true);
  assert.strictEqual(g.overlay, 'unlocksBook');
  tapButton(g.p, g, 'closeUnlocks');
  assert.strictEqual(g.overlay, 'roster');
  tapButton(g.p, g, 'closeRoster');
  assert.strictEqual(g.overlay, 'result');
  g.goHome(); g.p.run(32);
  tapButton(g.p, g, 'weapons');
  assert.strictEqual(g.screen, 'weapons');
  tapButton(g.p, g, 'roster');
  assert.strictEqual(g.overlay, 'roster');
  g.metaHero = 'zhaoyun';
  g.openOverlay('heroDetail');
  g.p.run(32);
  assert.strictEqual(g.overlay, 'heroDetail');
  tapButton(g.p, g, 'closeHeroDetail');
  assert.strictEqual(g.overlay, 'roster');
  tapButton(g.p, g, 'closeRoster');
  assert.strictEqual(g.screen, 'weapons');
  assert.strictEqual(g.overlay, null);
});
check('确定性：同 seed 同输入两局逐帧 checksum 一致，回放校验和一致', function () {
  function runOne() {
    var b = new BATTLE.Battle(CFG, { seed: 20261229, mapId: 'julu', minLevel: 5 });
    var trace = [];
    while (!b.ended && b.tick < 1200) { b.step(); if (b.tick % 50 === 0) trace.push(b.checksum()); }
    return { trace: trace, replay: b.getReplay(), final: b.checksum() };
  }
  var a = runOne(), b = runOne();
  assert.deepStrictEqual(a.trace, b.trace);
  assert.strictEqual(a.final, b.final);
  var again = REPLAY.runReplay(a.replay);
  assert.strictEqual(again.checksum(), a.final);
});

// ---------- 后台服务端（临时数据文件，绝不写仓库真实配置） ----------
console.log('[后台服务端 unlockOverrides 与 version]');
function apiCall(port, method, url, body, headers, cb) {
  var data = body === undefined ? null : JSON.stringify(body);
  var hs = Object.assign({}, headers || {});
  if (data) { hs['Content-Type'] = 'application/json'; hs['Content-Length'] = Buffer.byteLength(data); }
  var req = http.request({ host: '127.0.0.1', port: port, method: method, path: url, headers: hs }, function (res) {
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () {
      var txt = Buffer.concat(chunks).toString('utf8'), obj = null;
      try { obj = JSON.parse(txt); } catch (e) {}
      cb(res.statusCode, obj);
    });
  });
  req.on('error', function (e) { cb(0, { error: String(e) }); });
  if (data) req.write(data);
  req.end();
}
var tmpFile = path.join(os.tmpdir(), 'zyad-p012-admin-' + process.pid + '.json');
try { fs.unlinkSync(tmpFile); } catch (e0) {}
var server = srv.start({ port: 0, host: '127.0.0.1', token: 'p012-secret', dataFile: tmpFile, silent: true });
server.on('listening', function () {
  var port = server.address().port;
  apiCall(port, 'GET', '/api/health', null, {}, function (code, health) {
    check('服务端 /api/health 返回真实 cfg.version（非 undefined）', function () {
      assert.strictEqual(code, 200);
      assert.strictEqual(health.version, CFG.version);
      assert.ok(typeof health.version === 'string' && health.version.length > 0);
    });
    apiCall(port, 'POST', '/api/admin-config', { unlockOverrides: { heroes: { masu: 12 } } }, {}, function (code2, noAuth) {
      check('无令牌 POST 返回 401', function () {
        assert.strictEqual(code2, 401);
        assert.strictEqual(noAuth.ok, false);
      });
      var payload = {
        adFreeUsers: ['u-1', 'u-2'],
        unlockOverrides: { heroes: { masu: 12, badid: '9', zhangyi: '' }, skills: { gongsufu: 0 }, maps: { julu: '-3' } }
      };
      apiCall(port, 'POST', '/api/admin-config', payload, { 'X-Admin-Token': 'p012-secret' }, function (code3, saved) {
        check('带令牌 POST 写入 unlockOverrides 与 adFreeUsers，非法项被清洗', function () {
          assert.strictEqual(code3, 200);
          assert.deepStrictEqual(saved.config.unlockOverrides, {
            heroes: { masu: 12 }, troops: {}, skills: { gongsufu: 0 }, maps: {}
          });
          assert.deepStrictEqual(saved.config.adFreeUsers, ['u-1', 'u-2']);
        });
        apiCall(port, 'GET', '/api/admin-config', null, {}, function (code4, readback) {
          check('GET 读回配置与 version，且门槛经 admin.normalize 生效', function () {
            assert.strictEqual(code4, 200);
            assert.strictEqual(readback.version, CFG.version);
            assert.strictEqual(readback.config.unlockOverrides.heroes.masu, 12);
            var norm = A.normalize(readback.config);
            assert.strictEqual(norm.unlockOverrides.heroes.masu, 12);
            assert.strictEqual(M.starsUnlockHero('masu', 12, norm), true);
            assert.strictEqual(M.starsUnlockSkill('gongsufu', 0, norm), true);
          });
          server.close(function () {
            try { fs.unlinkSync(tmpFile); } catch (e2) {}
            console.log('P0~P2 专项回归：' + pass + '/' + (pass + fail) + ' 通过');
            if (fail) process.exitCode = 1;
          });
        });
      });
    });
  });
});
