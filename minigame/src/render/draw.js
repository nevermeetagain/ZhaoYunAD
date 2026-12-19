'use strict';
// 画面：水墨纸感 + 木牌弹窗 + 红色布幡按钮。全部用 canvas 基本形状画，
// 不使用任何原版美术资源（不复制受保护素材），只对齐它的结构和气质。
// 这里只读游戏状态、不改规则。所有可点的东西都通过返回值交给 game.js。
var cfg = require('../config/index.js');
var metaCfg = require('../config/meta.js');
var Glyphs = require('./glyph.js').Glyphs;
var layout = require('./layout.js');
var HOME = require('../config/home-layout.js');

var W = 750;
var INK = '#2f2a25';
var INK2 = '#6b5f52';
var INK3 = '#9a8b78';
var PAPER = '#efe5d1';
var PAPER2 = '#e3d6bd';
var RED = '#a8382c';
var RED2 = '#c04a38';
var GOLD = '#d9a63c';
var GOLDD = '#a87a20';
var GREEN = '#3f9a52';
var WOOD = '#8b6a48';
var WOOD2 = '#6d4f34';
var TEAL = '#9fc9b8';
var TEAL2 = '#8ab8a6';
// ---------- 首页重设计令牌（v3.2）：宣纸 / 墨线 / 朱砂 / 金箔 / 漆器 ----------
// 原则：一套暖墨线（不用纯黑）、材质靠「漆面 + 金线 + 纸芯」区分、亮底上的文字少用黑描边。
var T_INK = '#241c15';           // 墨线（暖黑）
var T_LACQ0 = '#57422d';         // 漆器亮面
var T_LACQ1 = '#35271b';         // 漆器中间调
var T_LACQ2 = '#1d140d';         // 漆器暗面
var T_GOLD = '#e0b04a';          // 金箔
var T_GOLD_HI = '#f8e08e';       // 金箔高光
var T_GOLD_LO = '#a8731f';       // 金箔暗部
var T_VERM = '#a23a2c';          // 朱砂
var T_IVORY = '#f8edd4';         // 象牙白（亮底上的字）
// 每张地图的棋盘底色：my 是我方半场，enemy 是对手半场（整体更暗），edge 是格子线
var TONES = {
  green: { my: '#9fc9b8', enemy: '#7fae9c', edge: 'rgba(50,70,60,0.30)' },
  pink:  { my: '#d8bdb4', enemy: '#b99a92', edge: 'rgba(90,60,50,0.25)' },
  blue:  { my: '#b9c8d4', enemy: '#9bafc0', edge: 'rgba(50,60,80,0.25)' },
  tan:   { my: '#cfbfa4', enemy: '#b3a084', edge: 'rgba(80,65,45,0.25)' }
};
var WASTE = '#b79f86';
var WASTE2 = '#a99074';
var TWO_PI = Math.PI * 2;

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TWO_PI); }
function seg(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
// ---------- 动画缓动（首页入场与常驻动效用） ----------
function clamp01(p) { return p < 0 ? 0 : (p > 1 ? 1 : p); }
function seg01(t, a, b) { return clamp01((t - a) / (b - a)); }
function easeOutCubic(p) { p = clamp01(p); return 1 - Math.pow(1 - p, 3); }
function easeOutBack(p) {
  p = clamp01(p);
  var c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
}
// 带透明度的绘制：包一层 save/restore，避免 globalAlpha 泄漏到后面的绘制。
// 注意：入场动画不从 0 起（最低 0.35），否则元素在动画初期完全不可见，
// 用户会以为按钮失效，自动化测试也捕获不到文字。
function withAlpha(ctx, a, fn) {
  if (a <= 0.001) return;
  if (a >= 0.999) { fn(); return; }
  ctx.save();
  ctx.globalAlpha = a;
  fn();
  ctx.restore();
}
// 入场透明度：从 0.35 淡入到 1，元素始终可见
function fadeIn(p) { return 0.35 + 0.65 * clamp01(p); }
// 以某点为中心缩放绘制（按钮呼吸、星星回弹）
function withScale(ctx, cx, cy, s, fn) {
  if (Math.abs(s - 1) < 0.001) { fn(); return; }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.translate(-cx, -cy);
  fn();
  ctx.restore();
}

// 圆角多边形：每个顶点用二次曲线倒圆，factor 越大越圆（0.2~0.35 适合卡通风）。
function roundedPoly(ctx, pts, factor) {
  var n = pts.length, i, p0, p1, p2, ax, ay, bx, by;
  ctx.beginPath();
  for (i = 0; i < n; i++) {
    p0 = pts[(i + n - 1) % n];
    p1 = pts[i];
    p2 = pts[(i + 1) % n];
    ax = p1[0] + (p0[0] - p1[0]) * factor;
    ay = p1[1] + (p0[1] - p1[1]) * factor;
    bx = p1[0] + (p2[0] - p1[0]) * factor;
    by = p1[1] + (p2[1] - p1[1]) * factor;
    if (i === 0) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
    ctx.quadraticCurveTo(p1[0], p1[1], bx, by);
  }
  ctx.closePath();
}
// 粗描边 + 渐变的圆角五角星（原版首页星星：胖、圆角、深褐粗描边）
function star(ctx, x, y, r, fillTop, fillBot, stroke, lw) {
  var pts = [], i, a, rr2;
  for (i = 0; i < 10; i++) {
    a = -Math.PI / 2 + i * Math.PI / 5;
    rr2 = i % 2 === 0 ? r : r * 0.52;
    pts.push([x + Math.cos(a) * rr2, y + Math.sin(a) * rr2]);
  }
  roundedPoly(ctx, pts, 0.24);
  // 旧的 5 参数调用（star(ctx,x,y,r,color)）只填单色，保持兼容
  if (fillBot === undefined) { ctx.fillStyle = fillTop; ctx.fill(); return; }
  var gr = ctx.createLinearGradient(x, y - r, x, y + r);
  gr.addColorStop(0, fillTop);
  gr.addColorStop(1, fillBot);
  ctx.fillStyle = gr;
  ctx.fill();
  if (lw) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}
// 原版首页是「五格大星槽」：已得星数决定前几颗点亮金黄，未得的是暗橄榄褐。
// t 是进入首页后的秒数：入场时逐颗点亮并回弹，之后常驻轻微闪烁。
function starSlots(ctx, cx, y, count, stars, r, gap, t) {
  var i, x0 = cx - (count - 1) * gap / 2, lit, p, s, a, sx, sy, lw = Math.max(2, r * 0.16);
  for (i = 0; i < count; i++) {
    lit = stars > i;
    // 入场：第 i 颗在 0.30 + i*0.10 秒点亮，带一次放大回弹
    p = easeOutBack(seg01(t, 0.30 + i * 0.10, 0.62 + i * 0.10));
    s = 0.4 + 0.6 * p;
    // 常驻：每颗相位不同地轻微闪烁；入场期不低于 0.35（始终可见）
    a = fadeIn(seg01(t, 0.30 + i * 0.10, 0.62 + i * 0.10)) * (0.88 + 0.12 * Math.sin(t * 2.4 + i * 1.3));
    sx = x0 + i * gap;
    sy = y;
    withAlpha(ctx, a, function () {
      withScale(ctx, sx, sy, s, function () {
        if (lit) {
          star(ctx, sx, sy, r, '#ffe95f', '#eaa81c', T_INK, lw);
          // 左上高光小椭圆
          ovalFill(ctx, sx - r * 0.22, sy - r * 0.26, r * 0.16, r * 0.10, 'rgba(255,255,255,0.55)');
        } else {
          // 未点亮：宣纸线描星（浅纸色 + 细墨线 + 内芯小星），让整排星轻盈而不是五颗暗石头
          star(ctx, sx, sy, r, 'rgba(255,250,236,0.70)', 'rgba(230,216,184,0.62)', 'rgba(104,86,58,0.55)', lw * 0.62);
          star(ctx, sx, sy, r * 0.50, 'rgba(170,150,100,0.30)', 'rgba(130,112,72,0.28)', null, 0);
        }
      });
    });
  }
}
function coin(ctx, x, y, r) {
  // 金箔刀币：金渐变 + 细内圈 + 左上高光弧 + 楷体「刀」
  var g = ctx.createLinearGradient(x, y - r, x, y + r);
  g.addColorStop(0, '#f8dd7a');
  g.addColorStop(0.5, '#e6b13e');
  g.addColorStop(1, '#c2892a');
  circle(ctx, x, y, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#7a4e12';
  ctx.lineWidth = Math.max(1.4, r * 0.10);
  ctx.stroke();
  circle(ctx, x, y, r * 0.74);
  ctx.strokeStyle = 'rgba(122,78,18,0.55)';
  ctx.lineWidth = Math.max(1, r * 0.07);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,250,220,0.75)';
  ctx.lineWidth = Math.max(1, r * 0.09);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.86, Math.PI * 1.08, Math.PI * 1.42);
  ctx.stroke();
  ctx.fillStyle = '#6e4410';
  ctx.font = 'bold ' + Math.round(r * 1.05) + 'px "KaiTi","STKaiti","SimSun",serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('刀', x, y + r * 0.05);
}
function bread(ctx, x, y, r) {
  ovalFill(ctx, x, y, r * 1.25, r * 0.85, '#f3ead6');
  ovalStroke(ctx, x, y, r * 1.25, r * 0.85, '#a3927a', Math.max(1, r * 0.1));
  ovalFill(ctx, x - r * 0.1, y - r * 0.15, r * 0.55, r * 0.4, 'rgba(255,255,255,0.55)');
}
function heart(ctx, x, y, r, lost) {
  // 红心（带深红描边和高光的小心形，原版斗旗上方的红心样式）；lost=true 画失去后的灰空壳
  function one(cx, cy, rad, fill, edge) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + rad * 0.9);
    ctx.bezierCurveTo(cx - rad * 1.3, cy, cx - rad * 1.05, cy - rad * 1.1, cx, cy - rad * 0.35);
    ctx.bezierCurveTo(cx + rad * 1.05, cy - rad * 1.1, cx + rad * 1.3, cy, cx, cy + rad * 0.9);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = Math.max(1, rad * 0.22);
    ctx.stroke();
  }
  lost = !!lost;
  one(x, y, r, lost ? 'rgba(80,70,60,0.18)' : '#d8342a', lost ? 'rgba(80,70,60,0.3)' : '#8a1e16');
  if (!lost) {
    ctx.beginPath();
    ctx.arc(x - r * 0.32, y - r * 0.42, r * 0.2, 0, TWO_PI);
    ctx.fillStyle = 'rgba(255,230,220,0.85)';
    ctx.fill();
  }
}
// 粗黑描边 + 黄橙渐变的胖闪电（原版体力条/开始按钮上的那枚），(cx,cy) 为中心，w×h 为外框。
// 换过签名：v0.8 起按「中心 + 宽高」画，不再是旧的 (x,y,s,color)。
function bolt(ctx, cx, cy, w, h) {
  var pts = [
    [cx + 0.06 * w, cy - 0.50 * h], [cx + 0.58 * w, cy - 0.50 * h],
    [cx + 0.24 * w, cy - 0.04 * h], [cx + 0.54 * w, cy - 0.04 * h],
    [cx - 0.44 * w, cy + 0.50 * h], [cx - 0.08 * w, cy + 0.08 * h],
    [cx - 0.46 * w, cy + 0.08 * h]
  ];
  roundedPoly(ctx, pts, 0.10);
  var gr = ctx.createLinearGradient(cx, cy - h * 0.5, cx, cy + h * 0.5);
  gr.addColorStop(0, '#ffe680');
  gr.addColorStop(0.55, '#ffcf35');
  gr.addColorStop(1, '#e89f1e');
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(2.2, h * 0.072);
  ctx.lineJoin = 'round';
  ctx.stroke();
}
// 手绘感胶囊：上下边缘带轻微起伏、两端圆弧，grow 为向外扩出的量（阴影/描边用）。
// 原版体力条不是标准圆角矩形，而是墨笔描出来的"略不规整"的胶囊。
function brushPill(ctx, x, y, w, h, grow) {
  var g = grow || 0, r = h / 2 + g, cxL = x + r, cxR = x + w - r, cy = y + h / 2, i, a, n = 8;
  ctx.beginPath();
  ctx.moveTo(cxL, y - g);
  // 上边：3 段轻微起伏（固定幅度，不随机）
  ctx.bezierCurveTo(x + w * 0.26, y - g - 1.6, x + w * 0.38, y - g + 1.3, x + w * 0.50, y - g);
  ctx.bezierCurveTo(x + w * 0.62, y - g - 1.3, x + w * 0.74, y - g + 1.2, cxR, y - g);
  // 右端圆弧
  for (i = 1; i <= n; i++) {
    a = -Math.PI / 2 + i * Math.PI / n;
    ctx.lineTo(cxR + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  // 下边：从右到左，3 段轻微起伏
  ctx.bezierCurveTo(x + w * 0.74, y + h + g + 1.2, x + w * 0.62, y + h + g - 1.3, x + w * 0.50, y + h + g);
  ctx.bezierCurveTo(x + w * 0.38, y + h + g + 1.3, x + w * 0.26, y + h + g - 1.6, cxL, y + h + g);
  // 左端圆弧
  for (i = 1; i <= n; i++) {
    a = Math.PI / 2 + i * Math.PI / n;
    ctx.lineTo(cxL + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
}
// 漆器胶囊：顶栏两条（刀币 / 体力）共用的材质。
// 结构 = 柔边墨影 → 手绘胶囊漆面（上亮下暗）→ 暖墨描边 → 内缩金线 → 顶部柔光 + 横墨纹。
function lacquerBar(ctx, x, y, w, h, s) {
  var lw = Math.max(2.6, 4.2 * s), i;
  // 墨影：条身下方一层柔边暗影，让漆器"浮"在纸上
  ctx.save();
  inkWash(ctx, x + w / 2, y + h + 2, w * 0.54, h * 0.46, '44,33,22', 0.42);
  ctx.restore();
  // 漆面
  brushPill(ctx, x, y, w, h, 0);
  var g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, T_LACQ0);
  g.addColorStop(0.45, T_LACQ1);
  g.addColorStop(1, T_LACQ2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // 内缩金线：漆器描金
  brushPill(ctx, x + lw * 0.9, y + lw * 0.9, w - lw * 1.8, h - lw * 1.8, 0);
  ctx.strokeStyle = 'rgba(224,176,74,0.42)';
  ctx.lineWidth = Math.max(1.1, 1.5 * s);
  ctx.stroke();
  // 顶部柔光 + 横墨纹（裁在胶囊内）
  ctx.save();
  brushPill(ctx, x, y, w, h, 0);
  ctx.clip();
  var hg = ctx.createLinearGradient(0, y, 0, y + h * 0.6);
  hg.addColorStop(0, 'rgba(255,228,180,0.22)');
  hg.addColorStop(1, 'rgba(255,228,180,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(x, y, w, h * 0.6);
  ctx.strokeStyle = 'rgba(255,224,176,0.06)';
  ctx.lineWidth = Math.max(1.4, 2 * s);
  for (i = 0; i < 3; i++) {
    var ly = y + h * (0.28 + i * 0.2);
    ctx.beginPath();
    ctx.moveTo(x + h * 0.3, ly);
    ctx.quadraticCurveTo(x + w * 0.5, ly + (i % 2 ? 2 : -2), x + w - h * 0.5, ly);
    ctx.stroke();
  }
  ctx.restore();
}
// 统一方章底座（v3.3）：左列头像/设置/公告三件共用的印章外壳。
// 结构 = 柔边墨影 → 朱漆方章（上亮下暗）→ 暖墨描边 → 内缩金线 → 宣纸画芯（内凹投影）。
// 调用方在画芯区域内绘制各自的图形（小兵/齿轮/公告字），保证三件材质、尺寸、描边完全一致。
// 返回画芯矩形 {x,y,w,h} 供调用方裁切。
function sealBase(ctx, x, y, s) {
  var rad = s * 0.17, lw = Math.max(2.2, s * 0.055);
  // 墨影
  ctx.save();
  inkWash(ctx, x + s / 2, y + s + 2, s * 0.58, s * 0.30, '40,28,16', 0.38);
  ctx.restore();
  // 朱漆方章
  rr(ctx, x, y, s, s, rad);
  var g = ctx.createLinearGradient(0, y, 0, y + s);
  g.addColorStop(0, T_LACQ0);
  g.addColorStop(0.5, T_LACQ1);
  g.addColorStop(1, T_LACQ2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // 内缩金线
  rr(ctx, x + lw * 0.85, y + lw * 0.85, s - lw * 1.7, s - lw * 1.7, rad * 0.82);
  ctx.strokeStyle = 'rgba(224,176,74,0.5)';
  ctx.lineWidth = Math.max(1, s * 0.022);
  ctx.stroke();
  // 宣纸画芯
  var ix = x + lw * 1.7, iy = y + lw * 1.7, iw = s - lw * 3.4, ih = s - lw * 3.4;
  rr(ctx, ix, iy, iw, ih, rad * 0.5);
  var pg = ctx.createLinearGradient(0, iy, 0, iy + ih);
  pg.addColorStop(0, '#f4ecd9');
  pg.addColorStop(1, '#ddd0b2');
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,48,28,0.42)';
  ctx.lineWidth = Math.max(1, s * 0.018);
  ctx.stroke();
  // 画芯上沿淡墨投影（嵌在章里的厚度）
  ctx.save();
  rr(ctx, ix, iy, iw, ih, rad * 0.5);
  ctx.clip();
  var sg = ctx.createLinearGradient(0, iy, 0, iy + ih * 0.3);
  sg.addColorStop(0, 'rgba(60,40,20,0.18)');
  sg.addColorStop(1, 'rgba(60,40,20,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(ix, iy, iw, ih * 0.3);
  ctx.restore();
  return { x: ix, y: iy, w: iw, h: ih };
}
function sword(ctx, cx, cy, s, a) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(a || 0);
  // 剑身：实体金属，带一道高光（原版是交叉的实体双剑，不是细线叉）
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.60);
  ctx.lineTo(s * 0.075, -s * 0.38);
  ctx.lineTo(s * 0.06, s * 0.28);
  ctx.lineTo(-s * 0.06, s * 0.28);
  ctx.lineTo(-s * 0.075, -s * 0.38);
  ctx.closePath();
  ctx.fillStyle = '#c2ced8'; ctx.fill();
  ctx.strokeStyle = '#68757e'; ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke();
  seg(ctx, 0, -s * 0.56, 0, s * 0.24);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, s * 0.025);
  // 护手 + 剑柄
  ctx.strokeStyle = '#8a6a2e'; ctx.lineWidth = Math.max(3, s * 0.09);
  seg(ctx, -s * 0.20, s * 0.28, s * 0.20, s * 0.28);
  ctx.strokeStyle = '#6a4a22'; ctx.lineWidth = Math.max(3, s * 0.07);
  seg(ctx, 0, s * 0.28, 0, s * 0.5);
  circle(ctx, 0, s * 0.52, s * 0.06); ctx.fillStyle = '#d9a63c'; ctx.fill();
  ctx.restore();
}
function mountain(ctx, x, baseY, w, h, color) {
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.lineTo(x + w * 0.22, baseY - h * 0.55);
  ctx.lineTo(x + w * 0.4, baseY - h * 0.25);
  ctx.lineTo(x + w * 0.62, baseY - h);
  ctx.lineTo(x + w * 0.82, baseY - h * 0.4);
  ctx.lineTo(x + w, baseY);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
function cloud(ctx, x, y, s, color) {
  ovalFill(ctx, x, y, s * 1.2, s * 0.42, color);
  ovalFill(ctx, x - s * 0.5, y - s * 0.18, s * 0.45, s * 0.3, color);
  ovalFill(ctx, x + s * 0.55, y - s * 0.12, s * 0.5, s * 0.28, color);
}
function tuft(ctx, x, y, h, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, h * 0.12);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x - h * 0.25, y - h * 0.6, x - h * 0.35, y - h);
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + h * 0.1, y - h * 0.7, x + h * 0.05, y - h * 1.1);
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + h * 0.3, y - h * 0.5, x + h * 0.45, y - h * 0.9);
  ctx.stroke();
}
// 通道入口角落的墨色花丛（原版 big0070/big0085 实测：左道左下角、右道右上角各一丛）。
// 它和"斗"一起当通道两端的路标，让通道一眼能认出来。
function inkBush(ctx, x, y, s, color) {
  var i, a, rx, ry, px, py;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.6, s * 0.13);
  for (i = 0; i < 6; i++) {
    a = -Math.PI + (i + 0.5) / 6 * Math.PI;
    rx = Math.cos(a) * s;
    ry = Math.sin(a) * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + rx * 0.45, y + ry * 0.85, x + rx, y + ry * 0.9);
    ctx.stroke();
  }
  for (i = 0; i < 5; i++) {
    a = (i / 5) * TWO_PI - Math.PI / 2;
    px = x + Math.cos(a) * s * 0.2;
    py = y - s * 0.62 + Math.sin(a) * s * 0.2;
    ovalFill(ctx, px, py, s * 0.14, s * 0.11, color);
  }
  ovalFill(ctx, x, y - s * 0.62, s * 0.08, s * 0.08, 'rgba(240,230,210,0.85)');
  ctx.restore();
}
// 小鹿剪影（面朝左，站姿）：身 + 四条细腿 + 长颈 + 头 + 鹿角。原版顶栏右侧的淡剪影（33 文档事实 5）
function deer(ctx, x, y, s, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ovalFill(ctx, x, y - s * 0.52, s * 0.42, s * 0.2, color);
  ctx.lineWidth = Math.max(1.5, s * 0.055);
  seg(ctx, x - s * 0.28, y - s * 0.42, x - s * 0.34, y);
  seg(ctx, x - s * 0.1, y - s * 0.4, x - s * 0.08, y);
  seg(ctx, x + s * 0.16, y - s * 0.42, x + s * 0.18, y);
  seg(ctx, x + s * 0.3, y - s * 0.42, x + s * 0.38, y);
  ctx.lineWidth = Math.max(2, s * 0.09);
  seg(ctx, x - s * 0.32, y - s * 0.6, x - s * 0.5, y - s * 0.92);
  ovalFill(ctx, x - s * 0.58, y - s * 0.98, s * 0.14, s * 0.09, color);
  ctx.lineWidth = Math.max(1.5, s * 0.045);
  seg(ctx, x - s * 0.56, y - s * 1.04, x - s * 0.62, y - s * 1.3);
  seg(ctx, x - s * 0.6, y - s * 1.16, x - s * 0.72, y - s * 1.22);
  seg(ctx, x - s * 0.5, y - s * 1.04, x - s * 0.42, y - s * 1.28);
  seg(ctx, x - s * 0.47, y - s * 1.16, x - s * 0.36, y - s * 1.2);
  ctx.restore();
}
function crown(ctx, x, y, s, color) {
  ctx.beginPath();
  ctx.moveTo(x - s * 0.5, y);
  ctx.lineTo(x - s * 0.5, y - s * 0.55);
  ctx.lineTo(x - s * 0.2, y - s * 0.25);
  ctx.lineTo(x, y - s * 0.65);
  ctx.lineTo(x + s * 0.2, y - s * 0.25);
  ctx.lineTo(x + s * 0.5, y - s * 0.55);
  ctx.lineTo(x + s * 0.5, y);
  ctx.closePath();
  ctx.fillStyle = color || GOLD;
  ctx.fill();
  ctx.strokeStyle = GOLDD;
  ctx.lineWidth = Math.max(1, s * 0.06);
  ctx.stroke();
}
function nail(ctx, x, y, r) {
  circle(ctx, x, y, r);
  ctx.fillStyle = '#5a4a36';
  ctx.fill();
  circle(ctx, x - r * 0.25, y - r * 0.25, r * 0.3);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();
}
function sealTag(ctx, x, y, w, h, lines) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.04);
  rr(ctx, 0, 0, w, h, 6);
  ctx.fillStyle = '#e7b9c4';
  ctx.fill();
  ctx.strokeStyle = '#b8687a';
  ctx.lineWidth = 2;
  ctx.stroke();
  rr(ctx, 5, 5, w - 10, h - 10, 4);
  ctx.strokeStyle = 'rgba(184,104,122,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}
function isObj(v) { return v !== null && typeof v === 'object'; }
// 椭圆：老版微信 canvas 不一定有 ctx.ellipse，用缩放 + arc 代替
function ovalFill(ctx, x, y, rx, ry, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / Math.max(0.01, rx));
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.1, rx), 0, TWO_PI);
  ctx.restore();
  ctx.fillStyle = color;
  ctx.fill();
}
function ovalStroke(ctx, x, y, rx, ry, color, lw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / Math.max(0.01, rx));
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.1, rx), 0, TWO_PI);
  ctx.restore();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function Draw(platform) {
  this.g = new Glyphs(platform);
  this.paras = {};
  this.capture = null;
}
Draw.prototype.setK = function (k) { this.g.setK(k); };
Draw.prototype.t = function (ctx, text, x, y, size, color, stroke, font, sw) {
  this.recordText(text);
  this.g.text(ctx, text, x, y, size, color, stroke, font, sw);
};
Draw.prototype.recordText = function (text) { if (this.capture) this.capture.push(String(text)); };
// 写一段文字。align: 'left' | 'right' | 其他=居中；stroke/sw/font 可选（见 glyph.js）。
Draw.prototype.line = function (ctx, text, x, y, size, color, align, stroke, font, sw) {
  this.recordText(text);
  var g = this.g.get(text, size, color || INK, stroke, font, sw);
  ctx.drawImage(g.canvas, align === 'left' ? x : align === 'right' ? x - g.w : x - g.w / 2, y - g.h / 2, g.w, g.h);
};
// 会变的数字直接写，不进缓存
Draw.prototype.dyn = function (ctx, text, x, y, size, color, align) {
  this.recordText(text);
  ctx.font = 'bold ' + Math.round(size) + 'px "KaiTi","STKaiti","SimSun",serif';
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color || INK;
  ctx.fillText(text, x, y);
};
Draw.prototype.para = function (ctx, text, x, y, maxW, size, color, lineH) {
  var key = text + '|' + maxW + '|' + size, lines = this.paras[key], i, ch, cur = '';
  ctx.font = 'bold ' + Math.round(size) + 'px "KaiTi","STKaiti","SimSun",serif';
  if (!lines) {
    lines = [];
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; }
      else cur += ch;
    }
    if (cur) lines.push(cur);
    this.paras[key] = lines;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = color || INK;
  for (i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineH);
    this.recordText(lines[i]);
  }
  return lines.length;
};

// ---------- 首页背景（水墨暖纸 + 暖光 + 祥云纹 + 远山雾 + 底栏墨石） ----------
// 原版：暖米黄宣纸底，题字后面一团暖白光晕，题字下方横贯一条白色祥云纹带；
// 左右远处有淡灰绿山影和白雾；下半部是土黄坡地，左右与底部压着深褐墨石、墨树丛。
// 全部用 canvas 基本形状程序化绘制（不复制任何原版美术素材），t 只驱动云雾与光晕的缓慢漂移。

