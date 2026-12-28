'use strict';
// 2026-12-26 v3 新技能分镜（13 将主动技能 + 武器技能）：纯绘制函数，不碰规则、不读时钟、不用随机数。
// 由 stroke-draw.drawHeroSkill 在开头调用：draw(ctx, sd, kind, x, y, tx, ty, s, cell, sx, sy, an, cx, cy)；
// 返回 true 表示这个 kind 归本模块画。时间全部来自 s.clock（毫秒，从这次技能出手算起），
// s.total / s.hitAt 来自 config/anim.js timeline；坐标：cx,cy = 武将牌心（像素），tx,ty = 这一笔锁定的敌人字心（像素），
// cell = 一格像素，s.seg = 第几笔（0 = 主目标 / 只画一次的部分），sd = StrokeDraw 实例（可复用 drawWeapon/drawSlash/drawBowString）。
// 依据：docs/02-需求/77-未设计13将v3设计与旧稿评测.md 第 4.2 节逐将分镜（帧 × 50ms 换算成毫秒）。
var cfg = require('../config/index.js');
var animCfg = require('../config/anim.js');
// 下面五个小函数与 stroke-geom 的同名函数完全一致；这里自带一份，避免和 stroke-geom 互相 require 成环
function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
function lerp(a, b, p) { return a + (b - a) * p; }
function easeOut(p) { p = clamp01(p); return 1 - Math.pow(1 - p, 3); }
function easeIn(p) { p = clamp01(p); return p * p; }
function easeInOut(p) { p = clamp01(p); return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
var TAU = Math.PI * 2;
var C = animCfg.colors || {};

// 本模块负责的 kind（stroke-geom 的通用技能轨迹块、game.js 的出手分支、draw.js 的分镜派发表共用同一份名单）
var KINDS = {
  wushuang: 1, baiyi: 1, changqu: 1, kurou: 1, yanren: 1, qiaobian: 1, pojun: 1, huxiao: 1, gongxin: 1, jianyu: 1, lianzhu: 1,
  tiaoshuai: 1, langhao: 1, swordart: 1, lihua: 1, dugu: 1, firevolley: 1, feiqiang: 1, eagle: 1, firedragon: 1,
  ricochet: 1, meteor: 1, hutou: 1, gouliao: 1, goldHit: 1, heavy: 1, pierceBack: 1, bladeWave: 1
};

// 2026-12-27 弓系武将持弓手位（像素）：与 stroke-geom.heroHandOf / draw.js 待机武器同一公式，
// 横放牌从卡左缘往里 0.22 格、牌心往下 0.08 格；竖放牌 y 随 ext 拉伸。不再用牌心（两字缝）出弓/出箭。
function heroHand(cx, cy, cell, an) {
  var ext = (an && an.ext) || 1, dir = (an && an.dir) || 0;
  if (dir === 1) return { x: cx - cell * 0.28, y: cy + cell * 0.08 * ext };
  return { x: cx - cell * (ext / 2 - 0.22), y: cy + cell * 0.08 };
}

// 品阶色（金 / 青 / 紫）；没有品阶的退回武器主色
function toneOf(an) {
  var tc = cfg.units.HERO_TIER_COLORS || {};
  var t = an && an.tier && tc[an.tier];
  if (t) return t.glow;
  var w = an && an.weapon && cfg.units.WEAPONS[an.weapon];
  return (w && w.tone) || (C.gold || '#f2c23e');
}
// 进度：t 在 [a, b] 里的 0..1（区间外夹取）
function seg(t, a, b) { return clamp01((t - a) / Math.max(1, b - a)); }
// 圆环（低透明度细环，不写文字）
function ring(ctx, px, py, r, color, a, w) {
  if (a <= 0.01 || r <= 0) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, a);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, w || 2);
  ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
  ctx.restore();
}
// 圆点
function dot(ctx, px, py, r, color, a) {
  if (a <= 0.01 || r <= 0) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, a);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
  ctx.restore();
}
// 直线（两端圆头）
function line(ctx, x0, y0, x1, y1, color, a, w) {
  if (a <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, a);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, w || 2);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.restore();
}
// 一簇小火苗（确定性抖动：只用 t 的正弦，不用随机数）
function flame(ctx, px, py, r, t) {
  if (r <= 0.5) return;
  var sway = Math.sin(t / 70) * r * 0.22, h = r * (2.0 + 0.25 * Math.sin(t / 45));
  ctx.save();
  ctx.globalAlpha *= 0.86;
  ctx.fillStyle = 'rgba(232,96,40,0.85)';
  ctx.beginPath();
  ctx.moveTo(px + sway * 0.2, py - h);
  ctx.quadraticCurveTo(px + r * 0.95, py - h * 0.35, px + r * 0.55, py + r * 0.35);
  ctx.quadraticCurveTo(px, py + r * 0.75, px - r * 0.55, py + r * 0.35);
  ctx.quadraticCurveTo(px - r * 0.95, py - h * 0.25, px + sway * 0.2, py - h);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,206,110,0.9)';
  ctx.beginPath();
  ctx.ellipse(px, py + r * 0.08, r * 0.34, r * 0.5, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}
