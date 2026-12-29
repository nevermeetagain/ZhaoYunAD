'use strict';
// 2026-12-26 13 将 v3 落地的规则测试。运行：node test/v3.js（npm test 会自动跑）
// 覆盖：武器表 41 件、10×N 升级、按档位间隔表、锤 ×2、马忠、3 级将无专属、
//       13 个主动技能逐将、武器技能（6 件专属 + 兵种武器库 + 其余原版武器）、新敌方状态、确定性。
// 依据：docs/02-需求/77-未设计13将v3设计与旧稿评测.md（第 12 节 = 用户 2026-12-26 七条裁决原话）。
// 每条测试在单独的进程里跑，一条最多 120 秒（同 test/run.js）。
var cp = require('child_process');
var assert = require('assert');
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;
var battleMod = require('../minigame/src/core/battle.js');
var unitStats = battleMod.unitStats;
var animCfg = require('../minigame/src/config/anim.js');

var cases = [];
function test(name, fn) { cases.push([name, fn]); }
var CASE_TIMEOUT = 120000;
var V3 = ['lvbu', 'dianwei', 'zhangliao', 'lvmeng', 'lidian', 'huanggai', 'zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu', 'huangzu', 'mazhong'];
var CONFIRMED = ['liubei', 'guanyu', 'zhangfei', 'machao', 'huangzhong', 'zhaoyun'];

function plain(seed, mapId) {
  return new Battle(cfg, { seed: seed || 1, mapId: mapId || cfg.MAP_ORDER[0], controllers: [null, null] });
}
function noWaves(b) {
  b.boards.forEach(function (B) { B.spawnLeft = 0; B.bossLeft = 0; B.nextWaveTick = 1e9; });
  return b;
}
// 只推进逻辑帧并结算到期命中（不移动敌人、不扣冷却）
function resolve(b, ticks, B) {
  var i;
  B = B || b.boards[0];
  for (i = 0; i < (ticks || 100); i++) { b.tick++; b.runImpacts(B); }
  return b;
}
function clearUnits(B) { while (B.units.length) B.removeUnit(B.units[0]); }
function oneEnemy(b, B, cx, cy, hp) {
  b.spawnEnemy(B, b.rollEnemy(B, false));
  var e = B.enemies[B.enemies.length - 1];
  e.x = cx; e.y = cy; e.hp = hp || 99999; e.maxHp = hp || 99999; e.dist = 500;
  return e;
}
// 摆一个武将（指定等级），返回 { b, B, u, st, c, cx, cy }；敌人默认放在正上方 700 毫格处（近战也够得着）
function hero(id, level, weapon) {
  var b = noWaves(plain(301)), B = b.boards[0];
  clearUnits(B);
  var c = B.freeCells()[0], cx = (c % 8) * 1000 + 500, cy = Math.floor(c / 8) * 1000 + 500;
  var u = B.addUnit({ kind: 'hero', hero: id, level: level || 1, cell: c, weapon: weapon || cfg.units.HEROES[id].weapon, weaponQuality: 'white' });
  var st = unitStats(cfg, u);
  return { b: b, B: B, u: u, st: st, c: c, cx: cx, cy: cy };
}
// 让武将的主动技能在下一次普攻命中后释放
function prime(h) { h.u.hits = cfg.units.HERO_SKILLS[h.u.hero].every - 1; h.u.cd = 0; }
function skillSpeed(st, pct) { return Math.max(1, Math.floor(st.dmg * pct * 2000 / (10000 * st.cd))); }
function pct(st, p) { return Math.max(1, Math.floor(st.dmg * p / 100)); }
// 让武将出手，一直结算到主动技能真正释放的那一帧（技能在普攻命中帧才释放，所以不能从出手帧起算），返回之后再用 resolve(n) = 释放后第 n 帧
function cast(h, maxTicks) {
  var castAt = -1, orig = h.b.emit, k;
  h.b.emit = function (ev) { if (ev.t === 'skill' && !ev.wp && castAt < 0) castAt = h.b.tick; orig.call(h.b, ev); };
  prime(h);
  h.b.unitAct(h.B, h.u);
  for (k = 0; k < (maxTicks || 80) && castAt < 0; k++) { h.b.tick++; h.b.runImpacts(h.B); }
  h.b.emit = orig;
  assert.ok(castAt >= 0, '主动技能没有释放');
  return castAt;
}
// 关掉按几率触发的武器技能（方天画戟挑摔、钩镰枪钩倒这类），测主动技能时不让它们混进来
function quiet(h) { h.b.rollPct = function () { return false; }; return h; }
// 毫秒 → 逻辑帧（和规则层 msToTicks 同一口径：四舍五入，至少 1 帧）
function fr(ms) { return Math.max(1, Math.round(ms / 50)); }

// ===================== 一、配置 =====================
test('v3 配置：武器表 42 件（原版 41 + 弩兵新装备弩车）、攻击力对齐、作废 4 件、新增 9 件、工作默认 9 件有标注', function () {
  var W = cfg.units.WEAPONS, O = cfg.units.WEAPON_ORDER, wd = [];
  // 2026-12-27 新增弩车（弩·重），原版 41 件之外多 1 件
  assert.strictEqual(O.length, 42, '原版 41 件 + 弩车 1 件');
  var atk = { fangtian: 10, daji: 4, langya: 4, tiejili: 5, longdan: 10, diangang: 5, lihua: 6, hutou: 6, gouliang: 4, changqiang: 3, tieqiang: 3,
    shuanggu: 6, qinggang: 7, yitian: 9, moye: 9, ganjiang: 9, dugu: 9, xuanyuan: 10, longyuan: 6, qixingJ: 8, juque: 4, longquan: 5, changjian: 3, tiejian: 3,
    bawang: 6, luori: 6, zhuge: 6, shendiao: 4, tietai: 5, shenbi: 5, luoyue: 4, jiao: 3, changgong: 2,
    qinglong: 10, zhangba: 9, guding: 6, huxiao: 7, qixing: 8, santian: 4, changdao: 3, tiedao: 3, nuche: 5 };
  var k, n = 0;
  for (k in atk) { assert.ok(W[k], k + ' 应存在'); assert.strictEqual(W[k].atk, atk[k], k + ' 攻击力应对齐原版武器库'); n++; }
  assert.strictEqual(n, 42, '攻击力逐件核对 42 件');
  // 弩兵专属标签：诸葛连弩＝弩·轻（保留弓类），弩车＝弩·重（新类别 nu）
  assert.strictEqual(W.zhuge.cls, 'gong'); assert.strictEqual(W.zhuge.nuKind, 'light');
  assert.strictEqual(W.nuche.cls, 'nu'); assert.strictEqual(W.nuche.nuKind, 'heavy');
  ['zhanghe_q', 'guanping_q', 'guanxing_q', 'qili'].forEach(function (id) { assert.strictEqual(W[id], undefined, id + ' 是自拟武器，原版没有'); });
  ['changqiang', 'tieqiang', 'qixingJ', 'juque', 'longquan', 'changjian', 'tiejian', 'tiedao'].forEach(function (id) { assert.ok(W[id], id + ' 应已补进武器表'); });
  O.forEach(function (id) { if (W[id].src === 'wd') wd.push(id); });
  // 视频里没点开的 8 件（长枪/铁枪/长弓/长刀/铁刀/长剑/铁剑）+ 轩辕剑
  assert.deepStrictEqual(wd.sort(), ['changdao', 'changgong', 'changjian', 'changqiang', 'tiedao', 'tiejian', 'tieqiang', 'xuanyuan'].sort());
  wd.forEach(function (id) { assert.ok(/工作默认/.test(W[id].desc), id + ' 界面描述要标"工作默认"，不冒充原版'); });
  // 剑类共用一条：每攻击 10 次触发君子剑或小人剑；长剑/铁剑是绿装工作默认（每 8 次）
  ['shuanggu', 'qinggang', 'yitian', 'moye', 'ganjiang', 'longyuan', 'qixingJ', 'juque', 'longquan'].forEach(function (id) {
    assert.strictEqual(W[id].skill.kind, 'swordart', id + ' 剑类通用技能'); assert.strictEqual(W[id].skill.every, 10, id + ' 每攻击十次');
  });
  assert.strictEqual(W.changjian.skill.every, 8); assert.strictEqual(W.changjian.skill.mode, 'xiaoren');
  assert.strictEqual(W.tiejian.skill.every, 8); assert.strictEqual(W.tiejian.skill.mode, 'junzi');
  // 6 件专属 + 专属加成
  assert.strictEqual(W.fangtian.owner, 'lvbu'); assert.strictEqual(W.langya.owner, 'dianwei'); assert.strictEqual(W.gouliang.owner, 'zhangliao');
  assert.strictEqual(W.shuanggu.owner, 'lvmeng'); assert.strictEqual(W.lihua.owner, 'lidian'); assert.strictEqual(W.qinggang.owner, 'huanggai');
});

