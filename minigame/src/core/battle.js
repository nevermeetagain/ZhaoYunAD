'use strict';
// 对局：驱动双方按固定节拍推进，处理命令，判断胜负。
// 不出现任何与设备、时间、随机（非种子）有关的调用，所以同一局可以在任何设备上原样重演。
// boards[0] 是我方（棋盘下半，真人默认控制），boards[1] 是对手（棋盘上半，电脑控制）。
// 两边的敌人各走各的路线（棋盘内 8×10 的路径格）：
// 我方这边（下）的敌人从 r9c0 入口沿路径格走到右下角的斗 r9c7；对手的敌人走它的 180° 旋转（r0c7 入口 → 左上角斗 r0c0）。
var Rng = require('./rng.js').Rng;
var ck = require('./checksum.js');
var Board = require('./board.js').Board;
var cardCode = require('./board.js').cardCode;
var unitCells = require('./board.js').unitCells;
var AI = require('../ai/opponent.js').AI;
var animCfg = require('../config/anim.js');
var adminMod = require('../admin.js');

var MILLI = 1000;
var REACH = 500;   // 射程判断加半格，敌人在相邻格远端时也算够得着
// 2026-12-23 v0.6.22：兵器类别基础射程；武将换装不同类别武器时，射程跟着装备走（缺省退回武将原射程）
var CLS_RANGE = { dao: 1000, jian: 1000, chui: 1000, qiang: 2000, mao: 2000, gong: 3000 };

// 单位的"出手位置"：普通单位就是格子中心；武将宽牌取所有占用格的中心。
// 这样两格宽的武将打两边的敌人都不会偏。
function unitCenter(map, u) {
  var cols = map.cols, cells = unitCells(u, cols), sx = 0, sy = 0, i, c;
  if (!cells.length) return { x: 0, y: 0 };
  for (i = 0; i < cells.length; i++) {
    c = cells[i];
    sx += (c % cols) * MILLI + 500;
    sy += Math.floor(c / cols) * MILLI + 500;
  }
  return { x: Math.floor(sx / cells.length), y: Math.floor(sy / cells.length) };
}

function mix(seed, a, b) {
  return ck.fnvInt(ck.fnvInt(ck.fnvInt(ck.FNV_OFFSET, seed), a), b);
}
function segLen(pts, i) {
  return Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1]);
}
function pathLen(pts) {
  var s = 0, i;
  for (i = 0; i + 1 < pts.length; i++) s += segLen(pts, i);
  return s;
}
// 沿路线每隔 250 毫格取一个点，用来算格子的"覆盖率"（电脑选位置用）
function buildSamples(map) {
  var out = [], p, i, d, a, b, len, list;
  for (p = 0; p < map.paths.length; p++) {
    list = [];
    for (i = 0; i + 1 < map.paths[p].length; i++) {
      a = map.paths[p][i]; b = map.paths[p][i + 1]; len = segLen(map.paths[p], i);
      for (d = 0; d < len; d += 250) list.push([a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len]);
    }
    out.push(list);
  }
  return out;
}

// 单位定义（武将或基础兵种）。天赋/技能触发都要按它取攻击方式与名字。
function unitDef(cfg, u) {
  return u.kind === 'hero' ? cfg.units.HEROES[u.hero] : cfg.units.TROOPS[u.type];
}
function unitWeapon(cfg, u) {
  if (u.kind === 'hero') {
    var hd = cfg.units.HEROES[u.hero];
    return cfg.units.WEAPONS[u.weapon || hd.weapon] || cfg.units.WEAPONS[hd.weapon] || null;
  }
  if (u.kind === 'troop' && u.weapon) return cfg.units.WEAPONS[u.weapon] || null;
  return null;
}
// 天赋序列分支：有武器按武器类别，没武器的兵种按兵种本身（刀/弓/枪/锤/矛）。
// 2026-12-27 弩兵（WD-N11）：弩系暂时并入「弓」分支（含无武器默认轻弩、诸葛连弩弓类、弩车 cls:'nu'）。
function unitTalentTab(cfg, u) {
  if (u.kind === 'troop' && u.type === 'nu') return 'gong';
  var w = unitWeapon(cfg, u);
  if (w && w.cls) return w.cls === 'nu' ? 'gong' : w.cls;
  if (u.kind === 'troop') return u.type;
  return 'dao';
}
// 2026-12-23 v0.6.23 方案 A：命中时序全部来自 config/anim.js，规则层和画面层共用同一份毫秒数，
// 保证「扣血/眩晕/击退」和「武器落到目标身上」发生在同一逻辑帧。
function msToTicks(cfg, ms) {
  return Math.max(1, Math.round(ms / cfg.eco.tickMs));
}
// 2026-12-27 弩兵形态由装备决定（用户裁决）：重弩（弩车 nuKind:'heavy'）用 nuHeavy 时间线，其余为轻弩 nuLight。
function nuModeOf(cfg, u) {
  if (!u || u.kind !== 'troop' || u.type !== 'nu') return '';
  var w = u.weapon && cfg && cfg.units && cfg.units.WEAPONS ? cfg.units.WEAPONS[u.weapon] : null;
  return w && w.nuKind === 'heavy' ? 'heavy' : 'light';
}
function troopStrokeKind(cfg, u) {
  if (u.kind === 'troop' && u.type === 'nu') return nuModeOf(cfg, u) === 'heavy' ? 'nuHeavy' : 'nuLight';
  return (u.type && animCfg.troopKind[u.type]) || '';
}
function unitAttackTiming(cfg, u) {
  if (u.kind === 'hero') {
    var ha = animCfg.heroAtk && animCfg.heroAtk[u.hero];
    return ha ? { hitAt: ha.hitAt, total: ha.total, stabs: ha.stabs || null, stagger: ha.stagger || 0 } : null;
  }
  var k = troopStrokeKind(cfg, u);
  var hm = k && animCfg.hitMs ? animCfg.hitMs[k] : null;
  if (!hm) return null;
  // 重弩：由近到远最多 3 名，每段错开 50ms（560/610/660ms），沿用 fire() 的 sweepOrder 错开命中
  if (k === 'nuHeavy') return { hitAt: hm.hitAt, total: hm.total, stagger: (animCfg.timeline.nuHeavy && animCfg.timeline.nuHeavy.stagger) || 50, nuHeavy: true };
  return { hitAt: hm.hitAt, total: hm.total };
}
function strokeKindOf(u) {
  if (u.kind === 'hero') return 'seed';
  return (u.type && animCfg.troopKind[u.type]) || 'seed';
}
function strokeHitMs(kind) {
  var hm = animCfg.hitMs && animCfg.hitMs[kind];
  if (hm) return hm.hitAt;
  var T = animCfg.timeline && animCfg.timeline[kind];
  return T && T.hitAt !== undefined ? T.hitAt : 300;
}
// 画面分镜 kind：张飞的 roarLine 在表现层叫 whirlLine（见 game.js heroSkillFx）
function skillFxKind(kind) {
  // 2026-12-24：旧版 roarLine 已改为 feiRoar（卡面怒吼）；保留旧映射兜底
  if (kind === 'roarLine') return 'whirlLine';
  return kind;
}
function skillHitMs(kind) {
  var k = skillFxKind(kind), T = animCfg.timeline && animCfg.timeline[k];
  if (T && T.hitAt !== undefined) return T.hitAt;
  return strokeHitMs(k);
}
// 命中事件：告诉表现层「这一帧真正打到了谁、目标此刻在哪」，画面特效/飘字/血条都按它走。
function impactEvent(meta, b, fx, src, idx, e, seg, big) {
  var ev = {
    t: 'impact', b: b, fx: fx, src: src, idx: idx, eid: e.id, x: e.x, y: e.y,
    c: meta.c, hero: meta.hero, heroId: meta.heroId, weapon: meta.weapon,
    unitKind: meta.unitKind, unitType: meta.unitType, sk: meta.sk || ''
  };
  if (seg !== undefined && seg !== null && seg >= 0) ev.seg = seg;
  if (big) ev.big = true;
  return ev;
}
// 把存档里的天赋等级表（{'dao:0':5,...}）换算成每分支 {atk, spd, effects:[...]}。
function calcTalents(raw, cfg) {
  var T = cfg.talents, out = {}, ti, tab, nodes, ni, lv, o, n, key;
  if (!T || !raw) return out;
  for (ti = 0; ti < T.TAB_ORDER.length; ti++) {
    tab = T.TAB_ORDER[ti]; nodes = T.TABS[tab].nodes;
    o = { atk: 0, spd: 0, effects: [] };
    for (ni = 0; ni < nodes.length; ni++) {
      key = tab + ':' + ni;
      lv = Math.floor(Number(raw[key]) || 0);
      if (lv < 0) lv = 0;
      if (lv > nodes[ni].max) lv = nodes[ni].max;
      if (!lv) continue;
      n = nodes[ni];
      if (n.kind === 'small') {
        if (n.stat === 'atk') o.atk += n.per * lv;
        else if (n.stat === 'spd') o.spd += n.per * lv;
      } else if (n.effect) {
        o.effects.push(n.effect);
      }
    }
    out[tab] = o;
  }
  return out;
}

// 单位在某个等级的攻击力、攻击间隔和射程。武将的攻击力来自武器，品质每高 1 档加 1；
// 基础兵种（2026-12-19）装了武器后也加武器攻击力/品质并带武器技能。天赋序列按分支加攻击与攻速。
// 2026-12-26 v3（13 将）新增：
//   · 新设计武将的攻击间隔查按档位的表（units.heroCdOf），不再乘小兵倍率；锤系武器攻击力 ×2（用户第 2/4 条裁决）；
//   · 武器被动：rangeBonus 射程 / focus 连击攻速 / moon 越近越快 / buff 狼嚎·虎啸·点钢 的攻速攻击加成；
//   · skill = 主动技能（按"命中的普攻"充能，就是武将卡上的液面）；
//     proc  = 武器技能里不占液面的那部分（概率 / 首击 / 击杀 / 独立计数触发）。
// origin / target 可选：落月弓"越近射速越快"要知道出手点和这一次打的是谁，所以选完目标可以再算一次。
function unitStats(cfg, u, mods, talents, origin, target) {
  var def, dmgMul, cdMul, atk, range, weapon, qc = 0, baseCd, tabCd, defCd = 0;
  var dmgPct = mods ? mods.dmgPct : 0, heroDmgPct = mods ? mods.heroDmgPct : 0;
  var cdPct = mods ? mods.cdPct : 0, rangePct = mods ? mods.rangePct : 0;
  var skillCut = mods ? mods.skillEveryCut : 0;
  if (u.kind === 'hero') {
    def = cfg.units.HEROES[u.hero];
    dmgMul = cfg.units.heroMul[u.level - 1];
    weapon = cfg.units.WEAPONS[u.weapon || def.weapon] || cfg.units.WEAPONS[def.weapon];
    atk = weapon.atk;
    qc = cfg.units.qualityOrder.indexOf(u.weaponQuality || 'white');
    if (qc > 0) atk += qc;
    // 2026-12-26 用户第 2 条裁决：锤系"打得慢但疼"——锤将攻击力 = 武器攻击力 ×2（品质加成不翻倍）；小兵不动
    if (weapon.cls === 'chui' && cfg.units.heroCdOf && cfg.units.heroCdOf(u.hero, u.level) > 0) atk = weapon.atk * 2 + (qc > 0 ? qc : 0);
    range = CLS_RANGE[weapon.cls] || def.range;
  } else {
    def = cfg.units.TROOPS[u.type];
    dmgMul = cfg.units.levelMul[u.level - 1];
    weapon = u.weapon ? cfg.units.WEAPONS[u.weapon] : null;
    // 2026-12-27 弩兵：装备弩车（nuKind:'heavy'）时切到重弩档（底伤 3、间隔 24 帧）；否则轻弩档（4 / 18 帧）
    var nuHeavyDef = (u.type === 'nu' && weapon && weapon.nuKind === 'heavy' && def.heavy) ? def.heavy : null;
    defCd = nuHeavyDef ? nuHeavyDef.cd : def.cd;
    atk = (nuHeavyDef ? nuHeavyDef.dmg : def.dmg) + (weapon ? weapon.atk : 0);
    if (weapon) {
      qc = cfg.units.qualityOrder.indexOf(u.weaponQuality || 'white');
      if (qc > 0) atk += qc;
    }
    range = def.range;
  }
  // 2026-12-24 专武被动：
  //   丈八蛇矛 dmgPct +50%（张飞所有伤害含技能都吃，伤害数字按含加成显示）；
  //   青龙偃月刀「单骑」：击杀后 danqiTicks>0 期间攻击与攻速 +15%（攻速沿用现有冷却缩短口径）。
  var passive = weapon && weapon.passive ? weapon.passive : null;
  if (passive && passive.dmgPct) dmgPct += passive.dmgPct;
  if (passive && passive.kind === 'danqi' && u.danqiTicks > 0) {
    dmgPct += passive.pct || 0;
    cdPct += passive.pct || 0;
  }
  // 2026-12-26 武器被动（原版武器库原文，落地规则见 77 号文档表 2.3）
  if (passive) {
    // 大戟"攻击距离+1"、长弓"+0.5 格"
    if (passive.kind === 'rangeBonus') range += passive.range || 0;
    // 神臂弓 / 角弓：连续打同一个单位，每次攻速 +spd%（最多 maxStacks 层），换目标清零（见 afterAttack）
    if (passive.kind === 'focus' && u.focusN > 1) cdPct += (passive.spd || 0) * Math.min(u.focusN - 1, passive.maxStacks || 1);
    // 落月弓：目标越近射速越快（2 格内 +10%、1 格内 +20%，工作默认）；origin = 出手点中心，target = 这次的主目标
    if (passive.kind === 'moon' && passive.haste && target && origin) {
      var mdx = target.x - origin.x, mdy = target.y - origin.y, md2 = mdx * mdx + mdy * mdy;
      if (md2 <= 1000 * 1000) cdPct += 20; else if (md2 <= 2000 * 2000) cdPct += 10;
    }
  }
  // 狼嚎 / 虎啸 / 点钢枪的攻速（与攻击）加成：持续期内生效，重复触发取较长、不叠加
  if (u.buffTicks > 0) { cdPct += u.buffSpd || 0; dmgPct += u.buffAtk || 0; }
  // 2026-12-29 新版：攻速符主动的永久攻速加成；攻速战格/攻击战格的参与击杀叠层。
  if (u.skillSpdPct) cdPct += u.skillSpdPct;
  if (u.cellBuff === 'spd') cdPct += (u.cellBuffStacks || 0) * ((mods && mods.cellSpeedLv) || 1);
  if (u.cellBuff === 'atk') dmgPct += (u.cellBuffStacks || 0) * ((mods && mods.cellAtkLv) || 1);
  // 攻击间隔：13 位新设计武将查按档位的表；小兵和五虎 + 刘备仍是 def.cd ÷ 等级倍率（已确认方案不动）
  tabCd = u.kind === 'hero' && cfg.units.heroCdOf ? cfg.units.heroCdOf(u.hero, u.level) : 0;
  baseCd = tabCd || defCd || def.cd;
  cdMul = tabCd ? 1000 : cfg.units.levelMul[u.level - 1];
  var tab = talents ? (talents[unitTalentTab(cfg, u)] || null) : null;
  var talAtk = tab ? tab.atk : 0, talSpd = tab ? tab.spd : 0;
  var dmg = Math.max(1, Math.floor(atk * dmgMul / 1000 * (100 + dmgPct + (u.kind === 'hero' ? heroDmgPct : 0)) / 100) + talAtk);
  var effCdPct = cdPct + talSpd;
  var cd = Math.max(1, Math.floor(baseCd * 1000 / cdMul * Math.max(20, 100 - effCdPct) / 100));
  var rng = Math.max(1, Math.floor(range * (100 + rangePct) / 100));
  // 2026-12-22：武将技能按 ID 独立配置（HERO_SKILLS），显式 null 表示该将默认无技能；
  // 2026-12-23 v0.6.22：装备非专属武器时，每把武器自己的 skill 生效（每把武器外观/攻击力/技能都不同）。
  // 即：专属武器（或未记录换装）→ 用武将专属技能；换装别的武器 → 用那把武器的技能。
  // 2026-12-26 v3：主动技能（液面）与武器技能分开算——
  //   有主动技能的武将拿专属武器：sk = 主动技能；proc = 武器技能（已确认 6 位 wproc:false，维持"主动覆盖武器技能"的旧行为）。
  //   没有主动技能可用的单位：武器的"每 N 次"技能就是主动技能（小兵、换装的非专属武器，和以前一样）；
  //   其余武器技能（概率 / 首击 / 击杀 / 独立计数）走 proc，不占液面。
  var hs = cfg.units.HERO_SKILLS || {};
  var sigW = u.kind === 'hero' && (!u.weapon || u.weapon === def.weapon);
  var heroSk = (sigW && Object.prototype.hasOwnProperty.call(hs, u.hero)) ? hs[u.hero] : null;
  var wsk = ((u.kind === 'hero' || u.kind === 'troop') && weapon && cfg.units.weaponSkillFor) ? cfg.units.weaponSkillFor(weapon, u) : null;
  var isCount = wsk && wsk.every && !wsk.chance && !wsk.firstHit && !wsk.onKill;
  var sk = heroSk || (isCount ? wsk : null), proc = null;
  if (heroSk) proc = heroSk.wproc === false ? null : wsk;
  else proc = wsk !== sk ? wsk : null;
  if (sk && skillCut > 0) {
    // 以前是逐字段抄一份，新增技能字段容易漏；改成整份浅拷贝再改 every，规则层不修改配置对象
    var skCut = {}, skKey;
    for (skKey in sk) skCut[skKey] = sk[skKey];
    skCut.every = Math.max(1, (sk.every || 2) - skillCut);
    sk = skCut;
  }
  return {
    dmg: dmg,
    cd: cd,
    range: rng,
    weapon: weapon || null,
    weaponId: u.kind === 'hero' ? (u.weapon || def.weapon) : (u.weapon || ''),
    quality: u.weaponQuality || 'white',
    skill: sk,
    proc: proc,
    talents: tab
  };
}


// 「攻击力*攻速」类技能伤害：st.dmg 为单次伤害（攻击力），攻速按 20 逻辑帧/秒折算为 次/秒。
// pct 为百分比（350 = 350%）；返回纯整数，不依赖浮点环境差异以外的任何状态。
function skillSpeedDmg(st, pct) {
  return Math.max(1, Math.floor(st.dmg * pct * 2000 / (10000 * st.cd)));
}

// 2026-12-27 界面与经验（用户四条）：经验按原版以 0.1 为最小单位——存整数，击杀 +10（=1.0）、助攻 +1（=0.1）
var EXP_KILL = 10, EXP_ASSIST = 1;
// 百分比伤害取整（与 castSkill 里的 pctDmg 同一公式）
function pctOf(dmg, p) { return Math.max(1, Math.floor(dmg * (p || 100) / 100)); }
// 界面用：主动技能一句话说明 + 当前伤害数值（dmg = 当前攻击力 st.dmg；cd = 当前攻击间隔帧数 st.cd）。
// 公式与 castSkill 逐项一致（纯函数，只读配置与当前数值）；界面显示"现在打多少"，不再只写百分比。
function skillDescFor(cfg, hid, dmg, cd) {
  var sk = cfg.units.HERO_SKILLS ? cfg.units.HERO_SKILLS[hid] : null;
  if (!sk) return '';
  var st = { dmg: Math.max(1, dmg || 1), cd: Math.max(1, cd || 1) };
  function pc(p) { return pctOf(st.dmg, p); }
  function sd(p) { return skillSpeedDmg(st, p); }
  function sec(ticks) { return Math.round((ticks || 0) * 50) / 1000; }
  function grid(radius) { return (radius || 0) / 1000; }
  var k = sk.kind;
  if (k === 'slowAll') return '全场敌人移速 -' + (sk.pct || 80) + '%，持续 ' + sec(sk.ticks || 100) + ' 秒';
  if (k === 'warlordKill') {
    var wk = pc((sk.heavyMult || 3) * 100);
    return '敌方小兵僵直 ' + sec(sk.ticks || 40) + ' 秒；有敌将时「关」字取将：血量低于 ' + (sk.executePct || 50) + '% 的敌将直接斩首，否则造成 ' + wk + ' 伤害；场上无将时 ' + grid(sk.radius || 1600) + ' 格内敌人各受 ' + wk + ' 伤害';
  }
  if (k === 'feiRoar') return grid(sk.radius || 1800) + ' 格内敌人各受 ' + pc(Math.round((sk.mult || 1.5) * 100)) + ' 伤害，存活者眩晕 ' + sec(sk.ticks || 40) + ' 秒';
  if (k === 'skySpears') return '金枪从天而降：最前 ' + (sk.topN || 3) + ' 名各受 ' + sd(sk.pct || 350) + ' 伤害，其余敌人各受 ' + sd(sk.pctOther || 100) + ' 伤害；全体眩晕 ' + sec(sk.ticks || 40) + ' 秒';
  if (k === 'skyScatter') return '对全场敌人降下箭雨：每个敌人共受 ' + sd(sk.pct || 300) + ' 伤害' + (sk.knock ? '，并被短暂击退 ' + grid(sk.knock) + ' 格' : '');
  if (k === 'qiji') return '2 秒内 ' + (sk.hits || 14) + ' 段突进，每段 ' + sd(sk.pct || 150) + ' 伤害';
  if (k === 'wushuang') return '三段各对全场敌人造成 ' + pc(sk.pct || 150) + ' 伤害；三段后血量低于 ' + (sk.execPct || 50) + '% 的敌人直接击杀';
  if (k === 'hammerRain') return grid(sk.radius || 1800) + ' 格内每个敌人落下一柄铁锤，各造成 ' + sd(sk.pct || 500) + ' 伤害' + (sk.ticks ? '，并僵直 ' + sec(sk.ticks) + ' 秒' : '');
  if (k === 'cavalry') return '沿直线冲锋：每个敌人受 ' + pc(sk.pct || 500) + ' 伤害，眩晕 ' + sec(sk.ticks || 20) + ' 秒并击退 ' + grid(sk.knock || 1200) + ' 格';
  if (k === 'baiyi') return '主目标及身后 2 格内共 ' + (sk.count || 3) + ' 名敌人各受 ' + pc(sk.pct || 480) + ' 伤害' + (sk.slow ? '并减速 ' + sk.slow + '%，持续 ' + sec(sk.slowTicks || 30) + ' 秒' : '');
  if (k === 'changqu') return '主目标受 ' + pc(sk.pct || 220) + ' 伤害，身后两名各受 ' + pc(sk.pct2 || 130) + ' 伤害；中枪者 3 秒内受伤 +' + (sk.vuln || 20) + '%';
  if (k === 'kurou') return '主目标与身后 2 格内敌人各受 ' + pc(sk.pct || 370) + ' 伤害，之后每秒灼烧 ' + pc(sk.burnPct || 30) + ' 伤害，持续 ' + sec(sk.burnTicks || 60) + ' 秒';
  if (k === 'yanren') return '主目标连刺 ' + (sk.hits || 3) + ' 下，每下 ' + pc(sk.pct || 100) + ' 伤害';
  if (k === 'qiaobian') return '去程造成 ' + pc(sk.pct || 140) + ' 伤害；回程扫到同一直线敌人各 ' + pc(sk.pct2 || 80) + ' 伤害，再命中主目标 ' + pc(sk.pct2 || 80) + ' 伤害';
  if (k === 'pojun') return '主目标与周围 ' + grid(sk.radius || 1500) + ' 格内敌人各受 ' + pc(sk.pct || 110) + ' 伤害，并震退 ' + grid(sk.knock || 500) + ' 格';
  if (k === 'huxiao') return '主目标受 ' + pc(sk.pct || 200) + ' 伤害并眩晕 ' + sec(sk.ticks || 12) + ' 秒';
  if (k === 'gongxin') return '主目标沿路径倒退 ' + grid(sk.cells || 1200) + ' 格' + (sk.vuln ? '，并使其 ' + sec(sk.vulnTicks || 60) + ' 秒内受伤 +' + sk.vuln + '%' : '') + '；不造成伤害';
  if (k === 'jianyu') return '射程内最前 ' + (sk.count || 4) + ' 名敌人各受 ' + pc(sk.pct || 120) + ' 伤害';
  if (k === 'lianzhu') return '主目标连射 ' + (sk.hits || 4) + ' 箭，每箭 ' + pc(sk.pct || 90) + ' 伤害；之后减速 ' + (sk.slow || 20) + '% 持续 ' + sec(sk.slowTicks || 20) + ' 秒';
  return (cfg.units.HERO_SKILL_DESC && cfg.units.HERO_SKILL_DESC[hid]) || '';
}

// 2026-12-26 v3：这些技能必须有主目标才成立（见 castSkill 开头）
var NEEDS_MAIN = { stunOne: 1, baiyi: 1, changqu: 1, kurou: 1, yanren: 1, qiaobian: 1, pojun: 1,
  huxiao: 1, gongxin: 1, lianzhu: 1, heavy: 1, swordart: 1, meteor: 1, hutou: 1, gouliao: 1, goldHit: 1, tiaoshuai: 1 };

// 2026-12-25 黄忠专武被动「落日」：目标离黄忠越远伤害越高。
// 口径：1 格内（<= step）0%，每远 1 格 +perStep，封顶 cap；纯整数，core 禁用平方根，
// 故用「欧氏距离平方 >= 阈值平方」判定档位，结果与 sqrt 距离完全等价（74 号方案默认 A）。
function luoriBonusPct(x1, y1, x2, y2, p) {
  var step = (p && p.step) || 1000, per = (p && p.perStep) || 5, cap = (p && p.cap) || 50;
  var dx = x2 - x1, dy = y2 - y1, d2 = dx * dx + dy * dy;
  var bonus = 0, k, thr;
  for (k = 2; k <= 11; k++) {
    thr = k * step;
    if (d2 >= thr * thr) bonus = Math.min(cap, (k - 1) * per);
  }
  return bonus;
}

