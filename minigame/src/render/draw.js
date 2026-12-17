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
          star(ctx, sx, sy, r, '#ffe95f', '#f0b220', '#3a2a14', lw);
          // 左上高光小椭圆
          ovalFill(ctx, sx - r * 0.22, sy - r * 0.26, r * 0.16, r * 0.10, 'rgba(255,255,255,0.55)');
        } else {
          star(ctx, sx, sy, r, '#96854a', '#7a6a36', '#3a2a14', lw);
        }
      });
    });
  }
}
function coin(ctx, x, y, r) {
  circle(ctx, x, y, r);
  ctx.fillStyle = '#e8b53e';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.12);
  ctx.strokeStyle = '#9a6d18';
  ctx.stroke();
  circle(ctx, x, y, r * 0.64);
  ctx.strokeStyle = 'rgba(122,84,18,0.65)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.stroke();
  ctx.fillStyle = '#7a5412';
  ctx.font = 'bold ' + Math.round(r * 1.1) + 'px "KaiTi","SimSun",serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('刀', x, y + r * 0.05);
}
function bread(ctx, x, y, r) {
  ovalFill(ctx, x, y, r * 1.25, r * 0.85, '#f3ead6');
  ovalStroke(ctx, x, y, r * 1.25, r * 0.85, '#a3927a', Math.max(1, r * 0.1));
  ovalFill(ctx, x - r * 0.1, y - r * 0.15, r * 0.55, r * 0.4, 'rgba(255,255,255,0.55)');
}
function berry(ctx, x, y, r, color) {
  circle(ctx, x, y, r);
  ctx.fillStyle = color || '#c0392b';
  ctx.fill();
  ctx.strokeStyle = 'rgba(80,20,12,0.55)';
  ctx.lineWidth = Math.max(1, r * 0.16);
  ctx.stroke();
  circle(ctx, x - r * 0.3, y - r * 0.32, r * 0.26);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fill();
}
// 粗黑描边 + 黄橙渐变的胖闪电（原版体力条/开始按钮上的那枚），(cx,cy) 为中心，w×h 为外框。
// 换过签名：v0.8 起按「中心 + 宽高」画，不再是旧的 (x,y,s,color)。
function bolt(ctx, cx, cy, w, h) {
  var pts = [
    [cx + 0.14 * w, cy - 0.50 * h], [cx + 0.52 * w, cy - 0.50 * h],
    [cx + 0.12 * w, cy - 0.05 * h], [cx + 0.44 * w, cy - 0.05 * h],
    [cx - 0.34 * w, cy + 0.50 * h], [cx - 0.06 * w, cy + 0.08 * h],
    [cx - 0.42 * w, cy + 0.08 * h]
  ];
  roundedPoly(ctx, pts, 0.10);
  var gr = ctx.createLinearGradient(cx, cy - h * 0.5, cx, cy + h * 0.5);
  gr.addColorStop(0, '#ffec57');
  gr.addColorStop(0.55, '#ffd02e');
  gr.addColorStop(1, '#f2a81c');
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = '#241a10';
  ctx.lineWidth = Math.max(2.5, h * 0.085);
  ctx.lineJoin = 'round';
  ctx.stroke();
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
  ctx.quadraticCurveTo(x + dir * r * 1.75, y - r * 0.55, x + dir * r * 2.55, y + r * 0.12);
  ctx.stroke();
}
// 标题下方的白色祥云纹带：左右对称，中间托住段位与星星
function cloudBand(ctx, cx, y, s, alpha, drift) {
  var col = 'rgba(255,252,244,' + alpha.toFixed(3) + ')';
  var lw = Math.max(2.2, 4.2 * s);
  var dx = drift * 0.6;
  // 中段横向云带（两条一粗一细的波浪）
  ctx.strokeStyle = col;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 330 * s + dx, y + 30 * s);
  ctx.bezierCurveTo(cx - 190 * s + dx, y - 26 * s, cx - 80 * s + dx, y + 48 * s, cx + dx, y + 16 * s);
  ctx.bezierCurveTo(cx + 80 * s + dx, y - 18 * s, cx + 190 * s + dx, y + 30 * s, cx + 330 * s + dx, y - 8 * s);
  ctx.stroke();
  ctx.lineWidth = lw * 0.7;
  ctx.beginPath();
  ctx.moveTo(cx - 300 * s + dx, y + 56 * s);
  ctx.bezierCurveTo(cx - 170 * s + dx, y + 34 * s, cx - 60 * s + dx, y + 66 * s, cx + dx, y + 50 * s);
  ctx.bezierCurveTo(cx + 70 * s + dx, y + 34 * s, cx + 180 * s + dx, y + 60 * s, cx + 310 * s + dx, y + 36 * s);
  ctx.stroke();
  // 对称卷头：由内向外 4 对，越往外越小
  var xs = [92, 178, 252, 318], rs = [46, 38, 30, 23], i;
  for (i = 0; i < xs.length; i++) {
    cloudCurl(ctx, cx + (xs[i] + drift) * s, y + (i % 2 === 0 ? 4 : 22) * s, rs[i] * s, 1, lw, col);
    cloudCurl(ctx, cx - (xs[i] + drift) * s, y + (i % 2 === 0 ? 4 : 22) * s, rs[i] * s, -1, lw, col);
  }
}

