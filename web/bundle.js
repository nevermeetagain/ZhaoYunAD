(function () {
'use strict';
var __m = {};
__m["src/ai/opponent.js"] = function (module, exports, require) {
'use strict';
// AI 对手。它和真人走同一条路：读棋盘、下命令。它从不直接改棋盘上的任何数据，
// 所以真人局、人机局、模拟器用的是同一套规则，AI 的行为也可以被原样回放。
var CHAR_RANGE = 1300;   // 给名字字挑位置时按近战射程估覆盖率

function AI(controller, cfg) {
  this.name = controller.difficulty;
  this.cfg = cfg.eco.ai[controller.difficulty] || cfg.eco.ai.normal;
}

// 每次决策按"铲子 → 名字字 → 合成 → 兵种字 → 征兵"的顺序考虑，最多下 maxCmds 条命令。
AI.prototype.decide = function (battle, bi) {
  var B = battle.boards[bi], cfg = this.cfg, rules = battle.cfg, maxLv = rules.eco.maxLevel;
  if (B.dead) return 0;
  if (B.aiRng.int(100) < cfg.idlePct) return 0;       // 偶尔走神，这是难度差异之一

  var issued = 0, reserved = {}, n = B.cells.length, i;

  function go(cmd) {
    battle.addCommand(bi, cmd);
    issued++;
    return issued < cfg.maxCmds;
  }
  // 本轮还没被占用的空格、没被占用的锁格
  function empties() {
    var r = [];
    for (var c = 0; c < n; c++) if (B.cells[c] === 1 && !B.cellUnit[c] && !reserved[c]) r.push(c);
    return r;
  }
  function lockeds() {
    var r = [];
    for (var c = 0; c < n; c++) if (B.cells[c] === 0 && !reserved[c]) r.push(c);
    return r;
  }
  function unlockedCount() {
    var k = 0;
    for (var c = 0; c < n; c++) if (B.cells[c] === 1) k++;
    return k;
  }
  function handWhere(pred) {
    for (var h = 0; h < B.hand.length; h++) if (B.hand[h] && pred(B.hand[h])) return h;
    return -1;
  }
  function unitWhere(pred) {
    for (var c = 0; c < n; c++) if (B.cellUnit[c] && pred(B.cellUnit[c])) return c;
    return -1;
  }
  // 选位置：带 sloppPct 的难度有一定概率随手乱放
  function pick(free, range, best) {
    if (cfg.sloppPct && B.aiRng.int(100) < cfg.sloppPct) return free[B.aiRng.int(free.length)];
    return battle.pickCell(free, range, best);
  }
  function put(src, h, cell) {
    reserved[cell] = true;
    return go({ t: 'place', src: src, h: h, c: cell });
  }

  // 1 铲子：格子不够时优先开地
  var more = true;
  if (unlockedCount() < cfg.targetCells) {
    var hs = handWhere(function (it) { return it.kind === 'shovel'; }), locked = lockeds();
    if (hs >= 0 && locked.length) more = put(0, hs, pick(locked, 1600, true));
  }

  // 2 名字字：先放"搭档已经在场上"的，再放"和字库里另一个字凑成一对"的。一次只放一个，
  //    因为命令要过两帧才落位，搭档得等下一次决策再贴着它放。
  if (more) {
    var free = empties();
    if (free.length) {
      var pickIdx = -1, nextTo = -1, after = true, k, other, ch, ch2, prev, nxt;
      for (i = 0; i < B.tray.length && pickIdx < 0; i++) {
        ch = B.tray[i];
        if (!ch) continue;
        prev = unitWhere(function (v) { return v.kind === 'char' && v.hero === ch.hero && v.charIdx === ch.charIdx - 1; });
        nxt = prev >= 0 ? -1 : unitWhere(function (v) { return v.kind === 'char' && v.hero === ch.hero && v.charIdx === ch.charIdx + 1; });
        if (prev >= 0 || nxt >= 0) { pickIdx = i; nextTo = prev >= 0 ? prev : nxt; after = prev >= 0; }
      }
      if (pickIdx < 0) {
        for (i = 0; i < B.tray.length && pickIdx < 0; i++) {
          ch2 = B.tray[i];
          if (!ch2) continue;
          for (k = 0; k < B.tray.length; k++) {
            other = B.tray[k];
            if (other && other !== ch2 && other.hero === ch2.hero && (other.charIdx === ch2.charIdx - 1 || other.charIdx === ch2.charIdx + 1)) pickIdx = i;
          }
        }
      }
      if (pickIdx >= 0) {
        var spot = -1;
        if (nextTo >= 0) {
          // 要放的字排在场上那个字的后面：放在它右边或下边；排在前面：放在它左边或上边
          var cols = B.map.cols, col = nextTo % cols, row = Math.floor(nextTo / cols), want = [];
          if (after) { if (col < B.map.cols - 1) want.push(nextTo + 1); if (row < B.map.rows - 1) want.push(nextTo + cols); }
          else { if (col > 0) want.push(nextTo - 1); if (row > 0) want.push(nextTo - cols); }
          for (k = 0; k < want.length && spot < 0; k++) if (free.indexOf(want[k]) >= 0) spot = want[k];
        }
        if (spot < 0) spot = pick(free, CHAR_RANGE, false);
        more = put(1, pickIdx, spot);
      }
    }
  }

  // 2b 场上两个名字字能凑成武将却没摆对位置：把后一个字挪到前一个字的右边或下边。
  //    那两个位置没有空格时，和其中的一个兵换位。
  if (more) {
    var heroes = rules.units.HEROES, order = rules.units.HERO_ORDER, cols = B.map.cols, moved = false;
    for (var hk = 0; hk < order.length && !moved; hk++) {
      var len = heroes[order[hk]].name.length;
      for (var ci = 0; ci < len - 1 && !moved; ci++) {
        var first = unitWhere(function (v) { return v.kind === 'char' && v.hero === order[hk] && v.charIdx === ci; });
        var second = unitWhere(function (v) { return v.kind === 'char' && v.hero === order[hk] && v.charIdx === ci + 1; });
        if (first < 0 || second < 0) continue;
        var col = first % cols, row = Math.floor(first / cols);
        if ((second === first + 1 && col < B.map.cols - 1) || second === first + cols) continue;
        var open = empties(), want = [], target = -1, q, w;
        if (col < B.map.cols - 1) want.push(first + 1);
        if (row < B.map.rows - 1) want.push(first + cols);
        for (q = 0; q < want.length && target < 0; q++) if (open.indexOf(want[q]) >= 0) target = want[q];
        for (q = 0; q < want.length && target < 0; q++) {
          w = B.cellUnit[want[q]];
          if (w && w.kind === 'troop') target = want[q];
        }
        if (target >= 0) {
          reserved[target] = true;
          more = go({ t: 'move', f: second, c: target });
          moved = true;
        }
      }
    }
  }

  // 3 合成：空格紧张时见对就合，否则只合 2 级以上的对
  if (more) {
    var tight = empties().length <= 1;
    for (i = 0; i < n && more; i++) {
      var u = B.cellUnit[i];
      if (!u || u.kind !== 'troop' || u.level >= maxLv) continue;
      var mate = -1, j;
      for (j = 0; j < n && mate < 0; j++) {
        var v = B.cellUnit[j];
        if (v && v !== u && v.kind === 'troop' && v.type === u.type && v.level === u.level) mate = j;
      }
      if (mate >= 0 && (tight || u.level >= 2)) more = go({ t: 'move', f: i, c: mate });
    }
  }

  // 4 兵种字（以及字库满了时落在备选栏里的名字字）
  for (i = 0; i < B.hand.length && more; i++) {
    var it = B.hand[i], free2 = empties();
    if (!it || !free2.length) continue;
    if (it.kind === 'troop') {
      var mateCell = unitWhere(function (v) { return v.kind === 'troop' && v.type === it.type && v.level === 1; });
      if (free2.length > 2 || mateCell < 0) more = put(0, i, pick(free2, rules.units.TROOPS[it.type].levels[0].range, true));
      else more = put(0, i, mateCell);
    } else if (it.kind === 'char') {
      more = put(0, i, pick(free2, CHAR_RANGE, false));
    }
  }

  // 5 征兵：手里没东西了，或者馒头充裕
  var cost = B.summonCost(), left = 0;
  for (i = 0; i < B.hand.length; i++) if (B.hand[i]) left++;
  left -= issued;
  if (more && (B.gold >= cost + cfg.summonReserve || (left <= 0 && B.gold >= cost))) go({ t: 'summon' });
  return issued;
};

module.exports = { AI: AI };

};
__m["src/config/economy.js"] = function (module, exports, require) {
'use strict';
// 经济与节奏参数。gold 在界面上叫"馒头"。
module.exports = {
  tickMs: 50,            // 一个逻辑帧多长
  inputDelayTicks: 2,    // 命令下达后隔几帧生效（联机时给网络留的余量）
  maxLevel: 5,           // 兵种最高等级
  startGold: 12,         // 开局馒头
  summonBaseCost: 5,     // 第 1 次征兵的馒头
  summonStepCost: 2,     // 每征兵一次，下一次贵多少
  adouHitGold: 10,       // 阿斗每被碰一下补多少馒头（"卖血"机制）
  adouHp: 5,             // 阿斗的命
  handSize: 5,           // 每次征兵出几个备选
  itemWeights: { troop: 76, shovel: 10, char: 14 },   // 备选里兵种字、铲子、武将名字字的出现比例
  traySize: 6,          // 字库有几个格子（名字字放这里，不会被征兵覆盖）
  partnerBiasPct: 65,    // 已经有某个武将的一个字时，抽名字字有多大概率（%）直接抽到它名字里的下一个字

  // AI 对手的两档难度。interval：多少帧决策一次；idlePct：走神的概率（%）；targetCells：最多解锁几个格子；
  // maxCmds：一次决策最多下几条命令；summonReserve：征兵时想留住的馒头；sloppPct：选位置时随手乱放的概率（%）。
  ai: {
    easy:   { interval: 60, idlePct: 25, targetCells: 8,  maxCmds: 1, summonReserve: 0, sloppPct: 40 },
    normal: { interval: 30, idlePct: 5,  targetCells: 12, maxCmds: 2, summonReserve: 4 }
  }
};

};
__m["src/config/enemies.js"] = function (module, exports, require) {
'use strict';
// 敌人与波次。speed：每逻辑帧前进的毫格数；adouDamage：碰到阿斗扣几条命；reward：击杀得到的馒头。
module.exports = {
  ENEMY_ORDER: ['bing', 'qi', 'dun', 'jiang'],
  ENEMIES: {
    bing:  { char: '兵', hp: 40,  speed: 33, adouDamage: 1, reward: 1 },
    qi:    { char: '骑', hp: 24,  speed: 56, adouDamage: 1, reward: 1 },
    dun:   { char: '盾', hp: 150, speed: 21, adouDamage: 1, reward: 2 },
    jiang: { char: '将', hp: 650, speed: 26, adouDamage: 2, reward: 10, elite: true }
  },
  WAVES: {
    count: 12,                 // 一共几波
    sizeBase: 4, sizeStep: 2,  // 第 w 波的敌人数 = sizeBase + sizeStep * w
    sizeCap: 24,
    hpStepPct: 14,             // 第 w 波的生命 = 基础生命 × (100 + 14 × (w - 1)) %
    spawnGapTicks: 20,         // 同一波里两只敌人的出生间隔
    waveGapTicks: 120,         // 上一波最后一只出生后，到下一波开始的间隔
    unlock: { qi: 3, dun: 5 }, // 第几波开始出现快马、盾兵
    eliteEvery: 5, eliteCount: 1, // 每 5 波在队尾加一个将领
    overtimeWaves: 6,        // 打完 12 波双方剩的命一样多时进入加时赛：最多再加几波。加时赛比的是清怪速度——
                             // 每一波谁先把怪清完谁赢。（试过"多加几波让谁先失守"和"突然死亡"，都还会大量平局：
                             // 双方面对的是同一批敌人，冲垮防线的往往是同一只最肉的敌将，两边会在同一帧失守。）
    overtimeGrowthPct: 120,  // 加时赛里敌人生命每一波涨到上一波的百分之多少（120 = 每波 ×1.2）
    overtimeGapTicks: 400,   // 常规最后一波出完，到加时赛第一波之间的时间（400 帧 = 20 秒），留出清场和宣布加时的空档
    firstWaveDelayTicks: 300   // 开局准备时间（300 帧 = 15 秒）。新手要读懂提示、学会拖字，给得太短会一上来就输
  }
};

};
__m["src/config/index.js"] = function (module, exports, require) {
'use strict';
// 配置入口。游戏里一切可调的数值都在这几张表里，改数值不需要改代码。
var units = require('./units.js');
var enemies = require('./enemies.js');
var maps = require('./maps.js');
var eco = require('./economy.js');

var CONFIG_VERSION = '0.1.0';

// 标出路线经过的格子（这些格子不能放单位）。路线由水平或垂直的线段首尾相连。
function markPathCells(map) {
  var cells = new Array(map.cols * map.rows), p, s, a, b, i;
  for (i = 0; i < cells.length; i++) cells[i] = false;
  for (p = 0; p < map.paths.length; p++) {
    var pts = map.paths[p];
    for (s = 0; s < pts.length - 1; s++) {
      a = pts[s]; b = pts[s + 1];
      // 线段经过的格子全部标为路径：起点向下取整，终点向上取整，被擦到一角的格子也算。
      if (a[0] === b[0]) {
        var col = Math.floor(a[0] / 1000);
        for (i = Math.max(0, Math.floor(Math.min(a[1], b[1]) / 1000)); i < Math.min(map.rows, Math.ceil(Math.max(a[1], b[1]) / 1000)); i++) cells[i * map.cols + col] = true;
      } else {
        var row = Math.floor(a[1] / 1000);
        for (i = Math.max(0, Math.floor(Math.min(a[0], b[0]) / 1000)); i < Math.min(map.cols, Math.ceil(Math.max(a[0], b[0]) / 1000)); i++) cells[row * map.cols + i] = true;
      }
    }
  }
  map.pathCells = cells;
}

var mapById = {};
maps.MAP_ORDER.forEach(function (id) {
  var map = maps.MAPS[id];
  markPathCells(map);
  var placeable = 0;
  for (var i = 0; i < map.pathCells.length; i++) if (!map.pathCells[i]) placeable++;
  map.placeable = placeable;
  mapById[id] = map;
});

module.exports = {
  version: CONFIG_VERSION,
  units: units,
  enemies: enemies,
  eco: eco,
  MAP_ORDER: maps.MAP_ORDER,
  MAPS: mapById
};

};
__m["src/config/maps.js"] = function (module, exports, require) {
'use strict';
// 地图表。坐标单位是毫格：格子 (c, r) 占 x∈[c*1000, (c+1)*1000)、y∈[r*1000, (r+1)*1000)。
// paths：敌人行走的路线，每条路线由一串水平或垂直相连的点组成；起点在棋盘上沿之外，终点在棋盘下沿。
// start：开局已解锁的 6 个格子，下标 = 行 * 列数 + 列。
// adou：阿斗的位置（敌人走到路线终点时算作碰到阿斗）。
module.exports = {
  MAP_ORDER: ['changban', 'chibi', 'julu'],
  MAPS: {
    changban: {
      id: 'changban', name: '长坂坡', cols: 5, rows: 7,
      paths: [[[2500, -400], [2500, 7000]]],
      start: [6, 8, 16, 18, 26, 28],
      adou: [2500, 6700]
    },
    chibi: {
      id: 'chibi', name: '赤壁', cols: 5, rows: 7,
      paths: [[[500, -400], [500, 2500], [4500, 2500], [4500, 4500], [500, 4500], [500, 7000]]],
      start: [6, 7, 8, 16, 17, 18],
      adou: [500, 6700]
    },
    julu: {
      id: 'julu', name: '巨鹿', cols: 5, rows: 7,
      paths: [[[1500, -400], [1500, 7000]], [[3500, -400], [3500, 7000]]],
      start: [2, 7, 10, 14, 17, 27],
      adou: [2500, 6700]
    }
  }
};

};
__m["src/config/units.js"] = function (module, exports, require) {
'use strict';
// 兵种与武将表。所有数值都是整数（规则见 docs/02-需求/21-核心循环与对战规则.md）。
// dmg：单次伤害；cd：攻击间隔（逻辑帧，1 帧 = 50 毫秒）；range：射程（毫格，1000 = 1 格）。
// 每升一级，伤害约为上一级的 1.7 倍。
module.exports = {
  TROOP_ORDER: ['dao', 'qiang', 'qi', 'gong'],
  TROOPS: {
    dao:   { char: '刀', attack: 'single', levels: [
      { dmg: 14, cd: 15, range: 1300 }, { dmg: 24, cd: 14, range: 1350 }, { dmg: 41, cd: 13, range: 1400 },
      { dmg: 70, cd: 12, range: 1450 }, { dmg: 119, cd: 11, range: 1500 } ] },
    qiang: { char: '枪', attack: 'pierce', pierce: 3, splash: 900, levels: [
      { dmg: 9, cd: 20, range: 2000 }, { dmg: 15, cd: 19, range: 2050 }, { dmg: 26, cd: 18, range: 2100 },
      { dmg: 44, cd: 17, range: 2150 }, { dmg: 75, cd: 16, range: 2200 } ] },
    qi:    { char: '骑', attack: 'splash', splash: 800, levels: [
      { dmg: 7, cd: 18, range: 1300 }, { dmg: 12, cd: 17, range: 1350 }, { dmg: 20, cd: 16, range: 1400 },
      { dmg: 34, cd: 15, range: 1450 }, { dmg: 58, cd: 14, range: 1500 } ] },
    gong:  { char: '弓', attack: 'single', levels: [
      { dmg: 8, cd: 10, range: 3000 }, { dmg: 14, cd: 10, range: 3050 }, { dmg: 24, cd: 9, range: 3150 },
      { dmg: 40, cd: 9, range: 3250 }, { dmg: 68, cd: 8, range: 3400 } ] }
  },

  // 武将：攻击沿用对应兵种的方式，另带一个技能。skill.kind 为 passive 时没有主动技能。
  HERO_ORDER: ['guanyu', 'zhangfei', 'zhaoyun', 'huangzhong', 'machao', 'liubei'],
  HEROES: {
    guanyu:     { name: '关羽', troop: 'dao',   dmg: 46, cd: 13, range: 1400,
                  skill: { name: '青龙偃月', kind: 'aoe',  every: 160, radius: 1500, mult: 4 } },
    zhangfei:   { name: '张飞', troop: 'qiang', dmg: 20, cd: 18, range: 2100,
                  skill: { name: '燕人咆哮', kind: 'stun', every: 200, radius: 2100, ticks: 30 } },
    zhaoyun:    { name: '赵云', troop: 'qi',    dmg: 28, cd: 16, range: 1400,
                  skill: { name: '七进七出', kind: 'aoe',  every: 180, radius: 2000, mult: 3 } },
    huangzhong: { name: '黄忠', troop: 'gong',  dmg: 30, cd: 9,  range: 3100,
                  skill: { name: '百步穿杨', kind: 'line', every: 140, width: 600, mult: 3, max: 5 } },
    machao:     { name: '马超', troop: 'qi',    dmg: 26, cd: 11, range: 1400,
                  skill: { name: '铁骑',     kind: 'passive' } },
    liubei:     { name: '刘备', troop: 'dao',   dmg: 30, cd: 14, range: 1350,
                  skill: { name: '仁德',     kind: 'gold', every: 120, amount: 6 } }
  }
};

};
__m["src/core/battle.js"] = function (module, exports, require) {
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

};
__m["src/core/board.js"] = function (module, exports, require) {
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

};
__m["src/core/checksum.js"] = function (module, exports, require) {
'use strict';
// 校验和（FNV-1a，只用整数运算）。用来判断两份模拟结果是否完全一致：
// 每隔若干帧把局面算成一个数，两边数字相同就说明没有分歧。
var FNV_OFFSET = 2166136261;

function fnvInt(h, v) {
  v = v | 0;
  h = (Math.imul(h ^ (v & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 8) & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 16) & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 24) & 0xff), 16777619)) >>> 0;
  return h;
}

