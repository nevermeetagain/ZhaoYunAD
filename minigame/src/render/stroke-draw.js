'use strict';
// 笔画字形的画布层：各类兵器轮廓模板、月牙斩痕与砸地冲击。
// 只用微信小游戏与浏览器都有的 canvas 2D 基本指令（beginPath/moveTo/lineTo/quadraticCurveTo/arc/fill/stroke 等），
// 不碰 Path2D / filter / roundRect。兵种字身无论静动态都只画系统行楷（draw.troopGlyph），这里只画离开字身的兵器/特效。
var rigs = require('./stroke-rigs.js');
var geom = require('./stroke-geom.js');
var layout = require('./layout.js');
var animCfg = require('../config/anim.js');
var V3 = require('./v3-skills.js');
var C = animCfg.colors;
var B = animCfg.bounds;

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  if (r < 1.2) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath(); return; }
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

// 沿中心线做 Catmull-Rom 采样，并把各点半宽按弧长线性插值；返回 {pts,w}
function smoothStroke(pts, ws) {
  var n = pts.length, out = [], ow = [], i, k, t, p0, p1, p2, p3, x, y, tt, a, b, c, d;
  if (n === 1) return { pts: [pts[0]], w: [ws[0] || 2] };
  for (i = 0; i < n - 1; i++) {
    p0 = pts[i > 0 ? i - 1 : i]; p1 = pts[i]; p2 = pts[i + 1]; p3 = pts[i + 2 < n ? i + 2 : i + 1];
    for (k = 0; k < 4; k++) {
      t = k / 4;
      tt = t * t; a = -0.5 * tt * t + tt - 0.5 * t; b = 1.5 * tt * t - 2.5 * tt + 1; c = -1.5 * tt * t + 2 * tt + 0.5 * t; d = 0.5 * tt * t - 0.5 * tt;
      x = a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0];
      y = a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1];
      out.push([x, y]);
      ow.push((ws[i] || 2) + ((ws[i + 1] || 2) - (ws[i] || 2)) * t);
    }
  }
  out.push(pts[n - 1]); ow.push(ws[n - 1] || 2);
  return { pts: out, w: ow };
}