function homeInkBackground(ctx, L, G, t) {
  var H = L.H, W = 750;
  var sway = Math.sin((t || 0) * 0.26) * 10;
  // 1. 暖米黄宣纸底
  var grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#f1e8d4');
  grad.addColorStop(0.30, '#efe4cd');
  grad.addColorStop(0.56, '#e8dbc1');
  grad.addColorStop(0.80, '#d9c7a8');
  grad.addColorStop(1, '#c6b392');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // 左右边缘压暗一点，形成旧纸/山谷的包围感
  var eg = ctx.createLinearGradient(0, 0, W, 0);
  eg.addColorStop(0, 'rgba(120,104,80,0.20)');
  eg.addColorStop(0.12, 'rgba(120,104,80,0)');
  eg.addColorStop(0.88, 'rgba(120,104,80,0)');
  eg.addColorStop(1, 'rgba(120,104,80,0.20)');
  ctx.fillStyle = eg;
  ctx.fillRect(0, 0, W, H);

  // 2. 题字背后的暖白光晕（层层叠出的椭圆，不用径向渐变以兼容老 canvas）
  ovalFill(ctx, W / 2, G.title.y + 10, 340, 170, 'rgba(255,249,234,0.42)');
  ovalFill(ctx, W / 2, G.title.y + 6, 250, 120, 'rgba(255,251,239,0.46)');
  ovalFill(ctx, W / 2, G.title.y, 160, 78, 'rgba(255,253,243,0.5)');

  // 3. 体力条背后的金色放射光芒（原图只在体力条周围淡淡一圈）
  var hd = G.header;
  sunRays(ctx, hd.bar.x + hd.bar.w * 0.42, hd.bar.y + hd.bar.h * 0.52, hd.bar.h * 0.5, hd.bar.w * 0.72,
    14, 'rgba(236,188,86,0.10)', Math.sin(t * 0.18) * 0.08 + 0.22);

  // 4. 远山与雾（淡灰绿山影，左右两侧与棋盘后方）
  var midY = G.board.cy;
  inkPuff(ctx, W * 0.02, midY - 40, 150, 70, 'rgba(152,162,142,0.22)');
  inkPuff(ctx, W * 0.98, midY - 20, 160, 80, 'rgba(150,160,140,0.20)');
  ovalFill(ctx, W * 0.24, G.title.cloudY + 110, 230, 46, 'rgba(250,246,234,0.42)');
  ovalFill(ctx, W * 0.76, G.title.cloudY + 130, 240, 50, 'rgba(250,246,234,0.38)');
  ovalFill(ctx, W * 0.08, midY + 80, 200, 46, 'rgba(250,247,238,0.36)');
  ovalFill(ctx, W * 0.93, midY + 110, 210, 48, 'rgba(250,247,238,0.34)');

  // 5. 标题下方的白色祥云纹带
  cloudBand(ctx, W / 2, G.title.cloudY, G.title.cloudS / 120, 0.72, sway);

  // 6. 顶部两角的墨云树冠（深褐墨块 + 垂下的枝条墨点）
  var topY = 0;
  inkPuff(ctx, 34 + sway * 0.3, topY - 12, 128, 74, 'rgba(54,46,36,0.86)');
  inkPuff(ctx, 118 + sway * 0.3, topY + 4, 74, 44, 'rgba(58,49,38,0.72)');
  inkPuff(ctx, 10 + sway * 0.3, topY + 62, 52, 40, 'rgba(58,49,38,0.55)');
  // 左上垂枝 + 叶片
  ctx.strokeStyle = 'rgba(52,44,34,0.72)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 34); ctx.quadraticCurveTo(58, 88, 48, 140);
  ctx.moveTo(74, 40); ctx.quadraticCurveTo(104, 78, 122, 118);
  ctx.stroke();
  ovalFill(ctx, 50, 126, 16, 8, 'rgba(52,44,34,0.7)');
  ovalFill(ctx, 108, 104, 15, 7, 'rgba(52,44,34,0.66)');
  ovalFill(ctx, 78, 150, 12, 6, 'rgba(52,44,34,0.5)');

  inkPuff(ctx, W - 26 - sway * 0.3, topY + 6, 148, 86, 'rgba(50,42,33,0.86)');
  inkPuff(ctx, W - 130 - sway * 0.3, topY - 6, 84, 48, 'rgba(54,46,36,0.74)');
  inkPuff(ctx, W - 62 - sway * 0.3, topY + 108, 46, 34, 'rgba(56,48,38,0.5)');
  inkPuff(ctx, W - 140 - sway * 0.3, topY + 132, 38, 26, 'rgba(56,48,38,0.4)');
  ovalFill(ctx, W - 196 - sway * 0.3, topY + 64, 26, 14, 'rgba(54,46,36,0.5)');

  // 7. 下半部坡地 + 左右墨石 + 底部墨团（把"下方空洞"填满的墨色画面）
  var gy = G.start.y - 30;
  ovalFill(ctx, W * 0.14, gy + 30, 240, 86, 'rgba(203,184,152,0.5)');
  ovalFill(ctx, W * 0.86, gy + 40, 250, 96, 'rgba(196,176,144,0.5)');
  ovalFill(ctx, W * 0.5, H - 30, 470, 120, 'rgba(176,156,126,0.42)');
  // 左侧墨石群
  inkPuff(ctx, 34, gy + 34, 74, 40, 'rgba(92,80,64,0.62)');
  inkPuff(ctx, 88, gy + 70, 52, 30, 'rgba(86,74,60,0.5)');
  ovalFill(ctx, 26, gy + 20, 46, 18, 'rgba(64,54,42,0.5)');
  // 右侧墨石群（更大更深）
  inkPuff(ctx, W - 36, gy + 30, 84, 46, 'rgba(80,68,54,0.66)');
  inkPuff(ctx, W - 104, gy + 74, 56, 32, 'rgba(84,72,58,0.52)');
  ovalFill(ctx, W - 30, gy + 12, 52, 20, 'rgba(58,48,38,0.55)');
  // 底部左侧深墨团（大墨石/树丛）
  inkPuff(ctx, 26, H + 6, 150, 86, 'rgba(44,38,31,0.88)');
  inkPuff(ctx, 118, H + 34, 92, 52, 'rgba(48,42,34,0.78)');
  ovalFill(ctx, 64, H - 58, 32, 14, 'rgba(44,38,31,0.6)');
  // 底部右侧深墨团（更大，往右上翘起）
  inkPuff(ctx, W - 18, H - 4, 172, 100, 'rgba(42,36,29,0.9)');
  inkPuff(ctx, W - 118, H - 36, 106, 56, 'rgba(46,40,32,0.76)');
  inkPuff(ctx, W - 18, H - 128, 74, 46, 'rgba(46,40,32,0.62)');
  // 底部中段墨色坡线
  ctx.strokeStyle = 'rgba(70,58,44,0.55)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(W * 0.2, H - 52); ctx.quadraticCurveTo(W * 0.34, H - 86, W * 0.5, H - 58);
  ctx.quadraticCurveTo(W * 0.62, H - 36, W * 0.72, H - 62);
  ctx.stroke();
  // 坡上的草石小笔触（固定位置，不随机）
  ctx.strokeStyle = 'rgba(74,62,46,0.5)';
  ctx.lineWidth = 5;
  var dabs = [[70, gy + 96], [128, gy + 112], [176, gy + 98], [560, gy + 102], [610, gy + 114], [664, gy + 90], [250, H - 32], [520, H - 40]];
  for (var di = 0; di < dabs.length; di++) {
    var dxp = dabs[di][0], dyp = dabs[di][1];
    ctx.beginPath();
    ctx.moveTo(dxp - 12, dyp); ctx.quadraticCurveTo(dxp, dyp - 8, dxp + 12, dyp - 2);
    ctx.stroke();
  }

  // 8. 宣纸纹理：极淡的横向纸纹线
  ctx.strokeStyle = 'rgba(120,100,72,0.05)';
  ctx.lineWidth = 1;
  var y;
  for (y = 36; y < H; y += 40) seg(ctx, 0, y, W, y);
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

// 砖红漆木牌匾（原版「开始游戏」按钮，v0.8 按原图重画）：
// 最外深褐粗边 → 砖红木框（上浅下深）→ 内凹深红面板 + 细边高光 → 四角回纹 → 两道斜向高光带。
// 只画牌匾本身；文字与闪电由 home() 叠加，方便按 G.start 的偏移精确定位。
Draw.prototype.plaque = function (ctx, x, y, w, h) {
  var rad = h * 0.085, i, bw = Math.max(4, h * 0.045), ins = Math.max(11, h * 0.115);
  var x1 = x + w, y1 = y + h;
  ctx.save();
  ctx.lineJoin = 'round';
  // 底部厚度投影
  rr(ctx, x + bw, y + h * 0.075, w, h, rad);
  ctx.fillStyle = 'rgba(34,20,12,0.55)';
  ctx.fill();
  // 最外深色粗边
  rr(ctx, x, y, w, h, rad);
  ctx.fillStyle = '#2a1810';
  ctx.fill();
  // 砖红木框：上浅下深
  var fg = ctx.createLinearGradient(0, y, 0, y1);
  fg.addColorStop(0, '#b8543a');
  fg.addColorStop(0.5, '#a6482e');
  fg.addColorStop(1, '#8e3a24');
  rr(ctx, x + bw, y + bw, w - bw * 2, h - bw * 2, rad * 0.7);
  ctx.fillStyle = fg;
  ctx.fill();
  // 内凹面板
  var ig = ctx.createLinearGradient(0, y + ins, 0, y1 - ins);
  ig.addColorStop(0, '#9a422a');
  ig.addColorStop(0.6, '#8a3a24');
  ig.addColorStop(1, '#7a301d');
  rr(ctx, x + ins, y + ins, w - ins * 2, h - ins * 2, rad * 0.5);
  ctx.fillStyle = ig;
  ctx.fill();
  ctx.strokeStyle = '#44200f';
  ctx.lineWidth = Math.max(2, h * 0.022);
  ctx.stroke();
  // 内框细高光线
  rr(ctx, x + ins + 5, y + ins + 5, w - ins * 2 - 10, h - ins * 2 - 10, rad * 0.4);
  ctx.strokeStyle = 'rgba(236,186,140,0.34)';
  ctx.lineWidth = Math.max(1.2, h * 0.012);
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

  // ---- 顶栏：齿轮（设置）+ 体力条（大闪电 / 当前/上限 / 绿色加号） ----
  var hd = G.header;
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
    var B = hd.bar;
    // 条身：深褐渐变胶囊 + 粗深描边 + 顶部暖色高光带
    rr(ctx, B.x + barOff, B.y, B.w, B.h, B.h * 0.46);
    var bg = ctx.createLinearGradient(0, B.y, 0, B.y + B.h);
    bg.addColorStop(0, '#6b5539');
    bg.addColorStop(0.45, '#4a3723');
    bg.addColorStop(1, '#322416');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#1c140d';
    ctx.lineWidth = Math.max(3, 5.5 * SC);
    ctx.lineJoin = 'round';
    ctx.stroke();
    rr(ctx, B.x + barOff + B.h * 0.22, B.y + B.h * 0.11, B.w - B.h * 0.5, B.h * 0.24, B.h * 0.12);
    ctx.fillStyle = 'rgba(255,222,170,0.10)';
    ctx.fill();
    // 大闪电（压在条左端，上下略探出条身）
    bolt(ctx, hd.bolt.cx + barOff, hd.bolt.cy, hd.bolt.w, hd.bolt.h);
    // 数字：当前体力（亮黄）+ 上限（白），粗黑描边
    var sta = game.staminaInfo();
    var ns = B.h * 0.48, split = B.x + barOff + B.w * 0.56, cy = B.y + B.h * 0.52;
    this.line(ctx, String(sta.cur), split, cy, ns, '#ffe166', 'right', '#1e150d', 'ui', 0.20);
    this.line(ctx, '/' + sta.max, split + 3 * SC, cy, ns, '#fdf9ef', 'left', '#1e150d', 'ui', 0.20);
    // 绿色圆形加号（点它花刀币买体力，沿用原有无广告本地经济）
    var P = hd.plus, pcx = P.cx + barOff;
    circle(ctx, pcx, P.cy, P.r);
    var pg = ctx.createLinearGradient(0, P.cy - P.r, 0, P.cy + P.r);
    pg.addColorStop(0, '#a6e26c');
    pg.addColorStop(0.55, '#77c84a');
    pg.addColorStop(1, '#4f9e2c');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#16250c';
    ctx.lineWidth = Math.max(3, 5 * SC);
    ctx.stroke();
    ctx.strokeStyle = '#1c300f';
    ctx.lineWidth = Math.max(2.5, P.r * 0.34);
    ctx.lineCap = 'round';
    seg(ctx, pcx - P.r * 0.46, P.cy, pcx + P.r * 0.46, P.cy);
    seg(ctx, pcx, P.cy - P.r * 0.46, pcx, P.cy + P.r * 0.46);
    ovalFill(ctx, pcx - P.r * 0.26, P.cy - P.r * 0.5, P.r * 0.3, P.r * 0.11, 'rgba(255,255,255,0.4)');
  }.bind(this));
  ui.push({ x: hd.plus.hit.x, y: hd.plus.hit.y, w: hd.plus.hit.w, h: hd.plus.hit.h, id: 'buyStamina' });

  // ---- 标题区：题字（红）→ 段位（金）→ 五格星槽 ----
  var T = G.title, floatY = Math.sin(t * 1.5) * 2.5 * SC;
  var titleP = easeOutCubic(seg01(t, 0, 0.45));
  withAlpha(ctx, fadeIn(seg01(t, 0, 0.45)), function () {
    this.brushTitle(ctx, '赵云与阿斗', W / 2, T.y + floatY + (1 - titleP) * 18 * SC, T.brushSize, '#bc3429');
  }.bind(this));
  var rank = game.rank();
  withAlpha(ctx, fadeIn(seg01(t, 0.12, 0.5)), function () {
    this.line(ctx, rank.name, W / 2, T.rankY + floatY * 0.4, T.rankSize, '#f6c640', 'center', '#3a2a12', 'kai', 0.2);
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
      this.line(ctx, '开始游戏', sx + S.textDX, sy + startOffY - 2 * SC, S.textSize, '#fffaf0', 'center', '#231811', 'ui', 0.18);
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
    this.line(ctx, '武器背包', BG.cx, BG.textY, BG.textSize, '#ffd24a', 'center', '#33230f', 'ui', 0.22);
  }.bind(this));
  ui.push({ x: RK.hit.x, y: RK.hit.y, w: RK.hit.w, h: RK.hit.h, id: 'rank' });
  ui.push({ x: BG.hit.x, y: BG.hit.y, w: BG.hit.w, h: BG.hit.h, id: 'weapons' });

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
// 齿轮（设置）：灰蓝实心八齿 + 粗深描边 + 中心圆孔透出纸色（原图左上角样式）。
// v0.8 起参数是 { cx, cy, r }，判定区由 home() 自己按 hit 矩形推入。
Draw.prototype.gear = function (ctx, g) {
  var cx = g.cx, cy = g.cy, R = g.r, i, tw = R * 0.52, th = R * 0.44, lw = Math.max(3, R * 0.15);
  ctx.save();
  ctx.translate(cx, cy);
  // 八个圆角齿：先画全部齿（带描边），再用齿轮圆盘盖住齿根
  for (i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI / 4 + Math.PI / 8);
    rr(ctx, -tw / 2, -R, tw, th + R * 0.35, tw * 0.34);
    ctx.fillStyle = '#7f9299';
    ctx.fill();
    ctx.strokeStyle = '#1f1a16';
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
  // 齿轮盘：上浅下深的灰蓝
  circle(ctx, 0, 0, R * 0.83);
  var gr = ctx.createLinearGradient(0, -R * 0.83, 0, R * 0.83);
  gr.addColorStop(0, '#a9bcc0');
  gr.addColorStop(0.5, '#8ea2a8');
  gr.addColorStop(1, '#73878e');
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = '#1f1a16';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 内圈压线
  circle(ctx, 0, 0, R * 0.56);
  ctx.strokeStyle = 'rgba(31,26,22,0.35)';
  ctx.lineWidth = Math.max(1.5, R * 0.055);
  ctx.stroke();
  // 中心孔：透出纸色 + 深色孔沿
  circle(ctx, 0, 0, R * 0.30);
  ctx.fillStyle = '#e6d8bd';
  ctx.fill();
  ctx.strokeStyle = '#1f1a16';
  ctx.lineWidth = Math.max(2.5, R * 0.12);
  ctx.stroke();
  ctx.restore();
};
Draw.prototype.woodTag = function (ctx, r, label, buttons, id) {
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = '#c9a878';
  ctx.fill();
  ctx.strokeStyle = WOOD2;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  rr(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 4);
  ctx.strokeStyle = 'rgba(90,64,40,0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, 24, '#3a2a18');
  if (buttons) buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};
