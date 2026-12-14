'use strict';
// 画面布局。横向固定 750 个设计单位，纵向随屏幕高矮伸缩。
// 棋盘 7 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的。
// 左右两侧各留出约 0.6 格，给框外的行军道、"斗"和路过的敌人。
// 底栏按原版视频重排：左边"营"，中间 5 张征兵卡，下面居中一个"征兵"按钮。
var COLS = 7, ROWS = 10;

function compute(H, safeTop, safeBottom) {
  var W = 750, top = safeTop + 6, bottom = H - safeBottom - 6;
  var topH = 92, boardGap = 12, benchH = 96, actGap = 10, actH = 64, footH = 10;
  var lanePad = 0.62;              // 左右各留出 0.62 格给"斗"和路过的敌人
  var cell = Math.floor((W - 24) / (COLS + lanePad * 2));
  var avail = bottom - top - topH - boardGap - benchH - actGap - actH - footH;
  var cellH = Math.floor(avail / ROWS);
  if (cellH < cell) cell = cellH;
  cell = Math.max(40, Math.min(108, cell));
  var boardW = cell * COLS, boardH = cell * ROWS;
  var x = Math.floor((W - boardW) / 2);
  var spare = Math.max(0, avail - boardH);
  var y = top + topH + boardGap + Math.floor(Math.min(24, spare * 0.2));
  var board = { x: x, y: y, cell: cell, w: boardW, h: boardH,
    lane: Math.round(cell * lanePad) };

  var benchY = y + boardH + 16;
  var campW = Math.round(cell * 0.78);
  var camp = { x: x + 2, y: benchY, w: campW, h: benchH };
  var handX = camp.x + campW + 8;
  var handW = Math.floor((x + boardW - handX - 4 * 8) / 5);
  var hand = [], i;
  for (i = 0; i < 5; i++) hand.push({ x: handX + i * (handW + 8), y: benchY, w: handW, h: benchH });

  var actionY = benchY + benchH + actGap;
  var summon = { x: W / 2 - 130, y: actionY, w: 260, h: actH };

  var L = {
    W: W, H: H, safeTop: safeTop, safeBottom: safeBottom, cell: cell,
    topBar: { x: 0, y: top, w: W, h: topH },
    board: board,
    benchY: benchY, benchH: benchH,
    hand: hand, camp: camp,
    actionY: actionY, summon: summon,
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
