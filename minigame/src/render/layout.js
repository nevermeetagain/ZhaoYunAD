'use strict';
// 画面布局。横向固定 750 个设计单位，纵向随屏幕高矮伸缩。
// 棋盘 8 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的；格子铺满屏幕宽（原版实测 8 列 × 135px = 1080px）。
// 敌人的路径格、"斗"都在棋盘里面（40/37 文档），框外不再留通道。
// 底栏按原版视频重排：左边"营"，中间 5 张征兵卡，下面居中一个"征兵"按钮。
var COLS = 8, ROWS = 10;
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

  // 顶栏（v3.3 统一栅格）：左列三枚方章（头像/设置/公告，同尺寸同轴），右列两条漆条（金币/体力，同尺寸同 x）；行1/行2 严格对齐
  var HD = C.header, pad = HD.hitPad * scale, Bs = HD.badge * scale;
  // 统一方章外壳：三件共用一套判定与绘制底座
  var avatar = { x: HD.badgeX * scale, y: top + HD.avatar.y * scale, s: Bs };
  avatar.hit = { x: avatar.x - pad * 0.25, y: avatar.y - pad * 0.25, w: avatar.s + pad * 0.5, h: avatar.s + pad * 0.5 };
  var gear = { x: HD.badgeX * scale, y: top + (HD.gear.cy - HD.badge / 2) * scale, s: Bs, cx: HD.gear.cx * scale, cy: top + HD.gear.cy * scale, r: HD.gear.r * scale };
  gear.hit = { x: gear.x - pad * 0.25, y: gear.y - pad * 0.25, w: Bs + pad * 0.5, h: Bs + pad * 0.5 };
  var notice = { x: HD.badgeX * scale, y: top + HD.notice.y * scale, w: Bs, h: Bs };
  notice.hit = { x: notice.x - pad * 0.25, y: notice.y - pad * 0.25, w: Bs + pad * 0.5, h: Bs + pad * 0.5 };
  // 右列两条严格同步：同 x / 同宽 / 同高 / 同圆角
  var coins = {
    x: HD.coins.x * scale, y: top + HD.coins.y * scale, w: HD.coins.w * scale, h: HD.coins.h * scale,
    r: HD.coins.r * scale, coinR: HD.coins.iconR * scale, iconDx: HD.coins.iconDx * scale, textDX: HD.coins.textDX * scale
  };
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

  // 底部入口（2026-12-20 重设计）：排行榜 / 天赋序列 / 武将配置 三枚独立 logo 同尺寸（118）、
  // 同重心线，名字统一放在 logo 下方；判定区把图形与下方标签一起包住，三者互不重叠。
  var FT = C.footer;
  var iconSize = FT.iconSize * scale;
  var rankCx = FT.rankCx * scale, bagCx = W - FT.bagCxFromRight * scale;
  var iconCy = yFooter + FT.iconDY * scale + iconSize * 0.5;
  var labelY = yFooter + FT.labelDY * scale, labelSize = FT.labelSize * scale;
  // 底栏入口判定区：上到图标顶部留 6% 边距，下到标签下沿留一点按下余量；三枚统一尺寸。
  var footHitTop = iconCy - iconSize * 0.56;
  var footHitBottom = labelY + labelSize * 0.55 + pad * 0.35;
  function footEntry(cx) {
    return {
      cx: cx, cy: iconCy, size: iconSize,
      textY: labelY, textSize: labelSize,
      hit: { x: cx - iconSize * 0.62, y: footHitTop, w: iconSize * 1.24, h: footHitBottom - footHitTop }
    };
  }
  var rank = footEntry(rankCx);
  var bag = footEntry(bagCx);
  // 天赋序列：排行榜与武将配置正中间（三者等距），与底部两枚 logo 同尺寸同重心。
  var talent = footEntry(W / 2);
  // 技能、开始游戏、桃园结义三个按钮重心同一水平线（2026-12-19 用户需求第 2 条）。
  // 2026-12-20：左右两枚竖签改为严格对称锚定 —— 左 x=tagSide*scale、右 x=W-tagSide*scale-tagW；
  // 最大 scale=1.12 时两侧与开始按钮仍各留 ~30 设计单位间隙，不再发生桃园压按钮。
  var startCy = yStart + (ST.btnDY + ST.btnH / 2) * scale;
  var tagH = FT.tagH * scale, tagY = startCy - tagH * 0.5, tagW = FT.tagW * scale;
  // 桃园结义入口：右侧竖签（四字统一竖排），锚在右上对称位。
  var taoyuan = { x: W - FT.tagSide * scale - tagW, y: tagY, w: tagW, h: tagH };
  taoyuan.hit = { x: taoyuan.x - pad * 0.2, y: taoyuan.y - pad * 0.2, w: taoyuan.w + pad * 0.4, h: taoyuan.h + pad * 0.4 };
  // 技能入口：左侧竖签（点开技能页：主动 2 槽 / 被动 5 槽 / 抽奖）。
  var skillsTag = { x: FT.tagSide * scale, y: tagY, w: tagW, h: tagH };
  skillsTag.hit = { x: skillsTag.x - pad * 0.2, y: skillsTag.y - pad * 0.2, w: skillsTag.w + pad * 0.4, h: skillsTag.h + pad * 0.4 };
  var version = { y: yFooter + C.version.dy * scale, size: C.version.size * scale };

  return {
    scale: scale, compact: compact,
    header: { avatar: avatar, coins: coins, gear: gear, bar: bar, bolt: boltC, plus: plus, notice: notice },
    title: title, board: board, start: start, rank: rank, bag: bag, talent: talent, taoyuan: taoyuan, skills: skillsTag,
    footer: { top: yFooter, bottom: yFooter + FT.h * scale },
    version: version
  };
}