// 2026-12-24 马超专武「拒敌枪阵」：按路径距离取坐标与行进方向（地图路径全是横竖直线段，
// 方向只用 ±1 表示，不用三角函数/平方根，保持核心确定性）。
function pathPointAtDist(pts, total, d) {
  var i, len, a, b;
  if (d < 0) d = 0;
  if (d > total) d = total;
  for (i = 0; i + 1 < pts.length; i++) {
    len = segLen(pts, i);
    // 用 <=：刚好落在路径转角（如 r5c1）时，方向取“来路”那一段，
    // 这样枪阵三杆枪会指向迎面走来的敌人，而不是拐弯后的下一段。
    if (d <= len || i + 2 === pts.length) break;
    d -= len;
  }
  a = pts[i]; b = pts[i + 1];
  return {
    x: a[0] + Math.floor((b[0] - a[0]) * d / len),
    y: a[1] + Math.floor((b[1] - a[1]) * d / len),
    dx: b[0] === a[0] ? 0 : (b[0] > a[0] ? 1 : -1),
    dy: b[1] === a[1] ? 0 : (b[1] > a[1] ? 1 : -1)
  };
}

// 只接受可序列化的武器 id / 品质 / 解锁武将，避免把整个局外存档带进核心。
function normalizeLoadout(raw) {
  var out = { weapons: {}, unlocked: [] }, k, i;
  raw = raw || {};
  if (raw.weapons) for (k in raw.weapons) {
    out.weapons[k] = raw.weapons[k] && typeof raw.weapons[k] === 'object' ?
      { d: String(raw.weapons[k].d), q: String(raw.weapons[k].q || 'white') } : { d: String(raw.weapons[k]), q: 'white' };
  }
  if (raw.unlocked) for (i = 0; i < raw.unlocked.length; i++) out.unlocked.push(String(raw.unlocked[i]));
  return out;
}

// 2026-12-29 WD-185：阵容归一化（名字字池/征兵池用）。只保留配置里认识的 id、去重；
// 缺字段或空数组表示「不限制」（回落全量，旧对局/回放结果不变）。
function normalizeRosterSide(raw, cfg) {
  var out = { troops: null, heroes: null }, i, id;
  if (!raw) return out;
  if (raw.troops && raw.troops.length) {
    out.troops = [];
    for (i = 0; i < raw.troops.length; i++) {
      id = String(raw.troops[i]);
      if (cfg.units.TROOPS[id] && out.troops.indexOf(id) < 0) out.troops.push(id);
    }
  }
  if (raw.heroes && raw.heroes.length) {
    out.heroes = [];
    for (i = 0; i < raw.heroes.length; i++) {
      id = String(raw.heroes[i]);
      if (cfg.units.HEROES[id] && out.heroes.indexOf(id) < 0) out.heroes.push(id);
    }
  }
  return out;
}

// 局外技能装配归一化：只保留配置里认识的技能，去重，等级 1..MAX_LEVEL，槽位数固定。
function normalizeSkillSide(raw, S, type, admin) {
  var out = [], slots = S.SLOTS[type], table = type === 'active' ? S.ACTIVE : S.PASSIVE, i, it, used = {}, lv;
  for (i = 0; i < slots; i++) {
    it = raw && raw.length ? raw[i] : null;
    if (it && typeof it === 'object' && table[it.id] && !used[it.id] && adminMod.skillOn(admin, it.id)) {
      lv = Math.floor(Number(it.level) || 1);
      if (lv < 1) lv = 1;
      if (lv > S.MAX_LEVEL) lv = S.MAX_LEVEL;
      used[it.id] = true;
      // D4 B「玩家技能固定 1 级」由 meta 存档层（normalizeSkills/chooseSkill/约战解码）与 game.js 入口强制；
      // 引擎层保留等级参数，便于单测与平衡模拟验证 2/3 级技能数值。
      out.push({ id: it.id, level: lv });
    } else out.push(null);
  }
  return out;
}
function normalizeSkillLoad(raw, cfg, admin) {
  var S = cfg.skills;
  if (!S) return { active: [], passive: [] };
  return { active: normalizeSkillSide(raw && raw.active, S, 'active', admin), passive: normalizeSkillSide(raw && raw.passive, S, 'passive', admin) };
}

function Battle(cfg, opts) {
  opts = opts || {};
  this.cfg = cfg;
  this.map = cfg.MAPS[opts.mapId] || cfg.MAPS[cfg.MAP_ORDER[0]];
  // 2026-12-29 WD-183：后台管理的启用/禁用配置（不传时全部启用，旧对局/测试结果不变）
  this.admin = adminMod.normalize(opts.admin);
  this.bossList = adminMod.bossListForMap(this.map, this.admin);
  this.enemyOrder = adminMod.filterEnemyTroops(this.admin);
  this.seed = (opts.seed >>> 0) || 1;
  this.tick = 0;
  this.ended = false;
  this.result = null;
  this.events = [];
  this.pending = [];
  this.impacts = [];   // v0.6.23 方案 A：延迟命中队列（按逻辑帧结算，见 addImpact/runImpacts）
  this.fxSeq = 0;      // 每次出手/技能的唯一编号，表现层用它把命中和对应动画对上
  this.log = [];
  this.onCommandResult = null;
  this.controllers = opts.controllers || [null, null];
  this.loadout = [normalizeLoadout(opts.loadouts && opts.loadouts[0]), normalizeLoadout(opts.loadouts && opts.loadouts[1])];
  // 2026-12-29 WD-185：双方阵容（武将池/上阵兵种），缺省 = 不限制（旧对局/回放结果不变）
  this.roster = [normalizeRosterSide(opts.roster && opts.roster[0], cfg), normalizeRosterSide(opts.roster && opts.roster[1], cfg)];
  this.skills = [normalizeSkillLoad(opts.skills && opts.skills[0], cfg, this.admin), normalizeSkillLoad(opts.skills && opts.skills[1], cfg, this.admin)];
  // 2026-12-28 审查 F1：天赋树关闭（cfg.talents.OPEN=false）时不跑 calcTalents，直接给空对象，避免死代码进入对局链路。
  this.talents = (cfg.talents && cfg.talents.OPEN) ?
    [calcTalents(opts.talents && opts.talents[0], cfg), calcTalents(opts.talents && opts.talents[1], cfg)] : [{}, {}];
  this.replayMeta = opts.replayMeta || null;
  // v0.6.26：局外存档的敌方波次最小等级（胜 +1 / 负 -1）；省略时沿用 WAVES.levelBase，老对局结果不变。
  var W0 = cfg.enemies.WAVES;
  var ml0 = Math.floor(Number(opts.minLevel));
  if (!isFinite(ml0)) ml0 = W0.levelBase;
  if (ml0 < 1) ml0 = 1;
  if (ml0 > W0.levelMax) ml0 = W0.levelMax;
  this.minLevel = ml0;
  this.drops = [];      // 敌将掉落的武器碎片：{ id, b(归属棋盘), d, x, y, madeTick, expireTick, picked }
  this.dropSeq = 0;
  this.cover = {};
  this.samples = buildSamples(this.map);
  if (!this.map.pathLen) this.map.pathLen = [pathLen(this.map.paths[0]), pathLen(this.map.paths[1])];
  var setupRng = new Rng(mix(this.seed, 0, 0));
  var flip = setupRng.int(2);   // 随机决定哪一方用 1 号随机流，长期看两边完全对称
  var b, i, board, lane, initialWeapons, heroId, weaponDef, k;
  this.boards = [];
  this.ais = [];
  for (b = 0; b < 2; b++) {
    board = new Board(b, this.map, cfg, this.admin, this.roster[b]);
    lane = b === flip ? 1 : 2;
    board.lane = lane;
    board.rng = new Rng(mix(this.seed, lane, 1));
    board.aiRng = new Rng(mix(this.seed, lane, 3));
    for (i = 0; i < this.loadout[b].unlocked.length; i++) board.unlocked[this.loadout[b].unlocked[i]] = true;
    board.talents = this.talents[b];
    initialWeapons = this.loadout[b].weapons;
    for (heroId in initialWeapons) {
      weaponDef = cfg.units.WEAPONS[initialWeapons[heroId].d];
      // 2026-12-29 WD-183：后台禁用的武器不带入对局装备（英雄仍可用自己的默认武器；兵种武器被禁则不装）
      if (!weaponDef || !adminMod.weaponOn(this.admin, initialWeapons[heroId].d)) continue;
      if (heroId.indexOf('troop:') === 0) {
        // 基础兵种武器：只接受该兵种能用的类别（见 config/units.js troopAcceptsWeapon）
        k = heroId.slice(6);
        if (weaponDef && cfg.units.TROOPS[k] && cfg.units.troopAcceptsWeapon(k, weaponDef.cls, initialWeapons[heroId].d)) {
          board.troopWeapons[k] = { d: initialWeapons[heroId].d, q: initialWeapons[heroId].q };
        }
        continue;
      }
      // 每名武将只能用自己的专属武器；不认识的武器不带进对局，防止旧存档改变规则。
      if (weaponDef && cfg.units.HEROES[heroId] && cfg.units.HEROES[heroId].weapon === initialWeapons[heroId].d) {
        board.heroWeapons[heroId] = { d: initialWeapons[heroId].d, q: initialWeapons[heroId].q };
      }
    }
    this.boards.push(board);
    this.ais.push(this.controllers[b] ? new AI(this.controllers[b], cfg) : null);
  }
  // 局外技能要在发牌之前装上（"屯粮"给开局馒头、"阵法"让前 N 次征兵免费）
  for (b = 0; b < 2; b++) this.boards[b].initSkills(cfg, this.skills[b]);
  // 2026-12-29 新版被动：续命丹给对方阿斗加命（同时提高上限，否则会被原上限截掉）；
  // 齐头并进/攻速符（全体）给对方全体加攻速。
  for (b = 0; b < 2; b++) {
    var eb = this.boards[1 - b];
    if (this.boards[b].mods.enemyCdPct > 0) eb.mods.cdPct += this.boards[b].mods.enemyCdPct;
    if (this.boards[b].mods.enemyHearts > 0) {
      eb.maxHearts += this.boards[b].mods.enemyHearts;
      eb.hearts = Math.min(eb.maxHearts, eb.hearts + this.boards[b].mods.enemyHearts);
    }
  }
  // 开局发牌和自动布阵。两边都用各自的随机流，结果确定。
  for (b = 0; b < 2; b++) this.boards[b].dealStart(this);
  this.events.length = 0;
}

Battle.prototype.emit = function (ev) { this.events.push(ev); };

Battle.prototype.addCommand = function (b, cmd, at) {
  if (this.ended || !this.boards[b]) return false;
  this.pending.push({ at: (at === undefined ? this.tick + this.cfg.eco.inputDelayTicks : at), b: b, cmd: cmd });
  return true;
};

// 延迟命中/N 帧后结算。只用 tick 计数和数组顺序，不碰真实时间，整局可原样重演。
Battle.prototype.addImpact = function (b, ticks, fn) {
  this.impacts.push({ at: this.tick + Math.max(1, ticks), b: b, fn: fn });
};
// 每个棋盘的敌人移动到本帧终点后，统一执行到期命中（先排先出）。
Battle.prototype.runImpacts = function (B) {
  if (!B) return;
  var i, p, due = [], keep = [];
  for (i = 0; i < this.impacts.length; i++) {
    p = this.impacts[i];
    if (p.b === B.idx && p.at <= this.tick) due.push(p);
    else keep.push(p);
  }
  this.impacts = keep;
  for (i = 0; i < due.length; i++) due[i].fn();
};

Battle.prototype.exec = function (bi, cmd) {
  var B = this.boards[bi], r = 'none';
  if (!B || B.dead || !cmd) return;
  if (cmd.t === 'summon') r = B.doSummon(this);
  else if (cmd.t === 'place') r = B.doPlace(this, cmd.h, cmd.c);
  else if (cmd.t === 'benchMove') r = B.doBenchMove(this, cmd.from, cmd.to);
  else if (cmd.t === 'move') r = B.doMove(this, cmd.f, cmd.c);
  else if (cmd.t === 'back') r = B.doBack(this, cmd.f, cmd.h);
  else if (cmd.t === 'sell') r = B.doSell(this, cmd.c);
  else   if (cmd.t === 'train') r = B.doTrain(this);
  else if (cmd.t === 'farmer') r = B.doFarmer(this, cmd.c);
  else if (cmd.t === 'active') r = B.castActive(this, cmd.slot);
  // 2026-12-21 v0.6.10 审计修复：广告铲子数量固定 2 把，忽略命令里任何 n 字段（防伪造数量）。
  else if (cmd.t === 'adShovel') r = (B.grantAdShovels(this, 2) > 0) ? 'ok' : 'none';
  else if (cmd.t === 'pickup') r = this.doPickup(bi, cmd.id);
  if (this.onCommandResult) this.onCommandResult(bi, cmd, r === 'ok', r);
};

// 预判用的假对局：只发事件，不推进时间
var REC = {
  last: null,
  emit: function (ev) { this.last = ev; }
};

// 预判一条命令能不能执行，不改任何数据。返回 'ok' 或失败原因。
Battle.prototype.would = function (b, cmd, out) {
  var B = this.boards[b], copy, r = 'none';
  if (out) { out.why = 'none'; out.ev = null; }
  if (this.ended || !B || B.dead || !cmd) return 'none';
  copy = B.clone();
  REC.last = null;
  if (cmd.t === 'place') r = copy.doPlace(REC, cmd.h, cmd.c);
  else if (cmd.t === 'benchMove') r = copy.doBenchMove(REC, cmd.from, cmd.to);
  else if (cmd.t === 'move') r = copy.doMove(REC, cmd.f, cmd.c);
  else if (cmd.t === 'back') r = copy.doBack(REC, cmd.f, cmd.h);
  else if (cmd.t === 'sell') r = copy.cellUnit[cmd.c] ? 'ok' : 'none';
  else if (cmd.t === 'train') r = B.trainLeft > 0 ? 'ok' : 'charge';
  else if (cmd.t === 'farmer') r = B.gold < this.cfg.eco.farmerCost ? 'gold' : (copy.buildable(cmd.c) && !copy.cellUnit[cmd.c] ? 'ok' : 'cell');
  else if (cmd.t === 'summon') {
    var empty = 0, bi2;
    for (bi2 = 0; bi2 < B.bench.length; bi2++) if (!B.bench[bi2]) empty++;
    r = empty === 0 ? 'full' : (B.gold >= B.summonCost() ? 'ok' : 'gold');
  }
  else if (cmd.t === 'active') r = (B.activeSkills && B.activeSkills[cmd.slot]) ? (B.activeSkills[cmd.slot].cd > 0 ? 'cd' : 'ok') : 'none';
  else if (cmd.t === 'adShovel') {
    // 数量固定 2 把（由 exec 决定，忽略 cmd.n）；只要还有征兵栏空位或己方荒地就能看。
    var anyCard = false, anyWaste = B.wasteCells().length > 0, bi3;
    for (bi3 = 0; bi3 < B.bench.length; bi3++) if (!B.bench[bi3]) anyCard = true;
    r = (anyCard || anyWaste) ? 'ok' : 'none';
  }
  else if (cmd.t === 'pickup') r = this.pickupState(b, cmd.id);
  if (out) { out.why = r; out.ev = REC.last; }
  return r;
};

Battle.prototype.step = function () {
  if (this.ended) return;
  this.tick++;
  this.events.length = 0;
  var b, i, ai, keep, p;
  for (b = 0; b < this.boards.length; b++) {
    ai = this.ais[b];
    if (ai && this.tick % ai.cfg.interval === 0) ai.decide(this, b);
  }
  keep = [];
  for (i = 0; i < this.pending.length; i++) {
    p = this.pending[i];
    if (p.at <= this.tick) {
      this.exec(p.b, p.cmd);
      if (!this.controllers[p.b]) this.log.push([this.tick, p.b, p.cmd]);
    } else keep.push(p);
  }
  this.pending = keep;
  for (i = 0; i < this.boards.length; i++) this.updateSide(this.boards[i]);
  this.updateDrops();
  this.checkEnd();
  this.checkFinalJudge();
};

// 掉落的武器碎片：没被拾取、到了过期帧就消失（不进入任何人的背包）。只按 tick 判断，确定性可复现。
Battle.prototype.updateDrops = function () {
  var keep = [], i, dr;
  for (i = 0; i < this.drops.length; i++) {
    dr = this.drops[i];
    if (dr.picked) continue;
    if (this.tick >= dr.expireTick) {
      this.emit({ t: 'dropExpire', b: dr.b, id: dr.id, d: dr.d, x: dr.x, y: dr.y });
      continue;
    }
    keep.push(dr);
  }
  this.drops = keep;
};

// 查一个掉落碎片现在能不能被 b 方拾取：'ok' / 'opp'（对手掉落的捡不了）/ 'gone'（已消失或被捡走）。
Battle.prototype.pickupState = function (b, dropId) {
  var i, dr;
  if (b !== 0) return 'opp';
  for (i = 0; i < this.drops.length; i++) {
    dr = this.drops[i];
    if (dr.id !== dropId) continue;
    if (dr.picked || this.tick >= dr.expireTick) return 'gone';
    return dr.b === 0 ? 'ok' : 'opp';
  }
  return 'gone';
};

Battle.prototype.doPickup = function (b, dropId) {
  var state = this.pickupState(b, dropId), i, dr;
  if (state !== 'ok') return state;
  for (i = 0; i < this.drops.length; i++) {
    dr = this.drops[i];
    if (dr.id !== dropId) continue;
    dr.picked = true;
    this.emit({ t: 'pickup', b: 0, id: dr.id, d: dr.d, x: dr.x, y: dr.y });
    return 'ok';
  }
  return 'gone';
};

// 2026-12-29 新版被动：洛阳铲、农民、陨石按帧结算（只用帧计数和 B.rng，保证可重放）。
Battle.prototype.updatePassiveSkills = function (B) {
  var m = B.mods, lv, iv, i, e, target, total;
  if (!m) return;
  if (m.shovelLv > 0) {
    lv = m.shovelLv;
    iv = Math.max(600, 1200 - (lv - 1) * 200); // 60s / 50s / 40s
    B.passiveShovelT = (B.passiveShovelT || 0) + 1;
    if (B.passiveShovelT >= iv) { B.passiveShovelT = 0; B.grantShovels(this, 1, false); }
  }
  if (m.farmerLv > 0) {
    lv = m.farmerLv;
    iv = lv >= 3 ? 40 : (lv === 2 ? 60 : 100); // 5s / 3s / 2s
    B.passiveBunT = (B.passiveBunT || 0) + 1;
    if (B.passiveBunT >= iv) { B.passiveBunT = 0; B.gold += 1; }
  }
  if (m.meteorLv > 0) {
    if (B.meteorCd > 0) B.meteorCd--;
    total = this.map.pathLen[B.idx];
    target = null;
    for (i = 0; i < B.enemies.length; i++) {
      e = B.enemies[i];
      if (e.hp <= 0 || e.gone) continue;
      if (e.dist >= total - 1200 && (!target || e.dist > target.dist)) target = e;
    }
    if (target && B.meteorCd <= 0) {
      lv = m.meteorLv;
      if (target.boss) this.hit(B, target, Math.max(1, Math.floor(target.maxHp * (15 + 5 * (lv - 1)) / 100)), null);
      else this.hit(B, target, target.hp, null);
      B.meteorCd = 300; // 15 秒
    }
  }
};

Battle.prototype.updateSide = function (B) {
  var i, e, c, u, burnEvery = this.cfg.units.burnEvery, burnDmg = this.cfg.units.burnDmg;
  if (B.dead) return;
  // 增益与主动技能冷却（每帧走 1）
  if (B.hasteTicks > 0) B.hasteTicks--;
  for (i = 0; i < B.activeSkills.length; i++) if (B.activeSkills[i] && B.activeSkills[i].cd > 0) B.activeSkills[i].cd--;
  if (this.controllers[B.idx]) this.autoCast(B);
  this.updatePassiveSkills(B);
  this.updateWaves(B);
  this.updateBoardStatuses(B);
  // 2026-12-24 张飞 Lv5 雷蛇：阿斗危急（hearts <= dangerHearts）且场上有敌人时触发一次
  this.tryThunder(B);
  for (c = 0; c < B.cellUnit.length; c++) {
    u = B.cellUnit[c];
    if (u && u.cell === c) this.unitAct(B, u);
  }
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0) continue;
    // 2026-12-27 守关将护盾 / 施法动作残留 / 技能循环（预警→施放）
    if (e.shieldTicks > 0) {
      e.shieldTicks--;
      if (e.shieldTicks <= 0) { e.shieldTicks = 0; e.shield = 0; }
    }
    if (e.castFlash > 0) e.castFlash--;
    if (e.hitTicks > 0) e.hitTicks--;
    if (e.boss && e.skill) this.updateBoss(B, e);
    if (e.burn > 0) {
      e.burn--;
      if (e.burn % burnEvery === 0) this.hit(B, e, burnDmg, null);
      if (e.hp <= 0) continue;
    }
    // 2026-12-24 赵云专武「枪出如龙」灼烧：每秒 5% 最大生命，持续 5 秒（100 帧，20 帧一跳共 5 跳）
    if (e.dragonBurn > 0) {
      e.dragonBurn--;
      if (e.dragonBurn % (e.dragonBurnTickTicks || 20) === 0) {
        this.hit(B, e, Math.max(1, Math.floor(e.maxHp * (e.dragonBurnPct || 5) / 100)), null);
        if (e.hp <= 0) continue;
      }
    }
    if (e.guard > 0) e.guard--;
    if (e.slowTicks > 0) e.slowTicks--;
    // 2026-12-28 WD-173：控制免疫倒计时 + 推进保底（敌人始终缓步推进，不会被彻底控死）
    var wp = this.cfg.enemies.WAVES;
    if (e.ccImm > 0) e.ccImm--;
    if (e.cross) {
      // 2026-12-28 WD-179：魅惑跨格途中不累计停滞、不触发速推保底
    } else if (e.rushTicks > 0) {
      e.rushTicks--; e.stun = 0; e.freeze = 0; e.ccImm = 0; e.stallTicks = 0; e.progressDist = e.dist;
    } else if (e.dist > (e.progressDist || 0) + 20) {
      e.progressDist = e.dist; e.stallTicks = 0;
    } else {
      e.stallTicks = (e.stallTicks || 0) + 1;
      if (e.stallTicks >= wp.stallAfterTicks) {
        e.stun = 0; e.freeze = 0; e.ccImm = 0; e.rushTicks = wp.stallRushTicks; e.stallTicks = 0; e.progressDist = e.dist;
      }
    }
    // 2026-12-26 v3 的敌方状态（都只做低调提示，见 draw.enemies；E07）：
    //   vuln 李典「易伤」倒计时；pctBurn 按"攻击力百分比"的灼烧（黄盖火计 / 诸葛连弩火箭），每秒一跳；
    //   moon 落月弓的月光，到点受最大生命一定比例的伤害；retreat 马谡「攻心」的倒退
    if (e.vuln > 0) e.vuln--;
    if (e.pctBurn) {
      e.pctBurn.ticks--;
      if (e.pctBurn.ticks % 20 === 0) {
        this.hit(B, e, e.pctBurn.dmg, this.unitById(B, e.pctBurn.srcId));
        if (e.hp <= 0) continue;
      }
      if (e.pctBurn.ticks <= 0) e.pctBurn = null;
    }
    if (e.moon) {
      e.moon.ticks--;
      if (e.moon.ticks <= 0) {
        var moonDmg = e.moon.dmg, moonSrc = this.unitById(B, e.moon.srcId);
        e.moon = null;
        this.emit({ t: 'moonslash', b: B.idx, x: e.x, y: e.y });
        this.hit(B, e, moonDmg, moonSrc);
        if (e.hp <= 0) continue;
      }
    }
    // 2026-12-24 关羽「僵直」：freeze 与 stun 都会停步，但分开计时/显示（僵直没有晕眩提示）
    var wasFrozen = (e.freeze || 0) > 0, wasStunned = e.stun > 0;
    if (e.freeze > 0) e.freeze--;
    if (e.stun > 0) e.stun--;
    if (wasFrozen || wasStunned) continue;
    // 2026-12-27 守关将预警/施法期间站定蓄力，不前进
    if (e.cast) continue;
    // 2026-12-28 WD-179：魅惑转化的敌兵先直线穿越棋盘走到貂蝉身后，踏上路径后恢复沿路径推进
    if (e.cross) { this.updateCross(B, e); continue; }
    if (e.retreat) { this.retreatEnemy(B, e); continue; }
    this.moveEnemy(B, e);
  }
  // 铁胎弓火龙的燃烧路径在敌人走完本帧后结算
  this.updateFireZones(B);
  // 2026-12-24 马超专武「拒敌枪阵」：在敌人走完本帧后再判定，刚越过枪阵的敌人本帧即不再被打
  this.updateSpearArrays(B);
  // 敌人先走到本帧终点，再结算本帧到期的命中：伤害事件里的坐标就是目标此刻的位置
  this.runImpacts(B);
  this.sweep(B);
  if (B.hearts <= 0) B.dead = true;
};

// 电脑（有 controllers 的那一方）有主动技能时，冷却好了就放；玩家这边只认点击命令。
Battle.prototype.autoCast = function (B) {
  var i, a;
  if (!B.activeSkills || !B.activeSkills.length) return;
  for (i = 0; i < B.activeSkills.length; i++) {
    a = B.activeSkills[i];
    if (!a || a.cd > 0) continue;
    if (B.enemies.length > 0 || a.id === 'jiliang' || a.id === 'yuanjun' || a.id === 'gubing') B.castActive(this, i);
  }
};

Battle.prototype.sweep = function (B) {
  var alive = [], i;
  for (i = 0; i < B.enemies.length; i++) if (B.enemies[i].hp > 0 && !B.enemies[i].gone) alive.push(B.enemies[i]);
  B.enemies = alive;
};

