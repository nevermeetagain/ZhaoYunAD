'use strict';
// 对局：驱动两张棋盘按固定节拍推进，处理命令，判断胜负。
// 这里不出现任何与设备、时间、随机（非种子）有关的调用，所以同一局可以在任何设备上原样重演。
var Rng = require('./rng.js').Rng;
var ck = require('./checksum.js');
var Board = require('./board.js').Board;
var AI = require('../ai/opponent.js').AI;

var MILLI = 1000;   // 1 格 = 1000 毫格

function mix(seed, a, b) {
  return ck.fnvInt(ck.fnvInt(ck.fnvInt(ck.FNV_OFFSET, seed), a), b);
}

function segLen(pts, i) {
  return Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1]);
}

// 按配置和种子生成整局的出怪表（含加时赛的波次）。两张棋盘共用同一份表，保证双方面对完全相同的敌人。
function buildSchedule(cfg, map, rng) {
  var W = cfg.enemies.WAVES, E = cfg.enemies.ENEMIES, list = [], t = W.firstWaveDelayTicks, e, w, mult = 100;
  var last = W.count + (W.overtimeWaves || 0);
  // 常规波打完时的生命倍率；加时赛从它出发继续往上翻
  var regPct = 100 + W.hpStepPct * (W.count - 1);
  for (w = 1; w <= last; w++) {
    var size = Math.min(W.sizeCap, W.sizeBase + W.sizeStep * w);
    var pct;
    if (w <= W.count) pct = 100 + W.hpStepPct * (w - 1);
    else { mult = Math.floor(mult * (W.overtimeGrowthPct || 100) / 100); pct = Math.floor(regPct * mult / 100); }
    var pool = ['bing', 'bing', 'bing'];
    if (w >= W.unlock.qi) pool.push('qi', 'qi');
    if (w >= W.unlock.dun) pool.push('dun', 'dun');
    var count = size + (w % W.eliteEvery === 0 ? W.eliteCount : 0);
    for (e = 0; e < count; e++) {
      var type = e < size ? pool[rng.int(pool.length)] : 'jiang';
      list.push({ tick: t + e * W.spawnGapTicks, type: type, hp: Math.floor(E[type].hp * pct / 100), path: rng.int(map.paths.length), wave: w });
    }
    // 常规最后一波之后留一段更长的空档，给"比命、宣布加时"用
    t = t + (count - 1) * W.spawnGapTicks + (w === W.count ? (W.overtimeGapTicks || W.waveGapTicks) : W.waveGapTicks);
  }
  return list;
}

// 沿每条路线每隔 500 毫格取一个点，用来计算格子的"覆盖率"（AI 选位置用）。
function buildSamples(map) {
  var pts = [], p, s, d;
  for (p = 0; p < map.paths.length; p++) {
    var seg = map.paths[p];
    for (s = 0; s < seg.length - 1; s++) {
      var a = seg[s], b = seg[s + 1], len = segLen(seg, s);
      for (d = 0; d < len; d += 500) pts.push([a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len]);
    }
  }
  return pts;
}