function compute(H, safeTop, safeBottom) {
  var W = 750, top = safeTop + 6, bottom = H - safeBottom - 6;
  var topH = 92, boardGap = 12, actGap = 12;
  // 底部操作区按原版比例随屏高取值（原版：手牌条约 6% 屏高、征兵钮约 8%、底部留白约 3%，见 33 文档事实 1/2）
  var benchH = Math.max(96, Math.min(112, Math.round(H * 0.062)));
  var actH = Math.max(64, Math.min(140, Math.round(H * 0.078)));
  var footH = Math.max(10, Math.round(H * 0.03));
  // 8 列铺满屏宽（左右共留 24 设计单位边距，750 宽下每格 90、棋盘 720 宽，与 608×1080 原版帧 8 列 54px@432 一致）。
  var cell = Math.floor((W - 24) / COLS);
  // 操作区锚在屏幕底边（原版贴底）；棋盘放在顶栏与操作区之间，多出来的高度一半给顶部呼吸、一半留给手牌上方
  var actionY = bottom - footH - actH;
  var benchY = actionY - actGap - benchH;
  var avail = benchY - (top + topH + boardGap);
  var cellH = Math.floor(avail / ROWS);
  if (cellH < cell) cell = cellH;
  cell = Math.max(40, Math.min(108, cell));
  var boardW = cell * COLS, boardH = cell * ROWS;
  var x = Math.floor((W - boardW) / 2);
  var spare = Math.max(0, avail - boardH);
  var y = top + topH + boardGap + Math.floor(Math.min(spare * 0.5, H * 0.09));
  var board = { x: x, y: y, cell: cell, w: boardW, h: boardH };

  var campW = Math.max(Math.round(cell * 0.78), Math.round(benchH * 0.9));
  var camp = { x: x + 2, y: benchY, w: campW, h: benchH };
  var handX = camp.x + campW + 8;
  // 2026-12-21 用户第 9 条：5 张手牌右侧预留一个"看广告得 2 铲子"按钮位。
  // 只在征兵栏 5/5 全满且己方有荒地时由 draw 显示；平时占位不画不响应点击。
  var adW = Math.max(56, Math.round(cell * 0.62));
  var handW = Math.floor((x + boardW - handX - adW - 5 * 8) / 5);
  var hand = [], i;
  for (i = 0; i < 5; i++) hand.push({ x: handX + i * (handW + 8), y: benchY, w: handW, h: benchH });
  var adShovel = { x: handX + 5 * (handW + 8) - 8, y: benchY, w: adW, h: benchH };

  var summonW = Math.min(360, Math.round(W * 0.47));
  var summon = { x: Math.round(W / 2 - summonW / 2), y: actionY, w: summonW, h: actH };

  var L = {
    W: W, H: H, safeTop: safeTop, safeBottom: safeBottom, cell: cell,
    topBar: { x: 0, y: top, w: W, h: topH },
    board: board,
    benchY: benchY, benchH: benchH,
    hand: hand, camp: camp, adShovel: adShovel,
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