// ---------- 出怪 ----------
// 2026-12-27 按 81 号设计落地：兵种配比、地图血量档位、守关将技能参数（全部是纯整数/确定性计算）。
function waveMixAt(cfg, wave) {
  var list = cfg.enemies.ENEMY_MIXES, i;
  for (i = 0; i < list.length; i++) if (wave >= list[i].from && wave <= list[i].to) return list[i].w;
  return list[list.length - 1].w;
}
function mapHpPct(map) { return (map && map.hpPct) ? map.hpPct : 100; }
function bossTierIdx(map) {
  var t = (map && map.tier) ? map.tier : 1;
  if (t < 1) t = 1;
  if (t > 4) t = 4;
  return t - 1;
}
// 2026-12-28 82 号：守关将速度档（快 36 / 中 24 / 慢 16 / 极慢 12），缺省慢档 16 保持旧存档/旧测试兼容。
function bossSpeedInfo(cfg, key) {
  var T = cfg.enemies.BOSS_SPEED_TIERS || {};
  var d = T[key] || T.slow || null;
  if (!d) return { key: 'slow', speed: ((cfg.enemies.BOSS_CFG && cfg.enemies.BOSS_CFG.speed) || 16), gait: 'slow' };
  return { key: d.key || key || 'slow', speed: d.speed, gait: d.gait || 'slow' };
}
// 把 BOSS_SKILLS 的 Ⅰ 档初值按地图档位 Ⅰ–Ⅳ 缩放（CD−1s/档下限 6s、持续+1s/档、幅度+3%/档、Ⅲ/Ⅳ 多目标+1）。
function bossSkillParams(cfg, kind, tierIdx) {
  var S = cfg.enemies.BOSS_SKILLS[kind], T = cfg.enemies.BOSS_TIER, o = {}, k;
  if (!S || !T) return null;
  for (k in S) o[k] = S[k];
  o.cd = Math.max(T.cdMin, (S.cd || 0) - T.cdCut * tierIdx);
  // 2026-12-28 WD-175：火攻按要求固定「攻速 -50% 持续 3 秒」，不随档位放大（flatDur/flatMag）；其余持续/幅度仍按档位缩放。
  if (S.dur !== undefined) o.dur = S.flatDur ? S.dur : S.dur + T.durAdd * tierIdx;
  if (S.healPct !== undefined) o.healPct = S.healPct + T.magPct * tierIdx;
  if (S.speedPct !== undefined) o.speedPct = S.speedPct + T.magPct * tierIdx;
  if (S.spdPct !== undefined) o.spdPct = S.spdPct + T.magPct * tierIdx;
  if (S.atkSpdPct !== undefined) o.atkSpdPct = S.flatMag ? S.atkSpdPct : S.atkSpdPct + T.magPct * tierIdx;
  if (S.shieldPct !== undefined) o.shieldPct = S.shieldPct + T.magPct * tierIdx;
  if (S.targets !== undefined) o.targets = Math.min(S.maxTargets || S.targets, S.targets + (tierIdx >= T.multiFrom ? T.multiAdd : 0));
  o.tier = tierIdx;
  o.lag = S.lag || 0;
  return o;
}
function unitCellCenter(map, cell) {
  return { x: (cell % map.cols) * MILLI + 500, y: Math.floor(cell / map.cols) * MILLI + 500 };
}

// 2026-12-28 用户裁决（WD-170）：每波只出一个兵种。开波时按当前波配比权重掷 1 次，整波普通敌兵都用这个兵种；
// 使用棋盘自己的 B.rng，同种子可重演；守关将（boss）不受影响。
Battle.prototype.pickWaveType = function (B) {
  // 2026-12-29 WD-183：只从后台启用的进攻方兵种里按原配比权重抽取（全启用时与原逻辑完全一致）
  var full = this.cfg.enemies.ENEMY_TYPE_ORDER, w = waveMixAt(this.cfg, B.wave), order = this.enemyOrder || full,
    r = B.rng.int(100), acc = 0, i, id;
  for (i = 0; i < full.length; i++) {
    id = full[i];
    if (order.indexOf(id) < 0) continue;
    acc += w[i] || 0;
    if (r < acc) return id;
  }
  return order[0] || full[0];
};

Battle.prototype.updateWaves = function (B) {
  var W = this.cfg.enemies.WAVES;
  if (B.spawnLeft > 0 || B.bossLeft > 0) {
    if (this.tick < B.spawnTick) return;
    var spawned = this.spawnEnemy(B, this.rollEnemy(B, B.spawnLeft === 0));
    if (B.spawnLeft > 0) B.spawnLeft--;
    else B.bossLeft--;
    // 2026-12-28 WD-178：按上一只的速度算队列间距（慢速「兵」/后期不再因为间隔缩短而挤成一排）
    B.spawnTick = this.tick + this.spawnIntervalTicks(B, spawned);
    if (B.spawnLeft === 0 && B.bossLeft === 0) {
      // 2026-12-28 WD-173：第 30 波最后一只出完后最多再等 25 秒强制裁决，不再开第 31 波
      if (B.wave >= W.finalWave) B.finalJudgeTick = this.tick + W.finalJudgeDelayTicks;
      else B.nextWaveTick = this.tick + W.waveGapTicks;
    }
    return;
  }
  if (this.tick < B.nextWaveTick) return;
  if (B.wave >= W.finalWave) return;   // 硬停：最多打到第 30 波
  B.wave++;
  B.spawnLeft = this.waveSize(B);
  // 每波只出一种兵种：开波时定下本波兵种，整波普通敌兵保持一致（井然有序）
  B.waveType = this.pickWaveType(B);
  // 2026-12-29 WD-183：后台把本图守关将全部禁用时，该波不再出守关将（退化为普通波）
  B.bossLeft = (B.wave % W.bossEvery === 0 && this.bossList && this.bossList.length) ? 1 : 0;
  // 2026-12-27 敌将「复活」的记录只保留本波：每开新波清空本波死亡池与复活次数
  B.waveDead = [];
  B.waveRevives = 0;
  // 被动「回春」：每 5 波回复若干颗心（不超过上限）
  if (B.mods && B.mods.healPer5 > 0 && B.wave % 5 === 0 && B.hearts < B.maxHearts) {
    var before = B.hearts;
    B.hearts = Math.min(B.maxHearts, B.hearts + B.mods.healPer5);
    this.emit({ t: 'heal', b: B.idx, n: B.hearts - before, hearts: B.hearts });
  }
  // 2026-12-28 WD-177：守关将波次的 wave 事件带上本波主将名与技能名（按与 rollEnemy 相同的
  // B.bossCount 轮换规则提前算好，不掷随机数、不改确定性），界面波次横幅直接写明是谁、什么技能。
  var bossName = '', bossSkill = '', bossSkillName = '';
  if (B.bossLeft && this.bossList && this.bossList.length) {
    var bi = B.bossCount % this.bossList.length;
    bossName = this.bossList[bi].name || '敌将';
    bossSkill = this.bossList[bi].skill || '';
    var skDef = bossSkill && this.cfg.enemies.BOSS_SKILLS[bossSkill];
    bossSkillName = skDef && skDef.name ? skDef.name : '';
  }
  this.emit({ t: 'wave', b: B.idx, n: B.wave, type: B.waveType || '', bossName: bossName, bossSkill: bossSkill, bossSkillName: bossSkillName });
  this.updateWaves(B);
};

// 2026-12-27 每帧衰减本方的敌方技能状态（锁格 / 降雨 / 断粮 / 黄天 / 小兵混乱·眩晕·火攻）
Battle.prototype.updateBoardStatuses = function (B) {
  var c, L, i, u;
  if (B.rainTicks > 0) B.rainTicks--;
  if (B.famineTicks > 0) B.famineTicks--;
  if (B.htTicks > 0) B.htTicks--;
  if (B.locked) {
    for (c in B.locked) {
      L = B.locked[c];
      if (!L) continue;
      L.ticks--;
      if (L.ticks <= 0) { delete B.locked[c]; this.emit({ t: 'unlock', b: B.idx, c: parseInt(c, 10) }); }
    }
  }
  for (i = 0; i < B.units.length; i++) {
    u = B.units[i];
    if (u.hitPop > 0) u.hitPop--;
    if (u.chaosTicks > 0) u.chaosTicks--;
    if (u.stunTicks > 0) u.stunTicks--;
    if (u.fireTicks > 0) {
      u.fireTicks--;
      if (u.fireTicks <= 0) { u.fireTicks = 0; u.firePct = 0; }
    }
  }
};

// ---------- 2026-12-27 守关将技能（14 个，全部只在 core 里结算，确定性） ----------
Battle.prototype.livingTroops = function (B) {
  var out = [], i, u;
  for (i = 0; i < B.units.length; i++) {
    u = B.units[i];
    if (u.kind === 'troop') out.push(u);
  }
  return out;
};
Battle.prototype.waveLevel = function (B) {
  var W = this.cfg.enemies.WAVES;
  return Math.min(W.levelMax, this.minLevel + Math.floor((B.wave - 1) / W.levelStepWaves));
};
// 守关将倒下：立刻解锁它锁住的全部格子（设计：击杀该 Boss 立即全部解锁）
Battle.prototype.onBossKilled = function (B, e) {
  var c, L, changed = false;
  if (!B.locked) return;
  for (c in B.locked) {
    L = B.locked[c];
    if (L && L.src === e.id) { delete B.locked[c]; changed = true; }
  }
  if (changed) this.emit({ t: 'unlock', b: B.idx, c: -1, all: true });
};
// 预警前先确定目标（不满足施放条件就返回 null，本次不进入预警也不进 CD）
Battle.prototype.buildBossCast = function (B, e, sp) {
  var kind = e.skill, map = this.map, out = { kind: kind, ticks: sp.warn, totalWarn: sp.warn, lag: sp.lag || 0, params: sp, targets: [], cells: [], pts: [] };
  var list, i, u, idx, avail, n, c, cap, active, L, total, d, pp, snap;
  function ptU(uu) { var p = unitCenter(map, uu); return [p.x, p.y]; }
  function ptC(cc) { var p = unitCellCenter(map, cc); return [p.x, p.y]; }
  function byLevelAsc(a, b) { return a.level === b.level ? a.id - b.id : a.level - b.level; }
  function byLevelDesc(a, b) { return a.level === b.level ? a.id - b.id : b.level - a.level; }
  if (kind === 'meihuo') {
    list = this.livingTroops(B);
    if (!list.length) return null;
    // 优先等级 ≤ maxTargetLevel（默认 2 级）的小兵，再按等级从低到高
    cap = sp.maxTargetLevel || 2;
    list.sort(function (a, b) {
      var ap = a.level <= cap ? 0 : 1, bp = b.level <= cap ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return byLevelAsc(a, b);
    });
    u = list[0];
    out.targets.push({ id: u.id, cell: u.cell, level: u.level });
    out.pts.push(ptU(u));
    out.cell = u.cell;
  } else if (kind === 'shibing') {
    list = this.livingTroops(B);
    if (!list.length) return null;
    list.sort(byLevelAsc);
    u = list[0];
    out.targets.push({ id: u.id, cell: u.cell, level: u.level });
    out.pts.push(ptU(u));
    out.cell = u.cell;
  } else if (kind === 'hunluan' || kind === 'huoqong') {
    avail = this.livingTroops(B);
    if (!avail.length) return null;
    n = Math.min(sp.targets || 1, avail.length);
    for (i = 0; i < n; i++) {
      idx = B.rng.int(avail.length);
      u = avail[idx];
      avail.splice(idx, 1);
      out.targets.push({ id: u.id, cell: u.cell, level: u.level });
      out.pts.push(ptU(u));
      if (out.cell === undefined) out.cell = u.cell;
    }
  } else if (kind === 'xuanyun') {
    list = this.livingTroops(B);
    if (!list.length) return null;
    list.sort(byLevelDesc);
    n = Math.min(sp.targets || 1, list.length);
    for (i = 0; i < n; i++) {
      u = list[i];
      out.targets.push({ id: u.id, cell: u.cell, level: u.level });
      out.pts.push(ptU(u));
      if (out.cell === undefined) out.cell = u.cell;
    }
  } else if (kind === 'fengyin') {
    list = this.livingTroops(B);
    if (!list.length) return null;
    for (i = 0; i < list.length; i++) if (list[i].seal) return null;   // 已有封印时不再继续封
    list.sort(byLevelDesc);
    u = list[0];
    out.targets.push({ id: u.id, cell: u.cell, level: u.level });
    out.pts.push(ptU(u));
    out.cell = u.cell;
  } else if (kind === 'yaji') {
    list = this.livingTroops(B);
    for (i = 0; i < list.length; i++) if (list[i].level <= 1) list.splice(i--, 1);
    if (!list.length) return null;
    list.sort(byLevelDesc);
    u = list[0];
    out.targets.push({ id: u.id, cell: u.cell, level: u.level });
    out.pts.push(ptU(u));
    out.cell = u.cell;
  } else if (kind === 'suoge') {
    active = 0;
    if (B.locked) for (c in B.locked) { L = B.locked[c]; if (L && L.ticks > 0) active++; }
    // 2026-12-28 审查 B6：上限读配置（suoge.maxTargets；Ⅰ/Ⅱ 档用 capLow=2，Ⅲ/Ⅳ 档用 maxTargets=3）
    cap = (sp.tier >= 2) ? (sp.maxTargets || 3) : (sp.capLow || sp.maxTargets || 2);
    if (active >= cap) return null;
    avail = B.freeCells();
    n = Math.min(sp.targets || 1, cap - active, avail.length);
    if (n <= 0) return null;
    for (i = 0; i < n; i++) {
      idx = B.rng.int(avail.length);
      c = avail[idx];
      avail.splice(idx, 1);
      out.cells.push(c);
      out.pts.push(ptC(c));
    }
    out.cell = out.cells[0];
  } else if (kind === 'fuhuo') {
    if ((B.waveRevives || 0) >= (sp.perWave || 2)) return null;
    avail = [];
    for (i = 0; i < (B.waveDead ? B.waveDead.length : 0); i++) if (!B.waveDead[i].revived) avail.push(B.waveDead[i]);
    if (!avail.length) return null;
    // 2026-12-28 WD-179：招魂预警直接标在亡魂阵亡处（旧快照没有坐标时退回路径入口）
    snap = avail[0];
    if (typeof snap.dist === 'number') {
      total = map.pathLen[B.idx];
      pp = pathPointAtDist(map.paths[B.idx], total, snap.dist);
      out.pts.push([pp.x, pp.y]);
    } else if (typeof snap.x === 'number' && typeof snap.y === 'number') {
      out.pts.push([snap.x, snap.y]);
    } else {
      pp = map.paths[B.idx][0];
      out.pts.push([pp[0], pp[1]]);
    }
  } else if (kind === 'qixi') {
    total = map.pathLen[B.idx];
    d = Math.floor(total * (sp.spawnPct || 50) / 100);
    pp = pathPointAtDist(map.paths[B.idx], total, d);
    out.pts.push([pp.x, pp.y]);
  } else if (kind === 'tieji') {
    // 铁骑号令：蓄力法阵在守关将脚下；真正出兵在结算时从其身后按波次数量出现
    out.pts.push([e.x, e.y]);
  } else if (kind === 'huangtian' || kind === 'jiangyu' || kind === 'duanliang' || kind === 'jushou') {
    out.pts.push([e.x, e.y]);
  } else {
    return null;
  }
  return out;
};
Battle.prototype.updateBoss = function (B, e) {
  if (!e.skill) return;
  // 被眩晕/僵直控制时，技能预警与计时都停住（设计：控制 Boss 仍可生效）
  if ((e.stun || 0) > 0 || (e.freeze || 0) > 0) return;
  // 黄天持续期间：自身每秒（20 帧）回复 regenPct% 最大生命
  if (e.htTicks > 0) {
    e.htTicks--;
    e.htRegenTicks = (e.htRegenTicks || 0) - 1;
    if (e.htRegenTicks <= 0) {
      e.htRegenTicks = 20;
      if (e.hp > 0 && e.hp < e.maxHp) {
        var heal = Math.max(1, Math.floor(e.maxHp * (e.htRegenPct || 0) / 100));
        e.hp = Math.min(e.maxHp, e.hp + heal);
        this.emit({ t: 'enemyRegen', b: B.idx, id: e.id, x: e.x, y: e.y, n: heal });
      }
    }
  }
  if (e.cast) {
    // 2026-12-28 WD-175：有弹道的技能在预警结束后先进入飞行段（e.cast.travel 倒计时），
    // 落地那一帧才真正结算并发出 enemySkill（命中事件），让「我方单位被命中后的效果」与弹道对齐。
    if (e.cast.travel > 0) {
      e.cast.travel--;
      if (e.cast.travel <= 0) {
        var cT = e.cast;
        e.cast = null;
        this.executeBossCast(B, e, cT);
      }
      return;
    }
    e.cast.ticks--;
    if (e.cast.ticks > 0) return;
    if ((e.cast.lag || 0) > 0) {
      e.cast.travel = e.cast.lag;
      var spL = e.cast.params || {};
      this.emit({
        t: 'enemySkillLaunch', b: B.idx, id: e.id, boss: e.name, skill: e.cast.kind, skillName: spL.name,
        x: e.x, y: e.y, pts: e.cast.pts, cells: e.cast.cells, travelTicks: e.cast.lag, tier: spL.tier || 0
      });
      return;
    }
    var c = e.cast;
    e.cast = null;
    this.executeBossCast(B, e, c);
    return;
  }
  if (e.skillCd > 0) { e.skillCd--; return; }
  var sp = bossSkillParams(this.cfg, e.skill, e.skillTier || 0);
  if (!sp) return;
  var cast = this.buildBossCast(B, e, sp);
  if (!cast) { e.skillCd = 10; return; }
  e.cast = cast;
  this.emit({
    t: 'enemySkillWarn', b: B.idx, id: e.id, boss: e.name, skill: e.skill, skillName: sp.name,
    x: e.x, y: e.y, pts: cast.pts, cells: cast.cells, cell: cast.cell === undefined ? -1 : cast.cell, ticks: cast.ticks
  });
};
// 预警结束，真正结算技能效果并发出敌方技能事件（画面层据此播特效）
Battle.prototype.executeBossCast = function (B, e, c) {
  var sp = c.params, kind = c.kind, i, u, t, heal, base, p, cp, pts = [], cc, snap, ent, hp, total, d, pp, wlvl, td, sh;
  e.castFlash = this.cfg.enemies.BOSS_CAST.flashTicks;
  // 2026-12-28 WD-175：飞行时间计入原冷却（总循环仍 = warn + cd ≈5.05 秒），避免慢弹道把整体节奏拖慢
  e.skillCd = Math.max(1, (sp.cd || 0) - (sp.lag || 0));
  var ev = { t: 'enemySkill', b: B.idx, id: e.id, boss: e.name, skill: kind, skillName: sp.name,
             x: e.x, y: e.y, pts: pts, targets: [], cells: [], interrupted: false, heal: 0, amount: 0, tier: sp.tier || 0 };
  function findT(spec) {
    var k, uu = null;
    for (k = 0; k < B.units.length; k++) if (B.units[k].id === spec.id) { uu = B.units[k]; break; }
    if (!uu || uu.kind !== 'troop') return null;
    return uu;
  }
  if (kind === 'meihuo') {
    t = c.targets[0];
    u = findT(t);
    // 预警期间拖回兵营（单位消失）、升级（等级变化）或挪走（格子变化）都会打断
    if (!u || u.level !== t.level || u.cell !== t.cell) { ev.interrupted = true; this.emit(ev); return; }
    p = unitCenter(this.map, u);
    pts.push([p.x, p.y]);
    ev.cells.push(u.cell);
    var tch = this.cfg.units.TROOPS[u.type] ? this.cfg.units.TROOPS[u.type].char : '兵';
    // 画面用：记下原单位字/等级，命中时画「桃心缠住 → 字变敌兵红」的转化过程
    ev.oldCh = tch; ev.oldLevel = t.level; ev.oldType = u.type;
    B.removeUnit(u);
    base = Math.max(1, this.enemyBaseHp(B.wave, t.level, 100) * 2);
    // 2026-12-28 WD-179（用户原话）：桃心命中后原地化作带粉心的敌兵——小兵立刻变成敌人标识，
    // 穿越棋盘径直往貂蝉身后走，踏上路径后再作为普通敌人沿路径进攻（不再从路径入口重新走出）。
    total = this.map.pathLen[B.idx];
    var joinBehind = (sp.joinBehind !== undefined && sp.joinBehind !== null) ? sp.joinBehind : 1000;
    var joinDist = Math.max(0, e.dist - joinBehind);
    pp = pathPointAtDist(this.map.paths[B.idx], total, joinDist);
    ent = this.spawnEnemy(B, { boss: false, type: 'converted', char: tch, name: '', level: t.level, hp: base,
                               speed: sp.speed, hearts: 1, reward: 1, dist: 0, converted: true });
    ent.dist = joinDist;
    ent.x = p.x; ent.y = p.y;
    ent.progressDist = joinDist;   // 跨格途中不算「停滞」，不触发速推保底
    ent.cross = {
      sx: p.x, sy: p.y, tx: pp.x, ty: pp.y, t: 0,
      total: Math.max(1, Math.ceil(Math.max(Math.abs(pp.x - p.x), Math.abs(pp.y - p.y)) / Math.max(1, sp.crossSpeed || sp.speed || 20))),
      joinDist: joinDist
    };
    ev.amount = base;
  } else if (kind === 'shibing') {
    t = c.targets[0];
    u = findT(t);
    if (!u) { ev.interrupted = true; this.emit(ev); return; }
    p = unitCenter(this.map, u);
    pts.push([p.x, p.y]);
    ev.cells.push(u.cell);
    ev.oldCh = this.cfg.units.TROOPS[u.type] ? this.cfg.units.TROOPS[u.type].char : '兵';
    ev.oldLevel = u.level; ev.oldType = u.type;
    B.removeUnit(u);
    heal = Math.floor(e.maxHp * sp.healPct / 100);
    e.hp = Math.min(e.maxHp, e.hp + heal);
    ev.heal = heal;
  } else if (kind === 'hunluan' || kind === 'xuanyun' || kind === 'huoqong') {
    for (i = 0; i < c.targets.length; i++) {
      t = c.targets[i];
      u = findT(t);
      if (!u) continue;
      if (kind === 'hunluan') { if (sp.dur > (u.chaosTicks || 0)) u.chaosTicks = sp.dur; }
      else if (kind === 'xuanyun') { if (sp.dur > (u.stunTicks || 0)) u.stunTicks = sp.dur; }
      else {
        if (sp.dur > (u.fireTicks || 0)) u.fireTicks = sp.dur;
        u.firePct = sp.atkSpdPct || 50;
      }
      u.hitPop = 8;   // 命中瞬间的受击弹跳/白闪（只影响画面，倒计时逐帧衰减）
      p = unitCenter(this.map, u);
      pts.push([p.x, p.y]);
      ev.cells.push(u.cell);
      ev.targets.push(u.id);
    }
    if (!pts.length) ev.interrupted = true;
  } else if (kind === 'fengyin') {
    t = c.targets[0];
    u = findT(t);
    if (!u) { ev.interrupted = true; this.emit(ev); return; }
    for (i = 0; i < B.units.length; i++) if (B.units[i].seal) { ev.interrupted = true; this.emit(ev); return; }
    u.seal = true;
    u.hitPop = 8;
    p = unitCenter(this.map, u);
    pts.push([p.x, p.y]);
    ev.cells.push(u.cell);
    ev.targets.push(u.id);
  } else if (kind === 'suoge') {
    var active = 0, cct, LL;
    if (B.locked) for (cct in B.locked) { LL = B.locked[cct]; if (LL && LL.ticks > 0) active++; }
    var cap = (sp.tier >= 2) ? (sp.maxTargets || 3) : (sp.capLow || sp.maxTargets || 2);
    for (i = 0; i < c.cells.length && active < cap; i++) {
      cc = c.cells[i];
      if (!B.buildable(cc) || B.cellUnit[cc] || (B.locked[cc] && B.locked[cc].ticks > 0)) continue;
      B.locked[cc] = { ticks: sp.dur, src: e.id };
      active++;
      ev.cells.push(cc);
      cp = unitCellCenter(this.map, cc);
      pts.push([cp.x, cp.y]);
    }
    if (!ev.cells.length) ev.interrupted = true;
  } else if (kind === 'fuhuo') {
    snap = null;
    if ((B.waveRevives || 0) < (sp.perWave || 2)) {
      for (i = 0; i < (B.waveDead ? B.waveDead.length : 0); i++) if (!B.waveDead[i].revived) { snap = B.waveDead[i]; break; }
    }
    if (!snap) { ev.interrupted = true; this.emit(ev); return; }
    snap.revived = true;
    B.waveRevives = (B.waveRevives || 0) + 1;
    // 2026-12-28 用户补充：复活的小兵变成「尸」字亡魂——速度变快、血量变厚（默认 150% 血 / 150% 速）。
    hp = Math.max(1, Math.floor(snap.maxHp * (sp.hpPct || 150) / 100));
    var corpseSpeed = Math.max(1, Math.floor((snap.speed || 26) * (sp.speedPct || 150) / 100));
    // 2026-12-28 WD-179（用户原话）：从原单位阵亡处直接变成尸体，然后继续沿路径进攻（不再从入口生成）。
    var sdist = (typeof snap.dist === 'number' && snap.dist > 0) ? snap.dist : 0;
    ent = this.spawnEnemy(B, { boss: false, type: snap.type, char: sp.char || '尸', name: '', level: snap.level, hp: hp,
                               speed: corpseSpeed, hearts: snap.hearts, reward: snap.reward, dist: sdist });
    ent.revived = true;
    ent.corpse = true;
    if (!sdist && typeof snap.x === 'number' && typeof snap.y === 'number') { ent.x = snap.x; ent.y = snap.y; }
    pts.push([ent.x, ent.y]);
    ev.corpseCh = sp.char || '尸';
    ev.corpse = true;
    ev.amount = hp;
  } else if (kind === 'huangtian') {
    B.htTicks = sp.dur;
    B.htPct = sp.speedPct;
    e.htTicks = sp.dur;
    e.htRegenTicks = 20;
    e.htRegenPct = sp.regenPct;
    pts.push([e.x, e.y]);
    ev.amount = sp.dur;
  } else if (kind === 'jiangyu') {
    B.rainTicks = sp.dur;
    B.rainPct = sp.spdPct;
    pts.push([e.x, e.y]);
    ev.amount = sp.dur;
  } else if (kind === 'yaji') {
    // 2026-12-28 WD-175：降级变形——目标变成另一个兵种（按 BOSS_MORPH 固定对照）并降 1 级；
    //   仍只用确定性数据（不抽 RNG），变形后更新 u.code 让校验和/回放同步。
    t = c.targets[0];
    u = findT(t);
    if (!u || u.level <= 1) { ev.interrupted = true; this.emit(ev); return; }
    var ftype = u.type, flv = u.level, fdef = this.cfg.units.TROOPS[ftype];
    var mmap = sp.morphMap || this.cfg.enemies.BOSS_MORPH || {};
    var ntype = mmap[ftype] || 'dao';
    if (ntype === ftype) ntype = (ftype === 'dao' ? 'gong' : 'dao');
    var nl = Math.max(1, flv - (sp.levelCut || 1));
    var ndef = this.cfg.units.TROOPS[ntype] || this.cfg.units.TROOPS.dao;
    B.morphTroop(u, ntype, nl);
    ev.amount = flv;
    ev.fromType = ftype; ev.toType = ntype;
    ev.fromLevel = flv; ev.toLevel = nl;
    ev.fromCh = fdef ? fdef.char : '兵'; ev.toCh = ndef ? ndef.char : '兵';
    p = unitCenter(this.map, u);
    pts.push([p.x, p.y]);
    ev.cells.push(u.cell);
    ev.targets.push(u.id);
  } else if (kind === 'duanliang') {
    B.famineTicks = sp.dur;
    pts.push([e.x, e.y]);
    ev.amount = sp.dur;
  } else if (kind === 'jushou') {
    sh = Math.floor(e.maxHp * sp.shieldPct / 100);
    e.shield = Math.max(e.shield || 0, sh);
    e.shieldTicks = Math.max(e.shieldTicks || 0, sp.dur);
    pts.push([e.x, e.y]);
    ev.amount = sh;
  } else if (kind === 'qixi') {
    total = this.map.pathLen[B.idx];
    d = Math.floor(total * (sp.spawnPct || 50) / 100);
    pp = pathPointAtDist(this.map.paths[B.idx], total, d);
    wlvl = this.waveLevel(B);
    td = this.cfg.enemies.ENEMY_TYPES[sp.type || 'zu'] || this.cfg.enemies.ENEMY_TYPES.zu;
    for (i = 0; i < (sp.count || 2); i++) {
      hp = this.enemyBaseHp(B.wave, wlvl, td.hpPct);
      this.spawnEnemy(B, { boss: false, type: sp.type || 'zu', char: td.char, name: '', level: wlvl, hp: hp,
                           speed: td.speed, hearts: td.hearts, reward: td.reward, dist: d });
      pts.push([pp.x, pp.y]);
    }
  } else if (kind === 'tieji') {
    // 2026-12-28 82 号 + 用户补充：铁骑号令召唤西凉骑兵。
    // 数量按当前波次决定：第 5 波 1 只、10 波 2 只、15 波 3 只、20 波 4 只、25 波起 5 只（上限 maxCount）。
    // 骑兵等级/血量随当波成长（与普通敌兵共用同一套确定性公式，不额外抽随机数），速度固定 44（全场最快）。
    var aliveQi = 0;
    for (i = 0; i < B.enemies.length; i++) {
      if (B.enemies[i] && !B.enemies[i].gone && B.enemies[i].hp > 0 && B.enemies[i].type === 'qibing') aliveQi++;
    }
    var cnt = Math.max(1, Math.floor((B.wave + 4) / 5));
    if (sp.maxCount && cnt > sp.maxCount) cnt = sp.maxCount;
    var room = (sp.maxAlive || 8) - aliveQi;
    var nSpawn = Math.min(cnt, room);
    td = this.cfg.enemies.ENEMY_TYPES.qibing || this.cfg.enemies.ENEMY_TYPES.zu;
    if (nSpawn <= 0) { ev.interrupted = true; this.emit(ev); return; }
    wlvl = this.waveLevel(B);
    for (i = 0; i < nSpawn; i++) {
      hp = this.enemyBaseHp(B.wave, wlvl, td.hpPct);
      d = Math.max(0, e.dist - (sp.spawnBack || 70) - i * (sp.spawnGap || 40));
      ent = this.spawnEnemy(B, { boss: false, type: 'qibing', char: td.char, name: '', level: wlvl, hp: hp,
                                 speed: td.speed, hearts: td.hearts, reward: td.reward, dist: d, summoned: true });
      pts.push([ent.x, ent.y]);
    }
    ev.amount = nSpawn;
    ev.count = cnt;
  } else {
    ev.interrupted = true;
  }
  this.emit(ev);
};
// 2026-12-28 WD-178：同波下一只的出场间隔。
// 基础间隔仍按 WAVES.spawnGapBase − spawnGapStep×波数（受 spawnGapMin 托底），
// 但不能比「上一只在这段时间里走出 WAVES.spawnSpacingMilli 毫格」更短，否则速度慢的兵会叠在一起；
// 下一只是守关将时改用 bossSpawnSpacingMilli（更宽），避免大字和普通兵重叠。
Battle.prototype.spawnIntervalTicks = function (B, spawned) {
  var W = this.cfg.enemies.WAVES;
  var gap = Math.max(W.spawnGapMin, W.spawnGapBase - W.spawnGapStep * B.wave);
  var speed = spawned && spawned.speed ? spawned.speed : 26;
  var nextBoss = B.spawnLeft === 0 && B.bossLeft > 0;
  var milli = nextBoss ? (W.bossSpawnSpacingMilli || W.spawnSpacingMilli || 0) : (W.spawnSpacingMilli || 0);
  if (milli > 0) {
    var minGap = Math.ceil(milli / Math.max(1, speed));
    if (minGap > gap) gap = minGap;
  }
  return gap;
};
Battle.prototype.waveSize = function (B) {
  var W = this.cfg.enemies.WAVES, stepW = W.countStepWaves || 1;
  return Math.min(W.countCap, W.countBase + Math.floor((B.wave - 1) / stepW) * W.countStep + B.rng.int(W.countJitter + 1));
};