Draw.prototype.verticalText = function (ctx, text, x, y, size, color) {
  var i;
  for (i = 0; i < text.length; i++) this.line(ctx, text.charAt(i), x, y + i * (size + 6), size, color);
};
Draw.prototype.avatar = function (ctx, x, y, s, id, buttons) {
  rr(ctx, x, y, s, s, 10);
  ctx.fillStyle = '#d8c9ac';
  ctx.fill();
  ctx.strokeStyle = '#4a3c2c';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  rr(ctx, x + 3, y + 3, s - 6, s - 6, 8);
  ctx.clip();
  // 简单的士兵剪影：戴盔、披甲
  ctx.fillStyle = '#8a7a62';
  ctx.fillRect(x + 3, y + 3, s - 6, s - 6);
  ctx.fillStyle = '#66a3c4';
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s * 0.42, s * 0.2, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = '#e8dcc2';
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s * 0.44, s * 0.14, Math.PI, TWO_PI);
  ctx.fill();
  ctx.fillStyle = '#3f6f8f';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.22, y + s);
  ctx.lineTo(x + s * 0.32, y + s * 0.66);
  ctx.lineTo(x + s * 0.68, y + s * 0.66);
  ctx.lineTo(x + s * 0.78, y + s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (buttons) buttons.push({ x: x, y: y, w: s, h: s, id: 'avatar' });
};
// 排行榜入口（左下）：灰蓝小屋 + 阶梯瓦屋顶 + 门楣白底「排行榜」匾 + 三根彩色柱状图。
// 原图小屋下方没有文字标签，匾本身就是文字（2026-12-17 对照原图确认）。s = 小屋宽度，高约 1.12s。
Draw.prototype.shrineIcon = function (ctx, cx, cy, s) {
  var x = cx - s * 0.5, y = cy - s * 0.56, lw = Math.max(2.5, s * 0.058), i;
  ctx.save();
  ctx.lineJoin = 'round';
  // 屋身（灰蓝，上浅下深）
  rr(ctx, x + s * 0.06, y + s * 0.34, s * 0.88, s * 0.64, s * 0.05);
  var bg = ctx.createLinearGradient(0, y + s * 0.34, 0, y + s * 0.98);
  bg.addColorStop(0, '#b3c5cb');
  bg.addColorStop(1, '#8ba1ab');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 屋顶：梯形瓦面 + 顶端横脊
  ctx.beginPath();
  ctx.moveTo(x + s * 0.02, y + s * 0.36);
  ctx.lineTo(x + s * 0.14, y + s * 0.10);
  ctx.lineTo(x + s * 0.86, y + s * 0.10);
  ctx.lineTo(x + s * 0.98, y + s * 0.36);
  ctx.closePath();
  ctx.fillStyle = '#9fadb1';
  ctx.fill();
  ctx.stroke();
  // 瓦垄竖线
  ctx.strokeStyle = 'rgba(28,23,19,0.55)';
  ctx.lineWidth = Math.max(1.2, s * 0.028);
  for (i = 1; i <= 4; i++) seg(ctx, x + s * (0.14 + i * 0.144), y + s * 0.12, x + s * (0.10 + i * 0.16), y + s * 0.33);
  // 屋脊小柱
  rr(ctx, x + s * 0.12, y + s * 0.02, s * 0.10, s * 0.10, s * 0.03);
  ctx.fillStyle = '#8d9ba0'; ctx.fill(); ctx.stroke();
  rr(ctx, x + s * 0.78, y + s * 0.02, s * 0.10, s * 0.10, s * 0.03);
  ctx.fillStyle = '#8d9ba0'; ctx.fill(); ctx.stroke();
  // 白底匾额「排行榜」
  rr(ctx, x + s * 0.15, y + s * 0.38, s * 0.70, s * 0.25, s * 0.035);
  ctx.fillStyle = '#f6efdf';
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = Math.max(2, s * 0.042);
  ctx.stroke();
  this.line(ctx, '排行榜', cx, y + s * 0.505, Math.round(s * 0.185), '#241d18', 'center', null, 'ui');
  // 三根柱子：左黄（中） / 中橙（最高） / 右淡黄（最矮），圆角粗描边
  rr(ctx, x + s * 0.20, y + s * 0.70, s * 0.19, s * 0.24, s * 0.035);
  ctx.fillStyle = '#f3c243';
  ctx.fill(); ctx.strokeStyle = '#1c1713'; ctx.lineWidth = Math.max(2, s * 0.040); ctx.stroke();
  rr(ctx, x + s * 0.405, y + s * 0.66, s * 0.19, s * 0.28, s * 0.035);
  ctx.fillStyle = '#ef9a5c';
  ctx.fill(); ctx.stroke();
  rr(ctx, x + s * 0.61, y + s * 0.73, s * 0.19, s * 0.21, s * 0.035);
  ctx.fillStyle = '#f8de78';
  ctx.fill(); ctx.stroke();
  ctx.restore();
};
// 武器背包入口（右下）：橙黄皮革双肩包，顶左插白色卷轴、顶右露蓝柄短刀，
// 翻盖带扣 + 前袋系绳，全部粗深描边。s = 背包宽度。标签「武器背包」由 home() 另画。
Draw.prototype.bagIcon = function (ctx, cx, cy, s) {
  var lw = Math.max(2.5, s * 0.052), x = cx - s * 0.5, y = cy - s * 0.5;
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
  ctx.strokeStyle = '#1c1713';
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
  ctx.fillStyle = '#a9c1cf';
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 护手
  rr(ctx, -s * 0.11, s * 0.04, s * 0.22, s * 0.055, s * 0.02);
  ctx.fillStyle = '#c99a48';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // 右侧肩带环
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.30, cy + s * 0.10);
  ctx.quadraticCurveTo(cx + s * 0.52, cy + s * 0.14, cx + s * 0.46, cy + s * 0.38);
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = s * 0.10;
  ctx.stroke();
  ctx.strokeStyle = '#c27a24';
  ctx.lineWidth = s * 0.055;
  ctx.stroke();
  // 包体：上浅下深的橙黄皮革
  rr(ctx, x + s * 0.06, y + s * 0.20, s * 0.88, s * 0.72, s * 0.24);
  var bg = ctx.createLinearGradient(0, y + s * 0.20, 0, y + s * 0.92);
  bg.addColorStop(0, '#f2ac42');
  bg.addColorStop(0.55, '#df8f2c');
  bg.addColorStop(1, '#bf7120');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 顶提手
  ctx.beginPath();
  ctx.arc(cx, y + s * 0.20, s * 0.15, Math.PI, TWO_PI);
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = s * 0.10;
  ctx.stroke();
  ctx.strokeStyle = '#d98a2a';
  ctx.lineWidth = s * 0.05;
  ctx.stroke();
  // 翻盖：更亮的黄，半圆形，带扣
  rr(ctx, x + s * 0.13, y + s * 0.24, s * 0.74, s * 0.34, s * 0.14);
  var fg = ctx.createLinearGradient(0, y + s * 0.24, 0, y + s * 0.58);
  fg.addColorStop(0, '#f8c264');
  fg.addColorStop(1, '#eda23c');
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 翻盖下沿浅色镶边
  ctx.beginPath();
  ctx.moveTo(x + s * 0.18, y + s * 0.54);
  ctx.quadraticCurveTo(cx, y + s * 0.66, x + s * 0.82, y + s * 0.54);
  ctx.strokeStyle = 'rgba(255,244,220,0.75)';
  ctx.lineWidth = Math.max(2, s * 0.04);
  ctx.stroke();
  // 前袋
  rr(ctx, x + s * 0.22, y + s * 0.58, s * 0.56, s * 0.26, s * 0.09);
  ctx.fillStyle = '#e8983a';
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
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
  var rots = [-0.055, 0.045, -0.03, 0.05, -0.045, 0.035];
  var dys = [0.02, -0.02, 0.025, -0.015, 0.02];
  var sw = size >= 80 ? 0.035 : 0.10;
  ctx.save();
  for (i = 0; i < text.length; i++) {
    ctx.save();
    ctx.translate(start + i * step, y + dys[i % dys.length] * size);
    ctx.rotate(rots[i % rots.length]);
    this.t(ctx, text.charAt(i), 0, 0, size, color, '#6e1a13', 'kai', sw);
    ctx.restore();
  }
  ctx.restore();
};
// 灌木丛：一团团灰绿色圆叶球，叠出云朵般的轮廓；只描外缘弧线 + 内部几笔叶脉墨线。
// blobs = [cx, cy, rx, ry]（相对棋盘质心），按传入顺序画（后面的盖前面的）。
function bushCluster(ctx, blobs, fill, line, dark, s) {
  var i, b, j, r;
  // 先铺色
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    ovalFill(ctx, b[0], b[1], b[2], b[3], fill);
  }
  // 再描轮廓：每个球只描上半圈弧线，避免内部出现一整圈硬边
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(2, 3.6 * s);
  ctx.lineCap = 'round';
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    ctx.beginPath();
    ctx.ellipse ? ctx.ellipse(b[0], b[1], b[2], b[3], 0, Math.PI * 1.05, Math.PI * 1.95) : ctx.arc(b[0], b[1], b[2], Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
  }
  // 叶簇墨点（短弧线，固定相对位置）
  ctx.strokeStyle = dark;
  ctx.lineWidth = Math.max(1.5, 2.4 * s);
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    for (j = 0; j < 3; j++) {
      r = b[2] * 0.34;
      ctx.beginPath();
      ctx.arc(b[0] - b[2] * 0.25 + j * b[2] * 0.30, b[1] + b[3] * 0.08 * j, Math.max(2, r), Math.PI * 1.1, Math.PI * 1.75);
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
  var lw = Math.max(2.5, s * 0.030);
  var DARK = '#1c1713';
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
  ovalFill(ctx, -s * 0.06, s * 0.12, s * 0.34, s * 0.20, '#7ea3bd');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(-s * 0.06, s * 0.12, s * 0.34, s * 0.20, 0, 0, TWO_PI) : ctx.arc(-s * 0.06, s * 0.12, s * 0.30, 0, TWO_PI);
  ctx.stroke();
  // 鞍垫（浅蓝灰布）
  ovalFill(ctx, -s * 0.08, s * 0.03, s * 0.25, s * 0.10, '#a9c0cf');
  // ---- 驴头（大、圆、面向右）----
  ovalFill(ctx, s * 0.36, s * 0.02, s * 0.22, s * 0.20, '#7ea3bd');
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.36, s * 0.02, s * 0.22, s * 0.20, 0, 0, TWO_PI) : ctx.arc(s * 0.36, s * 0.02, s * 0.20, 0, TWO_PI);
  ctx.stroke();
  // 驴嘴（浅色）
  ovalFill(ctx, s * 0.42, s * 0.15, s * 0.155, s * 0.105, '#c2d5e1');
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
  ctx.fillStyle = '#7ea3bd';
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
  ovalFill(ctx, s * 0.205 + ear * 0.6, -s * 0.30, s * 0.022, s * 0.085, '#b6cddb');
  ovalFill(ctx, s * 0.415 + ear * 0.6, -s * 0.33, s * 0.022, s * 0.085, '#b6cddb');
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
  ovalFill(ctx, -s * 0.26, 0, s * 0.16, s * 0.17, '#e9b63e');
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
  ctx.fillStyle = '#8aa2ad';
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

  // 1. 棋盘脚下的大地暖色晕染 + 投影
  ovalFill(ctx, 6, 66, 300, 132, 'rgba(226,211,182,0.50)');
  ovalFill(ctx, -38, 116, 214, 26, 'rgba(92,78,60,0.30)');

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
      // 格内下沿一点暗影，显得有厚度
      ctx.beginPath();
      ctx.moveTo(c3[0], c3[1]); ctx.lineTo(c2[0], c2[1]);
      ctx.strokeStyle = 'rgba(150,128,96,0.35)';
      ctx.lineWidth = 5;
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

  // 6. 赭色「赵云」（压在棋盘前缘，略送到前格上）
  var ZY = BC.zhaoyun;
  this.line(ctx, '赵', ZY.dx - ZY.gap / 2, ZY.dy, ZY.size, '#b17f2c', 'center', '#8a5f20', 'kai', 0.05);
  this.line(ctx, '云', ZY.dx + ZY.gap / 2, ZY.dy, ZY.size, '#b17f2c', 'center', '#8a5f20', 'kai', 0.05);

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

  // 8. 大黑「斗」：手绘四笔（两点 + 横 + 竖），按原图墨迹落笔（x256..341 / y354..482 px）。
  //    字体渲染的「斗」横画太宽、字形太矮，和原图又高又窄的毛笔字对不上，所以直接画笔画。
  var DO = BC.dou;
  ctx.save();
  ctx.translate(DO.dx, DO.dy);
  ctx.rotate(-0.025 + sway * 0.25);
  ctx.strokeStyle = '#1b1613';
  ctx.lineCap = 'round';
  // 上点（斜下重按）
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.moveTo(-31, -53); ctx.quadraticCurveTo(-24, -46, -14, -35);
  ctx.stroke();
  // 下点（贴近横画左端，略平）
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(-45, -28); ctx.quadraticCurveTo(-38, -26, -30, -30);
  ctx.stroke();
  // 横：左低右高，左端重、右端收
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(-50, -10);
  ctx.quadraticCurveTo(-6, -22, 45, -34);
  ctx.stroke();
  ovalFill(ctx, -48, -10, 10, 9, '#1b1613');
  // 竖：从华盖下一直贯到草席前（略弯）
  ctx.lineWidth = 17;
  ctx.beginPath();
  ctx.moveTo(-7, -79);
  ctx.quadraticCurveTo(-3, 2, 0, 76);
  ctx.stroke();
  // 竖画收笔的圆头重按
  ovalFill(ctx, 0, 76, 10, 10, '#1b1613');
  ctx.restore();

  // 9. 斜插长枪：白杆 + 菱形银枪头 + 红缨（从草席前一直插到棋盘下方）
  var SP = BC.spear;
  var dxs = SP.tx - SP.bx, dys = SP.ty - SP.by, len = Math.sqrt(dxs * dxs + dys * dys);
  var ux = dxs / len, uy = dys / len, nx = -uy, ny = ux;
  // 枪杆：深描边 + 白芯
  ctx.strokeStyle = '#1c1611';
  ctx.lineWidth = 13;
  seg(ctx, SP.bx, SP.by, SP.tx - ux * SP.blade * 0.4, SP.ty - uy * SP.blade * 0.4);
  ctx.strokeStyle = '#f4f0e4';
  ctx.lineWidth = 6.5;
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
  // 顶部
  this.pauseIcon(ctx, L.pause, ui);
  this.pill(ctx, L.bread.x, L.bread.y, L.bread.w, L.bread.h);
  bread(ctx, L.bread.x + 34, L.bread.y + L.bread.h / 2, 15);
  this.dyn(ctx, String(B0.gold), L.bread.x + 62, L.bread.y + L.bread.h / 2, 26, '#f6ead2', 'left');
  this.line(ctx, bt.map.name, W / 2, L.mapNameY, 40, RED, 'center');
  this.line(ctx, '第' + Math.max(1, B0.wave) + '波', W / 2, L.waveY, 27, INK, 'center');
  this.cheep(ctx, W - 92, L.mapNameY - 8, 30);
  this.staff(ctx, W - 44, L.mapNameY + 30, 30);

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
  circle(ctx, p.x, p.y, p.r);
  ctx.fillStyle = 'rgba(58,50,40,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,226,196,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(p.x - 8, p.y - 10, 6, 20);
  ctx.fillRect(p.x + 2, p.y - 10, 6, 20);
  buttons.push({ x: p.x - p.r - 8, y: p.y - p.r - 8, w: p.r * 2 + 16, h: p.r * 2 + 16, id: 'pause' });
};
Draw.prototype.cheep = function (ctx, x, y, s) {
  ovalFill(ctx, x, y, s * 0.7, s * 0.42, 'rgba(90,78,60,0.5)');
  circle(ctx, x - s * 0.5, y - s * 0.25, s * 0.24);
  ctx.fillStyle = 'rgba(90,78,60,0.5)';
  ctx.fill();
  circle(ctx, x - s * 0.5, y - s * 0.25, s * 0.1);
  ctx.fillStyle = 'rgba(245,236,216,0.85)';
  ctx.fill();
};
Draw.prototype.staff = function (ctx, x, y, s) {
  ctx.strokeStyle = 'rgba(90,78,60,0.5)';
  ctx.lineWidth = 3;
  seg(ctx, x - s * 0.5, y + s * 0.5, x + s * 0.4, y - s * 0.55);
  ctx.beginPath();
  ctx.arc(x + s * 0.42, y - s * 0.52, s * 0.2, 0, TWO_PI);
  ctx.fillStyle = 'rgba(150,110,80,0.5)';
  ctx.fill();
};
Draw.prototype.campBtn = function (ctx, r, buttons) {
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = '#3a332c';
  ctx.fill();
  ctx.strokeStyle = '#1f1b16';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // 木屋顶
  ctx.beginPath();
  ctx.moveTo(r.x + 5, r.y + r.h * 0.26);
  ctx.lineTo(r.x + r.w / 2, r.y + 6);
  ctx.lineTo(r.x + r.w - 5, r.y + r.h * 0.26);
  ctx.closePath();
  ctx.fillStyle = '#7a4a3a';
  ctx.fill();
  ctx.strokeStyle = '#2f2018';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '营', r.x + r.w / 2, r.y + r.h * 0.70, Math.round(r.w * 0.46), '#f2e6cc');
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
  var B = game.battle.boards[0], cost = B.summonCost(), can = B.gold >= cost && !game.battle.ended;
  rr(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.fillStyle = can ? '#9a6a44' : '#7a6a58';
  ctx.fill();
  ctx.strokeStyle = '#2f2318';
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 9);
  ctx.strokeStyle = 'rgba(255,235,210,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '征兵', r.x + r.w * 0.36, r.y + r.h * 0.52, 32, '#fff2dc');
  bread(ctx, r.x + r.w * 0.66, r.y + r.h * 0.46, 12);
  this.dyn(ctx, String(cost), r.x + r.w * 0.66 + 22, r.y + r.h * 0.50, 24, '#fff2dc', 'left');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'summon' });
};