// 把「中心线 + 每点半宽」画成变宽填充多边形（坐标已是画布坐标）
function fillVariableStroke(ctx, center, halfW, color) {
  var n = center.length, left = [], right = [], i, prev, next, dx, dy, len, nx, ny, w;
  if (!n) return;
  for (i = 0; i < n; i++) {
    prev = center[i > 0 ? i - 1 : i];
    next = center[i < n - 1 ? i + 1 : i];
    dx = next[0] - prev[0]; dy = next[1] - prev[1];
    len = Math.sqrt(dx * dx + dy * dy) || 1;
    nx = -dy / len; ny = dx / len;
    w = Math.max(0.2, halfW[i]);
    left.push([center[i][0] + nx * w, center[i][1] + ny * w]);
    right.push([center[i][0] - nx * w, center[i][1] - ny * w]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (i = 1; i < n; i++) ctx.lineTo(left[i][0], left[i][1]);
  for (i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  // 起笔/收笔圆头（收笔很细时不加，保留尖锋）
  if (halfW[0] >= 1.2) {
    ctx.beginPath();
    ctx.arc(center[0][0], center[0][1], halfW[0], 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

// 格宽换算：没有传 cell 像素宽时按 0.85 格估算（只用于线宽上限裁剪）
function pxPerMc(len, o) {
  if (o && o.cell) return o.cell / 1000;
  return len / 850;
}

// 黑毛笔箭（枪：木旁整组化作的黑箭，也是枪兵普攻唯一轮廓；长度 ≤0.85 格、总宽 ≤lineMaxW）
function paintInkArrow(ctx, len, pxMc, big) {
  var ink = '#221b15', i, n = 12, pts = [], ws = [], p, curve = len * 0.018;
  var maxHalf = pxMc * (B.lineMaxW / 2);
  var body = Math.min(pxMc * 22 * (big ? 1.08 : 1), maxHalf * 0.9);
  for (i = 0; i <= n; i++) {
    p = i / n;
    pts.push([len * (0.03 + 0.83 * p), curve * Math.sin(p * Math.PI)]);
    ws.push(Math.min(body * (0.42 + 0.58 * Math.sin(p * Math.PI)), maxHalf));
  }
  fillVariableStroke(ctx, pts, ws, ink);
  // 箭头：小三角带内凹，尖端不超过 len*0.99
  var headH = Math.min(pxMc * 30, len * 0.1, maxHalf);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(len * 0.99, 0);
  ctx.lineTo(len * 0.80, -headH);
  ctx.lineTo(len * 0.84, -headH * 0.22);
  ctx.lineTo(len * 0.84, headH * 0.22);
  ctx.lineTo(len * 0.80, headH);
  ctx.closePath();
  ctx.fill();
  // 短尾羽：尾端两笔短斜线
  ctx.strokeStyle = 'rgba(36,28,21,0.75)';
  ctx.lineWidth = Math.max(1, pxMc * 12);
  ctx.lineCap = 'round';
  for (i = -1; i <= 1; i += 2) {
    ctx.beginPath();
    ctx.moveTo(len * 0.05, 0);
    ctx.lineTo(len * 0.15, i * Math.min(pxMc * 24, maxHalf * 0.85));
    ctx.stroke();
  }
}

// 叶形头黑毛笔箭（弓定稿：粗黑笔触箭杆 + 修长叶形镞 + 两撇短尾羽 + 镞上金细高光）
function paintBowArrow(ctx, len, pxMc, gold) {
  var ink = gold ? C.gold : '#231c16', hi = gold ? C.goldHi : '#f2c23e';
  var maxHalf = pxMc * (B.lineMaxW / 2);
  var bodyW = Math.max(2, Math.min(pxMc * 30, len * 0.055, maxHalf * 0.82));
  // 箭杆：起笔略粗、向箭头渐细的墨笔触
  var pts = [], ws = [], i, n = 8, p;
  for (i = 0; i <= n; i++) {
    p = i / n;
    pts.push([len * (0.05 + 0.68 * p), 0]);
    ws.push(bodyW * (0.62 + 0.38 * Math.sin(p * Math.PI)) * (1 - p * 0.35));
  }
  fillVariableStroke(ctx, pts, ws, ink);
  // 叶形镞（细长叶片，带内凹尾）
  var hl = len * 0.30, hh = Math.max(2.4, Math.min(pxMc * 44, len * 0.085, maxHalf));
  ctx.fillStyle = '#1a1512';
  if (gold) ctx.fillStyle = C.goldDeep;
  ctx.beginPath();
  ctx.moveTo(len * 0.99, 0);
  ctx.quadraticCurveTo(len * 0.93, -hh * 1.05, len * 0.76, -hh * 0.78);
  ctx.quadraticCurveTo(len * 0.80, -hh * 0.30, len * 0.72, 0);
  ctx.quadraticCurveTo(len * 0.80, hh * 0.30, len * 0.76, hh * 0.78);
  ctx.quadraticCurveTo(len * 0.93, hh * 1.05, len * 0.99, 0);
  ctx.closePath();
  ctx.fill();
  // 镞上金色细高光
  ctx.strokeStyle = gold ? '#fff2b0' : hi;
  ctx.lineWidth = Math.max(1, pxMc * 10);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(len * 0.80, 0);
  ctx.lineTo(len * 0.94, 0);
  ctx.stroke();
  // 尾羽两撇
  ctx.strokeStyle = gold ? C.goldHi : 'rgba(36,28,21,0.78)';
  ctx.lineWidth = Math.max(1.2, Math.min(pxMc * 14, len * 0.018));
  for (i = -1; i <= 1; i += 2) {
    ctx.beginPath();
    ctx.moveTo(len * 0.08, 0);
    ctx.lineTo(len * 0.20, i * Math.max(2, Math.min(pxMc * 24, len * 0.065)));
    ctx.stroke();
  }
}

// 附着细线（骑：尾端恒连字身，线宽 ≤0.02 格，小箭头 + 短羽，无速度线）
function paintAttachedArrow(ctx, len, pxMc) {
  var ink = '#241c15';
  var lw = Math.max(1.1, Math.min(pxMc * 16, len * 0.02));
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(len * 0.92, 0);
  ctx.stroke();
  var headH = Math.max(2, Math.min(pxMc * 28, len * 0.06));
  var headL = Math.max(len * 0.05, Math.min(pxMc * 90, len * 0.5));
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(len, 0);
  ctx.lineTo(len - headL, -headH);
  ctx.lineTo(len - headL * 0.68, 0);
  ctx.lineTo(len - headL, headH);
  ctx.closePath();
  ctx.fill();
  // 短羽：靠近锚点端的两小撇（不画速度线）
  ctx.strokeStyle = 'rgba(36,28,21,0.68)';
  ctx.lineWidth = Math.max(1, pxMc * 11);
  var f0 = Math.min(pxMc * 120, len * 0.25), f1 = f0 + Math.min(pxMc * 80, len * 0.12);
  ctx.beginPath();
  ctx.moveTo(f0, 0); ctx.lineTo(f1, -Math.min(pxMc * 20, headH * 0.7));
  ctx.moveTo(f0, 0); ctx.lineTo(f1, Math.min(pxMc * 20, headH * 0.7));
  ctx.stroke();
}

// 2026-12-23 v0.6.21：逐将专属兵器轮廓的共用小工具（只负责杆/尖，长度都按 len 归一化在 0.99 以内）
// 2026-12-27 长兵器与锤轮廓重构（用户五条问题中的 1、2、5）：
//   ① 方天画戟 = 直杆 + 长中锋 + 两侧**对称大月牙刃**（不是细枪尖 + 小弯钩，和枪一眼区分）；
//   ② 锤 = 直木柄 + **圆形锤头**（不是长方铁块狼牙棒）；
//   ③ 所有长兵器一律笔直（去掉「拐弯枪 / 三节棍」式折杆、多节杆、缠绕折线），造型差异只放在枪头/戟刃。
function paintFangtianHalberd(ctx, len) {
  // 方天画戟：暗红漆长杆一直到底，绝不弯折 + 金箍 + 长菱形中锋 + 左右两片对称月牙月刃 + 红缨
  shaftLine(ctx, len, 0.02, 0.64, '#5a2c24', Math.max(3.2, len * 0.04), '#a05a3e');
  goldBand(ctx, len, 0.60, len * 0.022, len * 0.06);
  var hh = len * 0.085;
  ctx.fillStyle = '#f0d488';
  ctx.strokeStyle = C.goldDeep;
  ctx.lineWidth = Math.max(1.5, len * 0.008);
  ctx.beginPath();
  ctx.moveTo(len * 0.99, 0);
  ctx.lineTo(len * 0.80, -hh * 0.52);
  ctx.lineTo(len * 0.66, 0);
  ctx.lineTo(len * 0.80, hh * 0.52);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,248,220,0.85)'; ctx.lineWidth = Math.max(1.2, len * 0.012);
  ctx.beginPath(); ctx.moveTo(len * 0.68, 0); ctx.lineTo(len * 0.94, 0); ctx.stroke();
  // 左右对称大月牙刃：两片清晰新月，横张 0.165*len，和枪的细尖一眼区分
  var i, sgn, oh = len * 0.165, x0 = len * 0.92, x1 = len * 0.63;
  for (i = -1; i <= 1; i += 2) {
    sgn = i;
    ctx.fillStyle = '#e8b944';
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.5, len * 0.009);
    ctx.beginPath();
    ctx.moveTo(x0, sgn * len * 0.035);
    ctx.quadraticCurveTo(len * 0.86, sgn * oh * 1.15, x1, sgn * oh * 0.92);
    ctx.quadraticCurveTo(len * 0.72, sgn * oh * 0.58, len * 0.74, sgn * len * 0.032);
    ctx.quadraticCurveTo(len * 0.82, sgn * oh * 0.48, len * 0.88, sgn * len * 0.028);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#fff2c4'; ctx.lineWidth = Math.max(1.2, len * 0.011);
    ctx.beginPath();
    ctx.moveTo(x0 - len * 0.01, sgn * len * 0.05);
    ctx.quadraticCurveTo(len * 0.84, sgn * oh * 0.95, (x1 + len * 0.02) * 0.4, sgn * oh * 0.8);
    ctx.stroke();
  }
  ctx.strokeStyle = C.crimson; ctx.lineWidth = Math.max(1.6, len * 0.018);
  ctx.beginPath(); ctx.moveTo(len * 0.62, 0); ctx.quadraticCurveTo(len * 0.56, len * 0.07, len * 0.50, len * 0.045); ctx.stroke();
}
function paintRoundHammer(ctx, len, big, px) {
  // 典韦·圆锤（2026-12-27 用户第 2 条）：直木柄 + 金箍 + 鼓形圆锤头（侧壁厚度 + 凸起锤面 + 铆钉），
  // 柄一直穿进锤头、顶端露出来，看起来是真正的锤，而不是平底锅或长方狼牙棒。
  var w = len * 0.058 * (big ? 1.08 : 1);
  var hr = Math.min(len * 0.20 * (big ? 1.08 : 1), (px || len) * B.hammerHeadMax / 2000);
  var hcx = len * 0.80, hcy = 0, hd = hr * 0.52;     // hd：侧壁厚度（沿武器方向的半宽）
  // 1) 木柄：从尾端一直画到锤头中心，顶端在锤面外露一小截
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#8a5a30'; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(len * 0.02, 0); ctx.lineTo(hcx + hd + hr * 0.16, 0); ctx.stroke();
  ctx.strokeStyle = 'rgba(196,148,92,0.55)'; ctx.lineWidth = Math.max(1, w * 0.22);
  ctx.beginPath(); ctx.moveTo(len * 0.06, -w * 0.26); ctx.lineTo(hcx - hd, -w * 0.26); ctx.stroke();
  // 2) 金箍：柄与锤头交界处两道
  ctx.fillStyle = '#d2a23c';
  roundRect(ctx, hcx - hd - len * 0.075, -w * 1.35, len * 0.04, w * 2.7, 1.5); ctx.fill();
  roundRect(ctx, hcx - hd - len * 0.02, -w * 1.15, len * 0.028, w * 2.3, 1.2); ctx.fill();
  // 3) 鼓身：先铺一整段铁块（两个椭圆 + 中间连接），保证侧壁和锤面连成一体，不是两片分开的盘子
  ctx.fillStyle = '#3b3a40';
  ctx.strokeStyle = '#1b1a1e';
  ctx.lineWidth = Math.max(1.6, len * 0.011);
  ctx.beginPath(); ctx.ellipse(hcx - hd, hcy, hr * 0.42, hr, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(hcx - hd, hcy - hr); ctx.lineTo(hcx + hd, hcy - hr);
  ctx.lineTo(hcx + hd, hcy + hr); ctx.lineTo(hcx - hd, hcy + hr);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hcx - hd, hcy - hr); ctx.lineTo(hcx - hd, hcy + hr); ctx.stroke();
  // 4) 锤面（正面圆盘），比侧壁亮一档
  var fg = ctx.createLinearGradient ? ctx.createLinearGradient(0, hcy - hr, 0, hcy + hr) : null;
  if (fg) { fg.addColorStop(0, '#7b7b85'); fg.addColorStop(0.55, '#55555e'); fg.addColorStop(1, '#3a3a42'); ctx.fillStyle = fg; }
  else ctx.fillStyle = '#5a5a63';
  ctx.beginPath(); ctx.ellipse(hcx + hd, hcy, hr * 0.74, hr, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // 5) 锤面凸起（中心圆台）+ 外圈金饰 + 四颗铆钉
  ctx.fillStyle = '#6f6f79';
  ctx.beginPath(); ctx.ellipse(hcx + hd, hcy, hr * 0.40, hr * 0.56, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2a2930'; ctx.lineWidth = Math.max(1, len * 0.006); ctx.stroke();
  ctx.strokeStyle = 'rgba(226,186,92,0.9)'; ctx.lineWidth = Math.max(1.2, len * 0.009);
  ctx.beginPath(); ctx.ellipse(hcx + hd, hcy, hr * 0.74, hr, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#d2a23c';
  var rv = [[0.52, -0.5], [0.52, 0.5], [-0.1, -0.62], [-0.1, 0.62]], ri;
  for (ri = 0; ri < rv.length; ri++) {
    ctx.beginPath();
    ctx.arc(hcx + hd + rv[ri][0] * hr * 0.74, hcy + rv[ri][1] * hr, Math.max(1, len * 0.009), 0, Math.PI * 2);
    ctx.fill();
  }
  // 6) 高光
  ctx.fillStyle = 'rgba(226,232,240,0.42)';
  ctx.beginPath(); ctx.ellipse(hcx + hd - hr * 0.26, hcy - hr * 0.36, hr * 0.24, hr * 0.14, -0.5, 0, Math.PI * 2); ctx.fill();
}

function shaftLine(ctx, len, from, to, color, lw, hi) {
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(len * from, 0);
  ctx.lineTo(len * to, 0);
  ctx.stroke();
  if (hi) {
    ctx.strokeStyle = hi;
    ctx.lineWidth = Math.max(1, lw * 0.24);
    ctx.beginPath();
    ctx.moveTo(len * (from + 0.03), -lw * 0.2);
    ctx.lineTo(len * (to - 0.08), -lw * 0.2);
    ctx.stroke();
  }
}
function goldBand(ctx, len, at, hw, hh) {
  ctx.fillStyle = C.gold;
  roundRect(ctx, len * at - hw, -hh, hw * 2, hh * 2, 1.2);
  ctx.fill();
}

// 武将金枪：金叶/焰形枪头 + 金蓝枪箍 + 深蓝紫杆（马超 虎头湛金枪一手帧 WD-102）
function paintGoldSpear(ctx, len, heavy) {
  var w = Math.max(2, len * 0.05);
  var h = len * 0.08;
  // 深蓝紫枪杆
  ctx.strokeStyle = C.shaft;
  ctx.lineCap = 'round';
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(len * 0.02, 0);
  ctx.lineTo(len * 0.8, 0);
  ctx.stroke();
  ctx.strokeStyle = C.shaftHi;
  ctx.lineWidth = Math.max(1, w * 0.24);
  ctx.beginPath();
  ctx.moveTo(len * 0.06, -w * 0.2);
  ctx.lineTo(len * 0.7, -w * 0.2);
  ctx.stroke();
  // 尾端收锋
  ctx.strokeStyle = 'rgba(36,28,21,0.45)';
  ctx.lineWidth = Math.max(1, w * 0.4);
  ctx.beginPath();
  ctx.moveTo(len * 0.0, 0);
  ctx.lineTo(len * 0.08, 0);
  ctx.stroke();
  // 金蓝枪箍：金环 + 蓝箍
  ctx.fillStyle = C.gold;
  roundRect(ctx, len * 0.69, -w * 1.1, len * 0.05, w * 2.2, 1.5);
  ctx.fill();
  ctx.fillStyle = C.collarBlue;
  roundRect(ctx, len * 0.745, -w * 1.05, len * 0.055, w * 2.1, 1.5);
  ctx.fill();
  ctx.fillStyle = C.goldDeep;
  roundRect(ctx, len * 0.745, -w * 0.22, len * 0.055, w * 0.44, 1);
  ctx.fill();
  // 金叶/焰形枪头（尖端到 len*0.99）
  ctx.fillStyle = C.gold;
  ctx.strokeStyle = C.goldDeep;
  ctx.lineWidth = Math.max(1.2, len * 0.008);
  ctx.beginPath();
  ctx.moveTo(len * 0.99, 0);
  ctx.quadraticCurveTo(len * 0.94, -h * 1.0, len * 0.86, -h * 0.55);
  ctx.quadraticCurveTo(len * 0.9, -h * 0.24, len * 0.8, -h * 0.3);
  ctx.lineTo(len * 0.8, h * 0.3);
  ctx.quadraticCurveTo(len * 0.9, h * 0.24, len * 0.86, h * 0.55);
  ctx.quadraticCurveTo(len * 0.94, h * 1.0, len * 0.99, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 叶脉高光
  ctx.strokeStyle = C.goldHi;
  ctx.lineWidth = Math.max(1, len * 0.012);
  ctx.beginPath();
  ctx.moveTo(len * 0.83, 0);
  ctx.lineTo(len * 0.95, 0);
  ctx.stroke();
  if (heavy) {
    // 蛇矛两侧钩刃（仍用金色，不混入蓝杆金枪模板）
    ctx.strokeStyle = C.goldHi;
    ctx.lineWidth = Math.max(2, len * 0.02);
    for (var i = -1; i <= 1; i += 2) {
      ctx.beginPath();
      ctx.moveTo(len * 0.82, i * h * 0.5);
      ctx.quadraticCurveTo(len * 0.7, i * h * 1.7, len * 0.56, i * h * 1.0);
      ctx.stroke();
    }
  }
}

// 2026-12-25 马超·虎头湛金枪（用户确认设计图落地）：深蓝靛枪杆 + 大亮金焰形枪叶 + 双金箍 + 虎首护耳 + 外层淡金微光。
// 为什么不用旧金杆：棋盘底色是土黄/米色，金杆会融进背景；深蓝杆 + 大金叶头对比最强（设计图目检结论）。
// 坐标系：枪尾在原点，沿 +x 伸展到 len；glow=true 时枪尖点一点白金芒星。
function paintGoldSpearHi(ctx, len, glow) {
  if (len <= 2) return;
  var w = Math.max(3, len * 0.078), headL = len * 0.34, hx;
  // 外层淡金微光描边（让整杆枪从土黄背景里跳出来）
  ctx.strokeStyle = 'rgba(255,226,120,0.55)';
  ctx.lineWidth = w * 2.1;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len - headL * 0.5, 0); ctx.stroke();
  // 深蓝靛枪杆 + 浅蓝高光
  ctx.strokeStyle = '#27305a'; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len - headL * 0.78, 0); ctx.stroke();
  ctx.strokeStyle = '#6679b5'; ctx.lineWidth = Math.max(1, w * 0.30);
  ctx.beginPath(); ctx.moveTo(len * 0.04, -w * 0.22); ctx.lineTo(len - headL * 0.9, -w * 0.22); ctx.stroke();
  // 两道金箍（尾部小箍 + 颈口大箍）
  ctx.fillStyle = '#f2c23e'; ctx.strokeStyle = '#5e420c'; ctx.lineWidth = Math.max(0.8, len * 0.008);
  ctx.fillRect(len * 0.06, -w * 0.64, len * 0.03, w * 1.28); ctx.strokeRect(len * 0.06, -w * 0.64, len * 0.03, w * 1.28);
  ctx.fillRect(len - headL * 0.92, -w * 0.80, len * 0.035, w * 1.60); ctx.strokeRect(len - headL * 0.92, -w * 0.80, len * 0.035, w * 1.60);
  // 虎首护耳（枪头根两侧小护翼）
  hx = len - headL * 0.86;
  ctx.fillStyle = '#f5c93e'; ctx.strokeStyle = '#6b4a0c'; ctx.lineWidth = Math.max(0.8, len * 0.009);
  ctx.beginPath();
  ctx.moveTo(hx - len * 0.03, -w * 0.6);
  ctx.lineTo(hx + len * 0.02, -w * 1.7);
  ctx.lineTo(hx + len * 0.055, -w * 0.8);
  ctx.lineTo(hx + len * 0.055, w * 0.8);
  ctx.lineTo(hx + len * 0.02, w * 1.7);
  ctx.lineTo(hx - len * 0.03, w * 0.6);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // 焰形大金叶枪头
  var bg = ctx.createLinearGradient(hx, -headL * 0.22, len, headL * 0.1);
  bg.addColorStop(0, '#d99618'); bg.addColorStop(0.35, '#ffd447'); bg.addColorStop(0.7, '#fff4b8'); bg.addColorStop(1, '#ffffff');
  ctx.fillStyle = bg;
  ctx.strokeStyle = '#6b480a'; ctx.lineWidth = Math.max(1, len * 0.014);
  ctx.beginPath();
  ctx.moveTo(hx, -w * 0.72);
  ctx.quadraticCurveTo(len - headL * 0.32, -headL * 0.30, len, 0);
  ctx.quadraticCurveTo(len - headL * 0.32, headL * 0.30, hx, w * 0.72);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // 枪刃中脊亮线
  ctx.strokeStyle = 'rgba(255,255,246,0.95)'; ctx.lineWidth = Math.max(1, len * 0.011);
  ctx.beginPath(); ctx.moveTo(hx + len * 0.015, 0); ctx.lineTo(len - len * 0.02, 0); ctx.stroke();
  if (glow) {
    ctx.fillStyle = 'rgba(255,252,230,0.95)';
    ctx.beginPath(); ctx.arc(len * 0.98, 0, Math.max(1.2, len * 0.022), 0, Math.PI * 2); ctx.fill();
  }
}

// 2026-12-25 马超设计图专用缓动（设计图 easeOut 是二次，stroke-geom 的 easeOut 是三次，不能混用）
function mcEaseOut(p) { p = p < 0 ? 0 : (p > 1 ? 1 : p); return 1 - (1 - p) * (1 - p); }
function mcEaseIn(p) { p = p < 0 ? 0 : (p > 1 ? 1 : p); return p * p; }
function mcEaseInOut(p) { p = p < 0 ? 0 : (p > 1 ? 1 : p); return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
function mcClamp01(p) { return p < 0 ? 0 : (p > 1 ? 1 : p); }
function mcCircle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2); }

// 2026-12-24 丈八蛇矛（用户：旧蛇形弯杆太丑，柄必须是直的，按丈八蛇矛原型重画）：
// 笔直棕色木矛杆（约六成）+ 杆尾铜鐏 + 四道金箍 + 小巧金色蛇首吞口（赤红蛇眼）+ 五缕细红缨
// + 修长 1.5 波蛇形钢刃（尖端微弯、上刃亮线/中脊暗线/鳞纹）。绘制坐标系：尾端在原点，沿 +x 伸展。
function paintZhanba(ctx, L) {
  if (L <= 1) return;
  var gold = '#d9a63c', goldHi = '#f6d98c', goldDeep = '#8a5c16';
  var wood = '#4a2f1d', woodDark = '#23160e';
  var steelMid = '#b3c0c9', crimson = '#bd372d', crimsonDeep = '#7a1b16';
  var i;
  // ① 红缨（挂在吞口下方，五缕细丝）
  for (i = 0; i < 5; i++) {
    var sx = L * (0.548 - i * 0.004), sy = L * 0.010;
    var ex = L * (0.415 - i * 0.018), ey = -L * (0.062 + i * 0.022);
    var c1x = L * (0.525 - i * 0.010), c1y = -L * (0.030 + i * 0.010);
    var c2x = L * (0.460 - i * 0.014), c2y = -L * (0.075 + i * 0.018);
    ctx.strokeStyle = crimsonDeep; ctx.lineWidth = Math.max(1.7, L * 0.013);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey); ctx.stroke();
    ctx.strokeStyle = crimson; ctx.lineWidth = Math.max(0.8, L * 0.006);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.bezierCurveTo(c1x, c1y + L * 0.004, c2x, c2y + L * 0.004, ex, ey + L * 0.006); ctx.stroke();
  }
  ctx.fillStyle = gold; ctx.strokeStyle = goldDeep; ctx.lineWidth = Math.max(0.9, L * 0.007);
  roundRect(ctx, L * 0.538, -L * 0.026, L * 0.024, L * 0.052, L * 0.010); ctx.fill(); ctx.stroke();
  // ② 笔直矛杆（整根沿 +x 直线，占全长约六成）
  var butt = L * 0.038, neck = L * 0.585;
  ctx.strokeStyle = woodDark; ctx.lineWidth = Math.max(2.6, L * 0.044);
  ctx.beginPath(); ctx.moveTo(butt, 0); ctx.lineTo(neck, 0); ctx.stroke();
  ctx.strokeStyle = wood; ctx.lineWidth = Math.max(1.7, L * 0.030);
  ctx.beginPath(); ctx.moveTo(butt, 0); ctx.lineTo(neck, 0); ctx.stroke();
  ctx.strokeStyle = 'rgba(214,168,106,0.55)'; ctx.lineWidth = Math.max(0.8, L * 0.008);
  ctx.beginPath(); ctx.moveTo(L * 0.075, -L * 0.009); ctx.lineTo(L * 0.548, -L * 0.009); ctx.stroke();
  // 杆尾铜鐏
  ctx.fillStyle = goldDeep; ctx.strokeStyle = woodDark; ctx.lineWidth = Math.max(0.9, L * 0.007);
  ctx.beginPath();
  ctx.moveTo(L * 0.006, 0); ctx.lineTo(L * 0.030, -L * 0.032); ctx.lineTo(L * 0.058, -L * 0.028);
  ctx.lineTo(L * 0.058, L * 0.028); ctx.lineTo(L * 0.030, L * 0.032); ctx.closePath(); ctx.fill(); ctx.stroke();
  // 四道金箍
  var bands = [0.10, 0.25, 0.40, 0.525];
  for (i = 0; i < bands.length; i++) {
    var bx = L * bands[i], bw = L * (i === 3 ? 0.028 : 0.020), bh = Math.max(L * 0.068, 3.0);
    ctx.fillStyle = i % 2 ? goldDeep : gold;
    ctx.strokeStyle = goldDeep; ctx.lineWidth = Math.max(0.7, L * 0.006);
    roundRect(ctx, bx, -bh * 0.5, bw, bh, bw * 0.35); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,242,200,0.58)';
    roundRect(ctx, bx + bw * 0.16, -bh * 0.40, bw * 0.30, bh * 0.28, 1); ctx.fill();
  }
  // ③ 金色蛇首吞口
  var gy = L * 0.060, gg;
  ctx.save();
  ctx.shadowColor = 'rgba(238,192,92,0.55)'; ctx.shadowBlur = Math.max(1.5, L * 0.028);
  if (ctx.createLinearGradient) {
    gg = ctx.createLinearGradient(L * 0.535, -gy, L * 0.65, gy);
    gg.addColorStop(0, goldHi); gg.addColorStop(0.48, gold); gg.addColorStop(1, goldDeep);
    ctx.fillStyle = gg;
  } else ctx.fillStyle = gold;
  ctx.strokeStyle = goldDeep; ctx.lineWidth = Math.max(1, L * 0.008);
  ctx.beginPath();
  ctx.moveTo(L * 0.538, 0);
  ctx.quadraticCurveTo(L * 0.552, -gy * 1.02, L * 0.596, -gy);
  ctx.quadraticCurveTo(L * 0.632, -gy * 0.70, L * 0.648, 0);
  ctx.quadraticCurveTo(L * 0.632, gy * 0.70, L * 0.596, gy);
  ctx.quadraticCurveTo(L * 0.552, gy * 1.02, L * 0.538, 0);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = crimsonDeep;
  ctx.beginPath(); ctx.arc(L * 0.588, -L * 0.020, Math.max(0.9, L * 0.009), 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(L * 0.588, L * 0.020, Math.max(0.9, L * 0.009), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(110,72,18,0.68)'; ctx.lineWidth = Math.max(0.7, L * 0.006);
  ctx.beginPath(); ctx.arc(L * 0.618, 0, L * 0.028, 0.7, Math.PI - 0.7); ctx.stroke();
  ctx.restore();
  // ④ 修长的 1.5 波蛇形钢刃（上刃亮线 + 中脊暗线 + 蛇鳞纹）
  var N = 24, center = [], tops = [], bots = [];
  var x0 = L * 0.615, bladeLen = L * 0.380, amp = L * 0.030;
  for (i = 0; i <= N; i++) {
    var u = i / N;
    var cx0 = x0 + bladeLen * u;
    var cy0 = amp * Math.sin(u * Math.PI * 3) * (1 - 0.12 * u);
    var du = 0.004;
    var cy1b = amp * Math.sin((u + du) * Math.PI * 3) * (1 - 0.12 * (u + du));
    var tx = bladeLen * du, ty = cy1b - cy0, tlen = Math.sqrt(tx * tx + ty * ty) || 1;
    var nx = -ty / tlen, ny = tx / tlen;
    var hw = L * 0.031 * Math.pow(1 - u, 0.68) + L * 0.0035;
    center.push([cx0, cy0]);
    tops.push([cx0 + nx * hw, cy0 + ny * hw]);
    bots.push([cx0 - nx * hw, cy0 - ny * hw]);
  }
  center[N] = [L * 0.995, 0]; tops[N] = [L * 0.995, 0]; bots[N] = [L * 0.995, 0];
  ctx.save();
  if (ctx.createLinearGradient) {
    var bg = ctx.createLinearGradient(x0, -L * 0.060, L * 0.995, L * 0.060);
    bg.addColorStop(0, '#fbfdfe'); bg.addColorStop(0.45, steelMid); bg.addColorStop(1, '#f4f8fb');
    ctx.fillStyle = bg;
  } else ctx.fillStyle = steelMid;
  ctx.strokeStyle = '#2f3a42'; ctx.lineWidth = Math.max(1.2, L * 0.010);
  ctx.beginPath();
  ctx.moveTo(tops[0][0], tops[0][1]);
  for (i = 1; i <= N; i++) ctx.lineTo(tops[i][0], tops[i][1]);
  for (i = N - 1; i >= 0; i--) ctx.lineTo(bots[i][0], bots[i][1]);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.88)'; ctx.lineWidth = Math.max(0.9, L * 0.007);
  ctx.beginPath();
  for (i = 0; i <= N; i++) { if (i === 0) ctx.moveTo(tops[i][0], tops[i][1]); else ctx.lineTo(tops[i][0], tops[i][1]); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(66,84,98,0.55)'; ctx.lineWidth = Math.max(0.9, L * 0.008);
  ctx.beginPath();
  for (i = 0; i <= N; i++) { if (i === 0) ctx.moveTo(center[i][0], center[i][1]); else ctx.lineTo(center[i][0], center[i][1]); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(62,82,98,0.52)'; ctx.lineWidth = Math.max(0.8, L * 0.007);
  for (i = 5; i <= 15; i += 5) {
    ctx.beginPath();
    ctx.moveTo(tops[i][0] + (bots[i][0] - tops[i][0]) * 0.18, tops[i][1] + (bots[i][1] - tops[i][1]) * 0.18);
    ctx.lineTo(tops[i][0] + (bots[i][0] - tops[i][0]) * 0.55, tops[i][1] + (bots[i][1] - tops[i][1]) * 0.55);
    ctx.stroke();
  }
  ctx.restore();
}

function StrokeDraw(platform) {
  this.p = platform;
  this.k = 2;
  this.cache = {};
}

StrokeDraw.prototype.setK = function (k) {
  k = Math.max(1, Math.min(3, Math.round(k * 2) / 2));
  if (k !== this.k) { this.k = k; this.cache = {}; }
};

StrokeDraw.prototype.hasRig = function (type) { return rigs.hasRig(type); };

// 把骨架画到当前 ctx 上：cx,cy 为字框中心，box 为字框边长（设计单位）
// opts:{warp, bend, coil, hideWeapon, regrow, alpha}
StrokeDraw.prototype.draw = function (ctx, type, cx, cy, box, color, opts) {
  var rig = rigs.rigOf(type), o = opts || {}, warp = o.warp || 0, bend = o.bend || 0, coil = o.coil || 0;
  if (!rig) return;
  var unit = box / 100, i, s, st, pts = [], ws = [], k, np, tip = rig.tip;
  var regrow = o.regrow, clipping = regrow !== undefined && regrow !== null && regrow >= 0 && regrow < 1;
  var maxWX = 0;
  for (i = 0; i < rig.strokes.length; i++) {
    s = rig.strokes[i];
    if (s.role !== 'weapon') continue;
    for (k = 0; k < s.pts.length; k++) if (s.pts[k][0] > maxWX) maxWX = s.pts[k][0];
  }
  ctx.save();
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  ctx.translate(cx - box / 2, cy - box / 2);
  ctx.scale(unit, unit);
  for (i = 0; i < rig.strokes.length; i++) {
    s = rig.strokes[i];
    if (s.role === 'weapon') {
      if (o.hideWeapon) continue;
      if (clipping) {
        if (regrow <= 0) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(-20, -20, 20 + maxWX * regrow, 140);
        ctx.clip();
      }
    }
    pts = [];
    for (k = 0; k < s.pts.length; k++) {
      if (bend) { np = geom.benden(s.pts[k][0], s.pts[k][1], bend); pts.push(np); }
      else if (warp) { np = geom.warpen(s.pts[k][0], s.pts[k][1], warp); pts.push(np); }
      else if (coil) { np = geom.coilen(s.pts[k][0], s.pts[k][1], coil); pts.push(np); }
      else pts.push([s.pts[k][0], s.pts[k][1]]);
    }
    ws = [];
    for (k = 0; k < (s.w ? s.w.length : pts.length); k++) ws.push(s.w && s.w[k] !== undefined ? s.w[k] : 3.6);
    while (ws.length < pts.length) ws.push(ws[ws.length - 1] || 3.6);
    st = smoothStroke(pts, ws);
    fillVariableStroke(ctx, st.pts, st.w, color);
    if (s.role === 'weapon' && clipping) ctx.restore();
  }
  // 静态箭头（枪木旁顶箭头；隐藏兵器笔或木旁还没长回时一并隐藏）
  if (tip && !o.hideWeapon && !(clipping && regrow < 0.85)) {
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y - tip.h * 0.5);
    ctx.lineTo(tip.x + tip.w * 0.5, tip.y + tip.h * 0.5);
    ctx.lineTo(tip.x, tip.y + tip.h * 0.12);
    ctx.lineTo(tip.x - tip.w * 0.5, tip.y + tip.h * 0.5);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
};

StrokeDraw.prototype.keyFor = function (type, box, color, hideWeapon) {
  return type + '|' + box + '|' + color + '|' + (hideWeapon ? 1 : 0);
};

StrokeDraw.prototype.get = function (type, box, color, hideWeapon) {
  var key = this.keyFor(type, box, color, hideWeapon), g = this.cache[key], k = this.k, side, pad, c, x;
  if (g) return g;
  box = Math.max(6, Math.round(box));
  pad = Math.ceil(box * 0.06 * k) + 2;
  side = Math.ceil(box * k) + pad * 2;
  c = this.p.createCanvas();
  c.width = Math.max(1, side); c.height = Math.max(1, side);
  x = c.getContext('2d');
  this.draw(x, type, side / 2, side / 2, box * k, color, { hideWeapon: !!hideWeapon });
  g = { canvas: c, w: side / k, h: side / k };
  this.cache[key] = g;
  return g;
};

StrokeDraw.prototype.drawCached = function (ctx, type, cx, cy, box, color, hideWeapon) {
  var g = this.get(type, box, color, hideWeapon);
  ctx.drawImage(g.canvas, cx - g.w / 2, cy - g.h / 2, g.w, g.h);
};

// ---------- 兵器轮廓模板（与发射源分离：字决定从哪一笔/哪一阶段出来，这里决定变成什么形状） ----------
// x,y 是尾端（像素）；ang 是朝向；len 是像素长度；opts:{gold,big,alpha,scale,cell}
StrokeDraw.prototype.drawWeapon = function (ctx, cls, x, y, ang, len, opts) {
  var o = opts || {}, gold = !!o.gold, big = !!o.big, scale = o.scale === undefined ? 1 : o.scale;
  var tone = o.tone || '';   // v0.6.22：装备武器主色（同一动作下按实际装备换外观）
  var lw, w, h, i, sgn, a, sp, pxMc = pxPerMc(len, o);
  ctx.save();
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (cls === 'spearline') {
    // 枪兵（定稿）：木旁化作的连体黑色直矛——直杆 + 叶形/三角枪头，无箭羽（与弓箭区分）
    var slInk = gold ? C.gold : '#231d18';
    var slW = Math.max(3.4, Math.min(pxMc * 34, len * 0.05, pxMc * B.lineMaxW * 0.8));
    ctx.strokeStyle = slInk;
    ctx.lineWidth = slW;
    ctx.beginPath();
    ctx.moveTo(len * 0.02, 0);
    ctx.lineTo(len * 0.82, 0);
    ctx.stroke();
    // 杆上浅高光/木色芯线
    ctx.strokeStyle = gold ? C.goldHi : '#6b4a2c';
    ctx.lineWidth = Math.max(1, slW * 0.26);
    ctx.beginPath();
    ctx.moveTo(len * 0.06, -slW * 0.18);
    ctx.lineTo(len * 0.74, -slW * 0.18);
    ctx.stroke();
    // 金箍（小）
    ctx.fillStyle = C.gold;
    roundRect(ctx, len * 0.76, -slW * 0.9, Math.max(3, len * 0.035), slW * 1.8, 1.2);
    ctx.fill();
    // 枪头：修长叶形尖（尖端 len*0.99）
    var slH = Math.max(3, Math.min(pxMc * 42, len * 0.08));
    ctx.fillStyle = '#1d1712';
    ctx.strokeStyle = '#1d1712';
    ctx.lineWidth = Math.max(1, pxMc * 8);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.91, -slH, len * 0.79, -slH * 0.45);
    ctx.lineTo(len * 0.82, 0);
    ctx.lineTo(len * 0.79, slH * 0.45);
    ctx.quadraticCurveTo(len * 0.91, slH, len * 0.99, 0);
    ctx.closePath();
    ctx.fill();
  } else if (cls === 'maopie') {
    // 矛兵（用户自设计）：撇笔直线穿刺，起笔粗、收笔尖；总宽 ≤ thrustMaxW（≤0.05 格）
    var mpC = gold ? C.gold : '#231d18';
    var mn = 10, mpts = [], mws = [], mp, mcurve = len * 0.035;
    var maxHalf = pxMc * B.thrustMaxW / 2;
    for (i = 0; i <= mn; i++) {
      mp = i / mn;
      mpts.push([len * (0.02 + 0.96 * mp), mcurve * Math.sin(mp * Math.PI) * 0.5]);
      mws.push(Math.min(len * (0.024 + 0.02 * (1 - mp)) * (1 - mp * 0.78), maxHalf));
    }
    fillVariableStroke(ctx, mpts, mws, mpC);
    ctx.fillStyle = mpC;
    ctx.beginPath();
    ctx.arc(len * 0.03, 0, Math.min(len * 0.026, maxHalf * 0.9), 0, Math.PI * 2);
    ctx.fill();
  } else if (cls === 'inkarrow' || (cls === 'qiang' && !gold)) {
    // 枪兵：黑毛笔箭（取消小兵蓝杆金枪模板，金枪只属于马超神兵）
    paintInkArrow(ctx, len, pxMc, big);
  } else if (cls === 'qiang' || cls === 'mao') {
    var heavy = cls === 'mao';
    if (gold) {
      paintGoldSpear(ctx, len, heavy);
    } else {
      // 非金色蛇矛（兵种装武器时的重矛轮廓）：深墨杆 + 暗金箍 + 两侧钩刃
      var shaft = C.ink;
      var headC = '#3a2c20';
      w = Math.max(2, Math.min(len * 0.052, pxMc * B.lineMaxW));
      ctx.strokeStyle = shaft;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(len * 0.02, 0);
      ctx.lineTo(len * 0.78, 0);
      ctx.stroke();
      ctx.fillStyle = '#8a6a3a';
      roundRect(ctx, len * 0.68, -w * 1.05, Math.max(3, len * 0.045), w * 2.1, 1.5);
      ctx.fill();
      h = len * 0.085;
      ctx.fillStyle = headC;
      ctx.strokeStyle = '#1a1512';
      ctx.lineWidth = Math.max(1.2, len * 0.008);
      ctx.beginPath();
      ctx.moveTo(len * 0.99, 0);
      ctx.quadraticCurveTo(len * 0.9, -h * 1.15, len * 0.8, -h * 0.75);
      ctx.lineTo(len * 0.76, -h * 0.34);
      ctx.quadraticCurveTo(len * 0.7, 0, len * 0.76, h * 0.34);
      ctx.lineTo(len * 0.8, h * 0.75);
      ctx.quadraticCurveTo(len * 0.9, h * 1.15, len * 0.99, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (heavy) {
        ctx.strokeStyle = headC;
        ctx.lineWidth = Math.max(2, w * 0.7);
        for (i = -1; i <= 1; i += 2) {
          ctx.beginPath();
          ctx.moveTo(len * 0.8, i * h * 0.5);
          ctx.quadraticCurveTo(len * 0.66, i * h * 1.7, len * 0.5, i * h * 1.0);
          ctx.stroke();
        }
      }
    }
  } else if (cls === 'gong') {
    // 弓：小号细线墨箭（小尖头 + 短羽；金色仅用于武将神兵）
    paintBowArrow(ctx, len, pxMc, gold);
  } else if (cls === 'qi') {
    // 骑：附着极细墨线 + 小箭头 + 短羽（尾端连在字上，不画独立飞行物/金弧/速度线）
    paintAttachedArrow(ctx, len, pxMc);
  } else if (cls === 'dao') {
    // 刀：整字弯折+月牙为主；此轮廓仅给武将刀系神兵或兜底用（起笔粗、收笔尖的墨/金笔）
    var pieC = gold ? (tone || C.gold) : '#231d18';
    var n = 12, pts = [], ws = [], p, curve = len * 0.14;
    for (i = 0; i <= n; i++) {
      p = i / n;
      pts.push([len * (0.04 + 0.92 * p) + len * 0.03 * p, -curve * p + curve * 2 * p * (1 - p) + curve * p * p]);
      ws.push(len * (0.052 + 0.03 * (1 - p)) * (1 - p * 0.86));
    }
    fillVariableStroke(ctx, pts, ws, pieC);
    ctx.fillStyle = pieC;
    ctx.beginPath();
    ctx.arc(len * 0.05, -curve * 0.02, Math.max(1.4, len * 0.042), 0, Math.PI * 2);
    ctx.fill();
  } else if (cls === 'jian') {
    // 剑：直剑 + 剑格 + 柄（金色为武将/神兵，墨色为兵装剑）
    var jc = gold ? (tone || '#e3b34a') : '#2b221b';
    w = len * 0.058 * (big ? 1.1 : 1);   // 2026-12-23：加宽剑身，避免细针感
    ctx.fillStyle = jc;
    ctx.strokeStyle = gold ? C.goldDeep : '#1a1512';
    ctx.lineWidth = Math.max(1.4, len * 0.006);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.lineTo(len * 0.8, -w);
    ctx.lineTo(len * 0.2, -w * 0.72);
    ctx.lineTo(len * 0.14, -w * 0.36);
    ctx.lineTo(len * 0.14, w * 0.36);
    ctx.lineTo(len * 0.2, w * 0.72);
    ctx.lineTo(len * 0.8, w);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (gold) {
      ctx.strokeStyle = 'rgba(255,244,200,0.75)';
      ctx.lineWidth = Math.max(1.2, w * 0.24);
      ctx.beginPath();
      ctx.moveTo(len * 0.3, 0);
      ctx.lineTo(len * 0.86, 0);
      ctx.stroke();
    }
    ctx.strokeStyle = gold ? '#c99a36' : '#3a2c20';
    ctx.lineWidth = Math.max(2.4, len * 0.02);
    ctx.beginPath();
    ctx.moveTo(len * 0.14, -w * 1.5);
    ctx.lineTo(len * 0.14, w * 1.5);
    ctx.stroke();
    ctx.lineWidth = Math.max(2.4, len * 0.024);
    ctx.strokeStyle = gold ? '#6a4a22' : '#4a3a2a';
    ctx.beginPath();
    ctx.moveTo(len * 0.0, 0);
    ctx.lineTo(len * 0.14, 0);
    ctx.stroke();
    ctx.fillStyle = jc;
    ctx.beginPath();
    ctx.arc(len * 0.02, 0, Math.max(1.6, len * 0.018), 0, Math.PI * 2);
    ctx.fill();
  } else if (cls === 'kuojian') {
    // 张翼·七里剑（演示）：阔剑——宽厚金刃 + 宽剑格 + 深褐握柄，明显区别于细长的普通剑
    var kjC = gold ? (tone || '#f2cf6a') : '#2b221b';
    shaftLine(ctx, len, 0.0, 0.16, '#5a3a1e', Math.max(3, len * 0.065), null);
    w = len * 0.12;
    ctx.fillStyle = kjC;
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.8, len * 0.011);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.lineTo(len * 0.86, -w);
    ctx.lineTo(len * 0.22, -w * 0.94);
    ctx.lineTo(len * 0.15, -w * 0.55);
    ctx.lineTo(len * 0.15, w * 0.55);
    ctx.lineTo(len * 0.22, w * 0.94);
    ctx.lineTo(len * 0.86, w);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 中脊高光（宽刃分面，避免糊成一根细针）
    ctx.strokeStyle = 'rgba(255,247,214,0.82)';
    ctx.lineWidth = Math.max(1.6, w * 0.22);
    ctx.beginPath();
    ctx.moveTo(len * 0.24, 0);
    ctx.lineTo(len * 0.9, 0);
    ctx.stroke();
    // 宽剑格 + 圆剑首
    ctx.strokeStyle = gold ? '#b9862c' : '#3a2c20';
    ctx.lineWidth = Math.max(3.2, len * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(len * 0.15, -w * 1.65);
    ctx.lineTo(len * 0.15, w * 1.65);
    ctx.stroke();
    ctx.fillStyle = kjC;
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.2, len * 0.008);
    ctx.beginPath();
    ctx.arc(len * 0.02, 0, Math.max(2.6, len * 0.035), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (cls === 'xuanyuan') {
    // 刘备·轩辕剑：金脊玉纹宽剑 + 双翼剑格 + 玉环剑首
    shaftLine(ctx, len, 0.02, 0.16, '#5a3a1e', Math.max(2.6, len * 0.03), null);
    w = len * 0.052;
    ctx.fillStyle = '#f0cf72';
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.4, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.lineTo(len * 0.9, -w);
    ctx.lineTo(len * 0.25, -w * 0.86);
    ctx.lineTo(len * 0.2, 0);
    ctx.lineTo(len * 0.25, w * 0.86);
    ctx.lineTo(len * 0.9, w);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = C.jade;
    ctx.lineWidth = Math.max(1.4, w * 0.3);
    ctx.beginPath(); ctx.moveTo(len * 0.27, 0); ctx.lineTo(len * 0.9, 0); ctx.stroke();
    ctx.fillStyle = C.gold;
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.2, len * 0.006);
    ctx.beginPath();
    ctx.moveTo(len * 0.2, -w * 2.1);
    ctx.quadraticCurveTo(len * 0.17, -w * 0.5, len * 0.13, 0);
    ctx.quadraticCurveTo(len * 0.17, w * 0.5, len * 0.2, w * 2.1);
    ctx.quadraticCurveTo(len * 0.24, w * 0.5, len * 0.22, 0);
    ctx.quadraticCurveTo(len * 0.24, -w * 0.5, len * 0.2, -w * 2.1);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = C.jade;
    ctx.lineWidth = Math.max(1.8, len * 0.02);
    ctx.beginPath(); ctx.arc(len * 0.03, 0, Math.max(2, len * 0.03), 0, Math.PI * 2); ctx.stroke();
  } else if (cls === 'qinglong') {
    // 关羽·青龙偃月刀：长杆 + 阔背青龙弯月刀刃（玉绿刃口）
    shaftLine(ctx, len, 0.02, 0.62, '#3a2c1c', Math.max(2.8, len * 0.036), '#7a5a34');
    goldBand(ctx, len, 0.60, len * 0.02, len * 0.05);
    var qh = len * 0.115;
    ctx.fillStyle = gold ? '#e8c25a' : '#8a8a82';
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.4, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.9, -qh * 1.15, len * 0.72, -qh * 1.2);
    ctx.lineTo(len * 0.62, -qh * 0.45);
    ctx.lineTo(len * 0.66, 0);
    ctx.lineTo(len * 0.62, qh * 0.45);
    ctx.lineTo(len * 0.72, qh * 1.2);
    ctx.quadraticCurveTo(len * 0.9, qh * 1.15, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = C.jade;
    ctx.lineWidth = Math.max(1.4, len * 0.014);
    ctx.beginPath();
    ctx.moveTo(len * 0.68, -qh * 0.5);
    ctx.quadraticCurveTo(len * 0.86, -qh * 1.02, len * 0.955, 0);
    ctx.quadraticCurveTo(len * 0.86, qh * 1.02, len * 0.68, qh * 0.5);
    ctx.stroke();
  } else if (cls === 'shemo') {
    // 2026-12-24 张飞·丈八蛇矛重画：直柄 + 铜鐏 + 四金箍 + 蛇首吞口 + 红缨 + 蛇形钢刃（见 paintZhanba）
    paintZhanba(ctx, len);
  } else if (cls === 'goldSpear') {
    // 2026-12-25 马超·虎头湛金枪（用户确认设计图落地）：深蓝靛枪杆 + 大亮金焰形枪叶 + 虎首护耳；
    // 普攻（绕卡金枪/贯穿光束）、漫天长矛、拒敌枪阵统一用这套高反差造型（opts.glow 点亮枪尖芒星）。
    paintGoldSpearHi(ctx, len, !!o.glow);
  } else if (cls === 'luoriBow') {
    // 2026-12-25 黄忠·落日弓：按 74 号设计图改为反曲金弓（金棕外缘 + 亮金内芯 + V 弦 + 弓梢金叶），
    // 与普攻/贯日箭的弓身同款，不再是一支孤零零的箭。
    paintLuoriBow(ctx, len, 0, false);
  } else if (cls === 'silverSpear') {
    // 赵云·龙胆亮银枪：银杆 + 银叶枪头 + 金蓝枪缨
    shaftLine(ctx, len, 0.02, 0.78, C.silverDeep, Math.max(2.6, len * 0.036), C.silver);
    goldBand(ctx, len, 0.74, len * 0.018, len * 0.045);
    ctx.strokeStyle = C.azure; ctx.lineWidth = Math.max(1.6, len * 0.018);
    ctx.beginPath(); ctx.moveTo(len * 0.68, 0); ctx.quadraticCurveTo(len * 0.62, len * 0.07, len * 0.56, len * 0.04); ctx.stroke();
    h = len * 0.075;
    ctx.fillStyle = C.silver;
    ctx.strokeStyle = C.silverDeep;
    ctx.lineWidth = Math.max(1.4, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.92, -h, len * 0.8, -h * 0.55);
    ctx.lineTo(len * 0.78, 0);
    ctx.lineTo(len * 0.8, h * 0.55);
    ctx.quadraticCurveTo(len * 0.92, h, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (cls === 'halberd') {
    // 2026-12-27 吕布·方天画戟重做：直杆 + 长中锋 + 两侧对称大月牙刃（和枪一眼区分）
    paintFangtianHalberd(ctx, len);
  } else if (cls === 'hookSpear') {
    // 张辽·钩镰枪：直枪尖 + 侧钩镰刃
    shaftLine(ctx, len, 0.02, 0.8, '#3a3028', Math.max(2.6, len * 0.034), '#7a6a58');
    goldBand(ctx, len, 0.74, len * 0.016, len * 0.04);
    h = len * 0.065;
    ctx.fillStyle = '#d8c898';
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.2, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.lineTo(len * 0.84, -h * 0.55);
    ctx.lineTo(len * 0.8, 0);
    ctx.lineTo(len * 0.84, h * 0.55);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // 2026-12-27：侧钩只做在枪头旁（不把杆折弯）
    ctx.strokeStyle = C.gold; ctx.lineWidth = Math.max(2, len * 0.022);
    ctx.beginPath();
    ctx.moveTo(len * 0.84, -h * 0.3);
    ctx.quadraticCurveTo(len * 0.73, -h * 1.15, len * 0.66, -h * 0.6);
    ctx.stroke();
  } else if (cls === 'qixingDao') {
    // 吕蒙·七星刀：短柄弯刀 + 刀身七星点
    shaftLine(ctx, len, 0.02, 0.34, '#4a2e1e', Math.max(2.6, len * 0.032), '#8a6a44');
    goldBand(ctx, len, 0.32, len * 0.018, len * 0.04);
    h = len * 0.09;
    ctx.fillStyle = '#c9ccd2';
    ctx.strokeStyle = '#5a606c';
    ctx.lineWidth = Math.max(1.2, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.82, -h * 1.1, len * 0.42, -h * 0.62);
    ctx.lineTo(len * 0.46, -h * 0.2);
    ctx.quadraticCurveTo(len * 0.74, -h * 0.35, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.gold;
    for (i = 0; i < 7; i++) {
      sp = 0.5 + i * 0.065;
      ctx.beginPath();
      ctx.arc(len * sp, -h * (0.52 - 0.05 * i), Math.max(1.1, len * 0.01), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (cls === 'pearSpear') {
    // 李典 / 张郃·梨花枪（2026-12-27 重画）：笔直素杆 + 枪头根部一圈放射状白花瓣簇（五瓣围成一朵），
    // 不再是沿杆排成一串的白圈（那样看起来像弹簧 / 三节棍）。
    shaftLine(ctx, len, 0.02, 0.80, '#6a5e50', Math.max(2.4, len * 0.032), '#b4a68e');
    goldBand(ctx, len, 0.78, len * 0.016, len * 0.036);
    var pfx = len * 0.79, pfr = len * 0.062;
    for (i = 0; i < 5; i++) {
      a = -Math.PI / 2 + i * Math.PI * 2 / 5;
      ctx.fillStyle = i % 2 ? '#fbf7ec' : '#f2ecdb';
      ctx.strokeStyle = '#b8a988';
      ctx.lineWidth = Math.max(1, len * 0.006);
      ctx.beginPath();
      ctx.ellipse(pfx + Math.cos(a) * pfr * 0.62, Math.sin(a) * pfr * 0.62, pfr * 0.52, pfr * 0.30, a, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = C.gold;
    ctx.beginPath(); ctx.arc(pfx, 0, Math.max(1.4, len * 0.018), 0, Math.PI * 2); ctx.fill();
    // 枪头：细长叶形尖，尖端在 0.99
    h = len * 0.055;
    ctx.fillStyle = '#e8e2d2';
    ctx.strokeStyle = '#8a7c62';
    ctx.lineWidth = Math.max(1.2, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.92, -h, len * 0.82, -h * 0.45);
    ctx.lineTo(len * 0.82, h * 0.45);
    ctx.quadraticCurveTo(len * 0.92, h, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = Math.max(1, len * 0.008);
    ctx.beginPath(); ctx.moveTo(len * 0.85, 0); ctx.lineTo(len * 0.96, 0); ctx.stroke();
  } else if (cls === 'changdao') {
    // 黄盖·长刀：长柄阔背重刀 + 金环
    shaftLine(ctx, len, 0.02, 0.5, '#3c2c1e', Math.max(3, len * 0.038), '#7a5a38');
    goldBand(ctx, len, 0.48, len * 0.02, len * 0.05);
    ctx.strokeStyle = C.gold; ctx.lineWidth = Math.max(1.8, len * 0.02);
    ctx.beginPath(); ctx.arc(len * 0.04, 0, Math.max(2, len * 0.028), 0, Math.PI * 2); ctx.stroke();
    h = len * 0.13;
    ctx.fillStyle = '#c8b070';
    ctx.strokeStyle = '#5a4420';
    ctx.lineWidth = Math.max(1.4, len * 0.008);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.9, -h * 0.95, len * 0.62, -h * 0.86);
    ctx.lineTo(len * 0.54, -h * 0.4);
    ctx.lineTo(len * 0.62, 0);
    ctx.quadraticCurveTo(len * 0.8, h * 0.35, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (cls === 'ironSpear') {
    // 张苞·点钢枪：黑铁重杆 + 点钢菱形枪头
    shaftLine(ctx, len, 0.02, 0.78, '#2c2824', Math.max(3.2, len * 0.04), '#5a544c');
    goldBand(ctx, len, 0.73, len * 0.016, len * 0.048);
    h = len * 0.06;
    ctx.fillStyle = '#6e6a64';
    ctx.strokeStyle = '#1a1613';
    ctx.lineWidth = Math.max(1.4, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.lineTo(len * 0.88, -h);
    ctx.lineTo(len * 0.8, 0);
    ctx.lineTo(len * 0.88, h);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#c9c4ba'; ctx.lineWidth = Math.max(1, len * 0.006);
    ctx.beginPath(); ctx.moveTo(len * 0.82, 0); ctx.lineTo(len * 0.94, 0); ctx.stroke();
  } else if (cls === 'qiaobianSpear') {
    // 张郃·巧变枪：金银缠杆 + 双刃矛头
    shaftLine(ctx, len, 0.02, 0.8, '#d8dde8', Math.max(2.4, len * 0.032), '#ffffff');
    // 2026-12-27：删除缠绕折线（看起来像三节棍），改为笔直白杆 + 两道直金箍
    ctx.strokeStyle = C.gold; ctx.lineWidth = Math.max(2, len * 0.022);
    for (i = 0; i < 2; i++) {
      sp = 0.26 + i * 0.28;
      goldBand(ctx, len, sp, len * 0.016, len * 0.036);
    }
    h = len * 0.06;
    ctx.fillStyle = C.gold;
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.2, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.lineTo(len * 0.86, -h);
    ctx.lineTo(len * 0.78, -h * 0.25);
    ctx.lineTo(len * 0.7, -h * 0.7);
    ctx.lineTo(len * 0.76, 0);
    ctx.lineTo(len * 0.7, h * 0.7);
    ctx.lineTo(len * 0.78, h * 0.25);
    ctx.lineTo(len * 0.86, h);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (cls === 'pojunSpear') {
    // 关平·破军枪：宽刃长枪 + 两侧破甲逆刺
    shaftLine(ctx, len, 0.02, 0.76, '#5a3a24', Math.max(3, len * 0.036), '#9a7448');
    goldBand(ctx, len, 0.72, len * 0.02, len * 0.052);
    h = len * 0.085;
    ctx.fillStyle = '#e6c05a';
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.4, len * 0.008);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.9, -h * 1.1, len * 0.76, -h * 0.8);
    ctx.lineTo(len * 0.8, -h * 0.2);
    ctx.lineTo(len * 0.7, -h * 0.5);
    ctx.lineTo(len * 0.78, 0);
    ctx.lineTo(len * 0.7, h * 0.5);
    ctx.lineTo(len * 0.8, h * 0.2);
    ctx.lineTo(len * 0.76, h * 0.8);
    ctx.quadraticCurveTo(len * 0.9, h * 1.1, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (cls === 'huxiaoSpear') {
    // 关兴·虎啸枪：黑金虎纹枪杆 + 焰形枪头
    shaftLine(ctx, len, 0.02, 0.8, '#2e2620', Math.max(2.6, len * 0.034), '#8a6a3a');
    // 2026-12-27：去掉枪杆上的折线虎纹（像拐弯/三节棍），改成笔直黑金杆 + 两道金箍
    goldBand(ctx, len, 0.28, len * 0.016, len * 0.04);
    goldBand(ctx, len, 0.60, len * 0.016, len * 0.04);
    h = len * 0.07;
    ctx.fillStyle = C.gold;
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.2, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.9, -h, len * 0.78, -h * 0.95);
    ctx.quadraticCurveTo(len * 0.84, -h * 0.4, len * 0.76, -h * 0.1);
    ctx.lineTo(len * 0.8, 0);
    ctx.lineTo(len * 0.76, h * 0.1);
    ctx.quadraticCurveTo(len * 0.84, h * 0.4, len * 0.78, h * 0.95);
    ctx.quadraticCurveTo(len * 0.9, h, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = C.crimson; ctx.lineWidth = Math.max(1.2, len * 0.01);
    ctx.beginPath(); ctx.moveTo(len * 0.92, 0); ctx.lineTo(len * 0.8, 0); ctx.stroke();
  } else if (cls === 'bawangBow') {
    // 黄祖·霸王弓：玄铁重箭 + 赤金重镞
    paintBowArrow(ctx, len, pxMc, false);
    h = Math.max(2.4, Math.min(pxMc * 44, len * 0.085, pxMc * B.lineMaxW / 2));
    ctx.fillStyle = C.gold;
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = Math.max(1.2, len * 0.007);
    ctx.beginPath();
    ctx.moveTo(len * 0.99, 0);
    ctx.quadraticCurveTo(len * 0.93, -h * 1.15, len * 0.76, -h * 0.84);
    ctx.lineTo(len * 0.74, 0);
    ctx.lineTo(len * 0.76, h * 0.84);
    ctx.quadraticCurveTo(len * 0.93, h * 1.15, len * 0.99, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = C.crimson; ctx.lineWidth = Math.max(1.4, len * 0.012);
    ctx.beginPath(); ctx.moveTo(len * 0.75, 0); ctx.lineTo(len * 0.65, 0); ctx.stroke();
  } else {
    // 2026-12-27 用户裁决：锤子统一画成圆形锤头（不要狼牙棒形长方铁块）
    paintRoundHammer(ctx, len, !!o.big, o.cell || len);
  }
  ctx.restore();
};

// 刀：按原版 84.13–84.21s 的 3 帧复刻——两条细金月牙贴着字格外缘、朝目标方向绕字扫过，
// 同时一条细黑斩线从字内朝目标刺出；不是一整块粗月牙，也没有飞行物。radius 为 API 像素（约 0.33 格）。
// ===== 2026-12-25 马超三组视觉（用户确认设计图逐帧落地；只改表现层，规则数值不动） =====
// 普攻 / 漫天长矛 / 拒敌枪阵共用以下画法，参数与 .workbuddy/shots/machao-overlay.js 设计预览一一对应。
StrokeDraw.prototype.mcCardGlow = function (ctx, cx, cy, w, h, alpha, cell) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = '#ffd86b'; ctx.lineWidth = Math.max(2, cell * 0.05);
  ctx.strokeRect(cx - w / 2 + 4, cy - h / 2 + 4, w - 8, h - 8);
  ctx.restore();
};

// 金色三层旋弧光环（绕卡心，分段透明度模拟渐隐尾迹）
StrokeDraw.prototype.mcGoldArc = function (ctx, cx, cy, r, a1, a2, alpha, cell) {
  if (a2 <= a1 || alpha <= 0.01) return;
  var segs = 10, i, s0, s1, k;
  ctx.save(); ctx.lineCap = 'round';
  for (i = 0; i < segs; i++) {
    k = (i + 1) / segs; // 越靠近当前角度越亮
    s0 = a1 + (a2 - a1) * (i / segs);
    s1 = a1 + (a2 - a1) * ((i + 1.15) / segs);
    ctx.strokeStyle = 'rgba(255,192,48,' + (0.30 * alpha * k) + ')';
    ctx.lineWidth = cell * 0.26 * (0.4 + 0.6 * k);
    ctx.beginPath(); ctx.arc(cx, cy, r, s0, s1); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,100,' + (0.72 * alpha * k) + ')';
    ctx.lineWidth = cell * 0.11 * (0.45 + 0.55 * k);
    ctx.beginPath(); ctx.arc(cx, cy, r, s0, s1); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,252,226,' + (0.92 * alpha * k) + ')';
    ctx.lineWidth = cell * 0.035;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.99, s0, s1); ctx.stroke();
  }
  ctx.restore();
};

// 巨型贯穿金焰光束（外焰 + 中金 + 白炽芯）
StrokeDraw.prototype.mcGoldBeam = function (ctx, x0, y0, x1, y1, alpha, scale, cell) {
  if (alpha <= 0.01) return;
  var s = scale || 1;
  ctx.save(); ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,182,32,' + (0.44 * alpha) + ')';
  ctx.lineWidth = cell * 0.66 * s;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,214,86,' + (0.76 * alpha) + ')';
  ctx.lineWidth = cell * 0.34 * s;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,250,222,' + (0.94 * alpha) + ')';
  ctx.lineWidth = cell * 0.12 * s;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.restore();
};

// 金色命中爆点（放射金线 + 金环 + 白芯）；e∈[0,1] 为爆点进度
StrokeDraw.prototype.mcHitBurst = function (ctx, x, y, e, scale, cell) {
  if (e < 0 || e > 1) return;
  var a = 1 - mcClamp01(e), k, ang, r, s = scale || 1;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,188,60,' + (0.92 * a) + ')';
  ctx.lineWidth = Math.max(1.6, cell * 0.05 * (1 - 0.5 * e) * s);
  mcCircle(ctx, x, y, cell * (0.20 + 0.52 * e) * s); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,236,160,' + (0.85 * a) + ')';
  ctx.lineWidth = Math.max(1.2, cell * 0.026 * s);
  for (k = 0; k < 8; k++) {
    ang = k * Math.PI / 4 + 0.3 + e * 0.5;
    r = cell * (0.24 + 0.26 * (k % 2)) * s;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(ang) * cell * 0.10 * s, y + Math.sin(ang) * cell * 0.10 * s);
    ctx.lineTo(x + Math.cos(ang) * (cell * 0.12 * s + r * (0.7 + 0.4 * e)), y + Math.sin(ang) * (cell * 0.12 * s + r * (0.7 + 0.4 * e)));
    ctx.stroke();
  }
  if (e < 0.5) {
    ctx.fillStyle = 'rgba(255,250,220,' + (0.80 * (1 - e * 2)) + ')';
    mcCircle(ctx, x, y, cell * 0.16 * s); ctx.fill();
  }
  ctx.restore();
};

// 斜插/穿刺锥形流光尾
StrokeDraw.prototype.mcTrail = function (ctx, tipX, tipY, ang, len, width, alpha) {
  if (alpha <= 0.01 || len <= 0) return;
  var cx = Math.cos(ang), sy = Math.sin(ang);
  var x0 = tipX - cx * len, y0 = tipY - sy * len;
  var x1 = tipX - cx * len * 0.28, y1 = tipY - sy * len * 0.28;
  var nx = -sy, ny = cx;
  ctx.save();
  ctx.globalAlpha *= alpha;
  var g1 = ctx.createLinearGradient(x0, y0, x1, y1);
  g1.addColorStop(0, 'rgba(255,214,100,0)');
  g1.addColorStop(1, 'rgba(255,236,160,0.78)');
  ctx.fillStyle = g1;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1 + nx * width * 0.5, y1 + ny * width * 0.5);
  ctx.lineTo(tipX - cx * len * 0.16, tipY - sy * len * 0.16);
  ctx.lineTo(x1 - nx * width * 0.5, y1 - ny * width * 0.5);
  ctx.closePath(); ctx.fill();
  ctx.restore();
};

// 马超普攻精画（与设计图 drawSpinBeamArt 逐帧同式）：tc 为本次普攻局部时间（0-900ms，命中 480ms）
// 0-480ms：卡片金框亮起 + 金枪嵌在三层金弧轨道上绕卡一周（0-30ms 停在起手角，30-480ms 扫完 450ms）；
// 480-670ms：从卡片左缘沿目标方向射出巨型贯穿金焰枪束（卡缘外 1.72 格；加卡心到卡缘 1.0 格覆盖 2.5 格判定边）；
// 670-900ms：光束收势淡出（白炽芯高光同步收束）。
StrokeDraw.prototype.drawMcSpinBeam = function (ctx, cx, cy, halfW, angFire, tc, cell, R) {
  var rOrbit = cell * 1.22, ang, tailX, tailY, len;
  this.mcCardGlow(ctx, cx, cy, halfW * 2, cell, 0.25 + 0.40 * Math.sin(mcClamp01(tc / 480) * Math.PI), cell);
  if (tc < 480) {
    var orbitA = angFire + 1.05 - (2 * Math.PI + 1.05) * mcEaseInOut(mcClamp01((tc - 30) / 450));
    if (tc < 30) orbitA = angFire + 1.05;
    this.mcGoldArc(ctx, cx, cy, rOrbit, orbitA, orbitA + 3.25, mcEaseOut(mcClamp01(tc / 100)), cell);
    // 枪身中段嵌在光环轨道上，沿切线向前甩（枪和光环一体，像风火轮甩枪）
    ang = orbitA - Math.PI * 0.55;
    len = cell * 1.36;
    var cxO = cx + Math.cos(orbitA) * rOrbit, cyO = cy + Math.sin(orbitA) * rOrbit;
    tailX = cxO - Math.cos(ang) * len * 0.48;
    tailY = cyO - Math.sin(ang) * len * 0.48;
    this.drawWeapon(ctx, 'goldSpear', tailX, tailY, ang, len, { gold: true, alpha: 1, scale: 1, cell: cell, glow: true });
  } else {
    var fade = tc < 670 ? 1 : mcClamp01(1 - (tc - 670) / 230);
    if (fade <= 0.01) return;
    var reachPx = cell * 1.72;
    var ux = Math.cos(angFire), uy = Math.sin(angFire);
    // 起点精确落在卡片矩形边缘沿发射射线的交点（不压字卡）
    var tX = Math.abs(ux) > 0.001 ? halfW / Math.abs(ux) : 99999;
    var tY = Math.abs(uy) > 0.001 ? (cell * 0.48) / Math.abs(uy) : 99999;
    var startOff = Math.min(tX, tY);
    var bx0 = cx + ux * startOff, by0 = cy + uy * startOff;
    if (R) {
      // 贴棋盘边时把光束夹在盘内；设计图的中路位置不会触发（长度仍为 1.72 格）
      var padB = cell * 0.06, maxReach = reachPx;
      if (ux > 0.001) maxReach = Math.min(maxReach, (R.x + R.w - padB - bx0) / ux);
      else if (ux < -0.001) maxReach = Math.min(maxReach, (bx0 - (R.x + padB)) / (-ux));
      if (uy > 0.001) maxReach = Math.min(maxReach, (R.y + R.h - padB - by0) / uy);
      else if (uy < -0.001) maxReach = Math.min(maxReach, (by0 - (R.y + padB)) / (-uy));
      reachPx = Math.max(0, maxReach);
    }
    var bx1 = cx + ux * (startOff + reachPx), by1 = cy + uy * (startOff + reachPx);
    // 1. 金焰外束
    this.mcGoldBeam(ctx, bx0, by0, bx1, by1, fade, 1, cell);
    // 2. 裹在光束里的大金枪（枪尾在卡缘，枪尖直指射程尽头）
    this.drawWeapon(ctx, 'goldSpear', bx0 - ux * cell * 0.1, by0 - uy * cell * 0.1, angFire, reachPx + cell * 0.05, { gold: true, alpha: fade, scale: 1, cell: cell, glow: true });
    // 3. 白炽枪芯高光
    this.mcGoldBeam(ctx, bx0, by0, bx1, by1, fade * 0.5, 0.36, cell);
    // 出枪口一圈亮金冲击环（480~560ms）
    if (tc < 560) {
      ctx.save();
      ctx.globalAlpha = (1 - (tc - 480) / 80) * 0.8;
      ctx.strokeStyle = '#fff0b8'; ctx.lineWidth = Math.max(1.6, cell * 0.04);
      mcCircle(ctx, bx0, by0, cell * (0.25 + (tc - 480) / 80 * 0.35)); ctx.stroke();
      ctx.restore();
    }
  }
};

StrokeDraw.prototype.drawSlash = function (ctx, x, y, ang, radius, p, alpha) {
  var R = Math.max(2, radius), base = ctx.globalAlpha * (alpha === undefined ? 1 : alpha);
  var a0, a1, fa = 1 - 0.55 * p, s0, s1;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.lineCap = 'round';
  // 灰底弧影（先出现、淡一些，对应原版字格底部灰色弧影）
  ctx.globalAlpha = base * 0.34 * fa;
  ctx.strokeStyle = '#8c7b65';
  ctx.lineWidth = Math.max(2.5, R * 0.15);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.96, -1.55 + p * 1.5, -0.55 + p * 1.5);
  ctx.stroke();
  // 外层淡金细弧：从上后方扫向下前方
  a0 = -2.10 + p * 2.35; a1 = a0 + 0.95;
  ctx.globalAlpha = base * 0.92 * fa;
  ctx.strokeStyle = C.goldSoft;
  ctx.lineWidth = Math.max(2.6, R * 0.15);
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.02, a0, a1);
  ctx.stroke();
  // 内层亮黄细弧：略晚一点跟上
  s0 = -1.82 + p * 2.35; s1 = s0 + 0.72;
  ctx.globalAlpha = base * 0.98 * fa;
  ctx.strokeStyle = C.goldHi;
  ctx.lineWidth = Math.max(1.8, R * 0.08);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.80, s0, s1);
  ctx.stroke();
  // 细黑斩线：回弹同帧从字内朝目标方向刺出，前 55% 生命内可见
  if (p < 0.55) {
    ctx.globalAlpha = base * 0.9 * (1 - p / 0.55);
    ctx.strokeStyle = '#241c15';
    ctx.lineWidth = Math.max(1.6, R * 0.075);
    ctx.beginPath();
    ctx.moveTo(R * 0.55, R * 0.06);
    ctx.quadraticCurveTo(R * 1.55, R * 0.12, R * 2.16, R * 0.02);
    ctx.stroke();
  }
  ctx.restore();
};

// 刘备·轩辕剑蓄力：实体剑下面加一层淡金辉光 + 剑尖光点（2026-12-23 刘备专项，只画表现）。
// 不改变 evalShot 的长度/角度/边界，只让「举剑蓄力」阶段在 GIF 里一眼可见。
StrokeDraw.prototype.drawLeapWindup = function (ctx, x, y, ang, len, alpha, p) {
  var a = Math.max(0, Math.min(1, alpha)), cos = Math.cos(ang), sin = Math.sin(ang), i, aa, rr;
  var tipX = x + cos * len * 0.98, tipY = y + sin * len * 0.98;
  var pulse = 0.55 + 0.45 * Math.sin(Math.max(0, Math.min(1, p || 0)) * Math.PI);
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.lineCap = 'round';
  // 剑身辉光（宽淡金 + 窄亮金），画在实体剑下面
  ctx.strokeStyle = 'rgba(255,214,90,0.30)';
  ctx.lineWidth = Math.max(5, len * 0.14);
  ctx.beginPath(); ctx.moveTo(x + cos * len * 0.10, y + sin * len * 0.10); ctx.lineTo(tipX, tipY); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,244,190,0.58)';
  ctx.lineWidth = Math.max(2, len * 0.045);
  ctx.beginPath(); ctx.moveTo(x + cos * len * 0.18, y + sin * len * 0.18); ctx.lineTo(tipX, tipY); ctx.stroke();
  // 剑尖光点 + 三颗上升碎光（位置固定，p 只推进角度/半径）
  ctx.fillStyle = 'rgba(255,248,205,' + (0.9 * pulse) + ')';
  ctx.beginPath(); ctx.arc(tipX, tipY, Math.max(2.2, len * 0.055 * pulse), 0, Math.PI * 2); ctx.fill();
  for (i = 0; i < 3; i++) {
    aa = -Math.PI * 0.5 + i * 2.1 + (p || 0) * 0.6;
    rr = len * (0.22 + 0.10 * i);
    ctx.fillStyle = 'rgba(255,226,130,' + (0.55 * (1 - (p || 0) * 0.4)) + ')';
    ctx.beginPath();
    ctx.arc(x + cos * len * 0.55 + Math.cos(aa) * rr, y + sin * len * 0.55 + Math.sin(aa) * rr - (p || 0) * len * 0.12,
      Math.max(1.2, len * 0.022 * (1 - (p || 0) * 0.5)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

// 刘备·跃劈落点：自上而下的竖直剑光 + 金色厚弧 + 斜向斩线 + 命中环。
// 2026-12-23 刘备专项：替代原来那圈很淡的小弧，让「轻跳下劈」在 260px 宽的 GIF 里也能读出来。
StrokeDraw.prototype.drawLeapSlash = function (ctx, tx, ty, ang, cell, p, alpha, phase) {
  var a = Math.max(0, Math.min(1, alpha));
  var prog = Math.max(0, Math.min(1, p || 0));
  var hit = phase === 'hit';
  var k = hit ? 1 : prog;
  var beamTop = ty - cell * 1.35, beamBot = ty - cell * 0.02;
  var bw = cell * (0.055 + 0.04 * k), bw2 = cell * 0.012;
  var lg = ctx.createLinearGradient(0, beamTop, 0, beamBot);
  var i, aa, rr, r0, a0, a1, sa, sl;
  ctx.save();
  ctx.globalAlpha *= a;
  // 1. 落点上方竖直剑光柱（自上而下劈下的主体）
  lg.addColorStop(0, 'rgba(255,214,90,0)');
  lg.addColorStop(0.55, 'rgba(255,226,130,' + (0.34 + 0.30 * k) + ')');
  lg.addColorStop(1, 'rgba(255,250,210,' + (0.75 + 0.20 * k) + ')');
  ctx.fillStyle = lg;
  ctx.beginPath();
  ctx.moveTo(tx - bw2, beamTop);
  ctx.lineTo(tx + bw2, beamTop);
  ctx.lineTo(tx + bw, beamBot);
  ctx.lineTo(tx - bw, beamBot);
  ctx.closePath();
  ctx.fill();
  // 2. 剑光弧（目标上方：金色厚弧 + 亮芯）
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(-0.12);
  r0 = cell * (0.42 + 0.10 * k);
  a0 = -2.5; a1 = a0 + 2.0 * k;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,190,48,' + (0.55 + 0.35 * k) + ')';
  ctx.lineWidth = Math.max(3, cell * 0.13 * (0.75 + 0.25 * k));
  ctx.beginPath(); ctx.arc(0, 0, r0, a0, a1); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,246,190,' + (0.80 + 0.20 * k) + ')';
  ctx.lineWidth = Math.max(1.6, cell * 0.055);
  ctx.beginPath(); ctx.arc(0, 0, r0 * 0.97, a0 + 0.08, a1); ctx.stroke();
  // 3. 斜向斩线（垂直于剑路穿过目标：深色描边 + 亮芯）
  sa = ang + Math.PI / 2;
  sl = cell * (0.36 + 0.26 * k);
  ctx.strokeStyle = 'rgba(60,40,16,0.65)';
  ctx.lineWidth = Math.max(3, cell * 0.075);
  ctx.beginPath();
  ctx.moveTo(-Math.cos(sa) * sl, -Math.sin(sa) * sl);
  ctx.lineTo(Math.cos(sa) * sl, Math.sin(sa) * sl);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,250,214,' + (0.70 + 0.30 * k) + ')';
  ctx.lineWidth = Math.max(1.5, cell * 0.028);
  ctx.beginPath();
  ctx.moveTo(-Math.cos(sa) * sl * 0.92, -Math.sin(sa) * sl * 0.92);
  ctx.lineTo(Math.cos(sa) * sl * 0.92, Math.sin(sa) * sl * 0.92);
  ctx.stroke();
  // 4. 命中环
  if (hit) {
    ctx.strokeStyle = 'rgba(255,226,120,0.9)';
    ctx.lineWidth = Math.max(2, cell * 0.035);
    ctx.beginPath(); ctx.arc(0, 0, cell * (0.20 + 0.45 * prog), 0, Math.PI * 2); ctx.stroke();
  }
  // 5. 沿弧的金色碎光（固定位置，不随机）
  for (i = 0; i < 7; i++) {
    aa = -2.4 + i * 0.31 + prog * 0.25;
    rr = r0 * (1.02 + (i % 3) * 0.04);
    ctx.fillStyle = 'rgba(255,238,160,' + (0.50 + 0.40 * (1 - prog)) + ')';
    ctx.beginPath();
    ctx.arc(Math.cos(aa) * rr, Math.sin(aa) * rr, Math.max(1.2, cell * 0.025 * (1 - prog * 0.5)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // 6. 落点光晕
  var rg = ctx.createRadialGradient(tx, ty, 0, tx, ty, cell * 0.55);
  rg.addColorStop(0, 'rgba(255,246,200,' + (0.45 * k) + ')');
  rg.addColorStop(1, 'rgba(255,214,90,0)');
  ctx.fillStyle = rg;
  ctx.beginPath(); ctx.arc(tx, ty, cell * 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
};

// 刘备·张翼同款普攻：目标上方落下的细长竖直金色剑气 + 金色十字痕 + 剑鸣波纹。
// 2026-12-23 二次修订：不再画大跃劈弧，按张翼普攻资料「右缘长剑后仰→自上而下竖劈剑气」实现。
StrokeDraw.prototype.drawSwordQi = function (ctx, tx, ty, ang, cell, p, alpha, phase) {
  var a = Math.max(0, Math.min(1, alpha));
  var prog = Math.max(0, Math.min(1, p || 0));
  var hit = phase === 'hit';
  var k = hit ? 1 : prog;
  // 剑气从目标上方逐段向下延伸：k=0 时只在空中一小段，k=1 时贯穿目标（自上而下竖劈）
  var top = ty - cell * 1.08, bot = ty - cell * (0.92 - 1.08 * k);
  var halfTop = Math.max(1.2, cell * 0.012);
  var halfMid = Math.max(1.8, cell * 0.085 * (0.35 + 0.65 * k));
  var halfBot = Math.max(1, cell * 0.010);
  var midY = top + (bot - top) * 0.55;
  var i, aa, rr, ring;
  ctx.save();
  ctx.globalAlpha *= a;
  // 1. 竖直剑气：上尖下细，中段略鼓，金色渐变 + 白亮芯
  var lg = ctx.createLinearGradient(0, top, 0, bot);
  lg.addColorStop(0, 'rgba(255,214,90,0)');
  lg.addColorStop(0.28, 'rgba(255,226,130,' + (0.55 + 0.35 * k) + ')');
  lg.addColorStop(0.62, 'rgba(255,248,200,' + (0.85 + 0.15 * k) + ')');
  lg.addColorStop(1, 'rgba(255,214,90,' + (0.30 * k) + ')');
  ctx.fillStyle = lg;
  ctx.beginPath();
  ctx.moveTo(tx - halfTop, top);
  ctx.quadraticCurveTo(tx - halfMid, midY, tx - halfBot, bot);
  ctx.lineTo(tx + halfBot, bot);
  ctx.quadraticCurveTo(tx + halfMid, midY, tx + halfTop, top);
  ctx.closePath();
  ctx.fill();
  // 剑气中心亮线
  ctx.strokeStyle = 'rgba(255,252,220,' + (0.75 * k) + ')';
  ctx.lineWidth = Math.max(1.2, cell * 0.018);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tx, top + cell * 0.18);
  ctx.lineTo(tx, bot - cell * 0.02);
  ctx.stroke();
  // 2. 金色十字痕（深墨描边 + 金芯），命中前后出现
  var cl = cell * (0.20 + 0.12 * k);
  ctx.strokeStyle = 'rgba(48,32,12,' + (0.55 * k) + ')';
  ctx.lineWidth = Math.max(2.4, cell * 0.055);
  ctx.beginPath();
  ctx.moveTo(tx - cl, ty); ctx.lineTo(tx + cl, ty);
  ctx.moveTo(tx, ty - cl); ctx.lineTo(tx, ty + cl);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,242,170,' + (0.95 * k) + ')';
  ctx.lineWidth = Math.max(1.4, cell * 0.022);
  ctx.beginPath();
  ctx.moveTo(tx - cl * 0.88, ty); ctx.lineTo(tx + cl * 0.88, ty);
  ctx.moveTo(tx, ty - cl * 0.88); ctx.lineTo(tx, ty + cl * 0.88);
  ctx.stroke();
  // 3. 剑鸣波纹：两圈细金环向外扩散
  for (ring = 0; ring < 2; ring++) {
    rr = cell * (0.24 + 0.34 * k + ring * 0.16);
    ctx.strokeStyle = 'rgba(255,226,120,' + ((0.70 - ring * 0.22) * k) + ')';
    ctx.lineWidth = Math.max(1.4, cell * (0.028 - ring * 0.007));
    ctx.beginPath();
    ctx.arc(tx, ty, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 4. 十字四角的短碎光（固定位置，不随机）
  for (i = 0; i < 4; i++) {
    aa = i * Math.PI / 2 + Math.PI / 4;
    ctx.fillStyle = 'rgba(255,238,160,' + (0.80 * k) + ')';
    ctx.beginPath();
    ctx.arc(tx + Math.cos(aa) * cell * (0.28 + 0.16 * k), ty + Math.sin(aa) * cell * (0.28 + 0.16 * k),
      Math.max(1.2, cell * 0.022 * k), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

// 刘备·原版张翼同款普攻：长剑留在卡片朝向目标的一侧，剑尖向下斜扫，
// 拖出一道金色龙形剑气（粗橙金身 + 亮金芯 + 龙首卷曲），命中目标时再加金色弧光与碎光。
// 2026-12-23 三次修订：依据 20261222 实机录像 e46e 约 12.0–13.0s 的紫色「张 翼」一手帧。
StrokeDraw.prototype.drawSwordDragon = function (ctx, ax, ay, startAng, curAng, len, tx, ty, cell, p, alpha) {
  var a = Math.max(0, Math.min(1, alpha));
  var prog = Math.max(0, Math.min(1, p || 0));
  var N = 12, pts = [], ws = [], pts2 = [], ws2 = [], i, t, ang, r, off, x, y;
  var tipX, tipY, hx, hy, q;
  ctx.save();
  ctx.globalAlpha *= a;
  // 1. 龙身：沿剑尖扫过的弧线，由粗到细；垂直方向加一点弯曲，避免像直棍
  for (i = 0; i <= N; i++) {
    t = i / N;
    ang = startAng + (curAng - startAng) * t;
    r = len * (0.90 - 0.05 * t);
    off = Math.sin(t * Math.PI) * cell * 0.12;
    x = ax + Math.cos(ang) * r - Math.sin(ang) * off;
    y = ay + Math.sin(ang) * r + Math.cos(ang) * off;
    pts.push([x, y]); ws.push(cell * (0.085 * (1 - t * 0.65) + 0.012));
    pts2.push([x, y]); ws2.push(cell * (0.040 * (1 - t * 0.50) + 0.006));
  }
  fillVariableStroke(ctx, pts, ws, 'rgba(255,170,35,0.58)');
  fillVariableStroke(ctx, pts2, ws2, 'rgba(255,244,175,0.95)');
  // 2. 龙首：从当前剑尖卷出一小段，带两只角和一只深色眼
  tipX = ax + Math.cos(curAng) * len * 0.88;
  tipY = ay + Math.sin(curAng) * len * 0.88;
  hx = tipX + Math.cos(curAng + 1.2) * cell * 0.20;
  hy = tipY + Math.sin(curAng + 1.2) * cell * 0.20;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,196,50,0.95)';
  ctx.lineWidth = Math.max(2, cell * 0.075);
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.quadraticCurveTo(tipX + cell * 0.16, tipY + cell * 0.02, hx, hy);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,226,100,0.95)';
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx - cell * 0.055, hy - cell * 0.085);
  ctx.lineTo(hx - cell * 0.02, hy + cell * 0.09);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5a3208';
  ctx.beginPath();
  ctx.arc(hx - cell * 0.012, hy - cell * 0.012, Math.max(1, cell * 0.014), 0, Math.PI * 2);
  ctx.fill();
  // 3. 命中金色弧光：目标附近一道亮金月牙 + 细亮芯
  q = Math.max(0, Math.min(1, (prog - 0.35) / 0.65));
  if (q > 0) {
    ctx.strokeStyle = 'rgba(255,214,74,' + (0.90 * q) + ')';
    ctx.lineWidth = Math.max(2.5, cell * 0.12 * q);
    ctx.beginPath();
    ctx.arc(tx, ty, cell * (0.28 + 0.16 * q), curAng - 1.15, curAng + 1.15);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,250,210,' + (0.95 * q) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.045);
    ctx.beginPath();
    ctx.arc(tx, ty, cell * (0.25 + 0.14 * q), curAng - 0.95, curAng + 0.95);
    ctx.stroke();
    // 四颗固定位置的金色碎光
    for (i = 0; i < 4; i++) {
      ang = curAng + (i - 1.5) * 0.42;
      ctx.fillStyle = 'rgba(255,238,160,' + (0.85 * q) + ')';
      ctx.beginPath();
      ctx.arc(tx + Math.cos(ang) * cell * (0.30 + 0.18 * q), ty + Math.sin(ang) * cell * (0.30 + 0.18 * q),
        Math.max(1.2, cell * 0.022 * q), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
};

// 锤落点冲击环 + 碎土 + 插地尘点（画面层，确定性）
StrokeDraw.prototype.drawImpact = function (ctx, x, y, r, p, alpha) {
  var i, a, rr0, rr1;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = 'rgba(90,72,50,' + (0.85 * (1 - p)) + ')';
  ctx.lineWidth = Math.max(2, r * 0.14 * (1 - p));
  ctx.beginPath();
  ctx.arc(x, y, r * 0.9 * p + r * 0.2, 0, Math.PI * 2);
  ctx.stroke();
  for (i = 0; i < 5; i++) {
    a = i * Math.PI * 0.4 + 0.4;
    rr0 = r * (0.25 + p * 0.75);
    rr1 = rr0 + r * 0.3 * (1 - p);
    ctx.lineWidth = Math.max(1.5, r * 0.08);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * rr0, y + Math.sin(a) * rr0 * 0.7);
    ctx.lineTo(x + Math.cos(a) * rr1, y + Math.sin(a) * rr1 * 0.7 - r * 0.18 * p);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(110,92,66,' + (0.65 * (1 - p)) + ')';
  for (i = 0; i < 4; i++) {
    a = i * Math.PI * 0.5 + 0.8;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.55 * p, y + Math.sin(a) * r * 0.32 * p - r * 0.22 * (1 - p), r * 0.085 * (1 - p * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

// 2026-12-24 关羽技能的金色「关」字（金红渐变 + 深墨描边）
StrokeDraw.prototype.drawGuanyuGlyph = function (ctx, x, y, size, alpha) {
  var fs = Math.max(10, Math.round(size)), g;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  ctx.font = 'bold ' + fs + 'px "STXingkai","Kaiti SC","KaiTi",serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (ctx.createLinearGradient) {
    g = ctx.createLinearGradient(x, y - fs * 0.5, x, y + fs * 0.5);
    g.addColorStop(0, '#fff4b8'); g.addColorStop(0.5, '#f2c23e'); g.addColorStop(1, '#c9861c');
    ctx.fillStyle = g;
  } else ctx.fillStyle = '#f2c23e';
  ctx.strokeStyle = '#5a3a10';
  ctx.lineWidth = Math.max(2, fs * 0.075);
  ctx.lineJoin = 'round';
  ctx.strokeText('关', x, y);
  ctx.fillText('关', x, y);
  ctx.restore();
};

// ---------- 2026-12-25 黄忠专项设计图部件（74 号方案，用户确认落地） ----------
// 移植 .workbuddy/shots/huangzhong-overlay.js 的落日弓 / 金箭 / 橙球爆 / 小火苗，
// 保证游戏内渲染与三组动态对比设计图逐帧一致（E01~E18 避坑自查见 74 号）。
function hzClamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function hzClamp01(v) { return hzClamp(v, 0, 1); }
function hzLerp(a, b, t) { return a + (b - a) * t; }
function hzEaseOut(t) { t = hzClamp01(t); return 1 - (1 - t) * (1 - t); }
function hzEaseIn(t) { t = hzClamp01(t); return t * t; }
function hzEaseInOut(t) { t = hzClamp01(t); return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); }
function hzCircle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2); }

// 落日弓：局部坐标原点＝握把（卡左缘外），+x＝射击方向；pull 0..1，len 弓长像素
function paintLuoriBow(ctx, len, pull, showArrow) {
  if (len < 4) return;
  var half = len * 0.5, bend = len * (0.16 + 0.14 * pull), tw = Math.max(2.2, len * 0.055);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // 弓臂：金棕外缘 + 亮金内芯，两端向射击方向弯曲（反曲长弓）
  ctx.strokeStyle = 'rgba(110,66,14,0.85)'; ctx.lineWidth = tw * 1.9;
  ctx.beginPath();
  ctx.moveTo(-bend, -half);
  ctx.quadraticCurveTo(len * 0.18, -half * 0.45, len * 0.10, 0);
  ctx.quadraticCurveTo(len * 0.18, half * 0.45, -bend, half);
  ctx.stroke();
  ctx.strokeStyle = '#f2c247'; ctx.lineWidth = tw;
  ctx.beginPath();
  ctx.moveTo(-bend, -half);
  ctx.quadraticCurveTo(len * 0.18, -half * 0.45, len * 0.10, 0);
  ctx.quadraticCurveTo(len * 0.18, half * 0.45, -bend, half);
  ctx.stroke();
  // 弓梢金叶
  ctx.fillStyle = '#ffe182'; ctx.strokeStyle = '#7b4f10'; ctx.lineWidth = Math.max(0.8, tw * 0.28);
  [-1, 1].forEach(function (s) {
    ctx.beginPath();
    ctx.moveTo(-bend, s * half);
    ctx.lineTo(-bend - len * 0.10, s * (half + len * 0.055));
    ctx.lineTo(-bend + len * 0.035, s * (half + len * 0.015));
    ctx.closePath(); ctx.fill(); ctx.stroke();
  });
  // 弓弦：拉满时成 V 形，弦扣往回拉，搭箭在弦扣
  var nock = -bend * (0.25 + 1.15 * pull);
  ctx.strokeStyle = 'rgba(70,46,18,0.92)'; ctx.lineWidth = Math.max(1, tw * 0.28);
  ctx.beginPath(); ctx.moveTo(-bend, -half); ctx.lineTo(nock, 0); ctx.lineTo(-bend, half); ctx.stroke();
  // 搭箭（拉弓期可见）
  if (showArrow) {
    ctx.strokeStyle = '#5a3a12'; ctx.lineWidth = Math.max(1.4, tw * 0.42);
    ctx.beginPath(); ctx.moveTo(nock, 0); ctx.lineTo(len * 0.62, 0); ctx.stroke();
    ctx.fillStyle = '#ffd85a'; ctx.strokeStyle = '#7b4f10'; ctx.lineWidth = Math.max(0.7, tw * 0.2);
    ctx.beginPath(); ctx.moveTo(len * 0.62, 0); ctx.lineTo(len * 0.50, -tw * 0.9);
    ctx.lineTo(len * 0.52, 0); ctx.lineTo(len * 0.50, tw * 0.9); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// 金箭：局部坐标箭尾为原点、沿 +x 延伸 len；big=true 为贯日巨箭
function paintGoldArrow(ctx, len, big) {
  if (len <= 2) return;
  var w = Math.max(2.4, len * (big ? 0.11 : 0.05)), headL = len * (big ? 0.36 : 0.24);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // 高反差暗底描边（土黄棋盘上不糊）
  ctx.strokeStyle = 'rgba(255,228,126,0.55)'; ctx.lineWidth = w * 2.1;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len - headL * 0.4, 0); ctx.stroke();
  ctx.strokeStyle = '#5a3a12'; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len - headL * 0.55, 0); ctx.stroke();
  ctx.strokeStyle = '#ffd86a'; ctx.lineWidth = Math.max(1, w * 0.45);
  ctx.beginPath(); ctx.moveTo(len * 0.04, -w * 0.18); ctx.lineTo(len - headL * 0.6, -w * 0.18); ctx.stroke();
  // 尾羽（两片小金羽）
  ctx.fillStyle = '#f0c24a'; ctx.strokeStyle = '#6c4412'; ctx.lineWidth = Math.max(0.7, w * 0.2);
  [-1, 1].forEach(function (s) {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len * 0.10, s * w * 1.6);
    ctx.lineTo(len * 0.20, s * w * 0.5); ctx.closePath(); ctx.fill(); ctx.stroke();
  });
  // 叶形金箭头
  var hx = len - headL;
  var gr = ctx.createLinearGradient(hx, -headL * 0.3, len, headL * 0.3);
  gr.addColorStop(0, '#d99318'); gr.addColorStop(0.55, '#ffe06a'); gr.addColorStop(1, '#fff9d8');
  ctx.fillStyle = gr; ctx.strokeStyle = '#6b450c'; ctx.lineWidth = Math.max(0.9, w * 0.28);
  ctx.beginPath(); ctx.moveTo(hx, -w * 0.9);
  ctx.quadraticCurveTo(len - headL * 0.25, -headL * 0.38, len, 0);
  ctx.quadraticCurveTo(len - headL * 0.25, headL * 0.38, hx, w * 0.9);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

// 橙色命中爆（对齐原版一手帧的橙球火点 + 少量白烟，不做黑色波浪条纹，守 E11）
StrokeDraw.prototype.drawOrangeBurst = function (ctx, x, y, e, scale) {
  if (e <= 0.01) return;
  var r = (10 + 15 * hzEaseOut(e)) * scale;
  ctx.save(); ctx.globalAlpha *= hzClamp01(1.15 - e);
  var gr = ctx.createRadialGradient(x, y, 1, x, y, r * 1.5);
  gr.addColorStop(0, 'rgba(255,250,210,0.95)'); gr.addColorStop(0.35, 'rgba(255,168,48,0.85)');
  gr.addColorStop(0.72, 'rgba(214,92,24,0.45)'); gr.addColorStop(1, 'rgba(214,92,24,0)');
  ctx.fillStyle = gr; hzCircle(ctx, x, y, r * 1.5); ctx.fill();
  for (var i = 0; i < 3; i++) {
    var a = -Math.PI * 0.75 + i * 0.62, d = (4 + 10 * e) * scale;
    ctx.fillStyle = i === 1 ? 'rgba(255,205,92,0.95)' : 'rgba(240,126,34,0.92)';
    ctx.strokeStyle = 'rgba(132,64,14,0.65)'; ctx.lineWidth = Math.max(0.6, scale);
    hzCircle(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, (3.4 + 1.5 * (1 - e)) * scale); ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,252,240,0.65)';
  for (i = 0; i < 2; i++) {
    hzCircle(ctx, x + (i ? 9 : -8) * scale * e, y - (8 + 6 * e) * scale, (2.4 + 2 * e) * scale); ctx.fill();
  }
  ctx.restore();
};

// 低调小火苗（仅对天散射命中点用，无文字徽章）
StrokeDraw.prototype.drawSmallFlame = function (ctx, x, y, alpha) {
  if (alpha <= 0.01) return;
  ctx.save(); ctx.globalAlpha *= alpha * 0.75;
  ctx.fillStyle = '#f28a2e';
  ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.quadraticCurveTo(x - 4, y - 6, x, y - 10);
  ctx.quadraticCurveTo(x + 4, y - 6, x + 3, y); ctx.closePath(); ctx.fill();
  ctx.restore();
};

// 黄忠普攻（ha_huangzhong，640ms / 命中 470ms）：同原版黄忠一手 20 帧——
// 完整两字卡静止不跃起 → 卡左缘落日弓拉 V 弦 → 朝左射单箭 → 橙球爆 + 白烟 → 弓回位。
StrokeDraw.prototype.drawHuangzhongAttack = function (ctx, an, tt, cell, R) {
  var bowX = layout.px(R, an.cx) - cell * 0.98, bowY = layout.py(R, an.cy) + cell * 0.08;
  var ang = Math.PI; // 敌军从左侧路径来，一律朝左（E02）
  var pull = 0, bowAlpha = 0, arrow = null, hitE = -1;
  var pxTx = layout.px(R, an.x2), pyTy = layout.py(R, an.y2);
  if (tt < 90) { bowAlpha = 0.35 + 0.65 * (tt / 90); pull = 0.05; }
  else if (tt < 280) { bowAlpha = 1; pull = hzEaseOut((tt - 90) / 190); }
  else if (tt < 320) { bowAlpha = 1; pull = 1 - (tt - 280) / 40; }
  else if (tt < 470) { bowAlpha = 1 - (tt - 320) / 150; pull = 0; }
  else { bowAlpha = hzClamp01(1 - (tt - 470) / 170); pull = 0; }
  if (tt >= 320 && tt < 550) {
    var fp = hzClamp01((tt - 320) / 150);
    var sx = bowX - cell * 0.15, sy = bowY;
    arrow = { x: hzLerp(sx, pxTx - cell * 0.35, fp), y: hzLerp(sy, pyTy, fp),
      len: cell * 0.42, alpha: tt < 470 ? 1 : hzClamp01(1 - (tt - 470) / 80) };
  }
  if (tt >= 470) hitE = hzClamp01((tt - 470) / 170);
  ctx.save();
  ctx.globalAlpha *= bowAlpha;
  ctx.translate(bowX, bowY); ctx.rotate(ang);
  paintLuoriBow(ctx, cell * 1.12, pull, pull > 0.05);
  ctx.restore();
  if (arrow) {
    ctx.save(); ctx.globalAlpha *= arrow.alpha;
    ctx.translate(arrow.x, arrow.y); ctx.rotate(ang);
    paintGoldArrow(ctx, arrow.len, false);
    ctx.restore();
  }
  if (hitE >= 0 && hitE < 1) this.drawOrangeBurst(ctx, pxTx, pyTy, hitE, 1.18);
};

// 黄忠主动技能「对天散射」（74 号设计图）：起手 0-180ms 卡左缘金弓上举 + 金色箭气上冲引线；
// 每个目标 3 支火箭（t0=180, tHit=360，按目标组 delay i*45ms），自上方右斜落 + 橙爆/小火苗。
StrokeDraw.prototype.drawSkyScatter = function (ctx, s, cell, R, an) {
  var t = s.clock || 0, seg = an.seg === undefined ? 0 : an.seg;
  var j = ((seg % 3) + 3) % 3;
  var tx = layout.px(R, an.x2), ty = layout.py(R, an.y2);
  var bx = layout.px(R, an.cx) - cell * 0.95, by = layout.py(R, an.cy) + cell * 0.02;
  var t0 = 180, tHit = 360;
  // 每组首支箭带起手金弓上举与冲天箭气引线（原点来自卡面，不悬空，E04）
  if (j === 0 && t < 260) {
    var a0 = t < 180 ? hzEaseOut(t / 180) : hzClamp01(1 - (t - 180) / 80);
    ctx.save(); ctx.globalAlpha *= a0;
    ctx.translate(bx, by); ctx.rotate(Math.PI - 0.28);
    paintLuoriBow(ctx, cell * 1.10, a0, a0 > 0.05);
    ctx.restore();
    ctx.save(); ctx.globalAlpha *= a0 * 0.55;
    var up = ctx.createLinearGradient(bx, by, bx + cell * 0.9, by - cell * 2.4);
    up.addColorStop(0, 'rgba(255,224,110,0.9)'); up.addColorStop(1, 'rgba(255,224,110,0)');
    ctx.strokeStyle = up; ctx.lineWidth = Math.max(2, cell * 0.035); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + cell * 0.2, by - cell * 1.3, bx + cell * 0.9, by - cell * 2.4);
    ctx.stroke(); ctx.restore();
  }
  if (t < t0 || t > tHit + 320) return;
  var ex = tx + (j - 1) * cell * 0.16, ey = ty;
  var sx = tx + cell * (0.55 + j * 0.16), sy = ty - cell * (2.10 + j * 0.22);
  var ang = Math.atan2(ey - sy, ex - sx), len = cell * 0.30;
  if (t <= tHit) {
    var p = hzEaseIn((t - t0) / (tHit - t0));
    var x0 = hzLerp(sx, ex, p), y0 = hzLerp(sy, ey, p);
    ctx.save(); ctx.globalAlpha *= 0.95;
    ctx.translate(x0 - Math.cos(ang) * len, y0 - Math.sin(ang) * len); ctx.rotate(ang);
    paintGoldArrow(ctx, len, false);
    ctx.restore();
    // 橙红焰尾（不堆黑条纹）
    ctx.save(); ctx.globalAlpha *= 0.55; ctx.strokeStyle = '#f28a2e';
    ctx.lineWidth = Math.max(1.5, cell * 0.025);
    ctx.beginPath();
    ctx.moveTo(x0 - Math.cos(ang) * len * 0.85, y0 - Math.sin(ang) * len * 0.85);
    ctx.lineTo(x0 - Math.cos(ang) * len * 2.2, y0 - Math.sin(ang) * len * 2.2);
    ctx.stroke(); ctx.restore();
  } else {
    var e = hzClamp01((t - tHit) / 320);
    if (j === 1) this.drawOrangeBurst(ctx, ex, ey, e, 0.90);
    else if (e < 0.55) this.drawSmallFlame(ctx, ex + (j - 1) * 6, ey, 1 - e / 0.55);
  }
};

// 黄忠专武「贯日箭」（74 号设计图）：0-450ms 拉满蓄力（仅弓身外沿淡金光晕，不改卡框/武器形体）；
// 450-620ms 粗大金色巨箭贯穿至射程末端 x2,y2（3000 硬裁切）；620-900ms 金线淡出 + 各命中点橙爆。
StrokeDraw.prototype.drawGuanjian = function (ctx, s, cell, R, an) {
  var t = s.clock || 0;
  var bx = layout.px(R, s.x1) - cell * 0.98, by = layout.py(R, s.y1) + cell * 0.08;
  var endX = layout.px(R, s.x2), endY = layout.py(R, s.y2);
  var ang = Math.atan2(endY - by, endX - bx);
  var ux = Math.cos(ang), uy = Math.sin(ang);
  var pull = 0, bowAlpha = 0, isBig = false;
  if (t < 450) { bowAlpha = 1; pull = hzEaseInOut(t / 450); isBig = true; }
  else if (t < 620) { bowAlpha = hzClamp01(1 - (t - 450) / 170); pull = 1 - (t - 450) / 170; }
  else { bowAlpha = hzClamp01(1 - (t - 620) / 220); pull = 0; }
  // 蓄力期：弓身外侧淡金光晕（只作用武器外沿，不改卡框、不改武器形态，守 E10）
  if (t < 450 && pull > 0.25) {
    ctx.save(); ctx.globalAlpha = 0.20 + 0.35 * pull;
    var gr = ctx.createRadialGradient(bx, by, 2, bx, by, cell * (0.45 + 0.25 * pull));
    gr.addColorStop(0, 'rgba(255,228,120,0.75)'); gr.addColorStop(1, 'rgba(255,228,120,0)');
    ctx.fillStyle = gr; hzCircle(ctx, bx, by, cell * (0.45 + 0.25 * pull)); ctx.fill(); ctx.restore();
  }
  ctx.save(); ctx.globalAlpha *= bowAlpha;
  ctx.translate(bx, by); ctx.rotate(ang);
  paintLuoriBow(ctx, cell * (isBig ? 1.28 : 1.12), pull, pull > 0.05);
  ctx.restore();
  if (t >= 450 && t < 620) {
    var fp = hzEaseOut((t - 450) / 170);
    var tipX = hzLerp(bx, endX, fp), tipY = hzLerp(by, endY, fp);
    var bigLen = Math.max(2, Math.sqrt((tipX - bx) * (tipX - bx) + (tipY - by) * (tipY - by)));
    ctx.save();
    ctx.translate(bx, by); ctx.rotate(ang);
    paintGoldArrow(ctx, bigLen, true);
    ctx.restore();
    // 巨箭外侧金色流光（单束粗光，不刷屏）
    ctx.save(); ctx.globalAlpha = 0.42;
    var lg = ctx.createLinearGradient(bx, by, tipX, tipY);
    lg.addColorStop(0, 'rgba(255,226,120,0.85)'); lg.addColorStop(1, 'rgba(255,226,120,0)');
    ctx.strokeStyle = lg; ctx.lineWidth = Math.max(2, cell * 0.06);
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tipX, tipY); ctx.stroke(); ctx.restore();
  }
  if (t >= 620) {
    var e = hzClamp01((t - 620) / 280);
    var lineAlpha = hzClamp01(1 - e * 1.6);
    if (lineAlpha > 0.01) {
      ctx.save(); ctx.globalAlpha = lineAlpha * 0.85;
      var bg = ctx.createLinearGradient(bx, by, endX, endY);
      bg.addColorStop(0, 'rgba(255,236,150,0.85)'); bg.addColorStop(0.6, 'rgba(255,196,68,0.75)');
      bg.addColorStop(1, 'rgba(255,196,68,0)');
      ctx.strokeStyle = bg; ctx.lineWidth = Math.max(2, cell * 0.09); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(endX, endY); ctx.stroke(); ctx.restore();
    }
    var pts = an.pts || null;
    if (pts) {
      for (var i = 0; i < pts.length; i++) {
        this.drawOrangeBurst(ctx, layout.px(R, pts[i][0]), layout.py(R, pts[i][1]), e, 1.18);
      }
    }
  }
};

// 2026-12-22 原版 12 将独立分镜绘制（见 60 号 §5.4）。
// 只画动作语义与墨/金特效，不放大实体兵器体量；所有半径按格宽 cell 归一化，遵守 bounds。
// 2026-12-24：sx/sy 为动画起点（张飞/关羽卡面中心）像素坐标；s.clock 为真实毫秒时钟。
StrokeDraw.prototype.drawHeroSkill = function (ctx, kind, x, y, tx, ty, s, cell, sx, sy, an, cx, cy) {
  var r = cell * Math.min(0.8, (s.r || 0) / 1000), i, a, ang, len, w;
  ctx.save();
  ctx.globalAlpha *= s.alpha;
  // 2026-12-26 v3 新技能（13 将主动 + 武器技能）交给 render/v3-skills.js；an / cx / cy 是牌面信息（牌心像素），老分镜不用
  if (V3.KINDS[kind]) { V3.draw(ctx, this, kind, x, y, tx, ty, s, cell, sx, sy, an, cx, cy); ctx.restore(); return; }
  if (kind === 'qiji') {
    // 赵云·七进七出：银白幻象枪影 + 半透明「赵」字分身，沿突进方向
    ang = Math.atan2(ty - s.y, tx - s.x);
    len = cell * 0.52;
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(ang);
    ctx.fillStyle = 'rgba(120,132,158,0.42)';
    ctx.font = Math.round(cell * 0.42) + 'px "STXingkai","Kaiti SC","KaiTi",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('赵', -len * 0.25, 0);
    ctx.strokeStyle = '#dfe6f2'; ctx.lineWidth = Math.max(1.6, cell * 0.032);
    ctx.beginPath(); ctx.moveTo(-len * 0.45, 0); ctx.lineTo(len * 0.55, 0); ctx.stroke();
    ctx.fillStyle = '#f5f8ff';
    ctx.beginPath(); ctx.moveTo(len * 0.72, 0); ctx.lineTo(len * 0.42, -cell * 0.055); ctx.lineTo(len * 0.42, cell * 0.055); ctx.closePath(); ctx.fill();
    ctx.restore();
  } else if (kind === 'roar') {
    // 张飞/关平·大喝：三道同心声波纹（墨金交替），半径 ≤0.8 格
    for (i = 0; i < 3; i++) {
      w = r * (0.42 + i * 0.29);
      if (w <= 0) continue;
      ctx.strokeStyle = i === 1 ? 'rgba(242,194,62,0.75)' : 'rgba(36,28,21,0.62)';
      ctx.lineWidth = Math.max(1.4, cell * (0.045 - i * 0.008) * (1 - s.p * 0.55));
      ctx.beginPath();
      ctx.arc(x, y, w, -Math.PI * 0.85, Math.PI * 0.85);
      ctx.stroke();
    }
  } else if (kind === 'leapslash') {
    // 关羽/张翼·跳斩：落地扇形青龙刀气 + 下劈墨痕
    ang = Math.atan2(ty - y, tx - x);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    if (s.phase === 'slash') {
      ctx.fillStyle = 'rgba(72,120,104,0.28)';
      ctx.strokeStyle = 'rgba(36,28,21,0.85)';
      ctx.lineWidth = Math.max(1.8, cell * 0.04);
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, -0.85, 0.85);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#8fb8a8';
      ctx.lineWidth = Math.max(1.4, cell * 0.024);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, -0.78, 0.78); ctx.stroke();
    } else {
      // 跃起期：字卡上方短刀光预备
      ctx.strokeStyle = 'rgba(242,194,62,0.7)';
      ctx.lineWidth = Math.max(1.5, cell * 0.03);
      ctx.beginPath(); ctx.moveTo(-cell * 0.25, -cell * 0.35); ctx.lineTo(cell * 0.25, -cell * 0.35); ctx.stroke();
    }
    ctx.restore();
  } else if (kind === 'rocket') {
    // 黄忠·火箭烈：细墨杆 + 橙红焰头 + 火焰尾，竖直下落
    len = cell * 0.42;
    ctx.strokeStyle = '#2b2118'; ctx.lineWidth = Math.max(1.6, cell * 0.028);
    ctx.beginPath(); ctx.moveTo(x, y - len * 0.55); ctx.lineTo(x, y + len * 0.45); ctx.stroke();
    ctx.fillStyle = '#e05a2b';
    ctx.beginPath(); ctx.moveTo(x, y + len * 0.72); ctx.lineTo(x - cell * 0.055, y + len * 0.35); ctx.lineTo(x + cell * 0.055, y + len * 0.35); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(242,158,60,0.72)';
    ctx.beginPath(); ctx.moveTo(x, y - len * 0.55); ctx.lineTo(x - cell * 0.05, y - len * 0.95); ctx.lineTo(x + cell * 0.05, y - len * 0.95); ctx.closePath(); ctx.fill();
  } else if (kind === 'holy') {
    // 刘备·圣剑：天降金剑 + 十字光裂（一柄实体，不做全屏大剑）
    len = cell * 0.78;
    ctx.strokeStyle = 'rgba(242,194,62,0.55)';
    ctx.lineWidth = Math.max(1.5, cell * 0.035);
    ctx.beginPath(); ctx.moveTo(x, y - len * 0.9); ctx.lineTo(x, y + len * 0.35); ctx.stroke();
    ctx.fillStyle = '#f2c23e';
    ctx.beginPath(); ctx.moveTo(x, y + cell * 0.28); ctx.lineTo(x - cell * 0.075, y - cell * 0.12); ctx.lineTo(x + cell * 0.075, y - cell * 0.12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#8a621a'; ctx.lineWidth = Math.max(1.5, cell * 0.03);
    ctx.beginPath(); ctx.moveTo(x - cell * 0.2, y - cell * 0.12); ctx.lineTo(x + cell * 0.2, y - cell * 0.12); ctx.stroke();
    if (s.phase === 'impact') {
      ctx.strokeStyle = 'rgba(255,210,74,0.8)';
      ctx.lineWidth = Math.max(1.4, cell * 0.024);
      ctx.beginPath(); ctx.moveTo(x - r * 0.7, y); ctx.lineTo(x + r * 0.7, y); ctx.stroke();
    }
  } else if (kind === 'swordrain') {
    // 黄祖·箭雨：3 支密集细墨箭，无火无击退
    for (i = -1; i <= 1; i++) {
      var ax = x + i * cell * 0.12, ay = y + Math.abs(i) * cell * 0.08;
      ctx.strokeStyle = 'rgba(36,28,21,0.82)'; ctx.lineWidth = Math.max(1.3, cell * 0.022);
      ctx.beginPath(); ctx.moveTo(ax, ay - cell * 0.3); ctx.lineTo(ax, ay + cell * 0.16); ctx.stroke();
      ctx.fillStyle = '#241c15';
      ctx.beginPath(); ctx.moveTo(ax, ay + cell * 0.25); ctx.lineTo(ax - cell * 0.035, ay + cell * 0.12); ctx.lineTo(ax + cell * 0.035, ay + cell * 0.12); ctx.closePath(); ctx.fill();
    }
  } else if (kind === 'slowAll') {
    // 2026-12-23 v0.6.21 新设计 7 个技能分镜
    // 刘备·仁德：四层蓝色仁德波 + 内圈淡蓝辉光 + 八颗冰蓝减速碎光（半径 ≤0.9 格，格宽归一化）。
    // 2026-12-23 刘备专项：加粗/加亮，让源格的仁德波在 GIF 里比原来更清楚。
    var sr = Math.max(0, r);
    var sfade = 1 - (s.p || 0) * 0.55;
    if (sr > 1) {
      ctx.fillStyle = 'rgba(93,159,214,' + (0.12 * sfade) + ')';
      ctx.beginPath(); ctx.arc(x, y, sr * 0.95, 0, Math.PI * 2); ctx.fill();
    }
    for (i = 0; i < 4; i++) {
      w = sr * (0.34 + i * 0.20);
      if (w <= 0) continue;
      ctx.strokeStyle = i === 1 ? 'rgba(160,220,255,0.92)' : 'rgba(74,127,181,0.72)';
      ctx.lineWidth = Math.max(1.6, cell * (0.058 - i * 0.009) * (1 - (s.p || 0) * 0.45));
      ctx.beginPath(); ctx.arc(x, y, w, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(160,215,250,' + (0.80 * sfade) + ')';
    for (i = 0; i < 8; i++) {
      a = i * Math.PI / 4 + (s.p || 0) * 1.1;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * sr * (0.55 + (i % 3) * 0.12), y + Math.sin(a) * sr * (0.55 + (i % 3) * 0.12),
        Math.max(1.5, cell * 0.035 * (1 - (s.p || 0) * 0.5)), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'warlordKill') {
    // 2026-12-24 关羽「单骑」技能分镜：
    //   0-260 卡面绿光 + 寒光/僵直波从关羽卡面扩散 + 青龙偃月刀带「关」字出鞘
    //   260-620 金「关」拖青龙刀直取武将（穿过僵直小兵）
    //   620-1260 回马偃月斩：绕目标卷斩大月牙 + 关字 + 红色斩印（不再显示血量%提示）
    var gck = s.clock === undefined ? 0 : s.clock;
    var gsx = sx === undefined ? x : sx, gsy = sy === undefined ? y : sy;
    var gAng = Math.atan2(ty - gsy, tx - gsx);
    var gCg = Math.max(0, 1 - Math.abs(gck - 150) / 320);
    if (gCg > 0.02) {
      ctx.save();
      ctx.globalAlpha *= 0.42 * gCg;
      ctx.strokeStyle = '#5fd38a';
      ctx.lineWidth = Math.max(2, cell * 0.07);
      roundRect(ctx, gsx - cell * 0.96, gsy - cell * 0.46, cell * 1.92, cell * 0.92, cell * 0.14);
      ctx.stroke();
      ctx.restore();
    }
    if (gck < 260) {
      var gfw = Math.max(0, Math.min(1, gck / 260));
      ctx.save();
      ctx.globalAlpha *= Math.min(1, 0.86 * (1 - gfw * 0.55));
      ctx.strokeStyle = 'rgba(178,238,218,0.9)';
      ctx.lineWidth = Math.max(1.6, cell * 0.05 * (1 - gfw * 0.45));
      ctx.beginPath(); ctx.arc(gsx, gsy, cell * (0.42 + gfw * 1.35), 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(242,194,62,0.58)';
      ctx.lineWidth = Math.max(1.3, cell * 0.032);
      ctx.beginPath(); ctx.arc(gsx, gsy, cell * (0.28 + gfw * 0.95), 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      if (gck >= 100) {
        var ggp = Math.max(0, Math.min(1, (gck - 100) / 160));
        ctx.save();
        ctx.translate(gsx, gsy); ctx.rotate(gAng);
        this.drawWeapon(ctx, 'qinglong', -cell * 0.4, 0, -0.16, cell * 1.05 * (0.5 + 0.5 * ggp), { gold: true, alpha: 0.92, cell: cell, hero: true, tone: '#3f9a52' });
        ctx.restore();
        ctx.save();
        ctx.translate(gsx, gsy);
        var gsc = 0.68 + 0.32 * geom.easeOut(ggp);
        ctx.scale(gsc, gsc);
        this.drawGuanyuGlyph(ctx, 0, 0, cell * 0.60, 0.96);
        ctx.restore();
      }
    } else if (gck < 620) {
      var gdq = Math.max(0, Math.min(1, (gck - 260) / 360));
      var gux = Math.cos(gAng), guy = Math.sin(gAng);
      ctx.save();
      ctx.globalAlpha *= 0.88;
      if (ctx.createLinearGradient) {
        var gtg = ctx.createLinearGradient(gsx, gsy, x, y);
        gtg.addColorStop(0, 'rgba(95,211,138,0)');
        gtg.addColorStop(0.55, 'rgba(95,211,138,0.55)');
        gtg.addColorStop(1, 'rgba(255,224,120,0.9)');
        ctx.strokeStyle = gtg;
      } else ctx.strokeStyle = 'rgba(120,220,160,0.75)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(2.5, cell * 0.11);
      ctx.beginPath();
      ctx.moveTo(gsx + (x - gsx) * Math.max(0, gdq - 0.42), gsy + (y - gsy) * Math.max(0, gdq - 0.42));
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(242,194,62,0.5)';
      ctx.lineWidth = Math.max(1.4, cell * 0.04);
      ctx.beginPath();
      ctx.moveTo(gsx + (x - gsx) * Math.max(0, gdq - 0.24), gsy + (y - gsy) * Math.max(0, gdq - 0.24));
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
      // 拖在身后的青龙偃月刀
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(gAng + Math.PI + 0.16 * Math.sin(gck * 0.045));
      this.drawWeapon(ctx, 'qinglong', -cell * 0.16, 0, 0, cell * 1.08, { gold: true, alpha: 0.92, cell: cell, hero: true, tone: '#3f9a52' });
      ctx.restore();
      // 金色「关」
      ctx.save(); ctx.translate(x, y); ctx.rotate(-0.08);
      this.drawGuanyuGlyph(ctx, 0, 0, cell * 0.64, 1);
      ctx.restore();
      // 穿兵尾焰（低透明绿光，不盖住小兵）
      ctx.fillStyle = 'rgba(120,220,170,' + (0.16 * (1 - gdq * 0.4)) + ')';
      ctx.beginPath(); ctx.arc(x, y, cell * 0.42, 0, Math.PI * 2); ctx.fill();
      if (gux || guy) { /* 方向已用在尾焰/刀角度，保持确定 */ }
    } else {
      var ghst = gck - 620;
      // 回马偃月斩：青龙偃月刀绕目标卷斩
      var gsp = Math.max(0, Math.min(1, ghst / 240));
      var gse = geom.easeOut(gsp);
      ctx.save();
      ctx.translate(x, y);
      this.drawWeapon(ctx, 'qinglong', 0, 0, geom.lerp(-2.35, 0.25, gse), cell * 1.42, { gold: true, alpha: Math.max(0, 1 - ghst / 780), cell: cell, hero: true, tone: '#3f9a52' });
      ctx.restore();
      // 大月牙刀气（绿 + 金双层，弧线扫过）
      var gsa = 1 - Math.max(0, Math.min(1, (ghst - 180) / 480));
      if (gsa > 0.02) {
        ctx.save();
        ctx.translate(x, y);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(95,211,138,' + (0.85 * gsa) + ')';
        ctx.lineWidth = Math.max(3, cell * 0.12);
        ctx.beginPath(); ctx.arc(0, 0, cell * 1.16, -2.35, geom.lerp(-2.35, 0.62, gse)); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,226,140,' + (0.8 * gsa) + ')';
        ctx.lineWidth = Math.max(1.8, cell * 0.05);
        ctx.beginPath(); ctx.arc(0, 0, cell * 0.94, -2.1, geom.lerp(-2.1, 0.55, gse)); ctx.stroke();
        ctx.restore();
      }
      // 关字砸在目标上（短促淡出）
      if (ghst < 330) {
        var gga = 1 - Math.max(0, Math.min(1, ghst / 330));
        ctx.save(); ctx.translate(x, y);
        this.drawGuanyuGlyph(ctx, 0, 0, cell * 0.6, gga * 0.9);
        ctx.restore();
      }
      // 斩印：红色裂光 + 金色「斩」字 + 冲击环（无血量数字）
      var gstp = Math.max(0, Math.min(1, (ghst - 40) / 220));
      var gSa = 1 - Math.max(0, Math.min(1, (ghst - 40) / 640));
      if (gstp > 0 && gSa > 0.02) {
        ctx.save();
        ctx.translate(x, y);
        ctx.globalAlpha *= gSa;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(201,48,44,0.9)';
        ctx.lineWidth = Math.max(3, cell * 0.075);
        var grl = cell * (0.42 + 0.34 * geom.easeOut(gstp));
        ctx.beginPath();
        ctx.moveTo(-grl, -grl * 0.82); ctx.lineTo(grl, grl * 0.82);
        ctx.moveTo(grl, -grl * 0.82); ctx.lineTo(-grl, grl * 0.82);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,214,120,0.75)';
        ctx.lineWidth = Math.max(2, cell * 0.045);
        ctx.beginPath(); ctx.arc(0, 0, cell * (0.55 + 0.65 * geom.easeOut(gstp)), 0, Math.PI * 2); ctx.stroke();
        ctx.font = 'bold ' + Math.round(cell * (0.72 + 0.24 * geom.easeOut(gstp))) + 'px "STXingkai","Kaiti SC","KaiTi",serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(2, cell * 0.045);
        ctx.strokeStyle = 'rgba(80,14,10,0.9)';
        ctx.strokeText('斩', 0, -cell * 0.04);
        ctx.fillStyle = '#e8503a';
        ctx.fillText('斩', 0, -cell * 0.04);
        ctx.restore();
      }
    }
  } else if (kind === 'feiRoar') {
    // 2026-12-24 张飞·怒吼：一切从张飞卡面原点发出——蓄力红光 → 三道金红声波环 → 「吼」字只升到卡顶附近
    var fck = s.clock === undefined ? 0 : s.clock;
    var fcx = x, fcy = y;
    // 卡面蓄力光
    var fGlow = Math.max(0, 1 - Math.abs(fck - 130) / 300);
    if (fGlow > 0.02) {
      ctx.save();
      ctx.globalAlpha *= 0.5 * fGlow;
      ctx.strokeStyle = '#e8503a';
      ctx.lineWidth = Math.max(2.5, cell * 0.085);
      roundRect(ctx, fcx - cell * 0.96, fcy - cell * 0.46, cell * 1.92, cell * 0.92, cell * 0.14);
      ctx.stroke();
      ctx.restore();
      // 蓄力时向卡面收拢的细线（低透明）
      ctx.save();
      ctx.globalAlpha *= 0.5 * fGlow;
      ctx.strokeStyle = 'rgba(255,196,100,0.75)';
      ctx.lineWidth = Math.max(1.2, cell * 0.022);
      for (i = 0; i < 6; i++) {
        a = i * Math.PI / 3 + 0.3;
        var fr0 = cell * (1.15 - 0.55 * (1 - fGlow));
        ctx.beginPath();
        ctx.moveTo(fcx + Math.cos(a) * fr0, fcy + Math.sin(a) * fr0 * 0.6);
        ctx.lineTo(fcx + Math.cos(a) * cell * 1.15, fcy + Math.sin(a) * cell * 1.15 * 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 三道金红同心声波环（圆心=张飞卡面中心；扩张到 2.85 格后淡出）
    var waves = [[145, 520, 2.85, '#f2c23e'], [175, 520, 2.55, '#e8503a'], [205, 540, 2.30, '#ffcf6a']];
    for (i = 0; i < waves.length; i++) {
      var fwq = (fck - waves[i][0]) / waves[i][1];
      if (fwq < 0 || fwq > 1) continue;
      var fwr = cell * (0.58 + (waves[i][2] - 0.58) * geom.easeOut(fwq));
      ctx.save();
      ctx.globalAlpha *= 0.88 * (1 - fwq * 0.78);
      ctx.strokeStyle = waves[i][3];
      ctx.lineWidth = Math.max(2, cell * 0.13 * (1 - fwq * 0.6));
      ctx.beginPath(); ctx.arc(fcx, fcy, fwr, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    // 「吼」字：从卡面中央冒出，只升到卡顶附近（0.16格高 → 0.64格高），不悬在屏幕正中
    if (fck >= 140 && fck < 920) {
      var fhp = Math.max(0, Math.min(1, (fck - 140) / 300));
      var fhe = geom.easeOut(fhp);
      var fhy = fcy - cell * (0.16 + 0.48 * fhe);
      var fha = Math.min(1, fhp * 2.5) * (1 - Math.max(0, Math.min(1, (fck - 680) / 240)));
      if (fha > 0.02) {
        ctx.save();
        ctx.translate(fcx, fhy);
        var fhsc = 0.72 + 0.28 * fhe;
        ctx.scale(fhsc, fhsc);
        ctx.globalAlpha *= fha;
        var fhfs = Math.max(12, Math.round(cell * 0.54));
        ctx.font = 'bold ' + fhfs + 'px "STXingkai","Kaiti SC","KaiTi",serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (ctx.createLinearGradient) {
          var fhg = ctx.createLinearGradient(0, -fhfs * 0.5, 0, fhfs * 0.5);
          fhg.addColorStop(0, '#ffe38a'); fhg.addColorStop(0.55, '#f2a03a'); fhg.addColorStop(1, '#c93a2c');
          ctx.fillStyle = fhg;
        } else ctx.fillStyle = '#f2c23e';
        ctx.strokeStyle = '#3a1c10';
        ctx.lineWidth = Math.max(2, fhfs * 0.09);
        ctx.lineJoin = 'round';
        ctx.strokeText('吼', 0, 0);
        ctx.fillText('吼', 0, 0);
        ctx.restore();
      }
    }
  } else if (kind === 'whirlLine') {
    // 张飞·旋风穿刺：沿直线滚动的旋风枪刃（三道旋转弧 + 前指矛头）
    ang = Math.atan2(ty - y, tx - x);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    len = cell * 0.5;
    for (i = 0; i < 3; i++) {
      w = len * (1 - i * 0.22);
      var wph = (s.p || 0) * 9 + i * 2.1;
      ctx.strokeStyle = i === 0 ? 'rgba(242,194,62,0.85)' : 'rgba(223,230,242,0.7)';
      ctx.lineWidth = Math.max(1.6, cell * (0.04 - i * 0.008));
      ctx.beginPath();
      ctx.arc(-len * 0.1 * i, 0, w * 0.34, wph, wph + Math.PI * 1.35);
      ctx.stroke();
    }
    ctx.strokeStyle = '#2b2118';
    ctx.lineWidth = Math.max(2, cell * 0.032);
    ctx.beginPath(); ctx.moveTo(-len * 0.35, 0); ctx.lineTo(len * 0.62, 0); ctx.stroke();
    ctx.fillStyle = C.gold;
    ctx.beginPath();
    ctx.moveTo(len * 0.95, 0);
    ctx.lineTo(len * 0.55, -cell * 0.07);
    ctx.lineTo(len * 0.55, cell * 0.07);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (kind === 'skySpears') {
    // 2026-12-25 用户确认设计图落地（规则不变：前 topN 350% / 其余 100%，眩晕 2 秒由 core 结算）：
    // 每支分镜画一杆枪（主矛 1 支/敌军锁格心，前 topN 大金枪、其余中金枪；伴飞枪 0.74 格按 0.29 格错开平行斜插）。
    // 420ms 命中 → 420-535ms 沿弹道“钉入地下”缩短消失 → 之后只留地面金色椭圆地波余晖 + 头顶三颗小星星。
    var skT = s.clock === undefined ? 0 : s.clock;
    var skBig = s.spTier === 2;
    var skMain = !!s.spMain;
    // ① 起势 0-130ms：马超卡面淡金描边（只由第 1 支分镜画一次，避免多支叠加）
    if (skT < 130 && s.spIdx === 0) {
      this.mcCardGlow(ctx, sx, sy, cell * 2, cell, 0.7 * (1 - skT / 130), cell);
    }
    // ② 命中地波余晖（420~780ms）：只由 1 支/敌军的“主矛”画一次，不赖着枪杆挡字
    if (skT >= 420 && skMain) {
      var wspAge = skT - 420, wspP = wspAge / 340;
      if (wspAge < 340) {
        ctx.save();
        ctx.globalAlpha *= (1 - wspP) * 0.85;
        // 贴地透视的金色椭圆地波（一圈亮金）
        ctx.strokeStyle = skBig ? '#ffd85e' : '#f0c44a';
        ctx.lineWidth = Math.max(1.4, cell * (skBig ? 0.042 : 0.03) * (1 - wspP * 0.5));
        ctx.beginPath();
        ctx.ellipse(tx, ty + cell * 0.06, cell * (0.20 + 0.46 * wspP) * (skBig ? 1.12 : 0.92), cell * (0.12 + 0.26 * wspP), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        this.mcHitBurst(ctx, tx, ty, wspAge / 260, skBig ? 0.95 : 0.75, cell);
      }
    }
    // ③ 金枪本体：下落段平行斜插（带锥形流光）→ 钉入地下段逐渐缩短
    if (skT >= (s.spDelay || 0) && s.len > 0.5) {
      var skAng = s.ang, skLen = s.len / 1000 * cell;
      if (skT < 420) {
        this.mcTrail(ctx, x + Math.cos(skAng) * skLen * 0.8, y + Math.sin(skAng) * skLen * 0.8, skAng, skLen * 1.5, skLen * (skBig ? 0.20 : 0.14), 0.85);
      }
      var skAlpha = skT < 420 ? 1 : (1 - ((skT - 420) / 115) * 0.35);
      // 设计图 drawGoldSpear 锚点=枪尾：枪尖在 (x,y)，往 -ang 反方向退 skLen 得枪尾
      this.drawWeapon(ctx, 'goldSpear', x - Math.cos(skAng) * skLen, y - Math.sin(skAng) * skLen, skAng, skLen,
        { gold: true, alpha: skAlpha, scale: 1, cell: cell, glow: skBig });
    }
  } else if (kind === 'hammerRain') {
    // 典韦·大铁锤从天而降：一柄放大铁锤自上方竖直砸向目标格
    len = cell * 0.72;
    ctx.save();
    ctx.translate(x, y - cell * 0.18);
    ctx.rotate(Math.PI / 2);
    this.drawWeapon(ctx, 'chui', 0, 0, 0, len, { gold: true, big: true, scale: 1.8, cell: cell });
    ctx.restore();
    if (s.phase === 'impact') {
      ctx.strokeStyle = 'rgba(242,194,62,0.78)';
      ctx.lineWidth = Math.max(1.6, cell * 0.032);
      ctx.beginPath(); ctx.arc(x, y, cell * 0.3, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (kind === 'skyScatter') {
    // 黄忠·对天散射：三支金箭扇形抛物线落向目标
    ang = Math.atan2(ty - y, tx - x);
    len = cell * 0.36;
    for (i = -1; i <= 1; i++) {
      ctx.save();
      ctx.translate(x + i * cell * 0.1, y - Math.abs(i) * cell * 0.06);
      ctx.rotate(ang + i * 0.16);
      paintBowArrow(ctx, len, cell / 1000, true);
      ctx.restore();
    }
    if (s.phase === 'impact') {
      ctx.strokeStyle = 'rgba(242,194,62,0.8)';
      ctx.lineWidth = Math.max(1.6, cell * 0.03);
      ctx.beginPath(); ctx.arc(x, y, cell * 0.26, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (kind === 'executeCombo') {
    // 吕布·连招：突进戟影 → 双色月牙连斩 → 红色斩杀裂光
    ang = Math.atan2(ty - y, tx - x);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    if (s.phase === 'slash') {
      var ep = s.slash === undefined ? 0.5 : s.slash;
      for (i = 0; i < 2; i++) {
        ctx.strokeStyle = i === 0 ? 'rgba(242,194,62,0.9)' : 'rgba(201,48,44,0.85)';
        ctx.lineWidth = Math.max(1.8, cell * (0.05 - i * 0.012));
        ctx.beginPath();
        ctx.arc(-cell * 0.08, 0, cell * (0.34 + i * 0.1), -1.05 + ep * 0.35, 0.95 + ep * 0.25);
        ctx.stroke();
      }
    } else if (s.phase === 'dash') {
      ctx.strokeStyle = 'rgba(242,194,62,0.72)';
      ctx.lineWidth = Math.max(2, cell * 0.04);
      ctx.beginPath(); ctx.moveTo(-cell * 0.4, 0); ctx.lineTo(cell * 0.24, 0); ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(201,48,44,0.9)';
      ctx.lineWidth = Math.max(2, cell * 0.045);
      ctx.beginPath();
      ctx.moveTo(-cell * 0.3, -cell * 0.26); ctx.lineTo(cell * 0.3, cell * 0.26);
      ctx.moveTo(cell * 0.3, -cell * 0.26); ctx.lineTo(-cell * 0.3, cell * 0.26);
      ctx.stroke();
    }
    ctx.restore();
  } else if (kind === 'cavalry') {
    // 张辽·骑兵虚影冲锋：半透明马+骑手+金尖长矛 + 速度线
    ang = Math.atan2(ty - y, tx - x);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.strokeStyle = 'rgba(140,123,101,0.55)';
    ctx.lineWidth = Math.max(1.6, cell * 0.03);
    for (i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-cell * (0.35 + i * 0.1), (i - 1) * cell * 0.12);
      ctx.lineTo(-cell * (0.62 + i * 0.1), (i - 1) * cell * 0.12);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(60,48,36,0.72)';
    ctx.beginPath();
    ctx.moveTo(-cell * 0.26, -cell * 0.02);
    ctx.quadraticCurveTo(-cell * 0.16, -cell * 0.18, cell * 0.06, -cell * 0.14);
    ctx.quadraticCurveTo(cell * 0.18, -cell * 0.16, cell * 0.22, -cell * 0.28);
    ctx.lineTo(cell * 0.3, -cell * 0.24);
    ctx.lineTo(cell * 0.24, -cell * 0.1);
    ctx.quadraticCurveTo(cell * 0.3, 0, cell * 0.22, cell * 0.06);
    ctx.lineTo(cell * 0.08, cell * 0.04);
    ctx.lineTo(cell * 0.04, cell * 0.2);
    ctx.lineTo(-cell * 0.04, cell * 0.2);
    ctx.lineTo(-cell * 0.08, cell * 0.04);
    ctx.lineTo(-cell * 0.22, cell * 0.06);
    ctx.lineTo(-cell * 0.3, cell * 0.2);
    ctx.lineTo(-cell * 0.36, cell * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(36,28,21,0.82)';
    ctx.beginPath(); ctx.arc(-cell * 0.02, -cell * 0.28, cell * 0.055, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = Math.max(2, cell * 0.034);
    ctx.beginPath(); ctx.moveTo(cell * 0.04, -cell * 0.24); ctx.lineTo(cell * 0.52, -cell * 0.2); ctx.stroke();
    ctx.fillStyle = C.gold;
    ctx.beginPath();
    ctx.moveTo(cell * 0.64, -cell * 0.19);
    ctx.lineTo(cell * 0.5, -cell * 0.25);
    ctx.lineTo(cell * 0.5, -cell * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
};

// 弓（定稿）：拉弯期的墨弦 V 形 + 搭在弦上的叶形头墨箭。cx,cy 为字心像素；ang 朝目标；pullP 0..1 拉满程度。
StrokeDraw.prototype.drawBowString = function (ctx, cx, cy, ang, cell, pullP, showArrow, alpha) {
  var ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
  var halfSpan = cell * 0.34;
  var topX = cx + nx * halfSpan - ux * cell * 0.06, topY = cy + ny * halfSpan - uy * cell * 0.06;
  var botX = cx - nx * halfSpan - ux * cell * 0.06, botY = cy - ny * halfSpan - uy * cell * 0.06;
  var back = cell * 0.38 * pullP;
  var px = cx - ux * back, py = cy - uy * back;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  // 墨弦
  ctx.strokeStyle = '#241c15';
  ctx.lineWidth = Math.max(1.6, cell * 0.022);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(topX, topY);
  ctx.lineTo(px, py);
  ctx.lineTo(botX, botY);
  ctx.stroke();
  // 搭在弦上的墨箭（箭尾在弦中点，箭尖朝目标）
  if (showArrow) {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    paintBowArrow(ctx, Math.min(cell * 0.62, 560 / 1000 * cell), cell / 1000, false);
    ctx.restore();
  }
  ctx.restore();
};

// ===== 2026-12-27 弩兵（80 号设计 HTML 逐式复刻）=====
// 局部坐标 +x 朝目标；x,y 为武器中心像素；Cpx 为格宽像素；设计稿按 60px 一格画，固定线宽按 k 缩放。
function nuSeg(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
function nuDot(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.2, r), 0, Math.PI * 2); }
function nuLightLoaded(ctx, nockX, Cpx) {
  var len = 0.42 * Cpx, tipX = nockX + len, w = 0.032 * Cpx;
  ctx.save();
  ctx.strokeStyle = '#2a2622'; ctx.lineWidth = Math.max(2.4, w); ctx.lineCap = 'round';
  nuSeg(ctx, nockX, 0, tipX - 0.08 * Cpx, 0);
  ctx.beginPath();
  ctx.moveTo(tipX, 0); ctx.lineTo(tipX - 0.11 * Cpx, -0.065 * Cpx); ctx.lineTo(tipX - 0.11 * Cpx, 0.065 * Cpx);
  ctx.closePath();
  ctx.fillStyle = '#dfe6ee'; ctx.fill();
  ctx.strokeStyle = '#4f5965'; ctx.lineWidth = 1.1; ctx.stroke();
  ctx.fillStyle = '#8a3a2c';
  ctx.beginPath(); ctx.moveTo(nockX, -0.014 * Cpx); ctx.lineTo(nockX + 0.11 * Cpx, -0.065 * Cpx); ctx.lineTo(nockX + 0.12 * Cpx, -0.026 * Cpx); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(nockX, 0.014 * Cpx); ctx.lineTo(nockX + 0.11 * Cpx, 0.065 * Cpx); ctx.lineTo(nockX + 0.12 * Cpx, 0.026 * Cpx); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function nuLogShape(ctx, nockX, Cpx, k) {
  var len = 0.56 * Cpx, tipLen = 0.17 * Cpx, w = 0.10 * Cpx, tipX = nockX + len;
  roundRect(ctx, nockX, -w / 2, len - tipLen, w, 0.018 * Cpx);
  ctx.fillStyle = '#7a5230'; ctx.fill();
  ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1.7 * k; ctx.stroke();
  ctx.strokeStyle = 'rgba(50,32,16,0.45)'; ctx.lineWidth = 1 * k;
  nuSeg(ctx, nockX + 0.05 * Cpx, -w * 0.20, nockX + len - tipLen - 0.03 * Cpx, -w * 0.20);
  nuSeg(ctx, nockX + 0.08 * Cpx, w * 0.22, nockX + len - tipLen - 0.05 * Cpx, w * 0.22);
  ctx.fillStyle = '#9a7a4a';
  ctx.fillRect(nockX, -w / 2, 0.024 * Cpx, w);
  ctx.beginPath();
  ctx.moveTo(nockX + len - tipLen, -w * 0.62); ctx.lineTo(tipX, 0); ctx.lineTo(nockX + len - tipLen, w * 0.62);
  ctx.closePath();
  ctx.fillStyle = '#eed9ae'; ctx.fill();
  ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 1.5 * k; ctx.stroke();
  ctx.strokeStyle = 'rgba(140,110,70,0.7)'; ctx.lineWidth = 1 * k;
  nuSeg(ctx, nockX + len - tipLen, 0, tipX - 0.02 * Cpx, 0);
}
// 弩身层：轻弩（细木弩臂+弦+机括+短直箭）/ 弩车（粗木臂+木床+铜箍+绞盘+粗绳+削尖木桩）
// mode: 'light' | 'heavy'；pull 0..1；wheel 绞盘转角；showBolt 是否画搭在弦上的箭/木桩；alpha mix 透明度。
StrokeDraw.prototype.nuCrossbow = function (ctx, mode, x, y, ang, Cpx, pull, wheel, showBolt, alpha) {
  var k = Cpx / 60, i, a, apexX, wx, wy, wr, nockX;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.lineCap = 'round';
  if (mode === 'light') {
    // 弩身木牛
    roundRect(ctx, -0.32 * Cpx, -0.045 * Cpx, 0.60 * Cpx, 0.09 * Cpx, 0.035 * Cpx);
    ctx.fillStyle = '#6b4a2a'; ctx.fill();
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 1.5 * k; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,235,200,0.28)'; ctx.lineWidth = 1 * k;
    nuSeg(ctx, -0.26 * Cpx, -0.018 * Cpx, 0.15 * Cpx, -0.018 * Cpx);
    // 弩臂（横向弧木）
    ctx.beginPath();
    ctx.moveTo(0.02 * Cpx, -0.37 * Cpx);
    ctx.quadraticCurveTo(0.23 * Cpx, -0.22 * Cpx, 0.23 * Cpx, 0);
    ctx.quadraticCurveTo(0.23 * Cpx, 0.22 * Cpx, 0.02 * Cpx, 0.37 * Cpx);
    ctx.strokeStyle = '#8a5a2a'; ctx.lineWidth = 0.055 * Cpx; ctx.stroke();
    // 臂端金帽
    ctx.fillStyle = '#d9a63c'; ctx.strokeStyle = '#8a621a'; ctx.lineWidth = 1 * k;
    nuDot(ctx, 0.02 * Cpx, -0.37 * Cpx, 0.034 * Cpx); ctx.fill(); ctx.stroke();
    nuDot(ctx, 0.02 * Cpx, 0.37 * Cpx, 0.034 * Cpx); ctx.fill(); ctx.stroke();
    // 弦（拉满成 V）
    apexX = (0.06 - pull * 0.28) * Cpx;
    ctx.strokeStyle = 'rgba(46,38,30,0.92)'; ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(0.02 * Cpx, -0.37 * Cpx); ctx.lineTo(apexX, 0); ctx.lineTo(0.02 * Cpx, 0.37 * Cpx);
    ctx.stroke();
    // 机括 + 扳机小柄
    ctx.fillStyle = '#d9a63c'; ctx.strokeStyle = '#8a621a'; ctx.lineWidth = 1 * k;
    nuDot(ctx, apexX, 0, 0.024 * Cpx); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 1.8 * k;
    nuSeg(ctx, -0.11 * Cpx, 0.045 * Cpx, -0.17 * Cpx, 0.115 * Cpx);
    if (showBolt) {
      nockX = Math.min(apexX + 0.02 * Cpx, 0.28 * Cpx - 0.42 * Cpx);
      nuLightLoaded(ctx, nockX, Cpx);
    }
  } else {
    // 支架腿
    ctx.strokeStyle = '#4a3420'; ctx.lineWidth = 0.05 * Cpx;
    nuSeg(ctx, -0.12 * Cpx, 0.06 * Cpx, -0.26 * Cpx, 0.19 * Cpx);
    nuSeg(ctx, -0.12 * Cpx, -0.06 * Cpx, -0.26 * Cpx, -0.19 * Cpx);
    // 木床
    roundRect(ctx, -0.34 * Cpx, -0.075 * Cpx, 0.52 * Cpx, 0.15 * Cpx, 0.035 * Cpx);
    ctx.fillStyle = '#5a3e22'; ctx.fill();
    ctx.strokeStyle = '#2e2114'; ctx.lineWidth = 2 * k; ctx.stroke();
    ctx.strokeStyle = 'rgba(40,26,12,0.4)'; ctx.lineWidth = 1 * k;
    nuSeg(ctx, -0.29 * Cpx, -0.028 * Cpx, 0.10 * Cpx, -0.028 * Cpx);
    nuSeg(ctx, -0.29 * Cpx, 0.03 * Cpx, 0.10 * Cpx, 0.03 * Cpx);
    // 铜箍
    ctx.fillStyle = '#c9a24a'; ctx.strokeStyle = '#7a5a1c'; ctx.lineWidth = 1 * k;
    ctx.fillRect(-0.24 * Cpx, -0.078 * Cpx, 0.045 * Cpx, 0.156 * Cpx); ctx.strokeRect(-0.24 * Cpx, -0.078 * Cpx, 0.045 * Cpx, 0.156 * Cpx);
    ctx.fillRect(-0.02 * Cpx, -0.078 * Cpx, 0.045 * Cpx, 0.156 * Cpx); ctx.strokeRect(-0.02 * Cpx, -0.078 * Cpx, 0.045 * Cpx, 0.156 * Cpx);
    // 粗弩臂
    ctx.beginPath();
    ctx.moveTo(0.02 * Cpx, -0.40 * Cpx);
    ctx.quadraticCurveTo(0.24 * Cpx, -0.24 * Cpx, 0.24 * Cpx, 0);
    ctx.quadraticCurveTo(0.24 * Cpx, 0.24 * Cpx, 0.02 * Cpx, 0.40 * Cpx);
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 0.09 * Cpx; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,230,190,0.28)'; ctx.lineWidth = 0.022 * Cpx;
    ctx.beginPath();
    ctx.moveTo(0.03 * Cpx, -0.395 * Cpx);
    ctx.quadraticCurveTo(0.235 * Cpx, -0.24 * Cpx, 0.235 * Cpx, 0);
    ctx.quadraticCurveTo(0.235 * Cpx, 0.24 * Cpx, 0.03 * Cpx, 0.40 * Cpx);
    ctx.stroke();
    // 臂端铁帽
    ctx.fillStyle = '#3a322a'; ctx.strokeStyle = '#1f1a15'; ctx.lineWidth = 1 * k;
    nuDot(ctx, 0.02 * Cpx, -0.40 * Cpx, 0.04 * Cpx); ctx.fill(); ctx.stroke();
    nuDot(ctx, 0.02 * Cpx, 0.40 * Cpx, 0.04 * Cpx); ctx.fill(); ctx.stroke();
    // 绞盘
    wx = -0.25 * Cpx; wy = 0.15 * Cpx; wr = 0.085 * Cpx;
    ctx.fillStyle = '#8a6a3a'; ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1.5 * k;
    nuDot(ctx, wx, wy, wr); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1.6 * k;
    for (i = 0; i < 4; i++) {
      a = wheel + i * Math.PI / 2;
      nuSeg(ctx, wx - Math.cos(a) * wr * 0.85, wy - Math.sin(a) * wr * 0.85, wx + Math.cos(a) * wr * 0.85, wy + Math.sin(a) * wr * 0.85);
    }
    ctx.fillStyle = '#c9a24a';
    nuDot(ctx, wx, wy, wr * 0.28); ctx.fill();
    // 粗绳弦
    apexX = (0.04 - pull * 0.34) * Cpx;
    ctx.strokeStyle = '#3a2e22'; ctx.lineWidth = 0.032 * Cpx;
    ctx.beginPath();
    ctx.moveTo(0.02 * Cpx, -0.40 * Cpx); ctx.lineTo(apexX, 0); ctx.lineTo(0.02 * Cpx, 0.40 * Cpx);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240,220,180,0.22)'; ctx.lineWidth = 1 * k;
    ctx.beginPath();
    ctx.moveTo(0.02 * Cpx, -0.40 * Cpx); ctx.lineTo(apexX, 0); ctx.lineTo(0.02 * Cpx, 0.40 * Cpx);
    ctx.stroke();
    if (showBolt) {
      nockX = Math.min(apexX + 0.02 * Cpx, 0.28 * Cpx - 0.56 * Cpx);
      nuLogShape(ctx, nockX, Cpx, k);
    }
  }
  ctx.restore();
};
// 飞行中的轻弩箭：tipX/tipY 是箭尖像素；箭长 0.46 格；直线飞行不抛物线。
StrokeDraw.prototype.nuArrow = function (ctx, tipX, tipY, ang, Cpx) {
  var len = 0.46 * Cpx, k = Cpx / 60;
  ctx.save();
  ctx.translate(tipX, tipY); ctx.rotate(ang);
  ctx.strokeStyle = '#2a2622'; ctx.lineWidth = Math.max(2.4, 0.034 * Cpx); ctx.lineCap = 'round';
  nuSeg(ctx, -len, 0, -0.08 * Cpx, 0);
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(-0.12 * Cpx, -0.07 * Cpx); ctx.lineTo(-0.12 * Cpx, 0.07 * Cpx);
  ctx.closePath(); ctx.fillStyle = '#dfe6ee'; ctx.fill();
  ctx.strokeStyle = '#4f5965'; ctx.lineWidth = 1.1 * k; ctx.stroke();
  ctx.fillStyle = '#8a3a2c';
  ctx.beginPath(); ctx.moveTo(-len, -0.014 * Cpx); ctx.lineTo(-len + 0.12 * Cpx, -0.07 * Cpx); ctx.lineTo(-len + 0.13 * Cpx, -0.028 * Cpx); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-len, 0.014 * Cpx); ctx.lineTo(-len + 0.12 * Cpx, 0.07 * Cpx); ctx.lineTo(-len + 0.13 * Cpx, 0.028 * Cpx); ctx.closePath(); ctx.fill();
  ctx.restore();
};
// 飞行中的重弩木桩（前端削尖）：tipX/tipY 是尖端像素；长 0.56 格；alpha 用于越过第 3 人后淡出。
StrokeDraw.prototype.nuLog = function (ctx, tipX, tipY, ang, Cpx, alpha) {
  var len = 0.56 * Cpx, k = Cpx / 60;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  ctx.translate(tipX, tipY); ctx.rotate(ang);
  nuLogShape(ctx, -len, Cpx, k);
  ctx.restore();
};

module.exports = { StrokeDraw: StrokeDraw, roundRect: roundRect };