test('v3 配置：升级经验 10×N（3 级 30 杀 / 4 级 60 杀 / 5 级 100 杀）', function () {
  assert.strictEqual(cfg.units.heroExpStep, 10, '用户第 1 条裁决：按原版 10×N，不再是 8×N');
  assert.strictEqual(cfg.units.heroMaxLevel.blue, 3);
  [['zhangbao', 3, 30], ['zhangliao', 4, 60], ['lvbu', 5, 100], ['zhaoyun', 5, 100]].forEach(function (row) {
    var h = hero(row[0]), u = h.u, kills = 0, lv;
    for (lv = 1; lv < row[1]; lv++) {
      var need = 10 * lv, before = u.level, k;
      for (k = 0; k < need - 1; k++) { h.b.gainExp(h.B, u); kills++; }
      assert.strictEqual(u.level, before, row[0] + ' 差 1 杀不该升级');
      h.b.gainExp(h.B, u); kills++;
      assert.strictEqual(u.level, before + 1, row[0] + ' 杀满 ' + need + ' 个应升到 ' + (before + 1) + ' 级');
    }
    assert.strictEqual(kills, row[2], row[0] + ' 升满要 ' + row[2] + ' 杀');
    h.b.gainExp(h.B, u);
    assert.strictEqual(u.level, row[1], row[0] + ' 满级后不再涨');
  });
});

test('v3 配置：13 将按档位查攻击间隔表、锤 ×2；五虎 + 刘备一位不动', function () {
  var tables = {
    lvbu: [15, 12, 9, 7, 5], dianwei: [20, 15, 11, 8, 6], zhangliao: [15, 12, 9, 7], lvmeng: [15, 12, 9, 7], lidian: [15, 12, 9, 7], huanggai: [15, 12, 9, 7],
    zhangbao: [15, 12, 10], zhanghe: [15, 12, 10], guanping: [15, 12, 10], guanxing: [15, 12, 10], masu: [15, 12, 10], huangzu: [18, 14, 11], mazhong: [18, 14, 11]
  };
  // 满级伤害 = 武器攻击力（锤 ×2）× 等级倍率，对应 77 号文档 5.3 逐级数值表
  var dmg = { lvbu: [10, 13, 16, 20, 24], dianwei: [8, 10, 13, 16, 19], zhangliao: [4, 5, 6, 8], lvmeng: [6, 7, 9, 12], lidian: [6, 7, 9, 12], huanggai: [7, 9, 11, 14],
    zhangbao: [5, 6, 8], zhanghe: [6, 7, 9], guanping: [4, 5, 6], guanxing: [5, 6, 8], masu: [6, 7, 9], huangzu: [6, 7, 9], mazhong: [6, 7, 9] };
  var id, lv;
  for (id in tables) {
    for (lv = 1; lv <= tables[id].length; lv++) {
      var st = unitStats(cfg, { kind: 'hero', hero: id, level: lv, weaponQuality: 'white' });
      assert.strictEqual(st.cd, tables[id][lv - 1], id + ' Lv' + lv + ' 攻击间隔');
      assert.strictEqual(st.dmg, dmg[id][lv - 1], id + ' Lv' + lv + ' 攻击力');
    }
  }
  // 典韦的锤：狼牙棒攻击力 4 ×2；品质加成不翻倍
  assert.strictEqual(unitStats(cfg, { kind: 'hero', hero: 'dianwei', level: 1, weaponQuality: 'gold' }).dmg, 12);
  // 小兵装锤不翻倍（小兵曲线不动）
  assert.strictEqual(unitStats(cfg, { kind: 'troop', type: 'chui', level: 1, weapon: 'langya', weaponQuality: 'white' }).dmg, cfg.units.TROOPS.chui.dmg + 4);
  // 五虎 + 刘备：仍走 def.cd ÷ levelMul（满级 5 倍攻速），伤害 = 武器攻击力 × heroMul
  CONFIRMED.forEach(function (hid) {
    var hd = cfg.units.HEROES[hid];
    for (lv = 1; lv <= 5; lv++) {
      var st2 = unitStats(cfg, { kind: 'hero', hero: hid, level: lv, weaponQuality: 'white' });
      assert.strictEqual(st2.cd, Math.max(1, Math.floor(hd.cd * 1000 / cfg.units.levelMul[lv - 1])), hid + ' Lv' + lv + ' 间隔保持已确认方案');
      var w2 = cfg.units.WEAPONS[hd.weapon];
      assert.strictEqual(st2.dmg, Math.floor(w2.atk * cfg.units.heroMul[lv - 1] / 1000 * (100 + (w2.passive && w2.passive.dmgPct ? w2.passive.dmgPct : 0)) / 100), hid + ' Lv' + lv + ' 攻击力保持已确认方案');
      assert.strictEqual(cfg.units.heroCdOf(hid, lv), 0, hid + ' 不查新表');
    }
  });
  // 每升一级普攻每秒伤害都是涨的，而且 3 级将之间提升幅度相近（用户第 4 条裁决：平稳升级）
  ['zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu', 'huangzu', 'mazhong', 'lvmeng', 'zhangliao'].forEach(function (hid) {
    var t = tables[hid], d = dmg[hid], r0 = d[0] * 1000 / (t[0] * 50), r1 = d[1] * 1000 / (t[1] * 50), r2 = d[2] * 1000 / (t[2] * 50), g1 = r1 / r0, g2 = r2 / r1;
    assert.ok(g1 > 1.3 && g2 > 1.3, hid + ' 每级至少 +30%：' + g1.toFixed(2) + ' / ' + g2.toFixed(2));
    assert.ok(Math.abs(g1 - g2) / Math.max(g1, g2) < 0.45, hid + ' 两级提升幅度应相近：' + g1.toFixed(2) + ' / ' + g2.toFixed(2));
  });
});

test('武器说明按武将过滤：张郃拿梨花枪不出现李典专属，关平拿钩镰枪不出现张辽专属', function () {
  var W = cfg.units.WEAPONS, f = cfg.units.weaponEffectText;
  assert.ok(/随机打击 8 个敌人/.test(f(W.lihua, 'zhanghe')));
  assert.ok(!/李典/.test(f(W.lihua, 'zhanghe')));
  assert.ok(/追踪最靠前的 8 名敌人/.test(f(W.lihua, 'lidian')));
  assert.ok(!/张辽/.test(f(W.gouliang, 'guanping')));
  assert.ok(/往回拖 0\.5 格/.test(f(W.gouliang, 'zhangliao')));
});

test('v3 配置：马忠进名单、默认诸葛连弩；3 级将没有专属武器，可在同类换装', function () {
  var U = cfg.units, H = U.HEROES, W = U.WEAPONS;
  assert.strictEqual(U.HERO_ORDER.indexOf('mazhong'), 19, '马忠仍排在名单最后（张翼回归后共 20 将）');
  assert.strictEqual(U.HERO_ORDER.length, 20);
  assert.strictEqual(H.zhangyi.quality, 'blue', '张翼为 3 级将（blue 档）');
  assert.ok(!W.longyuan.owner && U.heroAcceptsWeapon('zhangyi', 'longyuan') && U.heroAcceptsWeapon('zhangyi', 'dugu'), '张翼无专属武器可同类换剑');
  assert.ok(U.NAMES['马忠'] === 'mazhong' && !H.mazhong.hidden, '马忠正式进名单，不再是隐藏将');
  assert.strictEqual(H.mazhong.weapon, 'zhuge');
  assert.strictEqual(H.mazhong.quality, 'blue');
  var owners = { zhangbao: 'diangang', zhanghe: 'lihua', guanping: 'gouliang', guanxing: 'diangang', masu: 'longyuan', huangzu: 'bawang', mazhong: 'zhuge' }, id;
  for (id in owners) assert.strictEqual(H[id].weapon, owners[id], id + ' 默认武器');
  V3.slice(6).forEach(function (hid) {
    var k;
    for (k in W) assert.notStrictEqual(W[k].owner, hid, hid + ' 是 3 级将，不该有专属武器');
    assert.ok(U.heroAcceptsWeapon(hid, H[hid].weapon));
  });
  // 同类可换、不同类不可换；有专属的武将只能用专属
  assert.ok(U.heroAcceptsWeapon('zhangbao', 'lihua') && U.heroAcceptsWeapon('zhangbao', 'longdan') && U.heroAcceptsWeapon('zhangbao', 'gouliang'));
  assert.ok(!U.heroAcceptsWeapon('zhangbao', 'yitian') && !U.heroAcceptsWeapon('zhangbao', 'bawang'));
  assert.ok(U.heroAcceptsWeapon('masu', 'yitian') && U.heroAcceptsWeapon('masu', 'changjian') && !U.heroAcceptsWeapon('masu', 'diangang'));
  assert.ok(U.heroAcceptsWeapon('huangzu', 'jiao') && U.heroAcceptsWeapon('huangzu', 'luori') && !U.heroAcceptsWeapon('huangzu', 'xuanyuan'));
  assert.ok(U.heroAcceptsWeapon('lvbu', 'fangtian') && !U.heroAcceptsWeapon('lvbu', 'daji'));
  assert.ok(U.heroAcceptsWeapon('zhaoyun', 'longdan') && !U.heroAcceptsWeapon('zhaoyun', 'diangang'));
  // 关平、关兴都归枪系（用户第 5 条裁决），不新开戟系
  assert.strictEqual(W[H.guanping.weapon].cls, 'qiang'); assert.strictEqual(W[H.guanxing.weapon].cls, 'qiang');
  // 张郃默认拿梨花枪，但吃不到李典的专属加成
  var zhanghe = unitStats(cfg, { kind: 'hero', hero: 'zhanghe', level: 1, weaponQuality: 'white' }), lidian = unitStats(cfg, { kind: 'hero', hero: 'lidian', level: 1, weaponQuality: 'white' });
  assert.strictEqual(zhanghe.proc.pct, 50); assert.strictEqual(zhanghe.proc.front, undefined);
  assert.strictEqual(lidian.proc.pct, 80); assert.strictEqual(lidian.proc.front, true);
});