module.exports = { fnvInt: fnvInt, FNV_OFFSET: FNV_OFFSET };

};
__m["src/core/replay.js"] = function (module, exports, require) {
'use strict';
// 回放：按记录的生效帧把命令原样注入，重现和原对局完全一样的过程。
// 用途：核对两台设备有没有算出不一样的结果（校验和）、复盘、排查问题。
var cfg = require('../config/index.js');
var Battle = require('./battle.js').Battle;

// replay 的结构见 Battle.prototype.getReplay。onTick 每推进一帧被调用一次。
function runReplay(replay, onTick) {
  var battle = new Battle(cfg, { seed: replay.seed, mapId: replay.mapId, controllers: replay.controllers });
  var next = 0, cmds = replay.cmds;
  while (!battle.ended && battle.tick < 40000) {
    while (next < cmds.length && cmds[next][0] <= battle.tick + 1) {
      battle.addCommand(cmds[next][1], cmds[next][2], cmds[next][0]);
      next++;
    }
    battle.step();
    if (onTick) onTick(battle);
  }
  return battle;
}

module.exports = { runReplay: runReplay };

};
__m["src/core/rng.js"] = function (module, exports, require) {
'use strict';
// 确定性随机数（mulberry32）。只用整数运算，同样的种子在任何设备上都得到同样的序列。
// 逻辑核心里禁止使用 JS 自带的随机数，一律用这里的 Rng。
function Rng(seed) {
  this.s = seed >>> 0;
}

Rng.prototype.next = function () {
  var t = (this.s = (this.s + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
};

// 0 到 n-1 之间的整数。用的是随机数的高位（生成器的低位质量较差，而取余数恰恰只用低位）。
// next() × n 在 n < 2^21 时是精确的整数运算，再除以 2^32 只是移动小数点，所以任何设备上结果都一样。
Rng.prototype.int = function (n) {
  return Math.floor(this.next() * n / 4294967296);
};

module.exports = { Rng: Rng };

};
__m["src/game.js"] = function (module, exports, require) {
'use strict';
// 游戏外壳：界面切换、触屏操作、固定节拍推进、把对局事件变成画面效果。
// 规则本身都在 core 里，这里只负责"什么时候推一帧"和"把命令递进去"。
var cfg = require('./config/index.js');
var Battle = require('./core/battle.js').Battle;
var layout = require('./render/layout.js');
var Draw = require('./render/draw.js').Draw;
var hints = require('./hints.js');
var save = require('./save.js');

var MAX_FX = 90;            // 同屏特效上限，防止越攒越多拖慢手机

function Game(platform) {
  this.p = platform;
  this.data = save.load(platform);
  this.canvas = platform.createCanvas();
  this.ctx = this.canvas.getContext('2d');
  this.draw = new Draw(platform);
  this.k = 1;               // 画布实际像素 / 设计宽度
  this.sx = 1;              // 屏幕逻辑像素 → 设计坐标 的换算比例
  this.L = null;            // 布局
  this.screen = 'home';     // home | battle
  this.overlay = 'home';    // home | help | pause | result | none
  this.helpBack = 'home';   // 关掉玩法说明后回到哪一层
  this.buttons = [];        // 当前这一层上的按钮，点击时用
  this.battle = null;
  this.match = null;        // 这一局的种子、地图、难度
  this.result = null;
  this.resultAt = 0;
  this.resultShown = false;
  this.acc = 0;             // 距离上一个逻辑帧过去的时间
  this.time = 0;
  this.last = platform.now();
  this.hidden = false;
  this.quiet = false;       // 快速推进时不产生画面效果
  this.touchId = null;
  this.drag = null;         // 正在拖的东西 { from, idx, x, y, sx, sy, moved, cell }
  this.selected = null;     // 轻点选中的东西 { from, idx }
  this.pickCur = null;      // 这一帧用于画提示的：正在拖的，或选中的
  this.fx = [];
  this.toastMsg = null;
  this.toastAt = 0;
  this.banner = null;
  this.bannerAt = 0;
  this.shake = [0, 0];      // 两块棋盘各自的震动强度
  var self = this;
  platform.onTouchStart(function (pts) { self.touchStart(pts && pts[0]); });
  platform.onTouchMove(function (pts) { self.touchMove(pts && pts[0]); });
  platform.onTouchEnd(function (pts) { self.touchEnd(pts && pts[0]); });
  platform.onTouchCancel(function () { self.drag = null; self.touchId = null; });
  platform.onShow(function () { self.hidden = false; self.last = platform.now(); });
  platform.onHide(function () {
    self.hidden = true;
    if (self.screen === 'battle' && self.overlay === 'none') self.overlay = 'pause';
  });
  platform.onResize(function () { self.resize(); });
  this.resize();
}

Game.prototype.start = function () {
  var self = this;
  if (this.p.setupShare) this.p.setupShare('守阿斗：文字合成守城，来比比谁守得久');
  // 先约下一帧再画这一帧：就算某一帧出错，循环也不会停
  function frame() { self.p.requestFrame(frame); self.frame(); }
  this.p.requestFrame(frame);
};

Game.prototype.resize = function () {
  var st = this.p.stage(), s = layout.W / st.width;
  this.canvas.width = Math.round(st.width * st.pixelRatio);
  this.canvas.height = Math.round(st.height * st.pixelRatio);
  if (this.p.fit) this.p.fit(this.canvas, st);
  this.k = this.canvas.width / layout.W;
  this.sx = s;
  this.L = layout.compute(this.canvas.height / this.k, st.safeTop * s, st.safeBottom * s);
  this.draw.setK(this.k);
};

// ---------- 主循环 ----------
Game.prototype.frame = function () {
  var now = this.p.now(), dt = now - this.last, n = 0;
  this.last = now;
  if (dt < 0) dt = 0;
  if (dt > 250) dt = 250;                       // 切到后台再回来：不要一口气补几百帧
  this.time += dt;
  if (this.screen === 'battle' && this.overlay === 'none' && !this.hidden && !this.battle.ended) {
    this.acc += dt;
    while (this.acc >= cfg.eco.tickMs && n < 5) { this.acc -= cfg.eco.tickMs; this.step(); n++; }
    if (n >= 5) this.acc = 0;                   // 机器跟不上就丢掉时间，不要越积越多
  }
  this.updateFx(dt);
  if (this.result && !this.resultShown && now >= this.resultAt) { this.resultShown = true; this.overlay = 'result'; }
  this.pickCur = this.drag && this.drag.moved ? this.drag : this.selected;
  this.render(this.battle && this.battle.ended ? 1 : this.acc / cfg.eco.tickMs);
};

Game.prototype.step = function () {
  var bt = this.battle, evs, i;
  bt.step();
  if (this.quiet) return;
  evs = bt.events;
  for (i = 0; i < evs.length; i++) this.onEvent(evs[i]);
  if (bt.ended) this.finish();
};

Game.prototype.render = function (alpha) {
  var ctx = this.ctx;
  ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
  this.draw.background(ctx, this.L);
  if (this.screen === 'home') {
    this.buttons = this.draw.home(ctx, this.L, this);
    if (this.overlay === 'help') this.buttons = this.draw.help(ctx, this.L, this);
  } else this.buttons = this.draw.battle(ctx, this.L, this, alpha);
};

// ---------- 画面效果 ----------
Game.prototype.addFx = function (f) {
  f.t = 0;
  if (this.fx.length >= MAX_FX) this.fx.shift();
  this.fx.push(f);
};
Game.prototype.updateFx = function (dt) {
  var fx = this.fx, keep = [], i;
  for (i = 0; i < fx.length; i++) { fx[i].t += dt; if (fx[i].t < fx[i].dur) keep.push(fx[i]); }
  this.fx = keep;
  this.shake[0] = Math.max(0, this.shake[0] - dt / 450);
  this.shake[1] = Math.max(0, this.shake[1] - dt / 450);
};
Game.prototype.toast = function (msg, ms) { this.toastMsg = msg; this.toastAt = this.time + (ms || 1600); };
Game.prototype.showBanner = function (msg, ms) { this.banner = msg; this.bannerAt = this.time + (ms || 1600); };

Game.prototype.onEvent = function (ev) {
  var b = ev.b, name;
  if (ev.t === 'shoot') {
    this.addFx({ k: 'shot', b: b, x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, mode: ev.mode, hero: !!ev.hero, dur: ev.hero ? 220 : 150 });
  } else if (ev.t === 'death') {
    this.addFx({ k: 'die', b: b, x: ev.x, y: ev.y, big: ev.k === 'jiang', dur: 320 });
  } else if (ev.t === 'merge') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: C_GOLD, dur: 340 });
  } else if (ev.t === 'shovel') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: C_GREEN, dur: 340 });
  } else if (ev.t === 'hero') {
    name = cfg.units.HEROES[ev.hero].name;
    this.match.heroes[b]++;
    this.addFx({ k: 'ring', b: b, c: ev.c, color: C_GOLD, big: 1, dur: 700 });
    if (b === 1) { this.toast('召唤武将「' + name + '」！', 1800); this.p.vibrate(); }
    else this.toast('对手召唤了「' + name + '」', 1400);
  } else if (ev.t === 'skill') {
    if (ev.k === 'aoe' || ev.k === 'stun') {
      this.addFx({ k: 'area', b: b, x: ev.x, y: ev.y, r: ev.r, color: ev.k === 'stun' ? 'rgba(47,111,208,0.22)' : 'rgba(184,50,39,0.22)', dur: 420 });
    } else if (ev.k === 'line') {
      this.addFx({ k: 'beam', b: b, x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, w: ev.w, dur: 260 });
    } else if (ev.k === 'gold') {
      this.addFx({ k: 'text', b: b, x: ev.x, y: ev.y, text: '+' + ev.n, dur: 800 });
    }
  } else if (ev.t === 'adou') {
    this.addFx({ k: 'adou', b: b, dur: 380 });
    this.shake[b] = 1;
    if (b === 1) this.toast('阿斗被碰到了！命 −' + cfg.enemies.ENEMIES[ev.k].adouDamage + '，补偿 ' + ev.g + ' 馒头', 1800);
  } else if (ev.t === 'overtime') {
    this.showBanner('命一样多，进入加时赛：每一波谁先把怪清完，谁就赢', 3200);
  } else if (ev.t === 'wave' && b === 1) {
    var count = cfg.enemies.WAVES.count;
    if (ev.n > count) { if (this.battle.phase === 2) this.showBanner('加时第 ' + (ev.n - count) + ' 波', 1500); }
    else this.showBanner(ev.n % cfg.enemies.WAVES.eliteEvery === 0 ? '第 ' + ev.n + ' 波 · 敌将来袭！' : '第 ' + ev.n + ' 波', 1500);
  }
};

