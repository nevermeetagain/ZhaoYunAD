'use strict';
// 画面布局。横向固定 750 个设计单位，纵向随屏幕高矮伸缩。
// 棋盘 5 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的。左右两侧各留一条窄边给敌人行走。
var COLS = 5, ROWS = 10;

function compute(H, safeTop, safeBottom) {
  var W = 750, top = safeTop + 6, bottom = H - safeBottom - 6;
  var topH = 92, benchGap = 20, benchH = 92, actGap = 14, actH = 92, footH = 16;
  var lanePad = 0.62;              // 左右各留出 0.62 格给"斗"和路过的敌人
  var cell = Math.floor((W - 20) / (COLS + lanePad * 2));
  var cellH = Math.floor((bottom - top - topH - benchGap - benchH - actGap - actH - footH) / ROWS);
  if (cellH < cell) cell = cellH;
  cell = Math.max(36, Math.min(116, cell));
  var boardW = cell * COLS, boardH = cell * ROWS;
  var x = Math.floor((W - boardW) / 2);
  var spare = Math.max(0, (bottom - top - topH - benchGap - benchH - actGap - actH - footH) - boardH);
  var y = top + topH + Math.floor(Math.min(30, spare * 0.25));
  var board = { x: x, y: y, cell: cell, w: boardW, h: boardH,
    lane: Math.round(cell * lanePad) };

  var benchY = y + boardH + benchGap;
  var handW = Math.min(96, Math.floor((boardW - 84 - 4 * 8) / 5));
  var handX = x + 4;
  var hand = [], i;
  for (i = 0; i < 5; i++) hand.push({ x: handX + i * (handW + 8), y: benchY, w: handW, h: benchH });
  var camp = { x: x - 84, y: benchY, w: 76, h: benchH };

  var actionY = benchY + benchH + actGap;
  var r = Math.min(36, Math.floor(actH / 2) - 4);
  var summon = { x: x + Math.floor(boardW / 2) - 116, y: actionY, w: 232, h: actH };
  var farmer = { x: x + 8, y: actionY + Math.floor(actH / 2), r: r };
  var train = { x: x + 8 + (r * 2 + 16), y: actionY + Math.floor(actH / 2), r: r };
  var sell = { x: x + boardW - 6, y: actionY + Math.floor(actH / 2), r: r };

  var L = {
    W: W, H: H, safeTop: safeTop, safeBottom: safeBottom, cell: cell,
    topBar: { x: 0, y: top, w: W, h: topH },
    board: board,
    benchY: benchY, benchH: benchH,
    hand: hand, camp: camp,
    actionY: actionY, summon: summon, farmer: farmer, train: train, sell: sell,
    pause: { x: 44, y: top + 40, r: 26 },
    bread: { x: 82, y: top + 20, w: 176, h: 42 },
    mapNameY: top + 36,
    waveY: top + 78
  };
  if (L.pause.x + L.pause.r > x - 8) L.pause.x = Math.max(30, x - L.pause.r - 8);
  // 首页等页面的公共位置
  L.home = {
    avatar: { x: 20, y: top + 8, w: 78, h: 78 },
    gear: { x: 24, y: top + 96, w: 62, h: 62 },
    notice: { x: 18, y: top + 168, w: 92, h: 44 },
    coins: { x: 112, y: top + 12, w: 288, h: 46 },
    energy: { x: 112, y: top + 68, w: 288, h: 46 },
    menu: { x: 700, y: top + 18, r: 20 },
    dot: { x: 662, y: top + 18, r: 20 }
  };
  L.page = {
    back: { x: 24, y: top + 10, w: 64, h: 56 },
    titleY: top + 40,
    coins: { x: 500, y: top + 10, w: 220, h: 42 }
  };
  return L;
}

function cellRect(rect, c, cols) {
  var col = c % cols, row = Math.floor(c / cols);
  return { x: rect.x + col * rect.cell, y: rect.y + row * rect.cell, w: rect.cell, h: rect.cell };
}
function px(rect, v) { return rect.x + v / 1000 * rect.cell; }
function py(rect, v) { return rect.y + v / 1000 * rect.cell; }
function hitRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
function hitCircle(c, x, y) { var dx = x - c.x, dy = y - c.y; return dx * dx + dy * dy <= (c.r + 10) * (c.r + 10); }
function hitCell(rect, x, y) {
  var col = Math.floor((x - rect.x) / rect.cell), row = Math.floor((y - rect.y) / rect.cell);
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return -1;
  return row * COLS + col;
}

module.exports = {
  compute: compute, cellRect: cellRect, px: px, py: py, hitRect: hitRect,
  hitCircle: hitCircle, hitCell: hitCell, COLS: COLS, ROWS: ROWS, W: 750
};
