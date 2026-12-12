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