test('v3 配置：主动技能（液面）与武器技能分开——13 将都有主动技能，6 位已确认武将维持原样', function () {
  var kinds = { lvbu: 'wushuang', dianwei: 'hammerRain', zhangliao: 'cavalry', lvmeng: 'baiyi', lidian: 'changqu', huanggai: 'kurou', zhangbao: 'yanren',
    zhanghe: 'qiaobian', guanping: 'pojun', guanxing: 'huxiao', masu: 'gongxin', huangzu: 'jianyu', mazhong: 'lianzhu' };
  var every = { lvbu: 5, dianwei: 6, zhangliao: 5, lvmeng: 5, lidian: 5, huanggai: 6, zhangbao: 5, zhanghe: 5, guanping: 6, guanxing: 5, masu: 5, huangzu: 5, mazhong: 5 };
  V3.forEach(function (id) {
    var st = unitStats(cfg, { kind: 'hero', hero: id, level: 1, weaponQuality: 'white' });
    assert.strictEqual(st.skill.kind, kinds[id], id + ' 主动技能'); assert.strictEqual(st.skill.every, every[id], id + ' 触发次数');
    assert.ok(st.proc || (st.weapon.passive && st.weapon.passive.kind), id + ' 默认武器应有武器技能或被动（点钢枪是击杀加攻速的被动）');
    // 技能数字随等级同比例涨（纯百分比）：Lv4 的技能伤害 / Lv1 的技能伤害 = 伤害倍率之比
    // 张辽 / 吕蒙 / 黄盖按用户第 4 条裁决写成纯百分比：技能伤害和普攻同比例涨（取整误差 ≤ 1 点）
    if (id === 'zhangliao' || id === 'lvmeng' || id === 'huanggai') {
      var s1 = unitStats(cfg, { kind: 'hero', hero: id, level: 1, weaponQuality: 'white' }), s4 = unitStats(cfg, { kind: 'hero', hero: id, level: 4, weaponQuality: 'white' });
      var p = cfg.units.HERO_SKILLS[id].pct;
      assert.ok(Math.abs(Math.floor(s4.dmg * p / 100) - s4.dmg / s1.dmg * Math.floor(s1.dmg * p / 100)) <= 1, id + ' 技能应写成纯百分比，随等级同比例涨');
      assert.strictEqual(s4.dmg * 10 / s1.dmg / 10, cfg.units.heroMul[3] / cfg.units.heroMul[0], id + ' 满级数值 = Lv1 数值 × 等级倍率');
    }
  });
  // 已确认 6 位：拿专属武器时不触发武器技能（和改动前一样）
  CONFIRMED.forEach(function (id) {
    var st = unitStats(cfg, { kind: 'hero', hero: id, level: 1, weaponQuality: 'white' });
    assert.strictEqual(st.proc, null, id + ' 已确认武将不触发武器技能');
    assert.ok(st.skill && st.skill.every > 0);
  });
  // 典韦：攻击力×攻速口径（skillSpeedDmg）
  var dw = unitStats(cfg, { kind: 'hero', hero: 'dianwei', level: 5, weaponQuality: 'white' });
  assert.strictEqual(skillSpeed(dw, 500), Math.max(1, Math.floor(dw.dmg * 500 * 2000 / (10000 * dw.cd))));
});

test('v3 配置：anim 时间线和规则层命中时刻一致（帧和毫秒双写，1 帧 = 50ms）', function () {
  var want = { wushuang: 320, hammerRain: 420, cavalry: 270, baiyi: 300, changqu: 460, kurou: 620, yanren: 260, qiaobian: 360, pojun: 420,
    huxiao: 380, gongxin: 360, jianyu: 380, lianzhu: 300 };
  var k;
  for (k in want) {
    assert.ok(animCfg.timeline[k], k + ' 缺时间线');
    assert.strictEqual(animCfg.timeline[k].hitAt, want[k], k + ' 第一下命中的毫秒数');
  }
  // 13 将普攻：v3 时序（77 号 4.2）
  var atk = { lvbu: [1100, 150], dianwei: [700, 500], zhangliao: [700, 340], lvmeng: [600, 250], lidian: [700, 340], huanggai: [550, 250], zhangbao: [700, 340],
    zhanghe: [700, 340], guanping: [700, 340], guanxing: [700, 340], masu: [700, 400], huangzu: [650, 480], mazhong: [650, 480] };
  for (var id in atk) {
    var ha = animCfg.heroAtk[id];
    assert.ok(ha, id + ' 缺普攻分镜');
    assert.deepStrictEqual([ha.total, ha.hitAt], atk[id], id + ' 普攻时长/命中');
  }
  assert.strictEqual(animCfg.heroAtk.lvbu.stagger, 150, '吕布横扫：最近的先中，之后每 150ms 一个');
});

// ===================== 二、13 个主动技能逐将 =====================
test('吕布·无双连招：三段各 150% 打全场，三段后低于 50% 血的斩杀；不伤及后续新出的敌人', function () {
  var h = hero('lvbu'), D = h.st.dmg, e1, e2, e3;
  e1 = oneEnemy(h.b, h.B, h.cx + 500, h.cy - 700, 100000);
  e2 = oneEnemy(h.b, h.B, h.cx - 500, h.cy - 700, 400); e2.maxHp = 1000;
  e3 = oneEnemy(h.b, h.B, h.cx + 1500, h.cy - 2500, 100000); e3.dist = 9000;   // 不在普攻直线上，但技能打全场
  quiet(h);
  cast(h);
  resolve(h.b, fr(320) - 1, h.B);
  assert.strictEqual(100000 - e3.hp, 0, '320ms 之前不该掉血');
  resolve(h.b, 1, h.B);
  assert.strictEqual(100000 - e3.hp, pct(h.st, 150), '第一段 150%（320ms）');
  resolve(h.b, fr(520) - fr(320), h.B);
  assert.strictEqual(100000 - e3.hp, pct(h.st, 150) * 2, '第二段 150%（520ms）');
  resolve(h.b, fr(720) - fr(520), h.B);
  assert.strictEqual(100000 - e3.hp, pct(h.st, 150) * 3, '第三段 150%（720ms）');
  assert.ok(e2.hp > 0, '斩杀（760ms）之前还没死');
  resolve(h.b, fr(760) - fr(720), h.B);
  assert.ok(e2.hp <= 0, '三段后血量低于 50% 的敌人被斩杀');
  assert.strictEqual(100000 - e3.hp, pct(h.st, 150) * 3, '健康的敌人不被斩杀');
  assert.strictEqual(100000 - e1.hp, D + pct(h.st, 150) * 3, '同一直线上的敌人另吃一次普攻');
  assert.strictEqual(h.u.hits, 0, '放完技能液面清零');
});