// 波次的显示文字：常规是"3 / 12"，加时赛是"加时 1"
Game.prototype.waveText = function (B) {
  var n = cfg.enemies.WAVES.count;
  return B.wave > n ? '加时 ' + (B.wave - n) : B.wave + ' / ' + n;
};
var C_GOLD = '#c8922a', C_GREEN = '#3f9a52';

// ---------- 一局的开始与结束 ----------
Game.prototype.startMatch = function () {
  var t = this.p.now(), dbg = this.p.debugOptions ? this.p.debugOptions() : null, i;
  // 种子只在这里取一次（用的是真实时间）。取完之后整局都由种子决定，可以原样重演。
  var seed = ((Math.floor(t) % 1000000007) * 31 + this.data.plays * 7 + Math.floor((t % 1) * 1000)) >>> 0;
  if (!seed) seed = 1;
  var mapId = cfg.MAP_ORDER[seed % cfg.MAP_ORDER.length];
  if (dbg) { if (dbg.seed) seed = dbg.seed >>> 0; if (cfg.MAPS[dbg.map]) mapId = dbg.map; }
  var mine = dbg && dbg.auto ? { difficulty: 'normal' } : null;      // 调试用：让自己的棋盘也由电脑代打
  this.match = { seed: seed, mapId: mapId, difficulty: this.data.difficulty, heroes: [0, 0] };
  this.battle = new Battle(cfg, { seed: seed, mapId: mapId, controllers: [{ difficulty: this.data.difficulty }, mine] });
  var self = this;
  this.battle.onCommandResult = function (bi, cmd, ok, reason) {
    if (bi === 1 && !ok && !self.quiet) self.toast(self.reasonText(cmd, reason));
  };
  this.screen = 'battle';
  this.overlay = 'none';
  this.acc = 0;
  this.result = null;
  this.resultShown = false;
  this.fx.length = 0;
  this.drag = null;
  this.selected = null;
  this.toastMsg = null;
  this.banner = null;
  this.shake[0] = 0;
  this.shake[1] = 0;
  this.data.plays++;
  var first = !this.data.seenHelp;
  this.data.seenHelp = true;
  save.save(this.p, this.data);
  if (dbg && dbg.fast) {                      // 调试用：直接跳到第 N 帧
    this.quiet = true;
    for (i = 0; i < dbg.fast && !this.battle.ended; i++) this.battle.step();
    this.quiet = false;
    this.battle.events.length = 0;
  }
  if (this.battle.ended) this.finish();
  else if (this.battle.tick === 0) this.showBanner('敌人 ' + Math.round(cfg.enemies.WAVES.firstWaveDelayTicks * cfg.eco.tickMs / 1000) + ' 秒后来袭，先布好阵');
  if (first) { this.helpBack = 'none'; this.overlay = 'help'; }
};
Game.prototype.finish = function () {
  if (this.result) return;
  var bt = this.battle, r = bt.result, wave = Math.min(bt.boards[1].wave, cfg.enemies.WAVES.count);
  this.result = r;
  this.resultAt = this.p.now() + 1500;        // 稍等一下再弹结算，让最后一击的画面演完
  if (r.winner === 1) this.data.wins++;
  if (wave > this.data.bestWave) this.data.bestWave = wave;
  this.drag = null;
  this.selected = null;
  save.save(this.p, this.data);
  if (!this.quiet) this.showBanner(r.winner === 1 ? '胜利！' : r.winner === -1 ? '平局' : '阿斗被抢走了…', 1400);
};

Game.prototype.goHome = function () {
  this.screen = 'home';
  this.overlay = 'home';
  this.battle = null;
  this.result = null;
  this.fx.length = 0;
  this.drag = null;
  this.selected = null;
};

// ---------- 触屏 ----------
Game.prototype.isPicked = function (from, idx) {
  return !!(this.pickCur && this.pickCur.from === from && this.pickCur.idx === idx);
};

Game.prototype.touchStart = function (pt) {
  if (!pt) return;
  var x = pt.x * this.sx, y = pt.y * this.sx;
  this.touchId = pt.id;
  this.drag = null;
  if (this.screen !== 'battle' || this.overlay !== 'none') return;
  var L = this.L, B = this.battle.boards[1], i;
  for (i = 0; i < L.hand.length; i++) {
    if (B.hand[i] && layout.hitRect(L.hand[i], x, y)) { this.drag = { from: 0, idx: i, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 }; return; }
  }
  for (i = 0; i < L.tray.length; i++) {
    if (B.tray[i] && layout.hitRect(L.tray[i], x, y)) { this.drag = { from: 1, idx: i, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 }; return; }
  }
  var c = layout.hitCell(L.mine, x, y, this.battle.map);
  if (c >= 0 && B.cellUnit[c]) this.drag = { from: 2, idx: c, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 };
};

