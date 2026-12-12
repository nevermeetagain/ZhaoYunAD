'use strict';
// 一张棋盘的全部状态与规则操作。棋盘自己不推进时间，时间由 battle.js 驱动。
var U = require('../config/units.js');

var MILLI = 1000;                     // 1 格 = 1000 毫格
var TROOP_CODE = { dao: 1, qiang: 2, qi: 3, gong: 4 };
var heroIndex = {};
U.HERO_ORDER.forEach(function (id, i) { heroIndex[id] = i; });

// 给单位和备选物品各编一个整数号，只用于计算校验和。
function unitCode(u) {
  if (u.kind === 'troop') return TROOP_CODE[u.type];
  if (u.kind === 'char') return 10 + heroIndex[u.hero] * 10 + u.charIdx;
  return 100 + heroIndex[u.hero];
}
function itemCode(it) {
  if (it.kind === 'troop') return TROOP_CODE[it.type];
  if (it.kind === 'shovel') return 9;
  return 10 + heroIndex[it.hero] * 10 + it.charIdx;
}

// cells：0 = 锁定，1 = 已解锁可放，2 = 路线（不能放）
// cellUnit：按格子下标存放放在上面的单位
// hand：备选栏，每次征兵整栏刷新；tray：字库，放武将名字里的字，不会被征兵覆盖
function Board(idx, map, cfg) {
  this.idx = idx;
  this.map = map;
  this.cfg = cfg;
  this.gold = cfg.eco.startGold;
  this.summons = 0;
  this.adouHp = cfg.eco.adouHp;
  this.dead = false;
  this.kills = 0;
  this.cells = [];
  this.cellUnit = [];
  var i;
  for (i = 0; i < map.cols * map.rows; i++) {
    this.cells.push(map.pathCells[i] ? 2 : 0);
    this.cellUnit.push(null);
  }
  for (i = 0; i < map.start.length; i++) this.cells[map.start[i]] = 1;
  this.units = [];
  this.nextUnitId = 1;
  this.hand = [];
  for (i = 0; i < cfg.eco.handSize; i++) this.hand.push(null);
  this.tray = [];
  for (i = 0; i < cfg.eco.traySize; i++) this.tray.push(null);
  this.enemies = [];
  this.nextEnemyId = 1;
  this.spawnPtr = 0;                   // 已出生到出怪表的第几项
  this.wave = 0;                       // 当前是第几波
  this.cleared = false;                // 常规波次的敌人是否已经全部清完（加时赛判定用）
  this.clearTick = {};                 // 加时赛里每一波是第几帧清完的（波次 → 帧）
  this.rng = null;                     // 征兵用的随机源，由 Battle 注入
  this.aiRng = null;                   // AI 决策用的随机源，由 Battle 注入
}

Board.prototype.summonCost = function () {
  var eco = this.cfg.eco;
  return eco.summonBaseCost + eco.summonStepCost * this.summons;
};

Board.prototype.cellCenter = function (c) {
  return { x: (c % this.map.cols) * MILLI + 500, y: Math.floor(c / this.map.cols) * MILLI + 500 };
};

Board.prototype.addUnit = function (u) {
  u.id = this.nextUnitId++;
  u.code = unitCode(u);
  u.cd = 0;
  u.skillCd = 0;
  this.units.push(u);
  this.cellUnit[u.cell] = u;
  return u;
};

Board.prototype.removeUnit = function (u) {
  var i = this.units.indexOf(u);
  if (i >= 0) this.units.splice(i, 1);
  if (this.cellUnit[u.cell] === u) this.cellUnit[u.cell] = null;
};

// 还没凑成武将的名字字：场上的、字库里的、备选栏里的都算。
Board.prototype.looseChars = function () {
  var r = [], i;
  for (i = 0; i < this.units.length; i++) if (this.units[i].kind === 'char') r.push(this.units[i]);
  for (i = 0; i < this.tray.length; i++) if (this.tray[i]) r.push(this.tray[i]);
  for (i = 0; i < this.hand.length; i++) if (this.hand[i] && this.hand[i].kind === 'char') r.push(this.hand[i]);
  return r;
};