Draw.prototype.board = function (ctx, L, game, buttons, alpha) {
  var R = L.board, bt = game.battle, map = bt.map, cols = map.cols, rows = map.rows;
  var i, c, r, cr, z, cell = R.cell, x0 = R.x, y0 = R.y, half = Math.floor(rows / 2);
  var tone = TONES[map.tone] || TONES.green;
  // 外框
  ctx.fillStyle = 'rgba(70,56,40,0.20)';
  ctx.fillRect(x0 - 6, y0 - 6, cell * cols + 12, cell * rows + 12);
  // 左右两条完整的行军道（在棋盘框外，从上贯穿到下）
  ctx.fillStyle = '#cdb99c';
  ctx.fillRect(x0 - R.lane - 4, y0, R.lane + 4, cell * rows);
  ctx.fillRect(x0 + cell * cols, y0, R.lane + 4, cell * rows);
  ctx.strokeStyle = 'rgba(80,64,46,0.35)';
  ctx.lineWidth = 1.5;
  seg(ctx, x0 - R.lane - 4, y0, x0 - R.lane - 4, y0 + cell * rows);
  seg(ctx, x0 + cell * cols + R.lane + 4, y0, x0 + cell * cols + R.lane + 4, y0 + cell * rows);
  // 行军道上的方向箭头（每隔两格一个，铺满整条道）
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
      ctx.fillStyle = '#f6efdd';
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = 'rgba(70,56,40,0.4)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    } else {
      ctx.fillStyle = r < half ? tone.enemy : tone.my;
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = tone.edge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    }
  }
  // 对手半场再压一层暗色，拉开上下两边的明暗
  ctx.fillStyle = 'rgba(40,26,22,0.13)';
  ctx.fillRect(x0, y0, cell * cols, cell * half);
  // 云梦泽这种没有荒地的地图，用一条直草带做分界
  if (map.straight) this.divider(ctx, R);
  // 外框粗线
  ctx.strokeStyle = '#33281c';
  ctx.lineWidth = 5;
  ctx.strokeRect(x0 - 2, y0 - 2, cell * cols + 4, cell * rows + 4);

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
  var x = side === 0 ? R.x - R.lane * 0.5 : R.x + R.w + R.lane * 0.5;
  var s = Math.max(6, R.cell * 0.22), color = 'rgba(170,60,50,0.75)', i, yy;
  var ks = [0.18, 0.42, 0.66, 0.90];
  for (i = 0; i < ks.length; i++) {
    yy = side === 0 ? R.y + R.h * (1 - ks[i]) : R.y + R.h * ks[i];
    ctx.beginPath();
    if (side === 0) {
      ctx.moveTo(x, yy - s);
      ctx.lineTo(x + s * 0.9, yy);
      ctx.lineTo(x - s * 0.9, yy);
    } else {
      ctx.moveTo(x, yy + s);
      ctx.lineTo(x + s * 0.9, yy);
      ctx.lineTo(x - s * 0.9, yy);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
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
  var pad = cr.w * 0.05, x = cr.x + pad, y = cr.y + pad, w = cr.w - pad * 2, h = cr.h - pad * 2;
  var pose = game.poseOf ? game.poseOf(bi, u.cell) : null, ox = 0, oy = 0;
  if (pose) { ox = pose.ux * Math.min(6, cr.w * 0.07) * Math.sin(pose.t / pose.dur * Math.PI); oy = pose.uy * Math.min(6, cr.w * 0.07) * Math.sin(pose.t / pose.dur * Math.PI); }
  rr(ctx, x + ox, y + oy, w, h, w * 0.12);
  ctx.fillStyle = '#faf6ea';
  ctx.fill();
  ctx.strokeStyle = u.kind === 'hero' ? GOLD : 'rgba(50,40,28,0.5)';
  ctx.lineWidth = u.kind === 'hero' ? 3 : 1.5;
  ctx.stroke();
  if (u.kind === 'hero') {
    // 武将是一张宽牌：名字横着写在牌上（竖着合成时竖着写）
    var hero = cfg.units.HEROES[u.hero], n = hero.name.length, k, fs;
    ctx.strokeStyle = 'rgba(217,166,60,0.5)';
    ctx.lineWidth = 1.2;
    rr(ctx, x + 4 + ox, y + 4 + oy, w - 8, h - 8, w * 0.08);
    ctx.stroke();
    if (u.dir === 1) {
      fs = Math.round(Math.min(w * 0.66, h / n * 0.72));
      for (k = 0; k < n; k++) {
        this.line(ctx, hero.name.charAt(k), x + w / 2 + ox, y + h * 0.5 - (n - 1) * fs * 0.55 + k * fs * 1.1 + oy, fs, '#2a3f8a');
      }
    } else {
      fs = Math.round(Math.min(h * 0.5, w / n * 0.66));
      for (k = 0; k < n; k++) {
        this.line(ctx, hero.name.charAt(k), x + w * (k + 0.5) / n + ox, y + h * 0.5 + oy, fs, '#2a3f8a');
      }
    }
  } else if (u.kind === 'char') {
    this.line(ctx, u.ch, x + w / 2 + ox, y + h * 0.46 + oy, Math.round(h * 0.62), INK);
  } else if (u.kind === 'troop') {
    this.line(ctx, cfg.units.TROOPS[u.type].char, x + w / 2 + ox, y + h * 0.46 + oy, Math.round(h * 0.62), INK);
  } else if (u.kind === 'farmer') {
    this.line(ctx, '农', x + w / 2 + ox, y + h * 0.46 + oy, Math.round(h * 0.55), '#6a5a3a');
  }
  // 等级小标
  if (u.kind !== 'farmer') this.dyn(ctx, String(u.level), x + w - 9 + ox, y + 11 + oy, Math.round(cr.w * 0.2), INK2, 'center');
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
    // 墨团
    ovalFill(ctx, x, y + s * 0.15, s * 0.8, s * 0.55, e.boss ? 'rgba(120,40,30,0.9)' : 'rgba(60,50,40,0.9)');
    this.line(ctx, e.boss ? '将' : (map.enemyChar || '贼'), x, y + s * 0.08, Math.round(s * 1.25), '#f6ead2');
    if (e.name) this.dyn(ctx, e.name, bi === 1 ? x - s * 0.9 : x, y - s * 0.9, Math.round(s * 0.5), '#7a2a20', bi === 1 ? 'right' : 'center');
    // 血条
    var hpw = s * 1.8, hh = Math.max(3, s * 0.14);
    rr(ctx, x - hpw / 2, y - s * 0.62, hpw, hh, hh / 2);
    ctx.fillStyle = 'rgba(40,30,25,0.6)';
    ctx.fill();
    rr(ctx, x - hpw / 2, y - s * 0.62, Math.max(1, hpw * e.hp / e.maxHp), hh, hh / 2);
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
  this.line(ctx, '斗', x, y, Math.round(s * 1.15), '#2f241a');
  // 心（红果）：两排，每排 5 颗，一共 10 颗；掉心时从下排最右边开始变暗
  var full = cfg.eco.maxHearts || 10, per = 5, i, row, col, hx, hy;
  var r = Math.max(2.4, R.cell * 0.056), gapX = R.cell * 0.115, gapY = R.cell * 0.12;
  var cx0 = x + (bi === 1 ? -0.06 : 0.07) * R.cell;
  for (i = 0; i < full; i++) {
    row = Math.floor(i / per); col = i % per;
    hx = cx0 - (per - 1) * gapX / 2 + col * gapX;
    hy = y - s * 1.02 - (1 - row) * gapY;
    if (i < B.hearts) berry(ctx, hx, hy, r);
    else {
      circle(ctx, hx, hy, r * 0.8);
      ctx.fillStyle = 'rgba(80,70,60,0.22)';
      ctx.fill();
    }
  }
};

Draw.prototype.bench = function (ctx, L, game, buttons) {
  var B = game.battle.boards[0], i, r, it, card;
  for (i = 0; i < L.hand.length; i++) {
    r = L.hand[i];
    rr(ctx, r.x, r.y, r.w, r.h, 8);
    ctx.fillStyle = '#f6efdd';
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,56,40,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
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
  var pick = game.pickCur, t, c, cr, B = game.battle.boards[0], cols = B.map.cols;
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
  // 开局两个"斗"从中间走向各自角落（纯表现）
  var p = Math.min(1, game.introT / 1400);
  var cx = W / 2, cy = L.board.y + L.board.h / 2;
  var x0 = cx, y0 = cy;
  var x1 = L.board.x - L.board.lane * 0.5, y1 = L.board.y + L.board.cell * 0.4;
  var x2 = L.board.x + L.board.w + L.board.lane * 0.5, y2 = L.board.y + L.board.h - L.board.cell * 0.4;
  this.line(ctx, '斗', x0 + (x1 - x0) * p, y0 + (y1 - y0) * p, 40, '#2f241a');
  this.line(ctx, '斗', x0 + (x2 - x0) * p, y0 + (y2 - y0) * p, 40, '#2f241a');
  if (p > 0.5 && p < 0.9) this.line(ctx, '护驾！护驾！', x0 + (x1 - x0) * p + 70, y0 + (y1 - y0) * p - 24, 20, INK2);
};

// ---------- 武器装备页 ----------
Draw.prototype.weapons = function (ctx, L, game) {
  var buttons = [], d = game.data, i, list = game.weaponList(), page = game.metaPage || 0;
  this.background(ctx, L, 'green');
  // 头部
  this.backArrow(ctx, L.page.back, buttons);
  this.line(ctx, '武器装备', W / 2, L.page.titleY, 40, '#3a2e20');
  coin(ctx, L.page.coins.x + 26, L.page.coins.y + 21, 15);
  this.dyn(ctx, String(d.coins), L.page.coins.x + 50, L.page.coins.y + 21, 24, '#3a2e20', 'left');
  // 武器格
  var per = 30, pageCount = Math.max(1, Math.ceil(list.length / per));
  if (page >= pageCount) page = pageCount - 1;
  var start = page * per, slotW = 132, slotH = 92, gapX = 8, gapY = 8;
  var gx = (W - (slotW * 5 + gapX * 4)) / 2, gy = L.safeTop + 104;
  var shown = Math.min(per, list.length - start), rows = Math.max(1, Math.ceil(shown / 5));
  for (i = 0; i < shown; i++) {
    var idx = start + i;
    var wx = gx + (i % 5) * (slotW + gapX), wy = gy + Math.floor(i / 5) * (slotH + gapY);
    this.weaponCard(ctx, { x: wx, y: wy, w: slotW, h: slotH }, list[idx], buttons, idx);
  }
  // 分页 + 一键回收（紧跟在最后一排武器下面，不按固定 6 排留空）
  var pgY = gy + rows * (slotH + gapY) + 10;
  this.btn(ctx, { x: W / 2 - 212, y: pgY, w: 56, h: 48 }, '‹', 'dark', buttons, 'pagePrev', 30);
  this.dyn(ctx, (page + 1) + '/' + pageCount, W / 2 - 52, pgY + 24, 24, '#3a2e20');
  this.btn(ctx, { x: W / 2 + 40, y: pgY, w: 56, h: 48 }, '›', 'dark', buttons, 'pageNext', 30);
  this.btn(ctx, { x: W - 196, y: pgY, w: 164, h: 48 }, '一键回收', 'gold', buttons, 'recycle', 22);
  // 我的武将
  var hy = pgY + 76;
  this.line(ctx, '我的武将', W / 2, hy + 10, 34, '#3a2e20');
  var hw = 172, hh = 72, hgx = (W - (hw * 4 + 8 * 3)) / 2, hgy = hy + 38;
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
    var hid = cfg.units.HERO_ORDER[i];
    var hxx = hgx + (i % 4) * (hw + 8), hyy = hgy + Math.floor(i / 4) * (hh + 8);
    this.heroCard(ctx, { x: hxx, y: hyy, w: hw, h: hh }, hid, game, buttons);
  }
  var footY = hgy + 4 * (hh + 8) + 24;
  if (footY < L.H - 40) this.dyn(ctx, '打对局会掉落更多武器，重复的可以一键回收', W / 2, footY, 17, 'rgba(80,68,52,0.6)');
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
Draw.prototype.weaponCard = function (ctx, r, inst, buttons, idx) {
  var q = metaCfg.QUALITIES[inst.q] || metaCfg.QUALITIES.white, def = cfg.units.WEAPONS[inst.d];
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = '#f4ecd9';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = q.color;
  ctx.stroke();
  rr(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 4);
  ctx.strokeStyle = 'rgba(60,48,34,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  var name = def ? def.name : '';
  var fs = name.length >= 5 ? 17 : name.length === 4 ? 19 : 22;
  this.line(ctx, name, r.x + r.w / 2, r.y + r.h / 2, fs, '#2f2a25');
  // 品质角标
  circle(ctx, r.x + r.w - 16, r.y + 14, 11);
  ctx.fillStyle = q.color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,32,24,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  this.dyn(ctx, q.name, r.x + r.w - 16, r.y + 14, 14, '#2f2a25');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'w:' + idx });
};
Draw.prototype.heroCard = function (ctx, r, hid, game, buttons) {
  var h = cfg.units.HEROES[hid], unlocked = !!game.data.heroUnlocked[hid];
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = unlocked ? '#f4ecd9' : '#b8b2a4';
  ctx.fill();
  ctx.strokeStyle = unlocked ? '#6a5a44' : '#7a7466';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, h.name, r.x + r.w / 2, r.y + 20, 22, unlocked ? '#2f2a25' : '#6a6458');
  var wname = unlocked ? cfg.units.WEAPONS[h.weapon].name :
    hid === 'diaochan' ? '碎片 6/9' :
    hid === 'mazhong' ? '头像解锁' : '随机武器';
  this.line(ctx, wname, r.x + r.w / 2, r.y + 46, 14, unlocked ? INK2 : '#6a6458');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'hero:' + hid });
};
Draw.prototype.newWeapons = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 66, y: L.H * 0.18, w: 618, h: 700 }, ids = game.data.newWeapons.slice(0, 12), i;
  this.woodPanel(ctx, r, '新武器');
  for (i = 0; i < ids.length; i++) {
    var inst = game.data.weapons[ids[i]], def = inst ? cfg.units.WEAPONS[inst.d] : null;
    if (!def) continue;
    var q = metaCfg.QUALITIES[inst.q] || metaCfg.QUALITIES.white;
    var x = r.x + 40 + (i % 4) * 138, y = r.y + 80 + Math.floor(i / 4) * 128;
    rr(ctx, x, y, 126, 112, 6);
    ctx.fillStyle = '#f4ecd9';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = q.color;
    ctx.stroke();
    this.line(ctx, def.name, x + 63, y + 40, def.name.length >= 5 ? 17 : 21, '#2f2a25');
    this.line(ctx, '攻击 ' + (def.atk + Math.max(0, metaCfg.QUALITY_ORDER.indexOf(inst.q))), x + 63, y + 76, 15, INK2);
    circle(ctx, x + 108, y + 18, 11);
    ctx.fillStyle = q.color;
    ctx.fill();
    this.dyn(ctx, q.name, x + 108, y + 18, 14, '#2f2a25');
  }
  if (!ids.length) this.line(ctx, '没有新武器', W / 2, r.y + 120, 24, INK2);
  this.btn(ctx, { x: W / 2 - 150, y: r.y + r.h - 100, w: 300, h: 66 }, '收下', 'gold', buttons, 'acceptNewWeapons');
};