var hpMul = { key: null, list: [] };
// 每波血量倍率（第 1 波 = 1000 = ×1.0）。2026-12-30 T4：新增后段破局成长——
// 第 hpRampFromWave 波起每波成长改用 hpRampPct；缓存键带上这两个值，改配置不会读到旧倍率。
function waveMul(W, w) {
  var from = W.hpRampFromWave || 0, late = W.hpRampPct || 0;
  var key = W.hpStepPct + '|' + from + '|' + late;
  if (hpMul.key !== key) { hpMul.key = key; hpMul.list = [1000]; }
  while (hpMul.list.length < w) {
    var n = hpMul.list.length + 1;
    var pct = (from > 0 && n >= from) ? late : W.hpStepPct;
    hpMul.list.push(Math.floor(hpMul.list[hpMul.list.length - 1] * (100 + pct) / 100));
  }
  return hpMul.list[w - 1];
}

// 普通敌兵血量：3 × 等级 × 1.2^(波−1) × 兵种倍率 × 地图难度系数（纯整数，取整一次）
Battle.prototype.enemyBaseHp = function (wave, lvl, typeHpPct) {
  var W = this.cfg.enemies.WAVES;
  return Math.floor((W.hpPerLevel || 3) * lvl * waveMul(W, wave) * (typeHpPct || 100) * mapHpPct(this.map) / 10000000);
};

Battle.prototype.rollEnemy = function (B, boss) {
  var W = this.cfg.enemies.WAVES, BP = this.cfg.enemies.BOSS_CFG, T = this.cfg.enemies.ENEMY_TYPES, order = this.enemyOrder || this.cfg.enemies.ENEMY_TYPE_ORDER;
  // v0.6.26：起始等级用局外存档传入的 minLevel（未传时仍是 WAVES.levelBase=2）
  var lvl = Math.min(W.levelMax, this.minLevel + Math.floor((B.wave - 1) / W.levelStepWaves));
  if (B.rng.int(100) < W.levelJitterPct) lvl = Math.min(W.levelMax, lvl + 1);
  if (boss && (!this.bossList || !this.bossList.length)) boss = false;
  if (!boss) {
    // 2026-12-28（WD-170）：整波只用 B.waveType 这一种兵；批次外/旧测试直接调 rollEnemy 时按当前波补掷一次并缓存
    var key = B.waveType, def;
    if (!key || order.indexOf(key) < 0) { B.waveType = this.pickWaveType(B); key = B.waveType; }
    def = T[key] || T.zei;
    return { boss: false, type: key, char: key === 'other' ? (this.map.otherChar || '异') : def.char,
             name: '', level: lvl, hp: this.enemyBaseHp(B.wave, lvl, def.hpPct),
             speed: def.speed, hearts: def.hearts, reward: def.reward };
  }
  var hpBase = this.enemyBaseHp(B.wave, lvl, 100);
  var bi = B.bossCount % this.bossList.length, bl = this.bossList[bi];
  var skill = bl.skill || '';
  var tierKey = bl.tier || 'slow';
  var spd = bossSpeedInfo(this.cfg, tierKey);
  B.bossCount++;
  return { boss: true, type: 'boss', char: BP.char || '将', name: bl.name, skill: skill, skillTier: bossTierIdx(this.map),
           level: 0, hp: hpBase * BP.hpMult, speed: spd.speed, gait: spd.gait, speedTier: spd.key,
           hearts: BP.hearts, reward: BP.reward };
};

Battle.prototype.spawnEnemy = function (B, s) {
  var pts = this.map.paths[B.idx];
  var type = s.type || (s.boss ? 'boss' : 'zei'), td = this.cfg.enemies.ENEMY_TYPES[type];
  var ch = s.char || (s.boss ? '将' : (type === 'other' ? (this.map.otherChar || '异') : (td ? td.char : '贼')));
  var skillName = '';
  if (s.skill && this.cfg.enemies.BOSS_SKILLS[s.skill]) skillName = this.cfg.enemies.BOSS_SKILLS[s.skill].name;
  var gaitKey = s.gait || (s.boss ? 'slow' : '');
  var e = {
    id: B.nextEnemyId++, code: s.boss ? 2 : 1, boss: !!s.boss, type: type, char: ch, name: s.name || '', level: s.level,
    hp: s.hp, maxHp: s.hp, speed: s.speed, hearts: s.hearts, reward: s.reward,
    dist: 0, stun: 0, freeze: 0, guard: 0, burn: 0, slowTicks: 0, slowPct: 0, gone: false, x: pts[0][0], y: pts[0][1],
    dragonBurn: 0, dragonBurnPct: 0, dragonBurnTickTicks: 20,
    // 2026-12-26 v3：易伤 / 百分比灼烧 / 月光 / 攻心倒退
    vuln: 0, vulnPct: 0, pctBurn: null, moon: null, retreat: null,
    // 2026-12-27 守关将技能：预警施法 / 冷却 / 施法动作残留 / 护盾 / 黄天回复
    skill: s.skill || '', skillTier: s.skillTier || 0,
    skillCd: s.boss && s.skill ? this.cfg.enemies.BOSS_CAST.firstDelay : 0,
    cast: null, castFlash: 0, shield: 0, shieldTicks: 0, htTicks: 0, htRegenTicks: 0, htRegenPct: 0,
    // 2026-12-28 82 号：守关将步态/速度档；ox/oy 是表现层左右摆偏移（毫格，判定仍用 x/y 中线）
    gait: gaitKey, speedTier: s.speedTier || '', walkTick: 0, ox: 0, oy: 0, sway: 0,
    // 召唤物标记（西凉骑兵）：不进本波复活池、结算奖励仍照常
    summoned: !!s.summoned,
    // 2026-12-28 WD-179：魅惑转化标记 + 跨格状态（cross 为空表示正常沿路径走）
    converted: !!s.converted, cross: null,
    // 2026-12-28 WD-173：控制免疫 / 击退递减 / 速推保底状态
    ccImm: 0, knockRes: 0, knockResAt: 0, stallTicks: 0, progressDist: 0, rushTicks: 0,
    // 2026-12-27 经验：记下打过这个敌人的己方武将 id（死亡时除击杀者外各 +1 = 0.1 经验，即助攻）
    hitBy: null
  };
  // 2026-12-29 新版降妖符：敌将登场时最大生命降低（工作默认 15% + 每级 10%）。
  if (e.boss && B.mods && B.mods.subdueBossLv > 0) {
    var subPct = Math.min(60, 15 + 10 * (B.mods.subdueBossLv - 1));
    e.maxHp = Math.max(1, Math.floor(e.maxHp * (100 - subPct) / 100));
    e.hp = e.maxHp;
  }
  B.enemies.push(e);
  if (s.dist || e.boss) { e.dist = s.dist || 0; this.placeEnemy(B, e); }
  // 2026-12-28 WD-176：带上当前波数，供界面在守关将登场提示里显示「第 X 波 · 敌将」与技能效果
  if (e.boss) this.emit({ t: 'bossSpawn', b: B.idx, id: e.id, name: e.name, skill: e.skill, skillName: skillName, wave: B.wave, x: e.x, y: e.y });
  return e;
};

// 2026-12-28 WD-179：魅惑转化的敌兵「穿越格子」——从原格直线插值到貂蝉身后的路径点，
// 全程整数运算（千分比进度，不用开方/三角函数/随机数），到达后 dist 对齐路径并恢复普通敌人行为。
Battle.prototype.updateCross = function (B, e) {
  var cr = e.cross, total = cr.total || 1, t = (cr.t || 0) + 1, ratio;
  if (t >= total) {
    e.x = cr.tx; e.y = cr.ty;
    e.cross = null;
    e.dist = cr.joinDist;
    this.placeEnemy(B, e);
    return;
  }
  cr.t = t;
  ratio = Math.floor(1000 * t / total);
  e.x = cr.sx + Math.floor((cr.tx - cr.sx) * ratio / 1000);
  e.y = cr.sy + Math.floor((cr.ty - cr.sy) * ratio / 1000);
};

Battle.prototype.moveEnemy = function (B, e) {
  var total = this.map.pathLen[B.idx], sp = e.speed, wp = this.cfg.enemies.WAVES;
  if (e.rushTicks > 0) sp = Math.floor(sp * wp.stallSpeedPct / 100);
  // 2026-12-29 新版淤泥：敌方移速 -enemySlowPct%；和单个敌人的减速相加（上限 85%）。
  var slowTotal = (e.slowTicks > 0 ? (e.slowPct || 0) : 0) + ((B.mods && B.mods.enemySlowPct) ? B.mods.enemySlowPct : 0);
  if (slowTotal > 0) sp = Math.max(1, Math.floor(sp * (100 - Math.min(85, slowTotal)) / 100));
  // 2026-12-27 敌将「黄天」：持续期间敌方全场普通小兵移速 +pct%（Boss 自己不加）
  if (!e.boss && B.htTicks > 0 && B.htPct > 0) sp = Math.floor(sp * (100 + B.htPct) / 100);
  if (sp < 1) sp = 1;
  e.dist += sp;
  if (e.dist >= total) e.dist = total;
  // 守关将每走一帧，步态相位 +1（被控/施法站定时 moveEnemy 不会被调用，所以自然停住不摆）
  if (e.boss) e.walkTick = (e.walkTick || 0) + 1;
  this.placeEnemy(B, e);
  if (e.dist >= total) this.reachDou(B, e);
};

Battle.prototype.placeEnemy = function (B, e) {
  var pts = this.map.paths[B.idx], d = e.dist, i, len;
  for (i = 0; i + 1 < pts.length; i++) {
    len = segLen(pts, i);
    if (d < len || i + 2 === pts.length) break;
    d -= len;
  }
  var a = pts[i], b = pts[i + 1];
  e.x = a[0] + Math.floor((b[0] - a[0]) * d / len);
  e.y = a[1] + Math.floor((b[1] - a[1]) * d / len);
  // 2026-12-28 82 号：只给守关将算表现层左右摆偏移（e.ox/e.oy，毫格）；核心判定继续用上面的 e.x/e.y。
  if (!e.boss) { e.ox = 0; e.oy = 0; e.sway = 0; return; }
  var G = this.cfg.enemies.BOSS_GAIT || {}, GT = this.cfg.enemies.BOSS_GAIT_TABLE || [0], GP = this.cfg.enemies.BOSS_GAIT_PEAK || 54;
  var gk = e.gait || 'slow', g = G[gk] || G.slow;
  if (!g) { e.ox = 0; e.oy = 0; e.sway = 0; return; }
  var step = Math.max(1, Math.floor((g.periodTicks || 80) / GT.length));
  var phase = Math.floor((e.walkTick || 0) / step) % GT.length;
  var val = GT[phase] || 0;
  e.sway = val;
  var amp = Math.floor(val * (g.ampMilli || 0) / GP);
  // 路径都是横平竖直的格子线：竖直段往左右摆，水平段往上下摆；斜段退化为横向偏移。
  var dx = b[0] - a[0], dy = b[1] - a[1], nx = 0, ny = 0;
  if (dy !== 0 && dx === 0) nx = dy > 0 ? 1000 : -1000;
  else if (dx !== 0 && dy === 0) ny = dx > 0 ? -1000 : 1000;
  else nx = 1000;
  e.ox = Math.floor(nx * amp / 1000);
  e.oy = Math.floor(ny * amp / 1000);
};

Battle.prototype.reachDou = function (B, e) {
  e.gone = true;
  B.hearts -= e.hearts;
  if (B.hearts < 0) B.hearts = 0;
  B.gold += this.cfg.eco.hitGold + (B.mods ? B.mods.hitBonus : 0);
  this.emit({ t: 'adou', b: B.idx, boss: e.boss });
};

// ---------- 单位行动 ----------
Battle.prototype.unitAct = function (B, u) {
  if (u.kind === 'char') return;
  // 2026-12-27 敌方技能状态：封印（永久）/ 混乱 / 眩晕期间不能出手；混乱·眩晕倒计时到点自解，拖回兵营也能解
  if (u.seal || (u.stunTicks || 0) > 0 || (u.chaosTicks || 0) > 0) return;
  // 2026-12-24 关羽「单骑」剩余时间每帧走 1（与攻击冷却同节拍）
  if (u.kind === 'hero' && u.danqiTicks > 0) u.danqiTicks--;
  // 2026-12-26 v3：狼嚎/虎啸/点钢加成的剩余时间、独孤九剑"九剑后冷却"的剩余时间（每帧走 1）
  if (u.buffTicks > 0) { u.buffTicks--; if (u.buffTicks <= 0) { u.buffSpd = 0; u.buffAtk = 0; } }
  if (u.duguCd > 0) u.duguCd--;
  if (u.kind === 'farmer') {
    u.timer++;
    // 被动「农庄」：农民产馒头的间隔缩短
    var interval = Math.max(60, Math.floor(this.cfg.eco.farmerTicks * 100 / (100 + (B.mods ? B.mods.farmerPct : 0))));
    if (u.timer >= interval) {
      u.timer = 0;
      B.gold++;
      this.emit({ t: 'bun', b: B.idx, c: u.cell });
    }
    return;
  }
  if (u.cd > 0) { u.cd--; return; }
  var def = u.kind === 'hero' ? this.cfg.units.HEROES[u.hero] : this.cfg.units.TROOPS[u.type];
  var st = unitStats(this.cfg, u, B.mods, B.talents), list = this.pickTargets(B, u, def, st);
  if (!list.length) return;
  // 落月弓"越近射速越快"：选完主目标再算一次间隔（只有带 haste 被动的武器才多算这一次）
  if (st.weapon && st.weapon.passive && st.weapon.passive.haste) st = unitStats(this.cfg, u, B.mods, B.talents, unitCenter(this.map, u), list[0]);
  this.fire(B, u, def, st, list);
  var cd2 = B.cdFor(st);
  // 2026-12-27 敌将「火攻」：持续期间攻速下降（按乘法拉长攻击间隔）；升级/拖回可解除
  if ((u.fireTicks || 0) > 0) cd2 = Math.max(1, Math.ceil(cd2 * 100 / (100 - (u.firePct || 30))));
  u.cd = cd2;
};

// 刀、弓、锤：射程内走得最远的那个（锤是单格单体高额伤害）。枪、矛：同一条线上的最远目标 + 身后那串。
// u 可以是单位对象（武将宽牌按中心算），也可以直接是格子号（给测试和工具用）。
Battle.prototype.pickTargets = function (B, u, def, st) {
  var cols = this.map.cols, p = typeof u === 'number' ? { x: (u % cols) * MILLI + 500, y: Math.floor(u / cols) * MILLI + 500 } : unitCenter(this.map, u);
  var cx = p.x, cy = p.y, target;
  // 2026-12-27 弩兵（用户裁决）：优先沿同行/同列四条正向射线打，不限格数；形态由装备决定（轻弩单体 / 重弩穿刺 3 人）
  // 2026-12-28 用户反馈“没看到弩攻击”：原规则在格心不对齐时完全没有目标，巨鹿开局多数白格永远空站；
  //   现在保留直线优先，若四条射线上都没有敌人，则在 3 格（range=3000）内挑最靠前的 1 名平射一箭（重弩补射也为单体）。
  if (def.attack === 'nu') {
    var nuLine = this.nuTargets(B, cx, cy, !!(st.weapon && st.weapon.nuKind === 'heavy'), def);
    if (nuLine.length) return nuLine;
    var nuNear = this.farthest(B, cx, cy, def.range);
    return nuNear ? [nuNear] : [];
  }
  // v0.6.19：ring＝以自己为中心的一圈范围（原版张飞/关平/关兴「身边一圈范围伤害」）
  if (def.attack === 'ring') {
    var ring = this.around(B, { x: cx, y: cy }, def.splash || st.range);
    if (!ring.length) return [];
    ring.sort(function (a, b2) { return a.dist === b2.dist ? a.id - b2.id : b2.dist - a.dist; });
    return ring;
  }
  // 2026-12-27 修复：所有直线攻击（枪/矛小兵、马超/赵云/吕布、张辽/张郃）统一——
  // 先在【圆形射程判定】里挑最靠前的主目标（farthest），再沿「单位中心 → 主目标」这条直线穿透。
  // 旧 laneTarget 要求敌人必须落在同一行/列的窄带里，导致斜角进入圆形范围的敌人让单位完全不出手；
  // 对正上/正下/正左/正右的敌人，straightLineList 与旧的横竖窄带判定等价，原有打整条直线的行为不变。
  if (def.attack === 'line') {
    var lineMain = this.farthest(B, cx, cy, st.range);
    if (!lineMain) return [];
    return this.straightLineList(B, cx, cy, st.range, def.lane || 500, lineMain);
  }
  target = this.farthest(B, cx, cy, st.range);
  if (!target) return [];
  return def.attack === 'area' ? this.around(B, target, def.splash) : [target];
};

// 2026-12-27 弩兵选敌（确定性，不用平方根）：
//   1) 候选 = 存活且与弩兵格心严格同行或同列的敌人（dx===0 或 dy===0，格心对齐）；
//   2) 方向 = 候选里路径进度 dist 最大的敌人所在射线；并列取离弩直线距离更近的（平方距离小），再并列取 id 小的；
//   3) 轻弩：只打该射线上最靠前的 1 名（就是第 2 步选中的那名）；
//      重弩：该射线上由近到远依次最多 3 名（每人各受一次完整伤害，不衰减）。
Battle.prototype.nuTargets = function (B, cx, cy, heavy, def) {
  var i, e, dx, dy, d2, best = null, bestD2 = 0, sgnX, sgnY, ray = [], k, lim;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (!e || e.hp <= 0 || e.gone) continue;
    dx = e.x - cx; dy = e.y - cy;
    if (dx === 0 && dy === 0) continue;
    if (dx !== 0 && dy !== 0) continue; // 不在同行/同列（含斜线）
    d2 = dx * dx + dy * dy;
    if (!best || e.dist > best.dist ||
        (e.dist === best.dist && (d2 < bestD2 || (d2 === bestD2 && e.id < best.id)))) {
      best = e; bestD2 = d2;
    }
  }
  if (!best) return [];
  if (!heavy) return [best];
  sgnX = best.x === cx ? 0 : (best.x > cx ? 1 : -1);
  sgnY = best.y === cy ? 0 : (best.y > cy ? 1 : -1);
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (!e || e.hp <= 0 || e.gone) continue;
    dx = e.x - cx; dy = e.y - cy;
    if (dx === 0 && dy === 0) continue;
    if (sgnX === 0) {
      if (dx !== 0 || (dy > 0 ? 1 : -1) !== sgnY) continue;
    } else if (sgnY === 0) {
      if (dy !== 0 || (dx > 0 ? 1 : -1) !== sgnX) continue;
    } else continue;
    ray.push(e);
  }
  ray.sort(function (a, b) {
    var da = Math.abs(a.x - cx) + Math.abs(a.y - cy), db = Math.abs(b.x - cx) + Math.abs(b.y - cy);
    if (da !== db) return da - db;
    if (a.dist !== b.dist) return b.dist - a.dist;
    return a.id - b.id;
  });
  lim = (def && def.heavy && def.heavy.pierce) || 3;
  return ray.slice(0, lim);
};

Battle.prototype.farthest = function (B, cx, cy, range) {
  var r = range + REACH, r2 = r * r, best = null, i, e, dx, dy;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - cx; dy = e.y - cy;
    if (dx * dx + dy * dy > r2) continue;
    if (!best || e.dist > best.dist) best = e;
  }
  return best;
};

// 2026-12-27 用户第 3/4/5 条：枪系直刺只能沿主目标所在的**一条直线**穿透；
// 先按「距离单位中心 ≤ 射程 + 半格」挑主目标（与 farthest 同口径），再以该方向为唯一轴线，
// 只打与主目标同向的敌人；不再横竖两轴都算，也不越过射程。
Battle.prototype.straightLineList = function (B, cx, cy, range, lane, main) {
  var along = range + REACH, r2 = along * along, out = [], i, e, vx, vy, d2, ex, ey, dot, perp, k;
  if (!main) return out;
  vx = main.x - cx; vy = main.y - cy; d2 = vx * vx + vy * vy;
  if (d2 < 1) return [main];
  // 纯整数方向：用平方距离直接判定「同向 + 偏离垂距 ≤ lane」，核心不用平方根
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (!e || e.hp <= 0 || e.gone) continue;
    ex = e.x - cx; ey = e.y - cy;
    if (ex * ex + ey * ey > r2) continue;         // 超出射程 + 半格的不打
    dot = ex * vx + ey * vy;
    if (dot <= 0) continue;                         // 背后的不打
    perp = ex * vy - ey * vx;
    k = Math.abs(perp);
    if (k * k <= lane * lane * d2) out.push(e);
  }
  out.sort(function (a, c2) { return a.dist === c2.dist ? a.id - c2.id : c2.dist - a.dist; });
  return out;
};

Battle.prototype.around = function (B, center, radius) {
  var r = radius + REACH, r2 = r * r, list = [], i, e, dx, dy;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - center.x; dy = e.y - center.y;
    if (dx * dx + dy * dy <= r2) list.push(e);
  }
  list.sort(function (a, b) { return a.id - b.id; });
  return list;
};

