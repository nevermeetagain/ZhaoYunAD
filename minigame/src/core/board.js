'use strict';
// 一方（我方或对手）的全部状态与规则操作。
// 棋盘 8 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的。每一方只能在自己的 5 行里放单位。
// 格子：0 石墙（不能放）、1 荒地（用铲子挖开）、2 空地、3 白格（开局白格，或放下单位后变白）、
//       4 路径格（敌人的行军路：不属于任何一方，不能放、不能挖）、5 斗（同样不能放、不能挖）。
// 名字字按顺序相邻（横着或竖着）会合成一个武将；武将是一张宽牌，
// 两字名横着占 2 格、竖着占 2 格，三字名占 3 格（视频里"马超"横跨两格）。
// 棋盘自己不推进时间，时间由 battle.js 驱动。这里只改数据、发事件，不画任何东西。
var Rng = require('./rng.js').Rng;
var adminMod = require('../admin.js');

var KIND_CODE = { troop: 1, char: 2, hero: 3, farmer: 4 };
var CARD_CODE = { troop: 1, char: 2, shovel: 3 };
var TROOP_CODE = { dao: 1, gong: 2, qiang: 3, chui: 4, mao: 5, qi: 6, nu: 7 };

// 能放单位的格子只有空地和白格；路径格(4)、斗(5) 和石墙、荒地一样拒绝放置。
function openCell(z) { return z === 2 || z === 3; }
// 2026-12-28 审查 F4：Board.clone 用的深拷贝（纯数据，无函数/循环引用；只给敌人列表用，量很小）。
function cloneDeep(v) {
  var o, i, k;
  if (!v || typeof v !== 'object') return v;
  if (Object.prototype.toString.call(v) === '[object Array]') {
    o = [];
    for (i = 0; i < v.length; i++) o.push(cloneDeep(v[i]));
    return o;
  }
  o = {};
  for (k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cloneDeep(v[k]);
  return o;
}

// 2026-12-27 敌方技能状态，2026-12-28 审查 B4 区分混乱/眩晕：
//   封印（seal）：永久不能参与合成或升级，只能拖回征兵栏解除；
//   眩晕（stunTicks）：完全定身，不能攻击、不能合成（可用营地练兵升级解除，或拖回征兵栏）；
//   混乱（chaosTicks）：只是不能攻击，仍然可以正常合成（合成后新单位不带状态），也可以练兵解除；
//   火攻只降低攻速，不阻止合成；升级/合成会清空混乱、眩晕、火攻（封印本来就无法升级）。
function mergeBlocked(u) {
  return !!(u && (u.seal || (u.stunTicks || 0) > 0));
}
function clearDebuffs(u) {
  if (!u) return;
  u.chaosTicks = 0;
  u.stunTicks = 0;
  u.fireTicks = 0;
  u.firePct = 0;
  u.hitPop = 0;
}

// 技能特效落点（毫格）：8 列中点（x=4000）、我方半场中点（y=7500）、对手半场中点（y=2500）。
var COLS_CENTER = 4000, ROWS_CENTER_MY = 7500, ROWS_CENTER_OPP = 2500;

function Board(idx, map, cfg, admin, roster) {
  var n = map.cols * map.rows, i;
  this.idx = idx;
  this.map = map;
  this.cfg = cfg;
  // 2026-12-29 WD-183：后台管理的启用/禁用配置（用于发牌池过滤；不传时全部启用）
  this.admin = admin || null;
  // 2026-12-29 WD-185：这一方的阵容（武将池/上阵兵种，纯规则数据，影响名字字池与征兵池；不传时全量）
  this.roster = roster || null;
  this.gold = cfg.eco.startGold;
  this.summons = 0;
  this.hearts = cfg.eco.hearts;
  this.dead = false;
  this.kills = 0;
  this.dealt = 0;   // 2026-12-28 WD-173：本局累计输出伤害（第30波天劫裁决用）
  this.earned = 0;  // 2026-12-28 WD-173：本局累计获得馒头（裁决用）
  this.wave = 0;
  this.cells = [];
  this.cellUnit = [];
  // 自己这一半：我方是第 5–9 行，对手是第 0–4 行。格子状态照抄地图。
  for (i = 0; i < n; i++) {
    this.cells.push(map.cells[i]);
    this.cellUnit.push(null);
  }
  this.units = [];
  this.nextUnitId = 1;
  this.bench = [];
  for (i = 0; i < cfg.eco.handSize; i++) this.bench.push(null);
  this.enemies = [];
  // 2026-12-24 马超专武「拒敌枪阵」：每方最多一个枪阵实体（只存规则状态，画面只画三杆枪）
  this.spearArrays = [];
  this.nextSpearId = 1;
  this.nextEnemyId = 1;
  this.spawnLeft = 0;
  this.bossLeft = 0;
  this.spawnTick = 0;
  this.waveType = '';     // 2026-12-28 WD-170：本波统一兵种（开波时定下，整波普通敌兵一致）
  this.nextWaveTick = cfg.enemies.WAVES.firstDelayTicks;
  this.bossCount = 0;
  this.rng = null;
  this.aiRng = null;
  this.heroWeapons = {};   // 武将 id → {d, q}
  this.troopWeapons = {};  // 基础兵种 type → {d, q}（2026-12-19 基础兵种可装备武器）
  this.unlocked = {};      // 历史存档字段（2026-12-28 起 19 将全部默认解锁，不再有隐藏武将）
  this.trainLeft = cfg.eco.lianbingCharges;  // 练兵次数
  this.autoPlaced = 0;     // 开局自动布了几个
  // 局外技能（2026-12-29 新版）：主动最多 2 个（各自冷却），被动最多 3 个（整局生效，汇总到 mods）。
  this.activeSkills = [];
  this.passives = [];
  this.mods = { dmgPct: 0, cdPct: 0, summonCut: 0, startGold: 0, farmerPct: 0, rangePct: 0, skillEveryCut: 0, heroDmgPct: 0, killBonus: 0, hitBonus: 0, autoPlace: 0, freeSummons: 0, healPer5: 0,
    shovelLv: 0, farmerLv: 0, goldShovelLv: 0, zhaoxianLv: 0, digGoldLv: 0, enemyCdPct: 0, enemySlowPct: 0, meteorLv: 0, subdueBossLv: 0,
    selfHearts: 0, enemyHearts: 0, promoteLv: 0, cellSpeedLv: 0, cellAtkLv: 0 };
  this.hasteTicks = 0;
  this.hastePct = 0;
  this.buffCells = {};       // 格子 → 'spd' / 'atk'（2026-12-29 新版被动战格）
  this.maxHearts = cfg.eco.maxHearts;
  this.passiveShovelT = 0;
  this.passiveBunT = 0;
  this.meteorCd = 0;
  this.thunderUsed = false; // 2026-12-24 张飞 Lv5 雷蛇：每方每局仅触发一次
  // 2026-12-27 敌方守关将技能带来的本方状态（全部按帧计数，确定性）：
  //   locked       被「锁格」封住的格子：cell -> { ticks, src }（src 是施法敌将 id，击杀它立刻解锁）
  //   rainTicks    被「降雨」降低攻速的剩余帧；rainPct 是降低百分比
  //   famineTicks  被「断粮」期间击杀不掉馒头的剩余帧
  //   htTicks      敌方「黄天」加速的剩余帧；htPct 是敌方小兵移速增幅（%）
  //   waveDead     本波已死亡的小兵快照（供敌将「复活」）；waveRevives 本波已复活次数
  this.locked = {};
  this.rainTicks = 0;
  this.rainPct = 0;
  this.famineTicks = 0;
  this.htTicks = 0;
  this.htPct = 0;
  this.waveDead = [];
  this.waveRevives = 0;
}

// 把 {active:[{id,level}|null..], passive:[...]} 装到这一方。只认配置表里存在的技能。
Board.prototype.initSkills = function (cfg, load) {
  var S = cfg.skills, mods = this.mods, i, k, it, def, lv, cand, self = this, wantSpd, wantAtk, c;
  this.activeSkills = [];
  this.passives = [];
  this.buffCells = {};
  this.maxHearts = this.cfg.eco.maxHearts;
  this.passiveShovelT = 0;
  this.passiveBunT = 0;
  this.meteorCd = 0;
  this.hasteTicks = 0;
  this.hastePct = 0;
  for (k in mods) mods[k] = 0;
  if (!S || !load) return;
  for (i = 0; i < S.SLOTS.active; i++) {
    it = load.active ? load.active[i] : null;
    if (it && S.ACTIVE[it.id]) {
      lv = Math.floor(Number(it.level) || 1);
      if (lv < 1) lv = 1;
      if (lv > S.MAX_LEVEL) lv = S.MAX_LEVEL;   // D4 B 玩家恒 1 级由 meta/game 层保证；引擎保留等级供模拟与测试
      this.activeSkills.push({ id: it.id, level: lv, cd: 0 });
    } else this.activeSkills.push(null);
  }
  for (i = 0; i < S.SLOTS.passive; i++) {
    it = load.passive ? load.passive[i] : null;
    if (it && S.PASSIVE[it.id]) {
      lv = Math.floor(Number(it.level) || 1);
      if (lv < 1) lv = 1;
      if (lv > S.MAX_LEVEL) lv = S.MAX_LEVEL;   // D4 B 玩家恒 1 级由 meta/game 层保证；引擎保留等级供模拟与测试
      def = S.PASSIVE[it.id];
      this.passives.push({ id: it.id, level: lv });
      // 2026-12-29 新版：所有被动统一用 base + step*(等级-1)，不再只乘 per。
      if (def.stat && mods[def.stat] !== undefined) {
        mods[def.stat] += (def.base || 0) + (def.step || 0) * (lv - 1);
      }
      if (def.enemyStat && mods[def.enemyStat] !== undefined) {
        mods[def.enemyStat] += (def.enemyBase || 0) + (def.enemyStep || 0) * (lv - 1);
      }
    }
  }
  if (mods.selfHearts > 0) {
    this.maxHearts = this.cfg.eco.maxHearts + mods.selfHearts;
    this.hearts = Math.min(this.maxHearts, this.hearts + mods.selfHearts);
  }
  // 攻速战格 / 攻击战格：从开局 6 个默认白格中随机挑空格（用本局随机流，保证重放一致）。
  wantSpd = mods.cellSpeedLv > 0;
  wantAtk = mods.cellAtkLv > 0;
  if (wantSpd || wantAtk) {
    cand = [];
    for (i = 0; i < this.cells.length; i++) {
      if (this.mine(i) && this.cells[i] === 3) cand.push(i);
    }
    if (!cand.length) {
      for (i = 0; i < this.cells.length; i++) if (this.mine(i) && this.cells[i] === 2) cand.push(i);
    }
    if (wantSpd && cand.length) {
      c = cand.splice(this.rng ? this.rng.int(cand.length) : 0, 1)[0];
      this.buffCells[c] = 'spd';
    }
    if (wantAtk && cand.length) {
      c = cand.splice(this.rng ? this.rng.int(cand.length) : 0, 1)[0];
      this.buffCells[c] = 'atk';
    }
  }
  this.gold += mods.startGold;
};

// 主动技能：由玩家点击（或电脑按帧自动）释放。成功返回 'ok'，冷却中 'cd'，没这个槽 'none'，没打中/已满 'none'。
Board.prototype.castActive = function (battle, slot) {
  var a = this.activeSkills[slot];
  if (!a) return 'none';
  if (a.cd > 0) return 'cd';
  var S = this.cfg.skills, def = S.ACTIVE[a.id];
  if (!def) return 'none';
  var val = def.base + def.step * (a.level - 1), kind = def.kind;
  var alive = [], i, e, u, cand, pts = [], list, free, c, T = this.troopPool(), k, hd, curCh;
  for (i = 0; i < this.enemies.length; i++) {
    e = this.enemies[i];
    if (e.hp > 0 && !e.gone) alive.push(e);
  }
  if (kind === 'allDamage') {
    if (!alive.length) return 'none';
    for (i = 0; i < alive.length; i++) { pts.push([alive[i].x, alive[i].y]); battle.hit(this, alive[i], val, null); }
  } else if (kind === 'frontDamage') {
    if (!alive.length) return 'none';
    list = alive.slice();
    list.sort(function (x, y) { return y.dist === x.dist ? x.id - y.id : y.dist - x.dist; });
    for (i = 0; i < list.length && i < def.count; i++) { pts.push([list[i].x, list[i].y]); battle.hit(this, list[i], val, null); }
  } else if (kind === 'gold') {
    this.gold += val;
  } else if (kind === 'reinforce') {
    free = this.freeCells();
    c = 0;
    for (i = 0; i < free.length && c < val; i++) {
      this.placeNew(battle, { kind: 'troop', type: T[i % T.length], level: 1 }, free[i]);
      c++;
    }
    if (c === 0) return 'none';
  } else if (kind === 'freeze') {
    if (!alive.length) return 'none';
    for (i = 0; i < alive.length; i++) {
      e = alive[i];
      if (val > e.stun) e.stun = val;
      pts.push([e.x, e.y]);
    }
  } else if (kind === 'haste') {
    this.hasteTicks = def.ticks;
    this.hastePct = val;
  } else if (kind === 'heal') {
    if (this.hearts >= this.maxHearts) return 'none';
    this.hearts = Math.min(this.maxHearts, this.hearts + val);
  } else if (kind === 'hasteOne') {
    // 2026-12-29 新版攻速符：自动给己方等级最高的单位（武将优先于同等级小兵）永久加攻速。
    list = [];
    for (i = 0; i < this.units.length; i++) {
      if (this.units[i].kind === 'troop' || this.units[i].kind === 'hero' || this.units[i].kind === 'farmer') list.push(this.units[i]);
    }
    if (!list.length) return 'none';
    list.sort(function (x, y) {
      if (y.level !== x.level) return y.level - x.level;
      if ((x.kind === 'hero' ? 1 : 0) !== (y.kind === 'hero' ? 1 : 0)) return (y.kind === 'hero' ? 1 : 0) - (x.kind === 'hero' ? 1 : 0);
      return x.id - y.id;
    });
    list[0].skillSpdPct = (list[0].skillSpdPct || 0) + val;
    pts.push([COLS_CENTER, this.idx === 0 ? ROWS_CENTER_MY : ROWS_CENTER_OPP]);
  } else if (kind === 'upgrade') {
    // 神兵符：自动给等级最低且未满级的己方单位升 1 级。
    list = [];
    for (i = 0; i < this.units.length; i++) {
      u = this.units[i];
      if ((u.kind === 'troop' || u.kind === 'hero' || u.kind === 'farmer') && u.level < this.cfg.eco.maxLevel && !u.seal) list.push(u);
    }
    if (!list.length) return 'none';
    list.sort(function (x, y) { return x.level === y.level ? x.id - y.id : x.level - y.level; });
    list[0].level += 1;
    clearDebuffs(list[0]);
    battle.emit({ t: 'train', b: this.idx, c: list[0].cell, level: list[0].level });
    pts.push([COLS_CENTER, this.idx === 0 ? ROWS_CENTER_MY : ROWS_CENTER_OPP]);
  } else if (kind === 'upgradeQi') {
    // 白马兵符（工作默认）：优先升骑兵，没有可升骑兵时升其他小兵。
    list = [];
    for (i = 0; i < this.units.length; i++) {
      u = this.units[i];
      if (u.kind === 'troop' && u.level < this.cfg.eco.maxLevel && !u.seal) list.push(u);
    }
    if (!list.length) return 'none';
    list.sort(function (x, y) {
      if ((x.type === 'qi' ? 1 : 0) !== (y.type === 'qi' ? 1 : 0)) return (y.type === 'qi' ? 1 : 0) - (x.type === 'qi' ? 1 : 0);
      if (x.level !== y.level) return x.level - y.level;
      return x.id - y.id;
    });
    list[0].level += 1;
    clearDebuffs(list[0]);
    battle.emit({ t: 'train', b: this.idx, c: list[0].cell, level: list[0].level });
    pts.push([COLS_CENTER, this.idx === 0 ? ROWS_CENTER_MY : ROWS_CENTER_OPP]);
  } else if (kind === 'rewrite') {
    // 毛笔：随机找一张名字字（场上或征兵栏），改成另一个字并尝试重新拼将。
    cand = [];
    for (i = 0; i < this.bench.length; i++) if (this.bench[i] && this.bench[i].kind === 'char') cand.push({ where: 'bench', h: i });
    for (i = 0; i < this.units.length; i++) if (this.units[i].kind === 'char') cand.push({ where: 'board', u: this.units[i] });
    if (!cand.length) return 'none';
    c = cand[this.rng.int(cand.length)];
    curCh = c.where === 'bench' ? this.bench[c.h].ch : c.u.ch;
    list = this.charPool();
    free = [];
    for (i = 0; i < list.length; i++) {
      hd = this.cfg.units.HEROES[list[i]];
      if (!hd) continue;
      for (k = 0; k < hd.chars.length; k++) {
        if (hd.chars[k] !== curCh && free.indexOf(hd.chars[k]) < 0) free.push(hd.chars[k]);
      }
    }
    if (!free.length) return 'none';
    var newCh = free[this.rng.int(free.length)];
    if (c.where === 'bench') this.bench[c.h].ch = newCh;
    else {
      c.u.ch = newCh;
      this.tryFormHero(battle, c.u.cell);
    }
    pts.push([COLS_CENTER, this.idx === 0 ? ROWS_CENTER_MY : ROWS_CENTER_OPP]);
  } else if (kind === 'train') {
    // 练兵符：随机挑己方 1 个单位，50% 升 1 级、50% 降 1 级（最低 1 级，最高 maxLevel）。
    list = [];
    for (i = 0; i < this.units.length; i++) {
      u = this.units[i];
      if ((u.kind === 'troop' || u.kind === 'hero' || u.kind === 'farmer') && !u.seal && (u.level > 1 || u.level < this.cfg.eco.maxLevel)) list.push(u);
    }
    if (!list.length) return 'none';
    u = list[this.rng.int(list.length)];
    if (this.rng.int(100) < 50) {
      if (u.level < this.cfg.eco.maxLevel) { u.level += 1; clearDebuffs(u); }
      else if (u.level > 1) u.level -= 1;
    } else {
      if (u.level > 1) u.level -= 1;
      else if (u.level < this.cfg.eco.maxLevel) { u.level += 1; clearDebuffs(u); }
    }
    battle.emit({ t: 'train', b: this.idx, c: u.cell, level: u.level });
    pts.push([COLS_CENTER, this.idx === 0 ? ROWS_CENTER_MY : ROWS_CENTER_OPP]);
  } else if (kind === 'luckyHeal') {
    // 包子：55% 回 1 条命，45% 扣 1 条命；可能把自己扣到 0。
    if (this.rng.int(100) < 55) this.hearts = Math.min(this.maxHearts, this.hearts + val);
    else this.hearts = Math.max(0, this.hearts - val);
  } else if (kind === 'slowAll') {
    if (!alive.length) return 'none';
    for (i = 0; i < alive.length; i++) {
      e = alive[i];
      e.slowTicks = Math.max(e.slowTicks || 0, def.ticks || 100);
      e.slowPct = Math.max(e.slowPct || 0, val);
      pts.push([e.x, e.y]);
    }
  } else if (kind === 'recycle') {
    // 垃圾桶：回收等级最低的己方小兵换馒头。
    list = [];
    for (i = 0; i < this.units.length; i++) if (this.units[i].kind === 'troop') list.push(this.units[i]);
    if (!list.length) return 'none';
    list.sort(function (x, y) { return x.level === y.level ? x.id - y.id : x.level - y.level; });
    this.gold += val;
    this.removeUnit(list[0]);
    pts.push([COLS_CENTER, this.idx === 0 ? ROWS_CENTER_MY : ROWS_CENTER_OPP]);
  } else if (kind === 'trap') {
    if (!alive.length) return 'none';
    list = alive.slice();
    list.sort(function (x, y) { return y.dist === x.dist ? x.id - y.id : y.dist - x.dist; });
    c = 0;
    for (i = 0; i < list.length && i < def.count; i++) {
      e = list[i];
      if (val > e.stun) e.stun = val;
      pts.push([e.x, e.y]);
      c++;
    }
    if (!c) return 'none';
  } else if (kind === 'knock') {
    if (!alive.length) return 'none';
    c = 0;
    for (i = 0; i < alive.length; i++) {
      e = alive[i];
      if (e.guard > 0) continue;
      e.dist = Math.max(0, e.dist - val);
      e.guard = this.cfg.enemies.WAVES.knockGuardTicks;
      battle.placeEnemy(this, e);
      pts.push([e.x, e.y]);
      c++;
    }
    if (!c) return 'none';
  } else return 'none';
  a.cd = def.cd;
  battle.emit({
    t: 'activeSkill', b: this.idx, slot: slot, id: a.id, name: def.name, k: kind,
    x: COLS_CENTER, y: this.idx === 0 ? ROWS_CENTER_MY : ROWS_CENTER_OPP, pts: pts
  });
  return 'ok';
};

// 攻速加成（擂鼓助威）在计算出手间隔时生效；敌将「降雨」在最后按乘法拉长攻击间隔。
Board.prototype.cdFor = function (st) {
  var cd = st.cd;
  if (this.hasteTicks > 0 && this.hastePct > 0) cd = Math.max(1, Math.floor(cd * 100 / (100 + this.hastePct)));
  if (this.rainTicks > 0 && this.rainPct > 0) cd = Math.max(1, Math.ceil(cd * 100 / (100 - this.rainPct)));
  return cd;
};

Board.prototype.mine = function (c) {
  var cols = this.map.cols, half = Math.floor(this.map.rows / 2), row = Math.floor(c / cols), z;
  if (c < 0 || c >= this.cells.length) return false;
  z = this.cells[c];
  // 路径格(4) 和斗(5) 不属于任何一方：不能放、不能挖、不能挪上去（对齐原版 8×10 内嵌路径）。
  if (z === 4 || z === 5) return false;
  return this.idx === 0 ? row >= half : row < half;
};

// 一个单位占的格子：普通单位 1 格，武将横着占 ext 格（竖着就是每格 +cols）。
// dir：0 = 横排，1 = 竖排；ext：占几格。
function unitCells(u, cols) {
  var out = [], i, cell;
  for (i = 0; i < (u.ext || 1); i++) {
    cell = u.dir === 1 ? u.cell + i * cols : u.cell + i;
    out.push(cell);
  }
  return out;
}

// 武将横排时不能从最右边折到下一行；竖排时不能越过棋盘底部。
Board.prototype.fits = function (c, ext, dir) {
  var cols = this.map.cols, row = Math.floor(c / cols);
  if (c < 0 || c >= this.cells.length) return false;
  if (dir === 1) return row + ext <= this.map.rows;
  return c % cols + ext <= cols;
};

// 单位落到格子上之后，脚下的格子变成白格，并一直保持白色（原版视频里的表现）。
Board.prototype.whiten = function (cells) {
  var i, x;
  for (i = 0; i < cells.length; i++) {
    x = cells[i];
    if (this.cells[x] === 2) this.cells[x] = 3;
  }
};

// 2026-12-27 敌方「锁格」：被锁住的空格在剩余帧内不能放兵、不能挪入（仍可被铲子之外的操作忽略）。
Board.prototype.isLocked = function (c) {
  var L = this.locked && this.locked[c];
  return !!(L && L.ticks > 0);
};

Board.prototype.buildable = function (c) {
  return this.mine(c) && openCell(this.cells[c]) && !this.isLocked(c);
};

Board.prototype.summonCost = function () {
  // 2026-12-21 v0.6.10：阵法改为"开局前 N 次征兵免费"（N=技能等级），不破坏开局空营空盘。
  // 前 N 次费用为 0；之后的费用仍按 10 + 2×已征兵次数 递增，可再被"节俭"减免（最低 4）。
  if (this.mods && this.summons < this.mods.freeSummons) return 0;
  var cut = this.mods ? this.mods.summonCut : 0;
  return Math.max(4, this.cfg.eco.summonBaseCost + this.cfg.eco.summonStepCost * this.summons - cut);
};

Board.prototype.openedCount = function () {
  var k = 0, i;
  for (i = 0; i < this.cells.length; i++) if (this.mine(i) && openCell(this.cells[i])) k++;
  return k;
};

Board.prototype.freeCells = function () {
  var out = [], i;
  for (i = 0; i < this.cells.length; i++) if (this.buildable(i) && !this.cellUnit[i]) out.push(i);
  return out;
};

Board.prototype.wasteCells = function () {
  var out = [], i;
  for (i = 0; i < this.cells.length; i++) if (this.mine(i) && this.cells[i] === 1) out.push(i);
  return out;
};

// 给单位和卡各编一个整数号，只用于计算校验和。
function unitCode(cfg, u) {
  if (u.kind === 'troop') return 10 + TROOP_CODE[u.type];
  if (u.kind === 'farmer') return 20;
  if (u.kind === 'char') return 30 + cfg.units.CHARS.indexOf(u.ch);
  return 100 + cfg.units.HERO_ORDER.indexOf(u.hero);
}
function cardCode(cfg, it) {
  if (it.kind === 'char') return 30 + cfg.units.CHARS.indexOf(it.ch);
  if (it.kind === 'shovel') return CARD_CODE.shovel;
  return 10 + TROOP_CODE[it.type];
}

// 2026-12-29 新版战格：小兵落到攻速/攻击战格上时记下战格类型；之后每参与击杀 1 个敌人叠 1 层。
// 工作默认：加成只算站在战格上的这段时间；离开战格就清空（重新站回来从 0 层开始）。
Board.prototype.applyCellBuff = function (u) {
  var t;
  if (!u || u.kind !== 'troop') return;
  t = this.buffCells && this.buffCells[u.cell] ? this.buffCells[u.cell] : '';
  if (t) {
    if (u.cellBuff !== t) { u.cellBuff = t; u.cellBuffStacks = 0; }
  } else if (u.cellBuff) {
    u.cellBuff = '';
    u.cellBuffStacks = 0;
  }
};

Board.prototype.addUnit = function (u) {
  var cells, i, cols = this.map.cols;
  u.id = this.nextUnitId++;
  u.code = unitCode(this.cfg, u);
  u.cd = 0;
  u.ext = u.ext || 1;
  u.dir = u.dir || 0;
  if (u.kind === 'farmer') u.timer = 0;
  // 2026-12-26 v3：技能计数对所有能出手的单位都从 0 起。以前只给武将初始化 hits，小兵装了带技能的武器后
  // hits 是 undefined，加一次就变成 NaN，武器技能永远触发不了（旧版的隐藏问题，这次一并修掉）。
  if (u.kind === 'hero' || u.kind === 'troop') { u.hits = 0; u.whits = 0; }
  if (u.kind === 'hero') { u.exp = 0; u.danqiTicks = 0; u.longdanKills = 0; u.judiHits = 0; }
  // 2026-12-27 敌方技能施加在小兵身上的状态（新单位/升级后的新单位一律清空）：
  //   seal 永久封印（只能拖回征兵栏解除）；chaosTicks 混乱；stunTicks 眩晕；fireTicks 火攻（攻速 -30%）
  u.seal = false;
  u.chaosTicks = 0;
  u.stunTicks = 0;
  u.fireTicks = 0;
  u.firePct = 0;
  u.hitPop = 0;   // 2026-12-28 WD-175：被技能命中的短暂弹跳/白闪倒计时（只影响画面，逐帧衰减）
  this.units.push(u);
  cells = unitCells(u, cols);
  for (i = 0; i < cells.length; i++) this.cellUnit[cells[i]] = u;
  this.whiten(cells);
  this.applyCellBuff(u);
  return u;
};

Board.prototype.removeUnit = function (u) {
  var i = this.units.indexOf(u), cells, k;
  if (i >= 0) this.units.splice(i, 1);
  cells = unitCells(u, this.map.cols);
  for (k = 0; k < cells.length; k++) if (this.cellUnit[cells[k]] === u) this.cellUnit[cells[k]] = null;
};

// 2026-12-28 WD-175 降级变形：把一个小兵原地变成另一个兵种并改等级。
//   code 同步重算（校验和/回放用）；混乱/眩晕/火攻像升级一样清空，并给 8 帧受击弹跳。
Board.prototype.morphTroop = function (u, newType, newLevel) {
  if (!u || u.kind !== 'troop' || !this.cfg.units.TROOPS[newType]) return false;
  u.type = newType;
  u.level = newLevel;
  u.code = 10 + TROOP_CODE[newType];
  u.chaosTicks = 0; u.stunTicks = 0; u.fireTicks = 0; u.firePct = 0;
  u.hitPop = 8;
  return true;
};

Board.prototype.hasHero = function (id) {
  for (var i = 0; i < this.units.length; i++) if (this.units[i].kind === 'hero' && this.units[i].hero === id) return true;
  return false;
};

// 这一方可以抽到哪些名字字。2026-12-29 WD-185：名字字池 = 玩家武将池（阵容面板配置，12..15 名）；
// 没传 roster 时回落全部武将（旧对局/测试结果不变）；后台禁用优先于池，且至少保留 1 名，避免无法发牌。
Board.prototype.charPool = function () {
  var base = this.roster && this.roster.heroes && this.roster.heroes.length ? this.roster.heroes : this.cfg.units.HERO_ORDER;
  return this.admin ? adminMod.filterOrder(base, this.admin.heroes) : base.slice();
};

// 征兵/增援的兵种池。2026-12-29 WD-185：兵种池 = 玩家上阵的 4 种兵（阵容面板配置）；
// 没传 roster 时回落全部兵种（旧对局/测试结果不变）；后台禁用优先于池。
Board.prototype.troopPool = function () {
  var base = this.roster && this.roster.troops && this.roster.troops.length ? this.roster.troops : this.cfg.units.TROOP_ORDER;
  return this.admin ? adminMod.filterOrder(base, this.admin.troops) : base.slice();
};
Board.prototype.rollTroopCard = function () {
  var pool = this.troopPool(), card = { kind: 'troop', type: pool[this.rng.int(pool.length)], level: 1 };
  // 2026-12-29 新版升职令：征兵营小兵 15% 直接 2 级、5% 直接 3 级（每升 1 级 +5%/+3%）。
  if (this.mods && this.mods.promoteLv > 0) {
    var lv = this.mods.promoteLv, p2 = 15 + 5 * (lv - 1), p3 = 5 + 3 * (lv - 1), r = this.rng.int(100);
    if (r < p3) card.level = 3;
    else if (r < p3 + p2) card.level = 2;
  }
  return card;
};

// 场上和征兵栏里"落单的"名字字：找不到搭档的是哪几个（每个字一张）。
Board.prototype.looseSingles = function () {
  var ids = this.charPool(), counts = {}, paired = {}, out = [], i, id, h, cs, k, left, it;
  for (i = 0; i < this.units.length; i++) if (this.units[i].kind === 'char') counts[this.units[i].ch] = (counts[this.units[i].ch] || 0) + 1;
  for (i = 0; i < this.bench.length; i++) {
    it = this.bench[i];
    if (it && it.kind === 'char') counts[it.ch] = (counts[it.ch] || 0) + 1;
  }
  // 只有两字武将参与"落单"配对（三字武将先不偏向，避免干扰判断）
  for (i = 0; i < ids.length; i++) {
    h = this.cfg.units.HEROES[ids[i]];
    cs = h.chars;
    if (cs.length !== 2 || this.hasHero(ids[i])) continue;
    var m = Math.min(counts[cs[0]] || 0, counts[cs[1]] || 0);
    paired[cs[0]] = (paired[cs[0]] || 0) + m;
    paired[cs[1]] = (paired[cs[1]] || 0) + m;
  }
  for (var ch in counts) {
    left = counts[ch] - (paired[ch] || 0);
    for (i = 0; i < left; i++) out.push(ch);
  }
  return out;
};

// 抽一张名字字：一定概率直接抽"场上落单的字"的搭档，否则在可抽的字里等概率。
Board.prototype.rollCharCard = function () {
  var pool = this.charPool(), chars = [], i, j, id, h, cs, k, s, singles, mates = [], x;
  for (i = 0; i < pool.length; i++) {
    h = this.cfg.units.HEROES[pool[i]];
    for (k = 0; k < h.chars.length; k++) if (chars.indexOf(h.chars[k]) < 0) chars.push(h.chars[k]);
  }
  if (this.rng.int(100) < this.cfg.eco.partnerBiasPct) {
    singles = this.looseSingles();
    if (singles.length) {
      s = singles[this.rng.int(singles.length)];
      for (i = 0; i < pool.length; i++) {
        id = pool[i];
        h = this.cfg.units.HEROES[id];
        if (h.chars.length === 2 && !this.hasHero(id)) {
          if (h.chars[0] === s && mates.indexOf(h.chars[1]) < 0) mates.push(h.chars[1]);
          if (h.chars[1] === s && mates.indexOf(h.chars[0]) < 0) mates.push(h.chars[0]);
        }
      }
      if (mates.length) return { kind: 'char', ch: mates[this.rng.int(mates.length)], level: 1 };
    }
  }
  return { kind: 'char', ch: chars[this.rng.int(chars.length)], level: 1 };
};

Board.prototype.rollCard = function () {
  var w = this.cfg.eco.rollWeights, wChar = w.char, total, r;
  // 2026-12-29 新版招贤榜：名字字权重翻倍（每级再增加 1 倍）。
  if (this.mods && this.mods.zhaoxianLv > 0) wChar = Math.floor(w.char * (1 + this.mods.zhaoxianLv));
  total = w.troop + wChar + w.shovel;
  r = this.rng.int(total);
  if (r < w.troop) return this.rollTroopCard();
  if (r < w.troop + wChar) return this.rollCharCard();
  return { kind: 'shovel', level: 1 };
};

// 征兵：花馒头，把空着的格子补满新卡（已经有卡的位置不动）。
// 2026-12-21：征兵栏 5/5 全满时不再扣钱、不计数（原版满栏花冤枉钱的缺陷已修）。
Board.prototype.doSummon = function (battle) {
  var cost = this.summonCost(), i, filled = 0, slots = [];
  for (i = 0; i < this.bench.length; i++) if (!this.bench[i]) filled++;
  if (filled === 0) return 'full';
  if (this.gold < cost) return 'gold';
  this.gold -= cost;
  this.summons++;
  for (i = 0; i < this.bench.length; i++) {
    // 2026-12-27：记下这次新补的格子（升序），界面按这个顺序让文字逐个出现（总时长 ≤0.5 秒）
    if (!this.bench[i]) { this.bench[i] = this.rollCard(); slots.push(i); filled++; }
  }
  battle.emit({ t: 'summon', b: this.idx, cost: cost, n: filled - 1, slots: slots });
  return 'ok';
};

// 开局：按原版 frame-63/64 是"空营空盘"——征兵栏空白、白格上无兵，玩家自己征兵布阵。
// 2026-12-21 v0.6.10：阵法不再是开局发卡（会破坏空营），改为前 N 次征兵免费（见 summonCost）。
Board.prototype.dealStart = function (battle) {
  var eco = this.cfg.eco, i;
  var give = Math.min(eco.handSize, Math.max(0, eco.benchStart));
  for (i = 0; i < give; i++) this.bench[i] = this.rollCard();
};

// ---------- 预判（只读）----------
Board.prototype.clone = function () {
  var b = new Board(this.idx, this.map, this.cfg, this.admin, this.roster), i, u, c, k, fc;
  b.gold = this.gold;
  b.summons = this.summons;
  b.hearts = this.hearts;
  b.maxHearts = this.maxHearts;
  b.buffCells = {};
  for (k in this.buffCells) b.buffCells[k] = this.buffCells[k];
  b.passiveShovelT = this.passiveShovelT || 0;
  b.passiveBunT = this.passiveBunT || 0;
  b.meteorCd = this.meteorCd || 0;
  b.dead = this.dead;
  b.kills = this.kills;
  b.dealt = this.dealt || 0;
  b.earned = this.earned || 0;
  b.wave = this.wave;
  b.spawnLeft = this.spawnLeft;
  b.bossLeft = this.bossLeft;
  b.spawnTick = this.spawnTick;
  b.waveType = this.waveType;
  b.nextWaveTick = this.nextWaveTick;
  b.bossCount = this.bossCount;
  b.trainLeft = this.trainLeft;
  b.autoPlaced = this.autoPlaced || 0;
  b.activeSkills = [];
  for (i = 0; i < this.activeSkills.length; i++) {
    u = this.activeSkills[i];
    b.activeSkills.push(u ? { id: u.id, level: u.level, cd: u.cd } : null);
  }
  b.passives = [];
  for (i = 0; i < this.passives.length; i++) b.passives.push({ id: this.passives[i].id, level: this.passives[i].level });
  b.mods = {};
  for (k in this.mods) b.mods[k] = this.mods[k];
  b.hasteTicks = this.hasteTicks;
  b.hastePct = this.hastePct;
  b.thunderUsed = this.thunderUsed;
  b.rainTicks = this.rainTicks;
  b.rainPct = this.rainPct;
  b.famineTicks = this.famineTicks;
  b.htTicks = this.htTicks;
  b.htPct = this.htPct;
  b.locked = {};
  for (k in this.locked) if (this.locked[k]) b.locked[k] = { ticks: this.locked[k].ticks, src: this.locked[k].src };
  for (i = 0; i < this.cells.length; i++) b.cells[i] = this.cells[i];
  b.nextUnitId = this.nextUnitId;
  b.units = [];
  for (i = 0; i < this.units.length; i++) {
    c = {};
    u = this.units[i];
    for (k in u) c[k] = u[k];
    b.units.push(c);
    fc = unitCells(c, this.map.cols);
    for (k = 0; k < fc.length; k++) b.cellUnit[fc[k]] = c;
  }
  b.bench = [];
  for (i = 0; i < this.bench.length; i++) {
    c = null;
    if (this.bench[i]) { c = {}; for (k in this.bench[i]) c[k] = this.bench[i][k]; }
    b.bench.push(c);
  }
  // 2026-12-28 审查 F4：clone 不能再共享 enemies 引用（AI 推演会污染真实局）；逐个深拷贝。
  b.enemies = [];
  for (i = 0; i < this.enemies.length; i++) b.enemies.push(cloneDeep(this.enemies[i]));
  b.spearArrays = [];
  b.nextSpearId = this.nextSpearId;
  for (i = 0; i < (this.spearArrays ? this.spearArrays.length : 0); i++) {
    c = {};
    u = this.spearArrays[i];
    for (k in u) c[k] = u[k];
    b.spearArrays.push(c);
  }
  b.rng = new Rng(this.rng.s);
  b.unlocked = {};
  for (k in this.unlocked) b.unlocked[k] = this.unlocked[k];
  b.heroWeapons = {};
  for (k in this.heroWeapons) b.heroWeapons[k] = this.heroWeapons[k];
  b.troopWeapons = {};
  for (k in this.troopWeapons) b.troopWeapons[k] = this.troopWeapons[k];
  return b;
};

// 同一种兵、同等级、没满级、且双方都没有被封印/混乱/眩晕才能叠。
function stackable(a, b, maxLv) {
  return a.kind === 'troop' && b.kind === 'troop' && a.type === b.type && a.level === b.level && b.level < maxLv &&
    !mergeBlocked(a) && !mergeBlocked(b);
}
function toCard(u) {
  var card = { kind: u.kind, level: u.level };
  if (u.kind === 'troop') card.type = u.type;
  if (u.kind === 'char') { card.kind = 'char'; card.ch = u.ch; }
  if (u.kind === 'hero') { card.kind = 'hero'; card.hero = u.hero; }
  return card;
}

// 2026-12-23 用户反馈：征兵栏（兵营）里两张相同等级、相同兵种的卡也能直接合成更高一级；
// 不必先放到棋盘上。只处理兵种卡，且目标等级未到 eco.maxLevel。
Board.prototype.mergeBench = function (battle, h1, h2) {
  var a = this.bench[h1], b = this.bench[h2], maxLv = this.cfg.eco.maxLevel;
  if (!a || !b || h1 === h2) return 'none';
  if (!stackable(a, b, maxLv)) return 'no';
  b.level += 1;
  this.bench[h1] = null;
  battle.emit({ t: 'benchMerge', b: this.idx, h: h2, level: b.level, kind: b.kind });
  return 'ok';
};

// 2026-12-27 用户要求：征兵栏里的牌可以自由移动位置（例：第 5 格移到第 1 格）。
// 规则（工作默认 WD-146，走命令队列可重放）：
//   · 目标为空 → 直接移过去；
//   · 目标被占、且是同兵种同等级未满级的两张兵种牌 → 仍按原规则合成（合成优先，保持旧手感）；
//   · 目标被占的其他情况（不同文字 / 不同兵种 / 等级不同 / 铲子等）→ 两张牌交换位置。
Board.prototype.doBenchMove = function (battle, h1, h2) {
  var n = this.bench.length, a, b, maxLv = this.cfg.eco.maxLevel, r;
  if (h1 === h2) return 'none';
  if (typeof h1 !== 'number' || typeof h2 !== 'number') return 'none';
  if (h1 < 0 || h2 < 0 || h1 >= n || h2 >= n) return 'none';
  if (Math.floor(h1) !== h1 || Math.floor(h2) !== h2) return 'none';
  a = this.bench[h1];
  if (!a) return 'none';
  b = this.bench[h2];
  if (!b) {
    this.bench[h2] = a;
    this.bench[h1] = null;
    battle.emit({ t: 'benchMove', b: this.idx, from: h1, to: h2, swap: false });
    return 'ok';
  }
  if (stackable(a, b, maxLv)) {
    r = this.mergeBench(battle, h1, h2);
    if (r === 'ok') return 'ok';
  }
  this.bench[h2] = a;
  this.bench[h1] = b;
  battle.emit({ t: 'benchMove', b: this.idx, from: h1, to: h2, swap: true });
  return 'ok';
};

// 把征兵栏第 h 格的卡放到格子 c 上。
Board.prototype.doPlace = function (battle, h, c) {
  var it = this.bench[h], r, cur;
  if (!it) return 'none';
  if (!this.mine(c)) return 'cell';
  if (this.isLocked(c)) return 'cell';
  if (it.kind === 'shovel') {
    r = this.dig(battle, c);
    if (r === 'ok') this.bench[h] = null;
    return r;
  }
  cur = this.cellUnit[c];
  if (cur && cur.kind === 'hero') {
    // 武将格：名字字走换字/同字吃字；兵种卡只和武将“那一个字”的格子互换（武将拆成剩余散字，不是整张武将搬走）
    if (it.kind === 'char') {
      this.bench[h] = null;
      return this.replaceHeroChar(battle, cur, c, it.ch, 'bench', h);
    }
    if (it.kind === 'troop') return this.swapHeroCharWithBenchCard(battle, cur, c, it, h);
    return 'cell';
  }
  if (cur && !this.canStack(it, cur, c)) return this.swapWithBench(battle, h, c);
  r = this.putDown(battle, it, c);
  if (r === 'ok') this.bench[h] = null;
  return r;
};

// 名字字放到武将格上（原版实测 + 用户 2026-12-22 口述）：
// 1. 同字吃字：拖进来的字是武将名字里的姓或名（newCh 在 def.chars 里，不管落在哪一格）：
//    - 未满级（L < 品质上限：金 5 / 紫 3）→ 武将升 1 级，拖进来的字被消耗；
//    - 已满级（L >= 品质上限，含毛笔/神兵符突破到上限以上的既有武将）→ 武将等级不变、绝不降级，
//      拖进来的"替换文字"升成与武将同级，回征兵栏原格 / 留在拖出前的位置。
// 2. 异字换字：拖进来的字不在名字里，才拆回原来的字重新拼名。
//    旧武将拆回它原来的字（等级 = 武将等级，不超过普通上限），被换下来的字回征兵栏/原位，
//    新字放到目标格，再把拆出来的这几格逐格试一次拼名字——拼成了（黄+盖）就是新武将，拼不成（黄+马）就是两个散字。
//    新武将的等级由 tryFormHero 按品质封顶：金 5 级、紫 3 级（所以 5 级黄忠换出来的黄盖是 3 级）。
Board.prototype.replaceHeroChar = function (battle, u, c, newCh, src, h) {
  var cols = this.map.cols, def = this.cfg.units.HEROES[u.hero], cells = unitCells(u, cols);
  var k, idx = -1, lv = Math.min(u.level, this.cfg.eco.maxLevel), oldCh, cap;
  for (k = 0; k < cells.length; k++) if (cells[k] === c) idx = k;
  if (idx < 0) return 'cell';
  oldCh = def.chars[idx];
  // 同字吃字快路径：不拆武将、不调 tryFormHero，避免品质封顶把已有武将压级
  if (def.chars.indexOf(newCh) >= 0) {
    cap = this.cfg.units.heroMaxLevel[def.quality] || this.cfg.eco.maxLevel;
    if (u.level < cap) {
      u.level += 1;
      clearDebuffs(u);
      battle.emit({ t: 'levelup', b: this.idx, c: u.cell, hero: u.hero, level: u.level });
      return 'ok';
    }
    // 满级：武将保持原等级，把拖进来的替换文字升到同级退还
    if (src === 'bench') this.bench[h] = { kind: 'char', ch: newCh, level: lv };
    else this.addUnit({ kind: 'char', ch: newCh, cell: h, level: lv });
    battle.emit({ t: 'swap', b: this.idx, f: c, h: src === 'bench' ? h : -1, feed: 'max' });
    return 'ok';
  }
  this.removeUnit(u);
  for (k = 0; k < cells.length; k++) {
    if (k === idx) continue;
    this.addUnit({ kind: 'char', ch: def.chars[k], cell: cells[k], level: lv });
  }
  if (src === 'bench') this.bench[h] = { kind: 'char', ch: oldCh, level: lv };
  else this.addUnit({ kind: 'char', ch: oldCh, cell: h, level: lv });
  this.addUnit({ kind: 'char', ch: newCh, cell: c, level: lv });
  battle.emit({ t: 'swap', b: this.idx, f: c, h: src === 'bench' ? h : -1 });
  for (k = 0; k < cells.length; k++) {
    if (this.cellUnit[cells[k]] && this.cellUnit[cells[k]].kind === 'char') this.tryFormHero(battle, cells[k]);
  }
  if (src !== 'bench' && this.cellUnit[h] && this.cellUnit[h].kind === 'char') this.tryFormHero(battle, h);
  return 'ok';
};

// 2026-12-22 用户实测：拖兵种卡（如骑兵「骑」）到武将某一格，只把武将的那一个字和这张兵种卡换位置：
// 武将拆开、其余字留在原格变成散字；被换下来的那个字回到兵种卡原来的征兵栏位置。
Board.prototype.swapHeroCharWithBenchCard = function (battle, u, c, card, h) {
  var cols = this.map.cols, def = this.cfg.units.HEROES[u.hero], cells = unitCells(u, cols);
  var k, idx = -1, lv = Math.min(u.level, this.cfg.eco.maxLevel), oldCh;
  for (k = 0; k < cells.length; k++) if (cells[k] === c) idx = k;
  if (idx < 0) return 'cell';
  oldCh = def.chars[idx];
  this.removeUnit(u);
  for (k = 0; k < cells.length; k++) {
    if (k !== idx) this.addUnit({ kind: 'char', ch: def.chars[k], cell: cells[k], level: lv });
  }
  this.bench[h] = { kind: 'char', ch: oldCh, level: lv };
  this.placeNew(battle, card, c);
  for (k = 0; k < cells.length; k++) {
    if (k !== idx && this.cellUnit[cells[k]] && this.cellUnit[cells[k]].kind === 'char') this.tryFormHero(battle, cells[k]);
  }
  battle.emit({ t: 'swap', b: this.idx, f: c, h: h });
  return 'ok';
};

// 2026-12-22 用户实测：场上拖兵种单位到武将某一格，只把该字格与兵种单位互换；
// 武将拆成其余散字留在原格，旧字落到兵种单位原来的格子。
Board.prototype.swapHeroCharWithBoardUnit = function (battle, u, c, moving, f) {
  var cols = this.map.cols, def = this.cfg.units.HEROES[u.hero], cells = unitCells(u, cols);
  var k, idx = -1, lv = Math.min(u.level, this.cfg.eco.maxLevel), oldCh;
  for (k = 0; k < cells.length; k++) if (cells[k] === c) idx = k;
  if (idx < 0) return 'cell';
  oldCh = def.chars[idx];
  this.removeUnit(u);
  for (k = 0; k < cells.length; k++) {
    if (k !== idx) this.addUnit({ kind: 'char', ch: def.chars[k], cell: cells[k], level: lv });
  }
  this.cellUnit[f] = null;
  this.cellUnit[c] = moving;
  moving.cell = c;
  this.addUnit({ kind: 'char', ch: oldCh, cell: f, level: lv });
  this.whiten([c]);
  for (k = 0; k < cells.length; k++) {
    if (k !== idx && this.cellUnit[cells[k]] && this.cellUnit[cells[k]].kind === 'char') this.tryFormHero(battle, cells[k]);
  }
  if (this.cellUnit[f] && this.cellUnit[f].kind === 'char') this.tryFormHero(battle, f);
  battle.emit({ t: 'move', b: this.idx, f: f, c: c, swap: true });
  return 'ok';
};

Board.prototype.canStack = function (card, cur, c) {
  return stackable(card, cur, this.cfg.eco.maxLevel);
};

Board.prototype.swapWithBench = function (battle, h, c) {
  var card = this.bench[h], u = this.cellUnit[c];
  this.bench[h] = toCard(u);
  this.removeUnit(u);
  this.placeNew(battle, card, c);
  battle.emit({ t: 'swap', b: this.idx, f: c, h: h });
  return 'ok';
};

Board.prototype.dig = function (battle, c) {
  if (!this.mine(c) || this.cells[c] !== 1) return 'cell';
  this.cells[c] = 2;
  // 2026-12-29 新版被动：金铲铲每挖 1 格额外 +2*lv 馒头；摸金校尉每次铲地额外 1~10 + 2*(lv-1) 馒头。
  var bonus = 0, lv;
  if (this.mods && this.mods.goldShovelLv > 0) bonus += 2 * this.mods.goldShovelLv;
  if (this.mods && this.mods.digGoldLv > 0) {
    lv = this.mods.digGoldLv;
    bonus += this.rng.int(10) + 1 + 2 * (lv - 1);
  }
  if (bonus > 0) {
    this.gold += bonus;
    battle.emit({ t: 'bun', b: this.idx, c: c, n: bonus, passive: true });
  }
  battle.emit({ t: 'shovel', b: this.idx, c: c });
  return 'ok';
};

// 看广告得的铲子（2026-12-21 用户第 9 条）：n 把铲子先填征兵栏空位；
// 栏里装不下的，用本方 rng 从己方荒地里随机挑一格直接挖开。整条链路只用 this.rng，
// 同一 seed 重放结果完全一致（不依赖时间或系统随机源）。返回实际处理的把数。
Board.prototype.grantAdShovels = function (battle, n) {
  return this.grantShovels(battle, n, true);
};

// 2026-12-29 新版洛阳铲：每 60 秒自动给 1 把铲子；和广告铲子共用发放逻辑（广告来源会单独发动画事件）。
Board.prototype.grantShovels = function (battle, n, fromAd) {
  var i, c, waste, done = 0;
  for (i = 0; i < this.bench.length && done < n; i++) {
    if (!this.bench[i]) { this.bench[i] = { kind: 'shovel', level: 1 }; done++; }
  }
  while (done < n) {
    waste = this.wasteCells();
    if (!waste.length) break;
    c = waste[this.rng.int(waste.length)];
    this.dig(battle, c);
    done++;
  }
  if (fromAd) battle.emit({ t: 'adShovel', b: this.idx, n: done });
  return done;
};

Board.prototype.mergeInto = function (battle, u, c) {
  var keep = this.cellUnit[c];
  this.removeUnit(u);
  keep.level += 1;
  clearDebuffs(keep);
  battle.emit({ t: 'merge', b: this.idx, c: c, level: keep.level, kind: keep.kind });
};

// 一张卡落到格子 c 上：空地就放；同类同级就合；别的交给 doPlace 去交换。
Board.prototype.putDown = function (battle, card, c) {
  var maxLv = this.cfg.eco.maxLevel, cur = this.cellUnit[c];
  if (cur) {
    if (stackable(card, cur, maxLv)) {
      cur.level += 1;
      clearDebuffs(cur);
      battle.emit({ t: 'merge', b: this.idx, c: c, level: cur.level, kind: cur.kind });
      return 'ok';
    }
    return 'cell';
  }
  if (!openCell(this.cells[c])) return 'cell';
  return this.placeNew(battle, card, c);
};

Board.prototype.placeNew = function (battle, card, c) {
  var tw = card.kind === 'troop' ? this.troopWeapons[card.type] : null;
  var u = this.addUnit({ kind: card.kind, cell: c, level: card.level,
    type: card.kind === 'troop' ? card.type : undefined,
    weapon: tw ? tw.d : undefined, weaponQuality: tw ? tw.q : 'white',
    ch: card.kind === 'char' ? card.ch : undefined,
    hero: card.kind === 'hero' ? card.hero : undefined });
  battle.emit({ t: 'place', b: this.idx, c: c, kind: card.kind });
  if (card.kind === 'char') this.tryFormHero(battle, c);
  return 'ok';
};

// 2026-12-26 用户裁决：武将不再整张宽牌搬动。从武将任意一格拖出时，先把武将拆成单个名字字，
// 只把被拖的那一个字挪走/换位/被替换；拆出的其余字留在原格变成散字，可在新位置重新相邻拼回武将。
// 拆字等级沿用既有换字规则：散字等级 = min(武将等级, 普通上限 5)，重新拼成武将时再按品质封顶。
Board.prototype.splitHeroChars = function (u) {
  var cols = this.map.cols, def = this.cfg.units.HEROES[u.hero], cells = unitCells(u, cols);
  var k, lv = Math.min(u.level, this.cfg.eco.maxLevel);
  this.removeUnit(u);
  for (k = 0; k < cells.length; k++) {
    this.addUnit({ kind: 'char', ch: def.chars[k], cell: cells[k], level: lv });
  }
};

// 把格子 f 上的单位挪到格子 c。
Board.prototype.doMove = function (battle, f, c) {
  var u = this.cellUnit[f], cols = this.map.cols, heroCells = null, r, k;
  if (!u || f === c) return 'none';
  if (!this.mine(c) || !openCell(this.cells[c]) || this.isLocked(c)) return 'cell';
  if (u.kind === 'hero') {
    heroCells = unitCells(u, cols);
    this.splitHeroChars(u);
  }
  r = this.moveOne(battle, f, c);
  // 武将拆开后，除了操作涉及的两格，其余留在原格的字也可能和旁边已有的散字拼成武将
  if (r === 'ok' && heroCells) {
    for (k = 0; k < heroCells.length; k++) {
      if (heroCells[k] === f || heroCells[k] === c) continue;
      if (this.cellUnit[heroCells[k]] && this.cellUnit[heroCells[k]].kind === 'char') this.tryFormHero(battle, heroCells[k]);
    }
  }
  return r;
};

// 单个单位（或从武将拆出来的一个名字字）的移动、换位、替换与合成。
Board.prototype.moveOne = function (battle, f, c) {
  var u = this.cellUnit[f], cur = this.cellUnit[c], maxLv = this.cfg.eco.maxLevel;
  if (!cur) {
    this.cellUnit[f] = null;
    this.cellUnit[c] = u;
    u.cell = c;
    this.whiten([c]);
    this.applyCellBuff(u);
    battle.emit({ t: 'move', b: this.idx, f: f, c: c });
    if (u.kind === 'char') this.tryFormHero(battle, c);
    return 'ok';
  }
  // 目标格是武将宽牌的一部分：名字字能换掉其中一个字；兵种单位只和该字格互换（武将拆开）；其他单位不能半换。
  if (cur.kind === 'hero') {
    if (u.kind === 'char') {
      this.removeUnit(u);
      return this.replaceHeroChar(battle, cur, c, u.ch, 'board', f);
    }
    if (u.kind === 'troop') return this.swapHeroCharWithBoardUnit(battle, cur, c, u, f);
    return 'cell';
  }
  if (stackable(u, cur, maxLv)) {
    this.mergeInto(battle, u, c);
    return 'ok';
  }
  this.cellUnit[f] = cur; cur.cell = f;
  this.cellUnit[c] = u; u.cell = c;
  this.whiten([c]);
  this.applyCellBuff(cur);
  this.applyCellBuff(u);
  battle.emit({ t: 'move', b: this.idx, f: f, c: c, swap: true });
  if (u.kind === 'char') this.tryFormHero(battle, c);
  if (cur.kind === 'char') this.tryFormHero(battle, f);
  return 'ok';
};

// 把场上的单位拖回征兵栏。2026-12-26 用户裁决：武将也按单个字处理——
// 从武将某一格拖进征兵栏，只把这一个字收进栏里（栏里有牌就互换，那张牌落到这一格），
// 其余字留在原格变成散字；不再整张武将拒收。
Board.prototype.doBack = function (battle, f, h) {
  var u = this.cellUnit[f], it;
  if (!u) return 'none';
  if (h < 0 || h >= this.bench.length) return 'cell';
  it = this.bench[h];
  if (it && it.kind === 'shovel') return 'cell';
  if (it && it.kind === 'hero') return 'kind';
  if (u.kind === 'hero') return this.backHeroChar(battle, u, f, h);
  if (it) {
    this.bench[h] = toCard(u);
    this.removeUnit(u);
    this.placeNew(battle, it, f);
    battle.emit({ t: 'swap', b: this.idx, f: f, h: h });
    return 'ok';
  }
  this.removeUnit(u);
  this.bench[h] = toCard(u);
  battle.emit({ t: 'back', b: this.idx, f: f, h: h });
  return 'ok';
};

Board.prototype.backHeroChar = function (battle, u, f, h) {
  var cols = this.map.cols, def = this.cfg.units.HEROES[u.hero], cells = unitCells(u, cols);
  var k, idx = -1, lv = Math.min(u.level, this.cfg.eco.maxLevel), oldCh, it = this.bench[h];
  for (k = 0; k < cells.length; k++) if (cells[k] === f) idx = k;
  if (idx < 0) return 'cell';
  oldCh = def.chars[idx];
  this.removeUnit(u);
  for (k = 0; k < cells.length; k++) {
    if (k !== idx) this.addUnit({ kind: 'char', ch: def.chars[k], cell: cells[k], level: lv });
  }
  this.bench[h] = { kind: 'char', ch: oldCh, level: lv };
  if (it) {
    this.placeNew(battle, it, f);
    battle.emit({ t: 'swap', b: this.idx, f: f, h: h });
  } else {
    battle.emit({ t: 'back', b: this.idx, f: f, h: h });
  }
  // 留在原格的其余字、以及落下来的那张牌，都可能和旁边的字重新拼成武将
  for (k = 0; k < cells.length; k++) {
    if (k === idx) continue;
    if (this.cellUnit[cells[k]] && this.cellUnit[cells[k]].kind === 'char') this.tryFormHero(battle, cells[k]);
  }
  return 'ok';
};

// 撤兵：卖掉场上一个单位，退还等级 × 2 个馒头。
Board.prototype.doSell = function (battle, c) {
  var u = this.cellUnit[c], refund;
  if (!u) return 'none';
  refund = u.level * this.cfg.eco.sellRefundPerLevel;
  this.removeUnit(u);
  this.gold += refund;
  battle.emit({ t: 'sell', b: this.idx, c: c, g: refund });
  return 'ok';
};

// 练兵：把场上等级最低的一个兵升 1 级，每局 2 次。
Board.prototype.doTrain = function (battle) {
  var best = null, i, u, maxLv = this.cfg.eco.maxLevel;
  if (this.trainLeft <= 0) return 'charge';
  for (i = 0; i < this.units.length; i++) {
    u = this.units[i];
    if (u.kind !== 'troop' || u.level >= maxLv) continue;
    // 2026-12-27：被「封印」的小兵不能升级（只能拖回兵营）；
    // 混乱/眩晕的小兵不能合成，但营地练兵可以把它升 1 级并立即解除状态（设计：升级该格单位立即解除）。
    if (u.seal) continue;
    if (!best || u.level < best.level) best = u;
  }
  if (!best) return 'cell';
  best.level += 1;
  clearDebuffs(best);
  this.trainLeft--;
  battle.emit({ t: 'train', b: this.idx, c: best.cell, level: best.level });
  return 'ok';
};

// 农：在一个空白的可放格上放一个农民。
Board.prototype.doFarmer = function (battle, c) {
  var cost = this.cfg.eco.farmerCost;
  if (this.gold < cost) return 'gold';
  if (!this.buildable(c) || this.cellUnit[c]) return 'cell';
  this.gold -= cost;
  this.addUnit({ kind: 'farmer', cell: c, level: 1 });
  battle.emit({ t: 'farmer', b: this.idx, c: c });
  return 'ok';
};

// 只读：这个格子上放一张卡会发生什么（给提示用）：'merge' | 'hero' | 'place' | 'swap' | ''
Board.prototype.whatIf = function (card, c) {
  var cur = this.cellUnit[c], maxLv = this.cfg.eco.maxLevel;
  if (!this.mine(c)) return '';
  if (card.kind === 'shovel') return this.cells[c] === 1 ? 'dig' : '';
  if (!cur) return openCell(this.cells[c]) ? 'place' : '';
  if (cur.kind === 'hero') return card.kind === 'char' ? 'herochar' : (card.kind === 'troop' ? 'swap' : '');
  if (stackable(cur, card, maxLv)) return 'merge';
  if (card.kind === 'char' && cur.kind === 'char') return 'char';
  return 'swap';
};

// 格子 c 上刚放好或挪好一个名字字：横着或竖着找能组成名字的连续字。
// 两字名要两个字、三字名要三个字，且必须按名字的先后顺序。合成后占最左边/最上边那一格。
Board.prototype.tryFormHero = function (battle, c) {
  var cols = this.map.cols, names = this.cfg.units.NAMES, rows = this.map.rows;
  var dirs = [[1, 0], [0, 1]], d, len, off, start, row, col, chs, list, uu, k, cell, id, lv, at, hero, load, cap;
  if (!this.cellUnit[c] || this.cellUnit[c].kind !== 'char') return false;
  for (d = 0; d < dirs.length; d++) {
    for (len = 2; len <= 3; len++) {
      for (off = len - 1; off >= 0; off--) {
        start = c - off * (dirs[d][0] + dirs[d][1] * cols);
        row = Math.floor(start / cols);
        col = start % cols;
        if (row < 0 || row >= rows) continue;
        if (d === 0 && col + len > cols) continue;
        if (d === 1 && row + len > rows) continue;
        chs = '';
        list = [];
        for (k = 0; k < len; k++) {
          cell = start + k * (dirs[d][0] + dirs[d][1] * cols);
          uu = this.cellUnit[cell];
          if (!uu || uu.kind !== 'char') { chs = ''; break; }
          chs += uu.ch;
          list.push(uu);
        }
        if (!chs || !names[chs]) continue;
        id = names[chs];
        if (this.hasHero(id)) continue;
        at = start;
        lv = 1;
        for (k = 0; k < list.length; k++) {
          if (list[k].level > lv) lv = list[k].level;
          this.removeUnit(list[k]);
        }
        // 武将等级按品质封顶（金 5 级、紫 3 级）：名字字带过来的等级不能超过新武将的满级。
        // 原版实测：5 级黄忠把"忠"换成 1 级"盖"→ 黄盖是紫将，盖直接到 3 级。
        cap = this.cfg.units.heroMaxLevel[this.cfg.units.HEROES[id].quality] || this.cfg.eco.maxLevel;
        if (lv > cap) lv = cap;
        load = this.heroWeapons[id];
        // 合成后的武将保持原来的排列方向：横着合成就横着占 len 格，竖着合成就竖着占 len 格。
        hero = this.addUnit({ kind: 'hero', hero: id, level: lv, cell: at,
          ext: len, dir: d === 1 ? 1 : 0,
          weapon: load ? load.d : null, weaponQuality: load ? load.q : 'white' });
        battle.emit({ t: 'hero', b: this.idx, c: at, hero: id });
        return true;
      }
    }
  }
  return false;
};

module.exports = { Board: Board, unitCode: unitCode, cardCode: cardCode, unitCells: unitCells };
