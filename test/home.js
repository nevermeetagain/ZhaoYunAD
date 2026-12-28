'use strict';
// 首页复刻几何基准测试（v2.0，2026-12-17）。
// 依据：TapTap 官方首页截图（608×1080）逐像素量取 + 用户 2026-12-17 裁决：
//   首页：左上头像 + 刀币条（第一行）、齿轮设置 + 体力条（第二行）、公告木牌（齿轮下方）、
//   题字/段位/五格星槽、3×3 透视棋盘场景、砖红牌匾「开始游戏 ⚡」（无上方双剑、无右侧印章）、
//   左下排行榜小屋（屋下无标签）、右下武器背包 + 金色标签。
//   v3.0（2026-12-17 用户追问「金币呢、头像呢、公告呢」）：恢复头像、刀币条、公告木牌；
//   仍删除：桃园结义印章、右上假胶囊。
// 作用：把"首页长什么样"从肉眼判断变成可自动断言的坐标关系。
// 覆盖：9 种屏幕比例 × 14 类结构断言，另加配置完整性与弹性验证。

var layout = require('../minigame/src/render/layout.js');
var HG = require('../minigame/src/config/home-layout.js');

var passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  通过  ' + name); }
  else { failed++; console.log('  失败  ' + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : '')); }
}
function overlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
function inScreen(r, W, H) {
  return r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= W + 0.5 && r.y + r.h <= H + 0.5;
}

console.log('=== 首页复刻几何基准 v2（流式布局 + 整页缩放） ===');

// H 是画布逻辑高：按 Game.resize 的换算 H = 750 * st.height / st.width。
var SCREENS = [
  { name: '全面屏 390x844', H: 750 * 844 / 390, safeTop: 81, safeBottom: 59 },
  { name: '旧手机 375x667', H: 750 * 667 / 375, safeTop: 0, safeBottom: 0 },
  { name: '小屏 360x640', H: 750 * 640 / 360, safeTop: 0, safeBottom: 0 },
  { name: '微信 363x785', H: 750 * 785 / 363, safeTop: 47, safeBottom: 34 },
  { name: '窄长 360x880', H: 750 * 880 / 360, safeTop: 0, safeBottom: 0 },
  { name: '平板 820x1180', H: 750 * 1180 / 820, safeTop: 0, safeBottom: 0 },
  { name: '折叠 768x1024', H: 750 * 1024 / 768, safeTop: 0, safeBottom: 0 },
  { name: '方屏 600x600', H: 750 * 600 / 600, safeTop: 0, safeBottom: 0 },
  { name: '横屏 800x400', H: 750 * 400 / 800, safeTop: 0, safeBottom: 0 }
];