Battle.prototype.hit = function (B, e, dmg, src, st) {
  if (e.hp <= 0 || e.gone) return;
  // 2026-12-26 李典「长驱直入」的易伤：持续期内受到的伤害 +vulnPct%
  if (e.vuln > 0 && dmg > 1) dmg = Math.max(1, Math.floor(dmg * (100 + (e.vulnPct || 0)) / 100));
  // 2026-12-27 敌将「据守」护盾先抵消伤害；破盾后照常吃伤害（不免疫控制）
  if (e.shield && e.shield > 0 && dmg > 0) {
    var absorb = Math.min(e.shield, dmg);
    e.shield -= absorb;
    dmg -= absorb;
    this.emit({ t: 'shieldHit', b: B.idx, x: e.x, y: e.y, n: absorb, left: e.shield });
    if (e.shield <= 0) { e.shield = 0; e.shieldTicks = 0; this.emit({ t: 'shieldBreak', b: B.idx, x: e.x, y: e.y }); }
    if (dmg <= 0) return;
  }
  // 2026-12-27 助攻记录：己方武将打过这个敌人就记下它的 id（上限 12 个，避免极端局面无限增长）
  // 2026-12-29 新版：小兵也记录参与击杀，用于攻速战格/攻击战格叠层。
  if (src && (src.kind === 'hero' || src.kind === 'troop') && src.id !== undefined && !(e.hitBy && e.hitBy.length >= 12)) {
    if (!e.hitBy) e.hitBy = [];
    if (e.hitBy.indexOf(src.id) < 0) e.hitBy.push(src.id);
  }
  B.dealt = (B.dealt || 0) + dmg;
  e.hp -= dmg;
  // 2026-12-28（WD-171）：敌方小兵受击后文字摇晃（纯表现倒计时，仅 6 帧，不参与任何规则/校验和）
  if (!e.boss) e.hitTicks = 6;
  this.emit({ t: 'damage', b: B.idx, x: e.x, y: e.y, n: dmg });
  if (e.hp <= 0) {
    // 2026-12-27 敌将「断粮」：持续期间击杀普通兵和 Boss 都不掉馒头，其他收入（聚宝等）不变
    var gain = (B.famineTicks > 0 ? 0 : e.reward) + (B.mods ? B.mods.killBonus : 0);
    B.gold += gain;
    B.earned = (B.earned || 0) + gain;
    B.kills++;
    // 2026-12-27 记录本波死亡的小兵快照，供敌将「复活」使用；Boss 倒下时解锁它锁住的格子
    if (e.boss) this.onBossKilled(B, e);
    else if (!e.summoned) {
      // 2026-12-28 审查/82 号：召唤出来的西凉骑兵不进本波死亡池，避免被招魂反复拉起变成“尸”字循环。
      if (!B.waveDead) B.waveDead = [];
      B.waveDead.push({ type: e.type || 'zei', char: e.char || '', level: e.level || 1, maxHp: e.maxHp || e.hp,
                        speed: e.speed || 26, hearts: e.hearts || 1, reward: e.reward || 1,
                        x: e.x, y: e.y, dist: e.dist, revived: false });
    }
    if (src && src.kind === 'hero') this.gainExp(B, src, EXP_KILL);
    // 2026-12-27 助攻：其他对本敌人造成过伤害的己方武将各 +0.1 经验（每个敌人死亡只结算一次）
    if (e.hitBy && e.hitBy.length) {
      for (var hbi2 = 0; hbi2 < e.hitBy.length; hbi2++) {
        var hu2 = this.unitById(B, e.hitBy[hbi2]);
        if (hu2 && hu2.kind === 'hero' && (!src || hu2.id !== src.id)) this.gainExp(B, hu2, EXP_ASSIST);
        // 2026-12-29 新版战格：站在攻速/攻击战格上的小兵每参与击杀 1 个敌人叠 1 层。
        if (hu2 && hu2.kind === 'troop' && hu2.cellBuff) hu2.cellBuffStacks = (hu2.cellBuffStacks || 0) + 1;
      }
    }
    // g 用实际到手数（含聚宝加成），飘字才和账本一致
    this.emit({ t: 'death', b: B.idx, x: e.x, y: e.y, boss: e.boss, g: gain });
    // v0.6.26：击败敌方武将（boss/“将”）掉武器碎片；归属还是各自的棋盘，对手的碎片我方捡不了。
    if (e.boss) this.spawnDrop(B, e);
    // 2026-12-24 关羽「单骑」：关羽击杀任何敌人（含技能击杀）叠时长
    if (src && src.kind === 'hero') this.applyDanqi(B, src);
    // 2026-12-24 赵云专武「枪出如龙」：每击杀 6 名敌人触发一次（工作默认 WD-126）
    if (src && src.kind === 'hero') this.applyLongdanKill(B, src);
    // 2026-12-26 v3 武器的击杀触发：梨花枪 8 朵梨花、独孤九剑飞剑、点钢枪攻速加成
    this.applyKillProc(B, src, st);
  }
};

// 给单位加一段"攻速（和攻击）加成"：同一时间只保留一份，重复触发时数值取大、时间取长（不叠加）。
Battle.prototype.applyBuff = function (u, spd, atk, ticks) {
  var had = u.buffTicks > 0;
  u.buffSpd = Math.max(had ? u.buffSpd || 0 : 0, spd || 0);
  u.buffAtk = Math.max(had ? u.buffAtk || 0 : 0, atk || 0);
  u.buffTicks = Math.max(had ? u.buffTicks : 0, ticks || 0);
  if (!spd && !atk) { u.buffSpd = 0; u.buffAtk = 0; u.buffTicks = 0; }
};

// 按 id 找这一方场上的单位（延迟结算的灼烧要记"是谁烧的"，人不在了就算无主）。
Battle.prototype.unitById = function (B, id) {
  var i;
  if (!id) return null;
  for (i = 0; i < B.units.length; i++) if (B.units[i].id === id) return B.units[i];
  return null;
};

// 出手点周围 radius 毫格内的友军（小兵和武将），includeSelf 决定算不算自己。
Battle.prototype.alliesAround = function (B, u, radius, includeSelf) {
  var c = unitCenter(this.map, u), r2 = radius * radius, out = [], i, a, ac, dx, dy;
  for (i = 0; i < B.units.length; i++) {
    a = B.units[i];
    if (a.kind !== 'troop' && a.kind !== 'hero') continue;
    if (a === u && !includeSelf) continue;
    ac = unitCenter(this.map, a);
    dx = ac.x - c.x; dy = ac.y - c.y;
    if (dx * dx + dy * dy <= r2) out.push(a);
  }
  return out;
};

// 沿路径跟在 t 身后（离斗更远）的敌人：离 t 近的排前面，最多 n 名，最远不超过 span 毫格。
Battle.prototype.behindOnPath = function (B, t, n, span) {
  var out = [], i, e;
  if (!t) return out;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (!e || e === t || e.hp <= 0 || e.gone) continue;
    if (e.dist > t.dist || t.dist - e.dist > span) continue;
    out.push(e);
  }
  out.sort(function (a, b) { return a.dist === b.dist ? a.id - b.id : b.dist - a.dist; });
  return out.slice(0, n);
};

// 击杀触发的武器效果。st 是击杀那一刻攻击者的数值（调用方多数没有，就只在武器确实有击杀触发时才重算）。
Battle.prototype.applyKillProc = function (B, src, e, st) {
  var sk, w, p;
  if (!src || (src.kind !== 'hero' && src.kind !== 'troop')) return;
  if (!st) {
    w = unitWeapon(this.cfg, src);
    p = w && w.passive;
    sk = w && this.cfg.units.weaponSkillFor ? this.cfg.units.weaponSkillFor(w, src) : null;
    if (!(sk && sk.onKill) && !(p && p.kind === 'diansteel')) return;
    st = unitStats(this.cfg, src, B.mods, B.talents);
  }
  p = st.weapon && st.weapon.passive;
  if (p && p.kind === 'diansteel') this.applyBuff(src, p.spd || 50, 0, p.ticks || 40);
  sk = st.proc;
  if (!sk || !sk.onKill || src.duguCd > 0) return;
  if (sk.kind === 'lihua' || sk.kind === 'dugu') this.castSkill(B, src, st, sk, e, true);
};

// 一次普攻命中后：连击攻速 → 武器技能 → 主动技能充能。list 是这次普攻打到的敌人，lt 是主目标。
Battle.prototype.afterAttack = function (B, u, st, list, lt) {
  var p = st.weapon && st.weapon.passive, sk = st.proc, i, e, salt;
  if (!lt || !list || !list.length) return;
  if (p && p.kind === 'focus') {
    u.focusN = (u.focusId === lt.id && u.focusN > 0) ? Math.min(u.focusN + 1, (p.maxStacks || 1) + 1) : 1;
    u.focusId = lt.id;
  }
  if (!sk) { this.chargeActive(B, u, st, lt); return; }
  // 独孤九剑"九剑后冷却"期间不触发
  if (u.duguCd > 0) { this.chargeActive(B, u, st, lt); return; }
  if (sk.kind === 'moonmark') {
    // 落月弓：每次射中都让目标被月光笼罩，delay 帧后受最大生命 pctMaxHp% 的伤害（处决）
    for (i = 0; i < list.length; i++) {
      e = list[i];
      if (!e || e.hp <= 0 || e.gone) continue;
      e.moon = { ticks: (p && p.delay) || 100, dmg: Math.max(1, Math.floor(e.maxHp * ((p && p.pctMaxHp) || 30) / 100)), srcId: u.id };
    }
    this.emit({ t: 'moonmark', b: B.idx, x: lt.x, y: lt.y, c: u.cell, heroId: u.hero || '' });
  } else if (sk.firstHit) {
    // 首击类：这场对局里第一次打到某个敌人才判定，每个敌人只判一次（古锭刀必得、钩镰枪/虎头枪按几率）
    if (!u.firstHit) u.firstHit = {};
    for (i = 0; i < list.length; i++) {
      e = list[i];
      if (!e || e.hp <= 0 || e.gone || u.firstHit[e.id]) continue;
      u.firstHit[e.id] = 1;
      if (sk.chance && !this.rollPct(B, u, sk.chance, 71 + i)) continue;
      this.castSkill(B, u, st, sk, e, true);
    }
  } else if (sk.chance) {
    // 每次普攻按几率触发（方天画戟挑摔、狼牙棒狼嚎、铁蒺藜骨朵晕眩、龙胆飞枪、射雕老鹰、铁胎火龙、霸王弓弹射、七星刀流星雨）
    if (this.rollPct(B, u, sk.chance, 73)) this.castSkill(B, u, st, sk, lt, true);
  } else if (sk.every) {
    // 武器自己的"每 N 次"计数，和主动技能的液面各记各的（剑类君子剑/小人剑、诸葛连弩火箭、三尖刀刀气、绿装重击）
    u.whits = (u.whits || 0) + 1;
    if (u.whits >= sk.every && this.castSkill(B, u, st, sk, lt, true)) u.whits = 0;
  }
  this.chargeActive(B, u, st, lt);
};

// 2026-12-28 WD-173：技能节奏三道门——命中攒满 + 冷却到点 + 本波次数没用完。
Battle.prototype.isCtrlSkill = function (sk) {
  var P = this.cfg.enemies.HERO_PACE;
  if (!sk) return false;
  if (sk.ctrl) return true;
  return P.ctrlKinds.indexOf(sk.kind) >= 0;
};
Battle.prototype.heroSkillCdTicks = function (B, sk) {
  var P = this.cfg.enemies.HERO_PACE;
  if (this.isCtrlSkill(sk)) return P.ctrlCdTicks;
  if (B.wave >= P.lateFrom) return P.cdLateTicks;
  if (B.wave >= P.midFrom) return P.cdMidTicks;
  return P.cdEarlyTicks;
};
Battle.prototype.heroSkillWaveCap = function (B, sk) {
  var P = this.cfg.enemies.HERO_PACE;
  if (this.isCtrlSkill(sk)) return P.ctrlCap;
  if (B.wave >= P.lateFrom) return P.outCapLate;
  if (B.wave >= P.midFrom) return P.outCapMid;
  return P.outCapEarly;
};
// 主动技能充能：每命中一次普攻 +1，满了且冷却/次数允许才放；放不出去就留在下一次。
Battle.prototype.chargeActive = function (B, u, st, lt) {
  if (!st.skill) return;
  u.hits = (u.hits || 0) + 1;
  if (u.hits < st.skill.every) return;
  if (u.skillWave !== B.wave) { u.skillWave = B.wave; u.skillCasts = 0; u.skillNextTick = 0; }
  if (this.tick < (u.skillNextTick || 0)) { if (u.hits > st.skill.every) u.hits = st.skill.every; return; }
  if ((u.skillCasts || 0) >= this.heroSkillWaveCap(B, st.skill)) { if (u.hits > st.skill.every) u.hits = st.skill.every; return; }
  if (this.castSkill(B, u, st, st.skill, lt)) {
    u.hits = 0;
    u.skillCasts = (u.skillCasts || 0) + 1;
    u.skillNextTick = this.tick + this.heroSkillCdTicks(B, st.skill);
  }
};

// 赵云专武「龙胆亮银枪」：每击杀 kills 名敌人，触发「枪出如龙」——形态短暂变化/赵字刺出/枪身变大/火龙环绕，
// 600ms 对路径内所有存活敌军造成 mult 倍攻击力伤害，并附加每秒 burnPct% 最大生命的灼烧，持续 burnSec 秒。
Battle.prototype.applyLongdanKill = function (B, u) {
  if (!u || u.kind !== 'hero' || u.hero !== 'zhaoyun') return;
  var def = this.cfg.units.HEROES.zhaoyun;
  var wid = u.weapon || (def && def.weapon);
  var w = this.cfg.units.WEAPONS[wid];
  var p = w && w.passive;
  if (!p || p.kind !== 'qiangchurulong' || wid !== 'longdan') return;
  u.longdanKills = (u.longdanKills || 0) + 1;
  if (u.longdanKills < (p.kills || 6)) return;
  var st = unitStats(this.cfg, u, B.mods, B.talents);
  var sk = {
    kind: 'qiangchurulong', mult: p.mult || 2, burnPct: p.burnPct || 5,
    burnSec: p.burnSec || 5, burnTickTicks: p.burnTickTicks || 20
  };
  if (this.castSkill(B, u, st, sk, null)) u.longdanKills = 0;
};

// 2026-12-25 黄忠专武「贯日箭」：按“命中一次的普攻次数”独立充能（每 6 次），
// 与武将主动技能「对天散射」各用独立计数，互不消耗；无敌人时充能保留。
Battle.prototype.applyGuanjian = function (B, u, st, target) {
  if (!u || u.kind !== 'hero' || u.hero !== 'huangzhong') return;
  var def = this.cfg.units.HEROES.huangzhong;
  var wid = u.weapon || (def && def.weapon);
  var w = this.cfg.units.WEAPONS[wid];
  var ws = w && w.weaponSkill;
  if (!ws || ws.kind !== 'guanjian' || wid !== 'luori') return;
  u.guanjianHits = (u.guanjianHits || 0) + 1;
  if (u.guanjianHits < (ws.every || 6)) return;
  if (this.castSkill(B, u, st, ws, target)) u.guanjianHits = 0;
};

// 2026-12-24 马超专武「虎头湛金枪」被动「拒敌枪阵」：
//   每 every 次命中普攻（默认 8，工作默认）在“道路上第一个敌方单位前方 ahead 毫格”召唤一个枪阵；
//   枪阵含 count（默认 3）名枪兵，等级实时跟随马超（马超升级则枪兵也升级），持续 ticks（100 帧 = 5 秒）；
//   只攻击尚未越过枪阵、迎面而来的敌人（e.dist < 枪阵位置），敌人越过后不再理会；
//   玩家看不到枪兵，画面只画三杆枪来回穿刺；期间马超正常普攻，不占用武将技能充能。
Battle.prototype.applyJudi = function (B, u, st) {
  if (!u || u.kind !== 'hero' || u.hero !== 'machao') return;
  var w = st && st.weapon, p = w && w.passive;
  if (!p || p.kind !== 'judi') return;
  u.judiHits = (u.judiHits || 0) + 1;
  var every = p.every || 8;
  if (u.judiHits < every) return;
  if (this.summonJudi(B, u, p)) u.judiHits = 0;
};
Battle.prototype.summonJudi = function (B, u, p) {
  var i, e = null, en;
  for (i = 0; i < B.enemies.length; i++) {
    en = B.enemies[i];
    if (!en || en.hp <= 0 || en.gone) continue;
    if (!e || en.dist > e.dist || (en.dist === e.dist && en.id < e.id)) e = en;
  }
  if (!e) return false;
  var total = this.map.pathLen[B.idx], d = e.dist + (p.ahead || 1000);
  if (d > total) d = total;
  if (d <= e.dist) return false;
  var pp = pathPointAtDist(this.map.paths[B.idx], total, d);
  var a = {
    id: B.nextSpearId++, x: pp.x, y: pp.y, dx: pp.dx, dy: pp.dy, dist: d,
    ticks: p.ticks || 100, maxTicks: p.ticks || 100, cd: 0, stabT: 0, stabDur: 0,
    level: u.level, count: p.count || 3, ownerId: u.id
  };
  // 每方同时只存在一个枪阵：再次触发时移到当前第一个敌人前方并刷新为完整 5 秒（不叠层）
  B.spearArrays = [a];
  this.emit({ t: 'judi', b: B.idx, id: a.id, x: a.x, y: a.y, dx: a.dx, dy: a.dy, ticks: a.ticks, level: a.level, count: a.count });
  return true;
};
Battle.prototype.updateSpearArrays = function (B) {
  var arr = B.spearArrays || [], keep = [], i, j, a, owner, fake, st, reach, hitList, e, dmg, pts, ids, k;
  if (!arr.length) return;
  for (i = 0; i < arr.length; i++) {
    a = arr[i];
    if (!a || a.ticks <= 0) continue;
    // 枪兵等级与马超一致：每帧按马超当前等级重新计算；马超若已不在场则保留最后一次等级
    owner = null;
    if (a.ownerId) {
      for (j = 0; j < B.units.length; j++) {
        if (B.units[j].id === a.ownerId && B.units[j].kind === 'hero') { owner = B.units[j]; break; }
      }
    }
    if (owner) a.level = owner.level;
    fake = { kind: 'troop', type: 'qiang', level: a.level || 1 };
    st = unitStats(this.cfg, fake, B.mods, B.talents);
    a.cdMax = st.cd;   // 2026-12-25 只读表现层元数据：让画面按真实枪兵冷却周期（Lv3=8帧/400ms）对齐穿刺四段节奏
    reach = st.range + REACH;
    if (a.stabT > 0) a.stabT--;
    if (a.cd > 0) a.cd--;
    if (a.cd <= 0) {
      hitList = [];
      for (j = 0; j < B.enemies.length; j++) {
        e = B.enemies[j];
        if (!e || e.hp <= 0 || e.gone) continue;
        // 只打尚未越过的迎面敌人（在枪阵之后、射程内）；一旦越过（dist >= 枪阵位置）即不再理会
        if (e.dist >= a.dist) continue;
        if (a.dist - e.dist > reach) continue;
        hitList.push(e);
      }
      if (hitList.length) {
        dmg = Math.max(1, st.dmg * (a.count || 3));
        pts = []; ids = [];
        for (k = 0; k < hitList.length; k++) {
          e = hitList[k];
          pts.push([e.x, e.y]); ids.push(e.id);
          this.hit(B, e, dmg, owner || null);
        }
        a.cd = st.cd;
        a.stabDur = Math.min(st.cd, 10);
        a.stabT = a.stabDur;
        this.emit({ t: 'judiStab', b: B.idx, id: a.id, x: a.x, y: a.y, ids: ids, pts: pts, level: a.level, count: a.count || 3 });
      }
    }
    a.ticks--;
    if (a.ticks > 0) keep.push(a);
  }
  B.spearArrays = keep;
};

// 关羽专武「单骑」被动：每击杀 1 名敌人 +5 秒（可叠加时长，上限 15 秒），攻击/攻速 +15% 不叠乘。
Battle.prototype.applyDanqi = function (B, u) {
  if (!u || u.kind !== 'hero' || u.hero !== 'guanyu') return;
  var def = this.cfg.units.HEROES.guanyu;
  var wid = u.weapon || (def && def.weapon);
  var w = this.cfg.units.WEAPONS[wid];
  var p = w && w.passive;
  if (!p || p.kind !== 'danqi' || wid !== 'qinglong') return;
  var add = p.ticks || 100, cap = p.maxTicks || add;
  u.danqiTicks = Math.min(cap, (u.danqiTicks || 0) + add);
  this.emit({ t: 'danqi', b: B.idx, c: u.cell, hero: 'guanyu', ticks: u.danqiTicks });
};

// 张飞 Lv5 雷蛇：阿斗危急（默认 hearts <= 1）时，满级且持丈八蛇矛的张飞召唤雷蛇，毁灭场上全部敌人；
// 每方每局仅触发一次（B.thunderUsed），不走命中读条，也不占敌方行动帧。
Battle.prototype.tryThunder = function (B) {
  var Z = this.cfg.units.WEAPONS.zhangba, P = Z && Z.passive;
  if (!P || !P.lv5Thunder || B.thunderUsed || B.dead) return;
  var danger = P.dangerHearts || 1;
  if (B.hearts <= 0 || B.hearts > danger) return;
  var maxLv = (this.cfg.units.heroMaxLevel && this.cfg.units.heroMaxLevel.gold) || 5;
  var hero = null, i, u, e;
  for (i = 0; i < B.units.length; i++) {
    u = B.units[i];
    if (u.kind === 'hero' && u.hero === 'zhangfei' && u.level >= maxLv && (u.weapon || 'zhangba') === 'zhangba') { hero = u; break; }
  }
  if (!hero) return;
  var alive = [];
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp > 0 && !e.gone) alive.push(e);
  }
  if (!alive.length) return;
  B.thunderUsed = true;
  var pts = [], ids = [], k, c = unitCenter(this.map, hero), fx = ++this.fxSeq;
  for (k = 0; k < alive.length; k++) { pts.push([alive[k].x, alive[k].y]); ids.push(alive[k].id); }
  var path = [], srcPath = this.map.paths[B.idx];
  for (k = 0; k < srcPath.length; k++) path.push([srcPath[k][0], srcPath[k][1]]);
  this.emit({ t: 'skill', b: B.idx, k: 'thunderSnake', x: c.x, y: c.y, hero: '张飞', heroId: 'zhangfei',
    weapon: 'zhangba', pts: pts, ids: ids, fx: fx, c: hero.cell, unitKind: 'hero', unitType: '', path: path });
  // 立即结算毁灭（含将/Boss）；正常走 hit → 奖励/经验/碎片
  for (k = 0; k < alive.length; k++) {
    e = alive[k];
    if (!e || e.hp <= 0 || e.gone) continue;
    this.hit(B, e, e.hp, hero);
  }
};

// 敌将掉落的武器碎片：只按种子、棋盘和敌人 id 做确定性哈希选武器类型，不消耗波次随机流，
// 所以不会改变已有对局/模拟器的出怪结果。位置就在敌将倒下的地方。
Battle.prototype.spawnDrop = function (B, e) {
  var S = this.cfg.meta && this.cfg.meta.SHARDS, order = adminMod.filterWeapons(this.admin), n, k, h, d, id, ttl, dr;
  if (!S || !order || !order.length) return;
  n = S.dropPerBoss > 0 ? Math.floor(S.dropPerBoss) : 0;
  if (!n) return;
  ttl = S.ttlTicks > 0 ? Math.floor(S.ttlTicks) : 300;
  for (k = 0; k < n; k++) {
    h = ck.fnvInt(ck.fnvInt(ck.fnvInt(ck.FNV_OFFSET, this.seed), B.idx * 7919 + e.id * 31), k * 131 + 17) >>> 0;
    d = order[h % order.length];
    id = ++this.dropSeq;
    dr = { id: id, b: B.idx, d: d, x: e.x, y: e.y, madeTick: this.tick, expireTick: this.tick + ttl, picked: false };
    this.drops.push(dr);
    this.emit({ t: 'drop', b: B.idx, id: id, d: d, x: e.x, y: e.y, name: e.name || '' });
  }
};