// 一团墨云：几个椭圆并成一个路径一次填充（分多次填会在重叠处叠深，变成"气泡"）。
function inkPuff(ctx, x, y, rx, ry, color) {
  // 4 个椭圆都是相对主椭圆的系数：[中心dx, 中心dy, 横半径系数, 纵半径系数]
  var parts = [[0, 0, 1, 1], [-0.55, 0.32, 0.55, 0.6], [0.58, 0.26, 0.5, 0.55], [0.1, -0.42, 0.55, 0.6]];
  ctx.fillStyle = color;
  ctx.beginPath();
  for (var i = 0; i < parts.length; i++) {
    var q = parts[i], ex = x + q[0] * rx, ey = y + q[1] * ry, erx = q[2] * rx, ery = q[3] * ry;
    ctx.moveTo(ex + erx, ey);
    if (ctx.ellipse) ctx.ellipse(ex, ey, erx, ery, 0, 0, TWO_PI);
    else ctx.arc(ex, ey, erx, 0, TWO_PI);
  }
  ctx.fill();
}
// 柔边墨晕：优先用径向渐变（真正连续、无环带、只填一次）；老环境没有径向渐变时退回多层椭圆。
function inkWash(ctx, x, y, rx, ry, rgb, alpha, layers) {
  if (ctx.createRadialGradient) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / Math.max(0.01, rx));
    var rg = ctx.createRadialGradient(0, 0, rx * 0.04, 0, 0, rx);
    rg.addColorStop(0, 'rgba(' + rgb + ',' + (alpha * 0.92).toFixed(3) + ')');
    rg.addColorStop(0.45, 'rgba(' + rgb + ',' + (alpha * 0.60).toFixed(3) + ')');
    rg.addColorStop(0.78, 'rgba(' + rgb + ',' + (alpha * 0.22).toFixed(3) + ')');
    rg.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
    return;
  }
  var n = layers || 5, i, k, aa;
  for (i = 0; i < n; i++) {
    k = 1 - (i / n) * 0.55;
    aa = alpha * (0.16 + 0.44 * (i + 1) / n);
    ovalFill(ctx, x, y, rx * k, ry * k, 'rgba(' + rgb + ',' + aa.toFixed(3) + ')');
  }
}
// 顶部垂墨：从画布上沿垂下的柔边墨痕（对应原版顶部倒挂墨云的烟墨笔触）。
// 每道墨痕由一串径向柔边墨晕串成：根部宽而浓，往下逐节收窄变淡并左右微摆，
// 全程无硬边（旧版用折线/贝塞尔填充会变成"尖牙"）；坐标固定不随机。
function inkDrips(ctx, rgb) {
  // [x, len, w, alpha, bend]：两侧密而长、中间疏而短，让标题上方保持明亮
  var ds = [
    [14, 160, 36, 0.62, 14], [48, 96, 24, 0.44, -9], [88, 128, 30, 0.50, 10], [128, 74, 20, 0.36, -7],
    [172, 112, 26, 0.42, 11], [224, 66, 16, 0.28, -6], [268, 92, 22, 0.32, 8], [318, 52, 14, 0.22, -5],
    [366, 76, 18, 0.26, 7], [414, 48, 14, 0.20, -4], [462, 84, 18, 0.26, 8], [516, 60, 16, 0.24, -6],
    [566, 100, 22, 0.32, 9], [612, 70, 18, 0.34, -8], [658, 118, 26, 0.42, 10], [704, 88, 20, 0.38, -9],
    [736, 158, 36, 0.60, -14]
  ];
  var n = 7, i, k;
  for (i = 0; i < ds.length; i++) {
    var x = ds[i][0], len = ds[i][1], w = ds[i][2], a = ds[i][3], b = ds[i][4];
    for (k = 0; k < n; k++) {
      var u = k / (n - 1);
      var px = x + b * Math.sin(u * 2.2) * u;
      var py = -6 + len * u;
      var rr = w * (1 - 0.62 * u);
      inkWash(ctx, px, py, rr * 1.15, rr * 1.9, rgb, a * (1 - 0.55 * u), 4);
    }
  }
}
// 一团柔边墨云：主晕 + 两个错落的小晕，边缘自然消散，不再是一块硬边"贴片"。
function inkCloud(ctx, x, y, rx, ry, rgb, alpha) {
  inkWash(ctx, x, y, rx, ry, rgb, alpha, 5);
  inkWash(ctx, x - rx * 0.60, y + ry * 0.22, rx * 0.55, ry * 0.58, rgb, alpha * 0.72, 4);
  inkWash(ctx, x + rx * 0.64, y + ry * 0.16, rx * 0.50, ry * 0.54, rgb, alpha * 0.68, 4);
}
// 墨点飞溅：固定坐标的小椭圆（不随机），给标题与山石添手绘墨韵。
function inkDots(ctx, dots, rgb) {
  for (var i = 0; i < dots.length; i++) {
    var d = dots[i];
    ovalFill(ctx, d[0], d[1], d[2], d[2] * (d[3] || 0.78), 'rgba(' + rgb + ',' + d[4] + ')');
  }
}
// 放射光芒：从 (cx,cy) 向外 n 道窄楔形
function sunRays(ctx, cx, cy, r0, r1, n, color, rot) {
  var i, a, half = Math.PI / n * 0.42, k;
  ctx.fillStyle = color;
  for (i = 0; i < n; i++) {
    a = rot + i * TWO_PI / n;
    k = 0.72 + 0.28 * Math.sin(i * 1.7);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a - half * 0.3) * r0, cy + Math.sin(a - half * 0.3) * r0);
    ctx.lineTo(cx + Math.cos(a - half) * r1 * k, cy + Math.sin(a - half) * r1 * k);
    ctx.lineTo(cx + Math.cos(a + half) * r1 * k, cy + Math.sin(a + half) * r1 * k);
    ctx.lineTo(cx + Math.cos(a + half * 0.3) * r0, cy + Math.sin(a + half * 0.3) * r0);
    ctx.closePath();
    ctx.fill();
  }
}
// 一朵卷云：一根内卷的螺旋线 + 一段拖尾（祥云纹的卷头）
function cloudCurl(ctx, x, y, r, dir, lw, color) {
  var i, a, rr2;
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  // 螺旋卷头：从外圈绕到内圈
  ctx.beginPath();
  for (i = 0; i <= 26; i++) {
    a = dir * (i / 26) * Math.PI * 1.55;
    rr2 = r * (1 - i / 26 * 0.78);
    var px = x + Math.cos(a + Math.PI) * rr2 * dir, py = y + Math.sin(a + Math.PI) * rr2 * 0.78;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // 拖尾：一段水平波浪
  ctx.beginPath();
  ctx.moveTo(x + dir * r * 0.95, y + r * 0.10);
  ctx.quadraticCurveTo(x + dir * r * 1.55, y - r * 0.42, x + dir * r * 2.05, y + r * 0.10);
  ctx.stroke();
}
// 标题下方的白色祥云纹带：中间一条淡云带托住段位与星星，左右各两朵大卷云（内大外小、卷头朝内）
function cloudBand(ctx, cx, y, s, alpha, drift) {
  var col = 'rgba(255,250,236,' + alpha.toFixed(3) + ')';
  var lw = Math.max(3.0, 5.6 * s);
  var dx = drift * 0.6;
  ctx.strokeStyle = col;
  ctx.lineCap = 'round';
  // 中段云带：一条平缓波浪
  ctx.lineWidth = lw * 0.72;
  ctx.beginPath();
  ctx.moveTo(cx - 250 * s + dx, y + 26 * s);
  ctx.bezierCurveTo(cx - 150 * s + dx, y - 6 * s, cx - 60 * s + dx, y + 40 * s, cx + dx, y + 18 * s);
  ctx.bezierCurveTo(cx + 60 * s + dx, y - 4 * s, cx + 150 * s + dx, y + 34 * s, cx + 250 * s + dx, y + 6 * s);
  ctx.stroke();
  // 左右两朵大卷云
  cloudCurl(ctx, cx - 130 * s + dx, y + 2 * s, 52 * s, -1, lw, col);
  cloudCurl(ctx, cx + 130 * s + dx, y + 2 * s, 52 * s, 1, lw, col);
  cloudCurl(ctx, cx - 262 * s + dx, y + 16 * s, 34 * s, -1, lw * 0.82, col);
  cloudCurl(ctx, cx + 262 * s + dx, y + 16 * s, 34 * s, 1, lw * 0.82, col);
}

function homeInkBackground(ctx, L, G, t) {
  var H = L.H, W = 750, i;
  var sway = Math.sin((t || 0) * 0.26) * 10;
  // 1. 暖米黄宣纸底（顶部亮、底部沉，拉出明暗层次）
  var grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#f3ead8');
  grad.addColorStop(0.28, '#f0e5cf');
  grad.addColorStop(0.54, '#e9dcc3');
  grad.addColorStop(0.80, '#cfb997');
  grad.addColorStop(1, '#a68f6c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 2. 宣纸纤维与斑点（固定图案，不用随机）
  ctx.strokeStyle = 'rgba(126,106,78,0.05)';
  ctx.lineWidth = 1;
  var y;
  for (y = 24; y < H; y += 34) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(W * 0.30, y + 2, W * 0.70, y - 2, W, y);
    ctx.stroke();
  }
  var sp = [[62, 180, 2.2], [188, 96, 1.6], [432, 152, 2.0], [588, 248, 1.8], [124, 436, 2.4], [664, 512, 1.8],
    [318, 640, 2.0], [90, 720, 1.6], [560, 760, 2.2], [246, 880, 1.8], [660, 960, 2.4], [132, 1060, 2.0], [480, 1180, 1.6]];
  for (i = 0; i < sp.length; i++) {
    ovalFill(ctx, sp[i][0], sp[i][1] * (H / 1332), sp[i][2], sp[i][2] * 0.8, 'rgba(128,104,70,0.10)');
  }

  // 3. 四周压暗：旧纸/山谷的包围感
  var eg = ctx.createLinearGradient(0, 0, W, 0);
  eg.addColorStop(0, 'rgba(88,74,56,0.32)');
  eg.addColorStop(0.14, 'rgba(120,104,80,0)');
  eg.addColorStop(0.86, 'rgba(120,104,80,0)');
  eg.addColorStop(1, 'rgba(88,74,56,0.32)');
  ctx.fillStyle = eg;
  ctx.fillRect(0, 0, W, H);
  var tg = ctx.createLinearGradient(0, 0, 0, G.title.y - 44);
  tg.addColorStop(0, 'rgba(26,19,12,0.84)');
  tg.addColorStop(0.32, 'rgba(36,27,17,0.58)');
  tg.addColorStop(0.64, 'rgba(54,42,29,0.28)');
  tg.addColorStop(1, 'rgba(74,62,46,0)');
  ctx.fillStyle = tg;
  ctx.fillRect(0, 0, W, G.title.y - 44);

  // 4. 题字背后的暖白光晕：径向渐变（连续柔和、无环带）；老环境退回多层椭圆
  //    纵向压扁到 0.44（约 ±170）：光晕只托住题字一带，不把顶部墨色洗白
  if (ctx.createRadialGradient) {
    ctx.save();
    ctx.translate(W / 2, G.title.y + 16);
    ctx.scale(1, 0.44);
    var hg0 = ctx.createRadialGradient(0, 0, 30, 0, 0, 390);
    hg0.addColorStop(0, 'rgba(255,250,237,0.60)');
    hg0.addColorStop(0.5, 'rgba(255,250,237,0.26)');
    hg0.addColorStop(1, 'rgba(255,250,237,0)');
    ctx.fillStyle = hg0;
    ctx.beginPath();
    ctx.arc(0, 0, 390, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  } else {
    for (i = 0; i < 22; i++) {
      var hk = 1 - i * 0.036;
      ovalFill(ctx, W / 2, G.title.y + 16, 380 * hk, 172 * hk, 'rgba(255,250,237,0.032)');
    }
  }

  // 5. 题字周围的淡墨云气（柔边晕染，原图题字背后有浓淡墨气）
  inkCloud(ctx, 96 + sway * 0.25, G.title.y - 34, 108, 46, '94,82,64', 0.16);
  inkCloud(ctx, W - 92 - sway * 0.25, G.title.y - 26, 116, 50, '90,78,60', 0.15);
  inkCloud(ctx, W * 0.34, G.title.y + 78, 150, 34, '104,92,72', 0.10);
  inkCloud(ctx, W * 0.68, G.title.y + 92, 160, 36, '100,88,68', 0.09);

  // 6. 体力条背后的金色放射光芒（原图只在体力条周围淡淡一圈）
  var hd = G.header;
  sunRays(ctx, hd.bar.x + hd.bar.w * 0.42, hd.bar.y + hd.bar.h * 0.52, hd.bar.h * 0.5, hd.bar.w * 0.72,
    14, 'rgba(236,188,86,0.10)', Math.sin(t * 0.18) * 0.08 + 0.22);

  // 7. 远山与雾：三层淡墨山影 + 山脚雾带（左右两侧与棋盘后方）
  var midY = G.board.cy;
  mountain(ctx, -70, midY + 34, 380, 168, 'rgba(120,132,112,0.15)');
  mountain(ctx, W - 320, midY + 18, 400, 180, 'rgba(114,126,106,0.14)');
  mountain(ctx, 150, midY + 70, 460, 120, 'rgba(130,140,120,0.10)');
  // 雾带用径向柔边（不再是硬边椭圆，避免画面出现横向色带）
  inkWash(ctx, W * 0.16, midY + 42, 270, 62, '252,247,236', 0.46);
  inkWash(ctx, W * 0.84, midY + 56, 280, 64, '252,247,236', 0.42);
  inkWash(ctx, W * 0.24, G.title.cloudY + 110, 260, 68, '252,247,236', 0.42);
  inkWash(ctx, W * 0.76, G.title.cloudY + 130, 270, 72, '252,247,236', 0.38);
  inkWash(ctx, W * 0.08, midY + 80, 230, 68, '252,247,238', 0.36);
  inkWash(ctx, W * 0.93, midY + 110, 240, 70, '252,247,238', 0.34);
  // 长屏：在标题与棋盘、棋盘与按钮之间的留白补淡雾与远山，避免大片空洞
  if (H > 1500) {
    var my2 = (G.title.cloudY + midY) * 0.5;
    mountain(ctx, -40, my2 + 40, 300, 110, 'rgba(124,134,114,0.12)');
    mountain(ctx, W - 260, my2 + 30, 320, 120, 'rgba(120,130,110,0.12)');
    inkWash(ctx, W * 0.5, my2 + 30, 400, 58, '252,248,238', 0.34);
    inkWash(ctx, W * 0.5, midY + 180, 360, 84, '250,246,236', 0.30);
    // 按钮上方的第二层远山与雾带（长屏时正好落在棋盘-按钮的间隙里）
    var my3 = (midY + G.start.y) * 0.5;
    mountain(ctx, -30, my3 + 44, 340, 130, 'rgba(126,136,116,0.11)');
    mountain(ctx, W - 300, my3 + 50, 350, 140, 'rgba(122,132,112,0.10)');
    inkWash(ctx, W * 0.5, my3 + 36, 420, 66, '252,248,238', 0.32);
  }

  // 8. 标题下方的白色祥云纹带（原版是淡米白细线，压淡一点不抢题字）
  cloudBand(ctx, W / 2, G.title.cloudY, G.title.cloudS / 120, 0.5, sway);

  // 9. 顶部倒挂墨云：两角浓墨团 + 横贯上沿的墨带 + 垂墨（去掉旧版突兀的粗弧线与"雨点"垂枝）
  inkCloud(ctx, 20 + sway * 0.3, -16, 150, 86, '30,22,14', 0.86);
  inkCloud(ctx, 118 + sway * 0.3, -18, 94, 52, '34,25,16', 0.62);
  inkCloud(ctx, W - 18 - sway * 0.3, -14, 160, 92, '30,22,14', 0.88);
  inkCloud(ctx, W - 126 - sway * 0.3, -18, 96, 54, '34,25,16', 0.62);
  // 横贯上沿的淡墨带：把垂墨的根部连成一片，避免一根根孤立地"挂"在亮底上
  inkCloud(ctx, W * 0.32, -30, 230, 74, '28,20,13', 0.52);
  inkCloud(ctx, W * 0.68, -32, 240, 76, '28,20,13', 0.52);
  inkDrips(ctx, '28,20,13');

  // 10. 下半部坡地 + 左右墨石 + 底部层叠墨山
  var gy = G.start.y - 30;
  inkWash(ctx, W * 0.14, gy + 30, 290, 118, '203,184,152', 0.46);
  inkWash(ctx, W * 0.86, gy + 40, 300, 128, '196,176,144', 0.46);
  inkWash(ctx, W * 0.5, H - 30, 540, 180, '176,156,126', 0.40);
  // 左侧墨石群
  inkCloud(ctx, 36, gy + 38, 78, 42, '78,66,52', 0.50);
  inkCloud(ctx, 90, gy + 72, 54, 30, '74,62,48', 0.40);
  ovalFill(ctx, 26, gy + 22, 46, 18, 'rgba(64,54,42,0.42)');
  // 右侧墨石群（更大更深）
  inkCloud(ctx, W - 38, gy + 34, 88, 48, '70,58,46', 0.52);
  inkCloud(ctx, W - 106, gy + 76, 58, 32, '72,60,46', 0.42);
  ovalFill(ctx, W - 30, gy + 14, 52, 20, 'rgba(58,48,38,0.46)');
  // 底部左侧深墨团（大墨石/树丛）
  inkCloud(ctx, 28, H + 4, 154, 88, '38,33,27', 0.90);
  inkCloud(ctx, 120, H + 36, 94, 52, '42,36,29', 0.72);
  ovalFill(ctx, 64, H - 58, 32, 14, 'rgba(44,38,31,0.6)');
  // 底部右侧深墨团（更大，往右上翘起）
  inkCloud(ctx, W - 16, H - 4, 176, 102, '36,31,25', 0.92);
  // 底边整条淡墨压底（原版底部是一道沉下来的墨色坡地，不是亮米色留白）
  inkWash(ctx, W * 0.5, H + 34, 520, 132, '64,52,38', 0.40);
  inkCloud(ctx, W - 120, H - 34, 108, 56, '40,35,28', 0.72);
  inkCloud(ctx, W - 18, H - 130, 76, 46, '42,36,29', 0.55);
  // 底部中段墨色坡线
  ctx.strokeStyle = 'rgba(70,58,44,0.50)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(W * 0.2, H - 52); ctx.quadraticCurveTo(W * 0.34, H - 86, W * 0.5, H - 58);
  ctx.quadraticCurveTo(W * 0.62, H - 36, W * 0.72, H - 62);
  ctx.stroke();
  // 坡上的草石小笔触（固定位置，不随机）
  ctx.strokeStyle = 'rgba(74,62,46,0.45)';
  ctx.lineWidth = 5;
  var dabs = [[70, gy + 96], [128, gy + 112], [176, gy + 98], [560, gy + 102], [610, gy + 114], [664, gy + 90], [250, H - 32], [520, H - 40]];
  for (var di = 0; di < dabs.length; di++) {
    var dxp = dabs[di][0], dyp = dabs[di][1];
    ctx.beginPath();
    ctx.moveTo(dxp - 12, dyp); ctx.quadraticCurveTo(dxp, dyp - 8, dxp + 12, dyp - 2);
    ctx.stroke();
  }
  // 11. 墨点飞溅（只留底部山石旁两笔；标题周围不再撒点，原版题字周围是干净的亮底）
  inkDots(ctx, [[92, H - 150, 6, 0.8, 0.32], [678, H - 176, 5, 0.8, 0.30]], '62,50,38');
}
Draw.prototype.background = function (ctx, L, tone, t) {
  if (tone === 'home') { homeInkBackground(ctx, L, L.homeGeom, t); return; }
  var grad = ctx.createLinearGradient(0, 0, 0, L.H);
  if (tone === 'green') { grad.addColorStop(0, '#dfe3cd'); grad.addColorStop(1, '#c9d2b4'); }
  else if (tone === 'blue') { grad.addColorStop(0, '#cfd3e6'); grad.addColorStop(0.48, '#dcd7e2'); grad.addColorStop(0.52, '#efd6d6'); grad.addColorStop(1, '#e7c2c2'); }
  else { grad.addColorStop(0, '#f4ecd9'); grad.addColorStop(0.55, '#efe4cd'); grad.addColorStop(1, '#e5d6bb'); }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, L.H);
  // 纸纹：稀疏的横线，固定图案，不用随机
  ctx.strokeStyle = 'rgba(120,100,70,0.06)';
  ctx.lineWidth = 1;
  var y;
  for (y = 40; y < L.H; y += 38) seg(ctx, 0, y, W, y);
  // 顶部云
  cloud(ctx, 110, L.safeTop + 150, 46, 'rgba(90,80,66,0.10)');
  cloud(ctx, W - 130, L.safeTop + 210, 58, 'rgba(90,80,66,0.08)');
  // 底部远山
  mountain(ctx, -40, L.H + 10, 430, 220, 'rgba(94,80,62,0.18)');
  mountain(ctx, 210, L.H + 10, 380, 160, 'rgba(94,80,62,0.12)');
  mountain(ctx, 470, L.H + 10, 360, 200, 'rgba(94,80,62,0.16)');
};

Draw.prototype.woodPanel = function (ctx, r, title) {
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fillStyle = '#f6eeda';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = WOOD2;
  ctx.stroke();
  rr(ctx, r.x + 6, r.y + 6, r.w - 12, r.h - 12, 10);
  ctx.strokeStyle = 'rgba(120,92,62,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (title) {
    var tw = Math.max(150, title.length * 40 + 50);
    rr(ctx, r.x + r.w / 2 - tw / 2, r.y - 26, tw, 52, 8);
    ctx.fillStyle = '#a98a62';
    ctx.fill();
    ctx.strokeStyle = WOOD2;
    ctx.lineWidth = 3;
    ctx.stroke();
    this.line(ctx, title, r.x + r.w / 2, r.y, 32, '#fff7e6');
  }
  nail(ctx, r.x + 18, r.y + 18, 5);
  nail(ctx, r.x + r.w - 18, r.y + 18, 5);
  nail(ctx, r.x + 18, r.y + r.h - 18, 5);
  nail(ctx, r.x + r.w - 18, r.y + r.h - 18, 5);
};

// ---------- 二级界面统一材质组件（v1.0，2026-12-18） ----------
// 与首页 v3.2/v3.3 同一套令牌：宣纸 / 暖墨线 / 漆面 / 金箔 / 朱砂。
// 目的：公告、设置、体力等弹窗共用一套"漆框 + 宣纸芯 + 内缩金线 + 铜钉 + 漆匾"语言，
// 避免旧通用 woodPanel 的廉价平涂感。

// 宣纸卷轴面板：返回画芯矩形 {x,y,w,h}。title 为顶部漆匾文字（null 则不画匾）。
// opts.darkTitle=true 时用深底白字（体力弹窗），否则朱漆金字。
Draw.prototype.paperScroll = function (ctx, r, title, opts) {
  opts = opts || {};
  var o = Math.max(14, Math.min(r.w, r.h) * 0.045);   // 外框厚
  var ins = o + Math.max(6, o * 0.5);                  // 画芯内缩
  ctx.save();
  ctx.lineJoin = 'round';
  // 落地投影
  rr(ctx, r.x + 6, r.y + 10, r.w, r.h, o);
  ctx.fillStyle = 'rgba(20,14,10,0.40)';
  ctx.fill();
  // 漆木外框（上亮下暗）
  rr(ctx, r.x, r.y, r.w, r.h, o);
  var fg = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  fg.addColorStop(0, T_LACQ0);
  fg.addColorStop(0.5, T_LACQ1);
  fg.addColorStop(1, T_LACQ2);
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(3, o * 0.36);
  ctx.stroke();
  // 框内一圈金线
  rr(ctx, r.x + o * 0.42, r.y + o * 0.42, r.w - o * 0.84, r.h - o * 0.84, o * 0.7);
  ctx.strokeStyle = 'rgba(224,176,74,0.55)';
  ctx.lineWidth = Math.max(1.2, o * 0.12);
  ctx.stroke();
  // 宣纸画芯（暖白渐变）
  var core = { x: r.x + ins, y: r.y + ins, w: r.w - ins * 2, h: r.h - ins * 2 };
  rr(ctx, core.x, core.y, core.w, core.h, o * 0.5);
  var pg = ctx.createLinearGradient(0, core.y, 0, core.y + core.h);
  pg.addColorStop(0, '#fbf3df');
  pg.addColorStop(0.55, '#f3e8cf');
  pg.addColorStop(1, '#e8d9b9');
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,44,28,0.45)';
  ctx.lineWidth = Math.max(1.4, o * 0.14);
  ctx.stroke();
  // 四角铜钉
  var nx = r.x + o * 0.72, ny = r.y + o * 0.72;
  var pts = [[nx, ny], [r.x + r.w - nx, ny], [nx, r.y + r.h - ny], [r.x + r.w - nx, r.y + r.h - ny]];
  for (var i = 0; i < pts.length; i++) {
    circle(ctx, pts[i][0], pts[i][1], Math.max(3, o * 0.26));
    var ng = ctx.createRadialGradient(pts[i][0] - 1, pts[i][1] - 1, 0, pts[i][0], pts[i][1], o * 0.3);
    ng.addColorStop(0, '#ffe6a0');
    ng.addColorStop(1, '#9c7b2c');
    ctx.fillStyle = ng;
    ctx.fill();
    ctx.strokeStyle = '#4a3410';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
  // 顶部漆匾
  if (title) {
    var tw = Math.max(180, title.length * 42 + 60), th = Math.max(56, o * 2.5);
    var tx = r.x + r.w / 2 - tw / 2, ty = r.y - th * 0.42;
    ctx.save();
    ctx.lineJoin = 'round';
    rr(ctx, tx + 4, ty + 6, tw, th, th * 0.18);
    ctx.fillStyle = 'rgba(20,14,10,0.35)';
    ctx.fill();
    rr(ctx, tx, ty, tw, th, th * 0.18);
    var bg = ctx.createLinearGradient(0, ty, 0, ty + th);
    if (opts.darkTitle) {
      bg.addColorStop(0, '#4a3826'); bg.addColorStop(0.5, '#2f2115'); bg.addColorStop(1, '#1d140d');
    } else {
      bg.addColorStop(0, '#8d4a34'); bg.addColorStop(0.5, '#713423'); bg.addColorStop(1, '#502114');
    }
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = Math.max(2.5, th * 0.075);
    ctx.stroke();
    rr(ctx, tx + 6, ty + 6, tw - 12, th - 12, th * 0.12);
    ctx.strokeStyle = 'rgba(248,224,142,0.6)';
    ctx.lineWidth = Math.max(1, th * 0.035);
    ctx.stroke();
    ctx.restore();
    this.line(ctx, title, r.x + r.w / 2, ty + th / 2 + 2, Math.round(th * 0.52),
      opts.darkTitle ? '#f8edd4' : T_GOLD_HI, 'center', '#1a120c', opts.darkTitle ? 'kai' : 'wei');
  }
  // 画芯顶部留白（匾压住的区域）
  return { x: core.x, y: core.y + (title ? 26 : 0), w: core.w, h: core.h - (title ? 26 : 0) };
};

// 青瓦牌坊顶（排行榜用）：飞檐 + 瓦垄 + 中央匾额。
Draw.prototype.roofGate = function (ctx, cx, topY, w, title) {
  var half = w / 2, eaveY = topY + 66, rh = 46;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 飞檐大屋顶（翘角）
  ctx.beginPath();
  ctx.moveTo(cx - half - 26, eaveY + 10);
  ctx.quadraticCurveTo(cx - half + 10, eaveY - 4, cx - half + 60, topY + 20);
  ctx.quadraticCurveTo(cx, topY - 22, cx + half - 60, topY + 20);
  ctx.quadraticCurveTo(cx + half - 10, eaveY - 4, cx + half + 26, eaveY + 10);
  ctx.lineTo(cx + half - 14, eaveY + 16);
  ctx.quadraticCurveTo(cx, topY + 6, cx - half + 14, eaveY + 16);
  ctx.closePath();
  var rg = ctx.createLinearGradient(0, topY - 10, 0, eaveY + 16);
  rg.addColorStop(0, '#7d9083');
  rg.addColorStop(0.55, '#5b6f63');
  rg.addColorStop(1, '#3e5046');
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = 4;
  ctx.stroke();
  // 瓦垄
  ctx.strokeStyle = 'rgba(30,44,36,0.35)';
  ctx.lineWidth = 2;
  for (var i = -4; i <= 4; i++) {
    var vx = cx + i * (half * 0.19);
    ctx.beginPath();
    ctx.moveTo(vx, topY + 16 - Math.abs(i) * 2);
    ctx.quadraticCurveTo(vx, eaveY - 2, vx + (i < 0 ? -8 : i > 0 ? 8 : 0), eaveY + 12);
    ctx.stroke();
  }
  // 飞檐下的梁枋
  rr(ctx, cx - half + 30, eaveY + 12, w - 60, rh, 8);
  var bg = ctx.createLinearGradient(0, eaveY + 12, 0, eaveY + 12 + rh);
  bg.addColorStop(0, '#7a5636'); bg.addColorStop(1, '#4a3020');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  // 中央匾额（深底金字）
  var pw = Math.max(180, title.length * 46 + 50), ph = rh + 12;
  rr(ctx, cx - pw / 2, eaveY + 6, pw, ph, 8);
  var pg2 = ctx.createLinearGradient(0, eaveY + 6, 0, eaveY + 6 + ph);
  pg2.addColorStop(0, '#3d2c1c'); pg2.addColorStop(0.5, '#241a10'); pg2.addColorStop(1, '#160f09');
  ctx.fillStyle = pg2;
  ctx.fill();
  ctx.strokeStyle = T_GOLD;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  this.line(ctx, title, cx, eaveY + 6 + ph / 2, Math.min(38, ph * 0.66), '#e9c063', 'center', '#241008', 'kai', 0.12);
  ctx.restore();
  return eaveY + 12 + rh;
};

// 木牌大叉关闭钮（弹窗左上）：返回判定矩形。
Draw.prototype.sealClose = function (ctx, cx, cy, s, buttons, id) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.12);
  rr(ctx, -s / 2, -s / 2, s, s, s * 0.16);
  var g = ctx.createLinearGradient(0, -s / 2, 0, s / 2);
  g.addColorStop(0, '#e8c887'); g.addColorStop(0.55, '#c9a760'); g.addColorStop(1, '#9c7a3c');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(3, s * 0.09);
  ctx.stroke();
  ctx.strokeStyle = '#3a2a14';
  ctx.lineWidth = Math.max(4, s * 0.13);
  ctx.lineCap = 'round';
  var q = s * 0.27;
  seg(ctx, -q, -q, q, q);
  seg(ctx, q, -q, -q, q);
  ctx.restore();
  buttons.push({ x: cx - s * 0.62, y: cy - s * 0.62, w: s * 1.24, h: s * 1.24, id: id || 'back' });
};
// 原版武器详情的大白叉：白芯 + 厚墨描边，不带木牌底座。
Draw.prototype.bigCross = function (ctx, cx, cy, s, buttons, id) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s / 2, cy - s / 2);
  ctx.lineTo(cx + s / 2, cy + s / 2);
  ctx.moveTo(cx + s / 2, cy - s / 2);
  ctx.lineTo(cx - s / 2, cy + s / 2);
  ctx.strokeStyle = '#2b2018';
  ctx.lineWidth = s * 0.32;
  ctx.stroke();
  ctx.strokeStyle = '#fff6e2';
  ctx.lineWidth = s * 0.16;
  ctx.stroke();
  ctx.restore();
  buttons.push({ x: cx - s * 0.62, y: cy - s * 0.62, w: s * 1.24, h: s * 1.24, id: id });
};

// 牌匾式 tab：石牌（灰）/ 金匾（active=gold），选中加金线与投影。
Draw.prototype.plaqueTab = function (ctx, r, label, active, gold, buttons, id, size) {
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x + 3, r.y + 5, r.w, r.h, 7);
  ctx.fillStyle = 'rgba(20,14,10,0.35)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 7);
  var g;
  if (active || gold) {
    g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    g.addColorStop(0, gold ? '#e3b455' : '#b98a44');
    g.addColorStop(0.5, gold ? '#c89536' : '#9a6f30');
    g.addColorStop(1, gold ? '#9a6a1e' : '#7a5420');
  } else {
    g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    g.addColorStop(0, '#8a8c84'); g.addColorStop(0.5, '#6e716a'); g.addColorStop(1, '#50534d');
  }
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = 3;
  ctx.stroke();
  if (active || gold) {
    rr(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 5);
    ctx.strokeStyle = 'rgba(248,224,142,0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, size || 26, (active || gold) ? '#2c1b0c' : '#f2ead6',
    'center', (active || gold) ? 'rgba(255,236,180,0.5)' : null, 'kai', 0.1);
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};

