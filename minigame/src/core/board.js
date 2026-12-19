'use strict';
// 一方（我方或对手）的全部状态与规则操作。
// 棋盘 7 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的。每一方只能在自己的 5 行里放单位。
// 格子：0 石墙（不能放）、1 荒地（用铲子挖开）、2 空地、3 白格（开局白格，或放下单位后变白）。
// 名字字按顺序相邻（横着或竖着）会合成一个武将；武将是一张宽牌，
// 两字名横着占 2 格、竖着占 2 格，三字名占 3 格（视频里"马超"横跨两格）。
// 棋盘自己不推进时间，时间由 battle.js 驱动。这里只改数据、发事件，不画任何东西。
var Rng = require('./rng.js').Rng;

var KIND_CODE = { troop: 1, char: 2, hero: 3, farmer: 4 };
var CARD_CODE = { troop: 1, char: 2, shovel: 3 };
var TROOP_CODE = { dao: 1, gong: 2, qiang: 3, qi: 4 };

function Board(idx, map, cfg) {
  var n = map.cols * map.rows, i;
  this.idx = idx;
  this.map = map;
  this.cfg = cfg;
  this.gold = cfg.eco.startGold;
  this.summons = 0;
  this.hearts = cfg.eco.hearts;
  this.dead = false;
  this.kills = 0;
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
  this.nextEnemyId = 1;
  this.spawnLeft = 0;
  this.bossLeft = 0;
  this.spawnTick = 0;
  this.nextWaveTick = cfg.enemies.WAVES.firstDelayTicks;
  this.bossCount = 0;
  this.rng = null;
  this.aiRng = null;
  this.heroWeapons = {};   // 武将 id → {d, q}
  this.unlocked = {};      // 已解锁的隐藏武将
  this.trainLeft = cfg.eco.lianbingCharges;  // 练兵次数
  this.autoPlaced = 0;     // 开局自动布了几个
}