SCREENS.forEach(function (s) {
  var W = layout.W, Hh = s.H, L = layout.compute(Hh, s.safeTop, s.safeBottom);
  var G = L.homeGeom, hd = G.header, T = G.title, B = G.board, S = G.start, RK = G.rank, BG = G.bag, SC = G.scale;
  var p = s.name + '：';
  var top = s.safeTop + HG.topPad;
  var hh = G.compact ? HG.header.compactH : HG.header.h;

  // 1. 顶栏七件：头像 + 刀币条（第一行）、齿轮 + 体力条（第二行）、公告木牌（齿轮下方）
  check(p + '顶栏有 avatar/coins/gear/bar/bolt/plus/notice 七件',
    Object.keys(hd).sort().join(',') === 'avatar,bar,bolt,coins,gear,notice,plus' && L.home === undefined && L.homeGeom.seal === undefined,
    Object.keys(hd));
  // 1b. 头像在左上、刀币条在头像右侧同一行、都在顶栏内
  check(p + '头像在左上、刀币条在其右侧同一行且在屏内',
    hd.avatar.x < W * 0.1 && hd.avatar.y >= top - 1 && hd.avatar.y + hd.avatar.s < hd.gear.cy - hd.gear.r + 4 &&
    hd.coins.x >= hd.avatar.x + hd.avatar.s && hd.coins.y < hd.avatar.y + hd.avatar.s &&
    hd.coins.y + hd.coins.h <= top + hh * SC + 1 && inScreen(hd.avatar.hit, W, Hh) && inScreen(hd.coins, W, Hh),
    { avatar: hd.avatar, coins: hd.coins, gear: hd.gear });
  // 1c. 公告木牌在齿轮正下方、在标题左侧（不压题字）
  check(p + '公告木牌在齿轮下方、标题左侧且在屏内',
    hd.notice.x <= hd.gear.cx && hd.notice.y >= hd.gear.cy + hd.gear.r - 1 &&
    hd.notice.y + hd.notice.h <= T.y + T.brushSize * 0.6 && hd.notice.x + hd.notice.w < W / 2 - T.brushSize * 2.28 &&
    inScreen(hd.notice.hit, W, Hh),
    { notice: hd.notice, gear: hd.gear, title: T.y });
  // 2. 齿轮在左上角（第二行）、在屏内
  check(p + '齿轮在左上且在屏内',
    hd.gear.cx < W * 0.2 && hd.gear.cy > top && hd.gear.cy < top + hh * SC + 2 && hd.gear.r > 0 &&
    inScreen(hd.gear.hit, W, Hh),
    { gear: hd.gear, top: top, hh: hh });
  // 3. 体力条在齿轮右侧、上下对齐在顶栏内；闪电与加号都在条身上
  check(p + '体力条在齿轮右侧、闪电与加号落在条内',
    hd.bar.x > hd.gear.cx + hd.gear.r && hd.bar.y >= top && hd.bar.y + hd.bar.h <= top + (compactPad(hh) + hh) * SC + 1 &&
    hd.bolt.cx - hd.bolt.w / 2 >= hd.bar.x && hd.bolt.cx + hd.bolt.w / 2 <= hd.bar.x + hd.bar.w &&
    hd.plus.cy + hd.plus.r <= hd.bar.y + hd.bar.h + hd.plus.r * 0.6 && hd.plus.cx + hd.plus.r <= hd.bar.x + hd.bar.w + 1 &&
    inScreen(hd.plus.hit, W, Hh),
    { bar: hd.bar, bolt: hd.bolt, plus: hd.plus });

  // 4. 标题在顶栏之下；题字 → 段位 → 星槽 依次在下；五颗大星
  check(p + '题字在顶栏之下、段位与星槽依次在下',
    T.y - T.brushSize * 0.5 >= top + hh * SC - 1 && T.rankY > T.y && T.starY > T.rankY && T.starY + T.starSize <= T.bottom + 1,
    { title: T.y, brushSize: T.brushSize, rank: T.rankY, star: T.starY, top: top + hh * SC, bottom: T.bottom });
  check(p + '星槽：3 颗（每级 3 星）、大尺寸（≥24 单位）、间距为正',
    T.starCount === 3 && T.starSize >= 24 * SC && T.starGap > T.starSize,
    { count: T.starCount, size: T.starSize, gap: T.starGap });
  // 5. 棋盘在星槽与按钮之间，四角不出画布
  var qL = W / 2 + HG.board.bl[0] * SC, qR = W / 2 + HG.board.tr[0] * SC;
  check(p + '棋盘在标题之下、开始按钮之上，四角不出画布',
    B.top >= T.bottom - 1 && B.bottom <= S.y + 1 && qL >= 0 && qR <= W &&
    B.quadTop >= B.top - 1 && B.quadBottom <= B.bottom + 1,
    { board: B, starBottom: T.starY + T.starSize, startY: S.y, qL: qL, qR: qR });

  // 6. 开始按钮水平居中、在棋盘下方、在屏内，比例贴近原图 400:158
  check(p + '开始按钮居中、在棋盘下方、比例贴近原图',
    Math.abs(S.x + S.w / 2 - W / 2) < 1 && S.y >= B.bottom - 1 &&
    Math.abs(S.w / S.h - HG.start.w / HG.start.btnH) < 0.04 &&
    S.w > 0 && inScreen(S, W, Hh),
    { start: S, boardBottom: B.bottom });

  // 7. 开始按钮本体不被底栏入口压住：底部三枚入口都在按钮下方，且按钮右缘不压底栏入口
  check(p + '开始按钮不被底栏入口压住',
    S.x + S.w < W && [RK.hit, BG.hit].every(function (r) { return r.y >= S.y + S.h - 1; }) &&
    !overlap({ x: S.x + S.w, y: S.y, w: 40 * SC, h: S.h }, RK.hit) &&
    !overlap({ x: S.x + S.w, y: S.y, w: 40 * SC, h: S.h }, BG.hit),
    { startRight: S.x + S.w, rank: RK.hit, bag: BG.hit });

  // 8. 底部入口（2026-12-20 按原版取消天赋树）：两枚 logo（排行榜左下 / 武将配置右下）互不重叠、都在按钮下方，
  //    名字统一在 logo 下方。原版首页只有这两个入口，天赋几何字段保留仅供第二版恢复。
  check(p + '排行榜左下 / 武将配置右下，互不重叠且在按钮下方，名字在 logo 下方（按原版无天赋入口）',
    RK.cx < W * 0.3 && BG.cx > W * 0.7 &&
    !overlap(RK.hit, BG.hit) &&
    RK.hit.y >= S.y + S.h - 1 && BG.hit.y >= S.y + S.h - 1 &&
    RK.textY > RK.cy + RK.size * 0.3 && BG.textY > BG.cy + BG.size * 0.3,
    { rank: RK, bag: BG });

  // 9. 所有可点击入口判定区都在屏内（头像 / 设置 / 公告 / 买体力 / 开始 / 排行榜 / 武将配置 / 技能 / 桃园结义）
  var hits = [hd.avatar.hit, hd.gear.hit, hd.notice.hit, hd.plus.hit, S, RK.hit, BG.hit, G.skills.hit, G.taoyuan.hit];
  check(p + '9 个入口判定区全部在屏内',
    hits.every(function (r) { return inScreen(r, W, Hh); }),
    hits);
  // 9b. 技能入口（左）与桃园竖签（右）严格左右对称、夹在开始按钮两侧且都与按钮留空隙，
  //     最大 scale=1.12 下桃园结义不再压到开始游戏（2026-12-20 修复）
  var SK = G.skills, TY = G.taoyuan;
  check(p + '技能/桃园竖签左右对称、都不压开始按钮、不压底部入口、不出左右边',
    Math.abs(SK.x + SK.w / 2 + TY.x + TY.w / 2 - W) < 0.01 &&
    SK.y === TY.y && SK.w === TY.w && SK.h === TY.h &&
    SK.hit.x + SK.hit.w < S.x && S.x + S.w < TY.hit.x &&
    !overlap(SK.hit, S) && !overlap(TY.hit, S) &&
    !overlap(SK.hit, RK.hit) && !overlap(TY.hit, BG.hit) && !overlap(TY.hit, RK.hit) && !overlap(SK.hit, BG.hit) &&
    SK.hit.x >= 0 && TY.hit.x + TY.hit.w <= W,
    { skills: SK.hit, taoyuan: TY.hit, start: S, taoyuanX: TY.x, startRight: S.x + S.w });

  // 9c. 排行榜 / 武将配置 两枚 logo 尺寸一致、重心同高（天赋几何字段保留仅供第二版恢复，不作可见入口断言）
  var FTc = HG.footer;
  check(p + '排行榜 / 武将配置 logo 同尺寸、同重心线（按原版两入口）',
    RK.size === BG.size &&
    Math.abs(RK.size - FTc.iconSize * SC) < 1e-6 &&
    Math.abs(RK.cy - BG.cy) < 0.01,
    { rankSize: RK.size, bagSize: BG.size, rankCy: RK.cy, bagCy: BG.cy });
  check(p + '两枚底栏标签同 y 同字号、都在各自 logo 下方，且不与底部版本文案重叠',
    RK.textY === BG.textY &&
    RK.textSize === BG.textSize &&
    RK.textY > RK.cy + RK.size * 0.3 &&
    Math.abs(RK.textY - (G.footer.top + FTc.labelDY * SC)) < 0.01 &&
    G.version.y - G.version.size * 0.5 > RK.textY + RK.textSize * 0.5 + 2 * SC,
    { rankText: RK.textY, bagText: BG.textY, size: RK.textSize, version: G.version });
  // 9d. 开始游戏 / 技能 / 桃园结义 三个按钮重心在同一水平线上
  var startCy = S.y + S.h / 2, skillCy = SK.y + SK.h / 2, tyCy = G.taoyuan.y + G.taoyuan.h / 2;
  check(p + '开始游戏 / 技能 / 桃园结义 三按钮重心同一水平线',
    Math.abs(startCy - skillCy) < 0.01 && Math.abs(startCy - tyCy) < 0.01 && SK.h === G.taoyuan.h,
    { startCy: startCy, skillCy: skillCy, tyCy: tyCy });

  // 10. 最下沿内容（版本文案 / 底栏 / 标签 / 判定区）不出屏、不进底部安全区
  var bottomMost = Math.max(
    RK.hit.y + RK.hit.h, BG.hit.y + BG.hit.h,
    G.skills.hit.y + G.skills.hit.h, G.taoyuan.hit.y + G.taoyuan.hit.h, G.footer.bottom,
    RK.textY + RK.textSize * 0.55, BG.textY + BG.textSize * 0.55,
    G.version.y + G.version.size * 0.5, RK.cy + RK.size * 0.6);
  check(p + '最下沿内容在底部安全区之上',
    bottomMost <= Hh - s.safeBottom + 1.5,
    { bottomMost: bottomMost, limit: Hh - s.safeBottom, version: G.version });

  // 11. 整页缩放落在允许范围内
  check(p + '整页缩放在允许范围内',
    SC >= HG.minScale - 1e-9 && SC <= HG.maxScale + 1e-9 && SC > 0,
    { scale: SC, compact: G.compact });

  // 12. 块与块之间不重叠（顶栏 → 标题 → 棋盘 → 按钮 → 底栏）
  var titleTop = T.y - T.brushSize * 0.55;
  check(p + '顶栏→标题→棋盘→按钮→底栏 按序不重叠',
    titleTop >= top + hh * SC - 1 && B.top >= T.bottom - 0.5 && S.y >= B.bottom - 0.5 &&
    G.footer.top >= S.y + S.h - 0.5,
    { titleTop: titleTop, headerBottom: top + hh * SC, titleBottom: T.bottom, boardTop: B.top,
      boardBottom: B.bottom, startY: S.y, startBottom: S.y + S.h, footerTop: G.footer.top });

  // 13. 原图比例核对：参考比例（16:9 无安全区）下，缩放 = 1 且关键位置对上原图量取值
  if (Math.abs(Hh - 1332.2) < 2 && s.safeTop === 0 && s.safeBottom === 0 || s.name === '旧手机 375x667') {
    check(p + '16:9 参考比例：缩放=1、按钮中心 y≈989±9、棋盘质心 y≈567±9',
      Math.abs(SC - 1) < 0.02 && Math.abs((S.y + S.h / 2) - 989) < 10 && Math.abs(B.cy - 567) < 10,
      { scale: SC, startCy: S.y + S.h / 2, boardCy: B.cy });
  }
});
// 兼容：compact 顶栏没有额外顶距
function compactPad() { return 0; }