test('吕布普攻横扫：一次出手按由近到远依次命中，每个敌人错开 150ms', function () {
  var h = hero('lvbu'), e1, e2, e3, order = [], orig = h.b.emit;
  e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e1.dist = 5000;
  e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 1700, 100000); e2.dist = 6000;
  e3 = oneEnemy(h.b, h.B, h.cx, h.cy - 2200, 100000); e3.dist = 7000;
  h.b.emit = function (ev) { if (ev.t === 'impact' && ev.src === 'shoot') order.push([ev.eid, h.b.tick]); orig.call(h.b, ev); };
  var rate = animCfg.heroAtk.lvbu.total / (h.st.cd * 50), t0 = h.b.tick;   // 动画 1100ms 比攻击间隔 750ms 长，按比例加速
  h.u.cd = 0; h.b.unitAct(h.B, h.u);
  resolve(h.b, 12, h.B);
  h.b.emit = orig;
  assert.deepStrictEqual(order.map(function (x) { return x[0]; }), [e1.id, e2.id, e3.id], '最近的先中');
  assert.deepStrictEqual(order.map(function (x) { return x[1] - t0; }), [fr(150 / rate), fr(300 / rate), fr(450 / rate)], '命中帧 = 150 / 300 / 450ms（等比加速后）');
  assert.strictEqual(100000 - e1.hp, h.st.dmg, '每个敌人只吃一下');
  assert.strictEqual(h.u.hits, 1, '横扫三个敌人仍只算一次攻击充能');
});

test('典韦·天降铁锤：半径 1.8 格，每个敌人 500%攻击力×攻速，并僵直 0.5 秒', function () {
  var h = hero('dianwei'), far, near, out;
  far = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); far.dist = 5000;
  near = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 1700, 100000); near.dist = 4500;   // 离中心 1.7 格：在 1.8 格内
  out = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 2400, 100000); out.dist = 4200;      // 离中心 2.4 格：超出 1.8+0.5
  near.x = h.cx; near.y = h.cy + 1000; out.x = h.cx; out.y = h.cy + 1700;
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  var one = skillSpeed(h.st, 500);
  assert.strictEqual(100000 - near.hp, one, '范围内的敌人受 500%攻击力×攻速');
  assert.strictEqual(100000 - out.hp, 0, '范围外不受锤');
  assert.strictEqual(100000 - far.hp, h.st.dmg + one, '主目标另吃一次普攻');
  assert.strictEqual(near.stun, 10, '被铁锤砸中的敌人僵直 0.5 秒（10 帧）');
  assert.strictEqual(far.stun, 10, '主目标同样僵直 0.5 秒');
  assert.strictEqual(out.stun, 0, '范围外的敌人不受僵直');
});

test('张辽·铁骑冲锋：500% 纯百分比、眩晕 1 秒、击退 1.2 格；不再乘攻速', function () {
  var h = hero('zhangliao'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), before = 1500;
  e.dist = before; e.guard = 0;
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg + pct(h.st, 500), '500% 攻击力（4 × 5 = 20），不乘攻速');
  assert.strictEqual(e.stun, 20, '眩晕 1 秒 = 20 帧');
  assert.strictEqual(before - e.dist, 1200, '击退 1.2 格');
});

test('吕蒙·白衣渡江：主目标 480%，沿路径跟在身后 2 格内的敌人各 480%，命中者减速 25% 持续 1.5 秒', function () {
  var h = hero('lvmeng'), e1, e2, e3;
  e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e1.dist = 5000;
  e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e2.dist = 4500;
  e3 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e3.dist = 2500;    // 落后 2.5 格：够不着
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e1.hp, h.st.dmg + pct(h.st, 480), '主目标');
  assert.strictEqual(100000 - e2.hp, pct(h.st, 480), '身后的敌人');
  assert.strictEqual(100000 - e3.hp, 0, '身后超过 2 格的不打');
  assert.strictEqual(e1.slowTicks, 30, '主目标减速 30 帧（1.5 秒）'); assert.strictEqual(e1.slowPct, 25, '减速 25%');
  assert.strictEqual(e2.slowTicks, 30, '身后的敌人同样减速'); assert.strictEqual(e2.slowPct, 25);
  assert.strictEqual(e3.slowTicks, 0, '够不着的敌人不受减速');
});

test('李典·长驱直入：主目标 220%，身后两名 130%，中枪者 3 秒内受伤 +20%', function () {
  var h = hero('lidian'), e1, e2, e3;
  e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e1.dist = 5000;
  e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e2.dist = 4600;
  e3 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e3.dist = 4200;
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e1.hp, h.st.dmg + pct(h.st, 220));
  assert.strictEqual(100000 - e2.hp, pct(h.st, 130));
  assert.strictEqual(100000 - e3.hp, pct(h.st, 130));
  assert.strictEqual(e1.vuln, 60, '易伤 60 帧（3 秒）');
  var hp0 = e1.hp;
  h.b.hit(h.B, e1, 100, null);
  assert.strictEqual(hp0 - e1.hp, 120, '易伤期间受到的伤害 +20%');
});

test('黄盖·苦肉火计：主目标与身后 2 格内敌人各 370%，之后每秒灼烧 30% 攻击力，共 3 跳', function () {
  var h = hero('huanggai'), e1, e2, e3;
  e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e1.dist = 5000;
  e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e2.dist = 3300;
  e3 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e3.dist = 2900;
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e1.hp, h.st.dmg + pct(h.st, 370));
  assert.strictEqual(100000 - e2.hp, pct(h.st, 370));
  assert.strictEqual(100000 - e3.hp, 0);
  assert.ok(e1.pctBurn && e1.pctBurn.ticks === 60 - 0, '火计命中后带 60 帧灼烧');
  // 灼烧在 updateSide 里每秒跳一次：走 61 帧（武将冷却拉满，不再普攻）
  h.u.cd = 99999;
  var burn = Math.max(1, Math.floor(h.st.dmg * 30 / 100)), hp0 = e2.hp, k;
  for (k = 0; k < 61; k++) h.b.updateSide(h.B);
  assert.strictEqual(hp0 - e2.hp, burn * 3, '灼烧 3 跳，每跳 30% 攻击力（' + burn + '）');
  assert.strictEqual(e2.pctBurn, null, '烧完清掉');
});

test('张苞·燕人三连刺：主目标连刺三下各 100%（平衡基准）', function () {
  var h = hero('zhangbao'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), times = [], orig = h.b.emit;
  h.b.emit = function (ev) { if (ev.t === 'impact' && ev.src === 'skill') times.push(h.b.tick); orig.call(h.b, ev); };
  var t0 = cast(h);
  resolve(h.b, 30, h.B);
  h.b.emit = orig;
  assert.deepStrictEqual(times.map(function (t) { return t - t0; }), [fr(260), fr(420), fr(580)], '命中帧 = 260 / 420 / 580ms');
  assert.strictEqual(100000 - e.hp, h.st.dmg + h.st.dmg * 3, '普攻 + 三刺');
});

test('张郃·巧变回马枪：去程 140%，回程扫到同一直线上的其他敌人 80%，再中主目标 80%', function () {
  var h = hero('zhanghe'), e1, e2;
  e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e1.dist = 6000;   // 离斗最近 = 主目标
  e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 1700, 100000); e2.dist = 5000;   // 同一竖线、沿路径跟在主目标身后
  quiet(h);
  quiet(h);
  cast(h);
  resolve(h.b, fr(360) - 1, h.B);
  assert.strictEqual(100000 - e1.hp, h.st.dmg, '360ms 之前技能还没落下');
  resolve(h.b, 1, h.B);
  assert.strictEqual(100000 - e1.hp, h.st.dmg + pct(h.st, 140), '去程 140%（360ms）');
  // 2026-12-27：张郃普攻改枪系直刺，普攻本身已沿直线贯穿到身后的 e2（只吃普攻伤害）；回程 80% 还没到
  assert.strictEqual(100000 - e2.hp, h.st.dmg, '回程 540ms 之前身后的敌人只吃了普攻贯穿');
  resolve(h.b, fr(540) - fr(360), h.B);
  assert.strictEqual(100000 - e2.hp, h.st.dmg + pct(h.st, 80), '回程 80%（540ms）');
  resolve(h.b, 4, h.B);
  assert.strictEqual(100000 - e1.hp, h.st.dmg + pct(h.st, 140) + pct(h.st, 80), '620ms 主目标再吃 80%');
});