Board.prototype.rollTroop = function () {
  var order = this.cfg.units.TROOP_ORDER, type = order[this.rng.int(order.length)];
  return { kind: 'troop', type: type, code: TROOP_CODE[type] };
};

// 掷出一个备选物品：兵种字、铲子，或武将名字里的一个字。
// 抽名字字时，如果手上还有"没搭档"的散字，有一定概率直接抽到同一个武将相邻的字，让凑将不那么靠运气。
// 已经凑齐一对的字不再配对，免得抽出一堆重复的。
Board.prototype.rollItem = function () {
  var w = this.cfg.eco.itemWeights, heroes = this.cfg.units.HERO_ORDER;
  var r = this.rng.int(w.troop + w.shovel + w.char);
  if (r < w.troop) return this.rollTroop();
  if (r < w.troop + w.shovel) return { kind: 'shovel', code: 9 };
  var hero, idx, loose = this.looseChars(), singles = [], i, j, a, b, paired;
  for (i = 0; i < loose.length; i++) {
    a = loose[i];
    paired = false;
    for (j = 0; j < loose.length; j++) {
      b = loose[j];
      if (b !== a && b.hero === a.hero && (b.charIdx === a.charIdx + 1 || b.charIdx === a.charIdx - 1)) paired = true;
    }
    if (!paired) singles.push(a);
  }
  if (singles.length && this.rng.int(100) < this.cfg.eco.partnerBiasPct) {
    var pick = singles[this.rng.int(singles.length)], len = this.cfg.units.HEROES[pick.hero].name.length;
    hero = pick.hero;
    idx = (pick.charIdx + 1) % len;
  } else {
    hero = heroes[this.rng.int(heroes.length)];
    idx = this.rng.int(this.cfg.units.HEROES[hero].name.length);
  }
  return { kind: 'char', hero: hero, charIdx: idx, code: 10 + heroIndex[hero] * 10 + idx };
};

// 征兵：花馒头，备选栏整栏换成新的（没放上阵的备选被覆盖）。
// 抽到的名字字不进备选栏，而是放进字库；字库满了就改成一个兵种字，不让它白白丢掉。
Board.prototype.doSummon = function () {
  var cost = this.summonCost();
  if (this.gold < cost) return 'gold';
  this.gold -= cost;
  this.summons++;
  for (var i = 0; i < this.hand.length; i++) {
    var it = this.rollItem();
    if (it.kind === 'char') {
      var slot = this.tray.indexOf(null);
      if (slot >= 0) { this.tray[slot] = it; it = this.rollTroop(); }
    }
    this.hand[i] = it;
  }
  return 'ok';
};

// from：0 = 备选栏，1 = 字库
Board.prototype.doPlace = function (battle, from, h, c) {
  var list = from === 1 ? this.tray : this.hand;
  if (h < 0 || h >= list.length || !list[h]) return 'none';
  if (c < 0 || c >= this.cells.length) return 'cell';
  var r = this.placeItem(battle, list[h], c);
  if (r === 'ok') list[h] = null;
  return r;
};

// 把一个备选物品放到格子 c 上。返回 'ok' 或失败原因。
Board.prototype.placeItem = function (battle, it, c) {
  var maxLv = this.cfg.eco.maxLevel, cur = this.cellUnit[c], u;
  if (it.kind === 'shovel') {
    if (this.cells[c] !== 0) return 'cell';
    this.cells[c] = 1;
    battle.emit({ t: 'shovel', b: this.idx, c: c });
    return 'ok';
  }
  // 备选栏里的兵都是 1 级，拖到同兵种的 1 级单位上即合成
  if (it.kind === 'troop' && cur && cur.kind === 'troop' && cur.type === it.type && cur.level === 1 && cur.level < maxLv) {
    cur.level += 1;
    battle.emit({ t: 'merge', b: this.idx, c: c, level: cur.level });
    return 'ok';
  }
  if (cur || this.cells[c] !== 1) return 'cell';
  u = { kind: it.kind, cell: c, level: 1 };
  if (it.kind === 'troop') u.type = it.type;
  else { u.hero = it.hero; u.charIdx = it.charIdx; }
  this.addUnit(u);
  battle.emit({ t: 'place', b: this.idx, c: c, kind: it.kind });
  if (it.kind === 'char') this.tryFormHero(battle);
  return 'ok';
};