// opts: { seed, mapId, controllers: [null | {difficulty}, ...] }，null 表示这一侧由真人操作。
function Battle(cfg, opts) {
  opts = opts || {};
  this.cfg = cfg;
  this.map = cfg.MAPS[opts.mapId] || cfg.MAPS[cfg.MAP_ORDER[0]];
  this.seed = (opts.seed >>> 0) || 1;
  this.tick = 0;
  this.ended = false;
  this.result = null;
  this.events = [];          // 本帧产生的事件，供表现层读取；每帧清空
  this.pending = [];         // 已下达、还没到生效帧的命令
  this.log = [];             // 回放记录：[生效帧, 棋盘, 命令]，按执行顺序
  this.onCommandResult = null;
  this.controllers = opts.controllers || [null, null];
  this.waveCount = cfg.enemies.WAVES.count;                   // 常规波数
  this.phase = 1;                                             // 1 = 常规波次，2 = 加时赛
  this.raceWave = this.waveCount;                             // 加时赛里已经比过的最后一波
  this.cover = {};           // 覆盖率缓存（由数据推导，不参与校验和）
  this.samples = buildSamples(this.map);
  var scheduleRng = new Rng(mix(this.seed, 0, 0));
  this.schedule = buildSchedule(cfg, this.map, scheduleRng);
  // 每一局随机决定哪个棋盘拿"1 号"随机流、哪个拿"2 号"。这样哪怕生成器对某种种子有极细微的偏差，
  // 长期看也一定对半落在两边。（实测：不这样做时，同样难度的两个电脑对打，某些种子区间里
  // 一侧胜率会偏离到 56% 左右；把两路随机流对调，偏差就正好反过来。）
  var flip = scheduleRng.int(2);
  this.boards = [];
  this.ais = [];
  this.enemyCode = {};
  var order = cfg.enemies.ENEMY_ORDER;
  for (var k = 0; k < order.length; k++) this.enemyCode[order[k]] = k + 1;
  for (var b = 0; b < 2; b++) {
    var board = new Board(b, this.map, cfg), lane = b === flip ? 1 : 2;
    board.rng = new Rng(mix(this.seed, lane, 1));
    board.aiRng = new Rng(mix(this.seed, lane, 3));
    this.boards.push(board);
    this.ais.push(this.controllers[b] ? new AI(this.controllers[b], cfg) : null);
  }
}

Battle.prototype.emit = function (ev) {
  this.events.push(ev);
};

Battle.prototype.cellCenter = function (c) {
  return { x: (c % this.map.cols) * MILLI + 500, y: Math.floor(c / this.map.cols) * MILLI + 500 };
};

// 下一条命令。默认在 inputDelayTicks 帧之后生效；回放时用 at 指定原来的生效帧。
Battle.prototype.addCommand = function (b, cmd, at) {
  if (this.ended || !this.boards[b]) return false;
  this.pending.push({ at: (at === undefined ? this.tick + this.cfg.eco.inputDelayTicks : at), b: b, cmd: cmd });
  return true;
};

Battle.prototype.exec = function (bi, cmd) {
  var B = this.boards[bi];
  if (!B || B.dead || !cmd) return;
  var r = 'none';
  if (cmd.t === 'summon') r = B.doSummon(this);
  else if (cmd.t === 'place') r = B.doPlace(this, cmd.src || 0, cmd.h, cmd.c);
  else if (cmd.t === 'move') r = B.doMove(this, cmd.f, cmd.c);
  if (this.onCommandResult) this.onCommandResult(bi, cmd, r === 'ok', r);
};

// 推进一帧。
Battle.prototype.step = function () {
  if (this.ended) return;
  this.tick++;
  this.events.length = 0;
  for (var b = 0; b < this.boards.length; b++) {
    var ai = this.ais[b];
    if (ai && this.tick % ai.cfg.interval === 0) ai.decide(this, b);   // 两边同一帧决策：决策时机不和棋盘位置挂钩
  }
  var keep = [], i, p;
  for (i = 0; i < this.pending.length; i++) {
    p = this.pending[i];
    if (p.at <= this.tick) {
      this.exec(p.b, p.cmd);
      // 只记真人下的命令。AI 的命令重放时由它自己重新算出来，记下来会被执行两遍。
      if (!this.controllers[p.b]) this.log.push([this.tick, p.b, p.cmd]);
    } else keep.push(p);
  }
  this.pending = keep;
  for (i = 0; i < this.boards.length; i++) this.updateBoard(this.boards[i]);
  this.checkEnd();
};

