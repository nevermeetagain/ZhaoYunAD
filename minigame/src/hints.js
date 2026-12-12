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