// 一片花瓣（梨花 / 梅花点）：五个小圆围一圈
function petal(ctx, px, py, r, rot, color, a) {
  var i, pa;
  if (a <= 0.01 || r <= 0.3) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, a);
  ctx.fillStyle = color;
  for (i = 0; i < 5; i++) {
    pa = rot + i * TAU / 5;
    ctx.beginPath(); ctx.arc(px + Math.cos(pa) * r * 0.52, py + Math.sin(pa) * r * 0.52, r * 0.42, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(px, py, r * 0.3, 0, TAU); ctx.fill();
  ctx.restore();
}

function draw(ctx, sd, kind, x, y, tx, ty, s, cell, sx, sy, an, cx, cy) {
  if (!KINDS[kind]) return false;
  var t = s.clock === undefined ? 0 : s.clock, H = s.hitAt || 0, T = s.total || 1;
  var tone = toneOf(an), sg = s.seg || 0, i, p, q, e, f, ax, ay, ang, len, mx, my, nx, ny, ml, dx, dy;
  var hasC = typeof cx === 'number' && isFinite(cx) && typeof cy === 'number' && isFinite(cy);
  if (!hasC) { cx = (x + tx) / 2; cy = (y + ty) / 2; }
  ang = Math.atan2(ty - cy, tx - cx);
  dx = tx - cx; dy = ty - cy; ml = Math.sqrt(dx * dx + dy * dy) || 1;

  if (kind === 'wushuang') {
    // 吕布·无双连招：160–800ms 卡顶挥舞画戟（只画一次）；三道戟月 320/520/720ms 从牌心扫到目标；760ms 红色斩杀裂闪
    if (sg === 0 && t >= 150 && t < 810) {
      var wsw = easeOut(seg(t, 150, 220)) * (1 - easeIn(seg(t, 740, 810)));
      var wha = -Math.PI / 2 + Math.sin((t - 150) / 85) * 1.15;
      sd.drawWeapon(ctx, 'halberd', cx - Math.cos(wha) * cell * 0.42, cy - cell * 0.05 - Math.sin(wha) * cell * 0.42, wha, cell * 0.74, { gold: true, cell: cell, tone: tone, alpha: 0.25 + 0.65 * wsw });
    }
    var wsAt = [320, 520, 720], wi;
    for (wi = 0; wi < 3; wi++) {
      var w0 = wsAt[wi] - 150, w1 = wsAt[wi];
      if (t >= w0 && t < w1) {
        p = easeOut(seg(t, w0, w1));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
        sd.drawSlash(ctx, ax, ay, ang, cell * (wi === 1 ? 0.5 : 0.46), p, 0.92);
        line(ctx, ax - Math.cos(ang) * cell * 0.4, ay - Math.sin(ang) * cell * 0.4, ax, ay, tone, 0.7, cell * 0.05);
      } else if (t >= w1 && t < w1 + 190) {
        p = seg(t, w1, w1 + 190);
        ring(ctx, tx, ty, cell * (0.2 + 0.3 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.035);
      }
    }
    if (t >= 760 && t < 1000) {
      p = seg(t, 760, 1000);
      ring(ctx, tx, ty, cell * (0.22 + 0.24 * easeOut(p)), '#c9302c', (1 - p) * 0.85, cell * 0.045);
      line(ctx, tx - cell * 0.2, ty - cell * 0.16, tx + cell * 0.18, ty + cell * 0.2, '#c9302c', (1 - p) * 0.8, cell * 0.04);
      line(ctx, tx + cell * 0.2, ty - cell * 0.18, tx - cell * 0.16, ty + cell * 0.2, '#c9302c', (1 - p) * 0.8, cell * 0.04);
    }
  } else if (kind === 'baiyi') {
    // 吕蒙·白衣渡江：180–420ms 白衣「蒙」字虚影沿弧线飞到目标；命中白月牙；430–700ms 一道白线回卡（只由主目标那笔画）
    var bS = 180, bE = 420;
    if (t >= bS - 70 && t < bE + 190) {
      nx = -dy / ml; ny = dx / ml;
      mx = (cx + tx) / 2 + nx * cell * 0.45; my = (cy + ty) / 2 + ny * cell * 0.45;
      if (t < bE) {
        e = easeInOut(seg(t, bS, bE));
        ax = (1 - e) * (1 - e) * cx + 2 * (1 - e) * e * mx + e * e * tx;
        ay = (1 - e) * (1 - e) * cy + 2 * (1 - e) * e * my + e * e * ty;
        p = clamp01((t - (bS - 70)) / 90) * 0.95;
        if (t >= bS) {
          ctx.save();
          ctx.globalAlpha *= p;
          ctx.fillStyle = 'rgba(226,240,255,0.42)';
          ctx.beginPath(); ctx.arc(ax, ay, cell * 0.36, 0, TAU); ctx.fill();
          ctx.fillStyle = 'rgba(250,253,255,0.96)';
          ctx.font = 'bold ' + Math.round(cell * 0.5) + 'px "STXingkai","Kaiti SC","KaiTi",serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('蒙', ax, ay);
          ctx.restore();
          // 身后的白弧尾
          e = easeInOut(seg(Math.max(bS, t - 70), bS, bE));
          var tlx = (1 - e) * (1 - e) * cx + 2 * (1 - e) * e * mx + e * e * tx;
          var tly = (1 - e) * (1 - e) * cy + 2 * (1 - e) * e * my + e * e * ty;
          line(ctx, tlx, tly, ax, ay, 'rgba(236,246,255,0.75)', p * 0.85, cell * 0.06);
        }
        line(ctx, cx, cy, ax, ay, 'rgba(226,240,255,0.45)', p * 0.5, cell * 0.035);
      } else {
        e = seg(t, bE, bE + 190);
        sd.drawSlash(ctx, tx, ty, ang, cell * 0.42, 1, (1 - e) * 0.9);
      }
    }
    if (sg === 0 && t >= 430 && t < 700) {
      p = easeInOut(seg(t, 430, 700));
      q = Math.min(1, p + 0.12);
      line(ctx, lerp(tx, cx, p), lerp(ty, cy, p), lerp(tx, cx, q), lerp(ty, cy, q), 'rgba(240,248,255,0.85)', 0.8, cell * 0.05);
    }
  } else if (kind === 'changqu') {
    // 李典·长驱直入：0–320ms 卡边枪尖聚三朵小梨花 → 320–460ms 突刺到目标（460 命中）→ 命中环
    if (t < 320) {
      q = seg(t, 0, 320);
      ax = cx + Math.cos(ang) * cell * (0.68 + 0.14 * q); ay = cy + Math.sin(ang) * cell * (0.68 + 0.14 * q);
      sd.drawWeapon(ctx, 'pearSpear', cx + Math.cos(ang) * cell * 0.1, cy + Math.sin(ang) * cell * 0.1, ang, cell * 0.62, { gold: true, cell: cell, tone: tone, alpha: 0.9 });
      for (i = 0; i < 3; i++) {
        dot(ctx, ax + Math.cos(i * 2.1 + t / 130) * cell * 0.12, ay + Math.sin(i * 2.1 + t / 130) * cell * 0.12, cell * 0.05, i === 1 ? '#ffffff' : '#ffe9a8', (0.35 + 0.4 * q) * (sg === 0 ? 1 : 0.7));
      }
    } else if (t < H) {
      p = easeOut(seg(t, 320, H));
      ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
      if (sg === 0) {
        line(ctx, cx, cy, ax, ay, tone, 0.85, cell * 0.06);
        sd.drawWeapon(ctx, 'pearSpear', ax - Math.cos(ang) * cell * 0.62, ay - Math.sin(ang) * cell * 0.62, ang, cell * 0.62, { gold: true, cell: cell, tone: tone });
      } else {
        // 两道分叉枪影：比主刺细、淡
        line(ctx, lerp(cx, tx, 0.25), lerp(cy, ty, 0.25), ax, ay, '#ffe9a8', 0.7, cell * 0.042);
      }
    } else if (t < H + 220) {
      p = seg(t, H, H + 220);
      ring(ctx, tx, ty, cell * (0.18 + 0.28 * easeOut(p)), sg === 0 ? tone : '#ffe9a8', (1 - p) * 0.8, cell * 0.035);
    }
  } else if (kind === 'kurou') {
    // 黄盖·苦肉火计：0–220ms 冷色剑指向目标 → 220–620ms 三团火沿路径走到目标 → 620ms 火环 + 持续火苗
    if (t < 760) {
      p = easeOut(seg(t, 0, 220));
      len = cell * (0.5 + 0.3 * p);
      sd.drawWeapon(ctx, 'jian', cx + Math.cos(ang) * cell * 0.25, cy + Math.sin(ang) * cell * 0.25, ang, len, { gold: true, cell: cell, tone: '#a9d6e6', alpha: 0.55 + 0.35 * p });
    }
    if (t >= 220 && t < H) {
      p = seg(t, 220, H);
      for (i = 0; i < 3; i++) {
        q = clamp01(p * 1.45 - i * 0.16);
        ax = lerp(cx, tx, q) + Math.sin((t + i * 90) / 70) * cell * 0.07;
        ay = lerp(cy, ty, q) - cell * 0.04 + Math.cos((t + i * 70) / 60) * cell * 0.05;
        if (q > 0.02) flame(ctx, ax, ay, cell * (0.14 + 0.035 * i), t + i * 60);
      }
    }
    if (t >= H && t < H + 460) {
      p = seg(t, H, H + 460);
      ring(ctx, tx, ty, cell * (0.24 + 0.34 * easeOut(p)), '#e8503a', (1 - p) * 0.9, cell * 0.05);
      flame(ctx, tx + Math.sin(t / 60) * cell * 0.05, ty - cell * 0.04, cell * (0.2 + 0.05 * Math.sin(t / 50)), t);
    }
  } else if (kind === 'yanren') {
    // 张苞·燕人三连刺：260 / 420 / 580ms 各一刺，枪尖每刺都伸到敌人字前，段间收回一半
    var yAt = [260, 420, 580], yi;
    for (yi = 0; yi < 3; yi++) {
      var yh = yAt[yi];
      if (t < yh - 130 || t >= yh + 110) continue;
      f = t < yh ? lerp(0.15, 1, easeOut(seg(t, yh - 130, yh))) : lerp(1, 0.5, easeOut(seg(t, yh, yh + 100)));
      ax = lerp(cx, tx, f); ay = lerp(cy, ty, f);
      line(ctx, lerp(cx, tx, 0.1), lerp(cy, ty, 0.1), ax, ay, tone, 0.9, cell * 0.055);
      sd.drawWeapon(ctx, 'ironSpear', ax - Math.cos(ang) * cell * 0.42, ay - Math.sin(ang) * cell * 0.42, ang, cell * 0.42, { gold: true, cell: cell, tone: tone });
      if (t >= yh && t < yh + 120) {
        p = seg(t, yh, yh + 120);
        ring(ctx, tx, ty, cell * (0.16 + 0.24 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.03);
      }
    }
  } else if (kind === 'qiaobian') {
    // 张郃·巧变回马枪：主目标 200–360 去程（360 命中）→ 360–420 一磕 → 420–620 旋转飞回（620 再中主目标）；身后敌人 540 被回程扫到
    if (sg === 0) {
      if (t >= 200 && t < 360) {
        p = easeOut(seg(t, 200, 360));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
        sd.drawWeapon(ctx, 'pearSpear', ax - Math.cos(ang) * cell * 0.82, ay - Math.sin(ang) * cell * 0.82, ang, cell * 0.82, { gold: true, cell: cell, tone: tone });
      } else if (t >= 360 && t < 420) {
        p = seg(t, 360, 420);
        ring(ctx, tx, ty, cell * (0.18 + 0.2 * easeOut(p)), tone, (1 - p) * 0.75, cell * 0.03);
      } else if (t >= 420 && t < 640) {
        p = easeIn(seg(t, 420, 620));
        ax = lerp(tx, cx, p); ay = lerp(ty, cy, p);
        var qa = ang + Math.PI + p * TAU;
        sd.drawWeapon(ctx, 'pearSpear', ax - Math.cos(qa) * cell * 0.45, ay - Math.sin(qa) * cell * 0.45, qa, cell * 0.82, { gold: true, cell: cell, tone: tone, alpha: 0.9 });
        line(ctx, lerp(tx, cx, p), lerp(ty, cy, p), lerp(tx, cx, Math.min(1, p + 0.1)), lerp(ty, cy, Math.min(1, p + 0.1)), tone, 0.4, cell * 0.03);
        if (t >= 620) {
          p = seg(t, 620, 660);
          ring(ctx, tx, ty, cell * (0.16 + 0.24 * easeOut(p)), tone, (1 - p) * 0.85, cell * 0.03);
        }
      }
    } else if (t >= 400 && t < 640) {
      p = easeOut(seg(t, 400, 540));
      ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
      line(ctx, lerp(cx, tx, 0.35), lerp(cy, ty, 0.35), ax, ay, tone, 0.7 * (1 - seg(t, 540, 640) * 0.6), cell * 0.045);
      if (t >= 540 && t < 640) {
        p = seg(t, 540, 640);
        ring(ctx, tx, ty, cell * (0.15 + 0.22 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.03);
      }
    }
  } else if (kind === 'pojun') {
    // 关平·破军震地：0–220 举枪 → 220–420 杵下（420 命中主目标）→ 地裂细纹 + 震地环；周围敌人 440 起地面余震
    if (sg === 0 && t < 220) {
      p = easeOut(seg(t, 0, 220));
      sd.drawWeapon(ctx, 'hookSpear', cx, cy - cell * 0.1 - cell * 0.62 * p, -Math.PI / 2, cell * 0.72, { gold: true, cell: cell, tone: tone, alpha: 0.9 });
    } else if (sg === 0 && t < H) {
      p = easeIn(seg(t, 220, H));
      var pTipY = lerp(ty - cell * 0.95, ty - cell * 0.05, p);
      sd.drawWeapon(ctx, 'hookSpear', tx, pTipY - cell * 0.82, Math.PI / 2, cell * 0.82, { gold: true, cell: cell, tone: tone });
    }
    if (t >= H && t < H + 440) {
      p = seg(t, H, H + 440);
      ring(ctx, tx, ty + cell * 0.08, cell * (0.22 + (sg === 0 ? 0.62 : 0.38) * easeOut(p)), tone, (1 - p) * 0.85, cell * 0.05);
      if (sg === 0) {
        for (i = 0; i < 6; i++) {
          var ca = i * Math.PI / 3 + 0.3, cr0 = cell * (0.14 + 0.28 * p), cr1 = cr0 + cell * 0.18 * (1 - p);
          line(ctx, tx + Math.cos(ca) * cr0, ty + Math.sin(ca) * cr0 * 0.7 + cell * 0.08, tx + Math.cos(ca) * cr1, ty + Math.sin(ca) * cr1 * 0.7 + cell * 0.08, '#5a3a1a', (1 - p) * 0.8, cell * 0.03);
        }
      }
    }
  } else if (kind === 'huxiao') {
    // 关兴·虎啸锁喉：0–220 收枪蓄力 → 220–380 极快直刺（三道速度线，380 命中）→ 命中环 + 敌人字上方扣一个细环
    if (t < 220) {
      p = easeOut(seg(t, 0, 220));
      sd.drawWeapon(ctx, 'ironSpear', cx - Math.cos(ang) * cell * 0.28, cy - Math.sin(ang) * cell * 0.28 - cell * 0.04, ang, cell * (0.36 + 0.1 * p), { gold: true, cell: cell, tone: tone, alpha: 0.85 });
    } else if (t < H) {
      p = easeOut(seg(t, 220, H));
      ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
      for (i = -1; i <= 1; i++) {
        line(ctx, cx - Math.sin(ang) * i * cell * 0.09, cy + Math.cos(ang) * i * cell * 0.09,
          ax - Math.sin(ang) * i * cell * 0.09 - Math.cos(ang) * cell * 0.3, ay + Math.cos(ang) * i * cell * 0.09 - Math.sin(ang) * cell * 0.3, '#fff2c8', 0.55, cell * 0.03);
      }
      sd.drawWeapon(ctx, 'ironSpear', ax - Math.cos(ang) * cell * 0.72, ay - Math.sin(ang) * cell * 0.72, ang, cell * 0.72, { gold: true, cell: cell, tone: tone });
    } else if (t < H + 380) {
      p = seg(t, H, H + 380);
      ring(ctx, tx, ty, cell * (0.2 + 0.3 * easeOut(p)), tone, (1 - p) * 0.85, cell * 0.04);
      ring(ctx, tx, ty - cell * 0.42, cell * 0.17, '#f2c23e', (1 - p) * 0.9, cell * 0.032);
    }
  } else if (kind === 'gongxin') {
    // 马谡·攻心（不造成伤害）：0–200 收剑 → 200–360 直刺送出一缕青色剑气 → 360 起目标处三圈青色回旋波纹
    if (t < 200) {
      p = easeOut(seg(t, 0, 200));
      sd.drawWeapon(ctx, 'kuojian', cx - Math.cos(ang) * cell * 0.18, cy - Math.sin(ang) * cell * 0.18, ang, cell * (0.38 + 0.1 * p), { gold: true, cell: cell, tone: tone, alpha: 0.85 });
    } else if (t < H) {
      p = easeOut(seg(t, 200, H));
      ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
      line(ctx, cx, cy, ax, ay, 'rgba(85,207,197,0.7)', 0.8, cell * 0.045);
      for (i = 0; i < 4; i++) {
        q = (i + 1) / 5;
        if (q > p) continue;
        dot(ctx, lerp(cx, tx, q), lerp(cy, ty, q) + Math.sin(q * 9 + t / 60) * cell * 0.06, cell * 0.045, '#8fe8dc', 0.85);
      }
    } else if (t < H + 520) {
      p = seg(t, H, H + 520);
      for (i = 0; i < 3; i++) ring(ctx, tx, ty, cell * (0.18 + 0.11 * i + 0.18 * p), '#55cfc5', (1 - p) * (0.8 - i * 0.2), cell * 0.03);
    }
  } else if (kind === 'jianyu') {
    // 黄祖·箭雨：60–240 卡左上抬弓拉满（只画一次）→ 240–380 三支箭抛物线落到目标（380 命中）
    // 2026-12-27：弓/箭起点改持弓手位（卡左缘），不再固定偏半格（两字牌时偏到名字中间）
    var jh = heroHand(cx, cy, cell, an);
    if (sg === 0 && t >= 60 && t < 360) {
      p = easeInOut(seg(t, 60, 240));
      sd.drawBowString(ctx, jh.x, jh.y - cell * 0.05, ang - 0.85 * p, cell * 0.58, p, t < 240, 0.9);
    }
    if (t >= 180 && t < H) {
      p = seg(t, 180, H);
      e = easeOut(p);
      ax = lerp(jh.x, tx, e);
      ay = lerp(jh.y - cell * 0.4, ty, e) - Math.sin(p * Math.PI) * cell * 0.9;
      for (i = -1; i <= 1; i++) {
        ctx.save();
        ctx.translate(ax + i * cell * 0.1, ay - Math.abs(i) * cell * 0.05);
        ctx.rotate(Math.PI / 2 + (0.5 - e) * 1.2);
        sd.drawWeapon(ctx, 'gong', 0, 0, 0, cell * 0.5, { gold: true, cell: cell, tone: tone });
        ctx.restore();
      }
    } else if (t >= H && t < H + 220) {
      p = seg(t, H, H + 220);
      ring(ctx, tx, ty, cell * (0.16 + 0.26 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.03);
    }
  } else if (kind === 'lianzhu') {
    // 马忠·连珠箭：300 / 400 / 500 / 600ms 四箭依次射向主目标；最后一箭后淡蓝减速环
    // 2026-12-27：箭与弓从持弓手位（卡左缘）出发，和待机武器同位；不再从两字牌正中出箭
    var lAt = [300, 400, 500, 600], li;
    var lh0 = heroHand(cx, cy, cell, an), lAng = Math.atan2(ty - lh0.y, tx - lh0.x);
    for (li = 0; li < 4; li++) {
      var lh = lAt[li];
      if (t >= lh - 150 && t < lh) {
        p = easeOut(seg(t, lh - 150, lh));
        ax = lerp(lh0.x, tx, p); ay = lerp(lh0.y, ty, p);
        line(ctx, ax - Math.cos(lAng) * cell * 0.36, ay - Math.sin(lAng) * cell * 0.36, ax, ay, '#f2c23e', 0.8, cell * 0.045);
        sd.drawWeapon(ctx, 'gong', ax - Math.cos(lAng) * cell * 0.52, ay - Math.sin(lAng) * cell * 0.52, lAng, cell * 0.52, { gold: true, cell: cell, tone: tone });
      } else if (t >= lh && t < lh + 150) {
        p = seg(t, lh, lh + 150);
        ring(ctx, tx, ty, cell * (0.12 + 0.16 * easeOut(p)), tone, (1 - p) * 0.7, cell * 0.025);
      }
    }
    if (t >= 600 && t < 920) {
      p = seg(t, 600, 920);
      ring(ctx, tx, ty, cell * (0.3 + 0.18 * easeOut(p)), '#4a7fb5', (1 - p) * 0.75, cell * 0.035);
    }
  } else if (kind === 'tiaoshuai') {
    // 方天画戟·挑摔：160–300 戟尖伸到目标（300 命中）→ 300–410 把敌人挑到半空 → 410–470 抡下 → 470 落地砸倒一片
    if (t >= 120 && t < 420) {
      p = seg(t, 160, 300);
      e = t < 300 ? easeOut(p) : 1;
      ax = lerp(cx, tx, e); ay = lerp(cy, ty, e);
      if (t >= 300) { q = Math.sin(seg(t, 300, 420) * Math.PI); ay -= cell * 0.55 * (seg(t, 300, 410) < 1 ? easeOut(seg(t, 300, 410)) : 1 - easeIn(seg(t, 410, 420))); }
      sd.drawWeapon(ctx, 'halberd', ax - Math.cos(ang) * cell * 0.85, ay - Math.sin(ang) * cell * 0.85, ang, cell * 0.85, { gold: true, cell: cell, tone: tone });
      if (t >= 300 && t < 380) { p = seg(t, 300, 380); ring(ctx, tx, ty, cell * (0.2 + 0.2 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.035); }
    }
    if (t >= 470 && t < 760) {
      p = seg(t, 470, 760);
      ring(ctx, tx, ty + cell * 0.06, cell * (0.24 + 0.5 * easeOut(p)), tone, (1 - p) * 0.9, cell * 0.05);
      ring(ctx, tx, ty + cell * 0.06, cell * (0.16 + 0.28 * easeOut(p)), '#8a5a2a', (1 - p) * 0.6, cell * 0.04);
    }
  } else if (kind === 'langhao') {
    // 狼牙棒·狼嚎 / 虎啸战刀·虎啸：0–380 卡面两圈声波扩到 1.5 格；200 起友军格子金边（在 heroSkillFx 里加 fx）
    if (t >= 120 && t < 500) {
      for (i = 0; i < 2; i++) {
        q = seg(t, 120 + i * 90, 420 + i * 90);
        if (q <= 0 || q >= 1) continue;
        ring(ctx, cx, cy, cell * (0.75 + 0.8 * easeOut(q)), i === 0 ? tone : '#fff1c0', (1 - q) * 0.7, cell * 0.05);
      }
    }
    if (t >= 560 && t < 800) {
      // 典韦自己再抡一锤
      p = easeIn(seg(t, 560, 760));
      ax = cx - cell * (0.5 + 0.3 * p); ay = cy - cell * (0.7 - 0.55 * p);
      sd.drawWeapon(ctx, 'chui', ax, ay, Math.PI * 0.92, cell * 0.5, { gold: true, cell: cell, tone: tone, big: true });
    }
  } else if (kind === 'swordart') {
    // 剑类通用（工作默认数值）：君子剑 = 目标及周围 1 格青白剑气横扫；小人剑 = 目标处自下而上一记阴刀 + 减速环
    var saMode = s.mode || '';
    if (saMode !== 'xiaoren') {
      if (t >= H - 160 && t < H + 240) {
        p = seg(t, H - 160, H);
        if (t < H) {
          ax = lerp(cx, tx, easeOut(p)); ay = lerp(cy, ty, easeOut(p));
          sd.drawSlash(ctx, ax, ay, ang, cell * 0.44, p, 0.9);
        }
        if (t >= H) {
          q = seg(t, H, H + 240);
          ring(ctx, tx, ty, cell * (0.55 + 0.45 * easeOut(q)), '#bfe8ff', (1 - q) * 0.65, cell * 0.04);
        }
      }
    }
    if (saMode !== 'junzi') {
      var xAt = H + (saMode === 'both' ? 220 : 0);
      if (t >= xAt - 140 && t < xAt + 240) {
        if (t < xAt) {
          p = easeOut(seg(t, xAt - 140, xAt));
          ax = lerp(cx, tx, p); ay = lerp(cy, ty, p) + cell * 0.25 * (1 - p);
          line(ctx, ax - cell * 0.05, ay + cell * 0.22, ax + cell * 0.15, ay - cell * 0.22, '#3a2a5a', 0.85, cell * 0.07);
        } else {
          q = seg(t, xAt, xAt + 240);
          ring(ctx, tx, ty, cell * (0.2 + 0.22 * easeOut(q)), '#7a5ab5', (1 - q) * 0.8, cell * 0.035);
          if (saMode !== 'both') ring(ctx, tx, ty, cell * (0.34 + 0.16 * easeOut(q)), '#4a7fb5', (1 - q) * 0.5, cell * 0.03);
        }
      }
    }
  } else if (kind === 'lihua') {
    // 梨花枪：660ms 起每朵梨花飞到目标（延迟由 heroSkillFx 按 55ms 错开）
    if (t >= H - 300 && t < H + 200) {
      if (t < H) {
        p = easeOut(seg(t, H - 300, H));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p) - Math.sin(p * Math.PI) * cell * 0.35;
        petal(ctx, ax, ay, cell * 0.13, t / 40, '#ffffff', 0.95);
      } else {
        p = seg(t, H, H + 200);
        petal(ctx, tx + Math.cos(t / 60) * cell * 0.12, ty + Math.sin(t / 50) * cell * 0.12, cell * 0.12 * (1 - 0.4 * p), t / 30, '#ffffff', 1 - p);
        ring(ctx, tx, ty, cell * (0.14 + 0.2 * easeOut(p)), '#ffffff', (1 - p) * 0.6, cell * 0.025);
      }
    }
  } else if (kind === 'dugu') {
    // 独孤九剑：一柄细长飞剑从卡边沿弧线穿到目标
    if (t >= H - 200 && t < H + 220) {
      if (t < H) {
        p = easeOut(seg(t, H - 200, H));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p) - Math.sin(p * Math.PI) * cell * 0.25;
        line(ctx, ax - Math.cos(ang) * cell * 0.5, ay - Math.sin(ang) * cell * 0.5, ax, ay, '#dfe6f2', 0.9, cell * 0.05);
        line(ctx, ax - Math.cos(ang) * cell * 0.3, ay - Math.sin(ang) * cell * 0.3, ax, ay, '#8fb4e8', 0.8, cell * 0.025);
      } else {
        p = seg(t, H, H + 220);
        ring(ctx, tx, ty, cell * (0.16 + 0.22 * easeOut(p)), '#dfe6f2', (1 - p) * 0.75, cell * 0.03);
      }
    }
  } else if (kind === 'firevolley') {
    // 诸葛连弩：三支火箭依次射向目标（2026-12-27：从持弓手位出发，不再从两字牌正中出箭）
    var fh = heroHand(cx, cy, cell, an), fAng = Math.atan2(ty - fh.y, tx - fh.x);
    for (i = 0; i < 3; i++) {
      var fAt = H + i * 45;
      if (t >= fAt - 150 && t < fAt) {
        p = easeOut(seg(t, fAt - 150, fAt));
        ax = lerp(fh.x, tx, p); ay = lerp(fh.y, ty, p) - (i - 1) * cell * 0.08 * Math.sin(p * Math.PI);
        line(ctx, ax - Math.cos(fAng) * cell * 0.4, ay - Math.sin(fAng) * cell * 0.4, ax, ay, '#f2c23e', 0.85, cell * 0.05);
        flame(ctx, ax - Math.cos(fAng) * cell * 0.18, ay - Math.sin(fAng) * cell * 0.18, cell * 0.07, t + i * 40);
      } else if (t >= fAt && t < fAt + 160) {
        p = seg(t, fAt, fAt + 160);
        ring(ctx, tx, ty, cell * (0.12 + 0.14 * easeOut(p)), '#e8503a', (1 - p) * 0.7, cell * 0.025);
      }
    }
  } else if (kind === 'feiqiang') {
    // 龙胆亮银枪（飞枪）：银白长枪从牌边飞向目标
    if (t >= H - 220 && t < H + 200) {
      if (t < H) {
        p = easeOut(seg(t, H - 220, H));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
        sd.drawWeapon(ctx, 'silverSpear', ax - Math.cos(ang) * cell * 0.8, ay - Math.sin(ang) * cell * 0.8, ang, cell * 0.8, { gold: true, cell: cell, tone: '#dfe6f2' });
        line(ctx, ax - Math.cos(ang) * cell * 1.2, ay - Math.sin(ang) * cell * 1.2, ax - Math.cos(ang) * cell * 0.6, ay - Math.sin(ang) * cell * 0.6, '#dfe6f2', 0.5, cell * 0.035);
      } else {
        p = seg(t, H, H + 200);
        ring(ctx, tx, ty, cell * (0.16 + 0.24 * easeOut(p)), '#dfe6f2', (1 - p) * 0.8, cell * 0.03);
      }
    }
  } else if (kind === 'eagle') {
    // 射雕弓·老鹰：一只鹰影沿敌军来路俯冲到目标（延迟 230ms 一个，由 heroSkillFx 错开）
    var eh = heroHand(cx, cy, cell, an);
    if (t >= H - 300 && t < H + 240) {
      if (t < H) {
        p = easeOut(seg(t, H - 300, H));
        nx = -dy / ml; ny = dx / ml;
        ax = lerp(eh.x, tx, p); ay = lerp(eh.y - cell * 0.5, ty, p) - Math.sin(p * Math.PI) * cell * 0.3;
        ctx.save();
        ctx.translate(ax, ay); ctx.rotate(ang + Math.PI / 2);
        ctx.globalAlpha *= 0.9;
        ctx.fillStyle = '#4a3520';
        ctx.beginPath();
        var ew = cell * 0.3 * (0.75 + 0.25 * Math.sin(t / 50));
        ctx.moveTo(0, -cell * 0.1);
        ctx.lineTo(-ew, -cell * 0.02); ctx.lineTo(-ew * 0.4, cell * 0.08); ctx.lineTo(0, cell * 0.04);
        ctx.lineTo(ew * 0.4, cell * 0.08); ctx.lineTo(ew, -cell * 0.02);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d9a63c';
        ctx.beginPath(); ctx.moveTo(0, -cell * 0.19); ctx.lineTo(-cell * 0.035, -cell * 0.08); ctx.lineTo(cell * 0.035, -cell * 0.08); ctx.closePath(); ctx.fill();
        ctx.restore();
      } else {
        p = seg(t, H, H + 240);
        ring(ctx, tx, ty, cell * (0.16 + 0.24 * easeOut(p)), '#8a5a2a', (1 - p) * 0.75, cell * 0.03);
      }
    }
  } else if (kind === 'firedragon') {
    // 铁胎弓·火龙：卡边一道火龙弧线（路径上的火由 firezone 状态画）
    var dh = heroHand(cx, cy, cell, an);
    if (t >= 0 && t < 900) {
      p = easeOut(seg(t, 0, H));
      ax = dh.x + Math.cos(ang) * cell * (0.6 + 0.6 * p); ay = dh.y + Math.sin(ang) * cell * (0.6 + 0.6 * p);
      flame(ctx, ax, ay, cell * 0.18 * p, t);
      ring(ctx, dh.x, dh.y, cell * (0.5 + 0.4 * p), '#e8503a', (1 - p) * 0.6, cell * 0.04);
    }
  } else if (kind === 'ricochet') {
    // 霸王弓·弹射：箭从主目标附近折向被弹到的敌人（延迟 180ms）
    var rh = heroHand(cx, cy, cell, an), rAng = Math.atan2(ty - rh.y, tx - rh.x);
    if (t >= H - 220 && t < H + 200) {
      if (t < H) {
        p = easeOut(seg(t, H - 220, H));
        ax = lerp(rh.x, tx, p); ay = lerp(rh.y, ty, p);
        sd.drawWeapon(ctx, 'gong', ax - Math.cos(rAng) * cell * 0.6, ay - Math.sin(rAng) * cell * 0.6, rAng, cell * 0.6, { gold: true, cell: cell, tone: tone });
        line(ctx, ax - Math.cos(rAng) * cell * 1.0, ay - Math.sin(rAng) * cell * 1.0, ax - Math.cos(rAng) * cell * 0.55, ay - Math.sin(rAng) * cell * 0.55, '#f2c23e', 0.5, cell * 0.035);
      } else {
        p = seg(t, H, H + 200);
        ring(ctx, tx, ty, cell * (0.15 + 0.22 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.03);
      }
    }
  } else if (kind === 'meteor') {
    // 七星刀·流星雨：蓝白流星从目标上方斜落
    if (t >= H - 260 && t < H + 240) {
      if (t < H) {
        p = easeIn(seg(t, H - 260, H));
        for (i = -1; i <= 1; i++) {
          ax = tx + i * cell * 0.22 - cell * 0.5 * (1 - p); ay = ty - cell * 1.2 * (1 - p) + i * cell * 0.1;
          line(ctx, ax, ay, ax + cell * 0.34, ay + cell * 0.2, i === 0 ? '#eaf4ff' : '#a9d6e6', 0.85, cell * (i === 0 ? 0.06 : 0.04));
          dot(ctx, ax + cell * 0.34, ay + cell * 0.2, cell * (i === 0 ? 0.08 : 0.055), '#ffffff', 0.95);
        }
      } else {
        p = seg(t, H, H + 240);
        ring(ctx, tx, ty, cell * (0.22 + 0.32 * easeOut(p)), '#a9d6e6', (1 - p) * 0.85, cell * 0.04);
      }
    }
  } else if (kind === 'hutou') {
    // 虎头湛金枪（非马超）：三道金枪从上方并排钉到目标
    if (t >= H - 260 && t < H + 240) {
      if (t < H) {
        p = easeIn(seg(t, H - 260, H));
        for (i = -1; i <= 1; i++) {
          ax = tx + i * cell * 0.2; ay = lerp(ty - cell * 1.1, ty - cell * 0.08, p);
          sd.drawWeapon(ctx, 'goldSpear', ax - Math.cos(Math.PI / 2) * cell * 0.6, ay - cell * 0.6, Math.PI / 2, cell * 0.62, { gold: true, cell: cell, tone: '#f2c23e' });
        }
      } else {
        p = seg(t, H, H + 240);
        ring(ctx, tx, ty, cell * (0.2 + 0.3 * easeOut(p)), '#f2c23e', (1 - p) * 0.85, cell * 0.04);
      }
    }
  } else if (kind === 'gouliao') {
    // 钩镰枪：钩线从卡边甩到目标（540 命中）→ 钩倒（目标处淡金环；回拖 40ms 后由 heroSkillFx 加拖拽环）
    if (t >= H - 280 && t < H + 320) {
      if (t < H) {
        p = easeOut(seg(t, H - 280, H));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p) - Math.sin(p * Math.PI) * cell * 0.2;
        line(ctx, cx, cy, ax, ay, tone, 0.85, cell * 0.045);
        sd.drawWeapon(ctx, 'hookSpear', ax - Math.cos(ang) * cell * 0.55, ay - Math.sin(ang) * cell * 0.55, ang, cell * 0.55, { gold: true, cell: cell, tone: tone });
      } else if (t < H + 160) {
        p = seg(t, H, H + 160);
        ring(ctx, tx, ty, cell * (0.18 + 0.24 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.035);
      } else {
        p = seg(t, H + 160, H + 320);
        line(ctx, tx - Math.cos(ang) * cell * 0.3 * p, ty - Math.sin(ang) * cell * 0.3 * p, tx - Math.cos(ang) * cell * (0.3 * p + 0.2), ty - Math.sin(ang) * cell * (0.3 * p + 0.2), tone, (1 - p) * 0.8, cell * 0.04);
      }
    }
  } else if (kind === 'goldHit') {
    // 古锭刀·首击：目标处一颗金色小亮星（得 1 馒头）
    if (t < 500) {
      p = seg(t, 0, 500);
      ring(ctx, tx, ty, cell * (0.2 + 0.2 * easeOut(p)), '#f2c23e', (1 - p) * 0.85, cell * 0.035);
      dot(ctx, tx, ty - cell * 0.3 - cell * 0.25 * easeOut(p), cell * 0.07 * (1 - p * 0.5), '#ffe9a8', 1 - p);
    }
  } else if (kind === 'heavy') {
    // 绿装重击：一道粗金线砸到目标（540 命中）
    if (t >= H - 200 && t < H + 220) {
      if (t < H) {
        p = easeOut(seg(t, H - 200, H));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
        line(ctx, cx, cy, ax, ay, tone, 0.85, cell * 0.1);
        line(ctx, cx, cy, ax, ay, '#fff6d8', 0.8, cell * 0.035);
      } else {
        p = seg(t, H, H + 220);
        ring(ctx, tx, ty, cell * (0.22 + 0.3 * easeOut(p)), tone, (1 - p) * 0.85, cell * 0.045);
      }
    }
  } else if (kind === 'pierceBack') {
    // 长枪：枪影越过主目标继续钉到身后敌人（620 命中）
    if (t >= H - 280 && t < H + 200) {
      if (t < H) {
        p = easeOut(seg(t, H - 280, H));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
        line(ctx, cx + Math.cos(ang) * cell * 0.6, cy + Math.sin(ang) * cell * 0.6, ax, ay, tone, 0.75, cell * 0.05);
        line(ctx, cx + Math.cos(ang) * cell * 0.6, cy + Math.sin(ang) * cell * 0.6, ax, ay, '#fff6d8', 0.7, cell * 0.022);
      } else {
        p = seg(t, H, H + 200);
        ring(ctx, tx, ty, cell * (0.16 + 0.22 * easeOut(p)), tone, (1 - p) * 0.8, cell * 0.03);
      }
    }
  } else if (kind === 'bladeWave') {
    // 三尖刀·刀气：月牙刀气沿直线扫到每个目标（540 命中）
    if (t >= H - 200 && t < H + 240) {
      if (t < H) {
        p = easeOut(seg(t, H - 200, H));
        ax = lerp(cx, tx, p); ay = lerp(cy, ty, p);
        sd.drawSlash(ctx, ax, ay, ang, cell * 0.42, 1, 0.9);
      } else {
        p = seg(t, H, H + 240);
        sd.drawSlash(ctx, tx, ty, ang, cell * 0.42, 1, (1 - p) * 0.8);
        ring(ctx, tx, ty, cell * (0.18 + 0.26 * easeOut(p)), tone, (1 - p) * 0.7, cell * 0.035);
      }
    }
  }
  return true;
}

module.exports = { draw: draw, KINDS: KINDS };