Battle.prototype.updateBoard = function (B) {
  var schedule = this.schedule, c, i, e, u;
  // 1 出怪
  while (B.spawnPtr < schedule.length && schedule[B.spawnPtr].tick <= this.tick) {
    var s = schedule[B.spawnPtr];
    if (s.wave !== B.wave) {
      B.wave = s.wave;
      this.emit({ t: 'wave', b: B.idx, n: s.wave });
    }
    this.spawnEnemy(B, s);
    B.spawnPtr++;
  }
  // 2 场上单位行动，按格子下标升序，顺序固定
  for (c = 0; c < B.cellUnit.length; c++) {
    u = B.cellUnit[c];
    if (u) this.unitAct(B, u);
  }
  // 3 清掉被打死的敌人
  this.sweep(B);
  // 4 敌人前进
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.stun > 0) { e.stun--; continue; }
    this.moveEnemy(B, e);
  }
  this.sweep(B);
  if (B.adouHp <= 0) B.dead = true;
};

Battle.prototype.sweep = function (B) {
  var alive = [], i;
  for (i = 0; i < B.enemies.length; i++) {
    var e = B.enemies[i];
    if (e.hp > 0 && !e.gone) alive.push(e);
  }
  B.enemies = alive;
};

Battle.prototype.spawnEnemy = function (B, s) {
  var def = this.cfg.enemies.ENEMIES[s.type], pts = this.map.paths[s.path];
  B.enemies.push({
    id: B.nextEnemyId++, code: this.enemyCode[s.type], type: s.type,
    hp: s.hp, maxHp: s.hp, speed: def.speed, path: s.path,
    seg: 0, t: 0, segLen: segLen(pts, 0),
    x: pts[0][0], y: pts[0][1], px: pts[0][0], py: pts[0][1],
    stun: 0, dist: 0, gone: false
  });
};

Battle.prototype.moveEnemy = function (B, e) {
  var pts = this.map.paths[e.path], remain = e.speed;
  e.px = e.x; e.py = e.y;
  while (remain > 0) {
    if (e.seg >= pts.length - 1) { this.reachAdou(B, e); return; }
    var room = e.segLen - e.t, step = remain < room ? remain : room;
    e.t += step;
    remain -= step;
    e.dist += step;
    if (e.t >= e.segLen) {
      e.seg++;
      e.t = 0;
      if (e.seg < pts.length - 1) e.segLen = segLen(pts, e.seg);
    }
  }
  var i = Math.min(e.seg, pts.length - 1), a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
  if (e.t === 0 || i >= pts.length - 1) { e.x = a[0]; e.y = a[1]; }
  else { e.x = a[0] + Math.floor((b[0] - a[0]) * e.t / e.segLen); e.y = a[1] + Math.floor((b[1] - a[1]) * e.t / e.segLen); }
};

Battle.prototype.reachAdou = function (B, e) {
  var def = this.cfg.enemies.ENEMIES[e.type], adou = this.map.adou;
  e.gone = true;
  e.x = adou[0]; e.y = adou[1];
  B.adouHp -= def.adouDamage;
  if (B.adouHp < 0) B.adouHp = 0;
  B.gold += this.cfg.eco.adouHitGold;
  this.emit({ t: 'adou', b: B.idx, k: e.type, g: this.cfg.eco.adouHitGold });
};

// 单位行动一次：先走技能冷却，再走普攻冷却。
Battle.prototype.unitAct = function (B, u) {
  if (u.kind === 'char') return;                    // 单个名字字没有战斗力
  var rules = this.cfg.units, isHero = u.kind === 'hero';
  var def = isHero ? rules.HEROES[u.hero] : rules.TROOPS[u.type];
  var st = isHero ? def : def.levels[u.level - 1];
  if (u.cd > 0) u.cd--;
  if (isHero && def.skill.kind !== 'passive' && u.skillCd > 0) {
    u.skillCd--;
    if (u.skillCd === 0 && this.castSkill(B, u, def)) u.skillCd = def.skill.every;
  }
  if (u.cd > 0) return;
  var target = this.pickTarget(B, u.cell, st.range);
  if (!target) return;
  this.fire(B, u.cell, def, st, target);
  u.cd = st.cd;
};