// 弹性 / 单调性验证
console.log('[流式弹性]');
var tall = layout.compute(750 * 880 / 360, 0, 0).homeGeom;
var short = layout.compute(750 * 1024 / 768, 0, 0).homeGeom;
var ref = layout.compute(1332.2, 0, 0).homeGeom;
check('长屏小幅放大（≤maxScale），矮屏等比缩小（高屏缩放 ≥ 矮屏缩放）',
  tall.scale >= short.scale && tall.scale <= HG.maxScale + 1e-9 && tall.scale > 1 && short.scale < 1,
  { tall: tall.scale, short: short.scale });
check('参考屏 16:9 缩放 = 1、按钮宽 400、高 158、棋盘格 3×3',
  Math.abs(ref.scale - 1) < 0.01 && Math.abs(ref.start.w - 400) < 1 && Math.abs(ref.start.h - 158) < 1 &&
  HG.board.cols === 3 && HG.board.rows === 3,
  { scale: ref.scale, w: ref.start.w, h: ref.start.h });
check('长屏按 scale 等比放大（不拉伸），多余高度只进间隙',
  Math.abs(tall.start.h / tall.scale - ref.start.h / ref.scale) < 1e-6 &&
  Math.abs(tall.start.w / tall.start.h - ref.start.w / ref.start.h) < 1e-9 &&
  tall.start.y > ref.start.y * tall.scale,
  { tallStartY: tall.start.y, refStartY: ref.start.y, h: tall.start.h, scale: tall.scale });