Game.prototype.touchMove = function (pt) {
  if (!pt || !this.drag || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx;
  this.drag.x = x;
  this.drag.y = y;
  if (!this.drag.moved && (Math.abs(x - this.drag.sx) > 10 || Math.abs(y - this.drag.sy) > 10)) this.drag.moved = true;
  this.drag.cell = this.drag.moved ? layout.hitCell(this.L.mine, x, y, this.battle.map) : -1;
};

Game.prototype.touchEnd = function (pt) {
  if (!pt || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx, d = this.drag, c;
  this.drag = null;
  this.touchId = null;
  if (this.screen !== 'battle' || this.overlay !== 'none') { this.tap(x, y); return; }
  if (d) {
    if (!d.moved) {                           // 轻点：选中或取消选中（点一下字，再点格子也行）
      this.selected = this.isPicked(d.from, d.idx) ? null : { from: d.from, idx: d.idx };
      return;
    }
    this.selected = null;
    c = layout.hitCell(this.L.mine, x, y, this.battle.map);
    if (c >= 0 && !(d.from === 2 && c === d.idx)) this.tryPlace(d.from, d.idx, c);
    return;
  }
  // 没按在字上：看是不是按钮，或者是"选中后再点的目标格"
  if (layout.hitRect(this.L.summon, x, y)) { this.doSummon(); return; }
  var P = this.L.pause, dx = x - P.x, dy = y - P.y, rr2 = (P.r + 12) * (P.r + 12);
  if (dx * dx + dy * dy < rr2) { this.overlay = 'pause'; return; }
  if (this.selected) {
    c = layout.hitCell(this.L.mine, x, y, this.battle.map);
    if (c >= 0 && !(this.selected.from === 2 && c === this.selected.idx)) this.tryPlace(this.selected.from, this.selected.idx, c);
    this.selected = null;
  }
};

Game.prototype.tryPlace = function (from, idx, c) {
  var tg = hints.targets(this.battle, { from: from, idx: idx });
  if (!tg || (!tg.soft[c] && !tg.gold[c])) { this.toast(this.rejectText(from, idx, c)); return; }
  if (from === 2) this.battle.addCommand(1, { t: 'move', f: idx, c: c });
  else this.battle.addCommand(1, { t: 'place', src: from, h: idx, c: c });
};

// 为什么放不了：在手指松开的那一刻就告诉玩家，不用等命令生效
Game.prototype.rejectText = function (from, idx, c) {
  var B = this.battle.boards[1];
  var item = from === 2 ? B.cellUnit[idx] : from === 1 ? B.tray[idx] : B.hand[idx];
  if (!item) return '';
  if (item.kind === 'shovel') return '铲子只能用在锁着的格子上';
  if (B.cells[c] === 2) return '路线上不能放字';
  if (B.cells[c] === 0) return '这个格子还锁着，要用铲子打开';
  if (B.cellUnit[c]) return '这里已经有字了：一样的字才能合在一起';
  return '这里放不了';
};

// 命令生效时才发现失败（很少见）用的简短提示
Game.prototype.reasonText = function (cmd, reason) {
  if (reason === 'gold') return '馒头不够';
  if (reason === 'none') return '这里已经空了';
  return '这里放不了';
};

Game.prototype.doSummon = function () {
  var B = this.battle.boards[1], cost = B.summonCost();
  if (this.battle.ended) return;
  if (B.gold < cost) { this.toast('馒头不够：征兵要 ' + cost + ' 个，现在只有 ' + B.gold + ' 个'); return; }
  this.selected = null;                       // 征兵会换掉整个备选栏
  this.battle.addCommand(1, { t: 'summon' });
};

// ---------- 按钮层 ----------
Game.prototype.tap = function (x, y) {
  var bs = this.buttons, i;
  for (i = 0; i < bs.length; i++) {
    if (layout.hitRect(bs[i], x, y)) { this.action(bs[i].id); return; }
  }
};

Game.prototype.action = function (id) {
  if (id === 'start' || id === 'restart') this.startMatch();
  else if (id === 'diff:easy' || id === 'diff:normal') { this.data.difficulty = id.slice(5); save.save(this.p, this.data); }
  else if (id === 'help') { this.helpBack = this.overlay; this.overlay = 'help'; }
  else if (id === 'closeHelp') {
    this.overlay = this.helpBack;
    // 开局先看说明的：关掉说明时重新提示一次，横幅刚才在说明底下已经播完了
    if (this.overlay === 'none' && this.battle && this.battle.tick === 0) this.showBanner('敌人 ' + Math.round(cfg.enemies.WAVES.firstWaveDelayTicks * cfg.eco.tickMs / 1000) + ' 秒后来袭，先布好阵');
  }
  else if (id === 'resume') { this.overlay = 'none'; this.last = this.p.now(); }
  else if (id === 'home') this.goHome();
};

module.exports = { Game: Game };

};
__m["src/hints.js"] = function (module, exports, require) {
'use strict';
// 只读的提示查询：名字字放到哪里能凑成武将、当前选中的东西能放到哪些格子。
// 只用来画提示、提前拦住明显无效的操作；真正的规则在 core/board.js，这里不改任何状态。
var cfg = require('./config/index.js');

// 把武将 H 的第 idx 个字放在 cell 上，从它往后能不能接齐（后一个字在前一个字的右边或下边）。
// skip：要当作"不在这里"的那个单位，比如正在被拖动的字自己。
function chainAfter(B, H, len, cell, idx, skip) {
  if (idx + 1 >= len) return true;
  var cols = B.map.cols, row = Math.floor(cell / cols), col = cell % cols, cands = [], i, u;
  if (col + 1 < cols) cands.push(cell + 1);
  if (row + 1 < B.map.rows) cands.push(cell + cols);
  for (i = 0; i < cands.length; i++) {
    u = B.cellUnit[cands[i]];
    if (u && u !== skip && u.kind === 'char' && u.hero === H && u.charIdx === idx + 1 && chainAfter(B, H, len, cands[i], idx + 1, skip)) return true;
  }
  return false;
}

function chainBefore(B, H, cell, idx, skip) {
  if (idx <= 0) return true;
  var cols = B.map.cols, row = Math.floor(cell / cols), col = cell % cols, cands = [], i, u;
  if (col > 0) cands.push(cell - 1);
  if (row > 0) cands.push(cell - cols);
  for (i = 0; i < cands.length; i++) {
    u = B.cellUnit[cands[i]];
    if (u && u !== skip && u.kind === 'char' && u.hero === H && u.charIdx === idx - 1 && chainBefore(B, H, cands[i], idx - 1, skip)) return true;
  }
  return false;
}

// 把名字字 (H, idx) 放到格子 cell 上，会不会立刻召唤出武将
function formsHero(B, H, idx, cell, skip) {
  var cur = B.cellUnit[cell];
  if (B.cells[cell] !== 1 || (cur && cur !== skip)) return false;
  return chainBefore(B, H, cell, idx, skip) && chainAfter(B, H, cfg.units.HEROES[H].name.length, cell, idx, skip);
}

// pick：{ from: 0 备选栏 | 1 字库 | 2 棋盘, idx }。
// 返回 { soft: {格子: true}, gold: {格子: true} }：soft 是可以放的位置，gold 是放了有额外好处的位置（合成、开格、凑成武将）。
function targets(battle, pick) {
  var B = battle.boards[1], soft = {}, gold = {}, item, c, cur;
  if (pick.from === 2) item = B.cellUnit[pick.idx];
  else if (pick.from === 1) item = B.tray[pick.idx];
  else item = B.hand[pick.idx];
  if (!item) return null;
  var maxLv = cfg.eco.maxLevel, onBoard = pick.from === 2, need = onBoard ? item.level : 1;
  for (c = 0; c < B.cells.length; c++) {
    if (onBoard && c === pick.idx) continue;
    cur = B.cellUnit[c];
    if (item.kind === 'shovel') {
      if (B.cells[c] === 0) gold[c] = true;
      continue;
    }
    if (B.cells[c] !== 1) continue;
    if (item.kind === 'troop') {
      if (cur && cur !== item) {
        if (cur.kind === 'troop' && cur.type === item.type && cur.level === need && cur.level < maxLv) gold[c] = true;
        else if (onBoard) soft[c] = true;                  // 棋盘上的字拖到别的字上 = 交换位置
      } else if (!cur) soft[c] = true;
    } else if (item.kind === 'char') {
      if (!cur) {
        if (formsHero(B, item.hero, item.charIdx, c, item)) gold[c] = true;
        else soft[c] = true;
      } else if (onBoard) {
        // 交换后：这个字到了 c，原来在 c 上的字到了它原来的位置
        if (formsHero(B, item.hero, item.charIdx, c, item) ||
            (cur.kind === 'char' && formsHero(B, cur.hero, cur.charIdx, pick.idx, cur))) gold[c] = true;
        else soft[c] = true;
      }
    } else if (!cur) soft[c] = true;
  }
  return { soft: soft, gold: gold };
}

module.exports = { targets: targets, formsHero: formsHero };

};
__m["src/main.js"] = function (module, exports, require) {
'use strict';
// 启动入口：选一个平台适配层，交给游戏外壳。微信和网页用同一份游戏代码。
var Game = require('./game.js').Game;

function boot(platform) {
  var game = new Game(platform);
  game.start();
  return game;
}

module.exports = {
  boot: boot,
  bootWechat: function () { return boot(new (require('./platform/wechat.js').WechatPlatform)()); },
  bootWeb: function () { return boot(new (require('./platform/web.js').WebPlatform)()); }
};

};
__m["src/platform/web.js"] = function (module, exports, require) {
'use strict';
// 平台适配层：网页。接口和 wechat.js 完全一样，用来在电脑浏览器里快速预览和自测。
// 微信小游戏正式运行时不使用这个文件。

function WebPlatform() {
  this._screen = null;
  this._resize = null;
}

WebPlatform.prototype.createCanvas = function () {
  if (!this._screen) {
    var c = document.createElement('canvas'), self = this;
    c.style.display = 'block';
    c.style.touchAction = 'none';
    document.body.appendChild(c);
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    document.body.style.background = '#2b2b2b';
    this._screen = c;
    window.addEventListener('resize', function () { if (self._resize) self._resize(); });
    document.addEventListener('visibilitychange', function () {
      if (self._vis) self._vis(document.visibilityState !== 'hidden');
    });
    this._bind(c);
  } else {
    return document.createElement('canvas');
  }
  return this._screen;
};

WebPlatform.prototype._bind = function (c) {
  var self = this;
  function pt(e) { var r = c.getBoundingClientRect(); return [{ x: e.clientX - r.left, y: e.clientY - r.top, id: e.pointerId }]; }
  c.addEventListener('pointerdown', function (e) { e.preventDefault(); if (self._down) self._down(pt(e)); });
  c.addEventListener('pointermove', function (e) { if (self._move) self._move(pt(e)); });
  c.addEventListener('pointerup', function (e) { if (self._up) self._up(pt(e)); });
  c.addEventListener('pointercancel', function (e) { if (self._cancel) self._cancel(pt(e)); });
  c.addEventListener('contextmenu', function (e) { e.preventDefault(); });
};

// 画布按手机的形状来：高度撑满窗口，宽度最多是高度的 0.47 倍（可用 #ar=0.5625 换成 16:9 的旧手机比例）。
WebPlatform.prototype.stage = function () {
  var h = window.innerHeight, m = /ar=([\d.]+)/.exec(window.location.hash), ar = m ? parseFloat(m[1]) : 0.47;
  return {
    width: Math.min(window.innerWidth, Math.round(h * ar)), height: h,
    pixelRatio: window.devicePixelRatio || 1,
    platform: 'web', benchmarkLevel: 50,
    safeTop: 0, safeBottom: 0
  };
};

WebPlatform.prototype.fit = function (c, st) {
  c.style.width = st.width + 'px';
  c.style.height = st.height + 'px';
  c.style.margin = '0 auto';                   // 窗口比手机宽时居中
};

// 调试开关：网址后面加 #seed=7&map=chibi&fast=3000&auto=1 可以复现某一局、直接跳到某一帧。
WebPlatform.prototype.debugOptions = function () {
  var out = {}, parts = window.location.hash.replace('#', '').split('&'), i, kv;
  for (i = 0; i < parts.length; i++) {
    kv = parts[i].split('=');
    if (kv[0]) out[kv[0]] = decodeURIComponent(kv[1] || '');
  }
  return out;
};

WebPlatform.prototype.now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };
WebPlatform.prototype.requestFrame = function (cb) { requestAnimationFrame(cb); };

WebPlatform.prototype.onTouchStart = function (cb) { this._down = cb; };
WebPlatform.prototype.onTouchMove = function (cb) { this._move = cb; };
WebPlatform.prototype.onTouchEnd = function (cb) { this._up = cb; };
WebPlatform.prototype.onTouchCancel = function (cb) { this._cancel = cb; };
WebPlatform.prototype.onShow = function (cb) { this._show = cb; };
WebPlatform.prototype.onHide = function (cb) { this._hide = cb; };
WebPlatform.prototype.onResize = function (cb) { this._resize = cb; };
WebPlatform.prototype._vis = function (visible) { if (visible) { if (this._show) this._show(); } else if (this._hide) this._hide(); };

WebPlatform.prototype.storageGet = function (key) {
  try { return window.localStorage.getItem(key); } catch (e) { return null; }
};
WebPlatform.prototype.storageSet = function (key, value) {
  try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
};

WebPlatform.prototype.vibrate = function () { /* 网页没有震动 */ };
WebPlatform.prototype.setupShare = function () { /* 网页没有分享 */ };

module.exports = { WebPlatform: WebPlatform };

};
__m["src/render/draw.js"] = function (module, exports, require) {
'use strict';
// 画面绘制："纸上写字"的风格。只读游戏状态，不改任何东西。
var cfg = require('../config/index.js');
var layout = require('./layout.js');
var hints = require('../hints.js');
var Glyphs = require('./glyph.js').Glyphs;

var C = {
  paper: '#f4ecd8', board: '#eee2c6', ink: '#201d1a', inkSoft: '#5a4f42', inkDim: '#8f8270',
  cell: '#fbf6e8', cellLine: '#9a8a6c', locked: '#d6c7a4', lockedInk: '#a89a78',
  path: '#dccba2', pathLine: 'rgba(90,79,66,0.4)',
  gold: '#c8922a', goldDeep: '#a8741c', red: '#b83227', redDeep: '#8c221a',
  enemy: '#33475b', white: '#fffdf6', dim: 'rgba(32,29,26,0.74)'
};
var LEVEL_COLOR = ['', '#8d8d8d', '#3f9a52', '#2f6fd0', '#8e44ad', '#d4a017'];
var DIFF_NAME = { easy: '简单', normal: '普通' };
var TWO_PI = 6.2832;

var HELP_LINES = [
  '敌人沿路往下走，碰到阿斗就扣命（敌将一次扣 2 条）。命扣完就输；撑过全部 12 波后比谁剩的命多；一样多就加时，每一波谁先把怪清完谁赢。',
  '点【征兵】花馒头抽字，一次把备选栏抽满。没放上阵的备选，下次征兵时会被换掉。',
  '把字拖到亮着的格子上阵。刀、弓打单个敌人；枪能穿透一串；骑是范围伤害。',
  '两个一样的字拖到一起就合成更高级，最高 5 级。把一个字拖到另一个不一样的字上，是交换位置。',
  '金色的字是武将的名字。按顺序摆：后一个字放在前一个字的右边或下边，就能召唤武将。拖动金色字时，发金光的格子就是能召唤的位置。',
  '金色的字不会作废：抽到就存进下面的【字库】，随时再拿出来用。',
  '【铲】拖到锁着的格子上可以打开新格子。阿斗每被碰一下会补偿 10 个馒头，打死敌人也有馒头。'
];
var HOME_LINES = [
  '敌人沿路去抢阿斗，命扣完就输',
  '点【征兵】抽字，拖到格子上阵',
  '相同的字叠在一起 → 升级',
  '金色的字按顺序摆 → 召唤武将',
  '和电脑各守一城，看谁守得久'
];

function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TWO_PI); }