// 选射程内离阿斗最近（走过路程最长）的敌人。
Battle.prototype.pickTarget = function (B, cell, range) {
  var cols = this.map.cols, cx = (cell % cols) * MILLI + 500, cy = Math.floor(cell / cols) * MILLI + 500;
  var r2 = range * range, best = null;
  for (var i = 0; i < B.enemies.length; i++) {
    var e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    var dx = e.x - cx, dy = e.y - cy;
    if (dx * dx + dy * dy > r2) continue;
    if (!best || e.dist > best.dist) best = e;
  }
  return best;
};

// 离 center 不超过 radius 的敌人，按离阿斗由近到远排序，最多 maxN 个（含 center 自己）。
Battle.prototype.enemiesNear = function (B, center, radius, maxN) {
  var r2 = radius * radius, list = [];
  for (var i = 0; i < B.enemies.length; i++) {
    var e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    var dx = e.x - center.x, dy = e.y - center.y;
    if (dx * dx + dy * dy <= r2) list.push(e);
  }
  list.sort(function (a, b) { return a.dist === b.dist ? a.id - b.id : b.dist - a.dist; });
  if (list.length > maxN) list.length = maxN;
  return list;
};

Battle.prototype.hit = function (B, e, dmg) {
  if (e.hp <= 0) return;
  e.hp -= dmg;
  if (e.hp <= 0) {
    var def = this.cfg.enemies.ENEMIES[e.type];
    B.gold += def.reward;
    B.kills++;
    this.emit({ t: 'death', b: B.idx, x: e.x, y: e.y, k: e.type, g: def.reward });
  }
};

Battle.prototype.fire = function (B, cell, def, st, target) {
  var troop = this.cfg.units.TROOPS[def.troop] || def;
  var mode = troop.attack, from = this.cellCenter(cell), list, i;
  if (mode === 'pierce' || mode === 'splash') {
    list = this.enemiesNear(B, target, troop.splash, mode === 'pierce' ? troop.pierce : 999);
    for (i = 0; i < list.length; i++) this.hit(B, list[i], st.dmg);
  } else {
    this.hit(B, target, st.dmg);
  }
  this.emit({ t: 'shoot', b: B.idx, x1: from.x, y1: from.y, x2: target.x, y2: target.y, mode: mode, hero: def.name || '' });
};

// 武将技能。返回 false 表示这次没有可打的目标，技能保留到下一帧再试。
Battle.prototype.castSkill = function (B, u, def) {
  var sk = def.skill, c = this.cellCenter(u.cell), list, i;
  if (sk.kind === 'gold') {
    B.gold += sk.amount;
    this.emit({ t: 'skill', b: B.idx, k: 'gold', x: c.x, y: c.y, n: sk.amount, hero: u.hero });
    return true;
  }
  if (sk.kind === 'stun' || sk.kind === 'aoe') {
    list = this.enemiesNear(B, c, sk.radius, 999);
    if (!list.length) return false;
    for (i = 0; i < list.length; i++) {
      if (sk.kind === 'stun') { if (sk.ticks > list[i].stun) list[i].stun = sk.ticks; }
      else this.hit(B, list[i], def.dmg * sk.mult);
    }
    this.emit({ t: 'skill', b: B.idx, k: sk.kind, x: c.x, y: c.y, r: sk.radius, hero: u.hero });
    return true;
  }
  if (sk.kind === 'line') {
    var target = this.pickTarget(B, u.cell, def.range);
    if (!target) return false;
    var dx = target.x - c.x, dy = target.y - c.y, l2 = dx * dx + dy * dy;
    var len = def.range * 2, len2 = len * len, w2 = sk.width * sk.width;
    if (l2 === 0) { dx = 0; dy = 1; l2 = 1; }
    list = [];
    for (i = 0; i < B.enemies.length; i++) {
      var e = B.enemies[i];
      if (e.hp <= 0 || e.gone) continue;
      var wx = e.x - c.x, wy = e.y - c.y;
      var cross = wx * dy - wy * dx, proj = wx * dx + wy * dy;
      if (proj < 0 || proj * proj > len2 * l2 || cross * cross > w2 * l2) continue;
      list.push({ e: e, proj: proj });
    }
    list.sort(function (a, b) { return a.proj === b.proj ? a.e.id - b.e.id : a.proj - b.proj; });
    if (!list.length) return false;
    for (i = 0; i < list.length && i < sk.max; i++) this.hit(B, list[i].e, def.dmg * sk.mult);
    this.emit({ t: 'skill', b: B.idx, k: 'line', x: c.x, y: c.y, x2: target.x, y2: target.y, w: sk.width, hero: u.hero });
    return true;
  }
  return false;
};

