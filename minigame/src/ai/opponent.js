'use strict';
// 电脑对手。和真人走同一条路：读棋盘、下命令，从不直接改棋盘数据。
// 每次决策先拿一份棋盘副本，在副本上用同一份规则代码预演；预演不通的命令不会发出去。
// 这样电脑下的命令一定合法，而且同一局可以原样重演。
// 2026-12-31 v0.6.75（配合 85 号文档「每局 3~4 将、20~30 波」的节奏改造）：
//   改之前电脑有三个毛病，直接导致它一局常常 0 个武将、馒头堆到 300 多不花：
//   ① 征兵栏 5 格全是凑不成的名字字、棋盘又没有空格、手里没铲子时，它既不能征兵也不能落牌，彻底卡死；
//   ② 场上两个能成将的散字没挨着，它不会挪过去拼；手里和场上能凑对的字，它先扔到空格里占着位置；
//   ③ 同名多出来的字不会喂给已有武将升级（同字吃字），只会一直占着征兵栏。
//   现在：先拼将（栏里配对 → 场上散字挪一起 → 把字补到场上搭档旁边 → 多余的字喂给已有武将升级），
//   铲子到手就挖，名字字只在「放下去马上成将」或「栏满 / 有能打的兵且马上要征兵时腾栏」才落地，真卡死了才卖一个最低级小兵腾格子。
// 2026-12-31 v0.6.76（用户裁决「搭档偏置不合理，最多改到 10%~20%」，名字字搭档偏置 95→20）：
//   偏置一降，一手 5 个字全是凑不成的名字字成了常态，旧逻辑还有两个洞：
//   ① 场上一个能打的单位都没有（attackers()===0）、栏里全字时，旧条件「空地宽裕就落地」会把字直接铺到场上占格，
//      三波就被打死；现在只有「栏满 / 有能打的单位且马上要征兵」才把字铺场上；
//   ② 一手全是字时没有兵可杀 → 拿不到击杀馒头 → 没钱征兵，死锁；新增第 4.7 步「开局兜底」：
//      场上没兵可打、栏里也没小兵时，把栏里的字/铲子先铺到场上再卖掉一个（优先卖凑不成将的名字字）换钱征兵；
//   ③ 场上散字配对时 `pairSpot` 改为在所有能并排的位置里选「两个字的覆盖格数之和最大」的那一对，
//      不再取第一个能拼的位置（拼完更靠近敌人，打得更早）。
//   电脑仍只走合法命令，不改规则、不改确定性。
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
  if (cmd.t === 'sell') return B.doSell(DUMMY, cmd.c);
  if (cmd.t === 'farmer') return B.doFarmer(DUMMY, cmd.c);
  return 'none';
}