// 天赋特效的确定性概率：只由战场帧、棋盘、单位编号和盐决定，不碰设备随机数。
Battle.prototype.rollPct = function (B, u, pct, salt) {
  var h = (Math.imul ? Math.imul(this.tick, 1103515245) : this.tick * 1103515245);
  h = (h + (u.id || 1) * 12345 + B.idx * 97 + salt * 7919) >>> 0;
  return (h % 100) < pct;
};
// 天赋大格命中特效（刀/剑减速、锤眩晕、矛跌到一片）；枪穿透和弓连射在伤害计算时处理。
Battle.prototype.applyTalentOnHit = function (B, u, tal, e, def, idx) {
  if (!tal || !tal.effects || !tal.effects.length || !e || e.hp <= 0 || e.gone) return;
  var i, eff, slowN = 0, stunN = 0, tripN = 0, list, k, G;
  for (i = 0; i < tal.effects.length; i++) {
    eff = tal.effects[i];
    if (eff === 'slow') slowN++;
    else if (eff === 'stun') stunN++;
    else if (eff === 'trip') tripN++;
  }
  if (slowN > 0) {
    e.slowTicks = Math.max(e.slowTicks || 0, 20);
    e.slowPct = Math.max(e.slowPct || 0, Math.min(50, 10 * slowN));
  }
  for (i = 0; i < stunN; i++) {
    if (this.rollPct(B, u, 50, idx * 13 + i * 7 + 3)) {
      this.stunEnemy(B, e, 20);
      break;
    }
  }
  for (i = 0; i < tripN; i++) {
    if (this.rollPct(B, u, 10, idx * 17 + i * 11 + 5)) {
      list = this.around(B, e, 1000);
      G = 30;
      for (k = 0; k < list.length; k++) this.stunEnemy(B, list[k], G);
      break;
    }
  }
};
Battle.prototype.fire = function (B, u, def, st, list) {
  var self = this, i, j, c = unitCenter(this.map, u), from = { x: c.x, y: c.y }, tal = st.talents, dmg, pierce, doubleN;
  var dmgs = [], targets = [], ids = [], k2, hitAny = false, lt = list.length ? list[0] : null, lfx, ls, li, lv;
  // 开火帧只做「选目标 + 算伤害 + 起手动画」，真正的扣血/天赋/连斩/技能触发推迟到命中帧
  var fxId = ++this.fxSeq;
  var cdTicks = B.cdFor(st);
  var intervalMs = cdTicks * this.cfg.eco.tickMs;
  var tim = unitAttackTiming(this.cfg, u);
  // 2026-12-27 弩兵重弩：命中后沿真实路径击退 2 格（2000 毫格）；防连退沿用 knockGuardTicks
  var nuHeavy = (u.kind === 'troop' && u.type === 'nu' && st.weapon && st.weapon.nuKind === 'heavy');
  var nuKnockMc = nuHeavy && def.heavy ? def.heavy.knock : 0;
  var rate = 1;
  // 动画总时长超过攻击间隔时按比例加速播放（只影响画面播放速度）；逻辑命中延时同比例提前，保证同一帧
  if (tim && tim.total > intervalMs) rate = tim.total / intervalMs;
  var hitTicks = tim ? msToTicks(this.cfg, tim.hitAt / rate) : msToTicks(this.cfg, 300);
  // 2026-12-24 赵云普攻：同原版“频繁戳刺”，一次行动 4 连刺（配置 anim.heroAtk.zhaoyun.stabs），
  // 每刺都是同一条直线上的贯穿伤害；技能充能仍按“一次攻击命中一次”计，避免 4 刺把 8 次充能变成 2 次。
  // 2026-12-26 v3：stabs 不再只认赵云——配置了 stabs 的武将都按"一次行动多连刺"结算（目前只有赵云用）
  var dabMs = (u.kind === 'hero' && tim && tim.stabs && tim.stabs.length) ? tim.stabs : null;
  // 2026-12-26 v3 吕布横扫：配置了 stagger 的武将，一次出手按"离出手点由近到远"依次扫到每个敌人，
  // 每个敌人错开 stagger 毫秒命中（最近的后写 order 越小）；仍算一次攻击，技能充能只在最后一个命中后结算一次。
  var sweepOrder = null, swI;
  if (!dabMs && tim && tim.stagger && list.length > 1) {
    sweepOrder = [];
    for (swI = 0; swI < list.length; swI++) sweepOrder.push(swI);
    sweepOrder.sort(function (a, b) {
      var da = (list[a].x - from.x) * (list[a].x - from.x) + (list[a].y - from.y) * (list[a].y - from.y);
      var db = (list[b].x - from.x) * (list[b].x - from.x) + (list[b].y - from.y) * (list[b].y - from.y);
      return da === db ? list[a].id - list[b].id : da - db;
    });
  }
  var meta = {
    c: u.cell, hero: u.kind === 'hero' ? def.name : '', heroId: u.hero || '',
    weapon: st.weaponId || '', unitKind: u.kind, unitType: u.type || '', sk: ''
  };
  for (i = 0; i < list.length; i++) {
    dmg = st.dmg;
    if (tal && tal.effects && tal.effects.length) {
      pierce = 0; doubleN = 0;
      for (j = 0; j < tal.effects.length; j++) {
        if (tal.effects[j] === 'pierce') pierce++;
        else if (tal.effects[j] === 'doubleShot') doubleN++;
      }
      // 枪：穿透伤害 +10%（只对直线穿透攻击生效）
      if (pierce > 0 && def.attack === 'line') dmg = Math.floor(dmg * (100 + pierce * 10) / 100);
      // 弓：每个大格 10% 概率连射（本次伤害翻倍）
      for (j = 0; j < doubleN; j++) if (this.rollPct(B, u, 10, i * 19 + j * 23 + 1)) { dmg *= 2; break; }
    }
    // WD-98：矛兵直线穿刺——距离越远伤害越高（纯函数，千分比整数；core 不用平方根）
    if (u.kind === 'troop' && u.type === 'mao' && def.attack === 'line') {
      dmg = Math.max(1, Math.floor(dmg * this.cfg.units.maoRangeMul(from.x, from.y, list[i].x, list[i].y) / 1000));
    }
    // 2026-12-25 黄忠专武被动「落日」：普攻按目标离黄忠的距离加成（贯日箭另在 castSkill 吃同一公式）
    if (u.kind === 'hero' && u.hero === 'huangzhong' && st.weapon && st.weapon.passive && st.weapon.passive.kind === 'luori') {
      dmg = Math.max(1, Math.floor(dmg * (100 + luoriBonusPct(from.x, from.y, list[i].x, list[i].y, st.weapon.passive)) / 100));
    }
    dmgs.push(dmg);
  }
  for (k2 = 0; k2 < list.length; k2++) { targets.push([list[k2].x, list[k2].y]); ids.push(list[k2].id); }
  this.emit({
    t: 'shoot', b: B.idx, c: u.cell, x1: from.x, y1: from.y, x2: list[0].x, y2: list[0].y,
    mode: def.attack, hero: u.kind === 'hero' ? def.name : '', heroId: u.hero || '', weapon: st.weaponId || '',
    unitKind: u.kind, unitType: u.type || '',
    // v0.6.12：只读字段，给画面做「字里笔画幻化武器」用；不改伤害/命中/攻速
    targets: targets,
    // v0.6.23 方案 A：目标 id 列表、出手编号、攻击间隔（画面据此跟随目标并压缩超长动画）
    ids: ids, fx: fxId, interval: intervalMs
  });
  // 单刺/单次命中的统一结算：seg 为第几刺（-1 表示普通单次攻击）；only >= 0 表示这一次只结算 list[only]（横扫错开命中用）
  function doStabImpact(seg, isLast, only) {
    var k, en, lpts = [], lids = [], ls, li, lhit, lv;
    for (k = 0; k < list.length; k++) {
      if (only !== undefined && only !== null && only >= 0 && k !== only) continue;
      en = list[k];
      // 目标在命中前已经死了/跑进门了：这一下跳过，不再凭空扣血或画错位特效
      if (!en || en.hp <= 0 || en.gone) continue;
      self.emit(impactEvent(meta, B.idx, fxId, 'shoot', k, en, seg, false));
      self.hit(B, en, dmgs[k], u);
      if (nuHeavy && nuKnockMc) self.nuKnock(B, en, nuKnockMc);
      hitAny = true;
      if (en.hp > 0 && !en.gone) self.applyTalentOnHit(B, u, tal, en, def, k);
    }
    // v0.6.19：关羽/张翼跳斩是「接下来 N 次攻击」的持续状态——后续每次普攻追加 50% 溅射 + 击退
    // v0.6.23 方案 A：跳斩刀气在 leapslash 落点帧（300ms）才结算，与画面同帧；多连刺只在第一刺带一次
    if (seg <= 0 && u.kind === 'hero' && u.leapN > 0 && lt && lt.hp > 0 && !lt.gone) {
      for (li = 0; li < list.length; li++) {
        lv = list[li];
        lpts.push([lv.x, lv.y]);
        lids.push(lv.id);
      }
      lfx = ++self.fxSeq;
      self.emit({ t: 'skill', b: B.idx, k: 'leapslash', x: from.x, y: from.y, hero: def.name, heroId: u.hero,
        weapon: st.weaponId, pts: lpts, ids: lids, fx: lfx, c: u.cell, unitKind: u.kind, unitType: u.type || '' });
      u.leapN--;
      (function (fx, tlist, ltgt, lmeta) {
        self.addImpact(B.idx, msToTicks(self.cfg, skillHitMs('leapslash')), function () {
          var lS = self.around(B, ltgt, 1000), li2;
          for (li2 = 0; li2 < lS.length; li2++) {
            if (lS[li2] !== ltgt) self.hit(B, lS[li2], Math.max(1, Math.floor(st.dmg / 2)), u);
          }
          if (st.skill && st.skill.knock) self.knockBack(B, ltgt, st.skill.knock, self.cfg.enemies.WAVES.knockGuardTicks);
          for (li2 = 0; li2 < tlist.length; li2++) {
            if (tlist[li2] && tlist[li2].hp > 0 && !tlist[li2].gone) self.emit(impactEvent(lmeta, B.idx, fx, 'skill', li2, tlist[li2], -1, true));
          }
        });
      })(lfx, list.slice(), lt, meta);
    }
    // 技能充能/连斩只按一次攻击结算一次（多连刺在最后一刺结束时才推进）
    if (!isLast || !hitAny) return;
    // 2026-12-24 马超专武「拒敌枪阵」：按“命中一次的普攻次数”独立充能，不占用武将技能充能
    self.applyJudi(B, u, st);
    // 2026-12-25 黄忠专武「贯日箭」：独立充能，不占用「对天散射」计数
    self.applyGuanjian(B, u, st, lt);
    // 2026-12-26 v3：连击攻速（神臂弓/角弓）、武器技能、主动技能充能，都在"一次普攻命中"后结算一次
    self.afterAttack(B, u, st, list, lt);
  }
  if (sweepOrder) {
    for (swI = 0; swI < sweepOrder.length; swI++) {
      (function (rank, k) {
        self.addImpact(B.idx, msToTicks(self.cfg, (tim.hitAt + rank * tim.stagger) / rate), function () {
          doStabImpact(-1, rank === sweepOrder.length - 1, k);
        });
      })(swI, sweepOrder[swI]);
    }
  } else if (dabMs) {
    for (var dsi = 0; dsi < dabMs.length; dsi++) {
      (function (si) {
        self.addImpact(B.idx, msToTicks(self.cfg, dabMs[si] / rate), function () {
          doStabImpact(si, si === dabMs.length - 1);
        });
      })(dsi);
    }
  } else {
    this.addImpact(B.idx, hitTicks, function () { doStabImpact(-1, true); });
  }
};