Draw.prototype.weaponDetail = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var idx = game.metaSel || 0, list = game.weaponList(), inst = list[idx], def = inst ? cfg.units.WEAPONS[inst.d] : null;
  if (!def) { game.overlay = null; return; }
  var r = { x: 80, y: L.H * 0.2, w: 590, h: 620 }, q = metaCfg.QUALITIES[inst.q];
  this.woodPanel(ctx, r, null);
  this.line(ctx, def.name, W / 2, r.y + 60, 40, '#8a3a28');
  this.para(ctx, def.desc, r.x + 40, r.y + 100, r.w - 80, 22, INK, 32);
  this.line(ctx, '品质：', r.x + 46, r.y + 300, 22, INK2);
  var i, segW = 54, sx = r.x + 130;
  for (i = 0; i < 5; i++) {
    ctx.fillStyle = metaCfg.QUALITY_ORDER[i] ? metaCfg.QUALITIES[metaCfg.QUALITY_ORDER[i]].color : '#ccc';
    ctx.fillRect(sx + i * segW, r.y + 288, segW, 22);
    ctx.strokeStyle = 'rgba(60,48,34,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + i * segW, r.y + 288, segW, 22);
  }
  ctx.fillStyle = '#2f2a25';
  ctx.beginPath();
  var qx = sx + metaCfg.QUALITY_ORDER.indexOf(inst.q) * segW + segW;
  ctx.moveTo(qx, r.y + 286);
  ctx.lineTo(qx - 8, r.y + 318);
  ctx.lineTo(qx + 8, r.y + 318);
  ctx.closePath();
  ctx.fill();
  this.line(ctx, '攻击力：' + (def.atk + Math.max(0, metaCfg.QUALITY_ORDER.indexOf(inst.q))), W / 2, r.y + 360, 26, INK);
  var owner = '';
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) if (cfg.units.HEROES[cfg.units.HERO_ORDER[i]].weapon === inst.d) { owner = cfg.units.HEROES[cfg.units.HERO_ORDER[i]].name; break; }
  this.line(ctx, '专属：' + owner, W / 2, r.y + 404, 22, INK2);
  if (game.weaponEquippedTo(inst.id)) this.line(ctx, '已装备', W / 2, r.y + 444, 20, GREEN);
  this.btn(ctx, { x: W / 2 - 190, y: r.y + 480, w: 380, h: 72 }, '装备', 'wood', buttons, 'equip');
  this.btn(ctx, { x: W / 2 - 90, y: r.y + 560, w: 180, h: 44 }, '关闭', 'plain', buttons, 'closeDetail', 20);
};

