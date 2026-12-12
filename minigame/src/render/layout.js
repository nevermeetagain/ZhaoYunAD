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