// 配置完整性：homeGeom / 绘制用到的常量都必须在 home-layout.js 中有定义
console.log('[配置完整性]');
var need = {
  header: ['h', 'compactH', 'compactBelow', 'avatar', 'coins', 'gear', 'bar', 'bolt', 'plus', 'notice', 'hitPad'],
  title: ['h', 'brushSize', 'brushDY', 'cloudDY', 'cloudS', 'rankDY', 'rankSize', 'starDY', 'starSize', 'starGap', 'starCount'],
  board: ['h', 'cyInBlock', 'rows', 'cols', 'colU', 'rowV', 'tl', 'tr', 'br', 'bl', 'line', 'lineColor', 'tile', 'tileEdge',
    'mat', 'matColor', 'matLine', 'dou', 'canopy', 'zhaoyun', 'spear', 'rider', 'bushL', 'bushR', 'bushFill', 'bushLine', 'bushDark'],
  start: ['h', 'w', 'btnH', 'btnDY', 'textDX', 'textSize', 'boltDX', 'boltW', 'boltH'],
  footer: ['h', 'iconDY', 'iconSize', 'rankCx', 'bagCxFromRight', 'labelDY', 'labelSize', 'tagSide', 'tagW', 'tagH'],
  gap: ['title', 'board', 'start', 'footer'],
  version: ['dy', 'size'],
  root: ['topPad', 'minScale', 'maxScale', 'slack', 'margin']
};
var missing = [];
Object.keys(need).forEach(function (g) {
  need[g].forEach(function (k) {
    var src = g === 'root' ? HG : HG[g];
    if (!src || src[k] === undefined) missing.push(g + '.' + k);
  });
});
check('home-layout.js 缺少 0 个基准常量', missing.length === 0, missing);
check('board.rowV / colU 是 4 个递增值（3 行 3 列分界），quad 四角在质心两侧',
  HG.board.rowV.length === 4 && HG.board.rowV[0] === 0 && HG.board.rowV[3] === 1 &&
  HG.board.colU.length === 4 && HG.board.colU[0] === 0 && HG.board.colU[3] === 1 &&
  HG.board.tl[0] < 0 && HG.board.tr[0] > 0 && HG.board.bl[1] > 0 && HG.board.tl[1] < 0,
  { rowV: HG.board.rowV, colU: HG.board.colU });

// 2026-12-26 实机首页视频对照：长枪必须握在赭色「赵」字右缘（不悬在「赵」「云」之间）
var ZY = HG.board.zhaoyun, SP = HG.board.spear;
var zhaoCx = ZY.dx - ZY.gap / 2, yunCx = ZY.dx + ZY.gap / 2;
var shaftX = SP.bx + (SP.tx - SP.bx) * (SP.by - ZY.dy) / (SP.by - SP.ty);
check('首页长枪在「赵」字右半握持（不落在「赵」「云」字间空隙、不压「云」）',
  shaftX > zhaoCx + ZY.size * 0.15 && shaftX < zhaoCx + ZY.size * 0.65 && shaftX < yunCx - ZY.size * 0.5,
  { zhaoCx: zhaoCx, yunCx: yunCx, shaftX: shaftX });

console.log('\n首页几何基准：' + passed + ' 条通过，' + failed + ' 条失败');
process.exit(failed ? 1 : 0);