// 卡通力士熊猫（体力页）：黑白、凶脸、抱臂秀肌肉，脚下椭圆阴影。
Draw.prototype.sumoPanda = function (ctx, cx, cy, s, t) {
  var bob = Math.sin(t * 2.2) * s * 0.02;
  ctx.save();
  ctx.translate(cx, cy + bob);
  // 阴影
  ctx.save();
  ctx.scale(1, 0.28);
  circle(ctx, 0, s * 1.12, s * 0.82);
  ctx.fillStyle = 'rgba(60,50,40,0.18)';
  ctx.fill();
  ctx.restore();
  // 身体（白）
  ctx.beginPath();
  ctx.moveTo(-s * 0.52, s * 0.95);
  ctx.quadraticCurveTo(-s * 0.78, s * 0.2, -s * 0.42, -s * 0.18);
  ctx.lineTo(s * 0.42, -s * 0.18);
  ctx.quadraticCurveTo(s * 0.78, s * 0.2, s * 0.52, s * 0.95);
  ctx.closePath();
  ctx.fillStyle = '#f4f1ea';
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(3, s * 0.055);
  ctx.stroke();
  // 腹肌/胸肌墨线
  ctx.strokeStyle = '#2a2420';
  ctx.lineWidth = Math.max(2, s * 0.035);
  seg(ctx, -s * 0.30, s * 0.28, s * 0.30, s * 0.28);
  seg(ctx, 0, s * 0.28, 0, s * 0.86);
  seg(ctx, -s * 0.28, s * 0.55, s * 0.28, s * 0.55);
  // 左右臂（抱臂秀肌）
  var arm = function (sign) {
    ctx.save();
    ctx.translate(sign * s * 0.52, s * 0.05);
    ctx.rotate(sign * 0.32);
    rr(ctx, -s * 0.22, -s * 0.46, s * 0.44, s * 0.82, s * 0.2);
    ctx.fillStyle = '#2b2724';
    ctx.fill();
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = Math.max(2.5, s * 0.045);
    ctx.stroke();
    ctx.restore();
  };
  arm(-1); arm(1);
  // 头（白）
  circle(ctx, 0, -s * 0.5, s * 0.56);
  ctx.fillStyle = '#f6f3ec';
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(3, s * 0.055);
  ctx.stroke();
  // 黑眼罩
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(-s * 0.23, -s * 0.54, s * 0.20, s * 0.24, -0.5, 0, TWO_PI);
  ctx.ellipse(s * 0.23, -s * 0.54, s * 0.20, s * 0.24, 0.5, 0, TWO_PI);
  ctx.fillStyle = '#2b2724';
  ctx.fill();
  ctx.restore();
  // 凶眼（白点 + 眉）
  circle(ctx, -s * 0.21, -s * 0.52, s * 0.055);
  circle(ctx, s * 0.21, -s * 0.52, s * 0.055);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.strokeStyle = '#1a1614';
  ctx.lineWidth = Math.max(2, s * 0.04);
  seg(ctx, -s * 0.38, -s * 0.72, -s * 0.08, -s * 0.60);
  seg(ctx, s * 0.38, -s * 0.72, s * 0.08, -s * 0.60);
  // 黑鼻 + 嘴
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.36, s * 0.10, s * 0.07, 0, 0, TWO_PI);
  ctx.fillStyle = '#2b2724';
  ctx.fill();
  ctx.restore();
};

// 砖红漆木牌匾（原版「开始游戏」按钮，v0.8 按原图重画）：
// 最外深褐粗边 → 砖红木框（上浅下深）→ 内凹深红面板 + 细边高光 → 四角回纹 → 两道斜向高光带。
// 只画牌匾本身；文字与闪电由 home() 叠加，方便按 G.start 的偏移精确定位。
Draw.prototype.plaque = function (ctx, x, y, w, h) {
  var rad = h * 0.095, i, bw = Math.max(3.5, h * 0.036), ins = Math.max(11, h * 0.115);
  var x1 = x + w, y1 = y + h;
  ctx.save();
  ctx.lineJoin = 'round';
  // 底部厚度投影
  rr(ctx, x + bw, y + h * 0.075, w, h, rad);
  ctx.fillStyle = 'rgba(34,20,12,0.55)';
  ctx.fill();
  // 最外深色粗边
  rr(ctx, x, y, w, h, rad);
  ctx.fillStyle = T_INK;
  ctx.fill();
  // 砖红木框：上浅下深
  var fg = ctx.createLinearGradient(0, y, 0, y1);
  fg.addColorStop(0, '#b0563c');
  fg.addColorStop(0.5, '#9a452d');
  fg.addColorStop(1, '#7f3422');
  rr(ctx, x + bw, y + bw, w - bw * 2, h - bw * 2, rad * 0.7);
  ctx.fillStyle = fg;
  ctx.fill();
  // 内凹面板
  var ig = ctx.createLinearGradient(0, y + ins, 0, y1 - ins);
  ig.addColorStop(0, '#8c3d27');
  ig.addColorStop(0.6, '#7b3420');
  ig.addColorStop(1, '#672a19');
  rr(ctx, x + ins, y + ins, w - ins * 2, h - ins * 2, rad * 0.5);
  ctx.fillStyle = ig;
  ctx.fill();
  ctx.strokeStyle = '#44200f';
  ctx.lineWidth = Math.max(2, h * 0.022);
  ctx.stroke();
  // 内框细高光线
  rr(ctx, x + ins + 5, y + ins + 5, w - ins * 2 - 10, h - ins * 2 - 10, rad * 0.4);
  ctx.strokeStyle = 'rgba(244,206,130,0.5)';
  ctx.lineWidth = Math.max(1.2, h * 0.012);
  ctx.stroke();
  // 木纹：几条横向缓弯的细纹（固定，低透明度），让漆面不显得像塑料
  ctx.save();
  rr(ctx, x + ins, y + ins, w - ins * 2, h - ins * 2, rad * 0.5);
  ctx.clip();
  ctx.strokeStyle = 'rgba(58,24,12,0.18)';
  ctx.lineWidth = Math.max(1.2, h * 0.012);
  for (i = 0; i < 5; i++) {
    var gyy = y + ins + (h - ins * 2) * (0.16 + i * 0.17);
    ctx.beginPath();
    ctx.moveTo(x + ins, gyy);
    ctx.bezierCurveTo(x + w * 0.32, gyy + (i % 2 ? 3 : -3), x + w * 0.62, gyy + (i % 2 ? -3 : 3), x + w - ins, gyy);
    ctx.stroke();
  }
  ctx.restore();
  // 内框金线（框与面板之间压一道细金边，提亮木牌层次）
  rr(ctx, x + ins - 4, y + ins - 4, w - (ins - 4) * 2, h - (ins - 4) * 2, rad * 0.56);
  ctx.strokeStyle = 'rgba(226,176,96,0.42)';
  ctx.lineWidth = Math.max(1.6, h * 0.016);
  ctx.stroke();
  // 四角回纹装饰（左右对称的 L 形双线 + 小卷头）
  var orn = h * 0.11, off = ins + orn * 0.55, ox, oy, k;
  ctx.strokeStyle = 'rgba(86,34,18,0.85)';
  ctx.lineWidth = Math.max(2, h * 0.03);
  ctx.lineCap = 'round';
  for (k = 0; k < 4; k++) {
    ox = k % 2 === 0 ? x + off : x1 - off;
    oy = k < 2 ? y + off : y1 - off;
    i = k % 2 === 0 ? 1 : -1;
    var j = k < 2 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(ox + i * orn, oy);
    ctx.lineTo(ox, oy);
    ctx.lineTo(ox, oy + j * orn);
    ctx.moveTo(ox + i * orn * 0.55, oy + j * orn * 0.28);
    ctx.lineTo(ox + i * orn * 0.28, oy + j * orn * 0.28);
    ctx.lineTo(ox + i * orn * 0.28, oy + j * orn * 0.55);
    ctx.stroke();
  }
  // 斜向高光带（原图牌面上有两道从顶部中间斜向左下的柔光）
  ctx.save();
  rr(ctx, x + ins + 2, y + ins + 2, w - ins * 2 - 4, h - ins * 2 - 4, rad * 0.5);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,236,214,0.11)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.40, y); ctx.lineTo(x + w * 0.62, y);
  ctx.lineTo(x + w * 0.24, y1); ctx.lineTo(x + w * 0.02, y1);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,236,214,0.07)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.68, y); ctx.lineTo(x + w * 0.78, y);
  ctx.lineTo(x + w * 0.40, y1); ctx.lineTo(x + w * 0.30, y1);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
};

Draw.prototype.btn = function (ctx, r, label, kind, list, id, small) {
  var fill = kind === 'dark' ? '#3a332c' : kind === 'gold' ? '#e8c063' : kind === 'plain' ? '#f3ead7' : '#a98a62';
  var color = kind === 'dark' ? '#f5ecd8' : kind === 'gold' ? '#4a3210' : INK;
  rr(ctx, r.x, r.y, r.w, r.h, kind === 'dark' ? r.h / 2 : 10);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = kind === 'plain' ? WOOD2 : kind === 'gold' ? '#a87a20' : '#2f2a25';
  ctx.stroke();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, small || Math.round(Math.min(30, r.h * 0.45)), color);
  if (list) list.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};

// ---------- 首页（v0.8 按 TapTap 原图 + 新版客户端裁决重做） ----------
// 只保留新版客户端真实存在的东西：齿轮设置、体力条（含加号）、题字/段位/星槽、
// 3×3 透视棋盘场景、开始游戏牌匾（只有文字+闪电）、排行榜小屋、武器背包。
Draw.prototype.home = function (ctx, L, game) {
  var d = game.data, G = L.homeGeom, SC = G.scale, buttons = [];
  // 打开玩法说明时，底下的入口只画不响应
  var ui = game.overlay === 'help' ? [] : buttons;
  // t：进入首页后的秒数，驱动入场动画与常驻动效
  var t = ((game.time || 0) - (game.homeAt || 0)) / 1000;
  if (t < 0) t = 0;

  // ---- 顶栏第一行：头像（点开设置/存档）+ 刀币条 ----
  var hd = G.header, AV = hd.avatar, CO = hd.coins;
  var avIn = easeOutCubic(seg01(t, 0, 0.36));
  withAlpha(ctx, fadeIn(seg01(t, 0, 0.28)), function () {
    this.avatar(ctx, AV.x, AV.y + (1 - avIn) * -16 * SC, AV.s, d.avatar, null);
  }.bind(this));
  ui.push({ x: AV.hit.x, y: AV.hit.y, w: AV.hit.w, h: AV.hit.h, id: 'avatar' });

  withAlpha(ctx, fadeIn(seg01(t, 0.04, 0.34)), function () {
    var ccy = CO.y + CO.h / 2;
    // 漆器胶囊（与体力条同一材质）+ 金箔刀币 + 象牙白数字（细描边，不贴纸）
    lacquerBar(ctx, CO.x, CO.y, CO.w, CO.h, SC);
    coin(ctx, CO.x + CO.iconDx, ccy, CO.coinR);
    this.line(ctx, String(d.coins), CO.x + CO.textDX, ccy, Math.round(CO.h * 0.5), '#fbe7b0', 'left', '#2a1a10', 'ui', 0.14);
  }.bind(this));

  // ---- 顶栏第二行：齿轮（设置）+ 体力条（大闪电 / 当前/上限 / 绿色加号） ----
  var gearIn = easeOutBack(seg01(t, 0.02, 0.42));
  withAlpha(ctx, fadeIn(seg01(t, 0.02, 0.3)), function () {
    withScale(ctx, hd.gear.cx, hd.gear.cy, 0.72 + 0.28 * gearIn, function () {
      this.gear(ctx, hd.gear);
    }.bind(this));
  }.bind(this));
  ui.push({ x: hd.gear.hit.x, y: hd.gear.hit.y, w: hd.gear.hit.w, h: hd.gear.hit.h, id: 'settings' });

  var barIn = easeOutCubic(seg01(t, 0.06, 0.5));
  var barOff = (1 - barIn) * -26 * SC;
  withAlpha(ctx, fadeIn(seg01(t, 0.06, 0.34)), function () {
    var B = hd.bar, P = hd.plus, pcx = P.cx + barOff;
    // 漆器胶囊（与刀币条同材质：漆面 + 内缩金线 + 柔光）
    lacquerBar(ctx, B.x + barOff, B.y, B.w, B.h, SC);
    // 大闪电（压在条左端，上下探出条身）
    bolt(ctx, hd.bolt.cx + barOff, hd.bolt.cy, hd.bolt.w, hd.bolt.h);
    // 数字：当前体力（金箔高光）+ 上限（象牙白），细描边。
    // 字号放大到条高 58%；按真实字宽在「闪电右缘 ~ 加号左缘」居中，放不下时自动缩字号。
    var sta = game.staminaInfo();
    var nL = hd.bolt.cx + barOff + hd.bolt.w / 2 + 7 * SC;
    var nR = pcx - P.r - 7 * SC;
    var nAvail = nR - nL;
    var ns = Math.round(B.h * 0.58), gCur, gMax, nTotal, nX;
    gCur = this.g.get(String(sta.cur), ns, '#ffe390', '#2a1a10', 'ui', 0.14);
    gMax = this.g.get('/' + sta.max, ns, '#f6ecd6', '#2a1a10', 'ui', 0.14);
    nTotal = gCur.textW + gMax.textW;
    if (nTotal > nAvail && nTotal > 0) {
      ns = Math.max(12, Math.floor(ns * nAvail / nTotal));
      gCur = this.g.get(String(sta.cur), ns, '#ffe390', '#2a1a10', 'ui', 0.14);
      gMax = this.g.get('/' + sta.max, ns, '#f6ecd6', '#2a1a10', 'ui', 0.14);
      nTotal = gCur.textW + gMax.textW;
    }
    nX = (nL + nR) / 2 - nTotal / 2;
    var cy = B.y + B.h * 0.52;
    // 字形缓存左右各留 5 单位内边距，这里扣掉才能让两段文字紧贴且不压边
    this.line(ctx, String(sta.cur), nX + gCur.textW + 5, cy, ns, '#ffe390', 'right', '#2a1a10', 'ui', 0.14);
    this.line(ctx, '/' + sta.max, nX + gCur.textW - 5, cy, ns, '#f6ecd6', 'left', '#2a1a10', 'ui', 0.14);
    // 朱漆描金圆钮（点它花刀币买体力）：与方章同一材质语汇，去掉旧版塑料绿球
    circle(ctx, pcx, P.cy, P.r);
    var pg = ctx.createLinearGradient(0, P.cy - P.r, 0, P.cy + P.r);
    pg.addColorStop(0, '#b85640');
    pg.addColorStop(0.5, '#9c3f2c');
    pg.addColorStop(1, '#6f2a1c');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = Math.max(2.4, 3.6 * SC);
    ctx.stroke();
    circle(ctx, pcx, P.cy, P.r * 0.78);
    ctx.strokeStyle = 'rgba(248,224,142,0.62)';
    ctx.lineWidth = Math.max(1.1, 1.8 * SC);
    ctx.stroke();
    ctx.strokeStyle = '#f6e6bf';
    ctx.lineWidth = Math.max(2.4, P.r * 0.20);
    ctx.lineCap = 'round';
    seg(ctx, pcx - P.r * 0.38, P.cy, pcx + P.r * 0.38, P.cy);
    seg(ctx, pcx, P.cy - P.r * 0.38, pcx, P.cy + P.r * 0.38);
  }.bind(this));
  ui.push({ x: hd.plus.hit.x, y: hd.plus.hit.y, w: hd.plus.hit.w, h: hd.plus.hit.h, id: 'stamina' });

  // ---- 公告木牌：齿轮正下方（点开公告页），未读时右上角有红点 ----
  var NT = hd.notice;
  withAlpha(ctx, fadeIn(seg01(t, 0.1, 0.4)), function () {
    this.woodTag(ctx, NT, '公告', null, null);
    if (!d.noticeRead) {
      circle(ctx, NT.x + NT.w - 9 * SC, NT.y + 9 * SC, 7 * SC);
      ctx.fillStyle = T_VERM;
      ctx.fill();
      ctx.strokeStyle = '#4a140e';
      ctx.lineWidth = Math.max(1.5, 2.4 * SC);
      ctx.stroke();
    }
  }.bind(this));
  ui.push({ x: NT.hit.x, y: NT.hit.y, w: NT.hit.w, h: NT.hit.h, id: 'notice' });

  // ---- 标题区：题字（红）→ 段位（金）→ 五格星槽 ----
  var T = G.title, floatY = Math.sin(t * 1.5) * 2.5 * SC;
  var titleP = easeOutCubic(seg01(t, 0, 0.45));
  withAlpha(ctx, fadeIn(seg01(t, 0, 0.45)), function () {
    this.brushTitle(ctx, '赵云与阿斗', W / 2, T.y + floatY + (1 - titleP) * 18 * SC, T.brushSize, '#9c4239');
  }.bind(this));
  var rank = game.rank();
  withAlpha(ctx, fadeIn(seg01(t, 0.12, 0.5)), function () {
    var ry = T.rankY + floatY * 0.4;
    this.line(ctx, rank.name, W / 2, ry, T.rankSize, '#e9bb4e', 'center', '#3a2a12', 'kai', 0.16);
    // 两侧小菱形金饰（对称，托住段位名）
    var rw = this.g.get(rank.name, T.rankSize, '#e9bb4e', '#3a2a12', 'kai', 0.16).textW;
    var ox = rw / 2 + 24 * SC, di, ddx;
    for (di = 0; di < 2; di++) {
      ddx = W / 2 + (di ? ox : -ox);
      ctx.beginPath();
      ctx.moveTo(ddx, ry - 6.5 * SC); ctx.lineTo(ddx + 6.5 * SC, ry);
      ctx.lineTo(ddx, ry + 6.5 * SC); ctx.lineTo(ddx - 6.5 * SC, ry);
      ctx.closePath();
      ctx.fillStyle = '#d9a63c';
      ctx.fill();
      ctx.strokeStyle = 'rgba(58,42,18,0.8)';
      ctx.lineWidth = Math.max(1.2, 2 * SC);
      ctx.stroke();
    }
  }.bind(this));
  starSlots(ctx, W / 2, T.starY, T.starCount, d.stars, T.starSize, T.starGap, t);

  // ---- 中部棋盘场景：3×3 木牌 + 草席 + 斗 + 金冠 + 赵云 + 长枪 + 骑驴武将 + 灌木 ----
  var boardP = easeOutCubic(seg01(t, 0.12, 0.62));
  withAlpha(ctx, fadeIn(seg01(t, 0.12, 0.6)), function () {
    this.isoBoard(ctx, G, game, t, (1 - boardP) * 22 * SC);
  }.bind(this));

  // ---- 开始游戏：砖红漆木牌匾（新版无上方双剑、无右侧印章） ----
  var S = G.start;
  var startP = easeOutBack(seg01(t, 0.42, 0.86));
  var startA = fadeIn(seg01(t, 0.42, 0.66));
  var breathe = 1 + 0.012 * Math.sin(t * 2.4);
  var startOffY = (1 - startP) * 34 * SC;
  var sx = S.x + S.w / 2, sy = S.y + S.h / 2;
  withAlpha(ctx, startA, function () {
    withScale(ctx, sx, sy + startOffY, breathe, function () {
      this.plaque(ctx, S.x, S.y + startOffY, S.w, S.h);
      this.line(ctx, '开始游戏', sx + S.textDX, sy + startOffY - 2 * SC, S.textSize, '#fdf6e4', 'center', '#2a1a10', 'ui', 0.14);
      bolt(ctx, sx + S.boltDX, sy + startOffY, S.boltW, S.boltH);
    }.bind(this));
  }.bind(this));
  // 判定区不跟呼吸缩放、不受入场动画影响——动画只是视觉，不能阻塞交互
  ui.push({ x: S.x, y: S.y, w: S.w, h: S.h, id: 'start' });

  // ---- 底部入口：左下排行榜小屋（匾即文字，屋下无标签）/ 右下武器背包 + 金色标签 ----
  var RK = G.rank, BG = G.bag;
  var bob1 = Math.sin(t * 1.9) * 2.2 * SC, bob2 = Math.sin(t * 1.9 + 1.7) * 2.2 * SC;
  withAlpha(ctx, fadeIn(seg01(t, 0.62, 1.0)), function () {
    this.shrineIcon(ctx, RK.cx, RK.cy + bob1, RK.size);
    this.bagIcon(ctx, BG.cx, BG.cy + bob2, BG.size);
    this.taoyuanTag(ctx, G.taoyuan);
    this.line(ctx, '武器背包', BG.cx, BG.textY, BG.textSize, '#f6d987', 'center', '#33230f', 'ui', 0.16);
  }.bind(this));
  ui.push({ x: RK.hit.x, y: RK.hit.y, w: RK.hit.w, h: RK.hit.h, id: 'rank' });
  ui.push({ x: BG.hit.x, y: BG.hit.y, w: BG.hit.w, h: BG.hit.h, id: 'weapons' });
  ui.push({ x: G.taoyuan.hit.x, y: G.taoyuan.hit.y, w: G.taoyuan.hit.w, h: G.taoyuan.hit.h, id: 'taoyuan' });

  // 底部版式声明（非原版内容，压在底部墨色里）
  this.dyn(ctx, '本地复刻原型 · 无广告无内购', W / 2, G.version.y, G.version.size, 'rgba(52,42,30,0.5)');
  if (game.overlay === 'help') this.help(ctx, L, game, buttons);
  return buttons;
};