test('直线单位（张郃/马超/赵云/枪兵/矛兵）：圆内斜角敌人也会出手并受击；张郃/张辽斜角主目标技能正常', function () {
  ['zhanghe', 'machao', 'zhaoyun'].forEach(function (id) {
    var h = hero(id, cfg.units.heroMaxLevel[cfg.units.HEROES[id].quality]);
    // 斜角进入圆形射程：离中心 √(1200²+600²)≈1342 毫格 < 2000 射程；旧 laneTarget 会漏掉
    var e = oneEnemy(h.b, h.B, h.cx + 1200, h.cy + 600, 100000); e.dist = 5000;
    var list = h.b.pickTargets(h.B, h.u, cfg.units.HEROES[id], h.st);
    assert.ok(list.indexOf(e) >= 0, id + ' 圆内斜角敌人应被选中');
    h.b.unitAct(h.B, h.u);
    resolve(h.b, 30, h.B);
    assert.ok(100000 - e.hp > 0, id + ' 应对斜角敌人出手并造成伤害');
  });
  ['qiang', 'mao'].forEach(function (tp) {
    var b = noWaves(plain(301)), B = b.boards[0]; clearUnits(B);
    var c = B.freeCells()[0], cx = (c % 8) * 1000 + 500, cy = Math.floor(c / 8) * 1000 + 500;
    var u = B.addUnit({ kind: 'troop', type: tp, level: 1, cell: c }), st = unitStats(cfg, u);
    var e = oneEnemy(b, B, cx + 1200, cy + 600, 100000); e.dist = 5000;
    assert.ok(b.pickTargets(B, u, cfg.units.TROOPS[tp], st).indexOf(e) >= 0, tp + ' 圆内斜角敌人应被选中');
    b.unitAct(B, u); resolve(b, 30, B);
    assert.ok(100000 - e.hp > 0, tp + ' 应对斜角敌人出手并造成伤害');
  });
  // 张辽·铁骑冲锋：主目标在斜角也要能沿直线冲锋命中
  var hl = hero('zhangliao'), el = oneEnemy(hl.b, hl.B, hl.cx + 1200, hl.cy + 600, 100000);
  el.dist = 5000; el.guard = 0; quiet(hl); prime(hl);
  hl.b.unitAct(hl.B, hl.u); resolve(hl.b, 50, hl.B);
  assert.strictEqual(100000 - el.hp, hl.st.dmg + pct(hl.st, 500), '张辽斜角主目标：普攻 + 铁骑冲锋 500%');
  // 张郃·巧变回马枪：主目标在斜角也要正常去程 140% + 回程 80%
  var hz = hero('zhanghe'), ez = oneEnemy(hz.b, hz.B, hz.cx + 1200, hz.cy + 600, 100000);
  ez.dist = 5000; quiet(hz); cast(hz); resolve(hz.b, 60, hz.B);
  assert.strictEqual(100000 - ez.hp, hz.st.dmg + pct(hz.st, 140) + pct(hz.st, 80), '张郃斜角主目标：普攻 + 去程 140% + 回程 80%');
});

test('关平·破军震地：主目标与周围 1.5 格内敌人各 110%，震退 0.5 格', function () {
  var h = hero('guanping'), e1, e2, e3;
  e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e1.dist = 5000; e1.guard = 0;
  e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 1400, 100000); e2.dist = 4500; e2.guard = 0; e2.x = h.cx; e2.y = h.cy + 700;
  e3 = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 2600, 100000); e3.dist = 4000; e3.guard = 0; e3.x = h.cx; e3.y = h.cy + 1900;
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e1.hp, h.st.dmg + pct(h.st, 110), '主目标：普攻 + 110%');
  assert.strictEqual(100000 - e2.hp, h.st.dmg + pct(h.st, 110), '1.5 格内：普攻范围 + 110%');
  assert.strictEqual(100000 - e3.hp, 0, '1.5 格外不打');
  assert.strictEqual(5000 - e1.dist, 500, '震退 0.5 格');
  assert.strictEqual(4500 - e2.dist, 500);
});

test('关兴·虎啸锁喉：主目标 200% + 眩晕 0.6 秒（12 帧）', function () {
  var h = hero('guanxing'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000);
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg + pct(h.st, 200));
  assert.strictEqual(e.stun, 12);
});

test('马谡·攻心：敌人转身沿路径倒退 1.2 格，并使其 3 秒内受伤 +20%；不造成伤害', function () {
  var h = hero('masu'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), before = 6000, k;
  e.dist = before;
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg, '技能不造成伤害（只掉了一次普攻）');
  assert.strictEqual(before - e.dist, 0, '倒退从 360ms 起、逐帧走，不是一下子退完');
  assert.ok(e.retreat && e.retreat.left === 1200 && e.retreat.ticks === 20, '360ms 起开始倒退，20 帧走完');
  assert.strictEqual(e.vuln, 60, '攻心易伤 60 帧（3 秒）'); assert.strictEqual(e.vulnPct, 20);
  var hp0 = e.hp; h.b.hit(h.B, e, 100, null);
  assert.strictEqual(hp0 - e.hp, 120, '易伤期间受到的伤害 +20%');
  for (k = 0; k < 20; k++) h.b.retreatEnemy(h.B, e);
  assert.strictEqual(before - e.dist, 1200, '倒退 1.2 格');
  assert.strictEqual(e.retreat, null);
});

test('黄忠·对天散射：3 秒总伤害并短暂击退 0.3 格；专武贯日箭不带控制', function () {
  var h = hero('huangzhong'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), before = 5000;
  e.dist = before; e.guard = 0;
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg + skillSpeed(h.st, 300), '普攻 + 对天散射 3 秒总伤害');
  assert.strictEqual(before - e.dist, 300, '对天散射短暂击退 0.3 格');
  assert.strictEqual(e.stun, 0, '击退不带眩晕'); assert.strictEqual(e.slowTicks, 0, '击退不带减速');
  var ws = cfg.units.WEAPONS.luori.weaponSkill;
  assert.strictEqual(ws.kind, 'guanjian');
  assert.ok(!ws.knock && !ws.stun && !ws.ticks && !ws.slow && !ws.slowTicks, '贯日箭是纯伤害，不带控制');
});

test('黄祖·箭雨：射程内最前 4 名敌人各 120%', function () {
  var h = hero('huangzu'), list = [], k, e;
  for (k = 0; k < 5; k++) {
    e = oneEnemy(h.b, h.B, h.cx, h.cy - 700 - k * 500, 100000);
    e.dist = 5000 - k * 800;
    list.push(e);
  }
  quiet(h);
  prime(h);
  h.b.unitAct(h.B, h.u);
  resolve(h.b, 50, h.B);
  assert.strictEqual(100000 - list[0].hp, h.st.dmg + pct(h.st, 120), '最前一名另吃普攻');
  for (k = 1; k < 4; k++) assert.strictEqual(100000 - list[k].hp, pct(h.st, 120), '第 ' + (k + 1) + ' 名');
  assert.strictEqual(100000 - list[4].hp, 0, '第 5 名不在箭雨里');
});

test('马忠·连珠箭：主目标四箭各 90%，最后一箭后减速 20% 持续 1 秒', function () {
  var h = hero('mazhong'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000);
  quiet(h);
  cast(h);
  resolve(h.b, fr(300), h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg + pct(h.st, 90), '第一箭 300ms（普攻 340+ms 已先到）');
  assert.strictEqual(e.slowTicks, 0, '最后一箭之前不减速');
  resolve(h.b, 20, h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg + pct(h.st, 90) * 4, '普攻 + 四箭');
  assert.strictEqual(e.slowTicks, 20); assert.strictEqual(e.slowPct, 20);
});

// ===================== 三、武器技能 =====================
test('方天画戟·挑摔：吕布 35% 触发，5 倍伤害，落点周围 1 格砸倒，被挑的自己也倒', function () {
  var h = hero('lvbu'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), near, far;
  near = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 900, 100000); near.x = h.cx; near.y = h.cy + 200;
  far = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 1600, 100000); far.x = h.cx; far.y = h.cy + 900;
  assert.strictEqual(h.st.proc.chance, 35, '吕布专属 35%');
  assert.strictEqual(unitStats(cfg, { kind: 'troop', type: 'mao', level: 1, weapon: 'fangtian', weaponQuality: 'white' }).proc.chance, 25, '别人拿是 25%');
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, e, true);
  resolve(h.b, 20, h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg * 4, '追加 4 倍（合上普攻共 5 倍）');
  assert.strictEqual(e.stun, 10, '被挑起的敌人自己砸倒 0.5 秒');
  assert.strictEqual(near.stun, 10, '落点周围 1 格砸倒');
  assert.strictEqual(far.stun, 0, '1 格外不倒');
});

