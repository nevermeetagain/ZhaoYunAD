'use strict';
// 只读的提示查询：手里拿着的东西能放到哪些格子、放不下去是为什么。
// 能不能放一律问 core 的预判（battle.would），它是在棋盘副本上用同一份规则代码真做一遍。
var cfg = require('./config/index.js');

// pick：{ from: 'bench' | 'board', idx }
// 返回 { soft: {格子:true}, gold: {格子:true}, back: {征兵栏格子:true}, item }
function targets(battle, pick) {
  var B = battle.boards[0], soft = {}, gold = {}, back = {}, c, h, out, item;
  if (!battle || battle.ended || B.dead) return null;
  item = pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx];
  if (!item) return null;
  out = {};
  for (c = 0; c < B.cells.length; c++) {
    if (!B.mine(c)) continue;
    if (battle.would(0, cmdFor(pick, c), out) !== 'ok') continue;
    if (out.ev && (out.ev.t === 'shovel' || out.ev.t === 'merge' || out.ev.t === 'hero')) gold[c] = true;
    else soft[c] = true;
  }
  if (pick.from === 'board') {
    for (h = 0; h < B.bench.length; h++) if (battle.would(0, { t: 'back', f: pick.idx, h: h }) === 'ok') back[h] = true;
  }
  return { soft: soft, gold: gold, back: back, item: item };
}

function cmdFor(pick, c) {
  return pick.from === 'board' ? { t: 'move', f: pick.idx, c: c } : { t: 'place', h: pick.idx, c: c };
}

function itemAt(B, pick) {
  if (!pick) return null;
  return pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx];
}

function rejectText(battle, pick, c) {
  var B = battle.boards[0], item = itemAt(B, pick), out = {}, cur, why;
  if (!item) return '';
  why = battle.would(0, cmdFor(pick, c), out);
  if (why === 'ok') return '';
  if (why === 'gold') return '馒头不够';
  if (why === 'none') return '这里已经空了';
  if (why === 'kind') return '武将不能放回征兵栏';
  if (!B.mine(c)) return '那不是你的地盘';
  if (item.kind === 'shovel') return '铲子只能用在荒地上';
  cur = B.cellUnit[c];
  if (cur && cur.kind === 'hero') return item.kind === 'char' ? '这个字换不上去' : '武将格上只能放名字字';
  if (B.cells[c] === 1) return '荒地要先用铲子挖开';
  if (B.cells[c] === 0) return '石墙不能放';
  return '这里放不了';
}

function rangeOf(u) {
  if (!u) return 0;
  if (u.kind === 'hero') return cfg.units.HEROES[u.hero].range;
  if (u.kind === 'troop') return cfg.units.TROOPS[u.type].range;
  return 0;
}

// 这个字能和哪些字拼成名字（给征兵栏的提示小字用）
function partnersOf(ch) {
  var names = cfg.units.NAMES, out = [], name, i;
  for (name in names) {
    i = name.indexOf(ch);
    if (i < 0) continue;
    if (i > 0) out.push(name.charAt(i - 1));
    if (i < name.length - 1) out.push(name.charAt(i + 1));
  }
  return out;
}

module.exports = { targets: targets, rejectText: rejectText, rangeOf: rangeOf, partnersOf: partnersOf, itemAt: itemAt };