Draw.prototype.pill = function (ctx, x, y, w, h) {
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(58,50,40,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,226,196,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
};
// 齿轮（设置）：灰蓝实心六齿 + 粗深描边 + 中心圆孔透出纸色（原图左上角样式）。
// 原版是 6 个宽短方齿的矮胖齿轮；旧版画成 8 个细长圆瓣，像一朵花，已改正。
// v0.8 起参数是 { cx, cy, r }，判定区由 home() 自己按 hit 矩形推入。
// 设置方章（v3.3）：与头像/公告同一套 sealBase 外壳，画芯内是一枚古铜齿轮。
// g 同时带方章坐标 (x,y,s) 与齿轮参数 (cx,cy,r)。
Draw.prototype.gear = function (ctx, g) {
  var core = sealBase(ctx, g.x, g.y, g.s);
  ctx.save();
  rr(ctx, core.x, core.y, core.w, core.h, Math.min(core.w, core.h) * 0.16);
  ctx.clip();
  ctx.translate(g.cx, g.cy);
  var R = g.r, i, tw = R * 0.52, th = R * 0.30, lw = Math.max(1.8, R * 0.14);
  // 六枚宽短方齿，古铜暖金（与金线呼应）
  for (i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI / 3 - Math.PI / 2);
    rr(ctx, -tw / 2, -R, tw, th + R * 0.48, tw * 0.18);
    ctx.fillStyle = '#b99457';
    ctx.fill();
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
  // 盘面：暖金铜渐变
  circle(ctx, 0, 0, R * 0.82);
  var gr = ctx.createLinearGradient(0, -R * 0.82, 0, R * 0.82);
  gr.addColorStop(0, '#e0c68a');
  gr.addColorStop(0.5, '#b99457');
  gr.addColorStop(1, '#8a6b35');
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 内环 + 中心孔
  circle(ctx, 0, 0, R * 0.50);
  ctx.strokeStyle = 'rgba(92,66,28,0.5)';
  ctx.lineWidth = Math.max(1, R * 0.07);
  ctx.stroke();
  ovalFill(ctx, -R * 0.26, -R * 0.34, R * 0.28, R * 0.12, 'rgba(255,250,225,0.35)');
  circle(ctx, 0, 0, R * 0.24);
  ctx.fillStyle = '#f4ecd9';
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(1.6, R * 0.10);
  ctx.stroke();
  ctx.restore();
};
// 公告方章（v3.3）：与头像/设置同一套 sealBase 外壳，画芯内楷体「公告」，未读红点由 home() 另画
Draw.prototype.woodTag = function (ctx, r, label, buttons, id) {
  var core = sealBase(ctx, r.x, r.y, Math.min(r.w, r.h));
  var fs = Math.round(Math.min(core.w, core.h) * 0.42);
  this.line(ctx, label, core.x + core.w / 2, core.y + core.h / 2 + fs * 0.04, fs, '#5a3a1c', 'center', null, 'kai', 0);
  if (buttons) buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};
Draw.prototype.verticalText = function (ctx, text, x, y, size, color) {
  var i;
  for (i = 0; i < text.length; i++) this.line(ctx, text.charAt(i), x, y + i * (size + 6), size, color);
};
// 首页右下「桃园结义」竖签（原版截图在武器背包正上方）。
Draw.prototype.taoyuanTag = function (ctx, r) {
  this.recordText('桃园结义');
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x + 2, r.y + 4, r.w, r.h, 6);
  ctx.fillStyle = 'rgba(20,14,10,0.35)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  var g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, '#fbe9f2');
  g.addColorStop(1, '#e4b2ca');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#8a4a5e';
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 4);
  ctx.strokeStyle = 'rgba(138,74,94,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  this.line(ctx, '桃', r.x + r.w / 2, r.y + r.h * 0.26, Math.round(r.w * 0.40), '#a23a5c', 'center', null, 'kai');
  this.line(ctx, '园', r.x + r.w / 2, r.y + r.h * 0.52, Math.round(r.w * 0.40), '#a23a5c', 'center', null, 'kai');
  this.line(ctx, '结义', r.x + r.w / 2, r.y + r.h * 0.81, Math.round(r.w * 0.30), '#a23a5c', 'center', null, 'kai');
};
// 头像方章（v3.3）：与设置/公告同一套 sealBase 外壳，画芯内水墨小兵半身像（白盔、朱缨、束甲、斜插长矛）
Draw.prototype.avatar = function (ctx, x, y, s, id, buttons) {
  var fx = x + s * 0.44, fy = y + s * 0.52;
  var core = sealBase(ctx, x, y, s);
  ctx.save();
  rr(ctx, core.x, core.y, core.w, core.h, Math.min(core.w, core.h) * 0.16);
  ctx.clip();
  // 小兵原按整章比例画（甲底到 y+s*1.04），收进画芯：以章心为锚缩 0.76 并略上移
  ctx.translate(x + s / 2, y + s / 2);
  ctx.scale(0.76, 0.76);
  ctx.translate(-(x + s / 2), -(y + s / 2) - s * 0.06);
  // 长矛（在身后）：细杆 + 菱形枪尖
  ctx.strokeStyle = '#2f3a42';
  ctx.lineWidth = Math.max(1.1, s * 0.03);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.80, y + s * 0.92);
  ctx.lineTo(x + s * 0.86, y + s * 0.30);
  ctx.stroke();
  ctx.fillStyle = '#e9e5d6';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.86, y + s * 0.12);
  ctx.lineTo(x + s * 0.91, y + s * 0.31);
  ctx.lineTo(x + s * 0.81, y + s * 0.31);
  ctx.closePath();
  ctx.fill();
  // 甲（墨青灰束甲）
  ctx.fillStyle = '#4e6068';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.16, y + s * 1.04);
  ctx.quadraticCurveTo(x + s * 0.22, y + s * 0.72, x + s * 0.42, y + s * 0.68);
  ctx.quadraticCurveTo(x + s * 0.62, y + s * 0.72, x + s * 0.68, y + s * 1.04);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(1, s * 0.028);
  ctx.stroke();
  // 甲片横纹 + 朱红披膊
  ctx.strokeStyle = 'rgba(240,230,205,0.28)';
  ctx.lineWidth = Math.max(0.8, s * 0.018);
  seg(ctx, x + s * 0.25, y + s * 0.86, x + s * 0.59, y + s * 0.86);
  seg(ctx, x + s * 0.22, y + s * 0.94, x + s * 0.62, y + s * 0.94);
  ctx.fillStyle = '#9c3a2c';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.15, y + s * 0.80);
  ctx.quadraticCurveTo(x + s * 0.29, y + s * 0.72, x + s * 0.40, y + s * 0.76);
  ctx.lineTo(x + s * 0.34, y + s * 0.92);
  ctx.quadraticCurveTo(x + s * 0.22, y + s * 0.90, x + s * 0.15, y + s * 0.80);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(0.9, s * 0.022);
  ctx.stroke();
  // 脸：暖肤色 + 双眼
  ctx.fillStyle = '#e6c79c';
  ctx.beginPath();
  ctx.arc(fx, fy, s * 0.145, 0, TWO_PI);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,42,26,0.6)';
  ctx.lineWidth = Math.max(0.9, s * 0.022);
  ctx.stroke();
  ovalFill(ctx, fx - s * 0.06, fy + s * 0.005, s * 0.024, s * 0.017, '#2c221a');
  ovalFill(ctx, fx + s * 0.06, fy + s * 0.005, s * 0.024, s * 0.017, '#2c221a');
  // 白盔：半球盔顶 + 盔沿
  ctx.fillStyle = '#f2eee0';
  ctx.beginPath();
  ctx.arc(fx, fy - s * 0.05, s * 0.195, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(1, s * 0.03);
  ctx.stroke();
  ctx.fillStyle = '#d9d4c0';
  ctx.beginPath();
  ctx.moveTo(fx - s * 0.215, fy - s * 0.05);
  ctx.quadraticCurveTo(fx, fy + s * 0.02, fx + s * 0.215, fy - s * 0.05);
  ctx.quadraticCurveTo(fx, fy - s * 0.012, fx - s * 0.215, fy - s * 0.05);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 盔缨：朱红短缨
  ctx.fillStyle = T_VERM;
  ctx.beginPath();
  ctx.moveTo(fx - s * 0.02, fy - s * 0.235);
  ctx.quadraticCurveTo(fx + s * 0.07, fy - s * 0.33, fx + s * 0.14, fy - s * 0.25);
  ctx.quadraticCurveTo(fx + s * 0.05, fy - s * 0.23, fx - s * 0.02, fy - s * 0.235);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (buttons) buttons.push({ x: x, y: y, w: s, h: s, id: 'avatar' });
};
// 排行榜入口（左下）：灰蓝小屋 + 阶梯瓦屋顶 + 门楣白底「排行榜」匾 + 三根彩色柱状图。
// 原图小屋下方没有文字标签，匾本身就是文字（2026-12-17 对照原图确认）。s = 小屋宽度，高约 1.12s。
Draw.prototype.shrineIcon = function (ctx, cx, cy, s) {
  var x = cx - s * 0.5, y = cy - s * 0.56, lw = Math.max(2.2, s * 0.048), i;
  ctx.save();
  ctx.lineJoin = 'round';
  // 屋身（灰蓝，上浅下深）
  rr(ctx, x + s * 0.06, y + s * 0.34, s * 0.88, s * 0.64, s * 0.05);
  var bg = ctx.createLinearGradient(0, y + s * 0.34, 0, y + s * 0.98);
  bg.addColorStop(0, '#e9dfc9');
  bg.addColorStop(1, '#cdbfa1');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 屋顶：梯形瓦面 + 顶端横脊
  ctx.beginPath();
  ctx.moveTo(x + s * 0.02, y + s * 0.36);
  ctx.lineTo(x + s * 0.14, y + s * 0.10);
  ctx.lineTo(x + s * 0.86, y + s * 0.10);
  ctx.lineTo(x + s * 0.98, y + s * 0.36);
  ctx.closePath();
  ctx.fillStyle = '#7b8482';
  ctx.fill();
  ctx.stroke();
  // 瓦垄竖线
  ctx.strokeStyle = 'rgba(28,23,19,0.55)';
  ctx.lineWidth = Math.max(1.2, s * 0.028);
  for (i = 1; i <= 4; i++) seg(ctx, x + s * (0.14 + i * 0.144), y + s * 0.12, x + s * (0.10 + i * 0.16), y + s * 0.33);
  // 屋脊小柱
  rr(ctx, x + s * 0.12, y + s * 0.02, s * 0.10, s * 0.10, s * 0.03);
  ctx.fillStyle = '#5f6968'; ctx.fill(); ctx.stroke();
  rr(ctx, x + s * 0.78, y + s * 0.02, s * 0.10, s * 0.10, s * 0.03);
  ctx.fillStyle = '#5f6968'; ctx.fill(); ctx.stroke();
  // 白底匾额「排行榜」
  rr(ctx, x + s * 0.15, y + s * 0.38, s * 0.70, s * 0.25, s * 0.035);
  ctx.fillStyle = T_VERM;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(2, s * 0.042);
  ctx.stroke();
  this.line(ctx, '排行榜', cx, y + s * 0.505, Math.round(s * 0.185), '#f8edd4', 'center', null, 'ui');
  // 三根柱子：左黄（中） / 中橙（最高） / 右淡黄（最矮），圆角粗描边
  rr(ctx, x + s * 0.20, y + s * 0.70, s * 0.19, s * 0.24, s * 0.035);
  ctx.fillStyle = '#d9a63c';
  ctx.fill(); ctx.strokeStyle = T_INK; ctx.lineWidth = Math.max(2, s * 0.040); ctx.stroke();
  rr(ctx, x + s * 0.405, y + s * 0.66, s * 0.19, s * 0.28, s * 0.035);
  ctx.fillStyle = '#b6583c';
  ctx.fill(); ctx.stroke();
  rr(ctx, x + s * 0.61, y + s * 0.73, s * 0.19, s * 0.21, s * 0.035);
  ctx.fillStyle = '#cdb86e';
  ctx.fill(); ctx.stroke();
  ctx.restore();
};
// 武器背包入口（右下）：橙黄皮革双肩包，顶左插白色卷轴、顶右露蓝柄短刀，
// 翻盖带扣 + 前袋系绳，全部粗深描边。s = 背包宽度。标签「武器背包」由 home() 另画。
Draw.prototype.bagIcon = function (ctx, cx, cy, s) {
  var lw = Math.max(2.2, s * 0.044), x = cx - s * 0.5, y = cy - s * 0.5;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 左上：斜插的白色卷轴
  ctx.save();
  ctx.translate(cx - s * 0.34, cy - s * 0.30);
  ctx.rotate(-0.55);
  rr(ctx, -s * 0.06, -s * 0.17, s * 0.13, s * 0.34, s * 0.05);
  ctx.fillStyle = '#f4eede';
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.stroke();
  seg(ctx, -s * 0.06, -s * 0.04, s * 0.07, -s * 0.04);
  ctx.strokeStyle = '#b8ac94'; ctx.lineWidth = Math.max(1.2, s * 0.022); ctx.stroke();
  ctx.restore();
  // 右上：斜插的蓝灰短刀（刀柄露在外面）
  ctx.save();
  ctx.translate(cx + s * 0.36, cy - s * 0.30);
  ctx.rotate(0.62);
  rr(ctx, -s * 0.065, -s * 0.22, s * 0.13, s * 0.30, s * 0.045);
  ctx.fillStyle = '#b9c3c6';
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 护手
  rr(ctx, -s * 0.11, s * 0.04, s * 0.22, s * 0.055, s * 0.02);
  ctx.fillStyle = '#c9a14a';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // 右侧肩带环
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.30, cy + s * 0.10);
  ctx.quadraticCurveTo(cx + s * 0.52, cy + s * 0.14, cx + s * 0.46, cy + s * 0.38);
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = s * 0.10;
  ctx.stroke();
  ctx.strokeStyle = '#9c6f28';
  ctx.lineWidth = s * 0.055;
  ctx.stroke();
  // 包体：上浅下深的橙黄皮革
  rr(ctx, x + s * 0.06, y + s * 0.20, s * 0.88, s * 0.72, s * 0.24);
  var bg = ctx.createLinearGradient(0, y + s * 0.20, 0, y + s * 0.92);
  bg.addColorStop(0, '#d9a457');
  bg.addColorStop(0.55, '#bb8433');
  bg.addColorStop(1, '#956522');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 顶提手
  ctx.beginPath();
  ctx.arc(cx, y + s * 0.20, s * 0.15, Math.PI, TWO_PI);
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = s * 0.10;
  ctx.stroke();
  ctx.strokeStyle = '#b98838';
  ctx.lineWidth = s * 0.05;
  ctx.stroke();
  // 翻盖：更亮的黄，半圆形，带扣
  rr(ctx, x + s * 0.13, y + s * 0.24, s * 0.74, s * 0.34, s * 0.14);
  var fg = ctx.createLinearGradient(0, y + s * 0.24, 0, y + s * 0.58);
  fg.addColorStop(0, '#e3b569');
  fg.addColorStop(1, '#c4913b');
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 翻盖下沿浅色镶边
  ctx.beginPath();
  ctx.moveTo(x + s * 0.18, y + s * 0.54);
  ctx.quadraticCurveTo(cx, y + s * 0.66, x + s * 0.82, y + s * 0.54);
  ctx.strokeStyle = 'rgba(248,236,208,0.55)';
  ctx.lineWidth = Math.max(2, s * 0.04);
  ctx.stroke();
  // 前袋
  rr(ctx, x + s * 0.22, y + s * 0.58, s * 0.56, s * 0.26, s * 0.09);
  ctx.fillStyle = '#b98a3d';
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw * 0.85;
  ctx.stroke();
  // 前袋系绳结
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.055, y + s * 0.64);
  ctx.lineTo(cx - s * 0.085, y + s * 0.82);
  ctx.moveTo(cx + s * 0.055, y + s * 0.64);
  ctx.lineTo(cx + s * 0.085, y + s * 0.82);
  ctx.strokeStyle = '#5c3a14';
  ctx.lineWidth = Math.max(2, s * 0.036);
  ctx.stroke();
  circle(ctx, cx, y + s * 0.63, s * 0.045);
  ctx.fillStyle = '#5c3a14';
  ctx.fill();
  // 左上高光
  ovalFill(ctx, x + s * 0.30, y + s * 0.34, s * 0.10, s * 0.045, 'rgba(255,255,255,0.35)');
  ctx.restore();
};
// 题字：逐字轻微歪斜 + 上下跳动，模拟手写书法的俏皮感（原版「赵云与阿斗」不是死板的横排）。
// 其他页面（匹配完成 / 胜负大字）也调用它，所以保持默认完全居中。
Draw.prototype.brushTitle = function (ctx, text, cx, y, size, color) {
  var i, step = size * 0.90, start = cx - (text.length - 1) * step / 2;
  var rots = [-0.045, 0.035, -0.025, 0.04, -0.035, 0.03];
  var dys = [0.015, -0.015, 0.02, -0.012, 0.016];
  // 原版题字是偏细的毛笔字、无黑描边：用"深朱砂同色系细描边 + 极淡墨晕重影"模拟毛笔起收笔，
  // 大标题描边系数压到 0.022（旧版 0.04 仍显粗、像贴纸），小字保持 0.09 保证可读。
  var sw = size >= 80 ? 0.022 : 0.09;
  ctx.save();
  for (i = 0; i < text.length; i++) {
    ctx.save();
    ctx.translate(start + i * step, y + dys[i % dys.length] * size + size * 0.012);
    ctx.rotate(rots[i % rots.length]);
    ctx.globalAlpha = size >= 80 ? 0.18 : 0.26;
    this.t(ctx, text.charAt(i), 0, 0, size, '#8a2219', '#6b150f', 'brush', sw + 0.02);
    ctx.restore();
  }
  ctx.restore();
  // 主笔画（行楷）
  for (i = 0; i < text.length; i++) {
    ctx.save();
    ctx.translate(start + i * step, y + dys[i % dys.length] * size);
    ctx.rotate(rots[i % rots.length]);
    this.t(ctx, text.charAt(i), 0, 0, size, color, '#93241b', 'brush', sw);
    ctx.restore();
  }
  // 飞白墨点：只给大标题加，固定位置不随机；压小压淡，避免看起来像画面污点
  if (size >= 80) {
    var dots = [[-0.52, -0.36, 0.026], [0.56, -0.32, 0.022]];
    for (i = 0; i < dots.length; i++) {
      ovalFill(ctx, cx + dots[i][0] * size * text.length * 0.5, y + dots[i][1] * size,
        size * dots[i][2], size * dots[i][2] * 0.72, 'rgba(150,40,30,0.34)');
    }
  }
};
// 灌木丛：一团团灰绿色圆叶球，叠出云朵般的轮廓；只描外缘弧线 + 内部几笔叶脉墨线。
// blobs = [cx, cy, rx, ry]（相对棋盘质心），按传入顺序画（后面的盖前面的）。
// 写意毛笔「斗」（对应原版棋盘中央墨迹）：粗竖画即华盖旗杆，自伞下贯穿至草席；
// 中部一横左低右高、起笔顿收笔出锋；左上两点为斜墨块。全部用填充贝塞尔做出笔锋，
// 不用等宽圆头线段（那是早期"黑十字"的成因），也不套印刷字体（压窄后会挤成十字）。
function brushDou(ctx) {
  var INK = '#1b1613';
  // 竖画：上端接华盖、下端压到草席，略带弧度，上端粗、下端垂露收笔
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-11, -90);
  ctx.quadraticCurveTo(-6, -30, -7, 28);
  ctx.quadraticCurveTo(-7, 46, -4, 54);
  ctx.quadraticCurveTo(0, 58, 4, 54);
  ctx.quadraticCurveTo(7, 46, 7, 28);
  ctx.quadraticCurveTo(6, -30, 11, -90);
  ctx.closePath();
  ctx.fill();
  // 横画：左低右高，左端顿笔、右端出锋
  ctx.beginPath();
  ctx.moveTo(-60, 4);
  ctx.quadraticCurveTo(-58, -4, -50, -7);
  ctx.quadraticCurveTo(0, -16, 44, -19);
  ctx.quadraticCurveTo(54, -20, 61, -23);
  ctx.quadraticCurveTo(48, -12, 40, -9);
  ctx.quadraticCurveTo(0, -4, -48, 10);
  ctx.quadraticCurveTo(-56, 12, -60, 4);
  ctx.closePath();
  ctx.fill();
  // 左上两点：原版是两个饱满的短斜墨块（近似短横点），不是尖三角
  ctx.beginPath();
  ctx.moveTo(-46, -55);
  ctx.quadraticCurveTo(-35, -59, -23, -52);
  ctx.quadraticCurveTo(-33, -45, -46, -50);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-49, -37);
  ctx.quadraticCurveTo(-39, -41, -28, -35);
  ctx.quadraticCurveTo(-38, -29, -49, -33);
  ctx.closePath();
  ctx.fill();
}

function bushCluster(ctx, blobs, fill, line, dark, s) {
  var i, b;
  // 1) 铺底色
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    ovalFill(ctx, b[0], b[1], b[2], b[3], fill);
  }
  // 2) 体积：左上柔光 + 右下暗面，用径向柔边叠（旧版硬边高光椭圆让灌木像塑料气泡）
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    inkWash(ctx, b[0] - b[2] * 0.18, b[1] - b[3] * 0.26, b[2] * 0.92, b[3] * 0.82, '228,232,208', 0.30);
    inkWash(ctx, b[0] + b[2] * 0.20, b[1] + b[3] * 0.36, b[2] * 0.96, b[3] * 0.80, '104,114,88', 0.42);
  }
  // 3) 外缘墨线：每个球只描上半圈（略过肩），内部不描整圈，避免一团团"圆圈"
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1.6, 2.6 * s);
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.70;
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    ctx.beginPath();
    ctx.ellipse ? ctx.ellipse(b[0], b[1], b[2], b[3], 0, Math.PI * 1.06, Math.PI * 1.94) : ctx.arc(b[0], b[1], b[2], Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // 4) 叶脉笔触：每团两笔短斜弧（一笔朝左上挑、一笔朝右下收），取代旧版像"笑脸"的小圆弧
  ctx.strokeStyle = dark;
  ctx.lineWidth = Math.max(1.4, 2.2 * s);
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    ctx.beginPath();
    ctx.moveTo(b[0] - b[2] * 0.40, b[1] + b[3] * 0.12);
    ctx.quadraticCurveTo(b[0] - b[2] * 0.12, b[1] - b[3] * 0.14, b[0] + b[2] * 0.12, b[1] - b[3] * 0.02);
    ctx.stroke();
    if (i % 2 === 0) {
      ctx.beginPath();
      ctx.moveTo(b[0] + b[2] * 0.08, b[1] + b[3] * 0.32);
      ctx.quadraticCurveTo(b[0] + b[2] * 0.30, b[1] + b[3] * 0.12, b[0] + b[2] * 0.46, b[1] + b[3] * 0.26);
      ctx.stroke();
    }
  }
}
// 骑驴斗笠武将（原图右下角那只：灰蓝小驴 + 斗笠灰脸骑手 + 黄包袱）。
// 纯基本形状重画，s ≈ 整体宽度（约 168 单位），t 驱动起伏、驴耳与尾巴轻摆。
function donkeyRider(ctx, x, y, s, t) {
  var bob = Math.sin(t * 2.2) * s * 0.014;
  var ear = Math.sin(t * 3.0) * s * 0.018;
  var tail = Math.sin(t * 2.5 + 0.8) * s * 0.02;
  var lw = Math.max(2.2, s * 0.025);
  var DARK = T_INK;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 地面投影
  ovalFill(ctx, 0, s * 0.44, s * 0.42, s * 0.055, 'rgba(60,48,34,0.22)');
  // ---- 驴：四条细腿 ----
  ctx.strokeStyle = DARK;
  ctx.lineWidth = s * 0.045;
  seg(ctx, -s * 0.22, s * 0.20, -s * 0.30, s * 0.43);
  seg(ctx, -s * 0.06, s * 0.22, -s * 0.06, s * 0.44);
  seg(ctx, s * 0.10, s * 0.22, s * 0.14, s * 0.44);
  seg(ctx, s * 0.22, s * 0.20, s * 0.28, s * 0.43);
  // 尾巴
  ctx.beginPath();
  ctx.moveTo(-s * 0.36, s * 0.06);
  ctx.quadraticCurveTo(-s * 0.48 - tail, s * 0.16, -s * 0.46 - tail, s * 0.34);
  ctx.stroke();
  // ---- 驴身（灰蓝）----
  ovalFill(ctx, -s * 0.06, s * 0.12, s * 0.34, s * 0.20, '#7d94a3');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(-s * 0.06, s * 0.12, s * 0.34, s * 0.20, 0, 0, TWO_PI) : ctx.arc(-s * 0.06, s * 0.12, s * 0.30, 0, TWO_PI);
  ctx.stroke();
  // 鞍垫（浅蓝灰布）
  ovalFill(ctx, -s * 0.08, s * 0.03, s * 0.25, s * 0.10, '#9fb3bf');
  // ---- 驴头（大、圆、面向右）----
  ovalFill(ctx, s * 0.36, s * 0.02, s * 0.22, s * 0.20, '#7d94a3');
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.36, s * 0.02, s * 0.22, s * 0.20, 0, 0, TWO_PI) : ctx.arc(s * 0.36, s * 0.02, s * 0.20, 0, TWO_PI);
  ctx.stroke();
  // 驴嘴（浅色）
  ovalFill(ctx, s * 0.42, s * 0.15, s * 0.155, s * 0.105, '#b9c8d2');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.42, s * 0.15, s * 0.155, s * 0.105, 0, 0, TWO_PI) : ctx.arc(s * 0.42, s * 0.15, s * 0.13, 0, TWO_PI);
  ctx.stroke();
  // 鼻孔
  ovalFill(ctx, s * 0.38, s * 0.17, s * 0.018, s * 0.026, DARK);
  ovalFill(ctx, s * 0.47, s * 0.17, s * 0.018, s * 0.026, DARK);
  // 驴眼：大白眼眶 + 黑瞳 + 上眼皮
  ovalFill(ctx, s * 0.30, s * 0.00, s * 0.075, s * 0.070, '#f6f2e8');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.8;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.30, s * 0.00, s * 0.075, s * 0.070, 0, 0, TWO_PI) : ctx.arc(s * 0.30, s * 0.00, s * 0.070, 0, TWO_PI);
  ctx.stroke();
  ovalFill(ctx, s * 0.315, s * 0.012, s * 0.032, s * 0.036, DARK);
  // 眉线
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.7;
  ctx.beginPath();
  ctx.moveTo(s * 0.22, -s * 0.085);
  ctx.quadraticCurveTo(s * 0.30, -s * 0.105, s * 0.375, -s * 0.075);
  ctx.stroke();
  // ---- 驴耳（两只长叶形，耳尖随 t 轻摆）----
  ctx.fillStyle = '#7d94a3';
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(s * 0.20, -s * 0.10);
  ctx.quadraticCurveTo(s * 0.14 + ear, -s * 0.42, s * 0.20 + ear * 1.6, -s * 0.50);
  ctx.quadraticCurveTo(s * 0.30, -s * 0.36, s * 0.30, -s * 0.14);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(s * 0.34, -s * 0.14);
  ctx.quadraticCurveTo(s * 0.36, -s * 0.44, s * 0.44 + ear * 1.4, -s * 0.54);
  ctx.quadraticCurveTo(s * 0.50, -s * 0.36, s * 0.46, -s * 0.10);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // 耳内浅色
  ovalFill(ctx, s * 0.205 + ear * 0.6, -s * 0.30, s * 0.022, s * 0.085, '#a9bcc8');
  ovalFill(ctx, s * 0.415 + ear * 0.6, -s * 0.33, s * 0.022, s * 0.085, '#a9bcc8');
  // ---- 骑手：棕褐大衣 ----
  ovalFill(ctx, -s * 0.02, -s * 0.06, s * 0.24, s * 0.22, '#9a7b52');
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(-s * 0.02, -s * 0.06, s * 0.24, s * 0.22, 0, 0, TWO_PI) : ctx.arc(-s * 0.02, -s * 0.06, s * 0.21, 0, TWO_PI);
  ctx.stroke();
  // 骑手靴子
  ovalFill(ctx, s * 0.10, s * 0.20, s * 0.10, s * 0.055, '#4a4f55');
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.10, s * 0.20, s * 0.10, s * 0.055, 0, 0, TWO_PI) : ctx.arc(s * 0.10, s * 0.20, s * 0.08, 0, TWO_PI);
  ctx.lineWidth = lw * 0.8; ctx.stroke();
  // 黄包袱（背在左后，大而圆）
  ovalFill(ctx, -s * 0.26, 0, s * 0.16, s * 0.17, '#d4a23c');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(-s * 0.26, 0, s * 0.16, s * 0.17, 0, 0, TWO_PI) : ctx.arc(-s * 0.26, 0, s * 0.14, 0, TWO_PI);
  ctx.stroke();
  ovalFill(ctx, -s * 0.30, -s * 0.05, s * 0.045, s * 0.07, 'rgba(255,240,180,0.5)');
  // 包袱系带
  ctx.strokeStyle = '#7a5a20';
  ctx.lineWidth = lw * 0.7;
  seg(ctx, -s * 0.18, -s * 0.17, -s * 0.08, -s * 0.24);
  // ---- 骑手头：白巾灰脸 + 大眼 + 斗笠 ----
  // 白巾两侧垂带
  ctx.fillStyle = '#f3ecdc';
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.8;
  rr(ctx, s * 0.06, -s * 0.33, s * 0.08, s * 0.30, s * 0.03);
  ctx.fill(); ctx.stroke();
  // 灰蓝方脸
  rr(ctx, -s * 0.11, -s * 0.37, s * 0.28, s * 0.20, s * 0.06);
  ctx.fillStyle = '#8899a2';
  ctx.fill();
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 白巾上沿（额带）
  ctx.fillStyle = '#f3ecdc';
  rr(ctx, -s * 0.11, -s * 0.385, s * 0.29, s * 0.06, s * 0.03);
  ctx.fill();
  ctx.stroke();
  // 两只大眼（白 + 黑瞳）
  ovalFill(ctx, s * 0.00, -s * 0.275, s * 0.042, s * 0.046, '#fbf8ef');
  ovalFill(ctx, s * 0.10, -s * 0.275, s * 0.042, s * 0.046, '#fbf8ef');
  circle(ctx, s * 0.008, -s * 0.27, s * 0.020); ctx.fillStyle = DARK; ctx.fill();
  circle(ctx, s * 0.108, -s * 0.27, s * 0.020); ctx.fill();
  // 连心眉
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.9;
  seg(ctx, -s * 0.04, -s * 0.315, s * 0.13, -s * 0.315);
  // 嘴
  ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  ctx.moveTo(s * 0.00, -s * 0.20);
  ctx.quadraticCurveTo(s * 0.045, -s * 0.175, s * 0.09, -s * 0.20);
  ctx.stroke();
  // 斗笠（原图约 1.5 倍脸宽的矮三角，浅棕，尖在头顶偏左）
  ctx.beginPath();
  ctx.moveTo(-s * 0.20, -s * 0.36);
  ctx.lineTo(s * 0.30, -s * 0.36);
  ctx.lineTo(s * 0.04, -s * 0.58);
  ctx.closePath();
  var hg = ctx.createLinearGradient(0, -s * 0.58, 0, -s * 0.36);
  hg.addColorStop(0, '#e3c088');
  hg.addColorStop(1, '#c79c5e');
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 斗笠竹骨线
  ctx.lineWidth = lw * 0.55;
  ctx.strokeStyle = 'rgba(60,40,20,0.55)';
  seg(ctx, s * 0.04, -s * 0.56, -s * 0.12, -s * 0.37);
  seg(ctx, s * 0.04, -s * 0.56, s * 0.05, -s * 0.37);
  seg(ctx, s * 0.04, -s * 0.56, s * 0.21, -s * 0.37);
  // 缰绳
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  ctx.moveTo(s * 0.08, -s * 0.12);
  ctx.quadraticCurveTo(s * 0.24, -s * 0.04, s * 0.24, s * 0.04);
  ctx.stroke();
  ctx.restore();
}
// 首页中部棋盘场景（v0.8 按 TapTap 原图重画）：
// 3×3 透视木牌（四角/行分界取自原图实测，双线性插值出每格）+ 中心草席 +
// 黑「斗」+ 金色华盖流苏 + 赭色「赵云」+ 斜插长枪（红缨）+ 骑驴斗笠武将 + 两侧灌木。
// 全部相对棋盘「质心」的坐标在 config/home-layout.js 的 board 里；s 是整页缩放。
Draw.prototype.isoBoard = function (ctx, G, game, t, dropY) {
  var BC = HOME.board, B = G.board, S = B.s;
  var i, j, u, v, p0, p1;
  // 双线性取棋盘内一点：u 横向 0..1（左→右），v 纵向 0..1（顶→底）
  function pt(uu, vv) {
    var ax = BC.tl[0] + (BC.tr[0] - BC.tl[0]) * uu, ay = BC.tl[1] + (BC.tr[1] - BC.tl[1]) * uu;
    var bx = BC.bl[0] + (BC.br[0] - BC.bl[0]) * uu, by = BC.bl[1] + (BC.br[1] - BC.bl[1]) * uu;
    return [ax + (bx - ax) * vv, ay + (by - ay) * vv];
  }
  var sway = Math.sin(t * 1.7) * 0.05;
  ctx.save();
  ctx.translate(B.cx, B.cy + (dropY || 0));
  ctx.scale(S, S);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. 棋盘脚下的大地暖色晕染 + 投影（棋盘本身也投下一层软影，让它"浮"在纸上）
  ovalFill(ctx, 6, 66, 300, 132, 'rgba(226,211,182,0.50)');
  ovalFill(ctx, -38, 116, 214, 26, 'rgba(92,78,60,0.30)');
  ctx.save();
  ctx.translate(0, 12);
  ctx.beginPath();
  ctx.moveTo(BC.tl[0], BC.tl[1]); ctx.lineTo(BC.tr[0], BC.tr[1]); ctx.lineTo(BC.br[0], BC.br[1]); ctx.lineTo(BC.bl[0], BC.bl[1]);
  ctx.closePath();
  ctx.fillStyle = 'rgba(74,60,42,0.20)';
  ctx.fill();
  ctx.restore();

  // 2. 两侧与背后的灌木（垫在棋盘后面，被棋盘压住内缘）
  bushCluster(ctx, BC.bushL, BC.bushFill, BC.bushLine, BC.bushDark, S);
  bushCluster(ctx, BC.bushR, BC.bushFill, BC.bushLine, BC.bushDark, S);

  // 3. 木牌格子：先铺全部格面，再统一压网格线（线是压在格缝上的粗褐线）
  //    列分界用 BC.colU（原图中列更宽，不是三等分），行分界用 BC.rowV（底行更矮）。
  var cols = BC.cols, rows = BC.rows, c0, c1, c2, c3, CU = BC.colU;
  for (j = 0; j < rows; j++) {
    for (i = 0; i < cols; i++) {
      if (i === 1 && j === 1) continue;    // 中心格留给草席
      u = CU[i]; v = BC.rowV[j];
      c0 = pt(u, BC.rowV[j]);
      c1 = pt(CU[i + 1], BC.rowV[j]);
      c2 = pt(CU[i + 1], BC.rowV[j + 1]);
      c3 = pt(u, BC.rowV[j + 1]);
      ctx.beginPath();
      ctx.moveTo(c0[0], c0[1]); ctx.lineTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.lineTo(c3[0], c3[1]);
      ctx.closePath();
      // 格面：上亮下暗的一点渐变（每格单独取中点做竖向渐变）
      var mx = (c0[0] + c2[0]) / 2, my = (c0[1] + c2[1]) / 2;
      var tg = ctx.createLinearGradient(mx, my - 12, mx, my + 12);
      tg.addColorStop(0, '#fdfaf0');
      tg.addColorStop(0.55, BC.tile);
      tg.addColorStop(1, '#f1e8d3');
      ctx.fillStyle = tg;
      ctx.fill();
      // 手绘感：每格按行列叠一层极轻的暖色差，避免整片死白
      var tone = ((i * 3 + j * 5) % 4) * 0.012;
      if (tone > 0) {
        ctx.fillStyle = 'rgba(214,190,150,' + tone.toFixed(3) + ')';
        ctx.fill();
      }
      // 格内下沿一点暗影，显得有厚度
      ctx.beginPath();
      ctx.moveTo(c3[0], c3[1]); ctx.lineTo(c2[0], c2[1]);
      ctx.strokeStyle = 'rgba(150,128,96,0.35)';
      ctx.lineWidth = 5;
      ctx.stroke();
      // 木牌倒角：沿格内缩 5 单位描一圈细暖白线，格面不再是死白平板
      var bx0 = (c0[0] + c3[0]) / 2, by0 = (c0[1] + c3[1]) / 2;
      ctx.strokeStyle = 'rgba(255,252,240,0.55)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(c0[0] + (bx0 - c0[0]) * 0.16 + 2, c0[1] + (by0 - c0[1]) * 0.16 + 3);
      ctx.lineTo(c1[0] + (bx0 - c1[0]) * 0.16 - 2, c1[1] + (by0 - c1[1]) * 0.16 + 3);
      ctx.stroke();
    }
  }
  // 4. 中心草席（深橄榄，带草编斜纹与横纬线）
  var MT = BC.mat;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(MT.tl[0], MT.tl[1]); ctx.lineTo(MT.tr[0], MT.tr[1]); ctx.lineTo(MT.br[0], MT.br[1]); ctx.lineTo(MT.bl[0], MT.bl[1]);
  ctx.closePath();
  var mg = ctx.createLinearGradient(0, MT.tl[1], 0, MT.bl[1]);
  mg.addColorStop(0, '#94854f');
  mg.addColorStop(0.5, '#847848');
  mg.addColorStop(1, '#726742');
  ctx.fillStyle = mg;
  ctx.fill();
  ctx.clip();
  // 草编纹：斜线 + 横线（按新草席的包围盒铺，被 clip 裁掉多余部分）
  var mX0 = MT.bl[0] - 6, mX1 = MT.tr[0] + 6, mY0 = Math.min(MT.tl[1], MT.tr[1]) - 4, mY1 = Math.max(MT.bl[1], MT.br[1]) + 4;
  ctx.strokeStyle = 'rgba(70,62,32,0.42)';
  ctx.lineWidth = 2.4;
  for (i = 0; i < 30; i++) seg(ctx, mX0 + i * 11, mY0 - 10, mX0 + i * 11 - 34, mY1 + 10);
  ctx.strokeStyle = 'rgba(190,172,110,0.30)';
  ctx.lineWidth = 2;
  for (j = 0; j < 9; j++) seg(ctx, mX0, mY0 + j * 10.5, mX1, mY0 + j * 10.5 - 6);
  // 席面中央一点受光
  ovalFill(ctx, 20, 8, 44, 12, 'rgba(220,200,130,0.18)');
  ctx.restore();
  ctx.strokeStyle = '#211a12';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(MT.tl[0], MT.tl[1]); ctx.lineTo(MT.tr[0], MT.tr[1]); ctx.lineTo(MT.br[0], MT.br[1]); ctx.lineTo(MT.bl[0], MT.bl[1]);
  ctx.closePath();
  ctx.stroke();

  // 5. 网格线：外框 + 三条纵缝（u=1/3、2/3 贯穿全高）+ 两条横缝（v=rowV[1]、rowV[2]）
  ctx.strokeStyle = BC.lineColor;
  ctx.lineWidth = BC.line;
  ctx.beginPath();
  ctx.moveTo(BC.tl[0], BC.tl[1]); ctx.lineTo(BC.tr[0], BC.tr[1]); ctx.lineTo(BC.br[0], BC.br[1]); ctx.lineTo(BC.bl[0], BC.bl[1]);
  ctx.closePath();
  ctx.stroke();
  ctx.lineWidth = BC.line * 0.82;
  for (i = 1; i < cols; i++) {
    p0 = pt(CU[i], 0); p1 = pt(CU[i], 1);
    seg(ctx, p0[0], p0[1], p1[0], p1[1]);
  }
  for (j = 1; j < rows; j++) {
    p0 = pt(0, BC.rowV[j]); p1 = pt(1, BC.rowV[j]);
    seg(ctx, p0[0], p0[1], p1[0], p1[1]);
  }
  // 外框再压一道浅色细线，增加木牌倒角感
  ctx.strokeStyle = 'rgba(255,250,236,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(BC.tl[0] + 5, BC.tl[1] + 5); ctx.lineTo(BC.tr[0] - 5, BC.tr[1] + 5);
  ctx.stroke();

  // 6. 赭色「赵云」（压在棋盘前缘，略送到前格上）；用行楷，和原版毛笔字更接近
  //    行楷字形更宽，字距从 108 拉到 140、描边减细，避免"赵""云"粘成一团
  var ZY = BC.zhaoyun;
  this.line(ctx, '赵', ZY.dx - ZY.gap / 2, ZY.dy, ZY.size, '#94651f', 'center', '#6a4715', 'brush', 0.045);
  this.line(ctx, '云', ZY.dx + ZY.gap / 2, ZY.dy, ZY.size, '#94651f', 'center', '#6a4715', 'brush', 0.045);

  // 7. 「斗」头顶的金色华盖：梯形伞面 + 顶珠 + 垂下的小流苏（随 t 摆动）。
  //    先画华盖再画「斗」，让墨色竖画压在流苏前面（和原图层次一致）。
  var CN = BC.canopy;
  var cx0 = CN.dx, cy0 = CN.dy, cw = CN.w, ch = CN.h;
  ctx.save();
  ctx.translate(cx0, cy0);
  ctx.rotate(sway * 0.5);
  // 流苏（先画，伞面压住根部）
  ctx.strokeStyle = '#d9a52e';
  ctx.lineWidth = 4;
  for (i = -3; i <= 3; i++) {
    var tx = i * cw * 0.105, tl = CN.tassel * (0.82 + 0.18 * (i & 1 ? 1 : -1)) + Math.sin(t * 2.6 + i * 0.7) * 3;
    ctx.beginPath();
    ctx.moveTo(tx, ch * 0.28);
    ctx.quadraticCurveTo(tx + 2, ch * 0.28 + tl * 0.6, tx + Math.sin(t * 2.2 + i) * 3, ch * 0.28 + tl);
    ctx.stroke();
  }
  ctx.fillStyle = '#f0c245';
  for (i = -3; i <= 3; i++) ovalFill(ctx, i * cw * 0.105 + Math.sin(t * 2.2 + i) * 3, ch * 0.28 + CN.tassel * 0.92, 3.4, 3.4, '#f0c245');
  // 伞面
  ctx.beginPath();
  ctx.moveTo(-cw * 0.50, ch * 0.26);
  ctx.lineTo(-cw * 0.30, -ch * 0.40);
  ctx.quadraticCurveTo(0, -ch * 0.62, cw * 0.30, -ch * 0.40);
  ctx.lineTo(cw * 0.50, ch * 0.26);
  ctx.quadraticCurveTo(0, ch * 0.40, -cw * 0.50, ch * 0.26);
  ctx.closePath();
  var cg = ctx.createLinearGradient(0, -ch * 0.5, 0, ch * 0.4);
  cg.addColorStop(0, '#f6d266');
  cg.addColorStop(0.6, '#e8b23a');
  cg.addColorStop(1, '#c88d26');
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.strokeStyle = '#2a1c10';
  ctx.lineWidth = 5;
  ctx.stroke();
  // 伞沿金边 + 一排小珠（华盖的华贵感）
  ctx.strokeStyle = '#8a5a18';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-cw * 0.50, ch * 0.26);
  ctx.quadraticCurveTo(0, ch * 0.40, cw * 0.50, ch * 0.26);
  ctx.stroke();
  for (i = -2; i <= 2; i++) {
    ovalFill(ctx, i * cw * 0.18, ch * 0.33 + (1 - Math.abs(i) * 0.3) * 2, 3.6, 3.6, '#f7d868');
  }
  // 伞骨
  ctx.strokeStyle = 'rgba(90,58,16,0.55)';
  ctx.lineWidth = 2.4;
  seg(ctx, -cw * 0.26, -ch * 0.02, cw * 0.26, -ch * 0.02);
  seg(ctx, 0, -ch * 0.36, 0, ch * 0.26);
  // 顶珠
  circle(ctx, 0, -ch * 0.46, ch * 0.15);
  ctx.fillStyle = '#f7d868';
  ctx.fill();
  ctx.strokeStyle = '#2a1c10';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // 8. 大黑「斗」：写意手绘（原版真相）。竖画即华盖旗杆、横画出锋、两点斜墨。
  var DO = BC.dou;
  ctx.save();
  ctx.translate(DO.dx, DO.dy);
  ctx.rotate(-0.02 + sway * 0.22);
  // 墨晕底：字后一层极淡墨气，让字"落"在纸上
  inkWash(ctx, 0, 4, 66, 96, '32,25,18', 0.10);
  // 淡墨重影：偏下偏右 3px，模拟毛笔落墨的墨韵
  ctx.save();
  ctx.translate(2.5, 3.5);
  ctx.globalAlpha = 0.22;
  brushDou(ctx);
  ctx.restore();
  brushDou(ctx);
  ctx.restore();

  // 9. 斜插长枪：白杆 + 菱形银枪头 + 红缨（从草席前一直插到棋盘下方）
  var SP = BC.spear;
  var dxs = SP.tx - SP.bx, dys = SP.ty - SP.by, len = Math.sqrt(dxs * dxs + dys * dys);
  var ux = dxs / len, uy = dys / len, nx = -uy, ny = ux;
  // 枪杆：深描边 + 白芯（加粗，原版枪杆很醒目）
  ctx.strokeStyle = '#1c1611';
  ctx.lineWidth = 17;
  seg(ctx, SP.bx, SP.by, SP.tx - ux * SP.blade * 0.4, SP.ty - uy * SP.blade * 0.4);
  ctx.strokeStyle = '#f6f2e6';
  ctx.lineWidth = 8.5;
  seg(ctx, SP.bx, SP.by, SP.tx - ux * SP.blade * 0.4, SP.ty - uy * SP.blade * 0.4);
  // 枪尾小帽
  ovalFill(ctx, SP.bx, SP.by, 6, 6, '#1c1611');
  ovalFill(ctx, SP.bx - ux * 3, SP.by - uy * 3, 2.4, 2.4, '#cfc9b8');
  // 红缨：从枪头根部往下飘的两片红
  var tx0 = SP.tx - ux * SP.blade * 0.85, ty0 = SP.ty - uy * SP.blade * 0.85;
  var fl = Math.sin(t * 3.1) * 4;
  ctx.fillStyle = '#c8432f';
  ctx.strokeStyle = '#3a140e';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(tx0 + nx * 2, ty0 + ny * 2);
  ctx.quadraticCurveTo(tx0 - nx * 16 + fl, ty0 - ny * 16 + 12, tx0 - nx * 14 + fl * 1.6, ty0 - ny * 14 + 34);
  ctx.quadraticCurveTo(tx0 - nx * 2, ty0 - ny * 2 + 18, tx0 - nx * 2, ty0 - ny * 2 + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx0 - nx * 2, ty0 - ny * 2);
  ctx.quadraticCurveTo(tx0 - nx * 22 + fl, ty0 - ny * 22 + 8, tx0 - nx * 22 + fl * 1.8, ty0 - ny * 22 + 26);
  ctx.quadraticCurveTo(tx0 - nx * 8, ty0 - ny * 8 + 14, tx0 - nx * 6, ty0 - ny * 6 + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 菱形银枪头
  ctx.beginPath();
  ctx.moveTo(SP.tx, SP.ty);
  ctx.lineTo(SP.tx - ux * SP.blade * 0.5 + nx * SP.bladeW * 0.5, SP.ty - uy * SP.blade * 0.5 + ny * SP.bladeW * 0.5);
  ctx.lineTo(SP.tx - ux * SP.blade, SP.ty - uy * SP.blade);
  ctx.lineTo(SP.tx - ux * SP.blade * 0.5 - nx * SP.bladeW * 0.5, SP.ty - uy * SP.blade * 0.5 - ny * SP.bladeW * 0.5);
  ctx.closePath();
  ctx.fillStyle = '#fbf8ef';
  ctx.fill();
  ctx.strokeStyle = '#1c1611';
  ctx.lineWidth = 4.5;
  ctx.stroke();
  // 枪头中脊线
  ctx.strokeStyle = 'rgba(120,110,96,0.7)';
  ctx.lineWidth = 2;
  seg(ctx, SP.tx - ux * 5, SP.ty - uy * 5, SP.tx - ux * SP.blade * 0.9, SP.ty - uy * SP.blade * 0.9);

  // 10. 前缘两小丛灌木/草，压住棋盘前角，让棋盘"长"在草丛里（画在骑手之前，别挡住骑手的脸）
  bushCluster(ctx, [[-202, 96, 34, 24], [-170, 108, 30, 20]], BC.bushFill, BC.bushLine, BC.bushDark, S);
  bushCluster(ctx, [[256, 76, 34, 24], [282, 90, 28, 20]], BC.bushFill, BC.bushLine, BC.bushDark, S);

  // 11. 骑驴斗笠武将（右下，压在棋盘右前角外）
  var RD = BC.rider;
  donkeyRider(ctx, RD.dx, RD.dy, RD.s, t);
  ctx.restore();
};