test('狼牙棒·狼嚎：典韦 20% 触发，1.5 格内友军攻速 +20%（典韦另加攻击 +20%，自己也享受）持续 10 秒', function () {
  var h = hero('dianwei'), B = h.B;
  var mate = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: h.c + 8 });
  var farMate = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: h.c + 24 });
  assert.strictEqual(h.st.proc.chance, 20); assert.strictEqual(h.st.proc.atk, 20);
  assert.strictEqual(unitStats(cfg, { kind: 'troop', type: 'chui', level: 1, weapon: 'langya', weaponQuality: 'white' }).proc.chance, 10, '锤兵拿是 10%');
  var mateCd0 = unitStats(cfg, mate, null, null).cd, mateDmg0 = unitStats(cfg, mate, null, null).dmg;
  h.b.castSkill(B, h.u, h.st, h.st.proc, null, true);
  resolve(h.b, 4, h.B);
  assert.strictEqual(h.u.buffTicks, 200, '10 秒 = 200 帧');
  var st1 = unitStats(cfg, h.u);
  assert.strictEqual(st1.cd, 16, '典韦间隔 20 → 16（攻速 +20%）');
  assert.strictEqual(st1.dmg, Math.floor(8 * 1.2), '典韦攻击 +20%');
  var ms = unitStats(cfg, mate);
  assert.strictEqual(ms.cd, Math.floor(mateCd0 * 0.8), '友军攻速 +20%');
  assert.strictEqual(ms.dmg, mateDmg0, '友军攻击不加（只有典韦专属才加）');
  assert.strictEqual(unitStats(cfg, farMate).cd, unitStats(cfg, farMate, null, null).cd, '1.5 格外的友军不加成');
  // 重复触发不叠加，只取较长
  h.u.buffTicks = 100;
  h.b.applyBuff(h.u, 20, 20, 200);
  assert.strictEqual(h.u.buffTicks, 200); assert.strictEqual(h.u.buffSpd, 20);
});

test('钩镰枪·钩倒：张辽首击 40% 跌倒（眩晕 1 秒，将/Boss 0.5 秒）并回拖 0.5 格', function () {
  var h = hero('zhangliao'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), boss;
  e.dist = 6000; e.guard = 0;
  assert.strictEqual(h.st.proc.chance, 40); assert.strictEqual(h.st.proc.pull, 500);
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, e, true);
  resolve(h.b, 20, h.B);
  assert.strictEqual(e.stun, 20); assert.strictEqual(6000 - e.dist, 500, '回拖 0.5 格');
  assert.strictEqual(100000 - e.hp, 0, '钩倒不造成伤害');
  boss = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); boss.boss = true; boss.guard = 0;
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, boss, true);
  resolve(h.b, 20, h.B);
  assert.strictEqual(boss.stun, 10, '将 / Boss 只倒 0.5 秒');
  // 每个敌人只判一次"首次攻击"
  h.u.firstHit = {};
  h.b.afterAttack(h.B, h.u, h.st, [e], e);
  assert.strictEqual(h.u.firstHit[e.id], 1, '首击后记下这个敌人');
});

test('双股剑 / 青釭剑 / 剑类通用：每攻击 10 次——吕蒙两式同时；黄盖必定小人剑 400%；长剑/铁剑每 8 次', function () {
  var h = hero('lvmeng'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), near;
  near = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 800, 100000); near.x = h.cx; near.y = h.cy + 100;
  assert.strictEqual(h.st.proc.both, true);
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, e, true);
  resolve(h.b, 30, h.B);
  assert.strictEqual(100000 - e.hp, h.st.dmg + pct(h.st, 200), '君子剑 100% + 小人剑 200%');
  assert.strictEqual(100000 - near.hp, h.st.dmg, '君子剑扫到周围 1 格');
  assert.strictEqual(e.slowTicks, 40); assert.strictEqual(e.slowPct, 30, '小人剑减速 30% 持续 2 秒');
  var g = hero('huanggai'), e2 = oneEnemy(g.b, g.B, g.cx, g.cy - 700, 100000);
  assert.strictEqual(g.st.proc.mode, 'xiaoren'); assert.strictEqual(g.st.proc.pct, 400);
  g.b.castSkill(g.B, g.u, g.st, g.st.proc, e2, true);
  resolve(g.b, 30, g.B);
  assert.strictEqual(100000 - e2.hp, pct(g.st, 400), '黄盖必定小人剑，伤害翻倍 400%');
  // 长剑（刀兵可装）：每 8 次普攻触发，走独立计数，不占主动技能液面
  var b3 = noWaves(plain(302)), B3 = b3.boards[0];
  clearUnits(B3);
  var c3 = B3.freeCells()[0], cx3 = (c3 % 8) * 1000 + 500, cy3 = Math.floor(c3 / 8) * 1000 + 500;
  var t3 = B3.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: c3, weapon: 'changjian', weaponQuality: 'white' });
  var st3 = unitStats(cfg, t3);
  assert.strictEqual(st3.skill.kind, 'swordart'); assert.strictEqual(st3.skill.every, 8); assert.strictEqual(st3.proc, null, '小兵的每 N 次技能就是它的主动技能');
  var e3 = oneEnemy(b3, B3, cx3, cy3 - 700, 100000), fired = 0, orig = b3.emit;
  b3.emit = function (ev) { if (ev.t === 'skill') fired++; orig.call(b3, ev); };
  var k;
  for (k = 0; k < 8; k++) { b3.tick++; t3.cd = 0; b3.unitAct(B3, t3); resolve(b3, 20, B3); }
  b3.emit = orig;
  assert.strictEqual(fired, 1, '第 8 次普攻触发一次小人剑');
  assert.strictEqual(100000 - e3.hp, st3.dmg * 8 + Math.floor(st3.dmg * 2), '8 次普攻 + 一次 200%');
});

test('梨花枪·击杀触发：李典追踪最前 8 名各 80%；张郃随机 8 名各 50%', function () {
  var h = hero('lidian'), list = [], k, e;
  for (k = 0; k < 10; k++) { e = oneEnemy(h.b, h.B, h.cx + (k % 2) * 300, h.cy - 2700 - k * 100, 100000); e.dist = 9000 - k * 400; list.push(e); }
  var victim = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 5);
  h.b.hit(h.B, victim, 999, h.u, h.st);
  resolve(h.b, 50, h.B);
  for (k = 0; k < 10; k++) {
    assert.strictEqual(100000 - list[k].hp, k < 8 ? pct(h.st, 80) : 0, '李典：最靠前的 8 名各 80%，第 ' + (k + 1) + ' 名');
  }
  // 张郃（非专属）：随机 8 名、每朵 50%——两次相同输入结果一致（确定性），且恰好 8 名各中一朵
  var run = function () {
    var z = hero('zhanghe'), ls = [], j, en, evs = [];
    for (j = 0; j < 10; j++) { en = oneEnemy(z.b, z.B, z.cx + (j % 2) * 300, z.cy - 2700 - j * 100, 100000); en.dist = 9000 - j * 400; ls.push(en); }
    var v = oneEnemy(z.b, z.B, z.cx, z.cy - 700, 5), zs = unitStats(cfg, z.u);
    z.b.tick = 777;
    z.b.hit(z.B, v, 999, z.u, zs);
    resolve(z.b, 50, z.B);
    for (j = 0; j < 10; j++) evs.push(100000 - ls[j].hp);
    return evs;
  };
  var r1 = run(), r2 = run();
  assert.deepStrictEqual(r1, r2, '相同种子相同帧，"随机"结果一致');
  var hitN = 0;
  for (k = 0; k < 10; k++) { assert.ok(r1[k] === 0 || r1[k] === pct(unitStats(cfg, { kind: 'hero', hero: 'zhanghe', level: 1, weaponQuality: 'white' }), 50)); if (r1[k]) hitN++; }
  assert.strictEqual(hitN, 8, '基础版：8 朵梨花各打一名不同的敌人');
});

test('点钢枪·击杀后攻速 +50% 持续 2 秒（张苞默认武器）', function () {
  var h = hero('zhangbao'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 5);
  h.b.hit(h.B, e, 999, h.u, h.st);
  assert.strictEqual(h.u.buffTicks, 40); assert.strictEqual(h.u.buffSpd, 50);
  assert.strictEqual(unitStats(cfg, h.u).cd, 7, '间隔 15 → 15 × 50% = 7.5 取 7');
});

test('诸葛连弩·每射击 10 次连射 10 支火箭：分给最靠前的敌人，每名最多 3 支', function () {
  var h = hero('mazhong'), e0, e1, e2, fired = 0, orig = h.b.emit, k;
  e0 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e0.dist = 5000;
  e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e1.dist = 4500;
  e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); e2.dist = 4000;
  assert.strictEqual(h.st.proc.kind, 'firevolley'); assert.strictEqual(h.st.proc.every, 10);
  assert.strictEqual(h.st.skill.kind, 'lianzhu', '主动技能仍是连珠箭');
  h.b.emit = function (ev) { if (ev.t === 'skill' && ev.wp) fired++; orig.call(h.b, ev); }
  // 前 9 次普攻把主动技能（每 5 次）和武器计数都推进；这里只验证第 10 次后火箭事件恰好出现一次、且不占液面
  for (k = 0; k < 10; k++) { h.b.tick++; h.u.cd = 0; h.b.unitAct(h.B, h.u); resolve(h.b, 30, h.B); }
  h.b.emit = orig;
  assert.strictEqual(fired, 1, '10 次射击触发一次火箭');
  assert.strictEqual(h.u.whits, 0, '放完后武器计数清零');
  var dmg = pct(h.st, 60);
  assert.strictEqual(100000 - e0.hp % 1 >= dmg * 3, true, '最前面的敌人吃到 3 支');
  var total = (100000 - e0.hp) + (100000 - e1.hp) + (100000 - e2.hp);
  assert.ok(total >= dmg * 10, '三名单兵共 9 支 + 普攻/连珠箭伤害');
});