Battle.prototype.checkEnd = function () {
  var i, deadCount = 0, allDone = true, B;
  for (i = 0; i < this.boards.length; i++) {
    B = this.boards[i];
    if (B.dead) deadCount++;
    // 这一侧已经清空：场上没有敌人，并且出怪表里本波次的敌人已经全部出完
    if (!B.enemies.length && (B.spawnPtr >= this.schedule.length || this.schedule[B.spawnPtr].wave > B.wave)) {
      if (this.phase === 1 && B.wave >= this.waveCount) B.cleared = true;              // 常规波次全部清完
      if (this.phase === 2 && B.wave > this.waveCount && B.clearTick[B.wave] === undefined) B.clearTick[B.wave] = this.tick;
    }
    if (B.enemies.length || B.spawnPtr < this.schedule.length) allDone = false;
  }
  if (deadCount > 0) {
    // 一方阿斗先倒则另一方胜；同一帧双方都倒算平局
    this.finish(deadCount === 1 ? (this.boards[0].dead ? 1 : 0) : -1, 'adou');
    return;
  }
  var a = this.boards[0].adouHp, b = this.boards[1].adouHp;
  if (this.phase === 1) {
    if (!this.boards[0].cleared || !this.boards[1].cleared) return;
    // 常规波打完：命多的一方赢；一样多就进入加时赛
    if (a !== b) this.finish(a > b ? 0 : 1, 'clear');
    else if (this.schedule.length && this.schedule[this.schedule.length - 1].wave > this.waveCount) {
      this.phase = 2;
      this.emit({ t: 'overtime' });
    } else this.finish(-1, 'clear');          // 没有配置加时波：只能算平局
    return;
  }
  // 加时赛：出怪表相同，每一波谁先把怪清完谁赢。同一帧清完算这一波打平，记下来不再重复比较，接着比下一波。
  // （raceWave 就是"已经比过的最后一波"。少了它，最后一波同帧清完时会卡在"打平"上永远不结束。）
  var w0 = this.boards[0].wave, c0, c1, s0, s1;
  if (this.boards[1].wave === w0 && w0 > this.raceWave) {
    c0 = this.boards[0].clearTick[w0];
    c1 = this.boards[1].clearTick[w0];
    if (c0 !== undefined && c1 === undefined) this.finish(0, 'race');
    else if (c1 !== undefined && c0 === undefined) this.finish(1, 'race');
    else if (c0 !== undefined && c1 !== undefined) {
      if (c0 !== c1) this.finish(c0 < c1 ? 0 : 1, 'race');
      else this.raceWave = w0;
    }
  } else if (allDone) {
    // 出怪表走完、场上也没有敌人了，还是没分出胜负（最后一波同帧清完，或者加时波里双方一直没有分开过）：
    // 先比剩下的命（加时赛里被碰到过就更少），再比各波清完的帧数之和
    if (a !== b) this.finish(a > b ? 0 : 1, 'race');
    else {
      s0 = this.clearSum(0);
      s1 = this.clearSum(1);
      this.finish(s0 === s1 ? -1 : (s0 < s1 ? 0 : 1), 'race');
    }
  }
};

// 这一侧在加时赛里各波清完的帧数之和，越小清得越快
Battle.prototype.clearSum = function (b) {
  var t = this.boards[b].clearTick, s = 0, k;
  for (k in t) s += t[k];
  return s;
};