// ---------- 匹配完成页 ----------
Draw.prototype.match = function (ctx, L, game) {
  var buttons = [], m = game.match, i;
  this.brushTitle(ctx, '匹配完成', W / 2, L.safeTop + 110, 64, RED);
  var oppName = '对手', oppStars = m.oppStars, meStars = game.data.stars;
  // 对手（上半蓝幡）
  this.hangBanner(ctx, 108, 210, 534, 150, '#3f6f96', '#2a4a6a');
  this.avatar(ctx, 500, 244, 84, 'guanyu', null);
  this.line(ctx, game.oppRankName(), 350, 270, 34, '#f2ead8');
  this.dyn(ctx, '胜率 ' + m.oppRate + '%', 350, 318, 24, '#f2ead8');
  // 我（下半红幡）
  this.hangBanner(ctx, 108, 500, 534, 150, '#a8483a', '#6f2018');
  this.avatar(ctx, 160, 534, 84, game.data.avatar, null);
  this.line(ctx, game.rank().name, 360, 560, 34, '#fff2e2');
  this.dyn(ctx, '胜率 ' + game.myRate() + '%', 360, 608, 24, '#fff2e2');
  sword(ctx, W / 2 - 34, 440, 64, 0.7);
  sword(ctx, W / 2 + 34, 440, 64, -0.7);
  this.dyn(ctx, '正在进入战场…', W / 2, L.H - 120, 24, 'rgba(70,58,44,0.7)');
  buttons.push({ x: 0, y: 0, w: W, h: L.H, id: 'skipMatch' });
  return buttons;
};
Draw.prototype.hangBanner = function (ctx, x, y, w, h, fill, edge) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - 22);
  ctx.quadraticCurveTo(x + w * 0.72, y + h + 4, x + w * 0.5, y + h - 14);
  ctx.quadraticCurveTo(x + w * 0.28, y + h + 4, x, y + h - 22);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,220,0.25)';
  ctx.lineWidth = 1.5;
  seg(ctx, x + 10, y + 12, x + w - 10, y + 12);
};

// ---------- 战斗页 ----------
Draw.prototype.battle = function (ctx, L, game, alpha) {
  var bt = game.battle, B0 = bt.boards[0], B1 = bt.boards[1], buttons = [], i;
  // 有覆盖层（暂停/战报/说明/营帐）时，底下的棋盘和按钮只画不响应，避免挡住弹窗按钮
  var ui = game.overlay && game.overlay !== 'intro' ? [] : buttons;
  // 顶部。原版：方形深色暂停钮 + 深色毛笔馒头胶囊 + 黑墨地图名 + 第N波（32 文档事实 20–22）
  this.pauseIcon(ctx, L.pause, ui);
  this.inkPill(ctx, L.bread.x, L.bread.y, L.bread.w, L.bread.h);
  this.dyn(ctx, String(B0.gold), L.bread.x + L.bread.w * 0.62, L.bread.y + L.bread.h / 2, 26, '#241d16', 'center');
  this.line(ctx, bt.map.name, W / 2, L.mapNameY, 40, '#241d16', 'center', null, 'brush');
  this.line(ctx, '第' + Math.max(1, B0.wave) + '波', W / 2, L.waveY, 27, INK, 'center');

  // 顶部装饰：远山 + 小鹿 + 草丛剪影（原版顶栏背景点缀，32 文档事实 24）
  // 原版巨鹿顶栏右侧只有淡剪影，没有图标；上一轮自加的 cheep/staff 已移除（33 文档事实 5）
  ctx.save();
  mountain(ctx, W * 0.16, L.board.y - L.board.cell * 0.15, 260, 60, 'rgba(94,80,62,0.10)');
  mountain(ctx, W * 0.62, L.board.y - L.board.cell * 0.1, 220, 46, 'rgba(94,80,62,0.08)');
  donkeyRider(ctx, W * 0.2, L.board.y - L.board.cell * 0.34, 15, game.time / 1000);
  deer(ctx, W - 70, L.board.y - L.board.cell * 0.16, 28, 'rgba(94,80,62,0.2)');
  tuft(ctx, W * 0.72, L.board.y - L.board.cell * 0.18, 16, 'rgba(90,72,52,0.18)');
  tuft(ctx, W * 0.34, L.board.y - L.board.cell * 0.16, 12, 'rgba(90,72,52,0.15)');
  tuft(ctx, W - 34, L.board.y - L.board.cell * 0.2, 14, 'rgba(90,72,52,0.16)');
  ctx.restore();
  // 棋盘
  this.board(ctx, L, game, ui, alpha);

  // 底部：营 + 5 张征兵卡 + 居中的征兵按钮（和原版视频一致，农/练兵/撤兵收进营帐）
  this.campBtn(ctx, L.camp, ui);
  this.bench(ctx, L, game, ui);
  this.summonBtn(ctx, L.summon, game, ui);

  // 拖拽影子 / 选中提示
  this.hints(ctx, L, game);
  this.ghost(ctx, L, game);
  this.fx(ctx, L, game);
  this.toastAndBanner(ctx, L, game);

  // 覆盖层
  if (game.overlay === 'pause') this.pausePanel(ctx, L, game, buttons);
  else if (game.overlay === 'result') this.resultPanel(ctx, L, game, buttons);
  else if (game.overlay === 'camp') this.campPanel(ctx, L, game, buttons);
  else if (game.overlay === 'help') this.help(ctx, L, game, buttons);
  else if (game.overlay === 'intro') this.intro(ctx, L, game);
  return buttons;
};

Draw.prototype.pauseIcon = function (ctx, p, buttons) {
  // 原版是深色圆角方形 + 白‖（32 文档事实 22）
  var s = p.r * 1.7;
  rr(ctx, p.x - s / 2, p.y - s / 2, s, s, s * 0.24);
  ctx.fillStyle = 'rgba(58,50,40,0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,226,196,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(p.x - 8, p.y - 10, 6, 20);
  ctx.fillRect(p.x + 2, p.y - 10, 6, 20);
  buttons.push({ x: p.x - p.r - 8, y: p.y - p.r - 8, w: p.r * 2 + 16, h: p.r * 2 + 16, id: 'pause' });
};
// 深色毛笔形馒头计数胶囊：深墨不规则长条 + 内缩浅边 + 左侧白馒头（原版顶栏样式）
Draw.prototype.inkPill = function (ctx, x, y, w, h) {
  ctx.beginPath();
  ctx.moveTo(x + h * 0.6, y - h * 0.06);
  ctx.lineTo(x + w - h * 0.5, y - h * 0.02);
  ctx.lineTo(x + w + 2, y + h * 0.5);
  ctx.lineTo(x + w - h * 0.5, y + h * 1.02);
  ctx.lineTo(x + h * 0.55, y + h * 1.06);
  ctx.quadraticCurveTo(x - h * 0.35, y + h * 0.5, x + h * 0.6, y - h * 0.06);
  ctx.closePath();
  ctx.fillStyle = '#3a332c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,226,196,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  bread(ctx, x + h * 0.78, y + h * 0.5, h * 0.32);
};
Draw.prototype.campBtn = function (ctx, r, buttons) {
  // 立体帐篷：深棚顶 + 棚身 + 白"营"（原版营帐造型，32 文档事实 26）
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.5, r.y + 2);
  ctx.lineTo(r.x + r.w + 4, r.y + r.h * 0.42);
  ctx.lineTo(r.x - 4, r.y + r.h * 0.42);
  ctx.closePath();
  ctx.fillStyle = '#4a4038';
  ctx.fill();
  ctx.strokeStyle = '#241d16';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // 棚檐下的帐身
  rr(ctx, r.x, r.y + r.h * 0.36, r.w, r.h * 0.64, 4);
  ctx.fillStyle = '#6b5b4c';
  ctx.fill();
  ctx.stroke();
  // 门口描线
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.5, r.y + r.h * 0.44);
  ctx.lineTo(r.x + r.w * 0.86, r.y + r.h);
  ctx.lineTo(r.x + r.w * 0.14, r.y + r.h);
  ctx.closePath();
  ctx.strokeStyle = 'rgba(20,14,10,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '营', r.x + r.w / 2, r.y + r.h * 0.68, Math.round(r.w * 0.44), '#f2e6cc');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'camp' });
};
Draw.prototype.roundBtn = function (ctx, p, label, buttons, id, enabled, corner) {
  circle(ctx, p.x, p.y, p.r);
  ctx.fillStyle = enabled ? '#3a332c' : '#6b6458';
  ctx.fill();
  ctx.strokeStyle = enabled ? '#1f1b16' : '#4a443a';
  ctx.lineWidth = 3;
  ctx.stroke();
  var size = label.length > 1 ? p.r * 0.62 : p.r * 0.95;
  this.line(ctx, label, p.x, p.y + (label.length > 1 ? 0 : 1), size, enabled ? '#f2e6cc' : '#b8b0a0');
  if (corner) this.dyn(ctx, corner, p.x + p.r * 0.7, p.y - p.r * 0.7, 18, GOLD);
  buttons.push({ x: p.x - p.r - 8, y: p.y - p.r - 8, w: p.r * 2 + 16, h: p.r * 2 + 16, id: id });
};
Draw.prototype.summonBtn = function (ctx, r, game, buttons) {
  // 原版：奶油红底 + 深棕 3D 底边，上行大字"征兵"、下行馒头+数字（33 文档事实 2）
  // 馒头不够时整钮变深黑棕（禁用态，32 文档事实 25）
  var B = game.battle.boards[0], cost = B.summonCost(), can = B.gold >= cost && !game.battle.ended;
  var h = r.h, fs = Math.round(h * 0.38), fs2 = Math.round(h * 0.27), br = h * 0.13;
  rr(ctx, r.x, r.y + h * 0.12, r.w, h * 0.88, 12);
  ctx.fillStyle = can ? '#8a5a38' : '#4a4238';
  ctx.fill();
  ctx.strokeStyle = '#2f2318';
  ctx.lineWidth = 3;
  ctx.stroke();
  // 亮面主体（上移，露出底部厚边）
  rr(ctx, r.x + 3, r.y + 2, r.w - 6, h * 0.82, 10);
  ctx.fillStyle = can ? '#c1603f' : '#5f564a';
  ctx.fill();
  ctx.strokeStyle = can ? '#7a3a24' : '#3a332b';
  ctx.lineWidth = 2;
  ctx.stroke();
  rr(ctx, r.x + 8, r.y + 7, r.w - 16, h * 0.68, 8);
  ctx.strokeStyle = 'rgba(255,235,210,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '征兵', r.x + r.w / 2, r.y + h * 0.34, fs, '#fff2dc', 'center', 'rgba(60,30,18,0.55)');
  bread(ctx, r.x + r.w / 2 - fs2 * 1.15, r.y + h * 0.68, br);
  this.dyn(ctx, String(cost), r.x + r.w / 2 - fs2 * 0.2, r.y + h * 0.70, fs2, '#fff2dc', 'left');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'summon' });
};

Draw.prototype.board = function (ctx, L, game, buttons, alpha) {
  var R = L.board, bt = game.battle, map = bt.map, cols = map.cols, rows = map.rows;
  var i, c, r, cr, z, cell = R.cell, x0 = R.x, y0 = R.y, half = Math.floor(rows / 2);
  var tone = TONES[map.tone] || TONES.green;
  // 外框
  ctx.fillStyle = 'rgba(70,56,40,0.20)';
  ctx.fillRect(x0 - 6, y0 - 6, cell * cols + 12, cell * rows + 12);
  // 左右两条完整的行军道（在棋盘框外，从上贯穿到下）。
  // 35 文档事实 1/2/3：原版通道宽约 1 格、底色与荒地同色（灰粉褐，和宣纸背景区分明显）、
  // 按行有横向石缝、外侧有墨线描边；之前画成 0.62 格浅土黄 + 极淡边线，混在纸色里看不清。
  var laneW = R.lane + 4, lx0 = x0 - laneW, rx0 = x0 + cell * cols;
  ctx.fillStyle = WASTE;
  ctx.fillRect(lx0, y0, laneW, cell * rows);
  ctx.fillRect(rx0, y0, laneW, cell * rows);
  // 按行的横向石缝（与棋盘行线对齐，让通道读起来是"一条分格的路"）
  ctx.strokeStyle = 'rgba(70,56,40,0.18)';
  ctx.lineWidth = 1;
  for (r = 1; r < rows; r++) {
    seg(ctx, lx0, y0 + r * cell, x0 - 2, y0 + r * cell);
    seg(ctx, rx0 + 2, y0 + r * cell, rx0 + laneW, y0 + r * cell);
  }
  // 外侧墨线描边（通道外缘）与上下封边
  ctx.strokeStyle = 'rgba(60,48,36,0.5)';
  ctx.lineWidth = 2;
  seg(ctx, lx0, y0, lx0, y0 + cell * rows);
  seg(ctx, rx0 + laneW, y0, rx0 + laneW, y0 + cell * rows);
  ctx.strokeStyle = 'rgba(60,48,36,0.28)';
  ctx.lineWidth = 1.5;
  seg(ctx, lx0, y0, x0 - 2, y0);
  seg(ctx, lx0, y0 + cell * rows, x0 - 2, y0 + cell * rows);
  seg(ctx, rx0 + 2, y0, rx0 + laneW, y0);
  seg(ctx, rx0 + 2, y0 + cell * rows, rx0 + laneW, y0 + cell * rows);
  // 行军道上的方向箭头（入口两只折线箭头，铺满整条道的方向感由石缝和敌人走位体现）
  this.arrows(ctx, R, 0);
  this.arrows(ctx, R, 1);

  // 格子。上半场（对手）整体更暗；放下单位后格子变白并一直保持。
  var cells0 = bt.boards[0].cells, cells1 = bt.boards[1].cells;
  for (i = 0; i < cols * rows; i++) {
    c = i % cols; r = Math.floor(i / cols);
    cr = { x: x0 + c * cell, y: y0 + r * cell, w: cell, h: cell };
    z = r < half ? cells1[i] : cells0[i];
    if (z === 0) {
      ctx.fillStyle = '#8f7a60';
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = 'rgba(50,40,30,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
      ctx.strokeStyle = 'rgba(60,48,36,0.25)';
      seg(ctx, cr.x + 6, cr.y + cr.h * 0.58, cr.x + cr.w - 6, cr.y + cr.h * 0.58);
    } else if (z === 1) {
      ctx.fillStyle = WASTE;
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = 'rgba(70,56,40,0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
      tuft(ctx, cr.x + cr.w * 0.28, cr.y + cr.h * 0.68, cr.h * 0.16, 'rgba(90,72,52,0.35)');
    } else if (z === 3) {
      // 空白格：圆角白瓦片 + 底部投影（原版是麻将牌质感，见 32 文档事实 2）
      ctx.fillStyle = 'rgba(60,48,36,0.18)';
      rr(ctx, cr.x + 2, cr.y + 4, cr.w - 5, cr.h - 5, cr.w * 0.12);
      ctx.fill();
      ctx.fillStyle = '#f7f2e2';
      rr(ctx, cr.x + 2, cr.y + 1, cr.w - 5, cr.h - 6, cr.w * 0.12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,56,40,0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.fillStyle = r < half ? tone.enemy : tone.my;
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = tone.edge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    }
  }
  // 原版上下半场明暗一致，不压暗层（32 文档事实 4）
  // 分界装饰线：按地图折线画；巨鹿走石脊锯齿线，直线图沿用草带（32 文档事实 3）
  if (map.divider) this.ridge(ctx, R, map);
  else this.divider(ctx, R);
  // 外框粗线
  ctx.strokeStyle = '#33281c';
  ctx.lineWidth = 5;
  ctx.strokeRect(x0 - 2, y0 - 2, cell * cols + 4, cell * rows + 4);
  // 通道入口角落的墨色花丛：左道左下角、右道右上角（原版两处对称，35 文档事实 4）
  inkBush(ctx, x0 - R.lane * 0.5 - 2, y0 + cell * rows - cell * 0.05, cell * 0.38, 'rgba(58,48,38,0.72)');
  inkBush(ctx, x0 + cell * cols + R.lane * 0.5 + 2, y0 + cell * 0.08, cell * 0.38, 'rgba(58,48,38,0.72)');

  // 点击整块棋盘
  buttons.push({ x: x0, y: y0, w: cell * cols, h: cell * rows, id: 'board', cell: true });

  // 单位（先下后上，避免遮挡）
  this.units(ctx, L, game, 0);
  this.units(ctx, L, game, 1);
  // 敌人
  this.enemies(ctx, L, game, 0, alpha);
  this.enemies(ctx, L, game, 1, alpha);
  // 角落的斗
  this.dou(ctx, R, game, 0);
  this.dou(ctx, R, game, 1);
};

Draw.prototype.arrows = function (ctx, R, side) {
  // 入口两只折线箭头（原版 70 秒帧 big0070 实测）：沿通道流向，前面一只实色朱红带墨边，
  // 后面一只淡红拖尾；左道从下往上（亮箭头在更上方），右道从上往下（亮箭头在更下方）。
  // 之前画的是小实心三角，尺寸小、没有拖尾，玩家注意不到。
  var x = side === 0 ? R.x - R.lane * 0.5 - 2 : R.x + R.w + R.lane * 0.5 + 2;
  var w = R.cell * 0.62, h = R.cell * 0.30, lw = Math.max(3, R.cell * 0.1);
  var ks = [0.14, 0.07], cols = ['#cf4a36', 'rgba(190,70,58,0.42)'], i, yy;
  for (i = 0; i < ks.length; i++) {
    yy = side === 0 ? R.y + R.h * (1 - ks[i]) : R.y + R.h * ks[i];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (side === 0) {
      ctx.moveTo(x - w / 2, yy + h / 2);
      ctx.lineTo(x, yy - h / 2);
      ctx.lineTo(x + w / 2, yy + h / 2);
    } else {
      ctx.moveTo(x - w / 2, yy - h / 2);
      ctx.lineTo(x, yy + h / 2);
      ctx.lineTo(x + w / 2, yy - h / 2);
    }
    if (i === 0) {
      ctx.strokeStyle = 'rgba(58,42,32,0.85)';
      ctx.lineWidth = lw + Math.max(2, R.cell * 0.045);
      ctx.stroke();
    }
    ctx.strokeStyle = cols[i];
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.restore();
  }
};

Draw.prototype.divider = function (ctx, R) {
  var y = R.y + R.cell * 5, x0 = R.x, x1 = R.x + R.w, i;
  ctx.fillStyle = 'rgba(90,74,54,0.22)';
  ctx.fillRect(x0, y - 7, x1 - x0, 14);
  ctx.strokeStyle = '#5a4a36';
  ctx.lineWidth = 2;
  seg(ctx, x0, y, x1, y);
  // 草和石头
  for (i = 0; i < 11; i++) {
    var gx = x0 + (i + 0.5) * (x1 - x0) / 11;
    if (i % 3 === 0) tuft(ctx, gx, y + 5, R.cell * 0.16, '#6a7a4a');
    else if (i % 3 === 1) {
      circle(ctx, gx, y + 2, R.cell * 0.045);
      ctx.fillStyle = '#8a7a62';
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(90,74,54,0.5)';
      ctx.lineWidth = 1.5;
      seg(ctx, gx - 4, y + 4, gx + 4, y - 2);
    }
  }
};

// 分界石脊锯齿线：沿地图 divider 折线画一串连续小凸起，像拷花边（原版巨鹿分界的形态）。
// 折线坐标是格；直线图（straight）保持旧草带风格。
Draw.prototype.ridge = function (ctx, R, map) {
  // 原版石脊锯齿线：一条浅土色底带 + 密排的深色三角（拉链状）+ 细高光（33 文档事实 4）
  var pts = map.divider, i, j, a, b, ax, ay, bx, by, dx, dy, len, ux, uy, nx, ny, n, step, t, px, py;
  if (map.straight) { this.divider(ctx, R); return; }
  var cell = R.cell, half = cell * 0.11, th = cell * 0.22;
  ctx.save();
  for (i = 0; i < pts.length - 1; i++) {
    a = pts[i]; b = pts[i + 1];
    ax = R.x + a[0] * cell; ay = R.y + a[1] * cell;
    bx = R.x + b[0] * cell; by = R.y + b[1] * cell;
    dx = bx - ax; dy = by - ay;
    len = Math.sqrt(dx * dx + dy * dy) || 1;
    ux = dx / len; uy = dy / len;
    // 锯齿朝向：水平段朝上，竖直段朝左
    if (Math.abs(dy) > Math.abs(dx)) { nx = -1; ny = 0; } else { nx = 0; ny = -1; }
    // 浅土色底带（在石脊下方压一条，做出厚度）
    ctx.strokeStyle = 'rgba(150,126,98,0.5)';
    ctx.lineWidth = half * 2;
    ctx.lineCap = 'butt';
    seg(ctx, ax, ay, bx, by);
    // 密排三角：从段头到段尾均分，不留缝
    n = Math.max(1, Math.round(len / (cell * 0.28)));
    step = len / n;
    for (j = 0; j < n; j++) {
      t = (j + 0.5) * step;
      px = ax + ux * t; py = ay + uy * t;
      ctx.beginPath();
      ctx.moveTo(px - ux * step * 0.55 - nx * half, py - uy * step * 0.55 - ny * half);
      ctx.lineTo(px + nx * th, py + ny * th);
      ctx.lineTo(px + ux * step * 0.55 - nx * half, py + uy * step * 0.55 - ny * half);
      ctx.closePath();
      ctx.fillStyle = 'rgba(70,60,48,0.8)';
      ctx.fill();
    }
    // 底边一条深线压住，避免三角之间露底
    ctx.strokeStyle = 'rgba(60,50,40,0.65)';
    ctx.lineWidth = Math.max(2.5, cell * 0.055);
    seg(ctx, ax - nx * half, ay - ny * half, bx - nx * half, by - ny * half);
  }
  ctx.restore();
};

Draw.prototype.units = function (ctx, L, game, bi) {
  var B = game.battle.boards[bi], R = L.board, cell = R.cell, i, u, cr, cols = B.map.cols;
  for (i = 0; i < B.cellUnit.length; i++) {
    u = B.cellUnit[i];
    if (!u || u.cell !== i) continue;
    cr = this.unitRect(R, u, cols);
    this.unitTile(ctx, cr, u, game, bi);
  }
  if (bi === 0 && game.selected && game.selected.from === 'board') {
    var su = B.cellUnit[game.selected.idx];
    if (su) {
      cr = this.unitRect(R, su, cols);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3;
      ctx.strokeRect(cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4);
    }
  }
};

// 单位占的整块矩形：普通单位 1 格；武将宽牌横着 w×ext，竖着 h×ext。
Draw.prototype.unitRect = function (R, u, cols) {
  var base = layout.cellRect(R, u.cell, cols), ext = u.ext || 1;
  if (u.dir === 1) return { x: base.x, y: base.y, w: base.w, h: base.h * ext };
  return { x: base.x, y: base.y, w: base.w * ext, h: base.h };
};

Draw.prototype.unitTile = function (ctx, cr, u, game, bi) {
  var pose = game.poseOf ? game.poseOf(bi, u.cell) : null, ox = 0, oy = 0;
  if (pose) { ox = pose.ux * Math.min(6, cr.w * 0.07) * Math.sin(pose.t / pose.dur * Math.PI); oy = pose.uy * Math.min(6, cr.w * 0.07) * Math.sin(pose.t / pose.dur * Math.PI); }
  var ext = u.ext || 1, k, n, sub, ch, hero = u.kind === 'hero' ? cfg.units.HEROES[u.hero] : null;
  // 原版武将不是一张宽牌：每个字保留在各自的白格上、字变金，整组包一圈金框（32 文档事实 8）
  n = hero ? ext : 1;
  for (k = 0; k < n; k++) {
    if (u.dir === 1) sub = { x: cr.x + ox, y: cr.y + oy + k * (cr.h / n), w: cr.w, h: cr.h / n };
    else sub = { x: cr.x + ox + k * (cr.w / n), y: cr.y + oy, w: cr.w / n, h: cr.h };
    this.whiteTile(ctx, sub);
    ch = hero ? hero.name.charAt(k) : '';
    if (hero) {
      // 金色名字字
      this.line(ctx, ch, sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.62), '#b8862a');
    } else if (u.kind === 'char') {
      this.line(ctx, u.ch, sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.62), '#b8862a');
    } else if (u.kind === 'troop') {
      this.line(ctx, cfg.units.TROOPS[u.type].char, sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.62), INK);
    } else if (u.kind === 'farmer') {
      this.line(ctx, '农', sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.55), '#6a5a3a');
    }
    // 右上角小撇装饰（原版每枚棋子都有）
    ctx.strokeStyle = 'rgba(50,42,32,0.75)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    seg(ctx, sub.x + sub.w - sub.h * 0.16, sub.y + sub.h * 0.12, sub.x + sub.w - sub.h * 0.1, sub.y + sub.h * 0.24);
  }
  // 武将整组金框 + 头顶金色神兵图标（32 文档事实 8/9，含义按工作默认 WD-B4）
  if (hero) {
    ctx.strokeStyle = '#d9a63c';
    ctx.lineWidth = 3.5;
    rr(ctx, cr.x + 2 + ox, cr.y + 2 + oy, cr.w - 4, cr.h - 4, cr.w * 0.09);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(140,96,20,0.55)';
    ctx.lineWidth = 1.5;
    rr(ctx, cr.x + 6 + ox, cr.y + 6 + oy, cr.w - 12, cr.h - 12, cr.w * 0.06);
    ctx.stroke();
    this.weaponMark(ctx, cr.x + cr.w / 2 + ox, cr.y + oy - cr.w * 0.16, cr.w * 0.2);
  }
  // 等级上标（农民不标）：放在整组右上角
  if (u.kind !== 'farmer') {
    this.dyn(ctx, String(u.level), cr.x + ox + cr.w * 0.84, cr.y + oy + cr.h * 0.12, Math.round(cr.w * 0.18), INK, 'center');
  }
};