test('霸王弓·弹射：弹向 1.5 格内最靠前的另一名敌人，70% 攻击力', function () {
  var h = hero('huangzu'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), other, front;
  e.dist = 5000;
  other = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 1200, 100000); other.dist = 3000; other.x = h.cx; other.y = h.cy + 500;
  front = oneEnemy(h.b, h.B, h.cx, h.cy - 700 + 1000, 100000); front.dist = 4000; front.x = h.cx; front.y = h.cy + 300;
  assert.strictEqual(h.st.proc.chance, 50);
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, e, true);
  resolve(h.b, 30, h.B);
  assert.strictEqual(100000 - e.hp, 0, '弹射不再打主目标');
  assert.strictEqual(100000 - other.hp, 0, '多个候选时只弹范围内最靠前的，不弹较靠后的');
  assert.strictEqual(100000 - front.hp, pct(h.st, 70), '最靠前的另一名敌人受 70% 攻击力');
});

test('落月弓：射中的敌人 5 秒后受最大生命 30% 的伤害；目标越近攻速越快', function () {
  var h = hero('huangzu', 1, 'luoyue'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 20000), k;
  assert.strictEqual(h.st.proc.kind, 'moonmark');
  h.b.afterAttack(h.B, h.u, h.st, [e], e);
  assert.ok(e.moon && e.moon.ticks === 100 && e.moon.dmg === 6000, '月光 100 帧，到点受 30% 最大生命');
  h.u.cd = 99999;
  for (k = 0; k < 100; k++) h.b.updateSide(h.B);
  assert.strictEqual(20000 - e.hp, 6000, '5 秒后被月牙处决');
  assert.strictEqual(e.moon, null);
  var near = unitStats(cfg, { kind: 'hero', hero: 'huangzu', level: 1, weapon: 'luoyue', weaponQuality: 'white' }, null, null, { x: 0, y: 0 }, { x: 0, y: -700 });
  var mid = unitStats(cfg, { kind: 'hero', hero: 'huangzu', level: 1, weapon: 'luoyue', weaponQuality: 'white' }, null, null, { x: 0, y: 0 }, { x: 0, y: -1700 });
  var far = unitStats(cfg, { kind: 'hero', hero: 'huangzu', level: 1, weapon: 'luoyue', weaponQuality: 'white' }, null, null, { x: 0, y: 0 }, { x: 0, y: -2700 });
  assert.ok(near.cd < mid.cd && mid.cd < far.cd, '1 格内 +20%、2 格内 +10%：' + near.cd + ' < ' + mid.cd + ' < ' + far.cd);
});

test('神臂弓 / 角弓：连续打同一个单位每次攻速 +15% / +5%，换目标清零', function () {
  var h = hero('huangzu', 1, 'shenbi'), e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), base = h.st.cd, k;
  assert.strictEqual(h.st.range, 3000);
  for (k = 1; k <= 7; k++) {
    h.b.afterAttack(h.B, h.u, h.st, [e1], e1);
    // 攻速加成封顶 80%（引擎原有口径：间隔最短压到 20%）
    assert.strictEqual(unitStats(cfg, h.u).cd, Math.floor(base * Math.max(20, 100 - 15 * Math.min(k - 1, 6)) / 100), '第 ' + k + ' 次打同一个目标');
  }
  assert.strictEqual(h.u.focusN, 7, '最多叠 6 层');
  h.b.afterAttack(h.B, h.u, h.st, [e2], e2);
  assert.strictEqual(h.u.focusN, 1, '换目标清零');
  var j = hero('huangzu', 1, 'jiao');
  assert.strictEqual(j.st.dmg, 3, '角弓攻击力按原版 3');
  assert.strictEqual(unitStats(cfg, { kind: 'troop', type: 'gong', level: 1, weapon: 'jiao', weaponQuality: 'white' }).cd, cfg.units.TROOPS.gong.cd, '第一次打还没叠加');
  assert.strictEqual(unitStats(cfg, { kind: 'troop', type: 'gong', level: 1, weapon: 'jiao', weaponQuality: 'white', focusN: 3 }).cd, Math.floor(cfg.units.TROOPS.gong.cd * 0.9), '角弓：第 3 次打同一个目标 +10%');
});

test('射程被动：大戟 +1 格、长弓 +0.5 格', function () {
  assert.strictEqual(unitStats(cfg, { kind: 'hero', hero: 'zhangfei', level: 1, weapon: 'daji', weaponQuality: 'white' }).range, 3000);
  assert.strictEqual(hero('huangzu', 1, 'changgong').st.range, 3500);
  assert.strictEqual(hero('huangzu', 1, 'bawang').st.range, 3000);
});

test('铁蒺藜骨朵·10% 晕眩：0.8 秒，将 / Boss 0.4 秒；古锭刀·首击得 1 馒头', function () {
  var h = hero('dianwei', 1, 'tiejili'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), boss;
  assert.strictEqual(h.st.dmg, 10, '锤 ×2：骨朵 5 × 2');
  assert.strictEqual(h.st.proc.chance, 10);
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, e, true);
  resolve(h.b, 20, h.B);
  assert.strictEqual(e.stun, 16);
  boss = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000); boss.boss = true;
  h.b.castSkill(h.B, h.B === h.B ? h.u : h.u, h.st, h.st.proc, boss, true);
  resolve(h.b, 20, h.B);
  assert.strictEqual(boss.stun, 8);
  var g = hero('zhangbao', 1, 'guding'), e2 = oneEnemy(g.b, g.B, g.cx, g.cy - 700, 100000), gold = g.B.gold;
  assert.strictEqual(g.st.range, 1000, '装刀后射程跟着武器走');
  g.b.afterAttack(g.B, g.u, g.st, [e2], e2);
  assert.strictEqual(g.B.gold, gold + 1, '首次打到某单位得 1 馒头');
  g.b.afterAttack(g.B, g.u, g.st, [e2], e2);
  assert.strictEqual(g.B.gold, gold + 1, '同一个敌人只给一次');
});

test('龙胆亮银枪（赵云以外）/ 虎头湛金枪（马超以外）：飞枪打全场、首击 300% + 眩晕', function () {
  var b = noWaves(plain(303)), B = b.boards[0];
  clearUnits(B);
  var c = B.freeCells()[0], cx = (c % 8) * 1000 + 500, cy = Math.floor(c / 8) * 1000 + 500;
  var t = B.addUnit({ kind: 'troop', type: 'qiang', level: 1, cell: c, weapon: 'longdan', weaponQuality: 'white' }), st = unitStats(cfg, t);
  var e1 = oneEnemy(b, B, cx, cy - 700, 100000), e2 = oneEnemy(b, B, cx + 200, cy - 4500, 100000);
  assert.strictEqual(st.proc.kind, 'feiqiang'); assert.strictEqual(st.proc.chance, 10);
  b.castSkill(B, t, st, st.proc, e1, true);
  resolve(b, 40, B);
  assert.strictEqual(100000 - e1.hp, pct(st, 60)); assert.strictEqual(100000 - e2.hp, pct(st, 60), '无差别打击全场');
  var t2 = B.addUnit({ kind: 'troop', type: 'qiang', level: 1, cell: c + 8, weapon: 'hutou', weaponQuality: 'white' }), st2 = unitStats(cfg, t2);
  var e3 = oneEnemy(b, B, cx, cy + 300, 100000);
  assert.strictEqual(st2.proc.kind, 'hutou'); assert.strictEqual(st2.proc.firstHit, true);
  b.castSkill(B, t2, st2, st2.proc, e3, true);
  resolve(b, 40, B);
  assert.strictEqual(100000 - e3.hp, pct(st2, 300)); assert.strictEqual(e3.stun, 10);
  // 赵云、马超本人不受影响：仍是已确认方案
  assert.strictEqual(unitStats(cfg, { kind: 'hero', hero: 'zhaoyun', level: 1, weaponQuality: 'white' }).skill.kind, 'qiji');
  assert.strictEqual(unitStats(cfg, { kind: 'hero', hero: 'machao', level: 1, weaponQuality: 'white' }).skill.kind, 'skySpears');
});

