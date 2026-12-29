'use strict';
// 只读的提示查询：手里拿着的东西能放到哪些格子、放不下去是为什么。
// 能不能放一律问 core 的预判（battle.would），它是在棋盘副本上用同一份规则代码真做一遍。
var cfg = require('./config/index.js');
var battleMod = require('./core/battle.js');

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
    if (out.ev && (out.ev.t === 'shovel' || out.ev.t === 'merge' || out.ev.t === 'hero' ||
        out.ev.t === 'levelup' || (out.ev.t === 'swap' && out.ev.feed === 'max'))) gold[c] = true;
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
  if (why === 'kind') return '这里不能放回征兵栏';
  if (B.cells[c] === 4) return '这是敌人走的路径格，不能放东西';
  if (B.cells[c] === 5) return '这是斗的位置，不能放东西';
  if (!B.mine(c)) return '那不是你的地盘';
  if (B.isLocked && B.isLocked(c)) return '这格被敌将锁住了，等解锁后再放';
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

// 拖动时的攻击范围预览半径（单位：格）。和 core 的命中距离判定同一口径：有效射程 + 半格（REACH）。
// 所有兵种和武将都按圆形画（含枪/矛的直线穿透，用户 2026-12-20 裁决）；铲子、名字字、空格没有攻击，返回 0。
function rangeCircle(battle, pick) {
  if (!battle || !pick) return 0;
  var B = battle.boards[0];
  var item = pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx];
  if (!item || (item.kind !== 'hero' && item.kind !== 'troop')) return 0;
  // 2026-12-27 弩兵：直线射程由 rangeRays 画十字高亮带；2026-12-28 起无直线目标时 3 格内补射，所以圆也要画（3.5 格）
  var st = battleMod.unitStats(battle.cfg, item, B.mods, B.talents);
  return (st.range + battleMod.REACH) / 1000;
}
// 只读提示：这个单位要不要画四条直线射程（弩兵=1，其余=0）
function rangeRays(battle, pick) {
  if (!battle || !pick) return 0;
  var B = battle.boards[0];
  var item = pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx];
  return (item && item.kind === 'troop' && item.type === 'nu') ? 1 : 0;
}

// 这个字能和哪些字拼成名字（给征兵栏的提示小字用）；admin 传入时跳过后台禁用的武将；
// roster 传入时跳过不在武将池里的武将（2026-12-29 WD-185：池外武将本局抽不到，提示不该提）。
function partnersOf(ch, admin, roster) {
  var names = cfg.units.NAMES, out = [], name, i, hid;
  var adminMod = admin ? require('./admin.js') : null;
  for (name in names) {
    i = name.indexOf(ch);
    if (i < 0) continue;
    hid = names[name];
    if (adminMod && hid && !adminMod.heroOn(admin, hid)) continue;
    if (roster && hid && roster.indexOf(hid) < 0) continue;
    if (i > 0) out.push(name.charAt(i - 1));
    if (i < name.length - 1) out.push(name.charAt(i + 1));
  }
  return out;
}

module.exports = { targets: targets, rejectText: rejectText, rangeOf: rangeOf, rangeCircle: rangeCircle, rangeRays: rangeRays, partnersOf: partnersOf, itemAt: itemAt };