function hasHero(B, H) {
  for (var i = 0; i < B.units.length; i++) if (B.units[i].kind === 'hero' && B.units[i].hero === H) return true;
  return false;
}
function hasChar(B, H, idx) {
  var i;
  for (i = 0; i < B.units.length; i++) if (B.units[i].kind === 'char' && B.units[i].hero === H && B.units[i].charIdx === idx) return true;
  for (i = 0; i < B.tray.length; i++) if (B.tray[i] && B.tray[i].hero === H && B.tray[i].charIdx === idx) return true;
  return false;
}
// 场上有几个武将（武将召唤出来就不会离场，所以场上数就是一共召唤了几个）
function heroCount(B) {
  var n = 0;
  for (var i = 0; i < B.units.length; i++) if (B.units[i].kind === 'hero') n++;
  return n;
}

// 射程：兵种按等级，武将用自己的射程，名字字没有射程
function rangeOf(u) {
  if (u.kind === 'hero') return cfg.units.HEROES[u.hero].range;
  if (u.kind === 'troop') return cfg.units.TROOPS[u.type].levels[u.level - 1].range;
  return 0;
}

function Draw(platform) {
  this.g = new Glyphs(platform);
  this.paras = {};
}
Draw.prototype.setK = function (k) { this.g.setK(k); };

// ---------- 文字 ----------
Draw.prototype.t = function (ctx, text, x, y, size, color, stroke) { this.g.text(ctx, text, x, y, size, color, stroke); };
// 一整行文字（整行缓存成一张图），align 为 'left' 时 x 是左端
Draw.prototype.line = function (ctx, text, x, y, size, color, align) {
  var g = this.g.get(text, size, color);
  ctx.drawImage(g.canvas, align === 'left' ? x : x - g.w / 2, y - g.h / 2, g.w, g.h);
};
// 会频繁变化的数字直接写，不进缓存（否则每来一个新数字就多存一张图）
Draw.prototype.dyn = function (ctx, text, x, y, size, color, align) {
  ctx.font = 'bold ' + Math.round(size) + 'px sans-serif';
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
};
// 一段按宽度自动折行的文字，返回行数
Draw.prototype.para = function (ctx, text, x, y, maxW, size, color, lineH) {
  var key = text + '|' + maxW + '|' + size, lines = this.paras[key], i, ch, cur = '';
  if (!lines) {
    lines = [];
    ctx.font = 'bold ' + Math.round(size) + 'px sans-serif';
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (cur && ctx.measureText(cur + ch).width > maxW) { lines.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) lines.push(cur);
    this.paras[key] = lines;
  }
  for (i = 0; i < lines.length; i++) this.line(ctx, lines[i], x, y + i * lineH, size, color, 'left');
  return lines.length;
};

Draw.prototype.background = function (ctx, L) {
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, L.W, L.H);
  ctx.fillStyle = 'rgba(200,146,42,0.07)';
  ctx.fillRect(0, 0, L.W, 6);
  ctx.fillRect(0, L.H - 6, L.W, 6);
};

Draw.prototype.shade = function (ctx, L) {
  ctx.fillStyle = C.dim;
  ctx.fillRect(0, 0, L.W, L.H);
};

// kind：primary 红底 / select 金底 / plain 白底 / ghost 透明白边
Draw.prototype.btn = function (ctx, r, label, kind, list, id) {
  var fill = kind === 'primary' ? C.red : kind === 'select' ? C.gold : kind === 'ghost' ? 'rgba(255,253,246,0.1)' : C.white;
  rr(ctx, r.x, r.y, r.w, r.h, 16);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = kind === 'ghost' ? C.white : C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  this.t(ctx, label, r.x + r.w / 2, r.y + r.h / 2 + 1, Math.min(32, r.h * 0.4), kind === 'plain' ? C.ink : C.white);
  if (list && id) list.push({ id: id, x: r.x, y: r.y, w: r.w, h: r.h });
  return r;
};

Draw.prototype.panel = function (ctx, L, h) {
  var x = 55, y = Math.max(L.safeTop + 20, (L.H - L.safeBottom - h) / 2);
  this.shade(ctx, L);
  rr(ctx, x, y, L.W - 110, h, 24);
  ctx.fillStyle = C.paper;
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  return { x: x, y: y, w: L.W - 110, h: h };
};

