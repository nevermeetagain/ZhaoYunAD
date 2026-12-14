'use strict';
// 对局：驱动双方按固定节拍推进，处理命令，判断胜负。
// 不出现任何与设备、时间、随机（非种子）有关的调用，所以同一局可以在任何设备上原样重演。
// boards[0] 是我方（棋盘下半，真人默认控制），boards[1] 是对手（棋盘上半，电脑控制）。
// 两边的敌人各走各的路线：我方这边的敌人沿左边缘往上，对手的敌人沿右边缘往下。
var Rng = require('./rng.js').Rng;
var ck = require('./checksum.js');
var Board = require('./board.js').Board;
var cardCode = require('./board.js').cardCode;
var unitCells = require('./board.js').unitCells;
var AI = require('../ai/opponent.js').AI;

var MILLI = 1000;
var REACH = 500;   // 射程判断加半格，敌人在相邻格远端时也算够得着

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

// 单位在某个等级的攻击力、攻击间隔和射程。武将的攻击力来自武器，品质每高 1 档加 1。
function unitStats(cfg, u) {
  var def, dmgMul, cdMul, atk, range, weapon, qc;
  if (u.kind === 'hero') {
    def = cfg.units.HEROES[u.hero];
    dmgMul = cfg.units.heroMul[u.level - 1];
    weapon = cfg.units.WEAPONS[u.weapon || def.weapon] || cfg.units.WEAPONS[def.weapon];
    atk = weapon.atk;
    qc = cfg.units.qualityOrder.indexOf(u.weaponQuality || 'white');
    if (qc > 0) atk += qc;
    range = def.range;
  } else {
    def = cfg.units.TROOPS[u.type];
    dmgMul = cfg.units.levelMul[u.level - 1];
    atk = def.dmg;
    range = def.range;
  }
  cdMul = cfg.units.levelMul[u.level - 1];
  return {
    dmg: Math.max(1, Math.floor(atk * dmgMul / 1000)),
    cd: Math.max(1, Math.floor(def.cd * 1000 / cdMul)),
    range: range,
    weapon: weapon || null,
    weaponId: u.kind === 'hero' ? (u.weapon || def.weapon) : '',
    quality: u.weaponQuality || 'white',
    skill: u.kind === 'hero' && weapon ? weapon.skill : null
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

function Battle(cfg, opts) {
  opts = opts || {};
  this.cfg = cfg;
  this.map = cfg.MAPS[opts.mapId] || cfg.MAPS[cfg.MAP_ORDER[0]];
  this.seed = (opts.seed >>> 0) || 1;
  this.tick = 0;
  this.ended = false;
  this.result = null;
  this.events = [];
  this.pending = [];
  this.log = [];
  this.onCommandResult = null;
  this.controllers = opts.controllers || [null, null];
  this.loadout = [normalizeLoadout(opts.loadouts && opts.loadouts[0]), normalizeLoadout(opts.loadouts && opts.loadouts[1])];
  this.replayMeta = opts.replayMeta || null;
  this.cover = {};
  this.samples = buildSamples(this.map);
  if (!this.map.pathLen) this.map.pathLen = [pathLen(this.map.paths[0]), pathLen(this.map.paths[1])];
  var setupRng = new Rng(mix(this.seed, 0, 0));
  var flip = setupRng.int(2);   // 随机决定哪一方用 1 号随机流，长期看两边完全对称
  var b, i, board, lane, initialWeapons, heroId, weaponDef, k;
  this.boards = [];
  this.ais = [];
  for (b = 0; b < 2; b++) {
    board = new Board(b, this.map, cfg);
    lane = b === flip ? 1 : 2;
    board.lane = lane;
    board.rng = new Rng(mix(this.seed, lane, 1));
    board.aiRng = new Rng(mix(this.seed, lane, 3));
    for (i = 0; i < this.loadout[b].unlocked.length; i++) board.unlocked[this.loadout[b].unlocked[i]] = true;
    initialWeapons = this.loadout[b].weapons;
    for (heroId in initialWeapons) {
      weaponDef = cfg.units.WEAPONS[initialWeapons[heroId].d];
      // 每名武将只能用自己的专属武器；不认识的武器不带进对局，防止旧存档改变规则。
      if (weaponDef && cfg.units.HEROES[heroId] && cfg.units.HEROES[heroId].weapon === initialWeapons[heroId].d) {
        board.heroWeapons[heroId] = { d: initialWeapons[heroId].d, q: initialWeapons[heroId].q };
      }
    }
    this.boards.push(board);
    this.ais.push(this.controllers[b] ? new AI(this.controllers[b], cfg) : null);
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

Battle.prototype.exec = function (bi, cmd) {
  var B = this.boards[bi], r = 'none';
  if (!B || B.dead || !cmd) return;
  if (cmd.t === 'summon') r = B.doSummon(this);
  else if (cmd.t === 'place') r = B.doPlace(this, cmd.h, cmd.c);
  else if (cmd.t === 'move') r = B.doMove(this, cmd.f, cmd.c);
  else if (cmd.t === 'back') r = B.doBack(this, cmd.f, cmd.h);
  else if (cmd.t === 'sell') r = B.doSell(this, cmd.c);
  else if (cmd.t === 'train') r = B.doTrain(this);
  else if (cmd.t === 'farmer') r = B.doFarmer(this, cmd.c);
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
  else if (cmd.t === 'move') r = copy.doMove(REC, cmd.f, cmd.c);
  else if (cmd.t === 'back') r = copy.doBack(REC, cmd.f, cmd.h);
  else if (cmd.t === 'sell') r = copy.cellUnit[cmd.c] ? 'ok' : 'none';
  else if (cmd.t === 'train') r = B.trainLeft > 0 ? 'ok' : 'charge';
  else if (cmd.t === 'farmer') r = B.gold < this.cfg.eco.farmerCost ? 'gold' : (copy.buildable(cmd.c) && !copy.cellUnit[cmd.c] ? 'ok' : 'cell');
  else if (cmd.t === 'summon') r = B.gold >= B.summonCost() ? 'ok' : 'gold';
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
  this.checkEnd();
};

Battle.prototype.updateSide = function (B) {
  var i, e, c, u, burnEvery = this.cfg.units.burnEvery, burnDmg = this.cfg.units.burnDmg;
  if (B.dead) return;
  this.updateWaves(B);
  for (c = 0; c < B.cellUnit.length; c++) {
    u = B.cellUnit[c];
    if (u && u.cell === c) this.unitAct(B, u);
  }
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0) continue;
    if (e.burn > 0) {
      e.burn--;
      if (e.burn % burnEvery === 0) this.hit(B, e, burnDmg, null);
      if (e.hp <= 0) continue;
    }
    if (e.guard > 0) e.guard--;
    if (e.stun > 0) { e.stun--; continue; }
    this.moveEnemy(B, e);
  }
  this.sweep(B);
  if (B.hearts <= 0) B.dead = true;
};

Battle.prototype.sweep = function (B) {
  var alive = [], i;
  for (i = 0; i < B.enemies.length; i++) if (B.enemies[i].hp > 0 && !B.enemies[i].gone) alive.push(B.enemies[i]);
  B.enemies = alive;
};

// ---------- 出怪 ----------
Battle.prototype.updateWaves = function (B) {
  var W = this.cfg.enemies.WAVES;
  if (B.spawnLeft > 0 || B.bossLeft > 0) {
    if (this.tick < B.spawnTick) return;
    this.spawnEnemy(B, this.rollEnemy(B, B.spawnLeft === 0));
    if (B.spawnLeft > 0) B.spawnLeft--;
    else B.bossLeft--;
    B.spawnTick = this.tick + Math.max(W.spawnGapMin, W.spawnGapBase - W.spawnGapStep * B.wave);
    if (B.spawnLeft === 0 && B.bossLeft === 0) B.nextWaveTick = this.tick + W.waveGapTicks;
    return;
  }
  if (this.tick < B.nextWaveTick) return;
  B.wave++;
  B.spawnLeft = this.waveSize(B);
  B.bossLeft = (B.wave % W.bossEvery === 0) ? 1 : 0;
  this.emit({ t: 'wave', b: B.idx, n: B.wave });
  this.updateWaves(B);
};

Battle.prototype.waveSize = function (B) {
  var W = this.cfg.enemies.WAVES;
  return Math.min(W.countCap, W.countBase + W.countStep * (B.wave - 1) + B.rng.int(W.countJitter + 1));
};

var hpMul = { pct: null, list: [] };
function waveMul(W, w) {
  if (hpMul.pct !== W.hpStepPct) { hpMul.pct = W.hpStepPct; hpMul.list = [1000]; }
  while (hpMul.list.length < w) hpMul.list.push(Math.floor(hpMul.list[hpMul.list.length - 1] * (100 + W.hpStepPct) / 100));
  return hpMul.list[w - 1];
}

Battle.prototype.rollEnemy = function (B, boss) {
  var W = this.cfg.enemies.WAVES, E = this.cfg.enemies.ENEMIES;
  var lvl = Math.min(W.levelMax, W.levelBase + Math.floor((B.wave - 1) / W.levelStepWaves));
  if (B.rng.int(100) < W.levelJitterPct) lvl = Math.min(W.levelMax, lvl + 1);
  var hp = Math.floor(E.zei.hpPerLevel * lvl * waveMul(W, B.wave) / 1000);
  if (!boss) return { boss: false, name: '', level: lvl, hp: hp, speed: E.zei.speed, hearts: E.zei.hearts, reward: E.zei.reward };
  return { boss: true, name: this.map.bosses[B.bossCount++ % this.map.bosses.length], level: 0, hp: hp * E.boss.hpMult,
           speed: E.boss.speed, hearts: E.boss.hearts, reward: E.boss.reward };
};

Battle.prototype.spawnEnemy = function (B, s) {
  var pts = this.map.paths[B.idx];
  B.enemies.push({
    id: B.nextEnemyId++, code: s.boss ? 2 : 1, boss: s.boss, name: s.name, level: s.level,
    hp: s.hp, maxHp: s.hp, speed: s.speed, hearts: s.hearts, reward: s.reward,
    dist: 0, stun: 0, guard: 0, burn: 0, gone: false, x: pts[0][0], y: pts[0][1]
  });
};

Battle.prototype.moveEnemy = function (B, e) {
  var total = this.map.pathLen[B.idx];
  e.dist += e.speed;
  if (e.dist >= total) e.dist = total;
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
};

Battle.prototype.reachDou = function (B, e) {
  e.gone = true;
  B.hearts -= e.hearts;
  if (B.hearts < 0) B.hearts = 0;
  B.gold += this.cfg.eco.hitGold;
  this.emit({ t: 'adou', b: B.idx, boss: e.boss });
};

// ---------- 单位行动 ----------
Battle.prototype.unitAct = function (B, u) {
  if (u.kind === 'char') return;
  if (u.kind === 'farmer') {
    u.timer++;
    if (u.timer >= this.cfg.eco.farmerTicks) {
      u.timer = 0;
      B.gold++;
      this.emit({ t: 'bun', b: B.idx, c: u.cell });
    }
    return;
  }
  if (u.cd > 0) { u.cd--; return; }
  var def = u.kind === 'hero' ? this.cfg.units.HEROES[u.hero] : this.cfg.units.TROOPS[u.type];
  var st = unitStats(this.cfg, u), list = this.pickTargets(B, u, def, st);
  if (!list.length) return;
  this.fire(B, u, def, st, list);
  u.cd = st.cd;
};

// 刀、弓：射程内走得最远的那个。枪、矛：同一条线上的最远目标 + 身后那串。骑：目标周围一片。
// u 可以是单位对象（武将宽牌按中心算），也可以直接是格子号（给测试和工具用）。
Battle.prototype.pickTargets = function (B, u, def, st) {
  var cols = this.map.cols, p = typeof u === 'number' ? { x: (u % cols) * MILLI + 500, y: Math.floor(u / cols) * MILLI + 500 } : unitCenter(this.map, u);
  var cx = p.x, cy = p.y, lane, target;
  if (def.attack === 'line') {
    lane = this.laneTarget(B, cx, cy, st.range, def.lane || 500);
    if (!lane) return [];
    return this.laneList(B, cx, cy, st.range, def.lane || 500, lane[0], lane[1]);
  }
  target = this.farthest(B, cx, cy, st.range);
  if (!target) return [];
  return def.attack === 'area' ? this.around(B, target, def.splash) : [target];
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

Battle.prototype.laneTarget = function (B, cx, cy, range, lane) {
  var best = null, bestRow = false, i, e, dx, dy, inRow, along = range + REACH;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - cx; dy = e.y - cy;
    inRow = Math.abs(dy) <= lane && Math.abs(dx) <= along;
    if (!inRow && !(Math.abs(dx) <= lane && Math.abs(dy) <= along)) continue;
    if (!best || e.dist > best.dist) { best = e; bestRow = inRow; }
  }
  return best ? [best, bestRow] : null;
};

Battle.prototype.laneList = function (B, cx, cy, range, lane, t, isRow) {
  var out = [], i, e, along, across, tAlong = isRow ? t.x - cx : t.y - cy, reach = range + REACH;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    along = isRow ? e.x - cx : e.y - cy;
    across = isRow ? e.y - cy : e.x - cx;
    if (Math.abs(across) > lane) continue;
    if (tAlong > 0 ? (along < 0 || along > reach) : (along > 0 || along < -reach)) continue;
    out.push(e);
  }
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

Battle.prototype.hit = function (B, e, dmg, src) {
  if (e.hp <= 0 || e.gone) return;
  e.hp -= dmg;
  this.emit({ t: 'damage', b: B.idx, x: e.x, y: e.y, n: dmg });
  if (e.hp <= 0) {
    B.gold += e.reward;
    B.kills++;
    if (src && src.kind === 'hero') this.gainExp(B, src);
    this.emit({ t: 'death', b: B.idx, x: e.x, y: e.y, boss: e.boss, g: e.reward });
  }
};

Battle.prototype.fire = function (B, u, def, st, list) {
  var i, c = unitCenter(this.map, u), from = { x: c.x, y: c.y };
  for (i = 0; i < list.length; i++) this.hit(B, list[i], st.dmg, u);
  this.emit({
    t: 'shoot', b: B.idx, c: u.cell, x1: from.x, y1: from.y, x2: list[0].x, y2: list[0].y,
    mode: def.attack, hero: u.kind === 'hero' ? def.name : '', weapon: st.weaponId || '',
    unitKind: u.kind, unitType: u.type || ''
  });
  if (!st.skill) return;
  u.hits++;
  if (u.hits >= st.skill.every && this.castSkill(B, u, st, st.skill, list[0])) u.hits = 0;
};

// 武器技能：按攻击次数触发。返回 false 表示这次没有打中，留到下次。
Battle.prototype.castSkill = function (B, u, st, sk, target) {
  var c = unitCenter(this.map, u);
  var list, i, e, any = false, pts = [], G = this.cfg.enemies.WAVES.knockGuardTicks, heroName = this.cfg.units.HEROES[u.hero].name;
  if (sk.kind === 'knock') {
    if (target.hp <= 0 || target.guard > 0) return false;
    target.dist = Math.max(0, target.dist - sk.cells);
    target.guard = G;
    this.placeEnemy(B, target);
    pts.push([target.x, target.y]);
    any = true;
  } else if (sk.kind === 'stunOne' || sk.kind === 'burn') {
    if (target.hp <= 0) return false;
    if (sk.kind === 'burn') { if (sk.ticks > target.burn) target.burn = sk.ticks; }
    else if (sk.ticks > target.stun) target.stun = sk.ticks;
    pts.push([target.x, target.y]);
    any = true;
  } else if (sk.kind === 'stun') {
    list = this.around(B, c, sk.radius);
    for (i = 0; i < list.length; i++) if (sk.ticks > list[i].stun) list[i].stun = sk.ticks;
    any = list.length > 0;
  } else if (sk.kind === 'burst') {
    list = this.pickTargets(B, u, this.cfg.units.HEROES[u.hero], st);
    for (i = 0; i < list.length; i++) this.hit(B, list[i], st.dmg * sk.mult, u);
    any = list.length > 0;
  } else if (sk.kind === 'spears') {
    list = this.inRange(B, c, st.range).slice(0, sk.count);
    for (i = 0; i < list.length; i++) this.hit(B, list[i], st.dmg, u);
    any = list.length > 0;
  }
  if (any) {
    if (list) for (i = 0; i < list.length; i++) pts.push([list[i].x, list[i].y]);
    this.emit({ t: 'skill', b: B.idx, k: sk.kind, x: c.x, y: c.y, hero: heroName, pts: pts });
  }
  return any;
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

Battle.prototype.gainExp = function (B, hero) {
  var def = this.cfg.units.HEROES[hero.hero], need;
  if (hero.level >= this.cfg.units.heroMaxLevel[def.quality]) return;
  hero.exp++;
  need = this.cfg.units.heroExpStep * hero.level;
  if (hero.exp >= need) {
    hero.exp -= need;
    hero.level++;
    this.emit({ t: 'levelup', b: B.idx, c: hero.cell, hero: hero.hero, level: hero.level });
  }
};

Battle.prototype.checkEnd = function () {
  var d0 = this.boards[0].dead, d1 = this.boards[1].dead;
  if (d0 || d1) this.finish(d0 && d1 ? -1 : (d0 ? 1 : 0), 'hearts');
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
  var h = ck.fnvInt(ck.FNV_OFFSET, this.tick), b, i, u, it, e, B;
  for (b = 0; b < this.boards.length; b++) {
    B = this.boards[b];
    h = ck.fnvInt(h, B.gold);
    h = ck.fnvInt(h, B.summons);
    h = ck.fnvInt(h, B.hearts);
    h = ck.fnvInt(h, B.kills);
    h = ck.fnvInt(h, B.wave);
    h = ck.fnvInt(h, B.spawnLeft * 2 + B.bossLeft);
    h = ck.fnvInt(h, B.spawnTick);
    h = ck.fnvInt(h, B.nextWaveTick);
    h = ck.fnvInt(h, B.bossCount);
    h = ck.fnvInt(h, B.trainLeft);
    h = ck.fnvInt(h, B.rng.s);
    h = ck.fnvInt(h, B.aiRng.s);
    for (var heroKey in B.heroWeapons) h = ck.fnvInt(h, this.cfg.units.HERO_ORDER.indexOf(heroKey) * 97 + this.cfg.units.WEAPON_ORDER.indexOf(B.heroWeapons[heroKey].d) * 7 + this.cfg.units.qualityOrder.indexOf(B.heroWeapons[heroKey].q) + 43);
    for (i = 0; i < B.cells.length; i++) h = ck.fnvInt(h, B.cells[i]);
    for (i = 0; i < B.cellUnit.length; i++) {
      u = B.cellUnit[i];
      if (!u) { h = ck.fnvInt(h, -1); continue; }
      h = ck.fnvInt(h, u.code);
      h = ck.fnvInt(h, u.level);
      h = ck.fnvInt(h, (u.ext || 1) * 2 + (u.dir || 0));
      h = ck.fnvInt(h, u.cd + u.id);
      if (u.kind === 'farmer') h = ck.fnvInt(h, u.timer);
      if (u.kind === 'hero') {
        h = ck.fnvInt(h, u.exp + 3); h = ck.fnvInt(h, u.hits + 7);
        if (u.weapon) h = ck.fnvInt(h, this.cfg.units.WEAPON_ORDER.indexOf(u.weapon) * 7 + this.cfg.units.qualityOrder.indexOf(u.weaponQuality) + 31);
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
      h = ck.fnvInt(h, e.guard + 1);
      h = ck.fnvInt(h, e.burn);
    }
  }
  return h >>> 0;
};

Battle.prototype.getReplay = function () {
  return {
    v: this.cfg.version, seed: this.seed, mapId: this.map.id,
    controllers: this.controllers, loadouts: this.loadout, replayMeta: this.replayMeta,
    cmds: this.log.slice(), result: this.result
  };
};

module.exports = { Battle: Battle, unitStats: unitStats, segLen: segLen, buildSamples: buildSamples };