// 白瓦片：圆角 + 底部投影（麻将牌质感，和棋盘空白格同一套）
Draw.prototype.whiteTile = function (ctx, r) {
  ctx.fillStyle = 'rgba(60,48,36,0.18)';
  rr(ctx, r.x + 2, r.y + 4, r.w - 5, r.h - 5, r.w * 0.12);
  ctx.fill();
  ctx.fillStyle = '#f7f2e2';
  rr(ctx, r.x + 2, r.y + 1, r.w - 5, r.h - 6, r.w * 0.12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,56,40,0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
};

// 武将头顶的金色神兵小图标：短剑 + 金座（确定性绘制，无动画）
Draw.prototype.weaponMark = function (ctx, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#e3b34a';
  ctx.strokeStyle = '#8a621a';
  ctx.lineWidth = 1.5;
  // 剑身
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.1);
  ctx.lineTo(s * 0.22, -s * 0.35);
  ctx.lineTo(s * 0.16, s * 0.25);
  ctx.lineTo(-s * 0.16, s * 0.25);
  ctx.lineTo(-s * 0.22, -s * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 护手与柄
  seg(ctx, -s * 0.5, s * 0.3, s * 0.5, s * 0.3);
  seg(ctx, 0, s * 0.3, 0, s * 0.85);
  circle(ctx, 0, s * 0.95, s * 0.18);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
};

Draw.prototype.enemies = function (ctx, L, game, bi, alpha) {
  var B = game.battle.boards[bi], R = L.board, map = game.battle.map, list = B.enemies, i, e, prev;
  for (i = 0; i < list.length; i++) {
    e = list[i];
    if (e.hp <= 0 || e.gone) continue;
    prev = game.prevOf ? game.prevOf(bi, e.id) : null;
    var x = layout.px(R, e.x), y = layout.py(R, e.y);
    if (prev) { x = layout.px(R, prev.x) + (x - layout.px(R, prev.x)) * alpha; y = layout.py(R, prev.y) + (y - layout.py(R, prev.y)) * alpha; }
    var s = R.cell * (e.boss ? 0.5 : 0.34);
    // 原版敌人是纯黑粗字直接站在行军道上，无墨团底座（32 文档事实 19）
    this.line(ctx, e.boss ? '将' : (map.enemyChar || '贼'), x, y + s * 0.08, Math.round(s * 1.3), '#241d16', 'center', null, 'brush');
    if (e.name) this.dyn(ctx, e.name, bi === 1 ? x - s * 0.9 : x, y - s * 0.9, Math.round(s * 0.5), '#7a2a20', bi === 1 ? 'right' : 'center');
    // 血条：纯红笔道，无深色底槽
    var hpw = s * 1.8, hh = Math.max(3, s * 0.16);
    rr(ctx, x - hpw / 2, y - s * 0.68, Math.max(2, hpw * e.hp / e.maxHp), hh, hh / 2);
    ctx.fillStyle = '#c0392b';
    ctx.fill();
    if (e.stun > 0) this.dyn(ctx, '晕', x + s * 0.9, y - s * 0.3, Math.round(s * 0.6), '#3a6ea8');
    if (e.burn > 0) this.dyn(ctx, '火', x - s * 0.9, y - s * 0.3, Math.round(s * 0.6), '#d06a20');
  }
};

Draw.prototype.dou = function (ctx, R, game, bi) {
  var B = game.battle.boards[bi], map = game.battle.map, p = map.dou[bi];
  var x = layout.px(R, p[0]), y = layout.py(R, p[1]);
  var s = R.cell * 0.44;
  // 底座
  ovalFill(ctx, x, y + s * 0.45, s * 0.7, s * 0.26, 'rgba(60,48,36,0.3)');
  // 斗旗顶部的金色冠饰（原版斗字上方有金色小件，32 文档事实 23）
  crown(ctx, x, y - s * 0.95, s * 0.34, '#d9a63c');
  this.line(ctx, '斗', x, y, Math.round(s * 1.15), '#2f241a');
  // 心（红心形，带描边和高光；掉心时从下排最右边开始变暗）
  // 注：原版视频每边 3 颗、文档 21 v0.5 是 10 颗，冲突登记为 WD-B1 待裁决，数量暂跟配置
  var full = cfg.eco.maxHearts || 10, per = 5, i, row, col, hx, hy;
  var r = Math.max(2.6, R.cell * 0.06), gapX = R.cell * 0.125, gapY = R.cell * 0.13;
  var cx0 = x + (bi === 1 ? -0.06 : 0.07) * R.cell;
  for (i = 0; i < full; i++) {
    row = Math.floor(i / per); col = i % per;
    hx = cx0 - (per - 1) * gapX / 2 + col * gapX;
    hy = y - s * 1.25 - (1 - row) * gapY;
    if (i < B.hearts) heart(ctx, hx, hy, r);
    else {
      heart(ctx, hx, hy, r, true);
    }
  }
};

Draw.prototype.bench = function (ctx, L, game, buttons) {
  var B = game.battle.boards[0], i, r, it, card;
  for (i = 0; i < L.hand.length; i++) {
    r = L.hand[i];
    // 手牌格与棋盘白格同一套白瓦片材质（33 文档事实 7）
    this.whiteTile(ctx, r);
    it = B.bench[i];
    if (it) {
      this.cardFace(ctx, r, it, game);
      if (game.selected && game.selected.from === 'bench' && game.selected.idx === i) {
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 3;
        rr(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
        ctx.stroke();
      }
    }
    buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'bench:' + i });
  }
};

Draw.prototype.cardFace = function (ctx, r, it, game) {
  var cx = r.x + r.w / 2, cy = r.y + r.h / 2, hero;
  if (it.kind === 'shovel') {
    this.shovelIcon(ctx, cx, cy - 2, r.w * 0.5);
    this.dyn(ctx, String(it.level), r.x + r.w - 9, r.y + 12, Math.round(r.h * 0.2), INK2);
    return;
  }
  if (it.kind === 'hero') {
    hero = cfg.units.HEROES[it.hero];
    this.line(ctx, hero.name, cx, cy - 2, Math.round(r.h * (hero.name.length > 2 ? 0.32 : 0.42)), '#2a3f8a');
    this.dyn(ctx, String(it.level), r.x + r.w - 9, r.y + 12, Math.round(r.h * 0.2), INK2);
    return;
  }
  var ch = it.kind === 'char' ? it.ch : cfg.units.TROOPS[it.type].char;
  this.line(ctx, ch, cx, cy - 2, Math.round(r.h * 0.6), it.kind === 'char' ? '#8a2a20' : INK);
  this.dyn(ctx, String(it.level), r.x + r.w - 9, r.y + 12, Math.round(r.h * 0.2), INK2);
  if (it.kind === 'char' && game) {
    var mates = game.partners(it.ch), i;
    for (i = 0; i < Math.min(3, mates.length); i++) {
      circle(ctx, r.x + 10 + i * 10, r.y + r.h - 10, 3);
      ctx.fillStyle = 'rgba(180,60,50,0.5)';
      ctx.fill();
    }
  }
};
Draw.prototype.shovelIcon = function (ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.5);
  ctx.strokeStyle = '#7a5a2a';
  ctx.lineWidth = s * 0.12;
  seg(ctx, 0, -s * 0.55, 0, s * 0.12);
  ctx.beginPath();
  ctx.moveTo(-s * 0.28, s * 0.05);
  ctx.lineTo(s * 0.28, s * 0.05);
  ctx.lineTo(s * 0.16, s * 0.55);
  ctx.lineTo(-s * 0.16, s * 0.55);
  ctx.closePath();
  ctx.fillStyle = '#b8b0a0';
  ctx.fill();
  ctx.strokeStyle = '#5a5248';
  ctx.lineWidth = s * 0.08;
  ctx.stroke();
  ctx.restore();
};

Draw.prototype.hints = function (ctx, L, game) {
  var R = L.board;
  var pick = game.pickCur, t, c, cr, B = game.battle.boards[0], cols = B.map.cols;
  // 被动/主动信息牌：选中场上武将时，头顶显示武器与技能说明（32 文档第三节）。
  // 放在射程提示之前：武将选中可能没有可放格（hintsFor 为空），不能被提前 return 挡掉。
  if (pick && !game.battle.ended && pick.from === 'board') {
    var su = B.cellUnit[pick.idx];
    if (su && su.kind === 'hero') {
      var wid = su.weapon || cfg.units.HEROES[su.hero].weapon;
      var w = cfg.units.WEAPONS[wid];
      if (w) {
        var scr = this.unitRect(R, su, cols);
        var pw = Math.min(360, R.cell * 4.4);
        var cpl = Math.max(8, Math.floor((pw - 24) / 14));
        var ph = 30 + Math.ceil(w.desc.length / cpl) * 17 + 8;
        var px2 = Math.max(8, Math.min(W - pw - 8, scr.x + scr.w / 2 - pw / 2));
        var py2 = Math.max(L.safeTop + 4, scr.y - ph - 8);
        ctx.save();
        rr(ctx, px2, py2, pw, ph, 9);
        ctx.fillStyle = 'rgba(30,26,22,0.85)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(217,166,60,0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        this.line(ctx, w.name, px2 + 12, py2 + 18, 20, '#f5d76a', 'left');
        this.para(ctx, w.desc, px2 + 12, py2 + 34, pw - 24, 14, 'rgba(244,234,208,0.9)', 17);
        ctx.restore();
      }
    }
  }
  if (!pick || game.battle.ended) return;
  t = game.hintsFor(pick);
  if (!t) return;
  for (c in t.soft) {
    cr = layout.cellRect(L.board, +c, cols);
    ctx.strokeStyle = 'rgba(90,150,110,0.85)';
    ctx.lineWidth = 3;
    ctx.strokeRect(cr.x + 3, cr.y + 3, cr.w - 6, cr.h - 6);
  }
  for (c in t.gold) {
    cr = layout.cellRect(L.board, +c, cols);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 4;
    ctx.strokeRect(cr.x + 3, cr.y + 3, cr.w - 6, cr.h - 6);
  }
  for (c in t.back) {
    var r = L.hand[+c];
    ctx.strokeStyle = 'rgba(90,150,110,0.85)';
    ctx.lineWidth = 3;
    ctx.strokeRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
  }
};

Draw.prototype.ghost = function (ctx, L, game) {
  var d = game.drag;
  if (!d || !d.moved) return;
  var it = d.from === 'board' ? game.battle.boards[0].cellUnit[d.idx] : game.battle.boards[0].bench[d.idx];
  if (!it) return;
  var ext = it.ext || 1, cw = 84, ch = 104, w = it.dir === 1 ? cw : cw * ext, h = it.dir === 1 ? ch * ext : ch;
  var r = { x: d.x - w / 2, y: d.y - h / 2, w: w, h: h };
  ctx.save();
  ctx.globalAlpha = 0.88;
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = '#faf6ea';
  ctx.fill();
  ctx.strokeStyle = it.kind === 'hero' ? GOLD : WOOD2;
  ctx.lineWidth = 3;
  ctx.stroke();
  this.cardFace(ctx, r, it, game);
  ctx.restore();
};

// 战斗特效
Draw.prototype.fx = function (ctx, L, game) {
  var fx = game.fx, i, f, b, alpha, R = L.board, x1, y1, x2, y2;
  for (i = 0; i < fx.length; i++) {
    f = fx[i];
    alpha = 1 - f.t / f.dur;
    if (alpha <= 0) continue;
    x1 = f.x1 !== undefined ? layout.px(R, f.x1) : 0;
    y1 = f.y1 !== undefined ? layout.py(R, f.y1) : 0;
    x2 = f.x2 !== undefined ? layout.px(R, f.x2) : 0;
    y2 = f.y2 !== undefined ? layout.py(R, f.y2) : 0;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (f.k === 'thrust') {
      ctx.strokeStyle = '#3a3a42';
      ctx.lineWidth = 4;
      var t = 1 - alpha, ex = x1 + (x2 - x1) * Math.min(1, t * 1.8), ey = y1 + (y2 - y1) * Math.min(1, t * 1.8);
      seg(ctx, x1, y1, ex, ey);
      ctx.fillStyle = 'rgba(240,230,200,0.8)';
      circle(ctx, ex, ey, 4);
      ctx.fill();
    } else if (f.k === 'proj') {
      var px2 = x1 + (x2 - x1) * (1 - alpha), py2 = y1 + (y2 - y1) * (1 - alpha);
      ctx.strokeStyle = '#4a3a2a';
      ctx.lineWidth = 3;
      seg(ctx, px2 - (x2 - x1) * 0.06, py2 - (y2 - y1) * 0.06, px2, py2);
      ctx.fillStyle = '#2f2a25';
      circle(ctx, px2, py2, 3.2);
      ctx.fill();
    } else if (f.k === 'slash') {
      ctx.strokeStyle = 'rgba(200,60,40,0.8)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x2, y2, R.cell * 0.32 * (1 - alpha * 0.4), -0.8, 1.4);
      ctx.stroke();
    } else if (f.k === 'swordfly') {
      // 原版近战/主技能：黑色（或金色）长剑飞向目标 + 灰墨旋涡拖尾（32 文档事实 16）
      var t2 = 1 - alpha, fx2 = x1 + (x2 - x1) * Math.min(1, t2 * 1.6), fy2 = y1 + (y2 - y1) * Math.min(1, t2 * 1.6);
      var ang = Math.atan2(y2 - y1, x2 - x1), sw = R.cell * (f.big ? 0.36 : 0.28);
      ctx.save();
      ctx.translate(fx2, fy2);
      ctx.rotate(ang);
      ctx.strokeStyle = f.gold ? '#d9a63c' : '#26211c';
      ctx.fillStyle = f.gold ? '#e3b34a' : '#26211c';
      ctx.lineWidth = 2;
      // 剑身（尖朝前）
      ctx.beginPath();
      ctx.moveTo(sw * 0.9, 0);
      ctx.lineTo(0, -sw * 0.18);
      ctx.lineTo(-sw * 0.7, -sw * 0.14);
      ctx.lineTo(-sw * 0.7, sw * 0.14);
      ctx.lineTo(0, sw * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // 灰墨旋涡：一段渐开的弧
      ctx.strokeStyle = 'rgba(110,100,90,0.5)';
      ctx.lineWidth = Math.max(2, R.cell * 0.07);
      ctx.beginPath();
      ctx.arc(x1 + (x2 - x1) * t2 * 0.8, y1 + (y2 - y1) * t2 * 0.8, R.cell * 0.3 * (0.4 + t2), ang + 1.2, ang + 2.6);
      ctx.stroke();
    } else if (f.k === 'ink') {
      // 墨溅：中心团 + 几滴飞点（死亡大团，命中小团），固定图案不随机
      var ir = R.cell * (f.small ? 0.12 : 0.3) * (0.5 + alpha * 0.6);
      inkPuff(ctx, x2, y2, ir, ir * 0.72, f.small ? 'rgba(45,38,30,0.55)' : 'rgba(45,38,30,0.85)');
      if (!f.small) {
        ctx.fillStyle = 'rgba(45,38,30,0.7)';
        circle(ctx, x2 + ir * 1.2, y2 - ir * 0.9, ir * 0.22);
        ctx.fill();
        circle(ctx, x2 - ir * 1.1, y2 + ir * 0.7, ir * 0.18);
        ctx.fill();
        circle(ctx, x2 + ir * 0.4, y2 + ir * 1.3, ir * 0.15);
        ctx.fill();
      }
    } else if (f.k === 'bun') {
      // 掉馒头：白馒头 + "+n" 从死亡点向下落（32 文档事实 17）
      var fall = (1 - alpha) * R.cell * 0.6;
      bread(ctx, x2, y2 + fall, R.cell * 0.16);
      this.dyn(ctx, '+' + (f.n || 1), x2 + R.cell * 0.34, y2 + fall, Math.round(R.cell * 0.22), '#241d16');
    } else if (f.k === 'glow') {
      // 合成格短暂黄底高亮（原版 atk_seq 84.25–84.42s，33 文档事实 6）
      var gc = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      if (gc) {
        rr(ctx, gc.x + 2, gc.y + 2, gc.w - 4, gc.h - 4, gc.w * 0.12);
        ctx.fillStyle = 'rgba(250,214,80,0.55)';
        ctx.fill();
      }
    } else if (f.k === 'heroring') {
      // 合成武将：深色圆环收拢 + 金色粒子（32 文档事实 14）
      var mc = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var mx = mc ? mc.x + mc.w / 2 : x2, my = mc ? mc.y + mc.h / 2 : y2;
      var hr = R.cell * (0.9 - 0.45 * (1 - alpha));
      ctx.strokeStyle = 'rgba(45,38,30,0.8)';
      ctx.lineWidth = Math.max(3, R.cell * 0.09);
      circle(ctx, mx, my, hr);
      ctx.stroke();
      ctx.fillStyle = '#4a7ab0';
      var k3, a3;
      for (k3 = 0; k3 < 5; k3++) {
        a3 = k3 * TWO_PI / 5 + (1 - alpha);
        circle(ctx, mx + Math.cos(a3) * hr, my + Math.sin(a3) * hr, Math.max(1.5, R.cell * 0.05 * alpha));
        ctx.fill();
      }
    } else if (f.k === 'brush') {
      // 金色毛笔从右上飞入、斜穿合成点（32 文档事实 13）
      var bc = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var bx0 = bc ? bc.x + bc.w / 2 : x2, by0 = bc ? bc.y + bc.h / 2 : y2;
      var bt2 = 1 - alpha;
      var bx = bx0 + (R.cell * 2.4) * (1 - bt2 * 2), by = by0 - R.cell * 1.6 + R.cell * 1.9 * bt2;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-0.9);
      ctx.strokeStyle = '#6a4a20';
      ctx.lineWidth = Math.max(2, R.cell * 0.07);
      seg(ctx, -R.cell * 0.5, 0, R.cell * 0.1, 0);
      ctx.fillStyle = '#e3b34a';
      ctx.beginPath();
      ctx.moveTo(R.cell * 0.1, -R.cell * 0.06);
      ctx.lineTo(R.cell * 0.4, 0);
      ctx.lineTo(R.cell * 0.1, R.cell * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (f.k === 'herotext') {
      // "合成武将"黄字大标：压在合成行上、粗深色描边（原版 atk_seq，33 文档事实 6）
      var tc = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var tx2 = tc ? tc.x + tc.w / 2 : x2, ty2 = tc ? tc.y + tc.h / 2 : y2;
      var pop = f.t < 120 ? 0.72 + 0.28 * (f.t / 120) : 1;
      ctx.save();
      ctx.translate(tx2, ty2);
      ctx.scale(pop, pop);
      this.line(ctx, f.text || '合成武将', 0, 0, Math.round(R.cell * 0.56), '#ffd94a', 'center', '#3a2408', 'brush', 0.24);
      ctx.restore();
    } else if (f.k === 'spark') {
      var k, a2, rr2;
      ctx.strokeStyle = f.color || 'rgba(240,220,160,0.9)';
      ctx.lineWidth = 2.5;
      for (k = 0; k < 4; k++) {
        a2 = k * Math.PI / 2 + 0.4;
        rr2 = R.cell * 0.2 * (1 - alpha);
        seg(ctx, x2, y2, x2 + Math.cos(a2) * rr2, y2 + Math.sin(a2) * rr2);
      }
    } else if (f.k === 'ring') {
      var cr = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var cx = cr ? cr.x + cr.w / 2 : x2, cy = cr ? cr.y + cr.h / 2 : y2;
      ctx.strokeStyle = f.color || GOLD;
      ctx.lineWidth = 3;
      circle(ctx, cx, cy, (cr ? cr.w : R.cell) * 0.55 * (0.5 + (1 - alpha)));
      ctx.stroke();
    } else if (f.k === 'text') {
      var tx = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS).x + R.cell / 2 : x2, ty = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS).y : y2;
      this.dyn(ctx, f.text, tx, ty - 24 * (1 - alpha), f.size || 22, f.color || GOLD);
    } else if (f.k === 'dmg') {
      this.dyn(ctx, String(f.n), x2 + (f.seed || 0) * 12, y2 - 18 * (1 - alpha), f.size || 18, f.boss ? '#8a2a20' : '#4a3a2a');
    } else if (f.k === 'area') {
      ctx.fillStyle = f.color || 'rgba(200,150,50,0.2)';
      circle(ctx, x2, y2, R.cell * 1.4 * (0.6 + (1 - alpha) * 0.6));
      ctx.fill();
    } else if (f.k === 'adou') {
      ctx.fillStyle = 'rgba(180,50,40,' + (alpha * 0.35) + ')';
      ctx.fillRect(0, 0, W, L.H);
    }
    ctx.restore();
  }
};

Draw.prototype.toastAndBanner = function (ctx, L, game) {
  if (game.toastMsg && game.time < game.toastAt) {
    var tw = Math.min(W - 80, game.toastMsg.length * 24 + 48);
    rr(ctx, W / 2 - tw / 2, L.board.y + L.board.h * 0.42, tw, 58, 29);
    ctx.fillStyle = 'rgba(40,34,28,0.82)';
    ctx.fill();
    this.line(ctx, game.toastMsg, W / 2, L.board.y + L.board.h * 0.42 + 29, 24, '#f6ead2');
  }
  if (game.banner && game.time < game.bannerAt) {
    this.brushTitle(ctx, game.banner, W / 2, L.board.y + L.board.h * 0.3, 52, '#f0d48a');
  }
};

// 覆盖层
Draw.prototype.dim = function (ctx, L) {
  ctx.fillStyle = 'rgba(30,26,22,0.55)';
  ctx.fillRect(0, 0, W, L.H);
};
Draw.prototype.pausePanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 110, y: L.H * 0.24, w: 530, h: 500 };
  this.woodPanel(ctx, r, '暂停');
  var bw = 380, bh = 70, x = W / 2 - bw / 2, y = r.y + 70;
  this.btn(ctx, { x: x, y: y, w: bw, h: bh }, '继续游戏', 'wood', buttons, 'resume');
  this.btn(ctx, { x: x, y: y + 92, w: bw, h: bh }, '玩法说明', 'plain', buttons, 'help');
  this.btn(ctx, { x: x, y: y + 184, w: bw, h: bh }, '重新开始', 'plain', buttons, 'restart');
  this.btn(ctx, { x: x, y: y + 276, w: bw, h: bh }, '回到主页', 'plain', buttons, 'home');
  if (game.toastMsg && game.time < game.toastAt) this.line(ctx, game.toastMsg, W / 2, r.y + r.h - 34, 20, INK2);
};
Draw.prototype.resultPanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 96, y: L.H * 0.18, w: 558, h: 720 }, res = game.result, reward = res.metaReward || {};
  this.woodPanel(ctx, r, '战报');
  this.brushTitle(ctx, res.winner === 0 ? '胜利' : res.winner === -1 ? '平局' : '败北', W / 2, r.y + 110, 92, res.winner === 0 ? '#b8862a' : '#8a3a30');
  this.line(ctx, '打到第 ' + (game.battle.boards[0].wave) + ' 波', W / 2, r.y + 190, 30, INK);
  this.line(ctx, '击杀 ' + game.battle.boards[0].kills + ' · 征兵 ' + game.battle.boards[0].summons + ' 次', W / 2, r.y + 236, 24, INK2);
  coin(ctx, W / 2 - 92, r.y + 300, 18);
  this.dyn(ctx, '+' + (reward.coins || 0), W / 2 - 60, r.y + 300, 30, '#8a6a20', 'left');
  star(ctx, W / 2 + 52, r.y + 300, 18, GOLD);
  this.dyn(ctx, '+' + (reward.stars || 0), W / 2 + 80, r.y + 300, 30, '#8a6a20', 'left');
  var drops = reward.drops || [];
  if (drops.length) {
    var d = cfg.units.WEAPONS[drops[0].d];
    this.line(ctx, '获得武器：' + (d ? d.name : '') + '（' + metaCfg.QUALITIES[drops[0].q].name + '）', W / 2, r.y + 360, 24, INK);
  }
  this.btn(ctx, { x: W / 2 - 190, y: r.y + 430, w: 380, h: 76 }, '再来一局', 'wood', buttons, 'restart');
  this.btn(ctx, { x: W / 2 - 190, y: r.y + 524, w: 380, h: 76 }, '回到主页', 'plain', buttons, 'home');
};
Draw.prototype.campPanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 70, y: L.H * 0.16, w: 610, h: 620 }, B = game.battle.boards[0];
  var sel = game.selected && game.selected.from === 'board' ? game.battle.boards[0].cellUnit[game.selected.idx] : null;
  this.woodPanel(ctx, r, '营帐');
  this.line(ctx, '当前第 ' + B.wave + ' 波', W / 2, r.y + 66, 32, INK);
  this.line(ctx, '馒头 ' + B.gold + ' · 征兵价 ' + B.summonCost(), W / 2, r.y + 112, 24, INK2);
  this.line(ctx, '阿斗的心 ' + B.hearts + '/' + cfg.eco.maxHearts, W / 2, r.y + 152, 24, INK2);
  this.line(ctx, '练兵次数 ' + B.trainLeft, W / 2, r.y + 192, 24, INK2);
  this.btn(ctx, { x: W / 2 - 250, y: r.y + 232, w: 230, h: 72 }, '农 · ' + cfg.eco.farmerCost, 'plain', buttons, 'campFarm', 22);
  this.btn(ctx, { x: W / 2 + 20, y: r.y + 232, w: 230, h: 72 }, '练兵 ×' + B.trainLeft, 'plain', buttons, 'campTrain', 22);
  this.btn(ctx, { x: W / 2 - 250, y: r.y + 318, w: 230, h: 72 }, sel ? '撤兵' : '撤兵（先选单位）', 'plain', buttons, 'campSell', 18);
  this.btn(ctx, { x: W / 2 + 20, y: r.y + 318, w: 230, h: 72 }, '继续', 'wood', buttons, 'closeCamp', 22);
  this.line(ctx, '技巧：漏怪也能赢，只要比对手晚倒', W / 2, r.y + 424, 20, INK3);
  this.btn(ctx, { x: W / 2 - 160, y: r.y + 464, w: 320, h: 62 }, '认输回主页', 'plain', buttons, 'home', 20);
};
Draw.prototype.help = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 60, y: L.safeTop + 60, w: 630, h: Math.min(L.H - 160, 980) };
  this.woodPanel(ctx, r, '玩法说明');
  var lines = [
    '1. 点【征兵】花馒头抽卡：刀、弓、枪、骑、名字字、铲子。',
    '2. 把卡拖到自己的下半场。两个相同的兵、同级，叠在一起升一级。',
    '3. 名字字按顺序横着或竖着挨在一起，会合成武将（例如 马+超 = 马超）。',
    '4. 武将是一张宽牌：两字名占 2 格，三字名占 3 格，自动按专属武器出手。',
    '5. 敌人沿左右两条框外行军道走向阿斗，走到就扣一颗心；10 颗心掉光就输。',
    '6. 你只要比对手晚倒就行；阿斗挨打会补馒头（卖血经济）。',
    '7. 铲子挖荒地；农、练兵、撤兵都在左边的【营】里。'
  ];
  var y = r.y + 70, i;
  for (i = 0; i < lines.length; i++) {
    this.t(ctx, lines[i], r.x + 34, y + i * 56, 23, INK);
  }
  this.btn(ctx, { x: W / 2 - 150, y: r.y + r.h - 100, w: 300, h: 66 }, game.screen === 'battle' ? '回到游戏' : '知道了', 'wood', buttons, game.screen === 'battle' ? 'closeHelpBattle' : 'closeHelp');
};

