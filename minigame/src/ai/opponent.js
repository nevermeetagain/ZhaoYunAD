'use strict';
// 电脑对手。和真人走同一条路：读棋盘、下命令，从不直接改棋盘数据。
// 每次决策先拿一份棋盘副本，在副本上用同一份规则代码预演；预演不通的命令不会发出去。
// 这样电脑下的命令一定合法，而且同一局可以原样重演。
var Rng = require('../core/rng.js').Rng;

var DUMMY = { emit: function () {} };

function AI(controller, cfg) {
  this.name = controller.difficulty;
  this.cfg = cfg.eco.ai[controller.difficulty] || cfg.eco.ai.normal;
}

function tryCmd(B, cmd) {
  if (cmd.t === 'place') return B.doPlace(DUMMY, cmd.h, cmd.c);
  if (cmd.t === 'move') return B.doMove(DUMMY, cmd.f, cmd.c);
  if (cmd.t === 'back') return B.doBack(DUMMY, cmd.f, cmd.h);
  if (cmd.t === 'summon') return B.doSummon(DUMMY);
  if (cmd.t === 'train') return B.doTrain(DUMMY);
  if (cmd.t === 'farmer') return B.doFarmer(DUMMY, cmd.c);
  return 'none';
}

AI.prototype.decide = function (battle, bi) {
  var R = battle.boards[bi], cfg = this.cfg, rules = battle.cfg, names = rules.units.NAMES, maxLv = rules.eco.maxLevel;
  if (R.dead) return 0;
  if (R.aiRng.int(100) < cfg.idlePct) return 0;

  var B = R.clone(), issued = 0, n = B.cells.length, cols = B.map.cols, h, c, i, j;
  B.rng = new Rng(R.rng.s);
  B.aiRng = new Rng(R.aiRng.s);

  function go(cmd) {
    if (tryCmd(B, cmd) !== 'ok') return false;
    battle.addCommand(bi, cmd);
    issued++;
    return issued < cfg.maxCmds;
  }
  function empties() {
    var r = [], x;
    for (x = 0; x < n; x++) if (B.buildable(x) && !B.cellUnit[x]) r.push(x);
    return r;
  }
  function wastes() {
    var r = [], x;
    for (x = 0; x < n; x++) if (B.mine(x) && B.cells[x] === 1) r.push(x);
    return r;
  }
  function benchWhere(pred) {
    for (var x = 0; x < B.bench.length; x++) if (B.bench[x] && pred(B.bench[x])) return x;
    return -1;
  }
  function benchCount() {
    var k = 0, x;
    for (x = 0; x < B.bench.length; x++) if (B.bench[x]) k++;
    return k;
  }
  function unitWhere(pred) {
    var x;
    for (x = 0; x < n; x++) if (B.cellUnit[x] && B.cellUnit[x].cell === x && pred(B.cellUnit[x])) return x;
    return -1;
  }
  function charAt(x) { var u = B.cellUnit[x]; return u && u.kind === 'char' ? u.ch : ''; }
  // 找一个能给两个字并排的位置。返回 {a: 放第一个字的格, b: 第二个字应该放的格}
  function pairSpot(chA, chB) {
    var free = empties(), k, cell, right, down;
    for (k = 0; k < free.length; k++) {
      cell = free[k];
      right = cell + 1;
      down = cell + cols;
      if (cell % cols < cols - 1 && B.buildable(right) && !B.cellUnit[right]) return { a: cell, b: right };
      if (Math.floor(down / cols) < B.map.rows && B.buildable(down) && !B.cellUnit[down]) return { a: cell, b: down };
    }
    return null;
  }

  var more = true;

  // 1 凑武将：征兵栏里两个字能拼成两字名，就并排放下（一次最多下两条命令）
  if (more) {
    var h1, h2, ca, cb, spot;
    for (h1 = 0; h1 < B.bench.length && more; h1++) {
      ca = B.bench[h1];
      if (!ca || ca.kind !== 'char') continue;
      for (h2 = 0; h2 < B.bench.length && more; h2++) {
        if (h2 === h1) continue;
        cb = B.bench[h2];
        if (!cb || cb.kind !== 'char' || !names[ca.ch + cb.ch]) continue;
        if (B.hasHero(names[ca.ch + cb.ch])) continue;
        spot = pairSpot(ca.ch, cb.ch);
        if (!spot) continue;
        if (go({ t: 'place', h: h1, c: spot.a })) {
          // 第一个字放好了，第二个字放到旁边
          more = go({ t: 'place', h: h2, c: spot.b });
        }
      }
    }
  }

  // 2 场上有落单的字：把搭档放到它旁边（左、右、上、下）
  if (more && issued < cfg.maxCmds) {
    var placed = false;
    for (h = 0; h < B.bench.length && more && !placed; h++) {
      var card = B.bench[h];
      if (!card || card.kind !== 'char') continue;
      for (c = 0; c < n && more && !placed; c++) {
        var mateCh = charAt(c);
        if (!mateCh || mateCh === card.ch) continue;
        var opts = [];
        if (names[card.ch + mateCh] && !B.hasHero(names[card.ch + mateCh])) {
          if (c % cols > 0) opts.push(c - 1);
          if (c - cols >= 0) opts.push(c - cols);
        }
        if (names[mateCh + card.ch] && !B.hasHero(names[mateCh + card.ch])) {
          if (c % cols < cols - 1) opts.push(c + 1);
          if (c + cols < n) opts.push(c + cols);
        }
        for (i = 0; i < opts.length; i++) {
          if (!B.buildable(opts[i]) || B.cellUnit[opts[i]]) continue;
          if (go({ t: 'place', h: h, c: opts[i] })) placed = true;
          break;
        }
      }
    }
  }

  // 3 棋盘上的同级小兵先合成（2026-12-28 审查 C6：AI 之前只合征兵栏，不合并棋盘上的两只，
  //   导致格子被 1 级兵占满、武将和升级都出不来；先合并棋盘上的同级同种兵，腾格子也提等级）
  if (more && issued < cfg.maxCmds) {
    var bmerged = false, cA, cB;
    for (cA = 0; cA < n && more && !bmerged; cA++) {
      var ua = B.cellUnit[cA];
      if (!ua || ua.kind !== 'troop' || ua.level >= maxLv || !B.buildable(cA)) continue;
      for (cB = cA + 1; cB < n && more && !bmerged; cB++) {
        var ub = B.cellUnit[cB];
        if (!ub || ub.kind !== 'troop' || ub.type !== ua.type || ub.level !== ua.level || ub.level >= maxLv) continue;
        if (go({ t: 'move', f: cA, c: cB })) bmerged = true;
      }
    }
  }

  // 3 格子满了：先合成同级小兵，再铲荒地
  if (more && empties().length === 0) {
    var merged = false;
    for (h = 0; h < B.bench.length && more && !merged; h++) {
      var it0 = B.bench[h];
      if (!it0 || it0.kind !== 'troop') continue;
      var buddy = unitWhere(function (x) { return x.kind === 'troop' && x.type === it0.type && x.level === it0.level && x.level < maxLv; });
      if (buddy >= 0) { if (go({ t: 'place', h: h, c: buddy })) merged = true; }
    }
    if (more && !merged) {
      var hs = benchWhere(function (x) { return x.kind === 'shovel'; }), ws = wastes(), dig = -1, best = -1, sc;
      for (i = 0; i < ws.length; i++) {
        sc = battle.coverage(bi, ws[i], 'dao') + battle.coverage(bi, ws[i], 'gong');
        if (sc > best) { best = sc; dig = ws[i]; }
      }
      if (hs >= 0 && dig >= 0) go({ t: 'place', h: hs, c: dig });
    }
  }

  // 3.5 手里有铲子、场上有荒地：偶尔先挖开一块（荒地是死格，挖开能多放单位）
  if (more && issued < cfg.maxCmds) {
    var hs1 = benchWhere(function (x) { return x.kind === 'shovel'; }), ws1 = wastes(), dig1 = -1, best1 = -1, sc1;
    if (hs1 >= 0 && ws1.length && B.aiRng.int(100) < 40) {
      for (i = 0; i < ws1.length; i++) {
        sc1 = battle.coverage(bi, ws1[i], 'dao') + battle.coverage(bi, ws1[i], 'gong');
        if (sc1 > best1) { best1 = sc1; dig1 = ws1[i]; }
      }
      if (dig1 >= 0) more = go({ t: 'place', h: hs1, c: dig1 });
    }
  }

  // 4 上阵：小兵放到最能打到敌人路线的空格；名字字在空格宽裕时才拿出来
  if (more && issued < cfg.maxCmds) {
    var free = empties();
    for (h = 0; h < B.bench.length && more; h++) {
      var it = B.bench[h];
      if (!it) continue;
      if (it.kind === 'troop') {
        if (!free.length) continue;
        var buddy2 = unitWhere(function (x) { return x.kind === 'troop' && x.type === it.type && x.level === it.level && x.level < maxLv; });
        if (free.length <= 1 && buddy2 >= 0) { more = go({ t: 'place', h: h, c: buddy2 }); continue; }
        more = go({ t: 'place', h: h, c: battle.pickCell(bi, free, it.type, true) });
        free = empties();
      } else if (it.kind === 'char' && (free.length >= 2 || benchCount() >= B.bench.length)) {
        more = go({ t: 'place', h: h, c: battle.pickCell(bi, free, 'dao', false) });
        free = empties();
      }
    }
    // 空着两个以上的格子、馒头也宽裕时，放一个农民（2026-12-21 农民暂不做，farmerOpen=false 关闭）
    if (more && rules.eco.farmerOpen && free.length >= 3 && B.gold >= rules.eco.farmerCost + 20 && B.aiRng.int(100) < 35) {
      go({ t: 'farmer', c: battle.pickCell(bi, free, 'dao', false) });
    }
  }

  // 5 征兵：馒头够（留一点余量）或者征兵栏空了
  if (more) {
    var cost = B.summonCost();
    if (B.gold >= cost + cfg.summonReserve || (benchCount() === 0 && B.gold >= cost)) go({ t: 'summon' });
  }
  return issued;
};

module.exports = { AI: AI };