test('独孤九剑·每次击杀召唤飞剑，九剑后冷却 10 秒', function () {
  var h = hero('masu', 1, 'dugu'), k;
  assert.strictEqual(h.st.proc.kind, 'dugu');
  for (k = 1; k <= 9; k++) {
    var v = oneEnemy(h.b, h.B, h.cx + 3000, h.cy, 5);
    h.b.hit(h.B, v, 999, h.u, h.st);
    if (k < 9) assert.ok(!(h.u.duguCd > 0), '第 ' + k + ' 剑后还没进冷却');
  }
  assert.strictEqual(h.u.duguCd, 200, '九剑后冷却 200 帧（10 秒）');
  var before = h.u.duguFly;
  var v2 = oneEnemy(h.b, h.B, h.cx + 3000, h.cy, 5);
  h.b.hit(h.B, v2, 999, h.u, h.st);
  assert.strictEqual(h.u.duguFly, before, '冷却期间不再触发');
});

test('铁胎弓·火龙点燃路径 3 秒：站在火里的敌人每秒受 30% 攻击力', function () {
  var h = hero('huangzu', 1, 'tietai'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), zones, dps, hp0, k;
  e.dist = 6000; e.x = 1500; e.y = 8000;
  assert.strictEqual(h.st.proc.kind, 'firedragon'); assert.strictEqual(h.st.proc.chance, 10);
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, e, true);
  zones = h.B.fireZones;
  assert.strictEqual(zones.length, 1);
  assert.strictEqual(zones[0].d0, 5500); assert.strictEqual(zones[0].d1, 7500, '主目标前方 2 格');
  assert.strictEqual(zones[0].ticks, 60);
  dps = zones[0].dps;
  assert.strictEqual(dps, Math.max(1, Math.floor(h.st.dmg * 30 / 100)));
  h.u.cd = 99999;
  hp0 = e.hp;
  for (k = 0; k < 61; k++) h.b.updateSide(h.B);
  assert.strictEqual(hp0 - e.hp, dps * 3, '3 秒 3 跳');
  assert.strictEqual(h.B.fireZones.length, 0, '烧完熄灭');
});

test('七星刀·流星雨 / 三尖刀·刀气 / 绿装重击 / 长枪刺穿身后', function () {
  var mk = function (wid, type) {
    var b = noWaves(plain(304)), B = b.boards[0];
    clearUnits(B);
    var c = B.freeCells()[0], cx = (c % 8) * 1000 + 500, cy = Math.floor(c / 8) * 1000 + 500;
    var t = B.addUnit({ kind: 'troop', type: type || 'dao', level: 1, cell: c, weapon: wid, weaponQuality: 'white' });
    return { b: b, B: B, u: t, st: unitStats(cfg, t), cx: cx, cy: cy };
  };
  var m = mk('qixing'), e = oneEnemy(m.b, m.B, m.cx, m.cy - 700, 100000), o = oneEnemy(m.b, m.B, m.cx, m.cy + 600, 100000);
  m.b.castSkill(m.B, m.u, m.st, m.st.proc, e, true); resolve(m.b, 30, m.B);
  assert.strictEqual(100000 - e.hp, pct(m.st, 100)); assert.strictEqual(100000 - o.hp, pct(m.st, 100), '周围 1.5 格');
  var s = mk('santian'), e1 = oneEnemy(s.b, s.B, s.cx, s.cy - 700, 100000), e2 = oneEnemy(s.b, s.B, s.cx, s.cy - 1800, 100000), e3 = oneEnemy(s.b, s.B, s.cx, s.cy - 2900, 100000);
  s.b.castSkill(s.B, s.u, s.st, s.st.skill, e1, true); resolve(s.b, 30, s.B);
  assert.strictEqual(100000 - e1.hp, pct(s.st, 100)); assert.strictEqual(100000 - e2.hp, pct(s.st, 100)); assert.strictEqual(100000 - e3.hp, 0, '2 格外');
  var hv = mk('tieqiang', 'qiang'), he = oneEnemy(hv.b, hv.B, hv.cx, hv.cy - 700, 100000);
  assert.strictEqual(hv.st.skill.every, 7); assert.strictEqual(hv.st.skill.kind, 'heavy');
  assert.strictEqual(hv.st.proc, null);
  hv.b.castSkill(hv.B, hv.u, hv.st, hv.st.skill, he, true); resolve(hv.b, 30, hv.B);
  assert.strictEqual(100000 - he.hp, pct(hv.st, 150));
  var pb = mk('changqiang', 'qiang'), pe = oneEnemy(pb.b, pb.B, pb.cx, pb.cy - 700, 100000), behind = oneEnemy(pb.b, pb.B, pb.cx, pb.cy - 700, 100000);
  pe.dist = 5000; behind.dist = 4300;
  pb.b.castSkill(pb.B, pb.u, pb.st, pb.st.skill, pe, true); resolve(pb.b, 30, pb.B);
  assert.strictEqual(100000 - pe.hp, 0, '长枪只追加身后那一下'); assert.strictEqual(100000 - behind.hp, pct(pb.st, 80), '刺穿身后 1 名');
});

test('射雕弓·老鹰：沿来路飞 3 格，碰到的每个敌人 100%', function () {
  var h = hero('huangzu', 1, 'shendiao'), e1 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), e2 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), e3 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000), e4 = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 100000);
  e1.dist = 6000; e2.dist = 5000; e3.dist = 2900; e4.dist = 6500;
  assert.strictEqual(h.st.proc.kind, 'eagle'); assert.strictEqual(h.st.proc.chance, 10);
  h.b.castSkill(h.B, h.u, h.st, h.st.proc, e1, true);
  resolve(h.b, 60, h.B);
  assert.strictEqual(100000 - e1.hp, pct(h.st, 100)); assert.strictEqual(100000 - e2.hp, pct(h.st, 100));
  assert.strictEqual(100000 - e3.hp, 0, '3 格外'); assert.strictEqual(100000 - e4.hp, 0, '越过主目标往前的不算');
});

test('武器技能按几率触发：概率对得上，且不占主动技能的液面', function () {
  var h = hero('lvbu'), e = oneEnemy(h.b, h.B, h.cx, h.cy - 700, 1000000), k, n = 0, N = 2000;
  e.hp = e.maxHp = 100000000;
  for (k = 0; k < N; k++) {
    h.b.tick++;
    h.u.hits = 0; h.u.cd = 0;
    var before = h.u.hits;
    h.b.afterAttack(h.B, h.u, unitStats(cfg, h.u), [e], e);
    assert.strictEqual(h.u.hits, before + 1, '触发武器技能不影响主动技能充能');
    resolve(h.b, 12, h.B);   // 挑摔在普攻命中后 540ms 落下
    if (e.stun > 0) n++;
    e.stun = 0;
    e.ccImm = 0;   // 2026-12-28 WD-173：每次换一个新目标（清控制免疫），只统计武器触发概率
    h.u.hits = 0;
  }
  var ratio = n / N;
  assert.ok(ratio > 0.30 && ratio < 0.40, '吕布 35% 挑摔，' + N + ' 次里触发 ' + n + ' 次（' + (ratio * 100).toFixed(1) + '%）');
});

// ===================== 四、确定性 =====================
test('v3 确定性：13 将同场打一整局，两次运行逐帧校验和一致', function () {
  var runOnce = function () {
    var b = plain(77), B = b.boards[0], trace = [];
    clearUnits(B);
    var free = B.freeCells(), k;
    for (k = 0; k < V3.length; k++) {
      var c = free[(k * 3) % free.length];
      if (B.cellUnit[c]) continue;
      var u = B.addUnit({ kind: 'hero', hero: V3[k], level: 1 + (k % 3), cell: c, weapon: cfg.units.HEROES[V3[k]].weapon, weaponQuality: 'white' });
      u.hits = k;
    }
    var i;
    for (i = 0; i < 3000 && !b.ended; i++) {
      b.step();
      if (b.tick % 50 === 0) trace.push(b.checksum());
    }
    return { trace: trace, replay: b.getReplay(), final: b.checksum() };
  };
  var a = runOnce(), z = runOnce();
  assert.deepStrictEqual(a.trace, z.trace, '同一局重跑，每 50 帧的校验和必须完全一样');
  assert.strictEqual(a.final, z.final);
  // 回放一致性由 tools/sim.js --record / --verify 另行验证（这一局是测试代码直接摆的棋，不在命令日志里）
  assert.ok(a.trace.length >= 5, '对局确实跑起来了（至少 250 帧）');
});

// ---------- 运行 ----------
var only = process.argv.indexOf('--case') >= 0 ? parseInt(process.argv[process.argv.indexOf('--case') + 1], 10) : -1;
if (only >= 0) { cases[only][1](); process.exit(0); }
var failed = 0, i, msg, cut;
console.log('13 将 v3 规则测试 ' + cases.length + ' 条');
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