Draw.prototype.intro = function (ctx, L, game) {
  // 开局：斗从中间走向各自角落 + 双方破布横幅滑入（原版 big0061 的 VS 横幅，32 文档事实 28）
  var p = Math.min(1, game.introT / 1400);
  var cx = W / 2, cy = L.board.y + L.board.h / 2;
  var x0 = cx, y0 = cy;
  var x1 = L.board.x - L.board.lane * 0.5, y1 = L.board.y + L.board.cell * 0.4;
  var x2 = L.board.x + L.board.w + L.board.lane * 0.5, y2 = L.board.y + L.board.h - L.board.cell * 0.4;
  this.line(ctx, '斗', x0 + (x1 - x0) * p, y0 + (y1 - y0) * p, 40, '#2f241a');
  this.line(ctx, '斗', x0 + (x2 - x0) * p, y0 + (y2 - y0) * p, 40, '#2f241a');
  if (p > 0.5 && p < 0.9) this.line(ctx, '护驾！护驾！', x0 + (x1 - x0) * p + 70, y0 + (y1 - y0) * p - 24, 20, INK2);
  // VS 横幅：0–600ms 滑入并停住，结束前 500ms 滑出（INTRO_MS=2600 与 game.js 保持一致）
  var T = game.introT, bw = Math.min(430, W * 0.62), bh = Math.max(120, L.board.cell * 1.6);
  var pin = Math.min(1, T / 600), pout = Math.max(0, (T - 2100) / 500);
  var m = game.match || {};
  var st = game.data && game.data.stats ? game.data.stats : null;
  var myRate = st && st.matches > 0 ? Math.round(st.wins * 100 / st.matches) : 50;
  var yB = L.board.y + L.board.h * 0.2, yR = L.board.y + L.board.h * 0.68;
  ctx.save();
  ctx.globalAlpha = 0.94;
  // 蓝旗（我方）从左滑入，滑满时左侧留 12px 边距
  var xb = -bw - 20 + (bw + 32) * easeOutCubic(pin) - pout * (bw + 60);
  this.hangBanner(ctx, xb, yB, bw, bh, '#3f6f96', '#2a4a6a');
  this.line(ctx, '主公', xb + 30, yB + bh * 0.4, 34, '#f4ead0', 'left');
  this.dyn(ctx, '胜率: ' + myRate + '%', xb + 30, yB + bh * 0.74, 22, '#f4ead0', 'left');
  // 红旗（对手）从右滑入，滑满时右侧留 12px 边距
  var rxs = W + 10, rxe = W - bw - 12;
  var rx = rxs - (rxs - rxe) * easeOutCubic(pin) + pout * (bw + 60);
  this.hangBanner(ctx, rx, yR, bw, bh, '#a8483a', '#6f2018');
  this.line(ctx, m.oppRank ? '对手·' + m.oppRank : '对手', rx + bw - 30, yR + bh * 0.4, 34, '#f4ead0', 'right');
  this.dyn(ctx, '胜率: ' + (m.oppRate || '50.0') + '%', rx + bw - 30, yR + bh * 0.74, 22, '#f4ead0', 'right');
  ctx.restore();
};

// ---------- 武器装备页 ----------
// 原版底色分两段：上半浅绿山影纸面，下半褐色土地。单独画，避免通用背景的远山压在土地上。
Draw.prototype.weaponBackdrop = function (ctx, L, landY) {
  ctx.save();
  mountain(ctx, -60, landY + 18, 360, 170, 'rgba(96,104,78,0.16)');
  mountain(ctx, 180, landY + 18, 400, 140, 'rgba(96,104,78,0.12)');
  mountain(ctx, 460, landY + 18, 380, 180, 'rgba(96,104,78,0.15)');
  var g = ctx.createLinearGradient(0, landY, 0, L.H);
  g.addColorStop(0, '#a08a6e');
  g.addColorStop(1, '#6d5943');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, landY + 22);
  ctx.lineTo(90, landY + 8);
  ctx.lineTo(190, landY + 20);
  ctx.lineTo(310, landY + 5);
  ctx.lineTo(430, landY + 18);
  ctx.lineTo(560, landY + 6);
  ctx.lineTo(W, landY + 20);
  ctx.lineTo(W, L.H);
  ctx.lineTo(0, L.H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(48,36,24,0.18)';
  ctx.lineWidth = 2;
  var i;
  for (i = 0; i < 18; i++) {
    var tx = 24 + (i * 97) % 700;
    var ty = landY + 40 + (i * 53) % Math.max(40, L.H - landY - 60);
    seg(ctx, tx, ty, tx + 22 + (i % 3) * 12, ty);
  }
  ctx.restore();
};
// 原版返回是白底粗描边的折线箭头，不是木牌。
Draw.prototype.weaponBack = function (ctx, r, buttons) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.68, r.y + 8);
  ctx.lineTo(r.x + r.w * 0.26, r.y + r.h / 2);
  ctx.lineTo(r.x + r.w * 0.68, r.y + r.h - 8);
  ctx.strokeStyle = '#2a2018';
  ctx.lineWidth = 17;
  ctx.stroke();
  ctx.strokeStyle = '#fff8e6';
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.restore();
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'back' });
};
// 深灰圆钮翻页。
Draw.prototype.roundArrow = function (ctx, cx, cy, dir, buttons, id) {
  var R = 26;
  circle(ctx, cx, cy, R);
  var g = ctx.createLinearGradient(0, cy - R, 0, cy + R);
  g.addColorStop(0, '#5b5449');
  g.addColorStop(1, '#2e2820');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#e8dcc0';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.save();
  ctx.strokeStyle = '#fff8e6';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + dir * 7, cy - 11);
  ctx.lineTo(cx - dir * 5, cy);
  ctx.lineTo(cx + dir * 7, cy + 11);
  ctx.stroke();
  ctx.restore();
  buttons.push({ x: cx - R, y: cy - R, w: R * 2, h: R * 2, id: id });
};
// 黄底虚线票券式「一键回收」。
Draw.prototype.ticketBtn = function (ctx, r, label, buttons, id) {
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x + 2, r.y + 3, r.w, r.h, 5);
  ctx.fillStyle = 'rgba(30,24,14,0.22)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 5);
  ctx.fillStyle = '#f2cf52';
  ctx.fill();
  ctx.strokeStyle = '#2e2418';
  ctx.lineWidth = 3;
  ctx.stroke();
  if (ctx.setLineDash) ctx.setLineDash([8, 5]);
  rr(ctx, r.x + 6, r.y + 6, r.w - 12, r.h - 12, 3);
  ctx.strokeStyle = 'rgba(60,44,20,0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (ctx.setLineDash) ctx.setLineDash([]);
  ctx.restore();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, 24, '#2e2418', 'center', 'rgba(255,244,196,0.7)', 'kai', 0.08);
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};
Draw.prototype.weapons = function (ctx, L, game) {
  var buttons = [], d = game.data, i, k, stacks = game.weaponStacks();
  var per = 30, pageCount = Math.max(1, Math.ceil(stacks.length / per));
  var page = game.metaPage || 0;
  if (page >= pageCount) page = pageCount - 1;
  var start = page * per, shown = stacks.slice(start, start + per);
  this.background(ctx, L, 'green');
  // 流式武器标签：按字数定宽，统一深棕描边，品质靠文字颜色（原版图2）。
  var chipH = 64, gapX = 8, gapY = 14, margin = 36, maxW = W - margin * 2;
  var rows = [], row, rw, st, def, name, cw;
  for (i = 0; i < shown.length; i++) {
    st = shown[i];
    def = cfg.units.WEAPONS[st.d];
    name = def ? def.name : '未知';
    cw = name.length * 26 + 36;
    if (!row || rw + (row.items.length ? gapX : 0) + cw > maxW) { row = { items: [], w: 0 }; rows.push(row); rw = 0; }
    row.items.push({ st: st, idx: start + i, w: cw });
    rw += (row.items.length > 1 ? gapX : 0) + cw;
    row.w = rw;
  }
  if (rows.length > 9) { chipH = 44; gapY = 6; }
  var gy = L.safeTop + 108;
  var pgY = gy + rows.length * (chipH + gapY) + 12;
  var hh = 88, hgap = 10, hw = 132, hgx = (W - (hw * 4 + hgap * 3)) / 2;
  var maxHeroTitle = L.H - 40 - 38 - 4 * (hh + hgap);
  var heroTitleY = Math.min(Math.max(pgY + 120, Math.round(L.H * 0.60)), maxHeroTitle);
  var hgy = heroTitleY + 38;
  this.weaponBackdrop(ctx, L, heroTitleY - 26);
  // 头部：白折线返回 + 金匾标题 + 金币
  this.weaponBack(ctx, L.page.back, buttons);
  this.line(ctx, '武器装备', W / 2, L.page.titleY + 6, 46, '#f4c94a', 'center', '#2b1d12', 'brush', 0.2);
  coin(ctx, L.page.coins.x + 26, L.page.coins.y + 21, 15);
  this.dyn(ctx, String(d.coins), L.page.coins.x + 50, L.page.coins.y + 21, 24, '#3a2e20', 'left');
  for (i = 0; i < rows.length; i++) {
    var rx = (W - rows[i].w) / 2, ry = gy + i * (chipH + gapY);
    for (k = 0; k < rows[i].items.length; k++) {
      var item = rows[i].items[k];
      this.weaponChip(ctx, { x: rx, y: ry, w: item.w, h: chipH }, item.st, buttons, item.idx);
      rx += item.w + gapX;
    }
  }
  var pcx = W / 2;
  this.roundArrow(ctx, pcx - 118, pgY + 26, 1, buttons, 'pagePrev');
  this.line(ctx, (page + 1) + '/' + pageCount, pcx, pgY + 26, 30, '#2a2016', 'center', '#f2e6cc', 'kai', 0.22);
  this.roundArrow(ctx, pcx + 118, pgY + 26, -1, buttons, 'pageNext');
  this.ticketBtn(ctx, { x: W - 196, y: pgY + 2, w: 164, h: 50 }, '一键回收', buttons, 'recycle');
  // 我的武将
  this.line(ctx, '我的武将', W / 2, heroTitleY, 36, '#2b2018', 'center', '#f2e6cc', 'brush', 0.22);
  var hgy = heroTitleY + 38;
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
    var hid = cfg.units.HERO_ORDER[i];
    var hxx = hgx + (i % 4) * (hw + hgap), hyy = hgy + Math.floor(i / 4) * (hh + hgap);
    this.heroCard(ctx, { x: hxx, y: hyy, w: hw, h: hh }, hid, game, buttons);
  }
  this.dyn(ctx, '把武器拖到对应武将身上即可装备替换', W / 2, L.H - 22, 17, 'rgba(244,232,204,0.75)');
  // 拖动中的武器名片，跟随手指浮在最高层
  if (game.metaDrag && game.metaDrag.moved && game.metaDrag.stack) {
    var gs = game.metaDrag.stack, gd = cfg.units.WEAPONS[gs.d], gn = gd ? gd.name : '';
    var gq = metaCfg.QUALITIES[gs.q] || metaCfg.QUALITIES.white;
    var gw = gn.length * 24 + 32, gh = 44;
    var gx = game.metaDrag.x - gw / 2, gy2 = game.metaDrag.y - gh - 18;
    ctx.save();
    ctx.globalAlpha = 0.94;
    rr(ctx, gx, gy2, gw, gh, 6);
    ctx.fillStyle = '#fffaf0';
    ctx.fill();
    ctx.strokeStyle = gq.color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
    this.line(ctx, gn, gx + gw / 2, gy2 + gh / 2, 22, gq.color, 'center', '#2e2418', 'kai', 0.12);
  }
  // 弹窗按钮排在底层按钮之后；game.js 用这个起点过滤，避免大叉误点到武器签。
  buttons.overlayStart = buttons.length;
  if (game.overlay === 'newWeapons') this.newWeapons(ctx, L, game, buttons);
  else if (game.overlay === 'detail') this.weaponDetail(ctx, L, game, buttons);
  else if (game.overlay === 'heroDetail') this.heroDetail(ctx, L, game, buttons);
  this.toastAndBanner(ctx, L, game);
  return buttons;
};
Draw.prototype.backArrow = function (ctx, r, buttons) {
  ctx.strokeStyle = '#3a2e20';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.7, r.y + 12);
  ctx.lineTo(r.x + r.w * 0.25, r.y + r.h / 2);
  ctx.lineTo(r.x + r.w * 0.7, r.y + r.h - 12);
  ctx.stroke();
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'back' });
};
// 原版品质字色比配置里的色块更深，浅底上才看得清；色块仍用 metaCfg 原色。
function weaponTextColor(q) {
  if (q === 'gold') return '#b4541f';
  if (q === 'purple') return '#7a41a8';
  if (q === 'blue') return '#2468ac';
  if (q === 'green') return '#2f8a44';
  return '#6a6458';
}
// 原版武器牌：宽度随字数变化的宣纸小签，统一深描边、品质靠文字颜色，右上角灰圆写数量。
Draw.prototype.weaponChip = function (ctx, r, st, buttons, idx) {
  var def = cfg.units.WEAPONS[st.d];
  var name = def ? def.name : '未知';
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x + 2, r.y + 3, r.w, r.h, 5);
  ctx.fillStyle = 'rgba(30,24,14,0.18)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 5);
  var g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, '#fffaf0');
  g.addColorStop(1, '#f0e6d0');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#4a3a28';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  rr(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 3);
  ctx.strokeStyle = 'rgba(120,96,64,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (st.equippedTo) {
    circle(ctx, r.x + 9, r.y + r.h / 2, 3.4);
    ctx.fillStyle = '#a23a2c';
    ctx.fill();
  }
  ctx.restore();
  this.line(ctx, name, r.x + r.w / 2 + 4, r.y + r.h / 2, 25, weaponTextColor(st.q), 'center', 'rgba(46,34,22,0.55)', 'kai', 0.1);
  var bx = r.x + r.w - 2, by = r.y - 2, br = 13;
  circle(ctx, bx, by, br);
  ctx.fillStyle = '#d8d4c8';
  ctx.fill();
  ctx.strokeStyle = '#4a4438';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.dyn(ctx, String(st.count), bx, by + 1, 16, '#3a3428');
  // stack 元数据给 game.js 的拖放判定用，不改变 w:idx 的按钮契约。
  buttons.push({ x: r.x, y: r.y - br, w: r.w, h: r.h + br, id: 'w:' + idx, stack: st });
};
Draw.prototype.heroCard = function (ctx, r, hid, game, buttons) {
  var h = cfg.units.HEROES[hid], unlocked = !!game.data.heroUnlocked[hid];
  var md = game.metaDrag, can = false;
  if (md && md.moved && md.stack && unlocked && h.weapon === md.stack.d) can = true;
  var instId = unlocked ? game.data.equipped[hid] : null;
  var inst = instId ? game.data.weapons[instId] : null;
  var q = inst ? (metaCfg.QUALITIES[inst.q] || metaCfg.QUALITIES.white) : null;
  var wdef = cfg.units.WEAPONS[h.weapon], split = Math.round(r.h * 0.54);
  ctx.save();
  ctx.lineJoin = 'round';
  if (can) {
    rr(ctx, r.x - 5, r.y - 5, r.w + 10, r.h + 10, 10);
    ctx.fillStyle = 'rgba(240,184,64,0.48)';
    ctx.fill();
  }
  rr(ctx, r.x + 2, r.y + 3, r.w, r.h, 6);
  ctx.fillStyle = 'rgba(30,24,14,0.25)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = unlocked ? '#f7f4ea' : '#b6b0a4';
  ctx.fill();
  ctx.strokeStyle = can ? '#e0b04a' : '#3f3528';
  ctx.lineWidth = can ? 4 : 3;
  ctx.stroke();
  ctx.save();
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.clip();
  ctx.fillStyle = unlocked ? '#e6dcc4' : '#a49e92';
  ctx.fillRect(r.x, r.y + split, r.w, r.h - split);
  ctx.strokeStyle = 'rgba(60,48,34,0.35)';
  ctx.lineWidth = 1.5;
  seg(ctx, r.x + 4, r.y + split, r.x + r.w - 4, r.y + split);
  ctx.restore();
  ctx.restore();
  this.line(ctx, h.name, r.x + r.w / 2, r.y + split * 0.66, 24, unlocked ? '#2b231b' : '#6b6559', 'center', null, 'kai');
  var wname = unlocked && wdef ? wdef.name :
    hid === 'diaochan' ? '碎片 6/9' :
    hid === 'mazhong' ? '头像解锁' : '随机武器';
  this.line(ctx, wname, r.x + r.w / 2, r.y + split + (r.h - split) * 0.7, 17,
    unlocked && q ? weaponTextColor(inst.q) : '#6b6559', 'center', unlocked ? 'rgba(46,34,22,0.45)' : null, 'kai', 0.08);
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'hero:' + hid });
};
// 原版图1：深蓝面板 + 亮黄双框 + 放射光 + 白色小签 + 黄色收下。
Draw.prototype.newWeapons = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 68, y: Math.round(L.H * 0.20), w: W - 136, h: Math.round(L.H * 0.46) };
  var ids = game.data.newWeapons.slice(0, 12), i;
  rr(ctx, r.x + 5, r.y + 8, r.w, r.h, 14);
  ctx.fillStyle = 'rgba(10,8,4,0.45)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  var pg = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  pg.addColorStop(0, '#38424f');
  pg.addColorStop(1, '#1d2530');
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.strokeStyle = '#f6d34a';
  ctx.lineWidth = 8;
  ctx.stroke();
  rr(ctx, r.x + 8, r.y + 8, r.w - 16, r.h - 16, 9);
  ctx.strokeStyle = 'rgba(246,211,74,0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // 标题后的光芒（裁在面板内，不洒到整屏）
  ctx.save();
  rr(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 12);
  ctx.clip();
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = '#ffe45c';
  for (i = 0; i < 14; i++) {
    var a0 = Math.PI * (0.06 + i * 0.064), a1 = a0 + 0.028;
    ctx.beginPath();
    ctx.moveTo(W / 2, r.y + 104);
    ctx.lineTo(W / 2 + Math.cos(a0) * 540, r.y + 104 - Math.sin(a0) * 540);
    ctx.lineTo(W / 2 + Math.cos(a1) * 540, r.y + 104 - Math.sin(a1) * 540);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  this.line(ctx, '新武器', W / 2, r.y + 96, 58, '#ffe45c', 'center', '#2b2016', 'brush', 0.24);
  for (i = 0; i < ids.length; i++) {
    var inst = game.data.weapons[ids[i]], def = inst ? cfg.units.WEAPONS[inst.d] : null;
    if (!def) continue;
    var cw = def.name.length * 23 + 40, ch = 46;
    var perRow = Math.max(1, Math.floor((r.w - 80) / 150));
    var x = r.x + (r.w - (perRow * 150 - 12)) / 2 + (i % perRow) * 150;
    var y = r.y + 170 + Math.floor(i / perRow) * (ch + 18);
    rr(ctx, x, y, cw, ch, 5);
    ctx.fillStyle = '#fbf6e8';
    ctx.fill();
    ctx.strokeStyle = '#4a3a28';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    this.line(ctx, def.name, x + cw / 2, y + ch / 2, 22, weaponTextColor(inst.q), 'center', 'rgba(46,34,22,0.7)', 'kai', 0.1);
    circle(ctx, x + cw - 2, y - 2, 12);
    ctx.fillStyle = '#d8d4c8';
    ctx.fill();
    ctx.strokeStyle = '#4a4438';
    ctx.lineWidth = 2;
    ctx.stroke();
    this.dyn(ctx, String(inst.count || 1), x + cw - 2, y - 1, 15, '#3a3428');
  }
  if (!ids.length) this.line(ctx, '没有新武器', W / 2, r.y + 190, 26, '#f0e2b8');
  this.goldBtn(ctx, { x: W / 2 - 170, y: r.y + r.h - 120, w: 340, h: 84 }, '收下', buttons, 'acceptNewWeapons', 26);
};

// 原版图3：宣纸卷轴 + 左上大白叉 + 品质条 + 攻击力；装备只能靠拖放，所以没有「装备」按钮。
Draw.prototype.weaponDetail = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var stacks = game.weaponStacks(), st = stacks[game.metaSel || 0];
  var inst = st ? game.data.weapons[st.ids[0]] : null;
  var def = inst ? cfg.units.WEAPONS[inst.d] : null;
  if (!def) { game.overlay = null; return; }
  var r = { x: 80, y: L.H * 0.2, w: 590, h: 620 }, q = metaCfg.QUALITIES[inst.q] || metaCfg.QUALITIES.white;
  this.paperScroll(ctx, r, null);
  this.bigCross(ctx, r.x + 24, r.y + 18, 66, buttons, 'closeDetail');
  this.line(ctx, def.name, W / 2, r.y + 72, 44, '#b84926', 'center', 'rgba(46,34,22,0.55)', 'brush', 0.12);
  this.para(ctx, def.desc, r.x + 46, r.y + 132, r.w - 92, 24, INK, 38);
  // 米色内框：品质 + 攻击力（原版是一整块浅底）
  rr(ctx, r.x + 34, r.y + 318, r.w - 68, 178, 8);
  ctx.fillStyle = 'rgba(220,204,172,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,54,36,0.28)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '品质：', r.x + 58, r.y + 356, 23, INK, 'left', null, 'kai');
  var i, segW = 58, sx = r.x + 136;
  for (i = 0; i < 5; i++) {
    ctx.fillStyle = metaCfg.QUALITY_ORDER[i] ? metaCfg.QUALITIES[metaCfg.QUALITY_ORDER[i]].color : '#ccc';
    ctx.fillRect(sx + i * segW, r.y + 344, segW - 4, 24);
    ctx.strokeStyle = 'rgba(60,48,34,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + i * segW, r.y + 344, segW - 4, 24);
  }
  ctx.fillStyle = '#2f2a25';
  ctx.beginPath();
  var qi = Math.max(0, metaCfg.QUALITY_ORDER.indexOf(inst.q));
  var qx = sx + qi * segW + (segW - 4) / 2;
  ctx.moveTo(qx, r.y + 338);
  ctx.lineTo(qx - 9, r.y + 326);
  ctx.lineTo(qx + 9, r.y + 326);
  ctx.closePath();
  ctx.fill();
  this.line(ctx, '攻击力：', r.x + 58, r.y + 434, 23, INK, 'left', null, 'kai');
  this.dyn(ctx, String(def.atk + qi), r.x + 162, r.y + 434, 30, '#8a3a28', 'left');
  this.line(ctx, '把这件武器拖到对应武将身上装备', W / 2, r.y + r.h - 60, 20, '#7a6550', 'center', null, 'kai');
};

// ---------- 排行榜 ----------
Draw.prototype.heroDetail = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var hid = game.metaHero || cfg.units.HERO_ORDER[0], h = cfg.units.HEROES[hid];
  var w = cfg.units.WEAPONS[h.weapon], unlocked = !!game.data.heroUnlocked[hid];
  var r = { x: 80, y: L.H * 0.2, w: 590, h: 620 };
  this.paperScroll(ctx, r, null);
  this.line(ctx, h.name, W / 2, r.y + 60, 42, '#8a3a28');
  this.line(ctx, unlocked ? '专属武器：' + w.name : (hid === 'mazhong' ? '头像解锁' : '尚未解锁'), W / 2, r.y + 112, 22, INK2);
  if (unlocked) {
    this.para(ctx, w.desc, r.x + 40, r.y + 150, r.w - 80, 22, INK, 32);
    this.line(ctx, '攻击力：' + w.atk + '（品质每高一档 +1）', W / 2, r.y + 290, 24, INK);
    this.line(ctx, '攻击方式：' + (h.attack === 'line' ? '直线穿透' : '单体') + ' · 射程 ' + (h.range / 1000) + ' 格', W / 2, r.y + 336, 22, INK2);
    this.line(ctx, '技能：每攻击 ' + w.skill.every + ' 次触发一次', W / 2, r.y + 382, 22, INK2);
    this.btn(ctx, { x: W / 2 - 190, y: r.y + 440, w: 380, h: 72 }, '装备最好的武器', 'wood', buttons, 'equipHeroWeapon');
  } else {
    this.para(ctx, hid === 'mazhong' ? '按原版，马忠需要通过头像解锁。' : '隐藏武将：星级达到“大帝”后解锁。', r.x + 40, r.y + 180, r.w - 80, 24, INK, 36);
  }
  this.btn(ctx, { x: W / 2 - 90, y: r.y + 540, w: 180, h: 44 }, '关闭', 'plain', buttons, 'closeHeroDetail', 20);
};

// 排行榜底：原版是灰黑水墨云烟的独立整页，不是压暗后的首页。
Draw.prototype.rankBackdrop = function (ctx, L) {
  var g = ctx.createLinearGradient(0, 0, 0, L.H);
  g.addColorStop(0, '#54544f');
  g.addColorStop(0.45, '#7d7a70');
  g.addColorStop(1, '#b8ae97');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, L.H);
  ctx.save();
  ctx.globalAlpha = 0.34;
  cloud(ctx, 80, L.safeTop + 130, 96, 'rgba(28,26,22,0.55)');
  cloud(ctx, 640, L.safeTop + 70, 110, 'rgba(28,26,22,0.42)');
  ctx.restore();
  ctx.strokeStyle = 'rgba(250,244,226,0.08)';
  ctx.lineWidth = 1;
  var y;
  for (y = 60; y < L.H; y += 46) seg(ctx, 0, y, W, y);
};
Draw.prototype.rank = function (ctx, L, game) {
  var buttons = [], tab = game.rankTab || 'total', rows, i;
  this.rankBackdrop(ctx, L);
  var r = { x: 40, y: L.safeTop + 152, w: 670, h: L.H - L.safeTop - 184 };
  // 青瓦牌坊（中央匾额「排行榜」）+ 原版白底大叉
  var gateBottom = this.roofGate(ctx, W / 2, L.safeTop + 52, r.w - 20, '排行榜');
  this.bigCross(ctx, r.x + 14, r.y - 52, 80, buttons, 'back');
  // 原版只有省榜 / 总榜两匾；俸禄保留为牌坊右侧小金钮，功能不丢。
  var tw = 208, th = 62, tgap = 22, ty = gateBottom + 18;
  var tx0 = W / 2 - tw - tgap / 2;
  this.plaqueTab(ctx, { x: tx0, y: ty, w: tw, h: th }, '省榜', tab === 'province', false, buttons, 'tab:province');
  this.plaqueTab(ctx, { x: tx0 + tw + tgap, y: ty, w: tw, h: th }, '总榜', tab === 'total', true, buttons, 'tab:total');
  circle(ctx, W - 78, ty + th / 2, 30);
  ctx.fillStyle = '#e0b04a'; ctx.fill();
  ctx.strokeStyle = T_INK; ctx.lineWidth = 3; ctx.stroke();
  this.line(ctx, '俸', W - 78, ty + th / 2, 24, '#4a2c0a');
  buttons.push({ x: W - 110, y: ty + th / 2 - 32, w: 64, h: 64, id: 'tab:salary' });
  var listTop = ty + th + 18;
  if (tab === 'salary') {
    this.salaryView(ctx, L, game, { x: r.x, y: listTop, w: r.w, h: r.h - (listTop - r.y) }, buttons);
  } else {
    rows = game.leaderRows(tab);
    var rh = 92, gap = 10;
    var avail = L.H - 30 - listTop;
    if (rh * 7 + gap * 6 > avail) { rh = Math.floor((avail - gap * 6) / 7); }
    for (i = 0; i < rows.length && i < 6; i++) {
      this.rankRow2(ctx, { x: r.x + 4, y: listTop + i * (rh + gap), w: r.w - 8, h: rh }, rows[i], i + 1, buttons, false);
    }
    var me = game.myRankRow(tab);
    if (me) this.rankRow2(ctx, { x: r.x + 4, y: listTop + 6 * (rh + gap), w: r.w - 8, h: rh }, me, me.place, buttons, true);
  }
  this.toastAndBanner(ctx, L, game);
  return buttons;
};