// ---------- 棋盘 ----------
Draw.prototype.path = function (ctx, rect, map, cell) {
  var p, i, pts, x, y;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = C.path;
  ctx.lineWidth = cell * 0.62;
  for (p = 0; p < map.paths.length; p++) {
    pts = map.paths[p];
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      x = layout.px(rect, pts[i][0]);
      y = layout.py(rect, pts[i][1]);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([cell * 0.2, cell * 0.26]);
  ctx.strokeStyle = C.pathLine;
  ctx.lineWidth = 2;
  for (p = 0; p < map.paths.length; p++) {
    pts = map.paths[p];
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      x = layout.px(rect, pts[i][0]);
      y = layout.py(rect, pts[i][1]);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
};

Draw.prototype.glow = function (ctx, cr, color, stroke) {
  rr(ctx, cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4, cr.w * 0.12);
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 3; ctx.stroke(); }
};

// 攻击范围预览：圆心是格子中心，半径是射程
Draw.prototype.range = function (ctx, rect, cell, r) {
  var cx = layout.px(rect, (cell % 5) * 1000 + 500), cy = layout.py(rect, Math.floor(cell / 5) * 1000 + 500);
  circle(ctx, cx, cy, r / 1000 * rect.cell);
  ctx.fillStyle = 'rgba(47,111,208,0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(47,111,208,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
};

Draw.prototype.adou = function (ctx, rect, battle, B) {
  var map = battle.map, cell = rect.cell, hp = cfg.eco.adouHp, i;
  // 阿斗画在路线终点上方一点，整个圆都落在棋盘里
  var x = layout.px(rect, map.adou[0]), y = layout.py(rect, Math.min(map.adou[1], 7000 - 440)), gap = cell * 0.2;
  circle(ctx, x, y, cell * 0.4);
  ctx.fillStyle = '#ffe9a8';
  ctx.fill();
  ctx.strokeStyle = C.goldDeep;
  ctx.lineWidth = Math.max(2, cell * 0.04);
  ctx.stroke();
  this.t(ctx, '阿斗', x, y + cell * 0.02, cell * 0.25, C.redDeep);
  for (i = 0; i < hp; i++) {
    circle(ctx, x - (hp - 1) * gap / 2 + i * gap, y - cell * 0.56, Math.max(3, cell * 0.065));
    ctx.fillStyle = i < B.adouHp ? C.red : 'rgba(32,29,26,0.15)';
    ctx.fill();
  }
};

Draw.prototype.unit = function (ctx, cr, u, game) {
  var s = cr.w, cx = cr.x + s / 2, cy = cr.y + s / 2, rules = cfg.units, lw = Math.max(2, s * 0.045), def, sk, bw;
  var picked = !!(game.pickCur && game.pickCur.from === 2 && game.pickCur.idx === u.cell);
  if (u.kind === 'hero') {
    def = rules.HEROES[u.hero];
    sk = def.skill;
    rr(ctx, cr.x + s * 0.06, cr.y + s * 0.06, s * 0.88, s * 0.88, s * 0.16);
    ctx.fillStyle = '#fff3cf';
    ctx.fill();
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = lw;
    ctx.stroke();
    this.t(ctx, def.name, cx, cy - s * 0.05, s * 0.31, C.redDeep);
    if (sk.kind !== 'passive') {                         // 技能冷却条
      bw = s * 0.6;
      ctx.fillStyle = 'rgba(32,29,26,0.15)';
      ctx.fillRect(cx - bw / 2, cr.y + s * 0.8, bw, Math.max(2, s * 0.05));
      ctx.fillStyle = C.gold;
      ctx.fillRect(cx - bw / 2, cr.y + s * 0.8, bw * (1 - u.skillCd / sk.every), Math.max(2, s * 0.05));
    }
  } else if (u.kind === 'char') {
    ctx.setLineDash([s * 0.1, s * 0.07]);
    rr(ctx, cr.x + s * 0.1, cr.y + s * 0.1, s * 0.8, s * 0.8, s * 0.14);
    ctx.fillStyle = 'rgba(200,146,42,0.14)';
    ctx.fill();
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.setLineDash([]);
    this.t(ctx, rules.HEROES[u.hero].name.charAt(u.charIdx), cx, cy, s * 0.46, C.goldDeep);
  } else {
    circle(ctx, cx, cy, s * 0.36);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.strokeStyle = LEVEL_COLOR[u.level] || C.ink;
    ctx.lineWidth = lw;
    ctx.stroke();
    this.t(ctx, rules.TROOPS[u.type].char, cx, cy + s * 0.01, s * 0.48, C.ink);
    circle(ctx, cx + s * 0.27, cy - s * 0.27, Math.max(6, s * 0.13));
    ctx.fillStyle = LEVEL_COLOR[u.level] || C.ink;
    ctx.fill();
    this.t(ctx, String(u.level), cx + s * 0.27, cy - s * 0.265, s * 0.18, C.white);
  }
  if (picked) this.glow(ctx, cr, 'rgba(200,146,42,0.25)', C.goldDeep);
};

Draw.prototype.enemy = function (ctx, rect, e, alpha, cell) {
  var def = cfg.enemies.ENEMIES[e.type], still = e.stun > 0;
  var ex = still ? e.x : e.px + (e.x - e.px) * alpha, ey = still ? e.y : e.py + (e.y - e.py) * alpha;
  var x = layout.px(rect, ex), y = layout.py(rect, ey), big = !!def.elite, size = cell * (big ? 0.58 : 0.42);
  if (y < rect.y - size) return;
  this.t(ctx, def.char, x, y, size, still ? C.goldDeep : (big ? C.redDeep : C.enemy), C.white);
  var bw = cell * (big ? 0.8 : 0.6), bh = Math.max(2, cell * 0.06), by = y - size * 0.64;
  ctx.fillStyle = 'rgba(32,29,26,0.35)';
  ctx.fillRect(x - bw / 2, by, bw, bh);
  ctx.fillStyle = big ? C.red : '#5aa84a';
  ctx.fillRect(x - bw / 2, by, bw * (e.hp / e.maxHp), bh);
};

// 一块棋盘：外框、路线、格子、阿斗、单位、敌人、特效
Draw.prototype.board = function (ctx, rect, battle, B, alpha, game) {
  var map = battle.map, cell = rect.cell, pad = Math.max(6, cell * 0.16), c, i, cr, u, k;
  var shake = game.shake[B.idx] > 0.02 ? game.shake[B.idx] * cell * 0.09 : 0;
  ctx.save();
  if (shake) ctx.translate(Math.round(Math.sin(game.time * 0.09) * shake), Math.round(Math.cos(game.time * 0.11) * shake));
  rr(ctx, rect.x - pad, rect.y - pad, rect.w + pad * 2, rect.h + pad * 2, cell * 0.22);
  ctx.fillStyle = B.dead ? '#e4d0c1' : C.board;
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.save();
  rr(ctx, rect.x, rect.y, rect.w, rect.h, cell * 0.08);
  ctx.clip();
  this.path(ctx, rect, map, cell);
  this.entries(ctx, rect, map, cell);
  for (c = 0; c < B.cells.length; c++) {
    if (map.pathCells[c]) continue;
    cr = layout.cellRect(rect, c, map);
    ctx.fillStyle = B.cells[c] === 0 ? C.locked : C.cell;
    ctx.fillRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
    ctx.strokeStyle = B.cells[c] === 0 ? 'rgba(154,138,108,0.35)' : 'rgba(154,138,108,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
    if (B.cells[c] === 0) this.t(ctx, '锁', cr.x + cr.w / 2, cr.y + cr.h / 2, cell * 0.27, C.lockedInk);
  }
  // 放置提示：绿色 = 可以放，金色 = 放了有额外好处（合成、开格、凑成武将）
  var pick = game.pickCur, tg = B.idx === 1 && pick ? hints.targets(battle, pick) : null, rng = 0;
  if (tg) {
    for (k in tg.soft) { cr = layout.cellRect(rect, +k, map); this.glow(ctx, cr, 'rgba(63,154,82,0.20)'); }
    for (k in tg.gold) { cr = layout.cellRect(rect, +k, map); this.glow(ctx, cr, 'rgba(200,146,42,' + (0.42 + Math.sin(game.time * 0.008) * 0.14).toFixed(3) + ')'); }
    var pu = pick.from === 2 ? B.cellUnit[pick.idx] : null, it = null;
    if (pu) rng = rangeOf(pu);
    else if (pick.cell >= 0) {
      it = pick.from === 1 ? B.tray[pick.idx] : B.hand[pick.idx];
      if (it && it.kind === 'troop') rng = rangeOf({ kind: 'troop', type: it.type, level: 1 });
    }
    if (rng) this.range(ctx, rect, pu ? pu.cell : pick.cell, rng);
  }
  this.adou(ctx, rect, battle, B);
  for (c = 0; c < B.cellUnit.length; c++) {
    u = B.cellUnit[c];
    if (u) { cr = layout.cellRect(rect, c, map); this.unit(ctx, cr, u, game); }
  }
  for (i = 0; i < B.enemies.length; i++) this.enemy(ctx, rect, B.enemies[i], alpha, cell);
  this.fxBoard(ctx, rect, game, B.idx);
  ctx.restore();
  ctx.restore();
};

// 这块棋盘上的特效。坐标存的是棋盘内的毫格，画的时候换算成屏幕位置
Draw.prototype.fxBoard = function (ctx, rect, game, bi) {
  var fx = game.fx, cell = rect.cell, i, f, p, r, cr, x1, y1, x2, y2, dx, dy;
  var X = function (v) { return layout.px(rect, v); };
  var Y = function (v) { return layout.py(rect, v); };
  for (i = 0; i < fx.length; i++) {
    f = fx[i];
    if (f.b !== bi) continue;
    p = f.t / f.dur;
    if (f.k === 'shot') {
      x1 = X(f.x1); y1 = Y(f.y1); x2 = X(f.x2); y2 = Y(f.y2);
      var a = p, b = Math.min(1, p + 0.35);
      ctx.strokeStyle = f.hero ? C.gold : 'rgba(32,29,26,0.75)';
      ctx.lineWidth = f.mode === 'single' ? 2 : 3;
      ctx.beginPath();
      ctx.moveTo(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a);
      ctx.lineTo(x1 + (x2 - x1) * b, y1 + (y2 - y1) * b);
      ctx.stroke();
    } else if (f.k === 'die') {
      r = cell * (0.2 + p * 0.35) * (f.big ? 1.8 : 1);
      circle(ctx, X(f.x), Y(f.y), r);
      ctx.strokeStyle = 'rgba(32,29,26,' + (0.6 * (1 - p)).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (f.k === 'ring') {
      cr = layout.cellRect(rect, f.c, game.battle.map);
      r = cell * (0.3 + p * 0.45) * (f.big ? 1.6 : 1);
      circle(ctx, cr.x + cr.w / 2, cr.y + cr.h / 2, r);
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (f.k === 'area') {
      r = f.r / 1000 * cell * (0.3 + p * 0.7);
      circle(ctx, X(f.x), Y(f.y), r);
      ctx.fillStyle = f.color;
      ctx.fill();
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (f.k === 'beam') {
      dx = X(f.x2) - X(f.x);
      dy = Y(f.y2) - Y(f.y);
      ctx.save();
      ctx.translate(X(f.x), Y(f.y));
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = 'rgba(200,146,42,' + (0.55 * (1 - p)).toFixed(3) + ')';
      ctx.fillRect(0, -f.w / 2000 * cell, Math.sqrt(dx * dx + dy * dy) * Math.min(1, p * 3 + 0.3), f.w / 1000 * cell);
      ctx.restore();
    } else if (f.k === 'text') {
      this.t(ctx, f.text, X(f.x), Y(f.y) - p * cell * 0.8, cell * 0.3, C.goldDeep);
    } else if (f.k === 'adou') {
      ctx.fillStyle = 'rgba(184,50,39,' + (0.28 * (1 - p)).toFixed(3) + ')';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
  }
};

// ---------- 两侧信息与底部操作区 ----------
// 屏幕高的时候：武将榜横着排在两块棋盘之间
Draw.prototype.heroListH = function (ctx, r, B) {
  var order = cfg.units.HERO_ORDER, cy = r.y + r.h / 2, x = r.x + 86, slot = (r.w - 86) / order.length, i, k, def, got, own, sx;
  this.t(ctx, '武将榜', r.x + 30, cy, 19, C.inkSoft);
  for (i = 0; i < order.length; i++) {
    def = cfg.units.HEROES[order[i]];
    got = hasHero(B, order[i]);
    sx = x + i * slot;
    if (got) { rr(ctx, sx + 2, cy - 23, slot - 6, 46, 8); ctx.fillStyle = 'rgba(200,146,42,0.2)'; ctx.fill(); }
    this.t(ctx, def.name, sx + 24, cy, 20, got ? C.goldDeep : C.ink);
    for (k = 0; k < def.name.length; k++) {
      own = !got && hasChar(B, order[i], k);
      circle(ctx, sx + 52 + k * 24, cy, 9);
      ctx.fillStyle = own ? C.gold : 'rgba(255,253,246,0.7)';
      ctx.fill();
      ctx.strokeStyle = own ? C.goldDeep : C.cellLine;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      this.t(ctx, def.name.charAt(k), sx + 52 + k * 24, cy + 1, 12, own ? C.white : C.inkDim);
    }
  }
};

// 屏幕不高的时候：武将榜竖着排在自己棋盘左边
Draw.prototype.heroListV = function (ctx, r, B) {
  var order = cfg.units.HERO_ORDER, rowH = Math.min(44, (r.h - 40) / order.length), y = r.y, i, k, def, cy, own, got;
  this.t(ctx, '武将榜', r.x + 34, y + 12, 20, C.inkSoft);
  y += 34;
  if (rowH < 26) return;                                  // 屏幕太矮就只留标题
  for (i = 0; i < order.length; i++) {
    def = cfg.units.HEROES[order[i]];
    got = hasHero(B, order[i]);
    cy = y + i * rowH + rowH / 2;
    if (got) { rr(ctx, r.x, cy - rowH / 2 + 3, r.w - 4, rowH - 6, 8); ctx.fillStyle = 'rgba(200,146,42,0.2)'; ctx.fill(); }
    this.t(ctx, def.name, r.x + 36, cy, 21, got ? C.goldDeep : C.ink);
    for (k = 0; k < def.name.length; k++) {
      own = !got && hasChar(B, order[i], k);
      circle(ctx, r.x + 86 + k * 28, cy, 10);
      ctx.fillStyle = own ? C.gold : 'rgba(255,253,246,0.7)';
      ctx.fill();
      ctx.strokeStyle = own ? C.goldDeep : C.cellLine;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      this.t(ctx, def.name.charAt(k), r.x + 86 + k * 28, cy + 1, 13, own ? C.white : C.inkDim);
    }
  }
};

// 自己这边的状态（棋盘左侧）：阿斗还剩几条命、召唤了几个武将
Draw.prototype.myStatus = function (ctx, r, B, game) {
  var x = r.x + r.w / 2, y = r.y + 4, hp = cfg.eco.adouHp, i;
  this.t(ctx, '命', x, y + 12, 20, C.inkSoft);
  for (i = 0; i < hp; i++) {
    circle(ctx, x, y + 44 + i * 26, 9);
    ctx.fillStyle = i < B.adouHp ? C.red : 'rgba(32,29,26,0.12)';
    ctx.fill();
  }
  this.t(ctx, '武将', x, y + 204, 20, C.inkSoft);
  this.dyn(ctx, String(heroCount(B)), x, y + 236, 24, C.ink);
};

Draw.prototype.stats = function (ctx, r, B, game) {
  var x = r.x + r.w / 2, y = r.y + 4;
  this.t(ctx, '馒头', x, y + 12, 20, C.inkSoft);
  this.dyn(ctx, String(B.gold), x, y + 50, 40, C.goldDeep);
  this.t(ctx, '波次', x, y + 100, 20, C.inkSoft);
  this.dyn(ctx, game.waveText(B), x, y + 132, 24, C.ink);
  this.t(ctx, '击杀', x, y + 180, 20, C.inkSoft);
  this.dyn(ctx, String(B.kills), x, y + 212, 24, C.ink);
};

Draw.prototype.slot = function (ctx, r, empty, selected) {
  rr(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.fillStyle = empty ? 'rgba(255,253,246,0.35)' : C.white;
  ctx.fill();
  if (empty) {
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = C.cellLine;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ctx.strokeStyle = C.inkSoft;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (selected) { ctx.strokeStyle = C.goldDeep; ctx.lineWidth = 4; ctx.stroke(); }
};

// 备选栏 / 字库里的一个物品。small：字库里的小格子
Draw.prototype.item = function (ctx, r, it, small) {
  var s = r.w, cx = r.x + s / 2, cy = r.y + s * 0.4;
  if (it.kind === 'troop') this.t(ctx, cfg.units.TROOPS[it.type].char, cx, cy, s * 0.5, C.ink);
  else if (it.kind === 'shovel') this.t(ctx, '铲', cx, cy, s * 0.48, '#7a5a3a');
  else {
    this.t(ctx, cfg.units.HEROES[it.hero].name.charAt(it.charIdx), cx, cy, s * 0.46, C.goldDeep);
    this.t(ctx, cfg.units.HEROES[it.hero].name, cx, r.y + s - (small ? 9 : 11), small ? 14 : 16, C.inkSoft);
  }
};

// 字库右边的操作提示，随当前选中的东西变化
Draw.prototype.hintText = function (ctx, r, game) {
  var lines, pick = game.pickCur, B = game.battle.boards[1], it, i;
  if (!pick) lines = ['拖到亮格子上阵', '一样的字叠在一起升级', '金色字按顺序摆放', '（右或下）召唤武将'];
  else {
    it = pick.from === 2 ? B.cellUnit[pick.idx] : pick.from === 1 ? B.tray[pick.idx] : B.hand[pick.idx];
    if (it && it.kind === 'shovel') lines = ['铲子：拖到锁着的格子', '可以打开新格子'];
    else if (it && it.kind === 'char') lines = ['「' + cfg.units.HEROES[it.hero].name + '」的名字字', '拖到金光格子里', '就能召唤武将'];
    else if (it) lines = [cfg.units.TROOPS[it.type].char + '：拖到绿格子上阵', '拖到同一样的字上升级'];
  }
  ctx.font = 'bold 17px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.inkSoft;
  for (i = 0; i < lines.length; i++) ctx.fillText(lines[i], r.x, r.y + 10 + i * 21);
};

Draw.prototype.hud = function (ctx, L, game) {
  var B = game.battle.boards[1], i, r, it;
  var cost = B.summonCost(), ok = B.gold >= cost && !game.battle.ended;
  r = L.summon;
  rr(ctx, r.x, r.y, r.w, r.h, 16);
  ctx.fillStyle = ok ? C.red : '#b3a68c';
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  this.t(ctx, '征兵', r.x + r.w / 2, r.y + 33, 38, C.white);
  this.t(ctx, cost + ' 馒头', r.x + r.w / 2, r.y + 73, 19, C.white);
  for (i = 0; i < L.hand.length; i++) {
    r = L.hand[i];
    it = B.hand[i];
    this.slot(ctx, r, !it, game.isPicked(0, i));
    if (it) this.item(ctx, r, it, 0);
  }
  this.t(ctx, '字库', 54, L.tray[0].y + L.tray[0].h / 2, 20, C.inkSoft);
  for (i = 0; i < L.tray.length; i++) {
    r = L.tray[i];
    it = B.tray[i];
    this.slot(ctx, r, !it, game.isPicked(1, i));
    if (it) this.item(ctx, r, it, 1);
  }
  this.hintText(ctx, L.hint, game);
};

// 手指底下跟着走的那个字，画在手指上方，免得被手指挡住
Draw.prototype.dragGhost = function (ctx, L, game) {
  var d = game.drag;
  if (!d || !d.moved) return;
  var B = game.battle.boards[1], it = d.from === 2 ? B.cellUnit[d.idx] : d.from === 1 ? B.tray[d.idx] : B.hand[d.idx];
  if (!it) return;
  var s = L.hand[0].w * 1.1, r = { x: d.x - s / 2, y: d.y - s - 16, w: s, h: s };
  ctx.save();
  ctx.globalAlpha = 0.92;
  this.slot(ctx, r, 0, 1);
  this.item(ctx, r, it, 0);
  ctx.restore();
};

Draw.prototype.pauseBtn = function (ctx, L) {
  var P = L.pause;
  circle(ctx, P.x, P.y, P.r);
  ctx.fillStyle = 'rgba(255,253,246,0.9)';
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.fillRect(P.x - 9, P.y - 11, 6, 22);
  ctx.fillRect(P.x + 3, P.y - 11, 6, 22);
};

// 中间的横幅（波次、胜负）和下面一行小字（操作提示、出错原因）
Draw.prototype.banner = function (ctx, L, game) {
  var m = L.mid, now = game.time, left, by = m.h > 80 ? 22 : 18;
  if (game.banner && now < game.bannerAt) {
    left = game.bannerAt - now;
    ctx.globalAlpha = left < 300 ? left / 300 : 1;
    this.t(ctx, game.banner, L.W / 2, m.y + by, 30, C.ink, C.paper);
    ctx.globalAlpha = 1;
  }
  if (game.toastMsg && now < game.toastAt) {
    left = game.toastAt - now;
    ctx.globalAlpha = left < 300 ? left / 300 : 1;
    this.t(ctx, game.toastMsg, L.W / 2, m.y + by + 24, 18, C.redDeep, C.paper);
    ctx.globalAlpha = 1;
  }
  // 加时赛：两边各自清完没有（加时赛开始前的空档里还没开打，不显示）
  var bt = game.battle;
  if (bt && bt.phase === 2 && bt.boards[1].wave > bt.waveCount && !(game.banner && now < game.bannerAt)) {
    var w = bt.boards[1].wave, done0 = bt.boards[0].clearTick[w] !== undefined, done1 = bt.boards[1].clearTick[w] !== undefined;
    this.dyn(ctx, done0 ? '对手：已清完' : '对手：清怪中…', 118, m.y + by, 19, C.inkSoft);
    this.dyn(ctx, done1 ? '我：已清完' : '我：清怪中…', L.W - 118, m.y + by, 19, done1 ? C.red : C.inkSoft);
  }
};

// 敌人从哪里进来：每条路线的入口画一个红色小箭头
Draw.prototype.entries = function (ctx, rect, map, cell) {
  var p, x;
  ctx.fillStyle = C.red;
  for (p = 0; p < map.paths.length; p++) {
    x = layout.px(rect, map.paths[p][0][0]);
    ctx.beginPath();
    ctx.moveTo(x - cell * 0.13, rect.y + 2);
    ctx.lineTo(x + cell * 0.13, rect.y + 2);
    ctx.lineTo(x, rect.y + cell * 0.22);
    ctx.closePath();
    ctx.fill();
  }
};

// ---------- 整屏 ----------
Draw.prototype.battle = function (ctx, L, game, alpha) {
  var battle = game.battle, map = battle.map, o = L.opp, opp = battle.boards[0];
  this.line(ctx, map.name, 24, L.safeTop + 44, 26, C.ink, 'left');
  this.line(ctx, '电脑 · ' + DIFF_NAME[game.match.difficulty], 24, L.safeTop + 76, 18, C.inkSoft, 'left');
  this.t(ctx, '对手', o.x - 74, o.y + o.h / 2 - 15, 20, C.inkSoft);
  this.line(ctx, '命 ' + opp.adouHp, o.x - 74, o.y + o.h / 2 + 15, 22, C.ink, 'center');
  this.t(ctx, '波次', o.x + o.w + 62, o.y + o.h / 2 - 15, 18, C.inkSoft);
  this.dyn(ctx, game.waveText(opp), o.x + o.w + 62, o.y + o.h / 2 + 15, 22, C.ink);
  this.board(ctx, o, battle, opp, alpha, game);
  this.board(ctx, L.mine, battle, battle.boards[1], alpha, game);
  if (L.strip) {
    this.heroListH(ctx, L.strip, battle.boards[1]);
    this.myStatus(ctx, L.left, battle.boards[1], game);
  } else this.heroListV(ctx, L.left, battle.boards[1]);
  this.stats(ctx, L.right, battle.boards[1], game);
  this.hud(ctx, L, game);
  this.pauseBtn(ctx, L);
  this.dragGhost(ctx, L, game);
  this.banner(ctx, L, game);
  return this.overlay(ctx, L, game);
};

Draw.prototype.home = function (ctx, L, game) {
  var d = game.data, W = L.W, cx = W / 2, buttons = [], r, i, h = L.H - L.safeBottom;
  // 内容整体上下居中：屏幕越高，越要往下挪，不然下面空一大片
  var y = L.safeTop + 34 + Math.max(0, Math.floor((h - L.safeTop - 960) / 2));
  this.t(ctx, '守阿斗', cx, y + 66, 104, C.ink);
  this.t(ctx, '文字合成 · 守城对战', cx, y + 146, 28, C.inkSoft);
  r = { x: 55, y: y + 190, w: W - 110, h: 236 };
  rr(ctx, r.x, r.y, r.w, r.h, 18);
  ctx.fillStyle = 'rgba(255,253,246,0.72)';
  ctx.fill();
  ctx.strokeStyle = C.inkSoft;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  for (i = 0; i < HOME_LINES.length; i++) this.line(ctx, HOME_LINES[i], cx, r.y + 30 + i * 42, 23, C.ink, 'center');
  y = r.y + r.h + 30;
  this.t(ctx, '电脑对手', cx, y + 4, 20, C.inkSoft);
  this.btn(ctx, { x: cx - 216, y: y + 24, w: 206, h: 62 }, '简单', d.difficulty === 'easy' ? 'select' : 'plain', buttons, 'diff:easy');
  this.btn(ctx, { x: cx + 10, y: y + 24, w: 206, h: 62 }, '普通', d.difficulty === 'normal' ? 'select' : 'plain', buttons, 'diff:normal');
  y += 112;
  this.btn(ctx, { x: cx - 210, y: y, w: 420, h: 104 }, '开始', 'primary', buttons, 'start');
  y += 134;
  this.btn(ctx, { x: cx - 150, y: y, w: 300, h: 64 }, '玩法说明', 'plain', buttons, 'help');
  y += 110;
  if (d.plays > 0) {
    this.dyn(ctx, '已玩 ' + d.plays + ' 局 · 赢了 ' + d.wins + ' 局 · 最远坚持到第 ' + d.bestWave + ' 波', cx, y, 19, C.inkSoft);
    y += 34;
  }
  this.t(ctx, '原型版本 · 暂定名 · 无广告无内购', cx, h - 26, 17, C.inkDim);
  return buttons;
};

Draw.prototype.help = function (ctx, L, game) {
  var buttons = [], p = this.panel(ctx, L, Math.min(L.H - L.safeTop - L.safeBottom - 60, 760));
  var y = p.y + 44, i, n;
  this.t(ctx, '怎么玩', L.W / 2, y, 40, C.ink);
  y += 44;
  for (i = 0; i < HELP_LINES.length; i++) {
    this.t(ctx, String(i + 1), p.x + 36, y + 13, 22, C.goldDeep);
    n = this.para(ctx, HELP_LINES[i], p.x + 62, y + 13, p.w - 62 - 34, 21, C.ink, 30);
    y += n * 30 + 12;
  }
  this.btn(ctx, { x: L.W / 2 - 210, y: p.y + p.h - 118, w: 420, h: 84 }, '知道了', 'primary', buttons, 'closeHelp');
  return buttons;
};

Draw.prototype.pause = function (ctx, L, game) {
  var buttons = [], p = this.panel(ctx, L, 470), cx = L.W / 2, y = p.y + 70;
  this.t(ctx, '暂停', cx, y, 44, C.ink);
  y += 56;
  this.btn(ctx, { x: cx - 210, y: y, w: 420, h: 76 }, '继续', 'primary', buttons, 'resume');
  y += 96;
  this.btn(ctx, { x: cx - 210, y: y, w: 420, h: 62 }, '玩法说明', 'plain', buttons, 'help');
  y += 78;
  this.btn(ctx, { x: cx - 210, y: y, w: 200, h: 62 }, '重新开始', 'plain', buttons, 'restart');
  this.btn(ctx, { x: cx + 10, y: y, w: 200, h: 62 }, '回主页', 'plain', buttons, 'home');
  return buttons;
};

Draw.prototype.result = function (ctx, L, game) {
  var r = game.result, me = game.battle.boards[1], buttons = [], p = this.panel(ctx, L, 520), cx = L.W / 2, i;
  var win = r.winner === 1, tie = r.winner === -1, y = p.y + 78, count = cfg.enemies.WAVES.count;
  var endWave = r.wave || 0, wave = Math.min(endWave, count), secs = Math.floor(r.tick * cfg.eco.tickMs / 1000);
  var sub;
  if (r.reason === 'race') sub = tie ? '加时赛里每一波都和对手同时清完，不分胜负' : win ? '加时赛：你比对手先把怪清完了' : '加时赛：对手比你先把怪清完了';
  else if (r.reason === 'clear') sub = tie ? '双方都守住了全部波次，剩下的命一样多' : win ? '双方都守住了全部波次，你剩下的命更多' : '双方都守住了全部波次，但对手剩下的命更多';
  else if (game.battle.phase === 2) sub = tie ? '加时赛里两个阿斗同时被抢走了' : win ? '加时赛里对手的阿斗先被抢走了' : '加时赛里你的阿斗先被抢走了';
  else sub = tie ? '两个阿斗同时被抢走了' : win ? '对手的阿斗先被抢走了' : '阿斗被抢走了';
  this.t(ctx, win ? '胜利' : tie ? '平局' : '惜败', cx, y, 72, win ? C.red : C.ink);
  y += 62;
  this.t(ctx, sub, cx, y, 22, C.inkSoft);
  y += 44;
  var rows = [
    '用时  ' + Math.floor(secs / 60) + ' 分 ' + (secs % 60) + ' 秒',
    '打到  ' + (endWave > count ? '加时赛第 ' + (endWave - count) + ' 波' : '第 ' + wave + ' / ' + count + ' 波'),
    '召唤武将  ' + heroCount(me) + ' 个',
    '击杀敌人  ' + me.kills + ' 个'
  ];
  for (i = 0; i < rows.length; i++) { this.dyn(ctx, rows[i], cx, y + i * 40, 24, C.ink); }
  this.btn(ctx, { x: cx - 215, y: p.y + p.h - 124, w: 205, h: 84 }, '再来一局', 'primary', buttons, 'restart');
  this.btn(ctx, { x: cx + 10, y: p.y + p.h - 124, w: 205, h: 84 }, '回主页', 'plain', buttons, 'home');
  return buttons;
};

Draw.prototype.overlay = function (ctx, L, game) {
  if (game.overlay === 'home') return this.home(ctx, L, game);
  if (game.overlay === 'help') return this.help(ctx, L, game);
  if (game.overlay === 'pause') return this.pause(ctx, L, game);
  if (game.overlay === 'result') return this.result(ctx, L, game);
  return [];
};

module.exports = { Draw: Draw, C: C };

};
__m["src/render/glyph.js"] = function (module, exports, require) {
'use strict';
// 文字缓存：每个字每种样式只画一次，存成小图，之后直接贴图。
// 这个游戏的单位、敌人都是汉字，同屏几十上百个，每帧重新写一遍文字在中低端手机上会掉帧。

function Glyphs(platform) {
  this.p = platform;
  this.cache = {};
  this.k = 2;                                  // 放大倍数：按屏幕实际像素渲染，保证清晰
  this.mctx = platform.createCanvas().getContext('2d');
}

Glyphs.prototype.setK = function (k) {
  k = Math.max(1, Math.min(3, Math.round(k * 2) / 2));
  if (k !== this.k) { this.k = k; this.cache = {}; }
};

// 取（或生成）一张文字小图。text 会按 size 号粗体字、居中画在图上。
Glyphs.prototype.get = function (text, size, color, stroke) {
  var k = this.k;
  size = Math.round(size);                     // 同一个字号只存一张图
  var key = text + '|' + size + '|' + color + '|' + (stroke || '');
  var g = this.cache[key];
  if (g) return g;
  var m = this.mctx, font = 'bold ' + Math.round(size * k) + 'px sans-serif';
  m.font = font;
  var w = Math.ceil(m.measureText(text).width) + Math.ceil(8 * k);
  var h = Math.ceil(size * 1.4 * k);
  var c = this.p.createCanvas();
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  var x = c.getContext('2d');
  x.font = font;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  if (stroke) {
    x.lineJoin = 'round';
    x.lineWidth = Math.max(2, Math.round(size * 0.16 * k));
    x.strokeStyle = stroke;
    x.strokeText(text, w / 2, h / 2);
  }
  x.fillStyle = color;
  x.fillText(text, w / 2, h / 2);
  g = { canvas: c, w: w / k, h: h / k };
  this.cache[key] = g;
  return g;
};

// 以 (x, y) 为中心写一段文字
Glyphs.prototype.text = function (ctx, text, x, y, size, color, stroke) {
  var g = this.get(text, size, color, stroke);
  ctx.drawImage(g.canvas, x - g.w / 2, y - g.h / 2, g.w, g.h);
};

module.exports = { Glyphs: Glyphs };

};
__m["src/render/layout.js"] = function (module, exports, require) {
'use strict';
// 画面布局。横向固定按 750 个设计单位计算，纵向随屏幕高矮伸缩，所以普通手机、全面屏手机和电脑窗口都能用。
var W = 750;

function compute(H, safeTop, safeBottom) {
  var cols = 5, rows = 7;
  var hudH = 200, padTop = 30, padBottom = 14, gap = 14;
  var top = safeTop + padTop, bottom = H - safeBottom - padBottom;
  var avail = bottom - top - hudH;                 // 两块棋盘和中间信息带一共能用的高度
  var maxCellW = Math.floor((W - 290) / cols);     // 两侧各留一条放信息
  var midH = 56;
  var room = avail - midH - gap * 2;               // 扣掉中间带和间距，剩给两块棋盘
  // 上方是对手的棋盘（约占三分之一），下方是自己的棋盘
  var oppCell = Math.max(26, Math.min(Math.floor(room * 0.33 / rows), Math.floor(maxCellW * 0.64)));
  var myCell = Math.max(34, Math.min(Math.floor((room - oppCell * rows) / rows), maxCellW));
  var myRoom = room - oppCell * rows;
  var tall = myRoom - myCell * rows > 170;         // 全面屏手机：高度有富余
  if (tall) {
    midH = 112;                                    // 中间放得下一条横向的武将榜
    myCell = Math.max(myCell, Math.min(118, Math.floor((myRoom - 56 - 114) / rows)));   // 富余的高度换成更大的棋盘
  }
  var opp = { cell: oppCell, w: oppCell * cols, h: oppCell * rows };
  var mine = { cell: myCell, w: myCell * cols, h: myCell * rows };
  var extra = Math.max(0, avail - opp.h - mine.h - midH - gap * 2);       // 用不完的高度分给间距
  opp.x = (W - opp.w) / 2;
  opp.y = top + Math.floor(extra * 0.2);
  mine.x = (W - mine.w) / 2;
  mine.y = opp.y + opp.h + gap + midH + Math.floor(extra * 0.8);
  var mid = { x: 0, y: opp.y + opp.h + gap, w: W, h: midH };
  var strip = tall ? { x: 14, y: mid.y + 58, w: W - 28, h: mid.h - 58 } : null;   // 横向武将榜

  // 底部操作区：第一行是征兵按钮和备选栏，第二行是字库和提示
  var hudY = bottom - hudH;
  var hs = 98, hg = 10, i;
  var hand = [];
  for (i = 0; i < 5; i++) hand.push({ x: 176 + i * (hs + hg), y: hudY, w: hs, h: hs });
  var summon = { x: 22, y: hudY, w: 142, h: hs };
  var ts = 68, tg = 8, tray = [];
  var trayX = 22 + 70;
  for (i = 0; i < 6; i++) tray.push({ x: trayX + i * (ts + tg), y: hudY + hs + 12, w: ts, h: ts });
  var hint = { x: tray[5].x + ts + 18, y: hudY + hs + 12, w: W - (tray[5].x + ts + 18) - 22, h: ts };

  var pause = { x: W - 44, y: safeTop + 46, r: 26 };
  var left = { x: 14, y: mine.y, w: mine.x - 28, h: mine.h };
  var right = { x: mine.x + mine.w + 14, y: mine.y, w: W - mine.x - mine.w - 28, h: mine.h };
  return { W: W, H: H, safeTop: safeTop, safeBottom: safeBottom, opp: opp, mine: mine, mid: mid, strip: strip,
    hand: hand, tray: tray, summon: summon, hint: hint, pause: pause, left: left, right: right };
}

// 格子在屏幕上的位置
function cellRect(rect, c, map) {
  var col = c % map.cols, row = Math.floor(c / map.cols);
  return { x: rect.x + col * rect.cell, y: rect.y + row * rect.cell, w: rect.cell, h: rect.cell };
}

// 棋盘内的坐标（毫格）换算成屏幕坐标
function px(rect, v) { return rect.x + v / 1000 * rect.cell; }
function py(rect, v) { return rect.y + v / 1000 * rect.cell; }

function hitRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }

function hitCell(rect, x, y, map) {
  var col = Math.floor((x - rect.x) / rect.cell), row = Math.floor((y - rect.y) / rect.cell);
  if (col < 0 || col >= map.cols || row < 0 || row >= map.rows) return -1;
  return row * map.cols + col;
}

module.exports = { compute: compute, cellRect: cellRect, px: px, py: py, hitRect: hitRect, hitCell: hitCell, W: W };

};
__m["src/save.js"] = function (module, exports, require) {
'use strict';
// 本地存档：设置和战绩。带版本号，版本对不上时不读旧数据，避免用错结构把游戏弄崩。
var KEY = 'zyad_save';
var VERSION = 1;

function defaults() {
  return { v: VERSION, difficulty: 'easy', seenHelp: false, plays: 0, wins: 0, bestWave: 0 };
}

function load(platform) {
  var raw = platform.storageGet(KEY), data;
  if (!raw) return defaults();
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return defaults(); }
  if (!data || data.v !== VERSION) return defaults();
  var out = defaults(), k;
  for (k in out) if (data[k] !== undefined && typeof data[k] === typeof out[k]) out[k] = data[k];
  if (out.difficulty !== 'easy' && out.difficulty !== 'normal') out.difficulty = 'easy';
  return out;
}

function save(platform, data) {
  return platform.storageSet(KEY, JSON.stringify(data));
}

module.exports = { load: load, save: save, KEY: KEY, VERSION: VERSION };

};
var __c = {};
function __resolve(from, req) {
  if (req.charAt(0) !== ".") return __m[req] ? req : null;
  var parts = (from.slice(0, from.lastIndexOf("/") + 1) + req).split("/"), stack = [], i, p;
  for (i = 0; i < parts.length; i++) {
    p = parts[i];
    if (!p || p === ".") continue;
    if (p === "..") stack.pop(); else stack.push(p);
  }
  var id = stack.join("/");
  if (__m[id]) return id;
  if (__m[id + ".js"]) return id + ".js";
  if (__m[id + "/index.js"]) return id + "/index.js";
  return null;
}
function __load(id) {
  if (__c[id]) return __c[id].exports;
  var m = { exports: {} };
  __c[id] = m;
  __m[id](m, m.exports, function (req) {
    var r = __resolve(id, req);
    if (!r) throw new Error("找不到模块：" + req + "（来自 " + id + "）");
    return __load(r);
  });
  return m.exports;
}
__load("src/main.js").bootWeb();
})();