// ---------- 排行榜 ----------
Draw.prototype.heroDetail = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var hid = game.metaHero || cfg.units.HERO_ORDER[0], h = cfg.units.HEROES[hid];
  var w = cfg.units.WEAPONS[h.weapon], unlocked = !!game.data.heroUnlocked[hid];
  var r = { x: 80, y: L.H * 0.2, w: 590, h: 620 };
  this.woodPanel(ctx, r, null);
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

Draw.prototype.rank = function (ctx, L, game) {
  var buttons = [], d = game.data, tab = game.rankTab || 'total', rows, i;
  this.background(ctx, L, 'paper');
  // 木质牌坊
  var r = { x: 56, y: L.safeTop + 40, w: 638, h: L.H - L.safeTop - 120 };
  this.woodPanel(ctx, r, null);
  this.line(ctx, '排行榜', W / 2, r.y + 52, 40, '#3a2a18');
  // 标签
  this.tab(ctx, { x: r.x + 40, y: r.y + 86, w: 160, h: 50 }, '省榜', tab === 'province', buttons, 'tab:province');
  this.tab(ctx, { x: W / 2 - 80, y: r.y + 86, w: 160, h: 50 }, '总榜', tab === 'total', buttons, 'tab:total');
  this.tab(ctx, { x: r.x + r.w - 200, y: r.y + 86, w: 160, h: 50 }, '俸禄', tab === 'salary', buttons, 'tab:salary');
  if (tab === 'salary') {
    this.salaryView(ctx, L, game, r, buttons);
  } else {
    rows = game.leaderRows(tab);
    var ry = r.y + 160, rh = 62;
    for (i = 0; i < rows.length && i < 6; i++) {
      this.rankRow(ctx, { x: r.x + 28, y: ry + i * (rh + 8), w: r.w - 56, h: rh }, rows[i], i + 1, buttons);
    }
    // 我的名次
    var me = game.myRankRow(tab);
    if (me) this.rankRow(ctx, { x: r.x + 28, y: r.y + r.h - 92, w: r.w - 56, h: 62 }, me, me.place, buttons, true);
    this.dyn(ctx, '离线模拟榜单 · 仅作展示', W / 2, r.y + r.h - 26, 16, 'rgba(80,68,52,0.55)');
  }
  this.backArrow(ctx, L.page.back, buttons);
  this.toastAndBanner(ctx, L, game);
  return buttons;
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
  rr(ctx, r.x + 40, r.y + 160, r.w - 80, 330, 8);
  ctx.fillStyle = '#faf4e4';
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,48,34,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, '昨日级别：' + rank.name, r.x + 80, r.y + 210, 26, INK, 'left');
  star(ctx, W / 2 - 56, r.y + 270, 18, GOLD);
  this.dyn(ctx, String(game.data.stars), W / 2 - 28, r.y + 270, 28, '#b8862a', 'left');
  this.line(ctx, '赏', W / 2, r.y + 322, 40, '#b8862a');
  coin(ctx, W / 2 - 40, r.y + 380, 20);
  this.dyn(ctx, String(info.coins), W / 2 - 8, r.y + 380, 32, '#3a2a18', 'left');
  this.btn(ctx, { x: W / 2 + 80, y: r.y + 350, w: 160, h: 60 }, info.available ? '领取' : '已领', info.available ? 'gold' : 'plain', buttons, 'claimSalary');
  this.line(ctx, '每天一次，按当前段位发放', W / 2, r.y + 520, 18, INK3);
};