// 渐变榜单行（新）：前三暖金/灰阶/我的朱红，皇冠徽章 + 头像框 + 段位 + 金星。
Draw.prototype.rankRow2 = function (ctx, rr_, row, place, buttons, me) {
  var x = rr_.x, y = rr_.y, w = rr_.w, h = rr_.h;
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, x + 2, y + 4, w, h, 10);
  ctx.fillStyle = 'rgba(20,14,8,0.35)'; ctx.fill();
  rr(ctx, x, y, w, h, 10);
  var g = ctx.createLinearGradient(x, 0, x + w, 0);
  if (me) { g.addColorStop(0, '#d9703f'); g.addColorStop(1, '#b8481f'); }
  else if (place === 1) { g.addColorStop(0, '#f6c05a'); g.addColorStop(1, '#df8c2c'); }
  else if (place === 2) { g.addColorStop(0, '#efd694'); g.addColorStop(1, '#d8b25e'); }
  else if (place === 3) { g.addColorStop(0, '#efbd86'); g.addColorStop(1, '#d99555'); }
  else { g.addColorStop(0, '#cfc9bd'); g.addColorStop(1, '#b6b0a3'); }
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = T_INK; ctx.lineWidth = 2.5; ctx.stroke();
  rr(ctx, x + 4, y + 4, w - 8, h - 8, 7);
  ctx.strokeStyle = 'rgba(255,240,200,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.restore();
  // 名次徽章
  var bx = x + 34, by = y + h / 2;
  if (place <= 3 && !me) {
    circle(ctx, bx, by, 20);
    ctx.fillStyle = place === 1 ? '#e7a51e' : place === 2 ? '#c9c9c9' : '#c07c3c';
    ctx.fill();
    ctx.strokeStyle = '#4a3210'; ctx.lineWidth = 2; ctx.stroke();
    this.line(ctx, String(place), bx, by, 18, '#4a2c0a');
    // 皇冠小角
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.moveTo(bx - 14, by - 20); ctx.lineTo(bx - 9, by - 30); ctx.lineTo(bx, by - 22);
    ctx.lineTo(bx + 9, by - 30); ctx.lineTo(bx + 14, by - 20);
    ctx.closePath(); ctx.fill();
  } else {
    var btxt = me ? (place > 6 ? '未上榜' : '我') : String(place);
    this.line(ctx, btxt, bx + (btxt.length > 2 ? -2 : 0), by, btxt.length > 2 ? 12 : me ? 18 : 20, me ? '#fff0e0' : '#3a2a18');
  }
  // 头像框（宣纸底 + 小兵）
  var ax = x + 62, ay = y + 8, as = h - 16;
  rr(ctx, ax, ay, as, as, 8);
  ctx.fillStyle = '#f4ecd8'; ctx.fill();
  ctx.strokeStyle = '#5a4a34'; ctx.lineWidth = 2; ctx.stroke();
  // 原版每行头像是不同武将；按名次取模，固定不乱跳。
  var heroId = me ? 'zhaoyun' : cfg.units.HERO_ORDER[(place * 5 + 2) % cfg.units.HERO_ORDER.length];
  this.avatar(ctx, ax + as * 0.17, ay + as * 0.17, as * 0.66, heroId, null);
  // 省份 + 段位
  this.line(ctx, row.province, x + 74 + as, y + h / 2 - 10, 22, me ? '#fff2e8' : '#33291d', 'left', null, 'kai');
  this.line(ctx, row.rankName, w + x - 118, y + h / 2 - 10, 20, me ? '#fff2e8' : '#3a2a18', 'right', null, 'kai');
  star(ctx, w + x - 108, y + h / 2 + 15, 9, '#ffe9a0');
  this.dyn(ctx, String(row.stars), w + x - 92, y + h / 2 + 15, 17, me ? '#fff0e0' : '#6a4a12', 'left');
};
Draw.prototype.tab = function (ctx, r, label, active, buttons, id) {
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = active ? '#3a332c' : '#b8a888';
  ctx.fill();
  ctx.strokeStyle = '#4a3a26';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, 24, active ? '#f6ead2' : '#2f2a25');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};
Draw.prototype.rankRow = function (ctx, r, row, place, buttons, me) {
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = me ? '#e8c99a' : place <= 3 ? '#f0d6ae' : '#cfc6b2';
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,48,34,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (place <= 3) {
    circle(ctx, r.x + 30, r.y + r.h / 2, 16);
    ctx.fillStyle = place === 1 ? '#e8b53e' : place === 2 ? '#c8c8c8' : '#c88a50';
    ctx.fill();
  }
  this.dyn(ctx, String(place), r.x + 30, r.y + r.h / 2, 20, '#3a2a18');
  this.avatar(ctx, r.x + 52, r.y + 8, r.h - 16, 'zhaoyun', null);
  this.line(ctx, row.name, r.x + 118, r.y + r.h / 2 - 10, 22, '#2f2a25', 'left');
  this.line(ctx, row.province, r.x + 118, r.y + r.h / 2 + 16, 16, '#6b5f52', 'left');
  this.line(ctx, row.rankName, r.x + r.w - 92, r.y + r.h / 2 - 10, 18, '#2f2a25', 'right');
  star(ctx, r.x + r.w - 126, r.y + r.h / 2 + 16, 9, GOLD);
  this.dyn(ctx, String(row.stars), r.x + r.w - 112, r.y + r.h / 2 + 16, 17, '#8a6a20', 'left');
};
Draw.prototype.salaryView = function (ctx, L, game, r, buttons) {
  var info = game.salaryInfo(), rank = game.rank();
  // 红底告示框（朱漆）
  var bx = r.x + 24, by = r.y + 10, bw = r.w - 48, bh = Math.min(430, r.h - 70);
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, bx + 5, by + 8, bw, bh, 14);
  ctx.fillStyle = 'rgba(20,10,6,0.4)'; ctx.fill();
  rr(ctx, bx, by, bw, bh, 14);
  var rg = ctx.createLinearGradient(0, by, 0, by + bh);
  rg.addColorStop(0, '#c25a3a'); rg.addColorStop(0.5, '#a94328'); rg.addColorStop(1, '#86301d');
  ctx.fillStyle = rg; ctx.fill();
  ctx.strokeStyle = T_INK; ctx.lineWidth = 4; ctx.stroke();
  rr(ctx, bx + 7, by + 7, bw - 14, bh - 14, 10);
  ctx.strokeStyle = 'rgba(248,224,142,0.45)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.restore();
  // 内嵌白色宣纸条
  var px = bx + 34, pw = bw - 68, py = by + 30, ph = 190;
  rr(ctx, px, py, pw, ph, 8);
  ctx.fillStyle = '#faf3e2'; ctx.fill();
  ctx.strokeStyle = 'rgba(70,50,30,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  this.line(ctx, '昨日级别：' + rank.name, W / 2, py + 34, 26, T_INK, 'center', null, 'kai');
  star(ctx, W / 2 - 46, py + 88, 22, '#e8a51e');
  this.dyn(ctx, String(game.data.stars), W / 2 - 16, py + 90, 30, '#8a5a12', 'left');
  this.line(ctx, '赏', W / 2, py + 150, 44, '#a8731f', 'center', null, 'kai');
  // 金币 + 数额（横排居中）
  coin(ctx, W / 2 - 92, by + bh - 118, 24);
  this.dyn(ctx, String(info.coins), W / 2 - 56, by + bh - 118, 36, '#4a2c0a', 'left');
  // 领取按钮
  this.goldBtn(ctx, { x: W / 2 - 110, y: by + bh - 96, w: 220, h: 66 }, info.available ? '领取' : '已领', buttons, 'claimSalary');
  // 我的名次条（复用渐变行）
  var me = game.myRankRow(game.rankTab || 'total');
  if (me) this.rankRow2(ctx, { x: r.x, y: r.y + r.h - 88, w: r.w, h: 64 }, me, me.place, buttons, true);
};

// ---------- 设置 ----------
Draw.prototype.settings = function (ctx, L, game) {
  var buttons = [], d = game.data, s = d.settings;
  this.background(ctx, L, 'home', (game.time - (game.homeAt || 0)) / 1000);
  this.dim(ctx, L);
  var r = { x: 60, y: L.safeTop + 96, w: 630, h: Math.min(L.H - L.safeTop - 150, 760) };
  var core = this.paperScroll(ctx, r, '设置');
  this.sealClose(ctx, r.x + 26, r.y + 20, 62, buttons, 'back');
  // 两个绿色勾选（原版：绿底白勾）
  this.checkRow2(ctx, core.x + 56, core.y + 30, '显示伤害数字', s.damage, buttons, 'toggleDamage');
  this.checkRow2(ctx, core.x + 56, core.y + 104, '流畅模式', s.smooth, buttons, 'toggleSmooth');
  // 原版横排：音乐 / 音效 漆槽绿滑条（圆钮内音符 / 喇叭，可点击定位）
  this.sliderRow2(ctx, core.x + 40, core.y + 196, core.w - 80, '音乐', 'note', s.music, buttons, 'music');
  this.sliderRow2(ctx, core.x + 40, core.y + 300, core.w - 80, '音效', 'speaker', s.sound, buttons, 'sound');
  // uid 行（灰底）+ 复制
  var uy = core.y + 400;
  rr(ctx, core.x + 20, uy - 6, core.w - 40, 66, 10);
  ctx.fillStyle = 'rgba(90,78,62,0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(80,66,48,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.dyn(ctx, 'uid: ' + d.uid, core.x + 42, uy + 27, 22, INK2, 'left');
  this.btn(ctx, { x: r.x + r.w - 148, y: uy - 2, w: 110, h: 54 }, '复制', 'plain', buttons, 'copyUid', 20);
  this.toastAndBanner(ctx, L, game);
  return buttons;
};

// 绿色勾选行（新）：方形绿章 + 白勾，点击整行切换。
Draw.prototype.checkRow2 = function (ctx, x, y, label, on, buttons, id) {
  this.line(ctx, label, x + 52, y, 27, T_INK, 'left', null, 'kai');
  var bx = x, by = y - 23, bs = 46;
  rr(ctx, bx, by, bs, bs, 8);
  var g = ctx.createLinearGradient(0, by, 0, by + bs);
  if (on) { g.addColorStop(0, '#5caf5f'); g.addColorStop(0.5, '#3f9a52'); g.addColorStop(1, '#2d7d3e'); }
  else { g.addColorStop(0, '#cfc8b8'); g.addColorStop(1, '#a9a294'); }
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  if (on) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(bx + 11, by + 23);
    ctx.lineTo(bx + 20, by + 33);
    ctx.lineTo(bx + 37, by + 13);
    ctx.stroke();
  }
  buttons.push({ x: x - 8, y: by - 8, w: 300, h: bs + 16, id: id });
};

// 漆槽绿滑条（新）：标签 + 漆槽 + 绿色填充 + 圆钮（内嵌符号），点击槽定位。
// key: 'music'|'sound'，按钮 id = key+'Slide'，携带槽几何供 game 计算值。
Draw.prototype.sliderRow2 = function (ctx, x, y, w, label, symbol, value, buttons, key) {
  var lw = 96, sx = x + lw, sw = w - lw - 96;
  this.line(ctx, label, x, y + 4, 26, T_INK, 'left', null, 'kai');
  // 槽
  rr(ctx, sx, y - 12, sw, 30, 15);
  ctx.fillStyle = T_LACQ2;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // 绿色填充
  var fw = Math.max(0, Math.min(sw, sw * value / 100));
  if (fw > 4) {
    rr(ctx, sx + 2, y - 10, fw - 4, 26, 13);
    var gg = ctx.createLinearGradient(0, y - 10, 0, y + 16);
    gg.addColorStop(0, '#63c06a'); gg.addColorStop(0.5, '#41a254'); gg.addColorStop(1, '#2f8a42');
    ctx.fillStyle = gg;
    ctx.fill();
  }
  // 圆钮
  var kx = sx + fw;
  circle(ctx, kx, y + 3, 22);
  var kg = ctx.createRadialGradient(kx - 5, y - 2, 2, kx, y + 3, 22);
  kg.addColorStop(0, '#7fd184'); kg.addColorStop(0.6, '#44a558'); kg.addColorStop(1, '#2b7c3d');
  ctx.fillStyle = kg;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = 3;
  ctx.stroke();
  // 原版圆钮里是音符/喇叭图标，右边不写数字。
  if (symbol === 'speaker') {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(kx - 9, y - 1);
    ctx.lineTo(kx - 3, y - 1);
    ctx.lineTo(kx + 4, y - 8);
    ctx.lineTo(kx + 4, y + 14);
    ctx.lineTo(kx - 3, y + 7);
    ctx.lineTo(kx - 9, y + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(kx + 5, y + 3, 7, -0.9, 0.9);
    ctx.stroke();
  } else {
    this.dyn(ctx, '♪', kx, y + 4, 24, '#fff', 'center');
  }
  buttons.push({ x: sx, y: y - 22, w: sw, h: 50, id: key + 'Slide', slide: { key: key, x: sx, w: sw } });
};
Draw.prototype.checkRow = function (ctx, x, y, label, on, buttons, id) {
  this.line(ctx, label, x, y + 22, 26, INK, 'left');
  rr(ctx, x + 330, y, 54, 44, 8);
  ctx.fillStyle = on ? GREEN : '#b8b2a4';
  ctx.fill();
  ctx.strokeStyle = '#4a443a';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, on ? '✓' : '', x + 357, y + 22, 26, '#fff');
  buttons.push({ x: x + 320, y: y - 8, w: 84, h: 60, id: id });
};
Draw.prototype.sliderRow = function (ctx, x, y, label, value, buttons, minusId, plusId) {
  this.line(ctx, label + '：', x, y + 18, 24, INK, 'left');
  var sw = 300, sx = x + 110;
  rr(ctx, sx, y + 8, sw, 18, 9);
  ctx.fillStyle = '#cfc3aa';
  ctx.fill();
  rr(ctx, sx, y + 8, sw * value / 100, 18, 9);
  ctx.fillStyle = GREEN;
  ctx.fill();
  this.dyn(ctx, String(value), sx + sw + 30, y + 18, 22, INK2);
  this.btn(ctx, { x: sx - 50, y: y - 2, w: 40, h: 40 }, '−', 'plain', buttons, minusId, 22);
  this.btn(ctx, { x: sx + sw + 58, y: y - 2, w: 40, h: 40 }, '+', 'plain', buttons, plusId, 22);
};

// ---------- 体力「获取体力」（原版 t06/t07 新增） ----------
Draw.prototype.stamina = function (ctx, L, game) {
  var buttons = [], d = game.data, sta = game.staminaInfo();
  this.background(ctx, L, 'home', (game.time - (game.homeAt || 0)) / 1000);
  this.dim(ctx, L);
  var r = { x: 58, y: L.safeTop + 118, w: 634, h: Math.min(L.H - L.safeTop - 180, 690) };
  var core = this.paperScroll(ctx, r, '获取体力', { darkTitle: true });
  this.sealClose(ctx, r.x + 26, r.y + 20, 62, buttons, 'back');
  // 闪电 + 当前体力数字：悬在熊猫头顶上方，不被白色熊猫头挡住
  bolt(ctx, W / 2 - 66, core.y + 12, 46, 80);
  this.dyn(ctx, String(sta.cur) + '/' + sta.max, W / 2 - 14, core.y + 16, 34, '#8a5a10', 'left');
  // 力士熊猫
  var pandaY = core.y + 210;
  this.sumoPanda(ctx, W / 2, pandaY, Math.min(160, core.w * 0.28), (game.time - (game.homeAt || 0)) / 1000);
  // 状态文案
  this.line(ctx, sta.full ? '体力充沛' : '再来一点体力', W / 2, pandaY + 166, 34, '#b8541f', 'center', null, 'kai');
  // 原版只有两枚按钮：看视频 +10 / 分享 +5
  var by = r.y + r.h - 132;
  this.videoBtn(ctx, { x: core.x + 8, y: by, w: core.w / 2 - 18, h: 84 }, '看视频 +10', buttons, 'staminaVideo');
  this.shareBtn(ctx, { x: core.x + core.w / 2 + 10, y: by, w: core.w / 2 - 18, h: 84 }, '分享 +5', buttons, 'staminaShare');
  this.toastAndBanner(ctx, L, game);
  return buttons;
};

// 黄色「看视频」按钮（带小屏幕图标）
Draw.prototype.videoBtn = function (ctx, r, label, buttons, id) {
  this.goldBtn(ctx, r, '', buttons, id);
  // 小电视图标
  rr(ctx, r.x + 18, r.y + r.h / 2 - 13, 30, 24, 4);
  ctx.fillStyle = '#4a2c0a';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(r.x + 24, r.y + r.h / 2 - 13); ctx.lineTo(r.x + 34, r.y + r.h / 2 - 20); ctx.lineTo(r.x + 34, r.y + r.h / 2 - 13);
  ctx.closePath(); ctx.fill();
  this.line(ctx, label, r.x + r.w / 2 + 14, r.y + r.h / 2, 24, '#4a2c0a', 'center', 'rgba(255,244,198,0.4)', 'kai', 0.1);
};

// 绿色「分享」按钮（带分享节点图标）
Draw.prototype.shareBtn = function (ctx, r, label, buttons, id) {
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x + 3, r.y + 5, r.w, r.h, 12);
  ctx.fillStyle = 'rgba(20,30,12,0.4)'; ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 12);
  var g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, '#7fcb6e'); g.addColorStop(0.5, '#56ac52'); g.addColorStop(1, '#3a8a3e');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = T_INK; ctx.lineWidth = Math.max(3, r.h * 0.06); ctx.stroke();
  rr(ctx, r.x + 6, r.y + 6, r.w - 12, r.h - 12, 8);
  ctx.strokeStyle = 'rgba(236,255,214,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
  // 分享节点图标
  circle(ctx, r.x + 28, r.y + r.h / 2 + 8, 8); circle(ctx, r.x + 46, r.y + r.h / 2 - 10, 8); circle(ctx, r.x + 46, r.y + r.h / 2 + 26, 8);
  ctx.fillStyle = '#eafbe0'; ctx.fill();
  ctx.strokeStyle = '#eafbe0'; ctx.lineWidth = 2.5;
  seg(ctx, r.x + 28, r.y + r.h / 2 + 8, r.x + 46, r.y + r.h / 2 - 10);
  seg(ctx, r.x + 28, r.y + r.h / 2 + 8, r.x + 46, r.y + r.h / 2 + 26);
  this.line(ctx, label, r.x + r.w / 2 + 16, r.y + r.h / 2, 24, '#143a12', 'center', 'rgba(236,255,214,0.4)', 'kai', 0.1);
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};

// ---------- 公告 ----------
Draw.prototype.notice = function (ctx, L, game) {
  var buttons = [];
  this.background(ctx, L, 'home', (game.time - (game.homeAt || 0)) / 1000);
  this.dim(ctx, L);
  var r = { x: 52, y: L.safeTop + 96, w: 646, h: Math.min(L.H - L.safeTop - 150, 1010) };
  var core = this.paperScroll(ctx, r, '公告');
  // 原版公告是面板角上的白底大叉，不是木牌
  this.bigCross(ctx, r.x + 22, r.y + 16, 84, buttons, 'back');
  // 原文（按原版 h014.5 逐字），四条编号列表
  var lines = [
    '1. 桃园结义全面升级，分享到群更容易拉到好友。',
    '2. 隐藏武将孙尚香，甄宓，貂蝉已上线，玩家大帝段后通过击杀对应boss解锁。',
    '3. 请勿频繁切换账号或设备，以免出现存档异常或丢失。',
    '4. 打击外挂作弊力度加强，作弊账号将定期清空游戏数据并永久进入黑名单。'
  ];
  var ty = core.y + 34, fs = 23, lh = 58, i;
  for (i = 0; i < lines.length; i++) {
    var nlines = this.para(ctx, lines[i], core.x + 6, ty, core.w - 12, fs, T_INK, lh);
    ty += nlines * lh + 16;
  }
  // 底部黄色「已阅」按钮（原版样式）
  this.goldBtn(ctx, { x: W / 2 - 150, y: r.y + r.h - 96, w: 300, h: 68 }, '已阅', buttons, 'noticeRead');
  return buttons;
};

// 朱漆描金按钮（二级界面通用）：亮黄面 + 墨线 + 内描金 + 高光，替代旧 flat gold btn。
Draw.prototype.goldBtn = function (ctx, r, label, buttons, id, small) {
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x + 3, r.y + 5, r.w, r.h, 12);
  ctx.fillStyle = 'rgba(20,14,8,0.45)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 12);
  var g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, '#fbe08a'); g.addColorStop(0.5, '#f0c450'); g.addColorStop(1, '#d99a24');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(3, r.h * 0.06);
  ctx.stroke();
  rr(ctx, r.x + 6, r.y + 6, r.w - 12, r.h - 12, 8);
  ctx.strokeStyle = 'rgba(255,246,206,0.8)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, small || Math.round(r.h * 0.44), '#4a2c0a', 'center', 'rgba(255,244,198,0.4)', 'kai', 0.1);
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};

// ---------- 桃园结义（原版整页：粉色桃林 + 桌案 + 技能名牌） ----------
Draw.prototype.taoyuanTree = function (ctx, cx, cy, s, flip) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(flip, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#463630';
  ctx.lineWidth = 13 * s;
  ctx.beginPath();
  ctx.moveTo(-170 * s, 260 * s);
  ctx.quadraticCurveTo(-90 * s, 90 * s, 10 * s, 50 * s);
  ctx.quadraticCurveTo(90 * s, 20 * s, 165 * s, -30 * s);
  ctx.stroke();
  ctx.lineWidth = 7 * s;
  ctx.beginPath();
  ctx.moveTo(-20 * s, 90 * s);
  ctx.quadraticCurveTo(10 * s, 0, 40 * s, -70 * s);
  ctx.moveTo(60 * s, 30 * s);
  ctx.quadraticCurveTo(120 * s, -10 * s, 130 * s, -90 * s);
  ctx.stroke();
  var i, fx, fy;
  for (i = 0; i < 18; i++) {
    fx = (-120 + i * 20) * s;
    fy = (72 - Math.sin(i * 0.55) * 70 - i * 2) * s;
    ovalFill(ctx, fx, fy, (27 + (i % 3) * 8) * s, (16 + (i % 2) * 6) * s,
      i % 3 === 0 ? '#f3a9c8' : i % 3 === 1 ? '#f7c4d8' : '#e98fb6');
  }
  ctx.restore();
};
Draw.prototype.taoyuan = function (ctx, L, game) {
  var buttons = [], sc = Math.min(1, (L.H - L.safeTop - 40) / 1500);
  var top = L.safeTop + 34 * sc, i, j;
  // 天空 + 远山
  var sky = ctx.createLinearGradient(0, 0, 0, L.H);
  sky.addColorStop(0, '#c9d4f6');
  sky.addColorStop(0.34, '#e7c9df');
  sky.addColorStop(0.72, '#f0c2d6');
  sky.addColorStop(1, '#e5a7c3');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, L.H);
  ctx.save();
  ctx.globalAlpha = 0.5;
  mountain(ctx, -40, top + 560 * sc, 320 * sc, 150 * sc, '#a6a6cc');
  mountain(ctx, 240, top + 560 * sc, 340 * sc, 120 * sc, '#b2a7cb');
  mountain(ctx, 520, top + 560 * sc, 300 * sc, 140 * sc, '#a6a6cc');
  ctx.restore();
  this.taoyuanTree(ctx, 62 * sc, top + 300 * sc, 1.12 * sc, 1);
  this.taoyuanTree(ctx, W - 62 * sc, top + 300 * sc, 1.12 * sc, -1);
  // 粉色地面：波状上沿，避免生硬的水平切线
  var gy = top + 560 * sc;
  ctx.fillStyle = '#eeb9d1';
  ctx.beginPath();
  ctx.moveTo(0, gy + 22 * sc);
  for (i = 0; i <= 10; i++) ctx.lineTo(i * W / 10, gy + (i % 2 ? 8 : 24) * sc);
  ctx.lineTo(W, L.H);
  ctx.lineTo(0, L.H);
  ctx.closePath();
  ctx.fill();
  // 桌案、香炉、镜框、蒲团
  var ty = top + 516 * sc;
  ctx.save();
  ctx.fillStyle = '#6d4b33';
  ctx.strokeStyle = '#3e2a1c';
  ctx.lineWidth = 4 * sc;
  rr(ctx, W / 2 - 172 * sc, ty, 344 * sc, 46 * sc, 6 * sc);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#865d3e';
  ctx.fillRect(W / 2 - 150 * sc, ty + 46 * sc, 20 * sc, 64 * sc);
  ctx.fillRect(W / 2 + 130 * sc, ty + 46 * sc, 20 * sc, 64 * sc);
  // 香炉 + 三缕烟
  ovalFill(ctx, W / 2, ty - 6 * sc, 34 * sc, 13 * sc, '#4e4f4c');
  ctx.strokeStyle = 'rgba(246,240,230,0.62)';
  ctx.lineWidth = 3 * sc;
  for (i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * 9 * sc, ty - 16 * sc);
    ctx.quadraticCurveTo(W / 2 + i * 17 * sc, ty - 92 * sc, W / 2 + i * 4 * sc, ty - 168 * sc);
    ctx.stroke();
  }
  // 镜框（桃园倒影）
  rr(ctx, W / 2 - 52 * sc, ty + 128 * sc, 104 * sc, 116 * sc, 6 * sc);
  ctx.fillStyle = '#d0a557'; ctx.fill(); ctx.stroke();
  rr(ctx, W / 2 - 42 * sc, ty + 138 * sc, 84 * sc, 96 * sc, 4 * sc);
  ctx.fillStyle = '#c8d6d2'; ctx.fill();
  ctx.fillStyle = '#4e5b58';
  ctx.fillRect(W / 2 - 24 * sc, ty + 156 * sc, 14 * sc, 66 * sc);
  ctx.fillRect(W / 2 + 10 * sc, ty + 156 * sc, 14 * sc, 66 * sc);
  for (j = 0; j < 2; j++) {
    ovalFill(ctx, W / 2 + (j ? 178 : -178) * sc, ty + 218 * sc, 54 * sc, 22 * sc, '#c9a170');
    ctx.strokeStyle = 'rgba(80,52,28,0.55)'; ctx.lineWidth = 2 * sc;
    ctx.beginPath(); ctx.ellipse(W / 2 + (j ? 178 : -178) * sc, ty + 218 * sc, 54 * sc, 22 * sc, 0, 0, TWO_PI); ctx.stroke();
  }
  ctx.restore();
  // 规则木框
  var px = W / 2 - 278 * sc, py = top + 88 * sc, pw = 556 * sc, ph = 250 * sc;
  rr(ctx, px + 3 * sc, py + 5 * sc, pw, ph, 8 * sc);
  ctx.fillStyle = 'rgba(40,24,14,0.32)'; ctx.fill();
  rr(ctx, px, py, pw, ph, 8 * sc);
  ctx.fillStyle = '#fbf2d8'; ctx.fill();
  ctx.strokeStyle = '#4a3728'; ctx.lineWidth = 5 * sc; ctx.stroke();
  rr(ctx, px + 9 * sc, py + 9 * sc, pw - 18 * sc, ph - 18 * sc, 5 * sc);
  ctx.strokeStyle = 'rgba(90,66,40,0.45)'; ctx.lineWidth = 1.5 * sc; ctx.stroke();
  var rules = [
    '1: 好友上线每日可帮你获得1个强力技能',
    '2: 如果好友之前没玩过阿斗，每日可获得2个',
    '3: 如果有多个好友，每日上线的前2名好友生效'
  ];
  for (i = 0; i < rules.length; i++) this.line(ctx, rules[i], px + 30 * sc, py + 60 * sc + i * 62 * sc, 21 * sc, '#33281e', 'left', null, 'kai');
  // 标题 + 返回
  this.backArrow(ctx, L.page.back, buttons);
  this.line(ctx, '桃园结义', W / 2, L.page.titleY + 34 * sc, 46 * sc, '#b23c63', 'center', '#fff2f6', 'brush', 0.18);
  // 粉色「我兄弟呢」按钮
  var by = top + 856 * sc, bw = 380 * sc, bh = 92 * sc, bx = W / 2 - bw / 2;
  ctx.save();
  rr(ctx, bx + 3 * sc, by + 5 * sc, bw, bh, 12 * sc);
  ctx.fillStyle = 'rgba(70,20,44,0.4)'; ctx.fill();
  rr(ctx, bx, by, bw, bh, 12 * sc);
  var pg = ctx.createLinearGradient(0, by, 0, by + bh);
  pg.addColorStop(0, '#f3b6d1'); pg.addColorStop(1, '#d97aa8');
  ctx.fillStyle = pg; ctx.fill();
  ctx.strokeStyle = '#4a2c38'; ctx.lineWidth = 4 * sc; ctx.stroke();
  ctx.restore();
  circle(ctx, bx + 52 * sc, by + bh / 2 + 10 * sc, 7 * sc);
  circle(ctx, bx + 78 * sc, by + bh / 2 - 12 * sc, 7 * sc);
  circle(ctx, bx + 78 * sc, by + bh / 2 + 30 * sc, 7 * sc);
  ctx.fillStyle = '#fff5f9'; ctx.fill();
  ctx.strokeStyle = '#fff5f9'; ctx.lineWidth = 3 * sc;
  seg(ctx, bx + 52 * sc, by + bh / 2 + 10 * sc, bx + 78 * sc, by + bh / 2 - 12 * sc);
  seg(ctx, bx + 52 * sc, by + bh / 2 + 10 * sc, bx + 78 * sc, by + bh / 2 + 30 * sc);
  this.line(ctx, '我兄弟呢', W / 2 + 22 * sc, by + bh / 2, 30 * sc, '#4a2132', 'center', 'rgba(255,240,248,0.5)', 'kai', 0.1);
  buttons.push({ x: bx, y: by, w: bw, h: bh, id: 'share' });
  // 木地板 + 散落的技能名牌
  var fy = Math.max(by + bh + 24 * sc, top + 1080 * sc);
  ctx.save();
  var fg = ctx.createLinearGradient(0, fy, 0, L.H);
  fg.addColorStop(0, '#b58a5c'); fg.addColorStop(1, '#8d653f');
  ctx.fillStyle = fg;
  ctx.fillRect(0, fy, W, Math.max(0, L.H - fy));
  ctx.strokeStyle = 'rgba(60,36,18,0.32)';
  ctx.lineWidth = 2 * sc;
  for (i = -10; i < 26; i++) seg(ctx, i * 44 * sc, fy, i * 44 * sc + 180 * sc, L.H);
  for (i = 0; i < 12; i++) seg(ctx, 0, fy + i * 56 * sc, W, fy + i * 56 * sc + 60 * sc);
  ctx.restore();
  var cards = ['有福同享', '并驱争先', '望梅止渴', '草船借箭', '锦上添花', '群龙无首', '平地惊雷', '桃园结义', '忠心护主', '精打细算', '身在曹营', '天罗地网'];
  var cardH = Math.max(0, L.H - fy - 30 * sc);
  for (i = 0; i < cards.length; i++) {
    var col = i % 4, row = Math.floor(i / 4);
    var cw = 132 * sc, ch = 44 * sc;
    var cx = 70 * sc + col * 164 * sc + (row % 2) * 26 * sc;
    var cy = fy + 40 * sc + row * Math.max(58 * sc, cardH / 3);
    var ang = ((i % 3) - 1) * 0.12;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    rr(ctx, -cw / 2, -ch / 2, cw, ch, 5 * sc);
    ctx.fillStyle = '#f2b955'; ctx.fill();
    ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 3 * sc; ctx.stroke();
    this.line(ctx, cards[i], 0, 0, 17 * sc, '#4a2c14', 'center', null, 'kai');
    ctx.restore();
    buttons.push({ x: cx - cw / 2, y: cy - ch / 2, w: cw, h: ch, id: 'taoyuan:card:' + i, label: cards[i] });
  }
  this.toastAndBanner(ctx, L, game);
  return buttons;
};

// ---------- 工具：伙伴、武器列表、装备查询给 game 用 ----------
Draw.prototype.partners = function (ch) {
  var out = [], names = cfg.units.NAMES, name, i;
  for (name in names) {
    i = name.indexOf(ch);
    if (i < 0) continue;
    if (i > 0) out.push(name.charAt(i - 1));
    if (i < name.length - 1) out.push(name.charAt(i + 1));
  }
  return out;
};

module.exports = { Draw: Draw };
