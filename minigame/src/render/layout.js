'use strict';
// 画面布局。横向固定 750 个设计单位，纵向随屏幕高矮伸缩。
// 棋盘 7 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的。
// 左右两侧各留出约 0.6 格，给框外的行军道、"斗"和路过的敌人。
// 底栏按原版视频重排：左边"营"，中间 5 张征兵卡，下面居中一个"征兵"按钮。
var COLS = 7, ROWS = 10;
var HOME = require('../config/home-layout.js');

// 首页几何（v2.0，2026-12-17）：流式分配 + 整页等比缩放。
// 五块按序堆叠：顶栏（齿轮+体力条）→ 标题 → 棋盘 → 开始按钮 → 底部入口。
// 参考屏（16:9）下所有位置与 TapTap 原图逐项对齐；屏幕更矮就按 avail/need 等比缩小，
// 更高就把多出来的高度按 slack 权重分给块间间隙——所以任何比例都不重叠、不出屏。
function homeGeom(W, H, safeTop, safeBottom) {
  var C = HOME, sb = safeBottom || 0;
  var top = (safeTop || 0) + C.topPad;
  var compact = H < C.header.compactBelow;
  var hh = compact ? C.header.compactH : C.header.h;
  var availAll = H - top - sb;
  var blocks = C.title.h + C.board.h + C.start.h + C.footer.h;
  var gapsBase = C.gap.title + C.gap.board + C.gap.start + C.gap.footer;
  // 顶栏也随 scale 等比缩放；底部 margin 固定不缩放，也算进固定需求：
  // 16:9 参考屏刚好 scale=1、零余量，位置逐项对上原图。
  var scaledNeed = hh + blocks + gapsBase;
  var scale = (availAll - C.margin) / scaledNeed;
  if (scale > C.maxScale) scale = C.maxScale;
  if (scale < C.minScale) scale = C.minScale;
  var slack = Math.max(0, availAll - C.margin - scaledNeed * scale);
  var g0 = C.gap.title * scale + slack * C.slack[0];
  var g1 = C.gap.board * scale + slack * C.slack[1];
  var g2 = C.gap.start * scale + slack * C.slack[2];
  var g3 = C.gap.footer * scale + slack * C.slack[3];
  var y = top + hh * scale + g0;
  var yTitle = y; y += C.title.h * scale + g1;
  var yBoard = y; y += C.board.h * scale + g2;
  var yStart = y; y += C.start.h * scale + g3;
  var yFooter = y;

  // 顶栏：齿轮在最左，体力条在其右，条内大闪电 + 数字，右端绿色加号（可点：买体力）
  var HD = C.header, pad = HD.hitPad * scale;
  var gear = { cx: HD.gear.cx * scale, cy: top + HD.gear.cy * scale, r: HD.gear.r * scale };
  gear.hit = { x: gear.cx - gear.r - pad, y: gear.cy - gear.r - pad, w: (gear.r + pad) * 2, h: (gear.r + pad) * 2 };
  var bar = { x: HD.bar.x * scale, y: top + HD.bar.y * scale, w: HD.bar.w * scale, h: HD.bar.h * scale };
  var boltC = { cx: HD.bolt.cx * scale, cy: top + HD.bolt.cy * scale, w: HD.bolt.w * scale, h: HD.bolt.h * scale };
  var plus = { cx: HD.plus.cx * scale, cy: top + HD.plus.cy * scale, r: HD.plus.r * scale };
  plus.hit = { x: plus.cx - plus.r - pad, y: plus.cy - plus.r - pad, w: (plus.r + pad) * 2, h: (plus.r + pad) * 2 };

  // 标题块
  var TT = C.title;
  var title = {
    y: yTitle + TT.brushDY * scale, brushSize: TT.brushSize * scale,
    cloudY: yTitle + TT.cloudDY * scale, cloudS: TT.cloudS * scale,
    rankY: yTitle + TT.rankDY * scale, rankSize: TT.rankSize * scale,
    starY: yTitle + TT.starDY * scale, starSize: TT.starSize * scale,
    starGap: TT.starGap * scale, starCount: TT.starCount,
    top: yTitle, bottom: yTitle + TT.h * scale
  };

  // 棋盘块：只给锚点（质心）和尺度，块内细节坐标在 config/home-layout.js 的 board 里，
  // 绘制时以质心为原点、按 s 缩放后直接取用。
  var BC = C.board;
  var board = {
    cx: W / 2, cy: yBoard + BC.cyInBlock * scale, s: scale,
    top: yBoard, bottom: yBoard + BC.h * scale,
    // 棋盘四角（绝对坐标，测试与注释用）
    quadTop: yBoard + BC.cyInBlock * scale + Math.min(BC.tl[1], BC.tr[1]) * scale,
    quadBottom: yBoard + BC.cyInBlock * scale + Math.max(BC.br[1], BC.bl[1]) * scale
  };

  // 开始按钮
  var ST = C.start;
  var btnW = ST.w * scale, btnH = ST.btnH * scale;
  var start = {
    x: Math.round(W / 2 - btnW / 2), y: yStart + ST.btnDY * scale, w: btnW, h: btnH,
    textDX: ST.textDX * scale, textSize: ST.textSize * scale,
    boltDX: ST.boltDX * scale, boltW: ST.boltW * scale, boltH: ST.boltH * scale
  };

  // 底部入口：排行榜（左下，图标即按钮，屋下无标签）+ 武器背包（右下 + 金色标签）
  var FT = C.footer;
  var rankSize = FT.rankSize * scale, bagSize = FT.bagSize * scale;
  var rankCx = FT.rankCx * scale, bagCx = W - FT.bagCxFromRight * scale;
  var rankCy = yFooter + FT.iconDY * scale + rankSize * FT.rankRatio * 0.5;
  var bagCy = yFooter + FT.iconDY * scale + bagSize * 0.5;
  var rank = {
    cx: rankCx, cy: rankCy, size: rankSize,
    hit: { x: rankCx - rankSize * 0.62, y: yFooter - pad, w: rankSize * 1.24, h: rankSize * FT.rankRatio + pad * 2 }
  };
  var bag = {
    cx: bagCx, cy: bagCy, size: bagSize,
    textY: yFooter + FT.bagTextDY * scale, textSize: FT.bagTextSize * scale,
    hit: { x: bagCx - bagSize * 0.62, y: yFooter - pad, w: bagSize * 1.24, h: (FT.bagTextDY + FT.bagTextSize * 0.5) * scale + pad }
  };
  var version = { y: yFooter + C.version.dy * scale, size: C.version.size * scale };

  return {
    scale: scale, compact: compact,
    header: { gear: gear, bar: bar, bolt: boltC, plus: plus },
    title: title, board: board, start: start, rank: rank, bag: bag,
    footer: { top: yFooter, bottom: yFooter + FT.h * scale },
    version: version
  };
}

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
  // 首页：顶栏只有齿轮 + 体力条（用户 2026-12-17 裁决删掉头像/刀币/公告/假胶囊）
  L.homeCompact = H < HOME.header.compactBelow;
  L.headerH = L.homeCompact ? HOME.header.compactH : HOME.header.h;
  L.homeGeom = homeGeom(W, H, safeTop, safeBottom);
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
  compute: compute, homeGeom: homeGeom, cellRect: cellRect, px: px, py: py, hitRect: hitRect,
  hitCircle: hitCircle, hitCell: hitCell, COLS: COLS, ROWS: ROWS, W: 750
};