// ---------- 设置 ----------
Draw.prototype.settings = function (ctx, L, game) {
  var buttons = [], d = game.data, s = d.settings;
  this.background(ctx, L, 'paper');
  var r = { x: 70, y: L.safeTop + 90, w: 610, h: 760 };
  this.woodPanel(ctx, r, '设置');
  this.checkRow(ctx, r.x + 60, r.y + 80, '显示伤害数字', s.damage, buttons, 'toggleDamage');
  this.checkRow(ctx, r.x + 60, r.y + 150, '流畅模式', s.smooth, buttons, 'toggleSmooth');
  this.sliderRow(ctx, r.x + 60, r.y + 240, '音乐', s.music, buttons, 'musicMinus', 'musicPlus');
  this.sliderRow(ctx, r.x + 60, r.y + 330, '音效', s.sound, buttons, 'soundMinus', 'soundPlus');
  this.line(ctx, 'uid: ' + d.uid, r.x + 60, r.y + 430, 22, INK2, 'left');
  this.btn(ctx, { x: r.x + r.w - 180, y: r.y + 404, w: 120, h: 52 }, '复制', 'plain', buttons, 'copyUid', 20);
  this.btn(ctx, { x: W / 2 - 170, y: r.y + 500, w: 340, h: 66 }, '清除本地存档', 'plain', buttons, 'resetAsk');
  if (game.resetAsk) {
    this.dim(ctx, L);
    var rr2 = { x: 110, y: L.H * 0.36, w: 530, h: 300 };
    this.woodPanel(ctx, rr2, '确认清除');
    this.line(ctx, '所有刀币、武将、武器都会消失', W / 2, rr2.y + 90, 22, INK);
    this.btn(ctx, { x: W / 2 - 220, y: rr2.y + 170, w: 200, h: 66 }, '取消', 'plain', buttons, 'resetNo');
    this.btn(ctx, { x: W / 2 + 20, y: rr2.y + 170, w: 200, h: 66 }, '确认清除', 'wood', buttons, 'resetYes');
  }
  this.backArrow(ctx, L.page.back, buttons);
  this.toastAndBanner(ctx, L, game);
  return buttons;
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

// ---------- 公告 ----------
Draw.prototype.notice = function (ctx, L, game) {
  var buttons = [];
  this.background(ctx, L, 'paper');
  var r = { x: 56, y: L.safeTop + 70, w: 638, h: L.H - L.safeTop - 190 };
  this.woodPanel(ctx, r, '公告');
  var text = '1. 桃园结义全面升级，分享到群更容易拉到好友。\n' +
    '2. 隐藏武将孙尚香、甄宓、貂蝉已上线，玩家大帝段后通过击杀对应 boss 解锁。\n' +
    '3. 请勿频繁切换账号或设备，以免出现存档异常或丢失。\n' +
    '4. 打击外挂作弊力度加强，作弊账号将定期清空游戏数据并永久进入黑名单。\n\n' +
    '—— 本地复刻说明 ——\n' +
    '本版本是单机复刻原型：排行榜是固定的模拟榜单，只用来还原界面；没有服务器，也不会收集任何信息。所有数值都是工作默认，不是原版真实数值。';
  this.para(ctx, text, r.x + 40, r.y + 70, r.w - 80, 24, INK, 40);
  this.btn(ctx, { x: W / 2 - 150, y: r.y + r.h - 100, w: 300, h: 66 }, '已阅', 'gold', buttons, 'noticeRead');
  this.backArrow(ctx, L.page.back, buttons);
  return buttons;
};

// ---------- 桃园结义 ----------
Draw.prototype.taoyuan = function (ctx, L, game) {
  var buttons = [];
  this.background(ctx, L, 'paper');
  var r = { x: 80, y: L.safeTop + 140, w: 590, h: 640 };
  this.woodPanel(ctx, r, null);
  sealTag(ctx, W / 2 - 130, r.y + 30, 260, 86, null);
  this.line(ctx, '桃园结义', W / 2, r.y + 73, 40, '#8a3b4c');
  this.para(ctx, '分享给好友，一起守阿斗。\n\n本原型没有联机服务器，分享不会发奖励，也不会组队；点下面的按钮会让微信/浏览器打开转发。', r.x + 50, r.y + 170, r.w - 100, 22, INK, 34);
  this.btn(ctx, { x: W / 2 - 180, y: r.y + 400, w: 360, h: 76 }, '分享给好友', 'wood', buttons, 'share');
  this.btn(ctx, { x: W / 2 - 120, y: r.y + 500, w: 240, h: 62 }, '返回', 'plain', buttons, 'back', 24);
  this.backArrow(ctx, L.page.back, buttons);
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