Board.prototype.mine = function (c) {
  var cols = this.map.cols, half = Math.floor(this.map.rows / 2), row = Math.floor(c / cols);
  return c >= 0 && c < this.cells.length && (this.idx === 0 ? row >= half : row < half);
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

// 一块宽牌能不能放在 c：每一格都得是自己的地盘、能放、且没有别的单位。
Board.prototype.footprintOk = function (u, c) {
  var cells, i, x, own, cols = this.map.cols;
  if (!this.fits(c, u.ext || 1, u.dir || 0)) return false;
  cells = unitCells({ cell: c, ext: u.ext, dir: u.dir }, cols);
  for (i = 0; i < cells.length; i++) {
    x = cells[i];
    if (!this.mine(x) || this.cells[x] < 2) return false;
    own = this.cellUnit[x];
    if (own && own !== u) return false;
  }
  return true;
};

// 单位落到格子上之后，脚下的格子变成白格，并一直保持白色（原版视频里的表现）。
Board.prototype.whiten = function (cells) {
  var i, x;
  for (i = 0; i < cells.length; i++) {
    x = cells[i];
    if (this.cells[x] === 2) this.cells[x] = 3;
  }
};

Board.prototype.buildable = function (c) {
  return this.mine(c) && this.cells[c] >= 2;
};

Board.prototype.summonCost = function () {
  return this.cfg.eco.summonBaseCost + this.cfg.eco.summonStepCost * this.summons;
};

Board.prototype.openedCount = function () {
  var k = 0, i;
  for (i = 0; i < this.cells.length; i++) if (this.mine(i) && this.cells[i] >= 2) k++;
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

Board.prototype.addUnit = function (u) {
  var cells, i, cols = this.map.cols;
  u.id = this.nextUnitId++;
  u.code = unitCode(this.cfg, u);
  u.cd = 0;
  u.ext = u.ext || 1;
  u.dir = u.dir || 0;
  if (u.kind === 'farmer') u.timer = 0;
  if (u.kind === 'hero') { u.hits = 0; u.exp = 0; }
  this.units.push(u);
  cells = unitCells(u, cols);
  for (i = 0; i < cells.length; i++) this.cellUnit[cells[i]] = u;
  this.whiten(cells);
  return u;
};

Board.prototype.removeUnit = function (u) {
  var i = this.units.indexOf(u), cells, k;
  if (i >= 0) this.units.splice(i, 1);
  cells = unitCells(u, this.map.cols);
  for (k = 0; k < cells.length; k++) if (this.cellUnit[cells[k]] === u) this.cellUnit[cells[k]] = null;
};

Board.prototype.hasHero = function (id) {
  for (var i = 0; i < this.units.length; i++) if (this.units[i].kind === 'hero' && this.units[i].hero === id) return true;
  return false;
};

// 这一方可以抽到哪些名字字。隐藏武将（孙尚香/甄宓/貂蝉/马忠）没解锁时，他们的字不会出现。
Board.prototype.charPool = function () {
  var pool = [], i, id, h;
  for (i = 0; i < this.cfg.units.HERO_ORDER.length; i++) {
    id = this.cfg.units.HERO_ORDER[i];
    h = this.cfg.units.HEROES[id];
    if (h.hidden && !this.unlocked[id]) continue;
    pool.push(id);
  }
  return pool;
};

Board.prototype.rollTroopCard = function () {
  return { kind: 'troop', type: this.cfg.units.TROOP_ORDER[this.rng.int(this.cfg.units.TROOP_ORDER.length)], level: 1 };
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
  var w = this.cfg.eco.rollWeights, total = w.troop + w.char + w.shovel, r = this.rng.int(total);
  if (r < w.troop) return this.rollTroopCard();
  if (r < w.troop + w.char) return this.rollCharCard();
  return { kind: 'shovel', level: 1 };
};

// 征兵：花馒头，把空着的格子补满新卡（已经有卡的位置不动）。
Board.prototype.doSummon = function (battle) {
  var cost = this.summonCost(), i, filled = 0;
  if (this.gold < cost) return 'gold';
  this.gold -= cost;
  this.summons++;
  for (i = 0; i < this.bench.length; i++) {
    if (!this.bench[i]) { this.bench[i] = this.rollCard(); filled++; }
  }
  battle.emit({ t: 'summon', b: this.idx, cost: cost, n: filled });
  return 'ok';
};

// 开局：发 4 张卡，再在开好的白格里自动放 3 个兵（原版开局就有一小队人马）。
Board.prototype.dealStart = function (battle) {
  var eco = this.cfg.eco, i, c, card, start = this.map.start[this.idx].slice(), troops = 0;
  // 手牌：保证至少 2 个小兵，其余随机
  for (i = 0; i < eco.benchStart; i++) {
    if (i < 2) { this.bench[i] = this.rollTroopCard(); troops++; }
    else this.bench[i] = this.rollCard();
  }
  // 自动布阵：从白格里随机挑 3 个，放小兵
  while (start.length && this.autoPlaced < eco.autoPlace) {
    c = start.splice(this.rng.int(start.length), 1)[0];
    card = this.rollTroopCard();
    this.putDown(battle, card, c);
    this.autoPlaced++;
  }
};

// ---------- 预判（只读）----------
Board.prototype.clone = function () {
  var b = new Board(this.idx, this.map, this.cfg), i, u, c, k, fc;
  b.gold = this.gold;
  b.summons = this.summons;
  b.hearts = this.hearts;
  b.dead = this.dead;
  b.kills = this.kills;
  b.wave = this.wave;
  b.spawnLeft = this.spawnLeft;
  b.bossLeft = this.bossLeft;
  b.spawnTick = this.spawnTick;
  b.nextWaveTick = this.nextWaveTick;
  b.bossCount = this.bossCount;
  b.trainLeft = this.trainLeft;
  b.autoPlaced = this.autoPlaced || 0;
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
  b.enemies = this.enemies;
  b.rng = new Rng(this.rng.s);
  b.unlocked = {};
  for (k in this.unlocked) b.unlocked[k] = this.unlocked[k];
  b.heroWeapons = {};
  for (k in this.heroWeapons) b.heroWeapons[k] = this.heroWeapons[k];
  return b;
};

// 同一种兵、同等级、没满级才能叠。
function stackable(a, b, maxLv) {
  return a.kind === 'troop' && b.kind === 'troop' && a.type === b.type && a.level === b.level && b.level < maxLv;
}
function toCard(u) {
  var card = { kind: u.kind, level: u.level };
  if (u.kind === 'troop') card.type = u.type;
  if (u.kind === 'char') { card.kind = 'char'; card.ch = u.ch; }
  if (u.kind === 'hero') { card.kind = 'hero'; card.hero = u.hero; }
  return card;
}

// 把征兵栏第 h 格的卡放到格子 c 上。
Board.prototype.doPlace = function (battle, h, c) {
  var it = this.bench[h], r, cur;
  if (!it) return 'none';
  if (!this.mine(c)) return 'cell';
  if (it.kind === 'shovel') {
    r = this.dig(battle, c);
    if (r === 'ok') this.bench[h] = null;
    return r;
  }
  cur = this.cellUnit[c];
  if (cur && cur.kind === 'hero') {
    // 武将格：只有名字字能换进去（换掉武将里的一个字），别的卡一律放不下
    if (it.kind !== 'char') return 'cell';
    this.bench[h] = null;
    return this.replaceHeroChar(battle, cur, c, it.ch, 'bench', h);
  }
  if (cur && !this.canStack(it, cur, c)) return this.swapWithBench(battle, h, c);
  r = this.putDown(battle, it, c);
  if (r === 'ok') this.bench[h] = null;
  return r;
};

// 名字字换掉武将里的一个字（原版实测：黄忠 5 级把"忠"换成 1 级"盖"→ 当场重组黄盖，盖直接到黄盖的满级 3 级）。
// 做法：旧武将先拆回它原来的字（等级 = 武将等级，不超过普通上限），被换下来的字回征兵栏/原位，
// 新字放到目标格，再把拆出来的这几格逐格试一次拼名字——拼成了（黄+盖）就是新武将，拼不成（黄+马）就是两个散字。
// 新武将的等级由 tryFormHero 按品质封顶：金 5 级、紫 3 级（所以 5 级黄忠换出来的黄盖是 3 级）。
Board.prototype.replaceHeroChar = function (battle, u, c, newCh, src, h) {
  var cols = this.map.cols, def = this.cfg.units.HEROES[u.hero], cells = unitCells(u, cols);
  var k, idx = -1, lv = Math.min(u.level, this.cfg.eco.maxLevel), oldCh;
  for (k = 0; k < cells.length; k++) if (cells[k] === c) idx = k;
  if (idx < 0) return 'cell';
  oldCh = def.chars[idx];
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
  battle.emit({ t: 'shovel', b: this.idx, c: c });
  return 'ok';
};

Board.prototype.mergeInto = function (battle, u, c) {
  var keep = this.cellUnit[c];
  this.removeUnit(u);
  keep.level += 1;
  battle.emit({ t: 'merge', b: this.idx, c: c, level: keep.level, kind: keep.kind });
};

// 一张卡落到格子 c 上：空地就放；同类同级就合；别的交给 doPlace 去交换。
Board.prototype.putDown = function (battle, card, c) {
  var maxLv = this.cfg.eco.maxLevel, cur = this.cellUnit[c];
  if (cur) {
    if (stackable(card, cur, maxLv)) {
      cur.level += 1;
      battle.emit({ t: 'merge', b: this.idx, c: c, level: cur.level, kind: cur.kind });
      return 'ok';
    }
    return 'cell';
  }
  if (this.cells[c] < 2) return 'cell';
  return this.placeNew(battle, card, c);
};

Board.prototype.placeNew = function (battle, card, c) {
  var u = this.addUnit({ kind: card.kind, cell: c, level: card.level,
    type: card.kind === 'troop' ? card.type : undefined,
    ch: card.kind === 'char' ? card.ch : undefined,
    hero: card.kind === 'hero' ? card.hero : undefined });
  battle.emit({ t: 'place', b: this.idx, c: c, kind: card.kind });
  if (card.kind === 'char') this.tryFormHero(battle, c);
  return 'ok';
};

// 把格子 f 上的单位挪到格子 c。
Board.prototype.doMove = function (battle, f, c) {
  var u = this.cellUnit[f], cur = this.cellUnit[c], maxLv = this.cfg.eco.maxLevel;
  var cols = this.map.cols, cells, i;
  if (!u || f === c) return 'none';
  if (!this.mine(c)) return 'cell';
  if (u.kind === 'hero') {
    if (!this.footprintOk(u, c)) return 'cell';
    cells = unitCells(u, cols);
    for (i = 0; i < cells.length; i++) this.cellUnit[cells[i]] = null;
    u.cell = c;
    cells = unitCells(u, cols);
    for (i = 0; i < cells.length; i++) this.cellUnit[cells[i]] = u;
    this.whiten(cells);
    battle.emit({ t: 'move', b: this.idx, f: f, c: c });
    return 'ok';
  }
  if (this.cells[c] < 2) return 'cell';
  if (!cur) {
    this.cellUnit[f] = null;
    this.cellUnit[c] = u;
    u.cell = c;
    this.whiten([c]);
    battle.emit({ t: 'move', b: this.idx, f: f, c: c });
    if (u.kind === 'char') this.tryFormHero(battle, c);
    return 'ok';
  }
  // 目标格是武将宽牌的一部分：名字字能换掉其中一个字（重组），别的不能叠、不能换。
  if (cur.kind === 'hero') {
    if (u.kind !== 'char') return 'cell';
    this.removeUnit(u);
    return this.replaceHeroChar(battle, cur, c, u.ch, 'board', f);
  }
  if (stackable(u, cur, maxLv)) {
    this.mergeInto(battle, u, c);
    return 'ok';
  }
  this.cellUnit[f] = cur; cur.cell = f;
  this.cellUnit[c] = u; u.cell = c;
  this.whiten([c]);
  battle.emit({ t: 'move', b: this.idx, f: f, c: c, swap: true });
  if (u.kind === 'char') this.tryFormHero(battle, c);
  if (cur.kind === 'char') this.tryFormHero(battle, f);
  return 'ok';
};

Board.prototype.doBack = function (battle, f, h) {
  var u = this.cellUnit[f], it;
  if (!u) return 'none';
  if (u.kind === 'hero') return 'kind';
  if (h < 0 || h >= this.bench.length) return 'cell';
  it = this.bench[h];
  if (it) {
    if (it.kind === 'shovel') return 'cell';
    if (it.kind === 'hero') return 'kind';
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
    if (!best || u.level < best.level) best = u;
  }
  if (!best) return 'cell';
  best.level += 1;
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
  if (!cur) return this.cells[c] >= 2 ? 'place' : '';
  if (cur.kind === 'hero') return card.kind === 'char' ? 'herochar' : '';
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