// 武器技能：按攻击次数触发。返回 false 表示这次没有打中，留到下次。
// isProc（2026-12-26 v3）：true = 这次是"武器技能"而不是武将主动技能，只给事件打标记，画面据此做轻一档的反馈。
Battle.prototype.castSkill = function (B, u, st, sk, target, isProc) {
  var self = this, cfg = this.cfg;
  var c = unitCenter(this.map, u);
  var udef = unitDef(cfg, u);
  var list = null, i, e, any = false, pts = [], ids = [], emitCount = 0;
  // v3 新技能用的主目标：出招前原目标已经倒下时，退回射程内最前的那一个
  var main = (target && target.hp > 0 && !target.gone) ? target : this.farthest(B, c.x, c.y, st.range);
  var extra = null, others = [];
  // "N% 攻击力"的伤害（纯整数，至少 1）
  function pctDmg(p) { return pctOf(st.dmg, p); }
  var gDirX = 0, gDirY = 0, gRange = 0; // 贯日箭只读方向/射程，供表现层画贯穿直线
  var G = cfg.enemies.WAVES.knockGuardTicks, heroName = udef.name;
  // v0.6.23 方案 A：技能抬手先发 skill 事件起画面，具体伤害/眩晕/击退按各分镜落下帧分批结算
  var fxId = ++this.fxSeq;
  var gKind = strokeKindOf(u), gMs = strokeHitMs(gKind);
  var meta = {
    c: u.cell, hero: heroName, heroId: u.hero || '',
    weapon: st.weaponId || '', unitKind: u.kind, unitType: u.type || '', sk: sk.kind
  };
  function sch(ms, fn) { self.addImpact(B.idx, msToTicks(cfg, ms), fn); }
  // v3 里"以主目标为中心"的技能：没有可打的主目标就直接结束，不登记任何延迟结算（否则后面会对着空目标结算）
  if (NEEDS_MAIN[sk.kind] && !main) return false;
  function emitImpact(idx, en, seg, big) {
    self.emit(impactEvent(meta, B.idx, fxId, 'skill', idx, en, seg, big));
  }
  // v0.6.19 的"每次攻击概率触发"判定已并入 afterAttack（2026-12-26 v3），这里不再重复掷点
  if (sk.kind === 'knock') {
    if (!target || target.hp <= 0 || target.guard > 0) return false;
    var kn = target;
    list = [kn];
    any = true;
    sch(gMs, function () {
      if (!kn || kn.hp <= 0 || kn.gone) return;
      self.knockBack(B, kn, sk.cells, G);
      emitImpact(0, kn, -1, false);
    });
  } else if (sk.kind === 'stunOne' || sk.kind === 'burn') {
    if (!main) return false;
    // 2026-12-26 铁蒺藜骨朵：将 / Boss 的晕眩减半（bossTicks）
    var tu = main, tuTicks = (tu.boss && sk.bossTicks) ? sk.bossTicks : sk.ticks;
    list = [tu];
    any = true;
    sch(gMs, function () {
      if (!tu || tu.hp <= 0 || tu.gone) return;
      emitImpact(0, tu, -1, false);
      if (sk.kind === 'burn') { if (sk.ticks > tu.burn) tu.burn = sk.ticks; }
      else self.stunEnemy(B, tu, tuTicks, !!(tu.boss && sk.bossTicks));
    });
  } else if (sk.kind === 'stun') {
    list = this.around(B, c, sk.radius);
    any = list.length > 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(gMs, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, -1, false);
          self.stunEnemy(B, en, sk.ticks);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'burst') {
    list = this.pickTargets(B, u, udef, st);
    any = list.length > 0;
    var burstDmg = st.dmg * sk.mult;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(gMs, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, -1, false);
          self.hit(B, en, burstDmg, u);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'spears') {
    list = this.inRange(B, c, st.range).slice(0, sk.count);
    any = list.length > 0;
    // 画面层：枪系武将两两齐射（与 game.js 的 pair 规则一致），其余每目标错开 staggerMs
    var pair = u.kind === 'hero' && st.weapon && st.weapon.cls === 'qiang';
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        var delay = (pair ? Math.floor(idx / 2) : idx) * animCfg.staggerMs;
        sch(gMs + delay, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, -1, false);
          self.hit(B, en, st.dmg, u);
          // 马超：一手图鉴「每次攻击概率造成敌人眩晕」，枪阵命中附带小额眩晕
          if (sk.stun) self.stunEnemy(B, en, sk.stun);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'qiji') {
    // 赵云·七进七出：14 段幻象往返，每段延迟 120ms；第 seg 段在 140+120*seg ms 落下时单独结算一次
    list = this.pickTargets(B, u, udef, st);
    any = list.length > 0;
    var qPer = skillSpeedDmg(st, sk.pct || 150), qTimes = sk.hits || 14;
    var qBase = skillHitMs('qiji'), qTargets = list.slice();
    for (i = 0; i < qTimes; i++) {
      (function (seg) {
        sch(qBase + seg * 120, function () {
          var k, tgt;
          for (k = 0; k < qTargets.length; k++) {
            tgt = qTargets[k];
            if (!tgt || tgt.hp <= 0 || tgt.gone) continue;
            emitImpact(k, tgt, seg, false);
            self.hit(B, tgt, qPer, u);
          }
        });
      })(i);
    }
  } else if (sk.kind === 'qiangchurulong') {
    // 赵云专武·枪出如龙：对路径内所有存活敌军（本棋盘全部敌人）在 600ms 造成 200% 攻击力伤害，
    // 命中后附加每秒 5% 最大生命灼烧，持续 5 秒（每秒 1 跳，共 5 跳）；敌方只显示低调火苗（见 draw.js）。
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    var qcDmg = Math.max(1, Math.floor(st.dmg * (sk.mult || 2)));
    var qFps = Math.round(1000 / cfg.eco.tickMs);
    var qBurnFrames = (sk.burnSec || 5) * qFps;
    var qEvery = sk.burnTickTicks || qFps;
    var qcList = list.slice();
    sch(skillHitMs('qiangchurulong'), function () {
      var k, en;
      for (k = 0; k < qcList.length; k++) {
        en = qcList[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, -1, true);
        self.hit(B, en, qcDmg, u);
        if (en.hp > 0 && !en.gone) {
          en.dragonBurn = Math.max(en.dragonBurn || 0, qBurnFrames);
          en.dragonBurnPct = sk.burnPct || 5;
          en.dragonBurnTickTicks = qEvery;
        }
      }
    });
  } else if (sk.kind === 'slowAll') {
    // 刘备·仁德：仁德波落下（300ms）时所有敌方单位移速 -80%，持续 5 秒
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(skillHitMs('slowAll'), function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, -1, false);
          if (sk.ticks > en.slowTicks) en.slowTicks = sk.ticks;
          if (sk.pct > (en.slowPct || 0)) en.slowPct = sk.pct;
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'warlordKill') {
    // 2026-12-24 关羽技能：
    //   ① 全体小兵僵直 2 秒（40 帧，Boss/「将」不僵直）；
    //   ② 有将/Boss：金「关」直取武将——当前血量 <50% 直接击杀，≥50% 受 300% 攻击力重创；
    //   ③ 无将：对身边 1.6 格内的小兵群造成 300% 攻击力范围斩。
    var boss = null, firstMinion = null, minionList = [], aoeList = [], wkAll = [];
    for (i = 0; i < B.enemies.length; i++) {
      e = B.enemies[i];
      if (e.hp <= 0 || e.gone) continue;
      wkAll.push(e);
      if (e.boss || e.char === '将') { if (!boss) boss = e; }
      else {
        minionList.push(e);
        if (!firstMinion) firstMinion = e;
      }
    }
    if (!boss) aoeList = this.around(B, c, sk.radius || 1600);
    any = wkAll.length > 0;
    var wkMain = boss || firstMinion || (aoeList.length ? aoeList[0] : null);
    list = wkMain ? [wkMain] : [];
    var wkTicks = sk.ticks || 40;
    var wkDmg = Math.max(1, Math.floor(st.dmg * (sk.heavyMult || 3)));
    var wkFreeze = minionList.slice(), wkWave = aoeList.slice();
    if (any) {
      // 僵直波在 220ms 先落下（与画面同步：关字出鞘前小兵先被定住）
      sch(220, function () {
        var k, en;
        for (k = 0; k < wkFreeze.length; k++) {
          en = wkFreeze[k];
          if (!en || en.hp <= 0 || en.gone) continue;
          self.freezeEnemy(B, en, wkTicks);
        }
      });
      sch(skillHitMs('warlordKill'), function () {
        var k, en;
        if (boss) {
          if (boss.hp <= 0 || boss.gone) return;
          emitImpact(0, boss, -1, true);
          if (boss.hp * 100 < boss.maxHp * (sk.executePct || 50)) self.hit(B, boss, boss.hp, u);
          else self.hit(B, boss, wkDmg, u);
          return;
        }
        for (k = 0; k < wkWave.length; k++) {
          en = wkWave[k];
          if (!en || en.hp <= 0 || en.gone) continue;
          emitImpact(k, en, -1, true);
          self.hit(B, en, wkDmg, u);
        }
      });
    }
  } else if (sk.kind === 'feiRoar') {
    // 2026-12-24 张飞·怒吼：1.8 格内所有敌人受 150% 伤害；被击杀的直接死，存活者眩晕 2 秒（40 帧，从命中瞬间起）
    list = this.around(B, c, sk.radius || 1800);
    any = list.length > 0;
    var frTicks = sk.ticks || 40;
    var frDmg = Math.max(1, Math.floor(st.dmg * (sk.mult || 1.5)));
    var frList = list.slice();
    sch(skillHitMs('feiRoar'), function () {
      var k, en;
      for (k = 0; k < frList.length; k++) {
        en = frList[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, -1, true);
        self.hit(B, en, frDmg, u);
        if (en.hp > 0 && !en.gone) self.stunEnemy(B, en, frTicks);
      }
    });
  } else if (sk.kind === 'skySpears') {
    // 2026-12-24 马超·漫天长矛（二次设计）：
    //   inRange 按 dist 从大到小排序 = 最靠近斗的前线敌人；前 topN（默认3）名吃 350%攻击力*攻速，
    //   其余敌人吃 100%攻击力*攻速；命中后仍存活的所有敌人眩晕 2 秒（40 帧）。
    //   显示的金枪数量随攻速提高而增多（st.cd 越小攻速越高），只通过事件 count 交给画面，不改伤害。
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    var spTopN = sk.topN || 3;
    var spDmgTop = skillSpeedDmg(st, sk.pct || 350);
    var spDmgOther = skillSpeedDmg(st, sk.pctOther || 100);
    var spCount = Math.floor((sk.countDiv || 100) / Math.max(1, st.cd)) + (sk.countBase || 2);
    if (spCount < (sk.countMin || 6)) spCount = sk.countMin || 6;
    if (spCount > (sk.countMax || 22)) spCount = sk.countMax || 22;
    emitCount = spCount;
    sch(skillHitMs('skySpears'), function () {
      for (var k = 0; k < list.length; k++) {
        var en = list[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, k, true);
        self.hit(B, en, k < spTopN ? spDmgTop : spDmgOther, u);
        if (en.hp > 0 && !en.gone) self.stunEnemy(B, en, sk.ticks);
      }
    });
  } else if (sk.kind === 'skyScatter') {
    // 黄忠·对天散射：每个敌方单位在箭群落下（360+45*i ms）时结算 3 秒总伤害；
    // 2026-12-27 用户裁决：箭群落下时把存活敌人短暂击退 sk.knock 毫格（0.3 格）——控制只加在主动技能上，
    // 专武「贯日箭」（guanjian）保持纯伤害、不带任何眩晕 / 减速 / 击退（WD-143）。
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    var scDmg = skillSpeedDmg(st, sk.pct || 300), scKnock = sk.knock || 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(skillHitMs('skyScatter') + idx * 45, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, false);
          self.hit(B, en, scDmg, u);
          if (scKnock && en.hp > 0 && !en.gone) self.knockBack(B, en, scKnock, G);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'guanjian') {
    // 2026-12-25 黄忠专武「贯日箭」：沿目标主方向横或竖、宽 1 格、射程 3000 贯穿所有敌人；
    // 每个命中敌人 = skillSpeedDmg(200) × (100 + 落日距离加成)/100；命中 620ms 与分镜同帧。
    var tx0 = target ? target.x : c.x - 1000, ty0 = target ? target.y : c.y;
    var dx0 = tx0 - c.x, dy0 = ty0 - c.y;
    var horizontal = Math.abs(dx0) >= Math.abs(dy0);
    gDirX = horizontal ? (dx0 < 0 ? -1 : 1) : 0;
    gDirY = horizontal ? 0 : (dy0 < 0 ? -1 : 1);
    gRange = sk.range || 3000;
    var halfW = Math.floor((sk.width || 1000) / 2);
    var p0 = st.weapon && st.weapon.passive && st.weapon.passive.kind === 'luori' ? st.weapon.passive : null;
    var baseD = skillSpeedDmg(st, sk.pct || 200);
    list = [];
    for (i = 0; i < B.enemies.length; i++) {
      e = B.enemies[i];
      if (!e || e.hp <= 0 || e.gone) continue;
      var along = horizontal ? (e.x - c.x) * gDirX : (e.y - c.y) * gDirY;
      var perp = horizontal ? Math.abs(e.y - c.y) : Math.abs(e.x - c.x);
      if (along < 0 || along > gRange || perp > halfW) continue;
      list.push(e);
    }
    any = list.length > 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        var bonus = p0 ? luoriBonusPct(c.x, c.y, en.x, en.y, p0) : 0;
        var d = Math.max(1, Math.floor(baseD * (100 + bonus) / 100));
        sch(skillHitMs('guanjian'), function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, true);
          self.hit(B, en, d, u);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'hammerRain') {
    // 典韦·大铁锤从天而降：以最前敌人为中心、半径 radius（2026-12-26 用户裁决 2 格 → 1.8 格）范围，每柄锤 420+70*i ms 砸下
    // 伤害按用户指定的"攻击力×攻速"口径（skillSpeedDmg），是 13 将里唯一不写成纯百分比的一个
    var hrT = this.farthest(B, c.x, c.y, st.range);
    list = hrT ? this.around(B, hrT, sk.radius || 2000) : [];
    any = list.length > 0;
    var hrDmg = skillSpeedDmg(st, sk.pct || 500), hrTicks = sk.ticks || 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(skillHitMs('hammerRain') + idx * 70, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, true);
          self.hit(B, en, hrDmg, u);
          // 2026-12-27 优化（WD-143）：铁锤砸中后僵直 ticks 帧（0.5 秒 = 10 帧），给典韦补上功能性
          if (hrTicks && en.hp > 0 && !en.gone) self.stunEnemy(B, en, hrTicks);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'executeCombo') {
    // 吕布·连招：对所有单位造成 350%攻击力 伤害；命中后血量低于 50% 的目标直接斩杀
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    var ecDmg = Math.max(1, Math.floor(st.dmg * (sk.mult || 3.5)));
    sch(skillHitMs('executeCombo'), function () {
      var k, en;
      for (k = 0; k < list.length; k++) {
        en = list[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, -1, true);
        self.hit(B, en, ecDmg, u);
        if (en.hp > 0 && !en.gone && en.hp * 100 < en.maxHp * (sk.executePct || 50)) self.hit(B, en, en.hp, u);
      }
    });
  } else if (sk.kind === 'cavalry') {
    // 张辽·铁骑冲锋（2026-12-26 用户第 2 条裁决）：沿主目标所在直线冲锋，撞到的每个敌人受 pct% 攻击力（纯百分比，不乘攻速），
    // 眩晕 ticks 帧（1 秒），并击退 knock 毫格（1.2 格）。第一个敌人在 270ms 被撞到，之后每 70ms 一个。
    // 2026-12-27：沿「施放者 → 主目标」这条直线冲锋（直线穿透判定与普攻同一口径），斜角主目标也能打到
    list = main ? this.straightLineList(B, c.x, c.y, st.range, udef.lane || 500, main) : [];
    any = list.length > 0;
    var cvDmg = sk.pct ? pctDmg(sk.pct) : 0, cvG = G;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(270 + idx * 70, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, true);
          if (cvDmg) self.hit(B, en, cvDmg, u, st);
          if (en.hp <= 0 || en.gone) return;
          self.stunEnemy(B, en, sk.ticks);
          if (sk.knock) self.knockBack(B, en, sk.knock, cvG);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'wushuang') {
    // 2026-12-26 吕布·无双连招（77 号 v3）：三道戟月（320/520/720ms）各 pct% 攻击力打全场敌人；
    // 760ms 斩杀判定——三段后血量低于 execPct% 的敌人直接击杀
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    var wsDmg = pctDmg(sk.pct), wsList = list.slice(), wsExec = sk.execPct || 50, wsAt = [320, 520, 720], wsI;
    for (wsI = 0; wsI < 3; wsI++) {
      (function (seg) {
        sch(wsAt[seg], function () {
          var k, en;
          for (k = 0; k < wsList.length; k++) {
            en = wsList[k];
            if (!en || en.hp <= 0 || en.gone) continue;
            emitImpact(k, en, seg, true);
            self.hit(B, en, wsDmg, u, st);
          }
        });
      })(wsI);
    }
    sch(760, function () {
      var k, en;
      for (k = 0; k < wsList.length; k++) {
        en = wsList[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        if (en.hp * 100 < en.maxHp * wsExec) { emitImpact(k, en, 3, true); self.hit(B, en, en.hp, u, st); }
      }
    });
  } else if (sk.kind === 'baiyi') {
    // 吕蒙·白衣渡江：主目标（300ms）+ 沿路径跟在它身后的敌人（360/420ms），共 count 名，各 pct% 攻击力；
    // 2026-12-27 优化（WD-143）：命中者减速 sk.slow% 持续 sk.slowTicks 帧（25% / 1.5 秒）——补功能性与稳定性
    list = main ? [main].concat(this.behindOnPath(B, main, (sk.count || 3) - 1, 2000)) : [];
    any = list.length > 0;
    var byDmg = pctDmg(sk.pct), byList = list.slice(), bySlow = sk.slow || 0, bySlowT = sk.slowTicks || 30;
    for (i = 0; i < byList.length; i++) {
      (function (idx, en) {
        sch(300 + idx * 60, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, true);
          self.hit(B, en, byDmg, u, st);
          if (bySlow && en.hp > 0 && !en.gone) {
            if (bySlowT > en.slowTicks) en.slowTicks = bySlowT;
            if (bySlow > (en.slowPct || 0)) en.slowPct = bySlow;
          }
        });
      })(i, byList[i]);
    }
  } else if (sk.kind === 'changqu') {
    // 李典·长驱直入：主目标 220%（460ms）+ 沿路径身后 2 格内两名 130%（490/530ms）；中枪者 vulnTicks 帧内受伤 +vuln%
    list = main ? [main].concat(this.behindOnPath(B, main, sk.count2 || 2, sk.behind || 2000)) : [];
    any = list.length > 0;
    var cqList = list.slice(), cqD1 = pctDmg(sk.pct), cqD2 = pctDmg(sk.pct2), cqV = sk.vuln || 20, cqVT = sk.vulnTicks || 60;
    for (i = 0; i < cqList.length; i++) {
      (function (idx, en) {
        sch(idx === 0 ? 460 : 460 + idx * 30, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, idx === 0);
          self.hit(B, en, idx === 0 ? cqD1 : cqD2, u, st);
          if (en.hp > 0 && !en.gone && cqVT > (en.vuln || 0)) { en.vuln = cqVT; en.vulnPct = cqV; }
        });
      })(i, cqList[i]);
    }
  } else if (sk.kind === 'kurou') {
    // 黄盖·苦肉火计：主目标与沿路径身后 2 格内的敌人各 pct% 攻击力（620ms），之后每秒灼烧 burnPct% 攻击力，共 burnTicks 帧
    list = main ? [main].concat(this.behindOnPath(B, main, 99, sk.behind || 2000)) : [];
    any = list.length > 0;
    var krList = list.slice(), krDmg = pctDmg(sk.pct);
    var krBurn = Math.max(1, Math.floor(st.dmg * (sk.burnPct || 30) / 100)), krTicks = sk.burnTicks || 60;
    sch(620, function () {
      var k, en;
      for (k = 0; k < krList.length; k++) {
        en = krList[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, k, true);
        self.hit(B, en, krDmg, u, st);
        if (en.hp > 0 && !en.gone) en.pctBurn = { ticks: krTicks, dmg: Math.max(krBurn, en.pctBurn ? en.pctBurn.dmg : 0), srcId: u.id };
      }
    });
  } else if (sk.kind === 'yanren') {
    // 张苞·燕人三连刺：主目标连刺三下（260/420/580ms），每下 pct% 攻击力（平衡基准：合计 300%）
    list = main ? [main] : [];
    any = list.length > 0;
    var yrEn = main, yrDmg = pctDmg(sk.pct), yrN = sk.hits || 3, yrI;
    for (yrI = 0; yrI < yrN; yrI++) {
      (function (seg) {
        sch(260 + seg * 160, function () {
          if (!yrEn || yrEn.hp <= 0 || yrEn.gone) return;
          emitImpact(0, yrEn, seg, seg === yrN - 1);
          self.hit(B, yrEn, yrDmg, u, st);
        });
      })(yrI);
    }
  } else if (sk.kind === 'qiaobian') {
    // 张郃·巧变回马枪：去程 140%（360ms）；回程 540ms 扫到同一直线上的其他敌人 80%；620ms 再命中主目标 80%
    // 2026-12-27：回马枪沿「施放者 → 主目标」直线扫（与普攻同口径），斜角主目标也能命中
    var qbAll = main ? this.straightLineList(B, c.x, c.y, st.range, udef.lane || 500, main) : [];
    list = [];
    if (main) { list.push(main); for (i = 0; i < qbAll.length; i++) if (qbAll[i] !== main) list.push(qbAll[i]); }
    any = list.length > 0;
    var qbEn = main, qbD1 = pctDmg(sk.pct), qbD2 = pctDmg(sk.pct2), qbOthers = qbAll.slice(), qbI;
    sch(360, function () {
      if (!qbEn || qbEn.hp <= 0 || qbEn.gone) return;
      emitImpact(0, qbEn, 0, true);
      self.hit(B, qbEn, qbD1, u, st);
    });
    for (qbI = 0; qbI < qbOthers.length; qbI++) {
      (function (idx, en) {
        sch(540, function () {
          if (!en || en.hp <= 0 || en.gone || en === qbEn) return;
          emitImpact(idx + 1, en, 1, false);
          self.hit(B, en, qbD2, u, st);
        });
      })(qbI, qbOthers[qbI]);
    }
    sch(620, function () {
      if (!qbEn || qbEn.hp <= 0 || qbEn.gone) return;
      emitImpact(0, qbEn, 2, true);
      self.hit(B, qbEn, qbD2, u, st);
    });
  } else if (sk.kind === 'pojun') {
    // 关平·破军震地：主目标 110%（420ms）+ 它周围 radius 内的敌人各 110%（440ms）；被震到的敌人退 knock 毫格（WD-143：0.5 格）
    others = main ? this.around(B, main, sk.radius || 1500) : [];
    list = [];
    if (main) { list.push(main); for (i = 0; i < others.length; i++) if (others[i] !== main) list.push(others[i]); }
    any = list.length > 0;
    var pjList = list.slice(), pjDmg = pctDmg(sk.pct), pjKnock = sk.knock || 300, pjG = G;
    sch(420, function () {
      if (!main || main.hp <= 0 || main.gone) return;
      emitImpact(0, main, 0, true);
      self.hit(B, main, pjDmg, u, st);
      self.knockBack(B, main, pjKnock, pjG);
    });
    sch(440, function () {
      var k, en;
      for (k = 1; k < pjList.length; k++) {
        en = pjList[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, 1, false);
        self.hit(B, en, pjDmg, u, st);
        self.knockBack(B, en, pjKnock, pjG);
      }
    });
  } else if (sk.kind === 'huxiao') {
    // 关兴·虎啸锁喉：主目标 200% 攻击力（380ms）+ 眩晕 ticks 帧（0.6 秒）
    list = main ? [main] : [];
    any = list.length > 0;
    var hxEn = main, hxDmg = pctDmg(sk.pct), hxTicks = sk.ticks || 12;
    sch(380, function () {
      if (!hxEn || hxEn.hp <= 0 || hxEn.gone) return;
      emitImpact(0, hxEn, -1, true);
      self.hit(B, hxEn, hxDmg, u, st);
      if (hxEn.hp > 0 && !hxEn.gone) self.stunEnemy(B, hxEn, hxTicks);
    });
  } else if (sk.kind === 'gongxin') {
    // 马谡·攻心：主目标从 360ms 起转身，沿路径倒退 cells 毫格、ticks 帧内走完；不造成伤害；
    // 2026-12-27 优化（WD-143）：被攻心者 vulnTicks 帧内受伤 +vuln%（20% / 3 秒），强化功能定位
    list = main ? [main] : [];
    any = list.length > 0;
    var gxEn = main, gxV = sk.vuln || 0, gxVT = sk.vulnTicks || 60;
    sch(360, function () {
      if (!gxEn || gxEn.hp <= 0 || gxEn.gone) return;
      emitImpact(0, gxEn, -1, false);
      gxEn.retreat = { left: sk.cells || 1200, ticks: sk.ticks || 20 };
      if (gxV && gxEn.hp > 0 && !gxEn.gone) {
        if (gxVT > (gxEn.vuln || 0)) { gxEn.vuln = gxVT; gxEn.vulnPct = Math.max(gxV, gxEn.vulnPct || 0); }
      }
    });
  } else if (sk.kind === 'jianyu') {
    // 黄祖·箭雨：射程内最前 count 名敌人（380ms 起每 60ms 一个）各 pct% 攻击力
    list = this.inRange(B, c, st.range).slice(0, sk.count || 4);
    any = list.length > 0;
    var jyDmg = pctDmg(sk.pct);
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(380 + idx * 60, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, idx === 0);
          self.hit(B, en, jyDmg, u, st);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'lianzhu') {
    // 马忠·连珠箭：主目标连射四箭（300/400/500/600ms）各 pct% 攻击力；最后一箭后减速 slow% 持续 slowTicks 帧
    list = main ? [main] : [];
    any = list.length > 0;
    var lzEn = main, lzDmg = pctDmg(sk.pct), lzN = sk.hits || 4, lzI;
    for (lzI = 0; lzI < lzN; lzI++) {
      (function (seg) {
        sch(300 + seg * 100, function () {
          if (!lzEn || lzEn.hp <= 0 || lzEn.gone) return;
          emitImpact(0, lzEn, seg, seg === lzN - 1);
          self.hit(B, lzEn, lzDmg, u, st);
          if (seg === lzN - 1 && lzEn.hp > 0 && !lzEn.gone) {
            if ((sk.slowTicks || 20) > lzEn.slowTicks) lzEn.slowTicks = sk.slowTicks || 20;
            if ((sk.slow || 20) > (lzEn.slowPct || 0)) lzEn.slowPct = sk.slow || 20;
          }
        });
      })(lzI);
    }
  } else if (sk.kind === 'heavy') {
    // 绿装重击（铁枪 / 长刀 / 铁刀，工作默认）：普攻命中后追加 pct% 攻击力
    list = main ? [main] : [];
    any = list.length > 0;
    var hvEn = main, hvDmg = pctDmg(sk.pct);
    sch(gMs, function () {
      if (!hvEn || hvEn.hp <= 0 || hvEn.gone) return;
      emitImpact(0, hvEn, -1, true);
      self.hit(B, hvEn, hvDmg, u, st);
    });
  } else if (sk.kind === 'pierceBack') {
    // 长枪（工作默认）：枪影继续钉中沿路径跟在主目标身后的 1 名敌人，pct% 攻击力
    list = this.behindOnPath(B, main, 1, 1500);
    any = list.length > 0;
    var pbDmg = pctDmg(sk.pct);
    (function (en) {
      sch(gMs + 80, function () {
        if (!en || en.hp <= 0 || en.gone) return;
        emitImpact(0, en, -1, false);
        self.hit(B, en, pbDmg, u, st);
      });
    })(list[0]);
  } else if (sk.kind === 'swordart') {
    // 剑类通用（原版：每攻击十次触发君子剑或小人剑效果，没写数字——数字是工作默认，用户 2026-12-26 第 3 条裁决）：
    //   君子剑 = 目标及其周围 1 格内敌人各 100% 攻击力（300 / 340ms）；
    //   小人剑 = 目标 200% 攻击力并减速 30% 持续 2 秒（320ms）。
    // mode 固定一式（长剑 / 铁剑 / 黄盖专属）；both 两式同时（吕蒙专属）；其余每次 50/50（确定性掷点）。
    var saMode = sk.mode || (sk.both ? 'both' : (this.rollPct(B, u, 50, 77) ? 'junzi' : 'xiaoren'));
    var saJ = pctDmg(100), saX = pctDmg(sk.pct || 200);
    others = (saMode === 'junzi' || saMode === 'both') && main ? this.around(B, main, 1000) : [];
    list = main ? [main] : [];
    for (i = 0; i < others.length; i++) if (others[i] !== main) list.push(others[i]);
    any = list.length > 0;
    var saList = list.slice(), saPct = sk.pct || 200;
    if (saMode === 'junzi' || saMode === 'both') {
      sch(gMs, function () {
        if (!main || main.hp <= 0 || main.gone) return;
        emitImpact(0, main, 0, true);
        self.hit(B, main, saJ, u, st);
      });
      sch(gMs + 40, function () {
        var k, en;
        for (k = 1; k < saList.length; k++) {
          en = saList[k];
          if (!en || en.hp <= 0 || en.gone) continue;
          emitImpact(k, en, 1, false);
          self.hit(B, en, saJ, u, st);
        }
      });
    }
    if (saMode === 'xiaoren' || saMode === 'both') {
      sch(gMs + (saMode === 'both' ? 220 : 0), function () {
        if (!main || main.hp <= 0 || main.gone) return;
        emitImpact(0, main, saMode === 'both' ? 2 : 0, true);
        self.hit(B, main, saX, u, st);
        if (main.hp > 0 && !main.gone) {
          if (40 > main.slowTicks) main.slowTicks = 40;
          if (30 > (main.slowPct || 0)) main.slowPct = 30;
        }
      });
    }
    emitCount = saMode === 'both' ? 2 : 1;
    extra = { mode: saMode, pct: saPct };
  } else if (sk.kind === 'langhao') {
    // 狼牙棒·狼嚎 / 虎啸战刀·虎啸：200ms 后，出手点周围 radius 内的友军攻速 +spd%（典韦专属再加攻击、自己也算），持续 ticks 帧
    var lhAllies = this.alliesAround(B, u, sk.radius || 1500, !!sk.self), lhPts = [];
    list = [];
    any = lhAllies.length > 0;
    for (i = 0; i < lhAllies.length; i++) {
      (function (a) { var ac = unitCenter(self.map, a); lhPts.push([ac.x, ac.y]); })(lhAllies[i]);
    }
    extra = { ally: lhPts, radius: sk.radius || 1500 };
    sch(200, function () {
      var k;
      // 2026-12-28 审查连带修复：atk 加成只给施放者本人（典韦），其他友军只加攻速（刀兵基础攻击提到 6 后暴露了这个问题）
      for (k = 0; k < lhAllies.length; k++) self.applyBuff(lhAllies[k], sk.spd || 20, lhAllies[k] === u ? (sk.atk || 0) : 0, sk.ticks || 200);
    });
  } else if (sk.kind === 'feiqiang') {
    // 龙胆亮银枪（赵云以外的人装备）：召唤飞枪，场上每个敌人各受 pct% 攻击力（400ms 起每 60ms 一支）
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    var fqDmg = pctDmg(sk.pct);
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(400 + idx * 60, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, false);
          self.hit(B, en, fqDmg, u, st);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'eagle') {
    // 射雕弓：老鹰从主目标位置沿敌军来路飞 range 毫格，碰到的每个敌人受 pct% 攻击力（560ms 起每 230ms 一个）
    // 主目标身前（更靠近斗）最多容半格，再往前的不算
    list = [];
    if (main) {
      for (i = 0; i < B.enemies.length; i++) {
        e = B.enemies[i];
        if (!e || e.hp <= 0 || e.gone) continue;
        if (e.dist <= main.dist + 250 && e.dist >= main.dist - (sk.range || 3000)) list.push(e);
      }
      list.sort(function (a, b) { return a.dist === b.dist ? a.id - b.id : b.dist - a.dist; });
    }
    any = list.length > 0;
    var egDmg = pctDmg(sk.pct);
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(560 + idx * 230, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, false);
          self.hit(B, en, egDmg, u, st);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'firedragon') {
    // 铁胎弓：火龙点燃主目标前方 cells 格路径，持续 ticks 帧；站在火里的敌人每秒受 dpsPct% 攻击力灼烧（见 updateFireZones）
    list = [];
    any = false;
    if (main) {
      var fdPath = this.map.paths[B.idx], fdTotal = this.map.pathLen[B.idx];
      var fdD0 = main.dist - 500, fdD1 = main.dist + (sk.cells || 2) * 1000 - 500;
      var fdP0 = pathPointAtDist(fdPath, fdTotal, Math.max(0, fdD0)), fdP1 = pathPointAtDist(fdPath, fdTotal, Math.min(fdTotal, fdD1));
      B.fireZones = B.fireZones || [];
      B.fireZones.push({ d0: fdD0, d1: fdD1, ticks: sk.ticks || 60, age: 0, dps: pctDmg(sk.dpsPct), srcId: u.id,
        x1: fdP0.x, y1: fdP0.y, x2: fdP1.x, y2: fdP1.y });
      any = true;
      this.emit({ t: 'firezone', b: B.idx, x1: fdP0.x, y1: fdP0.y, x2: fdP1.x, y2: fdP1.y, c: u.cell, heroId: u.hero || '', dur: (sk.ticks || 60) * 50 });
    }
  } else if (sk.kind === 'ricochet') {
    // 霸王弓：箭弹向主目标周围 radius 内的另一名敌人，pct% 攻击力（命中 180ms 后弹射）
    // 2026-12-27：多个候选时优先弹「范围内最靠前」（路径进度 dist 最大，并列取先出场 id 小）——
    // 原设计只写“另一名敌人”，未指定筛选；统一按最靠前口径，见 20 号 WD-144。
    others = main ? this.around(B, main, sk.radius || 1500) : [];
    var rcOther = null;
    for (i = 0; i < others.length; i++) {
      if (others[i] !== main && (!rcOther || others[i].dist > rcOther.dist)) rcOther = others[i];
    }
    list = rcOther ? [rcOther] : [];
    any = list.length > 0;
    var rcDmg = pctDmg(sk.pct);
    (function (en) {
      sch(gMs + 180, function () {
        if (!en || en.hp <= 0 || en.gone) return;
        emitImpact(0, en, -1, false);
        self.hit(B, en, rcDmg, u, st);
      });
    })(list[0]);
  } else if (sk.kind === 'meteor') {
    // 七星刀·流星雨：主目标（300ms）与它周围 radius 内的敌人（340ms）各受 pct% 攻击力
    others = main ? this.around(B, main, sk.radius || 1500) : [];
    list = main ? [main] : [];
    for (i = 0; i < others.length; i++) if (others[i] !== main) list.push(others[i]);
    any = list.length > 0;
    var mtDmg = pctDmg(sk.pct), mtList = list.slice();
    sch(gMs, function () {
      if (!main || main.hp <= 0 || main.gone) return;
      emitImpact(0, main, 0, true);
      self.hit(B, main, mtDmg, u, st);
    });
    sch(gMs + 40, function () {
      var k, en;
      for (k = 1; k < mtList.length; k++) {
        en = mtList[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, 1, false);
        self.hit(B, en, mtDmg, u, st);
      }
    });
  } else if (sk.kind === 'hutou') {
    // 虎头湛金枪（马超以外的人装备）：首次打到某单位时 20% 几率，3 个枪阵共 pct% 攻击力并眩晕 ticks 帧
    list = main ? [main] : [];
    any = list.length > 0;
    var htEn = main, htDmg = pctDmg(sk.pct), htTicks = sk.ticks || 10;
    sch(gMs, function () {
      if (!htEn || htEn.hp <= 0 || htEn.gone) return;
      emitImpact(0, htEn, -1, true);
      self.hit(B, htEn, htDmg, u, st);
      if (htEn.hp > 0 && !htEn.gone) self.stunEnemy(B, htEn, htTicks);
    });
  } else if (sk.kind === 'gouliao') {
    // 钩镰枪：跌倒 = 眩晕 ticks 帧（将 / Boss 减半）；张辽专属（pull）跌倒后 40ms 再被钩镰往回拖 pull 毫格
    list = main ? [main] : [];
    any = list.length > 0;
    var glEn = main, glTicks = (main && main.boss && sk.bossTicks) ? sk.bossTicks : sk.ticks, glPull = sk.pull || 0;
    sch(gMs, function () {
      if (!glEn || glEn.hp <= 0 || glEn.gone) return;
      emitImpact(0, glEn, -1, true);
      self.stunEnemy(B, glEn, glTicks, !!(glEn.boss && sk.bossTicks));
    });
    if (glPull) {
      sch(gMs + 40, function () { self.knockBack(B, glEn, glPull, G); });
    }
  } else if (sk.kind === 'goldHit') {
    // 古锭刀：首次打到某个单位得 1 馒头（原版"1 金币"）
    list = main ? [main] : [];
    any = list.length > 0;
    if (any) { B.gold++; this.emit({ t: 'bun', b: B.idx, c: u.cell }); }
  } else if (sk.kind === 'lihua') {
    // 梨花枪：击杀敌人后飞出 count 朵梨花（660ms 起每 55ms 一朵），每朵 pct% 攻击力。
    // 基础版"随机打 8 个敌人"用对局种子排顺序（任何设备结果一致）；李典专属（front）追踪最靠前的 8 名；敌人不够时多余的消散。
    var lhAlive = this.inRange(B, c, 99999);
    list = sk.front ? lhAlive.slice(0, sk.count || 8) : this.seedPick(B, lhAlive, sk.count || 8, 79);
    any = list.length > 0;
    var lhDmg = pctDmg(sk.pct);
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(660 + idx * 55, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, false);
          self.hit(B, en, lhDmg, u, st);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'dugu') {
    // 独孤九剑：每次击杀召唤一柄飞剑沿路径穿行，碰到的每个敌人受 pct% 攻击力（200ms 起每 60ms 一个）；
    // 累计 maxFly 柄后进入 cdTicks 帧冷却，冷却期间不再触发（见 applyKillProc / afterAttack）
    u.duguFly = (u.duguFly || 0) + 1;
    if (u.duguFly >= (sk.maxFly || 9)) { u.duguFly = 0; u.duguCd = sk.cdTicks || 200; }
    list = this.inRange(B, c, 99999);
    any = list.length > 0;
    var dgDmg = pctDmg(sk.pct);
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(200 + idx * 60, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, false);
          self.hit(B, en, dgDmg, u, st);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'firevolley') {
    // 诸葛连弩：每射击 10 次连射 count 支火箭，分给射程内最靠前的敌人（每名最多 perTarget 支），每支 pct% 攻击力并灼烧 2 秒
    // 灼烧数字原版没写：每秒 10% 攻击力、共 2 秒（工作默认）
    var fvTargets = this.inRange(B, c, st.range), fvPlan = [], fvLeft = sk.count || 10, fvJ, fvT, fvAt;
    for (fvJ = 0; fvJ < fvTargets.length && fvLeft > 0; fvJ++) {
      for (fvT = 0; fvT < (sk.perTarget || 3) && fvLeft > 0; fvT++) { fvPlan.push(fvTargets[fvJ]); fvLeft--; }
    }
    list = [];
    for (fvJ = 0; fvJ < fvPlan.length; fvJ++) if (list.indexOf(fvPlan[fvJ]) < 0) list.push(fvPlan[fvJ]);
    any = list.length > 0;
    var fvDmg = pctDmg(sk.pct), fvBurn = Math.max(1, Math.floor(st.dmg * 10 / 100)), fvTicks = sk.burnTicks || 40;
    for (fvJ = 0; fvJ < fvPlan.length; fvJ++) {
      (function (idx, en, li) {
        sch(gMs + idx * 45, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(li, en, idx, false);
          self.hit(B, en, fvDmg, u, st);
          if (en.hp > 0 && !en.gone) en.pctBurn = { ticks: fvTicks, dmg: Math.max(fvBurn, en.pctBurn ? en.pctBurn.dmg : 0), srcId: u.id };
        });
      })(fvJ, fvPlan[fvJ], list.indexOf(fvPlan[fvJ]));
    }
  } else if (sk.kind === 'bladeWave') {
    // 三尖刀·刀气：同一直线 range 内的敌人各受 pct% 攻击力
    // 2026-12-27：刀气沿「施放者 → 主目标」直线贯穿（与普攻同口径）
    list = main ? this.straightLineList(B, c.x, c.y, sk.range || 2000, udef.lane || 500, main) : [];
    any = list.length > 0;
    var bwDmg = pctDmg(sk.pct), bwList = list.slice();
    sch(gMs, function () {
      var k, en;
      for (k = 0; k < bwList.length; k++) {
        en = bwList[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, -1, false);
        self.hit(B, en, bwDmg, u, st);
      }
    });
  } else if (sk.kind === 'tiaoshuai') {
    // 方天画戟·挑摔：这一击对目标追加 mult × 100% 攻击力（合上普攻共 5 倍）；170ms 后落地，周围 radius 内敌人被砸倒 ticks 帧。
    // 吕布专属（selfTrip）：被挑起的敌人自己也砸倒
    list = main ? [main] : [];
    any = list.length > 0;
    var tsEn = main, tsDmg = pctDmg((sk.mult || 4) * 100), tsTicks = sk.ticks || 10;
    sch(gMs, function () {
      if (!tsEn || tsEn.hp <= 0 || tsEn.gone) return;
      emitImpact(0, tsEn, -1, true);
      self.hit(B, tsEn, tsDmg, u, st);
    });
    sch(gMs + 170, function () {
      var k, en, ring = self.around(B, tsEn, sk.radius || 1000);
      for (k = 0; k < ring.length; k++) {
        en = ring[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        if (en === tsEn && !sk.selfTrip) continue;
        emitImpact(0, en, 1, false);
        self.stunEnemy(B, en, tsTicks);
      }
    });
  } else if (sk.kind === 'roar') {
    // 张飞/关平·大喝：砸晕一圈敌人 2 秒，不附带攻击特效（不改血量）
    list = this.around(B, c, sk.radius || 1600);
    any = list.length > 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(skillHitMs('roar'), function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, -1, false);
          self.stunEnemy(B, en, sk.ticks);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'leapslash') {
    // 关羽/张翼·跳斩：触发后「接下来 turns 次攻击都是跳斩」，本次主伤害在 300ms 落下时结算
    list = this.pickTargets(B, u, udef, st);
    any = list.length > 0;
    sch(skillHitMs('leapslash'), function () {
      var k, j, en, splash, e0;
      for (k = 0; k < list.length; k++) {
        e0 = list[k];
        if (!e0 || e0.hp <= 0 || e0.gone) continue;
        emitImpact(k, e0, -1, true);
        self.hit(B, e0, st.dmg * (sk.mult || 2), u);
        splash = self.around(B, e0, 1000);
        for (j = 0; j < splash.length; j++) {
          if (splash[j] !== e0) self.hit(B, splash[j], Math.max(1, Math.floor(st.dmg / 2)), u);
        }
        if (sk.knock) self.knockBack(B, e0, sk.knock, G);
      }
    });
    // 剩余持续次数（整数状态，随单位存续；每次普通攻击消耗 1 次）
    u.leapN = Math.max(0, (sk.turns || 3) - 1);
  } else if (sk.kind === 'rocket') {
    // 黄忠·火箭烈：全屏火箭雨 + 击退 + 灼烧，每支 340+80*i ms 落地
    list = this.inRange(B, c, 99999).slice(0, sk.count || 6);
    any = list.length > 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(skillHitMs('rocket') + idx * 80, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, false);
          self.hit(B, en, st.dmg, u);
          if (sk.burn && sk.burn > en.burn) en.burn = sk.burn;
          if (sk.knock) self.knockBack(B, en, sk.knock, G);
        });
      })(i, list[i]);
    }
  } else if (sk.kind === 'holy') {
    // 刘备·圣剑：范围伤害 + 击倒（眩晕）
    list = this.around(B, c, sk.radius || 1600);
    any = list.length > 0;
    sch(skillHitMs('holy'), function () {
      var k, en;
      for (k = 0; k < list.length; k++) {
        en = list[k];
        if (!en || en.hp <= 0 || en.gone) continue;
        emitImpact(k, en, -1, true);
        self.hit(B, en, st.dmg * 2, u);
        self.stunEnemy(B, en, sk.ticks);
      }
    });
  } else if (sk.kind === 'swordrain') {
    // 黄祖·箭雨：中范围数波细箭，每支 280+90*i ms 落下，无火无击退
    list = this.inRange(B, c, st.range).slice(0, sk.count || 5);
    any = list.length > 0;
    for (i = 0; i < list.length; i++) {
      (function (idx, en) {
        sch(skillHitMs('swordrain') + idx * 90, function () {
          if (!en || en.hp <= 0 || en.gone) return;
          emitImpact(idx, en, idx, false);
          self.hit(B, en, st.dmg, u);
        });
      })(i, list[i]);
    }
  }
  if (any) {
    if (list) for (i = 0; i < list.length; i++) { pts.push([list[i].x, list[i].y]); ids.push(list[i].id); }
    // v0.6.11 起带 weapon（武器 id，画面按武器类别出轮廓）与 count（飞枪/剑阵数量）；
    // v0.6.12 再补只读 c（攻击者所在格）、unitKind、unitType（决定字骨架/神兵位发射源）。
    // v0.6.18 补 heroId，供表现层按武将 ID 选择逐将分镜。
    // v0.6.23 补 fx（出手编号）与 ids（目标 id 列表），表现层凭它们把命中反馈与对应动画对齐。
    // 都不改变任何伤害/命中/冷却结果，只给画面和测试用。
    var evSkill = {
      t: 'skill', b: B.idx, k: sk.kind, x: c.x, y: c.y, hero: heroName, heroId: u.hero || '',
      weapon: st.weaponId || '', count: emitCount || sk.count || 0, topN: sk.topN || 0, pts: pts, ids: ids, fx: fxId,
      c: u.cell, unitKind: u.kind, unitType: u.type || '',
      // 2026-12-26 v3：wp = 1 表示这是武器技能（画面做"轻一档"反馈，不清空液面）；ally/radius/mode 只给画面用
      wp: isProc ? 1 : 0
    };
    if (extra) {
      if (extra.ally) evSkill.ally = extra.ally;
      if (extra.radius) evSkill.radius = extra.radius;
      if (extra.mode) evSkill.mode = extra.mode;
    }
    if (sk.kind === 'guanjian') {
      evSkill.dirX = gDirX; evSkill.dirY = gDirY; evSkill.range = gRange; evSkill.width = sk.width || 1000;
    }
    this.emit(evSkill);
  }
  return any;
};