Battle.prototype.finish = function (winner, reason) {
  this.ended = true;
  this.result = { winner: winner, reason: reason, tick: this.tick, wave: this.boards[0].wave };
  this.emit({ t: 'end', result: this.result });
};

// 覆盖率：格心到 range 以内的路线采样点个数。数值越高，放在这里的单位能打到敌人越久。
Battle.prototype.coverage = function (cell, range) {
  var key = cell * 10000 + range, hit = this.cover[key];
  if (hit !== undefined) return hit;
  var cols = this.map.cols, cx = (cell % cols) * MILLI + 500, cy = Math.floor(cell / cols) * MILLI + 500;
  var r2 = range * range, i, dx, dy;
  hit = 0;
  for (i = 0; i < this.samples.length; i++) {
    dx = this.samples[i][0] - cx;
    dy = this.samples[i][1] - cy;
    if (dx * dx + dy * dy <= r2) hit++;
  }
  this.cover[key] = hit;
  return hit;
};

// 在给定格子里挑覆盖率最高（best 为真）或最低的那个，并列时取下标小的。
Battle.prototype.pickCell = function (cells, range, best) {
  var pick = cells.length ? cells[0] : -1, score = pick < 0 ? 0 : this.coverage(pick, range), i, s;
  for (i = 1; i < cells.length; i++) {
    s = this.coverage(cells[i], range);
    if ((best && s > score) || (!best && s < score)) { pick = cells[i]; score = s; }
  }
  return pick;
};

Battle.prototype.checksum = function () {
  var h = ck.fnvInt(ck.FNV_OFFSET, this.tick), b, i, u, it, e;
  h = ck.fnvInt(h, this.phase);
  h = ck.fnvInt(h, this.raceWave);
  for (b = 0; b < this.boards.length; b++) {
    var B = this.boards[b];
    h = ck.fnvInt(h, B.gold);
    h = ck.fnvInt(h, B.summons);
    h = ck.fnvInt(h, B.adouHp);
    h = ck.fnvInt(h, B.kills);
    h = ck.fnvInt(h, B.cleared ? 1 : 0);
    h = ck.fnvInt(h, this.clearSum(b));
    h = ck.fnvInt(h, B.rng.s);
    h = ck.fnvInt(h, B.aiRng.s);
    h = ck.fnvInt(h, B.spawnPtr);
    for (i = 0; i < B.cells.length; i++) h = ck.fnvInt(h, B.cells[i]);
    for (i = 0; i < B.cellUnit.length; i++) {
      u = B.cellUnit[i];
      if (!u) { h = ck.fnvInt(h, -1); continue; }
      h = ck.fnvInt(h, u.code);
      h = ck.fnvInt(h, u.level);
      h = ck.fnvInt(h, u.cd);
      h = ck.fnvInt(h, u.skillCd);
    }
    for (i = 0; i < B.hand.length; i++) {
      it = B.hand[i];
      h = ck.fnvInt(h, it ? it.code : -1);
    }
    for (i = 0; i < B.tray.length; i++) {
      it = B.tray[i];
      h = ck.fnvInt(h, it ? it.code : -1);
    }
    for (i = 0; i < B.enemies.length; i++) {
      e = B.enemies[i];
      h = ck.fnvInt(h, e.id);
      h = ck.fnvInt(h, e.code);
      h = ck.fnvInt(h, e.hp);
      h = ck.fnvInt(h, e.seg);
      h = ck.fnvInt(h, e.t);
      h = ck.fnvInt(h, e.stun);
      h = ck.fnvInt(h, e.dist);
    }
  }
  return h >>> 0;
};

// 回放数据：配置版本、种子、地图、双方由谁控制、全部命令。
Battle.prototype.getReplay = function () {
  return {
    v: this.cfg.version, seed: this.seed, mapId: this.map.id,
    controllers: this.controllers, cmds: this.log.slice(), result: this.result
  };
};

module.exports = { Battle: Battle, buildSchedule: buildSchedule, buildSamples: buildSamples };