// 把格子 f 上的单位拖到格子 c：空格就是移动；同兵种同等级就合成；否则两个单位交换位置。
Board.prototype.doMove = function (battle, f, c) {
  var n = this.cells.length;
  if (f === c || f < 0 || c < 0 || f >= n || c >= n) return 'cell';
  var u = this.cellUnit[f], cur = this.cellUnit[c], maxLv = this.cfg.eco.maxLevel;
  if (!u) return 'none';
  if (this.cells[c] === 0 || this.cells[c] === 2) return 'cell';
  if (!cur) {
    this.cellUnit[f] = null;
    this.cellUnit[c] = u;
    u.cell = c;
    battle.emit({ t: 'move', b: this.idx, f: f, c: c });
    if (u.kind === 'char') this.tryFormHero(battle);
    return 'ok';
  }
  if (u.kind === 'troop' && cur.kind === 'troop' && cur.type === u.type && cur.level === u.level && cur.level < maxLv) {
    this.removeUnit(u);
    cur.level += 1;
    battle.emit({ t: 'merge', b: this.idx, c: c, level: cur.level });
    return 'ok';
  }
  // 交换位置。棋盘摆满以后，靠换位把名字字调到一起。
  this.cellUnit[f] = cur;
  cur.cell = f;
  this.cellUnit[c] = u;
  u.cell = c;
  battle.emit({ t: 'move', b: this.idx, f: f, c: c, swap: true });
  if (u.kind === 'char' || cur.kind === 'char') this.tryFormHero(battle);
  return 'ok';
};

// 检查是否凑成了武将：名字里的每个字都在场上，后一个字在前一个字的右边或下边（像读书一样按顺序摆）。
// 凑成后这些字合成一个武将，放在第一个字的位置。
Board.prototype.tryFormHero = function (battle) {
  var heroes = this.cfg.units.HEROES, order = this.cfg.units.HERO_ORDER, k, s;
  for (k = 0; k < order.length; k++) {
    var H = order[k], len = heroes[H].name.length, chain = null, starts = this.charsOf(H, 0);
    for (s = 0; s < starts.length && !chain; s++) chain = this.extendChain(H, len, 1, [starts[s]]);
    if (!chain) continue;
    var cell = chain[0].cell, i;
    for (i = 0; i < chain.length; i++) this.removeUnit(chain[i]);
    var hero = this.addUnit({ kind: 'hero', hero: H, level: 1, cell: cell });
    hero.skillCd = heroes[H].skill.every || 0;
    battle.emit({ t: 'hero', b: this.idx, c: cell, hero: H });
    return true;
  }
  return false;
};

Board.prototype.charsOf = function (H, idx) {
  var r = [];
  for (var i = 0; i < this.units.length; i++) {
    var u = this.units[i];
    if (u.kind === 'char' && u.hero === H && u.charIdx === idx) r.push(u);
  }
  return r;
};

Board.prototype.extendChain = function (H, len, nextIdx, acc) {
  if (nextIdx >= len) return acc;
  var cols = this.map.cols, last = acc[acc.length - 1], cands = this.charsOf(H, nextIdx);
  for (var i = 0; i < cands.length; i++) {
    var u = cands[i];
    if (acc.indexOf(u) >= 0) continue;
    var dr = Math.floor(u.cell / cols) - Math.floor(last.cell / cols);
    var dc = (u.cell % cols) - (last.cell % cols);
    if (!((dr === 0 && dc === 1) || (dr === 1 && dc === 0))) continue;
    var r = this.extendChain(H, len, nextIdx + 1, acc.concat([u]));
    if (r) return r;
  }
  return null;
};

module.exports = { Board: Board, unitCode: unitCode, itemCode: itemCode };