// 2026-12-28 WD-173：硬控三道锁——波次抗性、控制中不可刷新、结束后长时间免疫；Boss 更抗控。
Battle.prototype.ccDurationFor = function (B, e, ticks, rawBossTicks) {
  var W = this.cfg.enemies.WAVES, w = B.wave, pct;
  if (w >= W.ccImmuneWave) return 0;
  if (e.boss && w >= W.bossImmuneWave) return 0;
  if (w >= 26) pct = 25; else if (w >= 21) pct = 50; else if (w >= 11) pct = 75; else pct = 100;
  if (e.boss && !rawBossTicks) pct = Math.floor(pct * W.bossCcPct / 100);
  return Math.max(1, Math.floor((ticks || 0) * pct / 100));
};
Battle.prototype.ccImmFor = function (B) {
  var W = this.cfg.enemies.WAVES;
  if (B.wave >= 26) return W.ccImmHighTicks;
  if (B.wave >= 21) return W.ccImmMidTicks;
  return W.ccImmTicks;
};
Battle.prototype.ccBlocked = function (B, e) {
  if (!e || e.hp <= 0 || e.gone) return true;
  if ((e.rushTicks || 0) > 0) return true;
  if ((e.ccImm || 0) > 0) return true;
  if ((e.stun || 0) > 0 || (e.freeze || 0) > 0) return true;   // 控制中不可刷新/续控
  return false;
};
Battle.prototype.stunEnemy = function (B, e, ticks, rawBossTicks) {
  if (this.ccBlocked(B, e)) return 0;
  var dur = this.ccDurationFor(B, e, ticks, rawBossTicks);
  if (dur <= 0) return 0;
  if (dur > (e.stun || 0)) e.stun = dur;
  e.ccImm = Math.max(e.ccImm || 0, dur + this.ccImmFor(B));
  return dur;
};
Battle.prototype.freezeEnemy = function (B, e, ticks) {
  if (this.ccBlocked(B, e)) return 0;
  var dur = this.ccDurationFor(B, e, ticks);
  if (dur <= 0) return 0;
  if (dur > (e.freeze || 0)) e.freeze = dur;
  e.ccImm = Math.max(e.ccImm || 0, dur + this.ccImmFor(B));
  return dur;
};
// 把敌人沿路径往回推 cells 毫格；guard 帧内不再被连续推，且连续击退会递减：100%→50%→25%→0。
Battle.prototype.knockBack = function (B, e, cells, guard) {
  if (!e || e.hp <= 0 || e.gone || e.guard > 0 || !cells || (e.rushTicks || 0) > 0) return;
  var W = this.cfg.enemies.WAVES, steps = W.knockDiminish || [100, 50, 25];
  if (e.knockResAt && this.tick - e.knockResAt > (W.knockResetTicks || 240)) e.knockRes = 0;
  var idx = e.knockRes || 0;
  // 第 4 次起为 0：连续挨推超过档位数就不再后退，避免被推得走不动
  var pct = idx < steps.length ? (steps[idx] || 0) : 0;
  e.knockRes = idx + 1;
  e.knockResAt = this.tick;
  e.guard = guard || W.knockGuardTicks;
  var actual = Math.floor(cells * pct / 100);
  if (actual > 0) e.dist = Math.max(0, e.dist - actual);
  this.placeEnemy(B, e);
};

// 用"对局种子 + 敌人 id + 当前帧"给敌人排一个确定性的"随机"顺序，取前 n 名（任何设备结果一致，不碰设备随机数）。
Battle.prototype.seedPick = function (B, arr, n, salt) {
  var keyed = [], out = [], i;
  for (i = 0; i < arr.length; i++) keyed.push({ e: arr[i], k: mix(this.seed, arr[i].id * 131 + salt, this.tick) });
  keyed.sort(function (a, b) { return a.k === b.k ? a.e.id - b.e.id : a.k - b.k; });
  for (i = 0; i < keyed.length && i < n; i++) out.push(keyed[i].e);
  return out;
};

// 马谡「攻心」：敌人转身沿路径倒退，每帧走 left/ticks，走完为止；倒退期间不往前走。
// 2026-12-27 弩兵重弩击退：沿真实路径逐帧滑退（约 200ms / 4 帧走完，和攻心「逐帧倒退」同一套表现），
// 最终 dist 严格等于 max(0, 原 dist - cells)；防连退 guard 用全局 knockGuardTicks（100 帧 = 5 秒）。
Battle.prototype.nuKnock = function (B, e, cells) {
  if (!e || e.hp <= 0 || e.gone || e.guard > 0 || !cells || (e.rushTicks || 0) > 0) return;
  var W = this.cfg.enemies.WAVES, steps = W.knockDiminish || [100, 50, 25];
  if (e.knockResAt && this.tick - e.knockResAt > (W.knockResetTicks || 240)) e.knockRes = 0;
  var idx = e.knockRes || 0;
  var pct = idx < steps.length ? (steps[idx] || 0) : 0;
  e.knockRes = idx + 1;
  e.knockResAt = this.tick;
  var d0 = e.dist, target = Math.max(0, d0 - Math.floor(cells * pct / 100));
  if (target >= d0) return;
  e.retreat = { left: d0 - target, ticks: 4 };
  e.guard = W.knockGuardTicks;
};
Battle.prototype.retreatEnemy = function (B, e) {
  var r = e.retreat, step;
  if (!r) return;
  r.ticks--;
  step = r.ticks <= 0 ? r.left : Math.floor(r.left / r.ticks);
  if (step > r.left) step = r.left;
  r.left -= step;
  e.dist = Math.max(0, e.dist - step);
  if (r.ticks <= 0) e.retreat = null;
  this.placeEnemy(B, e);
};

// 铁胎弓「火龙」留下的燃烧路径：每秒（20 帧）对站在火里的敌人结算一次灼烧，到时间熄灭。
Battle.prototype.updateFireZones = function (B) {
  var zs = B.fireZones, keep = [], i, z, k, e;
  if (!zs || !zs.length) return;
  for (i = 0; i < zs.length; i++) {
    z = zs[i];
    z.ticks--;
    z.age++;
    if (z.ticks > 0) keep.push(z);
    if (z.age % 20 !== 12) continue;
    for (k = 0; k < B.enemies.length; k++) {
      e = B.enemies[k];
      if (!e || e.hp <= 0 || e.gone) continue;
      if (e.dist < z.d0 || e.dist > z.d1) continue;
      this.hit(B, e, z.dps, this.unitById(B, z.srcId));
    }
  }
  B.fireZones = keep;
};

Battle.prototype.inRange = function (B, c, range) {
  var r = range + REACH, r2 = r * r, list = [], i, e, dx, dy;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - c.x; dy = e.y - c.y;
    if (dx * dx + dy * dy <= r2) list.push(e);
  }
  list.sort(function (a, b) { return a.dist === b.dist ? a.id - b.id : b.dist - a.dist; });
  return list;
};

// 2026-12-27 用户第 4 条：升级进度参考原版——经验以 0.1 为最小单位（存整数：击杀 +10 = 1.0 经验、助攻 +1 = 0.1 经验）；
// 从 N 级升到 N+1 级需 heroExpStep × 10 × N（= 10×N 点经验，Lv.1 升 Lv.2 需 10.0）；满级后不再累计。
Battle.prototype.gainExp = function (B, hero, gain) {
  var def = this.cfg.units.HEROES[hero.hero], need, maxLv;
  if (!def) return;
  maxLv = this.cfg.units.heroMaxLevel[def.quality];
  if (hero.level >= maxLv) return;
  hero.exp += (gain || EXP_KILL);
  while (hero.level < maxLv) {
    need = this.cfg.units.heroExpStep * 10 * hero.level;
    if (hero.exp < need) break;
    hero.exp -= need;
    hero.level++;
    this.emit({ t: 'levelup', b: B.idx, c: hero.cell, hero: hero.hero, level: hero.level });
  }
};

Battle.prototype.checkEnd = function () {
  var d0 = this.boards[0].dead, d1 = this.boards[1].dead;
  if (d0 || d1) this.finish(d0 && d1 ? -1 : (d0 ? 1 : 0), 'hearts');
};
// 2026-12-28 WD-173：第 30 波天劫裁决——最多打到第 30 波必分胜负。
// 2026-12-31：再加一条整局时长硬上限（WAVES.maxTicks=18000 帧 = 15 分钟），到点无论打到第几波都按同一套规则裁决。
Battle.prototype.checkFinalJudge = function () {
  if (this.ended) return;
  var W = this.cfg.enemies.WAVES, b0 = this.boards[0], b1 = this.boards[1];
  var maxTicks = W.maxTicks || 18000;
  var reach = this.tick >= maxTicks, i, B;
  for (i = 0; i < 2; i++) {
    B = this.boards[i];
    if (B.wave < W.finalWave || B.dead) continue;
    if (B.spawnLeft > 0 || B.bossLeft > 0) continue;
    var alive = 0;
    for (var k = 0; k < B.enemies.length; k++) if (B.enemies[k].hp > 0 && !B.enemies[k].gone) alive++;
    if (alive === 0 || (B.finalJudgeTick && this.tick >= B.finalJudgeTick)) reach = true;
  }
  if (!reach) return;
  // 裁决顺序：剩余心 → 击杀数 → 累计伤害 → 获得馒头 → 本局种子先手（绝不判平）
  var w = 0, decided = false, keys = ['hearts', 'kills', 'dealt', 'earned'];
  for (i = 0; i < keys.length && !decided; i++) {
    var k0 = b0[keys[i]] || 0, k1 = b1[keys[i]] || 0;
    if (k0 !== k1) { w = k0 > k1 ? 0 : 1; decided = true; }
  }
  if (!decided) w = (this.seed & 1);
  this.finish(w, 'final');
};

Battle.prototype.finish = function (winner, reason) {
  this.ended = true;
  this.result = { winner: winner, reason: reason, tick: this.tick, wave0: this.boards[0].wave, wave1: this.boards[1].wave };
  this.emit({ t: 'end', result: this.result });
};

// ---------- 给电脑用的工具 ----------
Battle.prototype.coverage = function (b, cell, key) {
  var def = this.cfg.units.TROOPS[key] || this.cfg.units.HEROES[key];
  var id = (b * this.map.cols * this.map.rows + cell) * 40 + def.coverId, hit = this.cover[id];
  if (hit !== undefined) return hit;
  var cols = this.map.cols, cx = (cell % cols) * MILLI + 500, cy = Math.floor(cell / cols) * MILLI + 500;
  var list = this.samples[b], r = def.range + REACH, r2 = r * r, i, dx, dy, along = def.range + REACH;
  hit = 0;
  for (i = 0; i < list.length; i++) {
    dx = list[i][0] - cx; dy = list[i][1] - cy;
    if (def.attack === 'line') {
      if ((Math.abs(dy) <= (def.lane || 500) && Math.abs(dx) <= along) || (Math.abs(dx) <= (def.lane || 500) && Math.abs(dy) <= along)) hit++;
    } else if (dx * dx + dy * dy <= r2) hit++;
  }
  this.cover[id] = hit;
  return hit;
};

Battle.prototype.pickCell = function (b, cells, key, best) {
  var pick = cells.length ? cells[0] : -1, score = pick < 0 ? 0 : this.coverage(b, pick, key), i, s;
  for (i = 1; i < cells.length; i++) {
    s = this.coverage(b, cells[i], key);
    if ((best && s > score) || (!best && s < score)) { pick = cells[i]; score = s; }
  }
  return pick;
};

// 校验和与回放
Battle.prototype.checksum = function () {
  var h = ck.fnvInt(ck.FNV_OFFSET, this.tick), b, i, u, it, e, B, a;
  for (b = 0; b < this.boards.length; b++) {
    B = this.boards[b];
    h = ck.fnvInt(h, B.gold);
    h = ck.fnvInt(h, B.summons);
    h = ck.fnvInt(h, B.hearts);
    h = ck.fnvInt(h, B.kills);
    h = ck.fnvInt(h, B.wave);
    h = ck.fnvInt(h, B.waveType ? this.cfg.enemies.ENEMY_TYPE_ORDER.indexOf(B.waveType) + 3 : -1);
    h = ck.fnvInt(h, B.spawnLeft * 2 + B.bossLeft);
    h = ck.fnvInt(h, B.spawnTick);
    h = ck.fnvInt(h, B.nextWaveTick);
    h = ck.fnvInt(h, B.bossCount);
    h = ck.fnvInt(h, B.trainLeft);
    h = ck.fnvInt(h, B.hasteTicks * 131 + B.hastePct);
    h = ck.fnvInt(h, B.thunderUsed ? 7 : 3);
    // 2026-12-27 敌方技能状态（降雨/断粮/黄天/锁格/本波死亡与复活次数）
    h = ck.fnvInt(h, (B.rainTicks || 0) * 131 + (B.rainPct || 0));
    h = ck.fnvInt(h, (B.famineTicks || 0) * 17 + 3);
    h = ck.fnvInt(h, (B.htTicks || 0) * 19 + (B.htPct || 0));
    h = ck.fnvInt(h, (B.waveRevives || 0) + 7);
    if (B.locked) {
      for (var lc in B.locked) {
        if (!B.locked[lc]) continue;
        h = ck.fnvInt(h, parseInt(lc, 10) * 31 + B.locked[lc].ticks * 7 + (B.locked[lc].src || 0));
      }
    }
    for (i = 0; i < (B.waveDead ? B.waveDead.length : 0); i++) {
      var wd = B.waveDead[i];
      h = ck.fnvInt(h, wd.level * 7 + wd.maxHp * 3 + (wd.revived ? 1 : 0) + 11);
    }
    for (i = 0; i < B.activeSkills.length; i++) {
      u = B.activeSkills[i];
      h = ck.fnvInt(h, u ? this.cfg.skills.ACTIVE_ORDER.indexOf(u.id) * 17 + u.level * 5 + u.cd : -7);
    }
    for (i = 0; i < B.passives.length; i++) {
      u = B.passives[i];
      h = ck.fnvInt(h, this.cfg.skills.PASSIVE_ORDER.indexOf(u.id) * 11 + u.level);
    }
    h = ck.fnvInt(h, B.rng.s);
    h = ck.fnvInt(h, B.aiRng.s);
    for (var heroKey in B.heroWeapons) h = ck.fnvInt(h, this.cfg.units.HERO_ORDER.indexOf(heroKey) * 97 + this.cfg.units.WEAPON_ORDER.indexOf(B.heroWeapons[heroKey].d) * 7 + this.cfg.units.qualityOrder.indexOf(B.heroWeapons[heroKey].q) + 43);
    for (var troopKey in B.troopWeapons) h = ck.fnvInt(h, this.cfg.units.TROOP_ORDER.indexOf(troopKey) * 89 + this.cfg.units.WEAPON_ORDER.indexOf(B.troopWeapons[troopKey].d) * 5 + this.cfg.units.qualityOrder.indexOf(B.troopWeapons[troopKey].q) + 57);
    for (i = 0; i < B.cells.length; i++) h = ck.fnvInt(h, B.cells[i]);
    for (i = 0; i < B.cellUnit.length; i++) {
      u = B.cellUnit[i];
      if (!u) { h = ck.fnvInt(h, -1); continue; }
      h = ck.fnvInt(h, u.code);
      h = ck.fnvInt(h, u.level);
      h = ck.fnvInt(h, (u.ext || 1) * 2 + (u.dir || 0));
      h = ck.fnvInt(h, u.cd + u.id);
      // 2026-12-27 小兵被敌方技能施加的状态（封印/混乱/眩晕/火攻）
      h = ck.fnvInt(h, (u.seal ? 1 : 0) + (u.chaosTicks || 0) * 7 + (u.stunTicks || 0) * 131 + (u.fireTicks || 0) * 17 + (u.firePct || 0) * 3 + (u.hitPop || 0) * 29 + 5);
      if (u.kind === 'farmer') h = ck.fnvInt(h, u.timer);
      if (u.kind === 'hero') {
        h = ck.fnvInt(h, u.exp + 3); h = ck.fnvInt(h, u.hits + 7);
        h = ck.fnvInt(h, (u.danqiTicks || 0) + 5);
        h = ck.fnvInt(h, (u.longdanKills || 0) + 11);
        h = ck.fnvInt(h, (u.judiHits || 0) + 13);
        if (u.weapon) h = ck.fnvInt(h, this.cfg.units.WEAPON_ORDER.indexOf(u.weapon) * 7 + this.cfg.units.qualityOrder.indexOf(u.weaponQuality) + 31);
        // 2026-12-26 v3 的单位状态：连击层数、武器计数、狼嚎类加成、独孤九剑计数与冷却、"首次打到过"的敌人
        h = ck.fnvInt(h, (u.focusN || 0) * 17 + (u.focusId || 0) + (u.whits || 0) + 19);
        h = ck.fnvInt(h, (u.buffTicks || 0) * 131 + (u.buffSpd || 0) * 7 + (u.buffAtk || 0));
        h = ck.fnvInt(h, (u.duguFly || 0) * 23 + (u.duguCd || 0) + 29);
        if (u.firstHit) { var fhSum = 0; for (var fhKey in u.firstHit) fhSum += Number(fhKey) + 1; h = ck.fnvInt(h, fhSum); }
      }
    }
    for (i = 0; i < B.bench.length; i++) {
      it = B.bench[i];
      h = ck.fnvInt(h, it ? cardCode(this.cfg, it) : -1);
      h = ck.fnvInt(h, it ? it.level : -1);
    }
    for (i = 0; i < B.enemies.length; i++) {
      e = B.enemies[i];
      h = ck.fnvInt(h, e.id);
      h = ck.fnvInt(h, e.code);
      h = ck.fnvInt(h, e.hp);
      h = ck.fnvInt(h, e.dist);
      h = ck.fnvInt(h, e.stun);
      h = ck.fnvInt(h, e.freeze || 0);
      h = ck.fnvInt(h, e.guard + 1);
      h = ck.fnvInt(h, e.burn);
      h = ck.fnvInt(h, (e.dragonBurn || 0) * 131 + (e.dragonBurnPct || 0));
      h = ck.fnvInt(h, e.slowTicks * 131 + (e.slowPct || 0));
      // 2026-12-26 v3 的敌方状态
      h = ck.fnvInt(h, (e.vuln || 0) * 13 + (e.vulnPct || 0) + 3);
      h = ck.fnvInt(h, e.pctBurn ? e.pctBurn.ticks * 17 + e.pctBurn.dmg + e.pctBurn.srcId : -3);
      h = ck.fnvInt(h, e.moon ? e.moon.ticks * 19 + e.moon.dmg : -5);
      h = ck.fnvInt(h, e.retreat ? e.retreat.left * 7 + e.retreat.ticks : -9);
      // 2026-12-27 敌将技能循环 / 护盾 / 黄天回复 / 兵种字符
      h = ck.fnvInt(h, (e.shield || 0) * 131 + (e.shieldTicks || 0) + 3);
      h = ck.fnvInt(h, (e.skillCd || 0) * 7 + (e.cast ? e.cast.ticks * 13 + e.cast.kind.length : -1) + (e.castFlash || 0) * 3);
      h = ck.fnvInt(h, (e.htTicks || 0) * 5 + (e.htRegenTicks || 0) + (e.revived ? 1 : 0) + (e.summoned ? 2 : 0) + 7);
      h = ck.fnvInt(h, (e.walkTick || 0) * 7 + (e.ox || 0) * 3 + (e.oy || 0) * 5 + (e.type === 'qibing' ? 17 : 0));
      // 2026-12-28 WD-179：魅惑转化 + 跨格状态
      h = ck.fnvInt(h, (e.converted ? 3 : 0) + (e.cross ? e.cross.t * 17 + e.cross.total * 7 + e.cross.joinDist + e.cross.sx + e.cross.sy + e.cross.tx + e.cross.ty : 0));
      if (e.hitBy && e.hitBy.length) { var hbs = 0; for (var hbi = 0; hbi < e.hitBy.length; hbi++) hbs += e.hitBy[hbi] * (hbi + 1); h = ck.fnvInt(h, hbs + 17); }
    }
    for (i = 0; i < (B.fireZones ? B.fireZones.length : 0); i++) {
      var fz = B.fireZones[i];
      h = ck.fnvInt(h, fz.ticks * 131 + fz.age * 17 + fz.dps + fz.d0 + fz.d1 * 3 + fz.srcId);
    }
    for (i = 0; i < (B.spearArrays ? B.spearArrays.length : 0); i++) {
      a = B.spearArrays[i];
      h = ck.fnvInt(h, a.id * 31 + a.dist);
      h = ck.fnvInt(h, a.ticks * 131 + a.cd * 17 + a.stabT);
      h = ck.fnvInt(h, a.level * 7 + (a.count || 0) * 13 + (a.ownerId || 0) * 19);
    }
  }
  var dr;
  for (i = 0; i < this.drops.length; i++) {
    dr = this.drops[i];
    h = ck.fnvInt(h, dr.id * 31 + dr.b);
    h = ck.fnvInt(h, this.cfg.units.WEAPON_ORDER.indexOf(dr.d) + 11);
    h = ck.fnvInt(h, dr.expireTick);
  }
  return h >>> 0;
};

Battle.prototype.getReplay = function () {
  return {
    v: this.cfg.version, seed: this.seed, mapId: this.map.id, minLevel: this.minLevel,
    controllers: this.controllers, loadouts: this.loadout, skills: this.skills, replayMeta: this.replayMeta,
    // 2026-12-29 WD-184：带上后台配置快照，后台启停改写发牌/掉落/boss 池时回放仍能确定性重演
    admin: this.admin,
    // 2026-12-29 WD-185：带上双方阵容快照（名字字池/征兵池随阵容变化，回放必须同源）
    roster: this.roster,
    cmds: this.log.slice(), result: this.result
  };
};

module.exports = { Battle: Battle, REACH: REACH, unitStats: unitStats, calcTalents: calcTalents, unitDef: unitDef, unitTalentTab: unitTalentTab, segLen: segLen, buildSamples: buildSamples, normalizeSkillLoad: normalizeSkillLoad, luoriBonusPct: luoriBonusPct, skillDescFor: skillDescFor, pctOf: pctOf, EXP_KILL: EXP_KILL, EXP_ASSIST: EXP_ASSIST };