AI.prototype.decide = function (battle, bi) {
  var R = battle.boards[bi], cfg = this.cfg, rules = battle.cfg, names = rules.units.NAMES, maxLv = rules.eco.maxLevel;
  var heroCap = rules.units.heroMaxLevel || {};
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
  // 场上能打的单位数（小兵或武将）：名字字不能攻击，只算材料
  function attackers() {
    var k = 0, x, u;
    for (x = 0; x < n; x++) {
      u = B.cellUnit[x];
      if (u && u.cell === x && (u.kind === 'troop' || u.kind === 'hero')) k++;
    }
    return k;
  }
  function charAt(x) { var u = B.cellUnit[x]; return u && u.kind === 'char' ? u.ch : ''; }
  // 找一个能给两个字并排的位置。返回 {a: 放第一个字的格, b: 第二个字应该放的格}
  // 2026-12-31：在能并排的空格里挑「两格加起来能打到路线最多」的那一对。
  //   以前直接取第一个能并排的位置，开局可能把唯一的武将放到打不到敌人的角落里，三只怪漏过去就没了三颗心。
  function pairSpot(chA, chB) {
    var free = empties(), k, cell, right, down, best = null, bestScore = -1, sc;
    for (k = 0; k < free.length; k++) {
      cell = free[k];
      right = cell + 1;
      down = cell + cols;
      if (cell % cols < cols - 1 && B.buildable(right) && !B.cellUnit[right]) {
        sc = battle.coverage(bi, cell, 'dao') + battle.coverage(bi, right, 'dao');
        if (sc > bestScore) { bestScore = sc; best = { a: cell, b: right }; }
      }
      if (Math.floor(down / cols) < B.map.rows && B.buildable(down) && !B.cellUnit[down]) {
        sc = battle.coverage(bi, cell, 'dao') + battle.coverage(bi, down, 'dao');
        if (sc > bestScore) { bestScore = sc; best = { a: cell, b: down }; }
      }
    }
    return best;
  }
  // 把名字字 ch 放到哪个空格，能马上和旁边的散字拼成（还没成型的）两字武将；找不到返回 -1。
  // 两字名有顺序：ch 在前要挨在搭档左边或上边，ch 在后要挨在右边或下边（和 tryFormHero 的读法一致）。
  function joinCellFor(ch) {
    var x, mch, id, cand, k;
    for (x = 0; x < n; x++) {
      mch = charAt(x);
      if (!mch || mch === ch) continue;
      cand = [];
      id = names[ch + mch];
      if (id && !B.hasHero(id)) {
        if (x % cols > 0) cand.push(x - 1);
        if (x - cols >= 0) cand.push(x - cols);
      }
      id = names[mch + ch];
      if (id && !B.hasHero(id)) {
        if (x % cols < cols - 1) cand.push(x + 1);
        if (x + cols < n) cand.push(x + cols);
      }
      for (k = 0; k < cand.length; k++) {
        if (B.mine(cand[k]) && B.buildable(cand[k]) && !B.cellUnit[cand[k]]) return cand[k];
      }
    }
    return -1;
  }
  // 场上能成将的两个散字没挨着：把其中一个挪到另一个旁边（用 move 命令，规则和真人一样）。
  // 返回 {f, c}；没得挪返回 null。
  function pairMove() {
    var f1, f2, a, b2, id, cand, k, x, free;
    for (f1 = 0; f1 < n; f1++) {
      a = charAt(f1);
      if (!a || !B.mine(f1)) continue;
      for (f2 = 0; f2 < n; f2++) {
        if (f2 === f1) continue;
        b2 = charAt(f2);
        if (!b2 || !B.mine(f2)) continue;
        cand = [];
        id = names[a + b2];
        if (id && !B.hasHero(id)) {
          if (f2 % cols > 0) cand.push(f2 - 1);
          if (f2 - cols >= 0) cand.push(f2 - cols);
        }
        id = names[b2 + a];
        if (id && !B.hasHero(id)) {
          if (f2 % cols < cols - 1) cand.push(f2 + 1);
          if (f2 + cols < n) cand.push(f2 + cols);
        }
        for (k = 0; k < cand.length; k++) {
          x = cand[k];
          if (x === f1 || !B.buildable(x) || B.cellUnit[x]) continue;
          return { f: f1, c: x };
        }
      }
    }
    return null;
  }
  // 这个字（在征兵栏第 skip 格）还有没有可能凑成一个新武将的搭档（栏里或场上别的散字）
  function hasNewMate(ch, skip) {
    var x, o, id;
    for (x = 0; x < B.bench.length; x++) {
      if (x === skip) continue;
      o = B.bench[x];
      if (!o || o.kind !== 'char') continue;
      id = names[ch + o.ch] || names[o.ch + ch];
      if (id && !B.hasHero(id)) return true;
    }
    for (x = 0; x < n; x++) {
      o = charAt(x);
      if (!o) continue;
      id = names[ch + o] || names[o + ch];
      if (id && !B.hasHero(id)) return true;
    }
    return false;
  }
  // 名字里带这个字、还没满级的已有武将，返回它占的第一格（喂同字升级用）；没有返回 -1
  function heroCellFor(ch) {
    var x, u, def, cap;
    for (x = 0; x < n; x++) {
      u = B.cellUnit[x];
      if (!u || u.kind !== 'hero' || u.cell !== x) continue;
      def = rules.units.HEROES[u.hero];
      if (!def || !def.chars || def.chars.indexOf(ch) < 0) continue;
      cap = heroCap[def.quality] || maxLv;
      if (u.level >= cap) continue;
      if (!B.buildable(x)) continue;
      return x;
    }
    return -1;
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

  // 1.5 场上两个能成将的散字没挨着：挪一个过去拼（成型的同时还腾出一格）
  if (more && issued < cfg.maxCmds) {
    var mv = pairMove();
    if (mv) more = go({ t: 'move', f: mv.f, c: mv.c });
  }

  // 2 场上有落单的字：把征兵栏里的搭档放到它旁边（左、右、上、下）
  if (more && issued < cfg.maxCmds) {
    var placed = false, jc;
    for (h = 0; h < B.bench.length && more && !placed; h++) {
      var card = B.bench[h];
      if (!card || card.kind !== 'char') continue;
      jc = joinCellFor(card.ch);
      if (jc >= 0 && go({ t: 'place', h: h, c: jc })) placed = true;
    }
  }

  // 2.5 多余的名字字喂给已有武将升级（同字吃字）：征兵栏里的直接拖到武将格上，
  //     场上多出来的（已经成过同名武将、又找不到新搭档的）挪过去。既清地方，又让武将变强
  //     （规则上和真人把字拖到武将格上完全一样）。这个字在栏里和场上都找不到能凑新将的搭档时才喂
  if (more && issued < cfg.maxCmds) {
    var fdCell;
    for (h = 0; h < B.bench.length && more; h++) {
      var fc = B.bench[h];
      if (!fc || fc.kind !== 'char') continue;
      if (hasNewMate(fc.ch, h)) continue;
      fdCell = heroCellFor(fc.ch);
      if (fdCell >= 0) more = go({ t: 'place', h: h, c: fdCell });
    }
  }
  if (more && issued < cfg.maxCmds) {
    var bx, bch;
    for (bx = 0; bx < n && more; bx++) {
      bch = charAt(bx);
      if (!bch || !B.buildable(bx)) continue;
      if (hasNewMate(bch, -1)) continue;
      fdCell = heroCellFor(bch);
      if (fdCell >= 0 && fdCell !== bx) more = go({ t: 'move', f: bx, c: fdCell });
    }
  }

  // 2.8 征兵栏里的小兵并到场上同级同种的小兵上（合成升级）：不占新格子，还把征兵栏腾出一格。
  //   以前只有「只剩一格空地」时才这么干，平时都放到新格子上，格子很快被一级兵占满、征兵栏也腾不出来
  if (more && issued < cfg.maxCmds) {
    var mh, mt, mbuddy;
    for (mh = 0; mh < B.bench.length && more; mh++) {
      mt = B.bench[mh];
      if (!mt || mt.kind !== 'troop' || mt.level >= maxLv) continue;
      mbuddy = unitWhere(function (x) { return x.kind === 'troop' && x.type === mt.type && x.level === mt.level && x.level < maxLv; });
      if (mbuddy >= 0) more = go({ t: 'place', h: mh, c: mbuddy });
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

  // 3.5 手里有铲子、场上有荒地：直接挖开（以前有 40% 概率拖着不挖，荒地一直闲着、征兵栏被铲子占着）
  if (more && issued < cfg.maxCmds) {
    var hs1 = benchWhere(function (x) { return x.kind === 'shovel'; }), ws1 = wastes(), dig1 = -1, best1 = -1, sc1;
    if (hs1 >= 0 && ws1.length) {
      for (i = 0; i < ws1.length; i++) {
        sc1 = battle.coverage(bi, ws1[i], 'dao') + battle.coverage(bi, ws1[i], 'gong');
        if (sc1 > best1) { best1 = sc1; dig1 = ws1[i]; }
      }
      if (dig1 >= 0) more = go({ t: 'place', h: hs1, c: dig1 });
    }
  }

  // 4 上阵：小兵放到最能打到敌人路线的空格（但给名字字留出工位）；
  //   名字字先留在征兵栏等搭档（扔到场上只占格子），只有「放下去马上就成将」「栏已满，得腾位置继续征兵」
  //   「空地还宽裕」三种情况才让它落地
  if (more && issued < cfg.maxCmds) {
    var free = empties();
    for (h = 0; h < B.bench.length && more; h++) {
      var it = B.bench[h];
      if (!it) continue;
      if (it.kind === 'troop') {
        if (!free.length) continue;
        more = go({ t: 'place', h: h, c: battle.pickCell(bi, free, it.type, true) });
        free = empties();
      } else if (it.kind === 'char') {
        jc = joinCellFor(it.ch);
        // 2026-12-31：名字字不能打，平时先留在征兵栏等搭档。
        // 能立刻成将就直接放到搭档旁边；否则只有在「栏满了」「马上要征兵、先把字挪到场上腾出栏位
        // （征兵是按整栏补齐的，空 1 格和空 5 格同价，只补 1 张就亏大了）且场上已经有能打的单位」时才落地。
        // 以前「有空地就落盘」会在开局一手全字时把格子占满、场上一个兵都没有，三波就输。
        if (jc >= 0) {
          more = go({ t: 'place', h: h, c: jc });
          free = empties();
        } else if (free.length && (benchCount() >= B.bench.length ||
            (attackers() > 0 && B.gold >= B.summonCost() + cfg.summonReserve))) {
          more = go({ t: 'place', h: h, c: battle.pickCell(bi, free, 'dao', false) });
          free = empties();
        }
      }
    }
    // 空着两个以上的格子、馒头也宽裕时，放一个农民（2026-12-21 农民暂不做，farmerOpen=false 关闭）
    if (more && rules.eco.farmerOpen && free.length >= 3 && B.gold >= rules.eco.farmerCost + 20 && B.aiRng.int(100) < 35) {
      go({ t: 'farmer', c: battle.pickCell(bi, free, 'dao', false) });
    }
  }

  // 4.7 开局兜底（2026-12-31：搭档偏置降到 15% 后，一手全是名字字的情况变多）：
  //   场上一个能打的都没有（0 兵 0 将），征兵栏里也没有兵——只剩名字字和铲子。
  //   名字字不能打、也不能直接卖（撤兵只能撤场上的单位）：先挑一个放到最不挡路的空格，再把它卖掉换 2 馒头，
  //   一个决策最多两条命令（放 + 卖）。凑够钱就能在步骤 5 重新征兵；不这么做的话没兵杀怪就没钱征兵，三波就输。
  if (more && issued < cfg.maxCmds && attackers() === 0 && benchWhere(function (x) { return x.kind === 'troop'; }) < 0) {
    var fr3 = empties(), bh3 = benchWhere(function (x) { return x.kind === 'char' || x.kind === 'shovel'; }), sC2 = -1, x4, u4;
    if (bh3 >= 0 && fr3.length) more = go({ t: 'place', h: bh3, c: battle.pickCell(bi, fr3, 'dao', false) });
    if (more) {
      for (x4 = 0; x4 < n; x4++) {
        u4 = B.cellUnit[x4];
        if (!u4 || u4.cell !== x4 || !B.buildable(x4)) continue;
        if (u4.kind === 'char') { if (!hasNewMate(u4.ch, -1)) { sC2 = x4; break; } }
        else if (sC2 < 0) sC2 = x4;
      }
      if (sC2 >= 0) more = go({ t: 'sell', c: sC2 });
    }
  }

  // 5 征兵：花一份钱把征兵栏的空位一次补齐（空 5 格和空 1 格都是同一个价），
  //   所以栏里至少空出 2 格才值得征；馒头很多时放宽到 1 格，免得钱堆着不花
  if (more) {
    var cost = B.summonCost(), emptySlots = 0, bx2;
    for (bx2 = 0; bx2 < B.bench.length; bx2++) if (!B.bench[bx2]) emptySlots++;
    if (emptySlots > 0 && B.gold >= cost + cfg.summonReserve && (emptySlots >= 2 || B.gold >= cost + 10)) go({ t: 'summon' });
    else if (benchCount() === 0 && B.gold >= cost) go({ t: 'summon' });
  }

  // 6 解卡：征兵栏满了、棋盘一个空地都没有、手里也没有能挖的铲子——这时什么都下不了。
  //   卖一个单位腾出格子：① 优先卖「场上某个字旁边的一格」，让栏里能和它成将的字能落下来；
  //   ② 否则卖等级最低的小兵；③ 连小兵都没有就卖场上最没用的散字。
  //   不腾格子的话，栏里的字永远放不下来，整局就冻住了（以前电脑一局 0 个武将的另一个原因）
  if (more && issued === 0 && benchCount() >= B.bench.length && empties().length === 0) {
    var hasDig = benchWhere(function (x) { return x.kind === 'shovel'; }) >= 0 && wastes().length > 0;
    if (!hasDig) {
      var sellC = -1, sellLv = 99, x2, u2, h6, c6, mch, nb6, k6, cands;
      for (h6 = 0; h6 < B.bench.length && sellC < 0; h6++) {
        c6 = B.bench[h6];
        if (!c6 || c6.kind !== 'char') continue;
        for (x2 = 0; x2 < n && sellC < 0; x2++) {
          mch = charAt(x2);
          if (!mch || mch === c6.ch) continue;
          if (!((names[c6.ch + mch] && !B.hasHero(names[c6.ch + mch])) || (names[mch + c6.ch] && !B.hasHero(names[mch + c6.ch])))) continue;
          cands = [];
          if (x2 % cols > 0) cands.push(x2 - 1);
          if (x2 % cols < cols - 1) cands.push(x2 + 1);
          if (x2 - cols >= 0) cands.push(x2 - cols);
          if (x2 + cols < n) cands.push(x2 + cols);
          for (k6 = 0; k6 < cands.length; k6++) {
            nb6 = cands[k6];
            u2 = B.cellUnit[nb6];
            if (u2 && u2.cell === nb6 && (u2.kind === 'troop' || u2.kind === 'char') && B.buildable(nb6)) { sellC = nb6; break; }
          }
        }
      }
      if (sellC < 0) {
        for (x2 = 0; x2 < n; x2++) {
          u2 = B.cellUnit[x2];
          if (!u2 || u2.cell !== x2 || u2.kind !== 'troop' || !B.buildable(x2)) continue;
          if (u2.level < sellLv) { sellLv = u2.level; sellC = x2; }
        }
      }
      if (sellC < 0) {
        var firstChar = -1;
        for (x2 = 0; x2 < n; x2++) {
          if (!charAt(x2) || !B.buildable(x2)) continue;
          if (firstChar < 0) firstChar = x2;
          if (!hasNewMate(charAt(x2), -1)) { sellC = x2; break; }
        }
        if (sellC < 0) sellC = firstChar;
      }
      if (sellC >= 0) go({ t: 'sell', c: sellC });
    }
  }
  return issued;
};

module.exports = { AI: AI };
