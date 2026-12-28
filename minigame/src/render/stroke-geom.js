'use strict';
// 笔画动画的纯几何/时间求值：输入动画记录与时间（毫秒），输出各阶段的位置、角度、长度、字身变形与命中时刻。
// 不碰 canvas、不用时间接口和随机数——同一输入同一时刻结果完全一致，可在 Node 里直接做时间快照测试。
// 2026-12-22 v0.6.16 按一手 24fps 抽帧重做（见 docs/02-需求/47、48、52）：
//   刀 morphSlash（整字弯折→淡金~亮黄月牙→回正，无飞行物）
//   弓 bowWarp（整字拉弯→离弦射小号细线墨箭→回正）
//   枪 muArrow（木旁整组化黑箭→离格只剩仓→穿行命中→木旁长回）
//   骑 attachedLine（字不动，从右上横画末端附着伸出极细线→命中收回）
//   锤 hammer / 矛 thrust 保留用户自设计语义，只按 bounds 收敛尺寸。
var animCfg = require('../config/anim.js');
var rigs = require('./stroke-rigs.js');
var B = animCfg.bounds;
var GBOX = animCfg.glyphBox * 1000;   // 字框在源格里的大小（毫格，0.62 格）
var TIP = 0.99;                       // 兵器尖端到尾端的比例（与 drawWeapon 各轮廓最远笔尖一致，用于命中不越目标格心）

function clamp01(p) { return p < 0 ? 0 : (p > 1 ? 1 : p); }
function lerp(a, b, p) { return a + (b - a) * p; }
function easeOut(p) { p = clamp01(p); return 1 - Math.pow(1 - p, 3); }
function easeIn(p) { p = clamp01(p); return p * p; }
function easeInOut(p) { p = clamp01(p); return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
function deg(d) { return d * Math.PI / 180; }

// 弓字变形（一手 74.25–74.58s）：整字拉成 W/双弧弓——上部抬起、下部往右下拉开。
function warpen(x, y, a) {
  var nx = x, ny = y;
  if (y < 55) {
    ny = y - a * (55 - y) * 0.30;
    nx = x + a * 3 * Math.sin(y / 100 * Math.PI);
  } else {
    nx = x + a * (y - 50) * 0.58;
    ny = y + a * (y - 50) * 0.20;
  }
  return [nx, ny];
}
// 刀字变形（一手 83.88–84.08s）：整字弯折成「フ/竖弯刀」——右侧与撇笔一起向中线弯，
// 上部略抬、下部往左下甩；幅度控制在字框内（字框 0.62 格，±12% 仍在源格内）。
function benden(x, y, a) {
  var t = y / 100, bow = Math.sin(t * Math.PI);
  var nx = x + a * bow * (x > 50 ? -7 : 5);
  var ny = y - a * bow * 7 + a * (x > 50 ? 3 : -2) * (t - 0.5);
  return [nx, ny];
}
function deformStrokes(type, a, fn) {
  var rig = rigs.rigOf(type), out = [], i, j, s, pts, np;
  if (!rig) return out;
  for (i = 0; i < rig.strokes.length; i++) {
    s = rig.strokes[i];
    pts = [];
    for (j = 0; j < s.pts.length; j++) {
      np = a ? fn(s.pts[j][0], s.pts[j][1], a) : [s.pts[j][0], s.pts[j][1]];
      pts.push(np);
    }
    out.push({ id: s.id, role: s.role, pts: pts, w: s.w.slice() });
  }
  return out;
}
// 返回变形后的笔画副本（不修改原始骨架表；测试用来断言变形幅度与可复现）
function warpStrokes(type, a) {
  return deformStrokes(type, a, type === 'dao' ? benden : warpen);
}
function bendStrokes(type, a) { return deformStrokes(type, a, benden); }

// 矛字蓄力「往后弯」：a∈[0,1]，字身整体向发射反方向弓起（离锚点越远弯得越多），
// 像拉弓一样把撇笔往后带。纯函数，不修改骨架。与弓的 warpen 分开，避免互相干扰。
function coilen(x, y, a) {
  var nx = x, ny = y;
  // 发射方向在 rig.anchor=[30,70]（撇笔起点，左下），故「往后」= 右上方向
  var back = (x - 30) / 70 + (70 - y) / 70;
  back = clamp01(back / 2);
  nx = x + a * back * 10;
  ny = y - a * back * 12;
  return [nx, ny];
}
function coilStrokes(type, a) { return deformStrokes(type, a, coilen); }

// 源格中心（源格范围 [cx-500, cx+500] × [cy-500, cy+500]，单位毫格）：
// 优先用 spawnStroke 传入的源格中心；没有时由兵种锚点反推（x1/y1 是字框内锚点）。
function sourceCell(anim) {
  if (typeof anim.cx === 'number' && typeof anim.cy === 'number') return { x: anim.cx, y: anim.cy };
  var rig = rigs.rigOf(anim.rig);
  if (rig) {
    var a = rig.anchor;
    return { x: anim.x1 - (a[0] - 50) / 100 * GBOX, y: anim.y1 - (a[1] - 50) / 100 * GBOX };
  }
  return { x: anim.x1, y: anim.y1 };
}
// 2026-12-27 弓系武将的「持弓手位」：与待机兵器同一点（卡片左缘往里 0.22 格、牌心往下 0.08 格），
// 不再拿两字牌正中间当弦心（马忠/黄祖普攻的弓会压在名字缝上，和待机武器位置对不上）。单位：毫格。
// 横放牌（dir=0）牌宽 ext 格：x = 牌心 - ext/2 格 + 0.22 格；竖放牌（dir=1）牌宽 1 格：x = 牌心 - 0.28 格，
// y 与 draw.js 待机武器一致（cr.y + cr.h * 0.58）。
function heroHandOf(anim) {
  var ext = (anim && anim.ext) || 1, dir = (anim && anim.dir) || 0;
  var cx = anim && anim.cx, cy = anim && anim.cy;
  if (typeof cx !== 'number' || typeof cy !== 'number') {
    var c = sourceCell(anim);
    cx = c.x; cy = c.y;
  }
  if (dir === 1) return { x: cx - 280, y: cy + 0.08 * ext * 1000 };
  return { x: cx - ext * 500 + 220, y: cy + 80 };
}
// 从格内一点 (x,y) 沿 ang 方向到源格内缩边界（留 pad）的最长射线距离：用于起手/蓄力阶段不越界。
function rayToCell(x, y, ang, cx, cy, pad) {
  var cos = Math.cos(ang), sin = Math.sin(ang);
  var pd = pad === undefined ? 40 : pad;
  var minX = cx - 500 + pd, maxX = cx + 500 - pd, minY = cy - 500 + pd, maxY = cy + 500 - pd;
  var t = 1e9;
  if (cos > 1e-6) t = Math.min(t, (maxX - x) / cos);
  else if (cos < -1e-6) t = Math.min(t, (minX - x) / cos);
  if (sin > 1e-6) t = Math.min(t, (maxY - y) / sin);
  else if (sin < -1e-6) t = Math.min(t, (minY - y) / sin);
  return Math.max(0, t);
}

// 2026-12-23 v0.6.21：逐将普攻 kind = 'ha_' + 武将 id（配置见 config/anim.js heroAtk）
function heroAtkOf(kind) {
  var HA;
  if (typeof kind !== 'string' || kind.indexOf('ha_') !== 0) return null;
  HA = animCfg.heroAtk[kind.slice(3)];
  return HA || null;
}

// 每种出手方式的时间线汇总
function timelineOf(kind) {
  if (kind.indexOf && kind.indexOf('ha_') === 0) {
    var ha = heroAtkOf(kind);
    if (!ha) return null;
    return { hitAt: ha.hitAt, total: ha.total, stabs: ha.stabs || null };
  }
  var T = animCfg.timeline[kind];
  if (!T) return null;
  if (kind === 'morphSlash') {
    var warpEnd = T.warp, bSnapEnd = warpEnd + T.snap, bSettleEnd = bSnapEnd + T.settle;
    return {
      warpEnd: warpEnd, snapEnd: bSnapEnd, settleEnd: bSettleEnd,
      bendEnd: warpEnd, slashEnd: bSnapEnd,
      hitAt: bSnapEnd, total: bSettleEnd + T.fade
    };
  }
  if (kind === 'bowWarp') {
    var iEnd = T.idle || 0, pullEnd = iEnd + T.pull, releaseEnd = pullEnd + T.release, bFlyEnd = releaseEnd + T.fly, bHitEnd = bFlyEnd + T.hit;
    return { idleEnd: iEnd, pullStart: iEnd, pullEnd: pullEnd, releaseEnd: releaseEnd, flyEnd: bFlyEnd, hitAt: bFlyEnd, hitEnd: bHitEnd, total: bHitEnd + (T.settle || 0) };
  }
  if (kind === 'muArrow') {
    var qIdle = T.idle || 0, coilEnd = qIdle + T.coil, thrustEnd = coilEnd + T.thrust, holdEnd = thrustEnd + T.hold, retractEnd = holdEnd + T.retract, regrowEnd = retractEnd + T.regrow;
    return { idleEnd: qIdle, coilEnd: coilEnd, thrustStart: coilEnd, morphEnd: coilEnd, thrustEnd: thrustEnd, detach: thrustEnd, flyEnd: thrustEnd, hitAt: thrustEnd, hitEnd: holdEnd, holdEnd: holdEnd, gapEnd: retractEnd, retractEnd: retractEnd, regrowStart: retractEnd, regrowEnd: regrowEnd, total: regrowEnd + (T.settle || 0) };
  }
  if (kind === 'attachedLine') {
    var aIdle = T.idle || 0, liftEnd = aIdle + T.lift, landEnd = liftEnd + T.land, chargeEnd = landEnd + T.charge, settleEnd = chargeEnd + T.settle;
    return { idleEnd: aIdle, liftEnd: liftEnd, landEnd: landEnd, chargeStart: landEnd, chargeEnd: chargeEnd, flyEnd: chargeEnd, hitAt: chargeEnd, hitEnd: settleEnd, settleEnd: settleEnd, total: settleEnd + T.fade };
  }
  // hammer：windup 脑后摇锤 → throw 抛出 → hitAt 在抛出结束（砸地那一刻）
  if (kind === 'hammer') return { windupEnd: T.windup, throwEnd: T.windup + T.throw, hitAt: T.windup + T.throw, impactAt: T.windup + T.throw, total: T.windup + T.throw + T.impact };
  // thrust（矛定稿）：待机→长蓄力后仰→蓄满微颤→整字猛前倾抛出→直线穿透命中→收势→撇笔长回→归位
  if (kind === 'thrust') {
    var tIdle = T.idle || 0, coilE = tIdle + T.coil, holdE = coilE + T.hold, throwE = holdE + T.throw, hitE = throwE + T.hit, recE = hitE + T.recover, rgE = recE + T.regrow;
    return { idleEnd: tIdle, coilStart: tIdle, coilEnd: coilE, holdEnd: holdE, throwStart: holdE, throwEnd: throwE, pierceEnd: throwE, hitAt: throwE, hitEnd: hitE, recoverEnd: recE, regrowStart: recE, regrowEnd: rgE, total: rgE + (T.settle || 0) };
  }
  if (kind === 'seed') {
    var growEnd = T.grow, holdEnd = growEnd + T.hold, tiltEnd = holdEnd + T.tilt, sFlyEnd = tiltEnd + T.fly;
    return { growEnd: growEnd, holdEnd: holdEnd, tiltEnd: tiltEnd, flyEnd: sFlyEnd, hitAt: sFlyEnd, total: sFlyEnd + T.hit };
  }
  // 2026-12-27 弩兵（80 号设计 HTML 分镜，毫秒严格对齐）
  //   轻弩：待机 0-80 | 上弦 80-380 | 撒放+飞行 380-580 | 命中 580-670 | 归位 670-900
  //   重弩：待机 0-80 | 绞盘上弦 80-440 | 撒放后坐 440-480 | 木桩穿刺 480-740（560/610/660 三段命中）| 归位 740-1200
  if (kind === 'nuLight') {
    return { idleEnd: T.idle, loadStart: T.idle, loadEnd: T.idle + T.load, flyStart: T.idle + T.load,
      flyEnd: T.hitAt, hitAt: T.hitAt, hitEnd: T.hitAt + T.hit, total: T.total };
  }
  if (kind === 'nuHeavy') {
    var hnLoad = T.idle + T.load, hnRel = hnLoad + T.release;
    return { idleEnd: T.idle, loadStart: T.idle, loadEnd: hnLoad, releaseEnd: hnRel, flyStart: hnRel,
      flyEnd: hnRel + T.fly, hitAt: T.hitAt, hitEnd: hnRel + T.fly, staggerMs: T.stagger, total: T.total };
  }
  // 2026-12-22 原版 12 将独立分镜：统一由 config/anim.js 的 total / hitAt 驱动
  if (T && T.total !== undefined) return { hitAt: T.hitAt, total: T.total };
  return null;
}
function hitAt(kind) { var tl = timelineOf(kind); return tl ? tl.hitAt : 0; }
function durationOf(kind) { var tl = timelineOf(kind); return tl ? tl.total : 0; }

// 字身层：当前这一时刻该字要不要变形、要不要暂时隐藏兵器笔（兵器已经长出来飞走了）
// 返回 { warp, bend, coil, hideWeapon, regrow }；regrow 为 null 表示无长回动画，0..1 为木旁从左侧长回进度。
function glyphState(anim, t) {
  var kind = anim.kind, tl = timelineOf(kind), p;
  var out = { warp: 0, bend: 0, coil: 0, hideWeapon: false, regrow: null };
  if (!tl) return out;
  if (kind === 'morphSlash') {
    // 刀：不再用整字 bend；字形动作改由 bodyState 的 pieRot/pieLen/mainTilt 驱动。
    out.bend = 0;
  } else if (kind === 'bowWarp') {
    // 弓：拉弯程度只作为辅助字段；实际字形弯弓由 bodyState 的缩放/后倾/切片弯曲驱动
    if (t > tl.pullStart && t < tl.pullEnd) out.warp = easeOut((t - tl.pullStart) / (tl.pullEnd - tl.pullStart));
    else if (t >= tl.pullEnd && t < tl.releaseEnd) out.warp = 1 - easeOut((t - tl.pullEnd) / (tl.releaseEnd - tl.pullEnd));
    else out.warp = 0;
    out.warp = clamp01(out.warp);
  } else if (kind === 'muArrow') {
    // 枪：待机/后坐蓄势期保留完整「枪」；仓前冲戳出期木旁由连体直矛代替（缺笔只显示「仓」）；
    // 拔回后木旁从左侧 0→1 长回，之后恢复整字。
    if (t < tl.thrustStart) { out.hideWeapon = false; out.regrow = null; }
    else if (t < tl.regrowStart) { out.hideWeapon = true; out.regrow = 0; }
    else if (t <= tl.regrowEnd) {
      out.hideWeapon = false;
      out.regrow = clamp01((t - tl.regrowStart) / (tl.regrowEnd - tl.regrowStart));
    } else { out.hideWeapon = false; out.regrow = 1; }
  } else if (kind === 'hammer') {
    // 摇锤/抛出期：钅旁的竖钩由锤层代替；砸地后可恢复
    out.hideWeapon = t >= 0 && t < tl.throwEnd;
  } else if (kind === 'thrust') {
    // 矛：待机/长蓄力/微颤期保留完整「矛」；抛出后撇笔离格只显示「予」，收势后撇笔从左侧长回。
    if (t < tl.throwStart) { out.hideWeapon = false; out.regrow = null; out.coil = (t > tl.coilStart) ? clamp01((t - tl.coilStart) / (tl.coilEnd - tl.coilStart)) : 0; }
    else if (t < tl.regrowStart) { out.hideWeapon = true; out.regrow = 0; out.coil = 0; }
    else if (t <= tl.regrowEnd) {
      out.hideWeapon = false;
      out.regrow = clamp01((t - tl.regrowStart) / (tl.regrowEnd - tl.regrowStart));
      out.coil = 0;
    } else { out.hideWeapon = false; out.regrow = 1; out.coil = 0; }
  }
  return out;
}

// v0.6.17 字身本体动作（纯函数）：不再用骨架重画字身，而是对同一张系统行楷字图做
// 平移(dx,dy 毫格)、旋转(rot 弧度)、缩放(scaleX/scaleY)、横向切片弯曲(curveX 毫格)；
// 白格/等级数字/武将框不参与。要求：t<=0 与 t>=总时长时全部回到静止值（dx=dy=rot=curveX=0, scale=1），
// 且字形盒经缩放/旋转/弯曲后仍完全留在源格 ±500 毫格内（WD-99）。
// 骑按一手抽帧字身不动；武将神兵只动右缘金枪（卡片和名字不动），都返回静止值。
function bodyState(anim, t) {
  // pieRot：撇绕上端枢轴的旋转角(弧度)；pieLen：撇沿原方向的拉伸倍数；mainTilt：横折钩微倾角。
  // 这三个字段只给 morphSlash（刀）用，其余兵种恒为 0/1/0。
  var out = {
    dx: 0, dy: 0, rot: 0, scaleX: 1, scaleY: 1, curveX: 0, pieRot: 0, pieLen: 1, mainTilt: 0,
    rideLift: 0, rideLand: 0, ride: 0, rideBob: 0
  };
  if (!anim) return out;
  var kind = anim.kind, tl = timelineOf(kind), cell, vx, vy, len, ux, uy, sgn, p, q, k1;
  if (!tl || kind === 'seed') return out;
  if (t <= 0 || t >= tl.total) return out;
  cell = sourceCell(anim);
  vx = anim.x2 - cell.x; vy = anim.y2 - cell.y;
  len = Math.sqrt(vx * vx + vy * vy) || 1;
  ux = vx / len; uy = vy / len;
  sgn = ux < 0 ? -1 : 1;   // 倾斜方向跟随目标左右
  var HA = heroAtkOf(kind);
  if (HA) {
    // 2026-12-23 v0.6.21 逐将普攻：只做小幅受力反馈（白格/金框/等级数字/完整两字保持不动），
    // 位移/旋转/缩放全部在 ±90 毫格、0.09 弧度、1.05 倍以内，远小于源格 0.62 字框留白。
    var hm = HA.motion, hh = tl.hitAt, hp, hq, hHold, hEnd;
    if (hm === 'zySlash') {
      // 2026-12-23 张翼演示：卡面两字几乎不动，只向左侧目标前倾约 3px（±18 毫格），
      // 主体动作在卡左侧外侧的长剑斜劈（不跃起、不拆字）。
      var zP = t < hh ? easeOut(t / hh) : 1 - easeOut((t - hh) / (tl.total - hh));
      out.dx = ux * 18 * zP; out.dy = uy * 18 * zP; out.rot = 0.025 * sgn * zP;
    } else if (hm === 'swordQi') {
      // 2026-12-23 刘备二次修订：同原版张翼普攻——字卡只轻抬约 4px 等效（-24 毫格），
      // 不做大跃起；主体动作是右缘长剑蓄势后自上而下竖劈剑气。
      if (t < 130) {
        out.dy = 0; out.rot = 0; out.scaleY = 1;
      } else if (t < 230) {
        hp = easeOut((t - 130) / 100);
        out.dy = -24 * hp; out.rot = -0.025 * sgn * hp; out.scaleY = 1 + 0.015 * hp;
      } else if (t < hh) {
        hq = easeIn((t - 230) / (hh - 230));
        out.dy = lerp(-24, 4, hq); out.dx = ux * 18 * hq;
        out.rot = lerp(-0.025, 0.035, hq) * sgn; out.scaleY = lerp(1.015, 0.995, hq);
      } else {
        hq = 1 - easeOut((t - hh) / (tl.total - hh));
        out.dx = ux * 18 * hq; out.dy = 4 * hq; out.rot = 0.035 * sgn * hq;
        out.scaleY = 1 - 0.005 * hq;
      }
    } else if (hm === 'leapSlash') {
      // 2026-12-23 刘备专项：把「轻跳下劈」做得更清楚——
      // 先屈膝（字卡略沉）→ 跃起到上限 -100 毫格悬停 → 加速前扑下劈 → 命中后落回。
      // 全部位移/旋转/缩放仍在源格 0.62 字框内（test/anim.js 的 ext / |dy| 硬约束）。
      if (t < 90) {
        hp = easeOut(t / 90);
        out.dy = 18 * hp; out.scaleY = 1 - 0.05 * hp; out.scaleX = 1 + 0.03 * hp;
      } else if (t < 170) {
        hp = easeOut((t - 90) / 80);
        out.dy = lerp(18, -100, hp); out.scaleY = lerp(0.95, 1.06, hp);
        out.scaleX = lerp(1.03, 1.02, hp); out.rot = -0.06 * sgn * hp;
      } else if (t < hh) {
        hq = easeIn((t - 170) / (hh - 170));
        out.dy = lerp(-100, -12, hq); out.dx = ux * 88 * hq;
        out.rot = lerp(-0.06, 0.08, hq) * sgn;
        out.scaleY = lerp(1.06, 0.96, hq); out.scaleX = lerp(1.02, 1, hq);
      } else {
        hq = 1 - easeOut((t - hh) / (tl.total - hh));
        out.dx = ux * 88 * hq; out.dy = -12 * hq; out.rot = 0.08 * sgn * hq;
        out.scaleY = 1 - 0.04 * hq;
      }
    } else if (hm === 'spinSweep') {
      // 2026-12-24 关羽：0-90 起势、90-520 绕卡旋转一圈、520-660 收势（与 evalShot 同节拍）
      hHold = Math.min(tl.total - 140, hh + 220);
      if (t < 90) {
        hp = easeOut(t / 90);
        out.dx = -ux * 30 * hp; out.dy = -uy * 30 * hp; out.rot = -0.04 * sgn * hp;
      } else if (t < hHold) {
        hq = (t - 90) / (hHold - 90);
        out.dx = ux * 36 * Math.sin(hq * Math.PI); out.dy = uy * 36 * Math.sin(hq * Math.PI);
        out.rot = lerp(-0.04, 0.05, hq) * sgn; out.scaleX = 1 + 0.025 * Math.sin(hq * Math.PI);
      } else {
        hq = 1 - easeOut((t - hHold) / (tl.total - hHold));
        out.dx = ux * 20 * hq; out.dy = uy * 20 * hq; out.rot = 0.05 * sgn * hq;
      }
    } else if (hm === 'zhanbaThrust') {
      // 2026-12-24 张飞：「张」「飞」两字一起做“跳下来落地震慑”——
      // 0-90ms 跃起放大到 1.28 倍 → 90-165ms 落下时压小到 0.92 倍 → 165-245ms 刺出回弹到 1.10 倍
      // → 245-360ms 落稳回 1.0 倍 → 360-500ms 顶住 → 500-680ms 随矛收回归位。
      // 缩放/位移都留在自己白格内（字形本身只占 0.52 格高，1.28 倍仍不碰格边）。
      if (t < 90) {
        hp = easeOut(t / 90);
        out.dx = -ux * 10 * hp; out.dy = -40 * hp;
        out.rot = -0.02 * sgn * hp;
        out.scaleX = 1 + 0.28 * hp; out.scaleY = 1 + 0.28 * hp;
      } else if (t < 165) {
        hp = easeOut((t - 90) / 75);
        out.dx = -ux * 10 * (1 - hp); out.dy = lerp(-40, 30, hp);
        out.rot = lerp(-0.02, 0.04, hp) * sgn;
        var zscDown = lerp(1.28, 0.92, hp);
        out.scaleX = zscDown; out.scaleY = zscDown;
      } else if (t < hh) {
        hq = easeOut((t - 165) / (hh - 165));
        out.dx = ux * 32 * hq; out.dy = lerp(30, -6, hq);
        out.rot = lerp(0.04, 0.02, hq) * sgn;
        var zscHit = lerp(0.92, 1.10, hq);
        out.scaleX = zscHit; out.scaleY = zscHit;
      } else if (t < 360) {
        hq = easeOut((t - hh) / (360 - hh));
        out.dx = ux * 32; out.dy = lerp(-6, uy * 32, hq);
        out.rot = lerp(0.02, 0.03, hq) * sgn;
        var zscSettle = lerp(1.10, 1.0, hq);
        out.scaleX = zscSettle; out.scaleY = zscSettle;
      } else if (t < 500) {
        out.dx = ux * 32; out.dy = uy * 32; out.rot = 0.03 * sgn;
      } else {
        hq = 1 - easeOut((t - 500) / (tl.total - 500));
        out.dx = ux * 32 * hq; out.dy = uy * 32 * hq; out.rot = 0.03 * sgn * hq;
      }
    } else if (hm === 'rapidThrust') {
      // 2026-12-24 赵云：同原版“频繁戳刺”——卡面保持稳定，只做极轻的呼吸/回弹，不跃起不旋转
      hp = clamp01(t / 620);
      out.scaleX = 1 + 0.012 * Math.sin(hp * Math.PI);
      out.dx = ux * 6 * Math.sin(hp * Math.PI);
    } else if (hm === 'spinBeam') {
      // 2026-12-24 马超：最初版赵云普攻方案（绕卡旋转 + 巨型贯穿光束），卡面只轻前倾/呼吸，不跃起不拆字
      hp = t < hh ? easeOut(t / hh) : 1 - easeOut((t - hh) / (tl.total - hh));
      out.dx = ux * 26 * hp; out.dy = uy * 26 * hp;
      out.rot = 0.03 * sgn * hp;
      out.scaleX = 1 + 0.025 * Math.sin(clamp01(t / tl.total) * Math.PI);
    } else if (hm === 'coilThrust') {
      hHold = Math.round(hh * 0.7); hEnd = hh + 140;
      if (t < hHold) {
        hp = easeOut(t / hHold);
        out.dx = -ux * 70 * hp; out.dy = -uy * 70 * hp;
        out.rot = -0.06 * sgn * hp; out.curveX = -16 * sgn * hp;
      } else if (t < hh) {
        hq = easeOut((t - hHold) / (hh - hHold));
        out.dx = lerp(-70, 80, hq) * ux; out.dy = lerp(-70, 80, hq) * uy;
        out.rot = lerp(-0.06, 0.08, hq) * sgn; out.curveX = lerp(-16, 8, hq) * sgn;
      } else if (t < hEnd) {
        out.dx = ux * 80; out.dy = uy * 80; out.rot = 0.08 * sgn; out.curveX = 8 * sgn;
      } else {
        hq = 1 - easeOut((t - hEnd) / (tl.total - hEnd));
        out.dx = ux * 80 * hq; out.dy = uy * 80 * hq;
        out.rot = 0.08 * sgn * hq; out.curveX = 8 * sgn * hq;
      }
    } else if (hm === 'spearPierce' || hm === 'hookThrust' || hm === 'v3Reach') {
      // 2026-12-26 v3：13 将近战出手（v3Reach）沿用先微后坐、再朝目标前倾的小幅受力反馈
      hHold = Math.round(hh * 0.5); hEnd = hh + 110;
      if (t < hHold) {
        hp = easeOut(t / hHold);
        out.dx = -ux * 44 * hp; out.dy = -uy * 44 * hp; out.rot = -0.04 * sgn * hp; out.scaleX = 1 + 0.03 * hp;
      } else if (t < hh) {
        hq = easeOut((t - hHold) / (hh - hHold));
        out.dx = lerp(-44, 84, hq) * ux; out.dy = lerp(-44, 84, hq) * uy;
        out.rot = lerp(-0.04, 0.05, hq) * sgn; out.scaleX = lerp(1.03, 1, hq);
      } else if (t < hEnd) {
        out.dx = ux * 84; out.dy = uy * 84; out.rot = 0.05 * sgn; out.scaleX = 0.98;
      } else {
        hq = 1 - easeOut((t - hEnd) / (tl.total - hEnd));
        out.dx = ux * 84 * hq; out.dy = uy * 84 * hq; out.rot = 0.05 * sgn * hq; out.scaleX = lerp(0.98, 1, hq);
      }
    } else if (hm === 'bow') {
      if (t < 90) return out;
      if (t < 280) {
        hp = easeOut((t - 90) / 190);
        out.dx = -ux * 60 * hp; out.dy = -uy * 60 * hp; out.rot = -0.05 * sgn * hp;
        out.scaleX = 1 + 0.04 * hp; out.curveX = 30 * sgn * hp;
      } else if (t < 320) {
        hq = easeOut((t - 280) / 40);
        out.dx = ux * lerp(-60, 26, hq); out.dy = uy * lerp(-60, 26, hq);
        out.rot = lerp(-0.05, 0.03, hq) * sgn; out.scaleX = lerp(1.04, 1.01, hq); out.curveX = 30 * sgn * (1 - hq);
      } else {
        hq = 1 - easeInOut((t - 320) / (tl.total - 320));
        out.dx = ux * 26 * hq; out.dy = uy * 26 * hq; out.rot = 0.03 * sgn * hq;
        out.scaleX = 1 + 0.01 * hq; out.curveX = 12 * sgn * hq;
      }
    } else if (hm === 'extendSweep') {
      hHold = Math.round(hh * 0.5);
      hEnd = Math.round(tl.total * 0.74);
      if (t < hHold) {
        hp = easeOut(t / hHold);
        out.rot = -0.05 * sgn * hp; out.dx = -ux * 24 * hp; out.scaleX = 1 + 0.02 * hp;
      } else if (t < hEnd) {
        hq = (t - hHold) / (hEnd - hHold);
        out.rot = lerp(-0.05, 0.07, hq) * sgn; out.dx = ux * 50 * Math.sin(hq * Math.PI);
        out.scaleX = 1 + 0.04 * Math.sin(hq * Math.PI); out.scaleY = 1 + 0.02 * Math.sin(hq * Math.PI);
      } else {
        hq = 1 - easeOut((t - hEnd) / (tl.total - hEnd));
        out.rot = 0.07 * sgn * hq; out.dx = ux * 24 * hq; out.scaleX = 1 + 0.02 * hq;
      }
    } else if (hm === 'bladeSlash') {
      hHold = Math.round(hh * 0.55);
      if (t < hHold) {
        hp = easeOut(t / hHold);
        out.dx = -ux * 40 * hp; out.dy = -uy * 40 * hp; out.rot = -0.07 * sgn * hp; out.scaleX = 1 + 0.03 * hp;
      } else if (t < hh) {
        hq = easeOut((t - hHold) / (hh - hHold));
        out.dx = lerp(-40, 64, hq) * ux; out.dy = lerp(-40, 64, hq) * uy;
        out.rot = lerp(-0.07, 0.09, hq) * sgn; out.scaleX = lerp(1.03, 1.02, hq);
      } else {
        hq = 1 - easeOut((t - hh) / (tl.total - hh));
        out.dx = ux * 64 * hq; out.dy = uy * 64 * hq; out.rot = 0.09 * sgn * hq; out.scaleX = 1 + 0.02 * hq;
      }
    } else if (hm === 'spearThrust') {
      hHold = Math.round(hh * 0.5); hEnd = hh + 80;
      if (t < hHold) {
        hp = easeOut(t / hHold);
        out.dx = -ux * 50 * hp; out.dy = -uy * 50 * hp; out.rot = -0.05 * sgn * hp;
      } else if (t < hh) {
        hq = easeOut((t - hHold) / (hh - hHold));
        out.dx = lerp(-50, 86, hq) * ux; out.dy = lerp(-50, 86, hq) * uy;
        out.rot = lerp(-0.05, 0.07, hq) * sgn;
      } else if (t < hEnd) {
        out.dx = ux * 86; out.dy = uy * 86; out.rot = 0.07 * sgn;
      } else {
        hq = 1 - easeOut((t - hEnd) / (tl.total - hEnd));
        out.dx = ux * 86 * hq; out.dy = uy * 86 * hq; out.rot = 0.07 * sgn * hq;
      }
    } else if (hm === 'spearThrow') {
      hHold = 260;
      if (t < hHold) {
        hp = easeOut(t / hHold);
        out.dx = -ux * 84 * hp; out.dy = -uy * 84 * hp;
        out.rot = -0.07 * sgn * hp; out.curveX = -18 * sgn * hp;
      } else if (t < hh) {
        hq = easeOut((t - hHold) / (hh - hHold));
        out.dx = lerp(-84, 72, hq) * ux; out.dy = lerp(-84, 72, hq) * uy;
        out.rot = lerp(-0.07, 0.09, hq) * sgn; out.curveX = lerp(-18, 10, hq) * sgn;
      } else {
        hq = 1 - easeOut((t - hh) / (tl.total - hh));
        out.dx = ux * 72 * hq; out.dy = uy * 72 * hq;
        out.rot = 0.09 * sgn * hq; out.curveX = 10 * sgn * hq;
      }
    }
  } else if (kind === 'morphSlash') {
    // 刀（按原版一手帧 83.836–84.252 逐帧复刻）：
    //   0–70ms   撇先被带起 35°、拉长到 1.15 倍，横折钩微倾 -3°；
    //   70–240ms 撇继续绕上端转到 145°、拉长到 1.65 倍并向上甩，横折钩倾到 -10°；
    //   240–280ms 甩到极限 152°/1.72 倍，横折钩 -12°；
    //   280–330ms 50ms 内瞬间弹回原字（同帧月牙出现，之后进入纯特效段）。
    // 字心基本不动，只做很小的朝目标探身（≤35 毫格），完全在源格内。
    var pr, pl, mt, k;
    if (t < tl.warpEnd) {
      if (t < 70) {
        k = easeOut(t / 70);
        pr = deg(35) * k; pl = 1 + 0.15 * k; mt = -deg(3) * k;
      } else if (t < 240) {
        k = easeInOut((t - 70) / 170);
        pr = lerp(deg(35), deg(145), k);
        pl = lerp(1.15, 1.65, k);
        mt = lerp(-deg(3), -deg(10), k);
      } else {
        k = easeOut((t - 240) / 40);
        pr = lerp(deg(145), deg(152), k);
        pl = lerp(1.65, 1.72, k);
        mt = lerp(-deg(10), -deg(12), k);
      }
      // 撇尖越靠近字格上沿/左沿，按实际几何把拉伸倍数夹到不越源格（保留长尾贴边效果）
      // 实测系统行楷「刀」墨迹框：0.60×0.67 字号（字号 0.66 格 = 660 毫格），
      // 枢轴在撇上端 rig(56,17)，撇尖 rig(7,94)（相对字格中心，毫格）。
      var ax = 23.8, ay = -145.9;
      var vx0 = -194.0, vy0 = 340.5;
      var cr = Math.cos(pr * sgn), sr = Math.sin(pr * sgn);
      var rx = vx0 * cr - vy0 * sr, ry = vx0 * sr + vy0 * cr;
      var lim = 470, fit = 9;
      if (rx > 0.001) fit = Math.min(fit, (lim - ax) / rx); else if (rx < -0.001) fit = Math.min(fit, (-lim - ax) / rx);
      if (ry > 0.001) fit = Math.min(fit, (lim - ay) / ry); else if (ry < -0.001) fit = Math.min(fit, (-lim - ay) / ry);
      pl = Math.min(pl, Math.max(0.42, fit));
      out.pieRot = pr * sgn;
      out.pieLen = pl;
      out.mainTilt = mt * sgn;
      out.dx = ux * 48 * Math.min(1, t / 120);
      out.dy = uy * 48 * Math.min(1, t / 120);
    } else if (t < tl.snapEnd) {
      k = easeOut((t - tl.warpEnd) / (tl.snapEnd - tl.warpEnd));
      // 从峰值瞬间弹回（2–3 帧），回弹与月牙出现同帧
      out.pieRot = lerp(deg(152), 0, k) * sgn;
      out.pieLen = lerp(1.72, 1, k);
      out.mainTilt = lerp(-deg(12), 0, k) * sgn;
      out.dx = ux * 48 * (1 - k); out.dy = uy * 48 * (1 - k);
    }
    // 330ms 后字身已完全归零，只剩余月牙/墨爆特效
  } else if (kind === 'attachedLine') {
    // 骑（定稿）：字格内“骑”做骑马动作——蓄势时马旁上抬/奇上马背→马旁落地→进攻期持续前倾颠簸；
    // 路径上另由 draw.strokeShots 画“马+骑兵+长矛”冲锋，见 evalShot。
    if (t < tl.idleEnd) return out;
    if (t < tl.liftEnd) {
      p = easeOut((t - tl.idleEnd) / (tl.liftEnd - tl.idleEnd));
      out.rideLift = p;
      out.rot = 0.13 * sgn * p;
      out.dx = ux * 18 * p; out.dy = -18 * p;
      out.curveX = 8 * sgn * p;
    } else if (t < tl.landEnd) {
      p = (t - tl.liftEnd) / (tl.landEnd - tl.liftEnd);
      q = Math.sin(p * Math.PI);
      out.rideLift = 1 - p;
      out.rideLand = q;
      out.dy = 8 * q; out.scaleX = 1 + 0.04 * q; out.scaleY = 1 - 0.05 * q;
    } else if (t < tl.chargeEnd) {
      p = (t - tl.chargeStart) / (tl.chargeEnd - tl.chargeStart);
      out.ride = 1;
      out.rideBob = Math.sin(p * Math.PI * 8);
      out.rot = (0.15 + 0.05 * Math.sin(p * Math.PI * 4)) * sgn;
      out.dy = out.rideBob * 22;
      out.dx = ux * 14;
      out.curveX = 6 * sgn * Math.sin(p * Math.PI * 4);
    } else if (t < tl.settleEnd) {
      p = easeOut((t - tl.chargeEnd) / (tl.settleEnd - tl.chargeEnd));
      out.rideLift = 1 - p;
      out.ride = 1 - p;
      out.rot = 0.15 * sgn * (1 - p);
      out.dy = -5 * Math.sin(p * Math.PI);
    }
  } else if (kind === 'bowWarp') {
    // 弓（定稿）：整字后拉并明显拉弯成弓形（横向撑开、切片弯曲、后倾）→ 撒放回弹 → 回正
    if (t < tl.pullStart) return out;
    if (t < tl.pullEnd) {
      p = easeOut((t - tl.pullStart) / (tl.pullEnd - tl.pullStart));
      out.dx = -ux * 120 * p; out.dy = -uy * 120 * p;
      out.rot = -0.11 * sgn * p;
      out.scaleX = 1 + 0.10 * p; out.scaleY = 1 + 0.12 * p;
      out.curveX = 120 * sgn * p;
    } else if (t < tl.releaseEnd) {
      q = easeOut((t - tl.pullEnd) / (tl.releaseEnd - tl.pullEnd));
      out.dx = ux * lerp(-120, 30, q); out.dy = uy * lerp(-120, 30, q);
      out.rot = lerp(-0.11 * sgn, 0.05 * sgn, q);
      out.scaleX = lerp(1.10, 1.04, q); out.scaleY = lerp(1.12, 1.0, q);
      out.curveX = 120 * sgn * (1 - q);
    } else {
      q = 1 - easeInOut((t - tl.releaseEnd) / (tl.total - tl.releaseEnd));
      out.dx = ux * 30 * q; out.dy = uy * 30 * q;
      out.rot = 0.05 * sgn * q;
      out.scaleX = 1 + 0.04 * q * q; out.scaleY = 1 - 0.02 * q * q;
      out.curveX = 50 * sgn * q * q;
    }
  } else if (kind === 'muArrow') {
    // 枪（定稿）：完整枪待机 → 后坐后仰蓄势 → 仓字前冲前倾（木旁化作连体直矛）→ 顶住 → 拔回收势
    if (t < tl.idleEnd) return out;
    if (t < tl.thrustStart) {
      p = easeOut((t - tl.idleEnd) / (tl.thrustStart - tl.idleEnd));
      out.dx = -ux * 90 * p; out.dy = -uy * 90 * p;
      out.rot = -0.16 * sgn * p;
      out.curveX = -20 * sgn * p;
    } else if (t < tl.thrustEnd) {
      q = easeOut((t - tl.thrustStart) / (tl.thrustEnd - tl.thrustStart));
      out.dx = ux * lerp(-90, 150, q); out.dy = uy * lerp(-90, 150, q);
      out.rot = lerp(-0.16, 0.24, q) * sgn;
      out.curveX = lerp(-20, 12, q) * sgn;
      out.scaleX = 1 - 0.02 * q;
    } else if (t < tl.holdEnd) {
      p = (t - tl.thrustEnd) / (tl.holdEnd - tl.thrustEnd);
      out.dx = ux * (150 + 10 * Math.sin(p * Math.PI)); out.dy = uy * (150 + 10 * Math.sin(p * Math.PI));
      out.rot = (0.24 + 0.02 * Math.sin(p * Math.PI * 2)) * sgn;
      out.curveX = 12 * sgn;
      out.scaleX = 0.98;
    } else if (t < tl.retractEnd) {
      q = easeOut((t - tl.holdEnd) / (tl.retractEnd - tl.holdEnd));
      out.dx = ux * lerp(150, 0, q); out.dy = uy * lerp(150, 0, q);
      out.rot = lerp(0.24, 0, q) * sgn;
      out.curveX = 12 * sgn * (1 - q);
      out.scaleX = lerp(0.98, 1, q);
    }
  } else if (kind === 'hammer') {
    // 锤：摇锤期整字后仰并左右晃，抛出期前倾，砸地后回正
    if (t < tl.windupEnd) {
      p = t / tl.windupEnd; k1 = easeOut(p);
      out.dx = -ux * 70 * k1; out.dy = -uy * 70 * k1;
      out.rot = (-0.16 + 0.11 * Math.sin(p * Math.PI * 4)) * sgn * k1;
      out.curveX = 26 * sgn * Math.sin(p * Math.PI * 4) * k1;
    } else if (t < tl.throwEnd) {
      q = easeOut((t - tl.windupEnd) / (tl.throwEnd - tl.windupEnd));
      out.dx = ux * lerp(-70, 115, q); out.dy = uy * lerp(-70, 115, q);
      out.rot = lerp(-0.16 * sgn, 0.20 * sgn, q);
    } else {
      q = 1 - easeOut((t - tl.throwEnd) / (tl.total - tl.throwEnd));
      out.dx = ux * 115 * q; out.dy = uy * 115 * q;
      out.rot = 0.20 * sgn * q;
    }
  } else if (kind === 'thrust') {
    // 矛（定稿）：整字本身明显动作——长蓄力后仰 25°+后移弯曲 → 微颤 → 猛前倾 25°送力抛出 →
    // 命中保持前倾反震 → 收势回正。
    if (t < tl.coilStart) return out;
    if (t < tl.coilEnd) {
      p = easeOut((t - tl.coilStart) / (tl.coilEnd - tl.coilStart));
      out.dx = -ux * 110 * p; out.dy = -uy * 110 * p;
      out.rot = -0.44 * sgn * p;
      out.curveX = -70 * sgn * p;
    } else if (t < tl.throwStart) {
      p = (t - tl.coilEnd) / (tl.holdEnd - tl.coilEnd);
      out.dx = -ux * 110; out.dy = -uy * 110;
      out.rot = (-0.44 - 0.03 * Math.sin(p * Math.PI * 4)) * sgn;
      out.curveX = -70 * sgn;
    } else if (t < tl.throwEnd) {
      q = easeOut((t - tl.throwStart) / (tl.throwEnd - tl.throwStart));
      out.dx = ux * lerp(-110, 130, q); out.dy = uy * lerp(-110, 130, q);
      out.rot = lerp(-0.44, 0.44, q) * sgn;
      out.curveX = lerp(-70, 50, q) * sgn;
    } else if (t < tl.recoverEnd) {
      p = (t - tl.throwEnd) / (tl.recoverEnd - tl.throwEnd);
      out.dx = ux * (130 - 10 * Math.sin(p * Math.PI)); out.dy = uy * (130 - 10 * Math.sin(p * Math.PI));
      out.rot = (0.44 - 0.04 * Math.sin(p * Math.PI)) * sgn;
      out.curveX = 50 * sgn;
    } else if (t < tl.regrowEnd) {
      q = easeOut((t - tl.recoverEnd) / (tl.regrowEnd - tl.recoverEnd));
      out.dx = ux * 130 * (1 - q); out.dy = uy * 130 * (1 - q);
      out.rot = 0.44 * sgn * (1 - q);
      out.curveX = 50 * sgn * (1 - q);
    }
  } else if (kind === 'roar') {
    // 张飞/关平·大喝：字身前震微放大（原版「不附带攻击特效」，靠震圈表达）
    p = t / tl.total;
    q = Math.sin(Math.min(1, p * 2.6) * Math.PI) * (1 - p);
    out.dx = ux * 28 * q; out.dy = uy * 28 * q;
    out.scaleX = 1 + 0.09 * q; out.scaleY = 1 + 0.09 * q;
  } else if (kind === 'leapslash') {
    // 关羽/张翼·跳斩：字身跃起后下劈（dy 向上不超过 220 毫格，源格硬约束再夹紧）
    if (t < tl.hitAt) {
      p = easeOut(t / tl.hitAt);
      out.dy = -210 * Math.sin(p * Math.PI * 0.75);
      out.scaleY = 1 + 0.06 * p;
      out.rot = -0.08 * sgn * p;
    } else {
      q = 1 - easeOut((t - tl.hitAt) / (tl.total - tl.hitAt));
      out.dy = -60 * q; out.dx = ux * 65 * q;
      out.scaleY = 1 + 0.04 * q;
      out.rot = 0.10 * sgn * q;
    }
  }
  // 源格硬约束：把位移按当前缩放/旋转/弯曲后的字形外接盒夹紧，保证 100% 不越源格
  var half = animCfg.glyphBox * 500;
  var cr = Math.cos(out.rot), sr = Math.sin(out.rot);
  var ex = half * out.scaleX * Math.abs(cr) + half * out.scaleY * Math.abs(sr) + Math.abs(out.curveX) / 2 + 6;
  var ey = half * out.scaleX * Math.abs(sr) + half * out.scaleY * Math.abs(cr) + 6;
  var maxDx = Math.max(0, 500 - ex), maxDy = Math.max(0, 500 - ey);
  if (out.dx > maxDx) out.dx = maxDx; else if (out.dx < -maxDx) out.dx = -maxDx;
  if (out.dy > maxDy) out.dy = maxDy; else if (out.dy < -maxDy) out.dy = -maxDy;
  return out;
}

// 2026-12-26 v3 新技能分镜（13 将主动 + 武器技能）：归 render/v3-skills.js 画，这里只给通用外壳（show / clock / seg）
var V3_KINDS = {
  wushuang: 1, baiyi: 1, changqu: 1, kurou: 1, yanren: 1, qiaobian: 1, pojun: 1, huxiao: 1, gongxin: 1, jianyu: 1, lianzhu: 1,
  tiaoshuai: 1, langhao: 1, swordart: 1, lihua: 1, dugu: 1, firevolley: 1, feiqiang: 1, eagle: 1, firedragon: 1,
  ricochet: 1, meteor: 1, hutou: 1, gouliao: 1, goldHit: 1, heavy: 1, pierceBack: 1, bladeWave: 1
};
// ===== 2026-12-26 v3「出手必达」（77 号文档 3.2；用户评测清单「长武器都能触碰到敌军」） =====
// 13 将近战普攻统一用 motion = 'v3Reach'：兵器握在武将牌左下（左边「姓」字的手里），出手时本体放大、
// 细杆伸长，尖端正好停在被打的敌人字前。谁被打、打多少仍由 core/battle.js 判定，这里只管画到哪。
// 待机兵器长度（毫格）：与 draw.unitTile 常驻兵器一致（0.66 格 × scale 0.88），起手第一帧不跳。
var V3_IDLE_LEN = 580;
// 把角度差折到 (-π, π]，角度插值时走最短弧（否则正左方的目标会在 ±π 之间绕远路）
function v3Wrap(d) {
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
// 已知握点、朝向、伸出进度和敌人字前的停点，算出武器尾端 / 本体长度 / 细杆长度。
// 本体 = 夹取(尖端前伸量 × frac, 待机长, 本体上限)；握点到武器尾端那一截由细杆（rod）补。
// ext = 0 时尖端在"沿当前朝向的待机位置"，ext = 1 时尖端在停点（敌人字前）。
// 2026-12-27 用户第 3/4 条：延伸不能无限长——尖端最远只能到「射程 + 半格出手」（沿目标方向的真实距离，
// 不是沿兵种直线串到的最远敌人）。握点在武将卡左下，与规则层「单位中心 + REACH」同口径。
// 2026-12-27 用户第 3/4 条：延伸不能超过攻击范围——尖端到武将牌心的距离不得超过「射程 + 半格」。
// 给一条从握点出发、角度 ang、想伸到长度 r 的射线，若端点在牌心圆 (cx0,cy0,maxDist) 之外，就沿该射线收回到圆上。
function v3ClampRay(hx, hy, ang, r, cx0, cy0, maxDist) {
  var ux = Math.cos(ang), uy = Math.sin(ang), ox = hx - cx0, oy = hy - cy0;
  var ex = ox + ux * r, ey = oy + uy * r;
  if (ex * ex + ey * ey <= maxDist * maxDist) return r;
  var b = ox * ux + oy * uy, c = ox * ox + oy * oy - maxDist * maxDist, disc = b * b - c;
  if (disc < 0) return Math.max(0, -b);
  return Math.max(0, -b + Math.sqrt(disc));
}
function v3Weapon(hx, hy, ang, ext, tipX, tipY, maxBody, frac) {
  var ux = Math.cos(ang), uy = Math.sin(ang);
  var ix = hx + ux * V3_IDLE_LEN, iy = hy + uy * V3_IDLE_LEN;
  var tx = ix + (tipX - ix) * ext, ty = iy + (tipY - iy) * ext;
  var along = (tx - hx) * ux + (ty - hy) * uy;
  if (along < 1) along = 1;
  var body = Math.min(maxBody, Math.max(V3_IDLE_LEN, along * frac));
  var x = tx - ux * body, y = ty - uy * body;
  var rod = Math.sqrt((x - hx) * (x - hx) + (y - hy) * (y - hy));
  return { x: x, y: y, ang: ang, len: body, rod: rod > 70 ? rod : 0, reach: along };
}
// 横扫一线的命中顺序：优先用规则层/画面层给出的 anim.order（与 core/battle.js 的 sweepOrder 同一规则），
// 没有时按离牌心由近到远排。返回 { ord: 下标按命中先后, n }。
function v3SweepPts(anim, cell) {
  var pts = anim.targets, n = pts ? pts.length : 0, has = !!(anim.order && anim.order.length === n), ord = [], i;
  for (i = 0; i < n; i++) ord.push(has ? anim.order[i] : i);
  if (!has && n > 1) {
    ord.sort(function (a, b) {
      var ax = pts[a][0] - cell.x, ay = pts[a][1] - cell.y, bx = pts[b][0] - cell.x, by = pts[b][1] - cell.y;
      return (ax * ax + ay * ay) - (bx * bx + by * by);
    });
  }
  return { ord: ord, n: n };
}
// v3 近战兵器的本体长度上限（毫格）：按这次装备武器的类别；类别未知时退回武将默认武器的类别。
function v3BodyCap(anim, ha) {
  var caps = B.v3Body || { jian: 1900, qiang: 1700, mao: 2700, chui: 1900, dao: 1900 };
  var cls = anim && anim.cls && caps[anim.cls] ? anim.cls : (ha && ha.cls && caps[ha.cls] ? ha.cls : 'jian');
  return caps[cls];
}

// 各模型长度硬上限（毫格）
function maxLenOf(kind, anim) {
  var big = !!(anim && anim.big), ha;
  if (kind === 'morphSlash') return 0;
  if (kind === 'bowWarp') return Math.min(550, 520 * (big ? B.bigScale : 1));
  if (kind === 'muArrow') return B.weaponMax;
  if (kind === 'attachedLine') return 0;   // 线长=锚点到目标距离，只受目标距离约束
  if (kind === 'hammer') return B.hammerMax;
  if (kind === 'thrust') return B.thrustMax;
  if (kind === 'nuLight') return 460;   // 轻弩短硬箭 0.46 格（设计稿 80 号）
  if (kind === 'nuHeavy') return 560;   // 重弩前端削尖木桩 0.56 格
  if (kind === 'seed') return B.heroMax * (big ? B.bigScale : 1);
  ha = heroAtkOf(kind);
  if (ha) {
    // 2026-12-23 v0.6.21 逐将普攻：弓系箭矢 ≤0.56 格，其余专属神兵 ≤1.00 格（big 1.10 格）
    // 2026-12-24 张飞专项：丈八蛇矛会伸长直刺首个敌人（最长按到目标距离，封顶 3.2 格）
    // 2026-12-26 v3「出手必达」：13 将近战兵器本体上限按兵器类别（戟 2.7 格、剑/锤/刀 1.9 格、枪 1.7 格），不够的由细杆补
    if (ha.motion === 'v3Reach') return v3BodyCap(anim, ha);
    if (ha.motion === 'zhanbaThrust') return 3200;
    // 2026-12-24 赵云专项：枪兵同款射程 2000 + 半格 REACH；枪尖最多伸约 2.02 格（命中帧不按目标回拉）
    if (ha.motion === 'rapidThrust') return 2020;
    // 2026-12-24 马超专项：沿用最初版赵云普攻“绕卡旋转 + 巨型贯穿光束”，按枪兵射程 2 格 + 半格 REACH 取 2.02 格
    if (ha.motion === 'spinBeam') return 2020;
    // 2026-12-24 关羽专项：绕卡旋转刀扫半径 1.48 格（按已确认预览），其余武将仍守 1.00 格
    if (ha.motion === 'spinSweep' && anim && anim.heroId === 'guanyu') return 1480;
    if (ha.motion === 'bow') return Math.min(560, 540 * (big ? B.bigScale : 1));
    return B.heroMax * (big ? B.bigScale : 1);
  }
  return 0;
}

// 统一过 bounds：长度上限 + 命中淡出期尖端不越过目标格中心（沿飞行方向回拉）。
function clampShot(anim, s) {
  var maxLen = maxLenOf(anim.kind, anim);
  if (maxLen && s.len > maxLen) s.len = maxLen;
  if (anim.kind === 'morphSlash' && s.r > 550) { s.r = 550; s.len = s.r * 2; }
  // 2026-12-24：zySlash 是固定朝左的剑击，不是朝目标飞行的飞行物；目标在左/右/上/下都不能按目标回拉剑柄，
  // 否则命中帧会把整把剑沿剑身方向平移、把剑柄拉进自己字卡里（看起来又变成砍自己）。
  var hAtk = heroAtkOf(anim.kind);
  // 2026-12-26 v3「出手必达」自己管长度：本体不超过兵器上限，尖端停在敌人字前 0.22 格，不再按 1 格上限回拉
  if (hAtk && hAtk.motion === 'v3Reach') return s;
  if (hAtk && (hAtk.motion === 'zySlash' || hAtk.motion === 'zhanbaThrust' || hAtk.motion === 'rapidThrust' || hAtk.motion === 'spinBeam')) return s;
  if (B.hitClamp && (s.phase === 'hit' || s.phase === 'impact')) {
    var cos = Math.cos(s.ang), sin = Math.sin(s.ang);
    var tipX = s.x + cos * s.len * TIP, tipY = s.y + sin * s.len * TIP;
    var ex = (tipX - anim.x2) * cos + (tipY - anim.y2) * sin;
    if (ex > 0) { s.x -= cos * ex; s.y -= sin * ex; }
  }
  return s;
}

// ===== 2026-12-25 马超·漫天长矛「金枪平行斜列」布阵（与用户确认的设计图逐帧同式） =====
// 只做表现层落点预排：主矛 1 支/敌军，精确钉在敌军格心（前 topN 名大金枪，其余中金枪）；
// 其余为伴飞枪，按飞行方向垂直投影强制错开 ≥290 毫格（0.29 格），同向平行、互不交叉叠成一坨。
// 纯函数：同一 pts/count/topN 每次结果完全一致。
var SKY_SPEAR_ANG = Math.atan2(1.36, -0.95);
function skySpearLayout(pts, count, topN) {
  var n = pts.length, i, j, ok, cand, guard, cp, d, shift;
  var ang = SKY_SPEAR_ANG;
  var ux = Math.cos(ang), uy = Math.sin(ang);
  var nx = -uy, ny = ux;
  function proj(pt) { return pt.x * nx + pt.y * ny; }
  var list = [];
  var escorts = Math.max(0, count - n);
  if (n === 0) {
    list.push({ x: 0, y: 0, big: true, tier: 2, main: true });
  } else {
    for (i = 0; i < n; i++) {
      list.push({ x: pts[i][0], y: pts[i][1], big: i < topN, tier: i < topN ? 2 : 1, main: true });
    }
    for (i = 0; i < escorts; i++) {
      var ai = (i * 5) % n;
      var e = list[ai]; // 前 n 项是主矛，坐标就是敌军格心
      var slot = Math.floor(i / n) + 1, side = (i % 2 === 0) ? 1 : -1;
      var off = side * (0.45 + slot * 0.28) * 1000;
      cand = { x: e.x + nx * off, y: e.y + ny * off, big: false, tier: 0, main: false };
      guard = 0;
      while (guard++ < 80) {
        ok = true;
        cp = proj(cand);
        for (j = 0; j < list.length; j++) {
          d = proj(list[j]) - cp;
          if (Math.abs(d) < 290) {
            shift = (d >= 0 ? -1 : 1) * (290 - Math.abs(d) + 8);
            cand.x += nx * shift; cand.y += ny * shift;
            ok = false; break;
          }
        }
        if (ok) break;
      }
      list.push(cand);
    }
  }
  for (i = 0; i < list.length; i++) {
    list[i].ang = ang;
    list[i].delay = list[i].main ? (list[i].big ? 0 : 14) : (i % 6) * 12;
    list[i].backDist = 2550 + (i % 4) * 220;
    list[i].len = list[i].big ? 1080 : (list[i].tier === 1 ? 920 : 740);
  }
  return list;
}

// 2026-12-27 弩兵动作状态（与 80 号设计 HTML 的 lightState/heavyState 逐式一致；纯函数）。
// 设计稿以 CELL=60px 计，这里 shift/recoil 换算成毫格（1 格=1000），绘制层再按 cellPx/1000 换回像素。
//   mix   上下分片进度：0=整字，1=只留上半「奴」（由轻弩/弩车层代替下半「弓」）
//   pull  弦/绞盘拉满程度 0..1
//   recoil 后坐量（毫格，正数=沿射击反方向）
//   shift  字身沿反方向压/送的偏移（毫格，正数=后压）
//   wheel  绞盘转角（弧度）
var NU_PX_MC = 1000 / 60;
function nuState(kind, t) {
  var mix = 0, pull = 0, recoil = 0, shift = 0, wheel = 0, phase = 'idle', px = NU_PX_MC;
  if (kind === 'nuLight') {
    if (t >= 80 && t < 180) mix = easeOut((t - 80) / 100);
    else if (t >= 180 && t < 760) mix = 1;
    else if (t >= 760 && t < 860) mix = 1 - (t - 760) / 100;
    if (t > 80 && t < 360) pull = easeInOut((t - 80) / 280);
    else if (t >= 360 && t < 380) pull = 1;
    else if (t >= 380 && t < 405) pull = 1 - easeIn((t - 380) / 25);
    if (t > 380 && t < 400) recoil = 6 * easeOut((t - 380) / 20);
    else if (t >= 400 && t < 620) recoil = 6 * (1 - easeOut((t - 400) / 220));
    if (t > 80 && t < 380) {
      shift = 7 * easeInOut((t - 80) / 300);
      if (t > 320) shift += Math.sin((t - 320) / 60 * Math.PI * 2) * 1.0;
    } else if (t >= 380 && t < 430) shift = 7 - 10 * ((t - 380) / 50);
    else if (t >= 430 && t < 760) shift = -3 + 3 * easeOut((t - 430) / 260);
    if (t < 80) phase = 'idle';
    else if (t < 380) phase = 'load';
    else if (t < 580) phase = 'fly';
    else if (t < 670) phase = 'hit';
    else phase = 'settle';
  } else { // nuHeavy
    if (t >= 80 && t < 200) mix = easeOut((t - 80) / 120);
    else if (t >= 200 && t < 860) mix = 1;
    else if (t >= 860 && t < 1000) mix = 1 - (t - 860) / 140;
    if (t > 80 && t < 440) {
      pull = easeInOut((t - 80) / 360);
      // 绞盘棘轮：两段极小的停顿感
      if (pull > 0.34 && pull < 0.40) pull = 0.34 + (pull - 0.34) * 0.35;
      if (pull > 0.68 && pull < 0.74) pull = 0.68 + (pull - 0.68) * 0.35;
    } else if (t >= 440 && t < 480) pull = 1 - easeIn((t - 440) / 40);
    wheel = pull * 2.5 * Math.PI * 2;
    if (t > 440 && t < 465) recoil = 16 * easeOut((t - 440) / 25);
    else if (t >= 465 && t < 820) recoil = 16 * (1 - easeOut((t - 465) / 355));
    if (t > 80 && t < 440) {
      shift = 12 * easeInOut((t - 80) / 360);
      if (t > 385) shift += Math.sin((t - 385) / 55 * Math.PI * 2) * 1.5;
    } else if (t >= 440 && t < 500) shift = 12 - 16 * ((t - 440) / 60);
    else if (t >= 500 && t < 800) shift = -4 + 4 * easeOut((t - 500) / 300);
    if (t < 80) phase = 'idle';
    else if (t < 440) phase = 'load';
    else if (t < 480) phase = 'release';
    else if (t < 740) phase = 'fly';
    else phase = 'settle';
  }
  return { mix: clamp01(mix), pull: clamp01(pull), recoil: recoil * px, shift: shift * px, wheel: wheel, phase: phase };
}

// 飞笔层：返回当前位置/角度/长度/透明度等。x,y 为武器尾端（沿 ang 方向伸向 +x），单位与棋盘 x1/y1 相同（每格 1000）。
function evalShot(anim, t) {
  var kind = anim.kind, tl = timelineOf(kind), out;
  var x1 = anim.x1, y1 = anim.y1, x2 = anim.x2, y2 = anim.y2;
  var dx = x2 - x1, dy = y2 - y1, dist = Math.sqrt(dx * dx + dy * dy) || 1;
  var ang = Math.atan2(dy, dx), cos = Math.cos(ang), sin = Math.sin(ang);
  var big = !!anim.big, gs = glyphState(anim, t), len, p, pe, from, to, cell, avail, maxLen;
  out = {
    show: false, phase: 'idle', p: 0, x: x1, y: y1, ang: ang, len: 0,
    alpha: 1, scale: 1, warp: gs.warp, bend: gs.bend, coil: gs.coil,
    hideWeapon: gs.hideWeapon, regrow: gs.regrow, impact: 0, r: 0, slash: 0, isGlyph: true
  };
  if (!tl || t < 0) return out;
  if (t >= tl.total) { out.phase = 'done'; return out; }

  // 2026-12-27 弩兵（80 号设计 HTML 严格对齐）：
  //   轻弩：380-580ms 短直箭从格心前 0.44 格直线飞向目标（不抛物线，箭头只朝初始方向）；
  //   重弩：480ms 起木桩从 0.50 格起每 50ms 前进 1 格（560/610/660ms 正好到第 2/3/4 格），740ms 后 100ms 淡出，
  //         飞到 5.6 格（越过第 3 人后）不再画。弩身/弩车本体由 draw.js 的 nuTile 在字格层画，不在这里。
  if (kind === 'nuLight' || kind === 'nuHeavy') {
    cell = sourceCell(anim);
    var nuAng = (typeof anim.dirAng === 'number') ? anim.dirAng : ang;
    var nuUx = Math.cos(nuAng), nuUy = Math.sin(nuAng), nuSt = nuState(kind, t);
    out.phase = nuSt.phase;
    out.show = false;
    if (kind === 'nuLight') {
      if (t >= 380 && t < tl.hitAt) {
        p = clamp01((t - 380) / (tl.hitAt - 380));
        var nuSx = cell.x + nuUx * 440, nuSy = cell.y + nuUy * 440;
        var nuTipX = nuSx + (x2 - nuSx) * p, nuTipY = nuSy + (y2 - nuSy) * p;
        out.show = true; out.p = p; out.ang = nuAng;
        out.x = nuTipX - nuUx * 460; out.y = nuTipY - nuUy * 460;
        out.len = 460; out.alpha = 1;
      }
      return out;
    }
    if (t >= 480) {
      var nuCells = 0.50 + (t - 480) / 50;
      var nuAlpha = t > 740 ? Math.max(0, 1 - (t - 740) / 100) : 1;
      if (nuAlpha > 0 && nuCells < 5.6) {
        var nuTipHX = cell.x + nuUx * (nuCells * 1000), nuTipHY = cell.y + nuUy * (nuCells * 1000);
        out.show = true; out.ang = nuAng; out.alpha = nuAlpha;
        out.p = clamp01((t - 480) / 260);
        out.x = nuTipHX - nuUx * 560; out.y = nuTipHY - nuUy * 560;
        out.len = 560;
      }
    }
    return out;
  }

  // 2026-12-23 v0.6.21 逐将普攻（kind = 'ha_' + 武将 id）：10 种动作族，兵器从卡片右缘神兵位出手。
  // 全部纯几何：首尾静止、长度不超 bounds（弓 ≤0.56 格，其它 ≤1.00 格，big ≤1.10 格）。
  var HA = heroAtkOf(kind);
  if (HA) {
    var hm = HA.motion, hh = tl.hitAt, hTot = tl.total;
    var hSgn = Math.cos(ang) < 0 ? -1 : 1;
    var holdEndH, windEndH, tipHx, tipHy, qH, exEndH, blHoldH, spEndH, backH;
    maxLen = maxLenOf(kind, anim);
    cell = sourceCell(anim);
    out.show = true; out.p = clamp01(t / hh); out.alpha = 1; out.scale = 1;
    out.x = x1; out.y = y1; out.ang = ang; out.len = maxLen;
    if (hm === 'bow') {
      // 弓（黄祖/马忠等，黄忠另有 drawHuangzhongAttack）：90ms 待机 → 280ms 拉弓 → 320ms 撒放 → 飞箭 → hitAt 命中 → 收势
      // 2026-12-27：弦心/箭起点改用 look 的持弓手位 heroHandOf（卡左缘），不再用两字牌正中间
      var hand = heroHandOf(anim);
      var hdx = x2 - hand.x, hdy = y2 - hand.y, hAng = Math.atan2(hdy, hdx);
      var hCos = Math.cos(hAng), hSin = Math.sin(hAng);
      out.ang = hAng;
      if (t < 280) { out.phase = t < 90 ? 'idle' : 'pull'; out.show = false; return out; }
      if (t < 320) { out.phase = 'release'; out.show = false; return out; }
      if (t < hh) {
        p = easeOut((t - 320) / (hh - 320));
        out.phase = 'fly'; out.show = true; out.p = p;
        from = { x: hand.x + hCos * 150, y: hand.y + hSin * 150 };
        to = { x: x2 - hCos * maxLen * TIP, y: y2 - hSin * maxLen * TIP };
        out.x = lerp(from.x, to.x, p); out.y = lerp(from.y, to.y, p);
        out.ang = hAng; out.len = maxLen; out.alpha = 1;
        return clampShot(anim, out);
      }
      if (t < hh + 90) {
        p = clamp01((t - hh) / 90);
        out.phase = 'hit'; out.show = true; out.p = p;
        out.x = x2 - hCos * maxLen * TIP; out.y = y2 - hSin * maxLen * TIP;
        out.ang = hAng; out.len = maxLen; out.alpha = 1 - 0.55 * p;
        return clampShot(anim, out);
      }
      out.phase = 'settle'; out.show = false;
      return out;
    }
    if (hm === 'v3Reach') {
      // 2026-12-26 v3「出手必达」：兵器从牌左下角的握点起手（卡左 0.22 格、卡顶下 0.58 格，和待机兵器同一位置），
      // 转向目标并伸长，尖端停在敌人字心往回收 0.22 格处；本体最多伸到该类兵器上限，不够的由细杆补。
      // 敌人在牌的右半边时兵器换到右手（整段动作镜像），否则要横穿自己的名字才够得到。
      //   pose（config/anim.js heroAtk）：thrust 枪·直刺 / smash 锤·抡砸 / slash 剑·斜劈 / coil 剑·回卷直刺 / sweep 戟·横扫一线。
      //   阶段：windup 蓄力 → thrust 伸出（到 hitAt）→ hold 顶住（hitAt + 100ms）→ retract 收回；全部按 hitAt 等比缩放。
      var vExt = anim.ext || 1, vDir = anim.dir || 0, vPose = HA.pose || 'thrust', vFrac = 0.7;
      var vSide = x2 >= cell.x ? 1 : -1;
      var vHx = cell.x + vSide * ((vDir === 1 ? 500 : vExt * 500) - 220);
      var vHy = vDir === 1 ? cell.y - vExt * 500 + vExt * 580 : cell.y + 80;
      var vA0 = vSide < 0 ? Math.PI - 0.35 : 0.35;
      var vDA = v3Wrap(Math.atan2(y2 - vHy, x2 - vHx) - vA0), vAng = vA0 + vDA;
      var vDist = Math.sqrt((x2 - vHx) * (x2 - vHx) + (y2 - vHy) * (y2 - vHy));
      var vInset = Math.min(220, vDist * 0.25);
      // 射程硬上限：尖端到牌心不超过「射程 + 半格」（枪/戟 2000+500=2500，剑/锤/刀 1000+500=1500），
      // 敌人再远也只能停到牌心圆边上，武器不会越出攻击范围圈。
      var vMaxRay = (HA.cls === 'mao' || HA.cls === 'qiang') ? 2500 : 1500;
      var vTipR = v3ClampRay(vHx, vHy, vAng, Math.max(0, vDist - vInset), cell.x, cell.y, vMaxRay);
      var vTipX = vHx + Math.cos(vAng) * vTipR, vTipY = vHy + Math.sin(vAng) * vTipR;
      var vHold = Math.min(hh + 100, hTot - 40), vA, vB, vUp, vP, vQ, vPull = 0, vExtP = 0, vRotP = 1, vAngC = vAng, vW;
      var vS, vAb = 0, vEb = 0, vAc, vA2, vB2, vC2, vD2, vD, vBw, vWE;
      var vSw, vN, vO, vK, vPx, vPy, vDdx, vDdy, vDd, vAa, vIns, vStg, vTimes, vAngs, vRads, vTips, vDirS, vAStart, vAEnd, vTLast, vR;
      out.handX = vHx; out.handY = vHy; out.rod = 0; out.reach = 0;
      if (vPose === 'thrust' || (vPose === 'sweep' && !(anim.targets && anim.targets.length > 1))) {
        // 枪·直刺：握点沿待机反方向后坐 0.09 格（到 32% 命中时刻最远）→ 转向目标并伸长（到 hitAt）→ 顶住 100ms → 收回
        vFrac = 0.7;
        vA = Math.max(1, Math.round(hh * 0.32)); vB = Math.max(vA + 1, Math.round(hh * 0.59));
        if (t < vA) {
          vP = easeOut(t / vA); vPull = vP; vRotP = 0.35 * vP; vExtP = 0; out.phase = 'windup';
        } else if (t < vB) {
          vPull = 1 - easeIn((t - vA) / (vB - vA)); vRotP = 0.35 + 0.65 * easeOut((t - vA) / (vB - vA));
          vExtP = easeOut((t - vA) / (hh - vA)); out.phase = 'thrust';
        } else if (t < hh) {
          vExtP = easeOut((t - vA) / (hh - vA)); out.phase = 'thrust';
        } else if (t < vHold) {
          vExtP = 1 - 0.05 * Math.sin((t - hh) / (vHold - hh) * Math.PI); out.phase = 'hold';
        } else {
          vP = easeInOut((t - vHold) / (hTot - vHold)); vRotP = 1 - vP; vExtP = 1 - vP; out.phase = 'retract';
        }
        vAngC = vA0 + vDA * vRotP;
      } else if (vPose === 'smash') {
        // 锤·抡砸：举过脑后（到 56% 命中时刻）→ 加速抡下（到 hitAt）→ 贴着敌人顶 100ms → 提回
        vFrac = 0.8;
        vUp = vAng - vSide * 2.3; vA = Math.max(1, Math.round(hh * 0.56)); vB = Math.max(vA + 1, Math.round(hh * 0.6));
        if (t < vA) {
          vP = easeInOut(t / vA); vAngC = lerp(vA0, vUp, vP); vPull = Math.sin(vP * Math.PI) * 0.6; vExtP = 0; out.phase = 'windup';
        } else if (t < hh) {
          vP = easeIn((t - vA) / (hh - vA)); vAngC = lerp(vUp, vAng, vP); vExtP = easeIn((t - vB) / (hh - vB)); out.phase = 'thrust'; out.aFrom = vUp;
        } else if (t < vHold) {
          vAngC = vAng; vExtP = 1 - 0.04 * Math.sin((t - hh) / (vHold - hh) * Math.PI); out.phase = 'hold';
        } else {
          vP = easeInOut((t - vHold) / (hTot - vHold)); vAngC = lerp(vAng, vA0, vP); vExtP = 1 - vP; out.phase = 'retract';
        }
      } else if (vPose === 'slash') {
        // 剑·斜劈：举到目标方向上方 1 弧度（到 36% 命中时刻）→ 斜劈，尖端贴着敌人字扫过（命中 hitAt）→ 顺势收回
        vFrac = 0.8;
        vA = Math.max(1, Math.round(hh * 0.36)); vB = Math.max(vA + 1, Math.round(hh * 1.04));
        if (t < vA) {
          vP = easeOut(t / vA); vAngC = lerp(vA0, vAng - 1.0, vP); vPull = 0.4 * Math.sin(vP * Math.PI); vExtP = 0; out.phase = 'windup';
        } else if (t < vB) {
          vQ = (t - vA) / (vB - vA);
          vAngC = lerp(vAng - 1.0, vAng + 0.35, easeOut(vQ));
          vExtP = vQ < 0.58 ? easeOut(vQ / 0.58) : (vQ < 0.95 ? 1 : 1 - easeIn((vQ - 0.95) / 0.05));
          out.phase = 'thrust'; out.aFrom = vAng - 1.0;
        } else {
          vP = easeInOut((t - vB) / (hTot - vB)); vAngC = lerp(vAng + 0.35, vA0, vP); vExtP = 0; out.phase = 'retract';
        }
      } else if (vPose === 'coil') {
        // 剑·回卷直刺（马谡，同原版张飞的回卷分镜）：收到身后并略缩（到 55% 命中时刻）→ 直刺（到 hitAt）→ 顶 60ms → 收
        vFrac = 0.75;
        vUp = vA0 - vSide * 1.55; vHold = Math.min(hh + 60, hTot - 40); vA = Math.max(1, Math.round(hh * 0.55));
        if (t < vA) {
          vP = easeInOut(t / vA); vAngC = lerp(vA0, vUp, vP); vPull = Math.sin(vP * Math.PI) * 0.5; vExtP = 0; out.phase = 'windup';
          out.scale = 1 - 0.3 * Math.sin(vP * Math.PI);
        } else if (t < hh) {
          vQ = easeOut((t - vA) / (hh - vA)); vAngC = lerp(vUp, vAng, vQ); vExtP = vQ; out.phase = 'thrust'; out.aFrom = vUp;
        } else if (t < vHold) {
          vAngC = vAng; vExtP = 1 - 0.05 * Math.sin((t - hh) / (vHold - hh) * Math.PI); out.phase = 'hold';
        } else {
          vP = easeInOut((t - vHold) / (hTot - vHold)); vAngC = lerp(vAng, vA0, vP); vExtP = 1 - vP; out.phase = 'retract';
        }
      } else {
        // 戟·横扫一线（吕布）：一次出手按"离武将由近到远"依次扫到每个敌人，第 k 个在 hitAt + k×stagger 被扫到；
        // 从第一个敌人外侧 0.22 弧度起扫，扫到最后一个敌人外侧收招。命中顺序与 core/battle.js 的 sweepOrder 一致。
        vFrac = 0.6;
        vSw = v3SweepPts(anim, cell); vN = vSw.n; vO = vSw.ord;
        vStg = Math.min(HA.stagger || 150, (hTot - 200 - hh) / Math.max(1, vN - 1));
        vTimes = []; vAngs = []; vRads = []; vTips = [];
        for (vK = 0; vK < vN; vK++) {
          vPx = anim.targets[vO[vK]][0]; vPy = anim.targets[vO[vK]][1];
          vDdx = vPx - vHx; vDdy = vPy - vHy; vDd = Math.sqrt(vDdx * vDdx + vDdy * vDdy);
          vAa = Math.atan2(vDdy, vDdx);
          vAa = vK === 0 ? vA0 + v3Wrap(vAa - vA0) : vAngs[vK - 1] + v3Wrap(vAa - vAngs[vK - 1]);
          vIns = Math.min(220, vDd * 0.25);
          // 横扫的刃口同样不越过 2 格射程 + 半格（以牌心为圆心）
          vR = v3ClampRay(vHx, vHy, vAa, vDd - vIns, cell.x, cell.y, 2500);
          vRads.push(vR);
          vAngs.push(vAa); vTimes.push(hh + vK * vStg);
        }
        vDirS = vN > 1 && vAngs[1] < vAngs[0] ? -1 : 1;
        vAStart = vAngs[0] - vDirS * 0.22; vAEnd = vAngs[vN - 1] + vDirS * 0.22;
        vTLast = vTimes[vN - 1]; vWE = Math.max(1, Math.min(Math.round(hh * 0.6), hh - 1));
        if (t < vWE) {
          vP = easeInOut(t / vWE); vAngC = lerp(vA0, vAStart, vP); vR = lerp(V3_IDLE_LEN, vRads[0], vP); out.phase = 'windup';
        } else if (t < hh) {
          vP = easeOut((t - vWE) / (hh - vWE)); vAngC = lerp(vAStart, vAngs[0], vP); vR = vRads[0]; out.phase = 'thrust'; out.aFrom = vAStart;
        } else if (t < vTLast) {
          vK = 0;
          while (vK < vN - 2 && t >= vTimes[vK + 1]) vK++;
          vP = (t - vTimes[vK]) / Math.max(1, vTimes[vK + 1] - vTimes[vK]);
          vAngC = lerp(vAngs[vK], vAngs[vK + 1], vP); vR = lerp(vRads[vK], vRads[vK + 1], vP); out.phase = 'thrust'; out.aFrom = vAStart;
        } else if (t < vTLast + 70) {
          vP = easeOut((t - vTLast) / 70); vAngC = lerp(vAngs[vN - 1], vAEnd, vP); vR = vRads[vN - 1]; out.phase = 'hold';
        } else {
          vP = easeInOut((t - vTLast - 70) / (hTot - vTLast - 70)); vAngC = lerp(vAEnd, vA0, vP); vR = lerp(vRads[vN - 1], V3_IDLE_LEN, vP); out.phase = 'retract';
        }
        vExtP = 1; vTipX = vHx + Math.cos(vAngC) * vR; vTipY = vHy + Math.sin(vAngC) * vR;
      }
      vW = v3Weapon(vHx - Math.cos(vA0) * 90 * vPull, vHy - Math.sin(vA0) * 90 * vPull, vAngC, vExtP, vTipX, vTipY, maxLen, vFrac);
      out.show = true; out.p = clamp01(t / hh); out.alpha = 1;
      out.x = vW.x; out.y = vW.y; out.ang = vW.ang; out.len = vW.len; out.rod = vW.rod; out.reach = vW.reach;
      out.slash = (out.phase === 'thrust' || out.phase === 'hold') ? 1 : 0;
      if (HA.dual && vPose === 'slash') {
        // 吕蒙·双股剑：第二把剑比第一把晚 60ms 从身后抽出，反向上撩，与第一把交叉成 X 后淡出（握点垂直错开 0.13 格）
        vK = hh / 250;
        vS = t - Math.round(60 * vK);
        if (vS > 0) {
          vA2 = Math.max(1, Math.round(70 * vK)); vB2 = Math.max(vA2 + 1, Math.round(240 * vK));
          vC2 = Math.max(vB2 + 1, Math.round(330 * vK)); vD2 = Math.max(vC2 + 1, Math.round(530 * vK));
          vAb = Math.min(1, vS / Math.max(1, Math.round(60 * vK))) * (vS < vC2 ? 1 : 1 - easeInOut((vS - vC2) / (vD2 - vC2)));
          if (vS < vA2) {
            vAc = lerp(vAng + 1.25, vAng + 1.0, easeOut(vS / vA2)); vEb = 0;
          } else if (vS < vB2) {
            vQ = (vS - vA2) / (vB2 - vA2);
            vAc = lerp(vAng + 1.0, vAng - 0.35, easeOut(vQ));
            vEb = vQ < 0.58 ? easeOut(vQ / 0.58) : (vQ < 0.95 ? 1 : 1 - easeIn((vQ - 0.95) / 0.05));
          } else {
            vP = easeInOut((vS - vB2) / (vD2 - vB2)); vAc = lerp(vAng - 0.35, vA0 + vSide * 0.5, vP); vEb = 0;
          }
          vD = v3Weapon(vHx, vHy, vAc, vEb, vTipX, vTipY, maxLen, vFrac);
          vBw = { x: vD.x - Math.sin(vD.ang) * 130, y: vD.y + Math.cos(vD.ang) * 130, ang: vD.ang, len: vD.len, alpha: vAb };
          if (vAb > 0.01) out.dual = vBw;
        }
      }
      return clampShot(anim, out);
    }
    if (hm === 'zySlash') {
      // 2026-12-24 用户最终裁定（对照原版张翼）：剑始终在武将卡片的左侧，剑柄靠在卡片左缘
      // （略微内缩，视觉上像握在刘备手里），剑身向左外方上举→斜劈；所有武将的兵器都向左边攻击。
      // 旧问题：剑柄在左缘、剑尖却按目标角度伸向右上方，结果剑身横穿自己的字卡（像砍自己）。
      // 现在角度也固定在左侧：左上举→左下斜劈，剑身永远在卡外左侧，不再指向自己字卡。
      // 0–110ms 亮剑、110–210ms 上举蓄势、210–hitAt 斜劈、hitAt 后收势淡出。
      // 2026-12-26 v3：吕蒙/黄盖的命中时刻是 250ms（原来是 300ms），阶段分界按 hitAt 等比缩放
      // （300ms 时仍是 110 / 210，刘备、张翼的画面逐毫秒不变；250ms 时是 92 / 175）。
      var zSide = -1, zGrowEnd = Math.round(hh * 0.3667), zWindEnd = Math.round(hh * 0.7);
      var zHx = cell.x - 940, zHy = cell.y - 40;
      var zUp = Math.PI + 0.62;        // 左上方举
      var zHit = Math.PI - 0.16;       // 向左下斜劈
      if (t < zGrowEnd) {
        p = easeOut(t / zGrowEnd);
        out.phase = 'grow'; out.show = true; out.p = p;
        out.x = zHx; out.y = zHy; out.ang = zUp; out.startAng = zUp;
        out.len = lerp(260, maxLen, p); out.alpha = 0.95; out.slash = 0;
        return clampShot(anim, out);
      }
      if (t < zWindEnd) {
        p = easeOut((t - zGrowEnd) / (zWindEnd - zGrowEnd));
        out.phase = 'windup'; out.show = true; out.p = p;
        out.x = zHx - 20 * zSide * p; out.y = zHy + 10 * p;
        out.ang = lerp(zUp, zUp + 0.20, p); out.startAng = zUp;
        out.len = maxLen; out.alpha = 1; out.slash = 0;
        return clampShot(anim, out);
      }
      if (t < hh) {
        p = easeIn((t - zWindEnd) / (hh - zWindEnd));
        out.phase = 'slash'; out.show = true; out.p = p; out.slash = p;
        out.x = zHx + 60 * zSide * p; out.y = zHy - 40 * p;
        out.ang = lerp(zUp + 0.20, zHit, p); out.startAng = zUp;
        out.len = maxLen; out.alpha = 1;
        return clampShot(anim, out);
      }
      if (t < hh + 130) {
        p = clamp01((t - hh) / 130);
        out.phase = 'hit'; out.show = true; out.p = p; out.slash = 1;
        out.x = zHx + 60 * zSide; out.y = zHy - 40; out.ang = zHit; out.startAng = zUp;
        out.len = maxLen; out.alpha = 1 - 0.25 * p;
        return clampShot(anim, out);
      }
      p = clamp01((t - hh - 130) / (hTot - hh - 130));
      out.phase = 'return'; out.show = p < 0.98; out.p = p;
      out.x = zHx + zSide * lerp(60, 30, p); out.y = lerp(zHy - 40, zHy + 20, p);
      out.ang = zHit; out.startAng = zUp;
      out.len = maxLen * (1 - 0.3 * p); out.alpha = 0.7 * (1 - p); out.slash = 1;
      return clampShot(anim, out);
    }
    if (hm === 'swordQi') {
      // 2026-12-23 三次修订：按原版张翼一手帧重做。
      // 原版：金色长剑从卡片「朝向目标那一侧」的边缘长出，剑身先上举/后仰，
      // 随后向下斜劈，剑尖扫过目标，并拖出一道金色龙形剑气；卡片和名字全程不动。
      // 因此这里按目标方向选择卡片左/右边缘作为握柄，剑身留在卡边，不飞到目标。
      var side = -1; // 铁律：兵器始终在武将左侧
      var ax = x1 + side * 1000;
      var ay = y1;
      var tAng = Math.atan2(y2 - ay, x2 - ax);
      var startAng = -Math.PI / 2 + 0.42 * side;
      var backAng = startAng - 0.12 * side;
      var followAng = tAng + 0.18 * side;
      if (t < 130) {
        p = easeOut(t / 130);
        out.phase = 'grow'; out.x = ax; out.y = ay; out.ang = startAng; out.startAng = startAng;
        out.len = lerp(220, maxLen, p); out.alpha = 0.95; out.slash = 0;
        return clampShot(anim, out);
      }
      if (t < 230) {
        p = easeOut((t - 130) / 100);
        out.phase = 'hold'; out.p = p; out.x = ax; out.y = ay;
        out.ang = lerp(startAng, backAng, p); out.startAng = startAng;
        out.len = maxLen; out.alpha = 1; out.slash = 0;
        return clampShot(anim, out);
      }
      if (t < hh) {
        p = easeIn((t - 230) / (hh - 230));
        out.phase = 'slash'; out.p = p; out.slash = p; out.x = ax; out.y = ay;
        out.startAng = startAng;
        out.ang = lerp(backAng, followAng, p); out.len = maxLen; out.alpha = 1;
        return clampShot(anim, out);
      }
      if (t < hh + 120) {
        p = clamp01((t - hh) / 120);
        out.phase = 'hit'; out.p = p; out.slash = 1; out.x = ax; out.y = ay;
        out.startAng = startAng;
        out.ang = followAng; out.len = maxLen; out.alpha = 1 - 0.30 * p;
        return clampShot(anim, out);
      }
      p = clamp01((t - hh - 120) / (hTot - hh - 120));
      out.phase = 'return'; out.show = p < 0.98; out.p = p; out.slash = 1; out.x = ax; out.y = ay;
      out.startAng = startAng;
      out.ang = followAng; out.len = maxLen * (1 - 0.45 * p); out.alpha = 0.70 * (1 - p);
      return clampShot(anim, out);
    }
    if (hm === 'leapSlash') {
      // 剑（刘备）：举剑蓄力 → 跃起（弧线）→ 从上往下劈到目标 → 命中收势淡出。
      // 2026-12-23 刘备专项：strike 段沿抛物线抬到目标上方，剑锋从「头顶向上」加速转到「向下」，
      // 命中帧握柄在目标上方、剑尖落在目标格心（clampShot 负责回拉），读起来是下劈而不是向上戳。
      var liftAng = -Math.PI / 2 + 0.35 * hSgn;
      var chopAng = Math.PI / 2 + 0.14 * hSgn;
      if (t < 150) {
        p = easeOut(t / 150);
        out.phase = 'windup'; out.x = x1; out.y = y1;
        out.ang = liftAng;
        out.len = lerp(260, maxLen, p); out.alpha = 0.92;
        out.slash = 0;
        return clampShot(anim, out);
      }
      if (t < hh) {
        p = easeIn((t - 150) / (hh - 150));
        out.phase = 'strike'; out.p = p; out.slash = p;
        out.ang = lerp(liftAng, chopAng, p);
        from = { x: x1, y: y1 };
        to = { x: x2 - Math.cos(chopAng) * maxLen * TIP, y: y2 - Math.sin(chopAng) * maxLen * TIP };
        out.x = lerp(from.x, to.x, p);
        out.y = lerp(from.y, to.y, p) - Math.sin(Math.PI * p) * 300; // 跃起弧线：先上抬再落到目标上方
        out.len = maxLen; out.alpha = 1;
        return clampShot(anim, out);
      }
      if (t < hh + 130) {
        p = clamp01((t - hh) / 130);
        out.phase = 'hit'; out.p = p; out.slash = 1;
        out.ang = chopAng; out.len = maxLen; out.alpha = 1 - 0.35 * p;
        out.x = x2 - Math.cos(chopAng) * maxLen * TIP; out.y = y2 - Math.sin(chopAng) * maxLen * TIP;
        return clampShot(anim, out);
      }
      p = clamp01((t - hh - 130) / (hTot - hh - 130));
      out.phase = 'return'; out.show = p < 0.98; out.p = p;
      out.ang = chopAng; out.len = maxLen * (1 - 0.4 * p); out.alpha = 0.65 * (1 - p);
      out.x = x2 - Math.cos(chopAng) * maxLen * TIP; out.y = y2 - Math.sin(chopAng) * maxLen * TIP;
      return clampShot(anim, out);
    }
    if (hm === 'spinSweep') {
      // 2026-12-24 关羽：0-90 刀出鞘 → 90-520 绕卡旋转一整圈（命中 300ms 时刀锋正对目标）
      // → 520-660 收势淡出。锚点在卡片中心（预览：绕卡旋转刀扫）。
      spEndH = Math.min(hTot - 140, hh + 220);
      var spStart = 90;
      var hitFrac = (hh - spStart) / (spEndH - spStart);
      var baseAng = ang - Math.PI * 2 * hitFrac;
      // 关羽绕卡片中心旋转；其他 spinSweep 武将维持原神兵位锚点
      out.x = anim.heroId === 'guanyu' ? cell.x : x1;
      out.y = anim.heroId === 'guanyu' ? cell.y : y1;
      if (t < spStart) {
        p = easeOut(t / spStart);
        out.phase = 'grow'; out.ang = baseAng - 0.35 * (1 - p); out.startAng = baseAng - 0.35;
        out.len = lerp(300, maxLen, p); out.alpha = 1;
        return out;
      }
      if (t < spEndH) {
        p = (t - spStart) / (spEndH - spStart);
        out.phase = 'spin'; out.p = p; out.sweep = p; out.slash = p;
        out.ang = baseAng + Math.PI * 2 * p; out.startAng = baseAng;
        out.len = maxLen; out.alpha = 1;
        return out;
      }
      p = clamp01((t - spEndH) / (hTot - spEndH));
      out.phase = 'return'; out.show = p < 0.98; out.p = p; out.slash = 1;
      out.ang = baseAng + Math.PI * 2; out.startAng = baseAng;
      out.len = maxLen * (1 - 0.35 * p); out.alpha = 1 - p;
      return out;
    }
    if (hm === 'zhanbaThrust') {
      // 2026-12-24 张飞专项：「张」字手握矛柄（卡片左字下方），矛身变长后直刺首个敌人。
      // 0-120 长出到 0.62 格 → 120-165 回压蓄力到 0.52 格 → 165-310 猛地伸长到目标
      // → 310-500 停顿 → 500-620 收回 → 620-680 淡出。命中 245ms。
      var zGripX = cell.x - 640, zGripY = cell.y + 80;
      var zdx = x2 - zGripX, zdy = y2 - zGripY;
      var zDist = Math.sqrt(zdx * zdx + zdy * zdy) || 1;
      var zAng = Math.atan2(zdy, zdx);
      var zGrow = 360, zCoil = 520, zMax = Math.max(1650, zDist + 120);
      if (zMax > 3200) zMax = 3200;
      out.x = zGripX; out.y = zGripY; out.ang = zAng;
      if (t < 120) {
        p = easeOut(t / 120);
        out.phase = 'grow'; out.p = p;
        out.len = lerp(zGrow, 620, p); out.alpha = 1;
        return out;
      }
      if (t < 165) {
        p = easeOut((t - 120) / 45);
        out.phase = 'coil'; out.p = p;
        out.len = lerp(620, zCoil, p); out.alpha = 1;
        return out;
      }
      if (t < hh) {
        // 165-245：加速伸长，命中帧刚好够到首个敌人（距离远的敌人自动伸得更长）
        var zReach = Math.min(zDist, zMax);
        p = easeIn((t - 165) / (hh - 165));
        out.phase = 'thrust'; out.p = p;
        out.len = lerp(zCoil, zReach, p); out.alpha = 1; out.slash = p * 0.6;
        return out;
      }
      if (t < 310) {
        // 245-310：命中后余势再送一截（短目标按预览伸到 1.65 格）
        var zReach2 = Math.min(zDist, zMax);
        p = easeOut((t - hh) / (310 - hh));
        out.phase = 'thrust'; out.p = 1;
        out.len = lerp(zReach2, zMax, p); out.alpha = 1; out.slash = 0.6 + 0.4 * p;
        return out;
      }
      if (t < 500) {
        p = clamp01((t - 310) / 190);
        out.phase = 'hold'; out.p = p; out.slash = 1;
        out.len = zMax; out.alpha = 1;
        return out;
      }
      if (t < 620) {
        p = clamp01((t - 500) / 120);
        out.phase = 'retract'; out.p = p; out.slash = 1;
        out.len = lerp(zMax, zGrow, easeOut(p)); out.alpha = 1;
        return out;
      }
      p = clamp01((t - 620) / (hTot - 620));
      out.phase = 'fade'; out.show = p < 0.98; out.p = p;
      out.len = zGrow; out.alpha = 1 - p;
      return out;
    }
    if (hm === 'rapidThrust') {
      // 2026-12-24 赵云专项：同原版“频繁戳刺的贯穿伤害”——
      // 握把在卡面朝向敌人一侧的边缘；0-20 起手 → 20-620 连续 4 刺（每刺 150ms：55ms 快速伸出 + 短促回收）
      // → 620-660 收势淡出。每刺最长伸到 2.02 格（与枪兵射程 2 格一致），不按目标回拉，保持整线贯穿。
      var rSide = x2 >= cell.x ? 1 : -1;
      var rGripX = cell.x + rSide * 940, rGripY = cell.y - 40;
      var rAng = Math.atan2(y2 - rGripY, x2 - rGripX);
      var rCos = Math.cos(rAng), rSin = Math.sin(rAng);
      var rStart = 20, rCycle = 150, rOut = 55, rCount = (HA.stabs && HA.stabs.length) || 4;
      var rShort = 1040, rLong = maxLen;
      out.x = rGripX; out.y = rGripY; out.ang = rAng;
      if (t < rStart) {
        p = easeOut(t / rStart);
        out.phase = 'windup'; out.p = p;
        out.len = lerp(760, rShort, p); out.alpha = 1;
        return out;
      }
      if (t < rStart + rCycle * rCount) {
        var rCi = Math.min(rCount - 1, Math.floor((t - rStart) / rCycle));
        var rLt = (t - rStart) - rCi * rCycle;
        if (rLt <= rOut) {
          p = easeOut(rLt / rOut);
          out.phase = 'thrust'; out.p = p; out.slash = p * 0.55;
          out.len = lerp(rShort, rLong, p);
          out.x = rGripX + rCos * 70 * p; out.y = rGripY + rSin * 70 * p;
        } else {
          p = easeInOut((rLt - rOut) / (rCycle - rOut));
          out.phase = 'retract'; out.p = 1 - p; out.slash = (1 - p) * 0.35;
          out.len = lerp(rLong, rShort, p);
          out.x = rGripX + rCos * 70 * (1 - p); out.y = rGripY + rSin * 70 * (1 - p);
        }
        return out;
      }
      p = clamp01((t - (rStart + rCycle * rCount)) / (hTot - (rStart + rCycle * rCount)));
      out.phase = 'fade'; out.show = p < 0.98; out.p = p;
      out.len = lerp(rShort, 760, easeOut(p)); out.alpha = 1 - p * 0.55;
      out.x = rGripX; out.y = rGripY;
      return out;
    }
    if (hm === 'spinBeam') {
      // 2026-12-25 用户确认设计图落地（马超；规则不变：射程 2000 + REACH 500）：
      // 0-480ms 卡片金框亮起 + 金枪绕卡旋转（0-30ms 停在起手角，30-480ms 扫完约一圈）；
      // 480-670ms 从卡片左缘沿目标方向射出巨型贯穿金束（卡缘外 1.72 格，加卡心到卡缘 1.0 格覆盖 2.5 格判定边）；
      // 670-900ms 光束收势淡出。逐帧画法在 stroke-draw.drawMcSpinBeam（与设计图同式）。
      out.x = cell.x; out.y = cell.y; out.ang = ang;
      out.clock = t; out.spinReach = 1720; out.len = maxLen;
      if (t < hh) { out.phase = 'spin'; out.p = clamp01(t / hh); return out; }
      if (t < hh + 190) { out.phase = 'beam'; out.p = clamp01((t - hh) / 190); return out; }
      p = clamp01((t - hh - 190) / (hTot - hh - 190));
      out.phase = 'return'; out.p = p; out.alpha = 1 - p;
      return out;
    }
    if (hm === 'coilThrust' || hm === 'spearPierce' || hm === 'hookThrust' || hm === 'spearThrust') {
      // 直刺族（张飞/马超/赵云/张辽/李典/张苞/关兴）：后撤蓄力 → 枪尖刺到目标 → 顶住 → 收回
      backH = hm === 'coilThrust' ? 70 : (hm === 'spearThrust' ? 50 : 44);
      holdEndH = hh + (hm === 'coilThrust' ? 140 : (hm === 'spearThrust' ? 80 : 110));
      if (holdEndH > hTot - 80) holdEndH = hTot - 80;
      windEndH = hm === 'coilThrust' ? Math.round(hh * 0.7) : Math.round(hh * 0.5);
      if (t < windEndH) {
        p = easeOut(t / windEndH);
        out.phase = 'coil'; out.p = p; out.len = maxLen;
        out.ang = hm === 'hookThrust' ? ang - 0.12 * p : ang;
        out.x = x1 - cos * backH * p; out.y = y1 - sin * backH * p;
        return clampShot(anim, out);
      }
      if (t < hh) {
        p = easeOut((t - windEndH) / (hh - windEndH));
        out.phase = 'thrust'; out.p = p;
        out.ang = hm === 'hookThrust' ? lerp(ang - 0.12, ang, p) : ang;
        tipHx = lerp(x1 - cos * backH + cos * 180, x2, p);
        tipHy = lerp(y1 - sin * backH + sin * 180, y2, p);
        out.x = tipHx - Math.cos(out.ang) * maxLen * TIP;
        out.y = tipHy - Math.sin(out.ang) * maxLen * TIP;
        out.len = maxLen; out.alpha = 1;
        return clampShot(anim, out);
      }
      if (t < holdEndH) {
        p = clamp01((t - hh) / (holdEndH - hh));
        out.phase = 'hold'; out.p = p; out.ang = ang; out.len = maxLen; out.alpha = 1;
        out.x = x2 - cos * maxLen * TIP; out.y = y2 - sin * maxLen * TIP;
        return clampShot(anim, out);
      }
      p = clamp01((t - holdEndH) / (hTot - holdEndH));
      out.phase = 'return'; out.show = p < 0.98; out.p = p;
      out.ang = ang; out.len = maxLen; out.alpha = 1 - p;
      out.x = lerp(x2 - cos * maxLen * TIP, x1, easeOut(p));
      out.y = lerp(y2 - sin * maxLen * TIP, y1, easeOut(p));
      return clampShot(anim, out);
    }
    if (hm === 'extendSweep') {
      // 方天画戟（吕布）：竖直长出 → 伸长并旋转横扫 → 收势淡出
      exEndH = Math.round(hTot * 0.74);
      if (t < 140) {
        p = easeOut(t / 140);
        out.phase = 'extend'; out.p = p;
        out.x = x1; out.y = y1; out.ang = -Math.PI / 2;
        out.len = lerp(360, maxLen, p); out.alpha = 1;
        return clampShot(anim, out);
      }
      if (t < exEndH) {
        p = clamp01((t - 140) / (exEndH - 140));
        out.phase = 'sweep'; out.p = p; out.sweep = p;
        out.x = x1; out.y = y1;
        out.ang = ang - Math.PI + Math.PI * 1.8 * easeInOut(p);
        out.len = maxLen * (0.78 + 0.22 * easeOut(Math.min(1, p * 2)));
        out.alpha = 1;
        return out;
      }
      p = clamp01((t - exEndH) / (hTot - exEndH));
      out.phase = 'return'; out.show = p < 0.98; out.p = p;
      out.x = x1; out.y = y1; out.ang = ang + Math.PI * 0.8;
      out.len = maxLen * (1 - 0.3 * p); out.alpha = 1 - p;
      return out;
    }
    if (hm === 'bladeSlash') {
      // 刀（吕蒙/黄盖）：举刀蓄力 → 朝目标挥斩 → 收势淡出
      blHoldH = Math.round(hh * 0.55);
      if (t < blHoldH) {
        p = easeOut(t / blHoldH);
        out.phase = 'windup'; out.p = p;
        out.x = x1 - cos * 40 * p; out.y = y1 - sin * 40 * p;
        out.ang = ang - 1.2 * hSgn;
        out.len = maxLen * (0.72 + 0.28 * p); out.alpha = 1;
        return clampShot(anim, out);
      }
      if (t < hh) {
        p = easeOut((t - blHoldH) / (hh - blHoldH));
        out.phase = 'slash'; out.p = p; out.slash = p;
        out.ang = ang - 1.2 * hSgn + 1.55 * hSgn * p;
        out.x = x1 + cos * 60 * p; out.y = y1 + sin * 60 * p;
        out.len = maxLen; out.alpha = 1;
        return clampShot(anim, out);
      }
      p = clamp01((t - hh) / (hTot - hh));
      out.phase = 'return'; out.show = p < 0.98; out.p = p; out.slash = 1;
      out.ang = ang + 0.35 * hSgn;
      out.x = x1 + cos * 60; out.y = y1 + sin * 60;
      out.len = maxLen * (1 - 0.25 * p); out.alpha = 1 - p;
      return clampShot(anim, out);
    }
    if (hm === 'spearThrow') {
      // 张郃·巧变枪：后拉蓄力 → 抛出命中 → 插地淡出
      if (t < 260) {
        p = easeOut(t / 260);
        out.phase = 'windup'; out.p = p; out.ang = ang - 0.16 * hSgn;
        out.len = maxLen; out.x = x1 - cos * 84 * p; out.y = y1 - sin * 84 * p;
        return clampShot(anim, out);
      }
      if (t < hh) {
        p = easeOut((t - 260) / (hh - 260));
        out.phase = 'throw'; out.p = p;
        from = { x: x1 - cos * 84, y: y1 - sin * 84 };
        to = { x: x2 - cos * maxLen * TIP, y: y2 - sin * maxLen * TIP };
        out.ang = lerp(ang - 0.16 * hSgn, ang, p);
        out.x = lerp(from.x, to.x, p); out.y = lerp(from.y, to.y, p);
        out.len = maxLen; out.alpha = 1;
        return clampShot(anim, out);
      }
      p = clamp01((t - hh) / (hTot - hh));
      out.phase = 'hit'; out.show = p < 0.98; out.p = p;
      out.ang = ang; out.len = maxLen; out.alpha = 1 - p;
      out.x = x2 - cos * maxLen * TIP; out.y = y2 - sin * maxLen * TIP;
      return clampShot(anim, out);
    }
    // 兜底：未知动作族按直刺收势，保证不会出现空动画
    out.phase = t < hh ? 'thrust' : 'return';
    out.alpha = t < hh ? 1 : 1 - clamp01((t - hh) / (hTot - hh));
    if (t >= hh) { out.x = x2 - cos * maxLen * TIP; out.y = y2 - sin * maxLen * TIP; }
    return clampShot(anim, out);
  }

  if (kind === 'morphSlash') {
    // 刀：0–330ms 只做字形弯折/甩撇/弹回，无飞行物；330ms 弹回同帧起在字格外缘扫出
    // 两条细金月牙 + 一条朝目标的细黑斩线（纯特效，无飞行道具），到 total 淡尽。
    cell = sourceCell(anim);
    if (t < tl.snapEnd) { out.phase = 'warp'; return out; }
    if (t < tl.total) {
      p = clamp01((t - tl.snapEnd) / (tl.total - tl.snapEnd));
      out.phase = 'slash'; out.show = true; out.p = p; out.slash = p; out.ang = ang;
      out.x = cell.x; out.y = cell.y;
      out.r = 400;                        // 月牙绕字半径 0.40 格（贴字格边，不越源格）
      out.len = 900;                      // 细黑斩线最远约 0.9 格，朝目标
      out.alpha = 1 - 0.85 * p;
      return clampShot(anim, out);
    }
    out.phase = 'done';
    return out;
  }

  if (kind === 'bowWarp') {
    // 弓（定稿）：待机→拉弯成弓（弦/搭箭由 draw.strokeShots 画）→撒放→叶形头黑毛笔箭飞向目标→命中→回正
    len = maxLenOf('bowWarp', anim);
    cell = sourceCell(anim);
    if (t < tl.releaseEnd) { out.phase = t < tl.pullEnd ? 'pull' : 'release'; out.show = false; return out; }
    if (t < tl.flyEnd) {
      p = easeOut((t - tl.releaseEnd) / (tl.flyEnd - tl.releaseEnd));
      out.phase = 'fly'; out.show = true; out.p = p;
      from = { x: cell.x + cos * 150, y: cell.y + sin * 150 };
      to = { x: x2 - cos * len * TIP, y: y2 - sin * len * TIP };
      out.x = lerp(from.x, to.x, p); out.y = lerp(from.y, to.y, p);
      out.ang = ang; out.len = len; out.alpha = 1;
      return clampShot(anim, out);
    }
    if (t < tl.hitEnd) {
      p = clamp01((t - tl.flyEnd) / (tl.hitEnd - tl.flyEnd));
      out.phase = 'hit'; out.show = true; out.p = p;
      out.x = x2 - cos * len * TIP; out.y = y2 - sin * len * TIP;
      out.ang = ang; out.len = len; out.alpha = 1 - 0.55 * p;
      return clampShot(anim, out);
    }
    out.phase = 'settle';
    return out;
  }

  if (kind === 'muArrow') {
    // 枪（定稿）：完整枪待机/后坐蓄势（无飞行物）→ 仓前冲，木旁化作连体直矛戳向目标 → 顶住 → 拔回 → 木旁长回
    maxLen = maxLenOf('muArrow', anim);
    cell = sourceCell(anim);
    if (t < tl.thrustStart) { out.phase = t < tl.idleEnd ? 'idle' : 'coil'; return out; }
    if (t < tl.thrustEnd) {
      p = clamp01((t - tl.thrustStart) / (tl.thrustEnd - tl.thrustStart));
      pe = easeOut(p);
      out.phase = 'thrust'; out.show = true; out.p = p;
      var qTipX = lerp(cell.x + cos * 180, x2, pe), qTipY = lerp(cell.y + sin * 180, y2, pe);
      out.ang = ang; out.len = maxLen;
      out.x = qTipX - cos * maxLen * TIP; out.y = qTipY - sin * maxLen * TIP;
      out.alpha = 1;
      return clampShot(anim, out);
    }
    if (t < tl.holdEnd) {
      out.phase = 'hold'; out.show = true; out.p = 1;
      out.ang = ang; out.len = maxLen; out.alpha = 1;
      out.x = x2 - cos * maxLen * TIP; out.y = y2 - sin * maxLen * TIP;
      return out;
    }
    if (t < tl.retractEnd) {
      p = clamp01((t - tl.holdEnd) / (tl.retractEnd - tl.holdEnd));
      pe = easeOut(p);
      out.phase = 'retract'; out.show = true; out.p = p;
      var rTipX = lerp(x2, cell.x + cos * 180, pe), rTipY = lerp(y2, cell.y + sin * 180, pe);
      out.ang = ang; out.len = maxLen; out.alpha = 1;
      out.x = rTipX - cos * maxLen * TIP; out.y = rTipY - sin * maxLen * TIP;
      return out;
    }
    out.phase = t < tl.regrowEnd ? 'regrow' : 'settle';
    return out;
  }

  if (kind === 'attachedLine') {
    // 骑（定稿）：字身层做“骑字骑马动画”；路径上的“马+骑兵+长矛”冲锋由 draw.strokeShots 按地图路径单独绘制。
    out.x = x1; out.y = y1; out.ang = ang; out.len = 0; out.show = false;
    if (t < tl.idleEnd) out.phase = 'idle';
    else if (t < tl.liftEnd) out.phase = 'lift';
    else if (t < tl.landEnd) out.phase = 'land';
    else if (t < tl.chargeEnd) { out.phase = 'charge'; out.p = clamp01((t - tl.chargeStart) / (tl.chargeEnd - tl.chargeStart)); }
    else if (t < tl.settleEnd) out.phase = 'settle';
    else out.phase = 'fade';
    return out;
  }

  if (kind === 'hammer') {
    // 锤：长度硬上限 0.60 格、锤头高 ≤0.32 格；摇锤全程留在源格内且锤顶离格顶 ≥60 毫格。
    len = B.hammerMax;
    cell = sourceCell(anim);
    var tailX = cell.x - 20, tailY = cell.y + 160;
    if (t < tl.windupEnd) {
      p = clamp01(t / tl.windupEnd);
      out.phase = 'windup'; out.show = true; out.p = p;
      // 左右摇两次，幅度 ≤0.5 rad（否则锤头摆出源格）
      out.ang = -Math.PI / 2 + Math.sin(p * Math.PI * 4) * (0.18 + 0.32 * easeOut(p));
      out.x = tailX; out.y = tailY;
      out.len = len * (0.62 + 0.38 * easeOut(p));
      out.scale = 0.7 + 0.3 * easeOut(p);
      out.alpha = 1;
      return clampShot(anim, out);
    }
    if (t < tl.throwEnd) {
      p = clamp01((t - tl.windupEnd) / (tl.throwEnd - tl.windupEnd));
      pe = easeIn(p);
      out.phase = 'throw'; out.show = true; out.p = p;
      from = { x: tailX, y: tailY };
      to = { x: x2 - cos * len * TIP, y: y2 - sin * len * TIP };
      out.x = lerp(from.x, to.x, pe);
      out.y = lerp(from.y, to.y, pe) - Math.sin(p * Math.PI) * 120;
      out.ang = lerp(-Math.PI / 2, ang, Math.min(1, p * 1.6));
      out.len = len; out.scale = 1; out.alpha = 1;
      return clampShot(anim, out);
    }
    p = clamp01((t - tl.throwEnd) / (tl.total - tl.throwEnd));
    out.phase = 'impact'; out.show = true; out.p = p;
    out.x = x2 - cos * len * TIP; out.y = y2 - sin * len * TIP;
    out.ang = ang; out.len = len; out.scale = 1; out.alpha = 1 - p * 0.85; out.impact = p;
    return clampShot(anim, out);
  }

  if (kind === 'thrust') {
    // 矛（定稿）：整字蓄力后仰/猛前倾（字身层）→ 长矛脱手沿直线抛出穿透多个目标（飞矛层）。
    // 抛出 110ms 到达第一目标（hitAt）→ 命中 120ms 继续直线贯穿到最远目标 → 收势期留在目标上淡出。
    len = maxLenOf('thrust', anim);
    cell = sourceCell(anim);
    if (t < tl.throwStart) {
      out.phase = t < tl.idleEnd ? 'idle' : (t < tl.coilEnd ? 'coil' : 'hold');
      return out;
    }
    var ftx = x2, fty = y2, lastT;
    if (anim.targets && anim.targets.length) {
      lastT = anim.targets[anim.targets.length - 1];
      if (lastT && lastT.length >= 2) { ftx = lastT[0]; fty = lastT[1]; }
    }
    var fax = ftx - cell.x, fay = fty - cell.y, fal = Math.sqrt(fax * fax + fay * fay) || 1;
    var fux = fax / fal, fuy = fay / fal;
    if (t < tl.throwEnd) {
      p = clamp01((t - tl.throwStart) / (tl.throwEnd - tl.throwStart));
      pe = easeOut(p);
      out.phase = 'throw'; out.show = true; out.p = p;
      var tip1x = lerp(cell.x + fux * 220, x2, pe), tip1y = lerp(cell.y + fuy * 220, y2, pe);
      out.ang = Math.atan2(y2 - cell.y, x2 - cell.x);
      out.len = len; out.scale = 1; out.alpha = 1;
      out.x = tip1x - Math.cos(out.ang) * len * TIP;
      out.y = tip1y - Math.sin(out.ang) * len * TIP;
      return out;
    }
    if (t < tl.hitEnd) {
      p = clamp01((t - tl.throwEnd) / (tl.hitEnd - tl.throwEnd));
      pe = easeInOut(p);
      // 从第一目标继续沿同一方向直线贯穿到最远目标（若有），再略微透出
      var endX = ftx + fux * 70, endY = fty + fuy * 70;
      out.phase = 'hit'; out.show = true; out.p = p;
      out.ang = Math.atan2(endY - y2, endX - x2);
      var tip2x = lerp(x2, endX, pe), tip2y = lerp(y2, endY, pe);
      out.len = len; out.scale = 1; out.alpha = 1;
      out.x = tip2x - Math.cos(out.ang) * len * TIP;
      out.y = tip2y - Math.sin(out.ang) * len * TIP;
      return out;
    }
    if (t < tl.recoverEnd) {
      p = clamp01((t - tl.hitEnd) / (tl.recoverEnd - tl.hitEnd));
      var endX2 = ftx + fux * 70, endY2 = fty + fuy * 70;
      out.phase = 'stack'; out.show = true; out.p = p;
      out.ang = Math.atan2(endY2 - y2, endX2 - x2);
      out.len = len; out.scale = 1; out.alpha = 1 - p;
      out.x = endX2 - Math.cos(out.ang) * len * TIP;
      out.y = endY2 - Math.sin(out.ang) * len * TIP;
      return out;
    }
    out.phase = t < tl.regrowEnd ? 'regrow' : 'settle';
    return out;
  }

  if (kind === 'seed') {
    // 武将神兵：卡片右缘锚点贴边竖直向上长出 → 停顿 → 向左上倾 20~35° → 离卡飞向目标 → 命中淡出（技能则插地）。
    maxLen = maxLenOf('seed', anim);
    len = Math.min(maxLen, animCfg.seed.length * (big ? B.bigScale : 1));
    var tiltRad = animCfg.seed.tiltDeg * Math.PI / 180;
    if (t < tl.growEnd) {
      p = clamp01(t / tl.growEnd);
      out.phase = 'grow'; out.show = true; out.p = p;
      out.x = x1; out.y = y1; out.ang = -Math.PI / 2;
      out.len = animCfg.seed.growFrom + (len - animCfg.seed.growFrom) * easeOut(p);
      out.alpha = 1;
      return clampShot(anim, out);
    }
    if (t < tl.holdEnd) {
      out.phase = 'hold'; out.show = true; out.p = 1;
      out.x = x1; out.y = y1; out.ang = -Math.PI / 2; out.len = len; out.alpha = 1;
      return clampShot(anim, out);
    }
    if (t < tl.tiltEnd) {
      p = clamp01((t - tl.holdEnd) / (tl.tiltEnd - tl.holdEnd));
      out.phase = 'tilt'; out.show = true; out.p = p;
      out.x = x1; out.y = y1;
      out.ang = lerp(-Math.PI / 2, -Math.PI / 2 - tiltRad, easeOut(p));
      out.len = len; out.alpha = 1;
      return clampShot(anim, out);
    }
    if (t < tl.flyEnd) {
      p = clamp01((t - tl.tiltEnd) / (tl.flyEnd - tl.tiltEnd));
      pe = easeOut(p);
      out.phase = 'fly'; out.show = true; out.p = p;
      from = { x: x1, y: y1 }; to = { x: x2 - cos * len * TIP, y: y2 - sin * len * TIP };
      out.x = lerp(from.x, to.x, pe); out.y = lerp(from.y, to.y, pe);
      out.ang = lerp(-Math.PI / 2 - tiltRad, ang, Math.min(1, p / 0.45));
      out.len = len; out.alpha = 1;
      return clampShot(anim, out);
    }
    p = clamp01((t - tl.flyEnd) / (tl.total - tl.flyEnd));
    out.phase = 'hit'; out.show = true; out.p = p;
    if (anim.skill) {
      // 技能：枪尖转向朝下插进目标格中心，尾端随之转到目标上方
      var k = easeOut(clamp01(p * 2.2));
      var dAng = lerp(ang, Math.PI / 2, k);
      out.ang = dAng;
      out.x = x2 - Math.cos(dAng) * len * TIP;
      out.y = y2 - Math.sin(dAng) * len * TIP;
      out.impact = k;
    } else {
      out.ang = ang;
      out.x = x2 - cos * len * TIP;
      out.y = y2 - sin * len * TIP;
    }
    out.len = len; out.alpha = 1 - p;
    return clampShot(anim, out);
  }
  // 2026-12-22 原版 12 将独立分镜 + 2026-12-23 v0.6.21 新设计 7 个技能分镜
  // （画法见 stroke-draw.drawHeroSkill；尺寸受 cell 约束，不放大体量）
  if (kind === 'qiji' || kind === 'roar' || kind === 'leapslash' || kind === 'rocket' || kind === 'holy' || kind === 'swordrain' ||
      kind === 'slowAll' || kind === 'warlordKill' || kind === 'whirlLine' || kind === 'skySpears' ||
      kind === 'skyScatter' || kind === 'executeCombo' || kind === 'cavalry' || kind === 'hammerRain' ||
      kind === 'feiRoar' || kind === 'thunderSnake' || kind === 'qiangchurulong' || kind === 'guanjian' || V3_KINDS[kind]) {
    out.show = true;
    out.p = clamp01(t / tl.hitAt);
    out.alpha = 1 - 0.75 * clamp01((t - tl.hitAt) / (tl.total - tl.hitAt));
    out.x = x1; out.y = y1; out.ang = ang; out.len = 0;
    // 2026-12-24：把原始时钟与首尾锚点提供给表现层（新技能分镜按真实时钟分阶段绘制）
    out.clock = t; out.total = tl.total; out.hitAt = tl.hitAt;
    out.x1 = x1; out.y1 = y1; out.x2 = x2; out.y2 = y2;
    if (V3_KINDS[kind]) {
      // 2026-12-26 v3 新技能：分阶段画法在 render/v3-skills.js（按 s.clock 毫秒），这里只给通用外壳
      out.p = tl.hitAt > 0 ? clamp01(t / tl.hitAt) : 1;
      out.phase = t < tl.hitAt ? 'cast' : 'impact';
      out.seg = anim.seg === undefined ? 0 : anim.seg;
      out.mode = anim.mode || '';
      return out;
    }
    if (kind === 'qiji') {
      // 赵云幻象：源格→目标沿直线突进，单次由 delay 串成 7 段往返
      var qp = easeInOut(out.p);
      out.phase = 'dash';
      out.x = lerp(x1, x2, qp); out.y = lerp(y1, y2, qp);
    } else if (kind === 'roar') {
      // 张飞/关平大喝：字身原位扩散三道同心震圈
      out.phase = 'roar';
      out.r = 800 * easeOut(clamp01(t / tl.total));
    } else if (kind === 'leapslash') {
      // 关羽/张翼跳斩：跃起→落地扇形刀气（刀气落在目标格，不在源卡上）
      out.phase = t < tl.hitAt ? 'leap' : 'slash';
      if (out.phase === 'slash') { out.x = x2; out.y = y2; }
      out.r = 760 * easeOut(clamp01((t - tl.hitAt) / (tl.total - tl.hitAt)));
    } else if (kind === 'rocket' || kind === 'holy' || kind === 'swordrain') {
      // 火箭烈 / 圣剑 / 箭雨：自目标上方竖直落下，落点锁定目标
      out.phase = t < tl.hitAt ? 'fall' : 'impact';
      var drop = kind === 'holy' ? 1400 : kind === 'rocket' ? 1200 : 1000;
      out.x = x2; out.y = lerp(y2 - drop, y2, easeIn(out.p));
    } else if (kind === 'slowAll') {
      // 刘备·仁德：蓝色仁德波从源格扩散（半径 ≤0.9 格），命中后余波淡出
      out.phase = t < tl.hitAt ? 'wave' : 'fade';
      out.r = 900 * easeOut(clamp01(t / tl.total));
    } else if (kind === 'warlordKill') {
      // 2026-12-24 关羽：0-260 僵直波+关字出鞘 → 260-620 关字穿兵直取武将 → 620-1260 回马偃月斩+斩印
      if (t < 260) {
        out.phase = 'windup'; out.x = x1; out.y = y1;
      } else if (t < tl.hitAt) {
        var wkQ = easeInOut(clamp01((t - 260) / (tl.hitAt - 260)));
        out.phase = 'dash';
        out.x = lerp(x1, x2, wkQ); out.y = lerp(y1, y2, wkQ);
      } else {
        out.phase = 'slash'; out.x = x2; out.y = y2; out.slash = 1;
      }
    } else if (kind === 'feiRoar') {
      // 2026-12-24 张飞·怒吼：所有声波/「吼」字都从张飞卡面原点发出，不悬在屏幕正中
      out.phase = t < tl.hitAt ? 'charge' : 'roar';
      out.x = x1; out.y = y1;
    } else if (kind === 'thunderSnake') {
      // 2026-12-24 张飞 Lv5 雷蛇：从蛇矛劈到路径入口 → 雷蛇沿路径扫过（具体几何由 draw.js 按 path 画）
      out.phase = t < 520 ? 'summon' : (t < 1480 ? 'sweep' : 'flash');
      out.x = x1; out.y = y1;
    } else if (kind === 'qiangchurulong') {
      // 2026-12-24 赵云专武·枪出如龙：形态变化→赵字/火龙/枪身变大→600ms 路径龙焰命中（几何由 draw.js 画）
      out.phase = t < tl.hitAt ? 'cast' : 'burst';
      out.x = x1; out.y = y1;
    } else if (kind === 'whirlLine') {
      // 张飞·旋风穿刺：旋风枪刃沿直线滚向最远目标，命中后停在目标处余波
      if (t < tl.hitAt) {
        p = easeOut(clamp01(t / tl.hitAt));
        out.phase = 'spin';
        out.x = lerp(x1, x2, p); out.y = lerp(y1, y2, p);
        out.sweep = p;
      } else {
        out.phase = 'impact'; out.x = x2; out.y = y2; out.sweep = 1;
      }
      out.r = 420;
    } else if (kind === 'skySpears') {
      // 2026-12-25 用户确认设计图落地（规则不变）：成群金枪沿统一斜向（SKY_SPEAR_ANG）平行斜插，
      // 主矛锁目标格心，伴飞枪按垂直投影错开 0.29 格；420ms 命中后 420-535ms 沿弹道“钉入地下”缩短消失，
      // 之后只留地面金波余晖 + 满天星。逐帧画法在 stroke-draw.drawHeroSkill（与设计图同式）。
      var spA = anim.spAng === undefined ? SKY_SPEAR_ANG : anim.spAng;
      var spDelay = anim.spDelay || 0;
      var spBack = anim.spBack === undefined ? 1500 : anim.spBack;
      var spLenMc = anim.spLen === undefined ? (anim.big ? 1080 : 920) : anim.spLen;
      out.alpha = 1; out.ang = spA; out.clock = t;
      out.spMain = anim.spMain === undefined ? true : !!anim.spMain;
      out.spTier = anim.spTier === undefined ? (anim.big ? 2 : 1) : anim.spTier;
      out.spDelay = spDelay; out.spBack = spBack; out.spAng = spA;
      out.spIdx = anim.seg === undefined ? 0 : anim.seg;
      out.len = spLenMc;
      if (t < tl.hitAt) {
        out.phase = 'fall';
        if (t < spDelay) { out.x = x2; out.y = y2; out.len = 0; return out; } // 还没起手：绘制层跳过
        var spQ = clamp01((t - spDelay) / (tl.hitAt - spDelay));
        var spRem = spBack * (1 - easeIn(spQ));
        out.x = x2 + Math.cos(spA) * spRem; out.y = y2 + Math.sin(spA) * spRem;
      } else if (t < 535) {
        out.phase = 'impact';
        var spSink = (t - tl.hitAt) / 115;
        var spSinkDist = spLenMc * 0.86 * easeIn(spSink);
        out.x = x2 + Math.cos(spA) * spSinkDist; out.y = y2 + Math.sin(spA) * spSinkDist;
        out.len = spLenMc * (1 - spSink);
      } else {
        out.phase = 'fade'; out.x = x2; out.y = y2; out.len = 0;
      }
    } else if (kind === 'guanjian') {
      // 2026-12-25 黄忠专武「贯日箭」：0-450ms 拉满蓄力（原位）→ 450-620ms 巨箭沿主方向贯穿至射程末端
      // → 620-900ms 金线淡出；x2,y2 已是射程 3000 的硬末端，箭尖绝不越过（守 E18）。
      if (t < 450) {
        out.phase = 'charge'; out.p = easeInOut(t / 450);
        out.x = x1; out.y = y1; out.alpha = 1;
      } else if (t < tl.hitAt) {
        out.phase = 'fly'; out.p = easeOut((t - 450) / (tl.hitAt - 450));
        out.x = lerp(x1, x2, out.p); out.y = lerp(y1, y2, out.p); out.alpha = 1;
      } else {
        out.phase = 'impact'; out.p = clamp01((t - tl.hitAt) / (tl.total - tl.hitAt));
        out.x = x2; out.y = y2; out.alpha = clamp01(1 - out.p * 1.5);
      }
    } else if (kind === 'skyScatter' || kind === 'hammerRain') {
      // 对天散射 / 典韦大铁锤：自目标上方竖直/抛物线落下，落点锁定目标
      out.phase = t < tl.hitAt ? 'fall' : 'impact';
      drop = kind === 'hammerRain' ? 1600 : 1200;
      p = easeIn(out.p);
      out.x = x2; out.y = lerp(y2 - drop, y2, p);
      if (kind === 'skyScatter') {
        // 对天抛射的横向弧线：从源格一侧偏向目标，命中帧仍回到目标格心
        var qs = x2 < x1 ? -1 : 1;
        out.x = x2 - qs * 280 * (1 - p);
      }
    } else if (kind === 'executeCombo') {
      // 吕布·连招：冲到目标后多段戟击，命中后留红裂余波
      if (t < tl.hitAt * 0.45) {
        p = easeOut(clamp01(t / (tl.hitAt * 0.45)));
        out.phase = 'dash';
        out.x = lerp(x1, x2, p); out.y = lerp(y1, y2, p);
      } else if (t < tl.hitAt) {
        p = clamp01((t - tl.hitAt * 0.45) / (tl.hitAt * 0.55));
        out.phase = 'slash'; out.p = p;
        out.x = x2; out.y = y2; out.slash = p;
      } else {
        out.phase = 'crack'; out.x = x2; out.y = y2; out.slash = 1;
      }
    } else if (kind === 'cavalry') {
      // 张辽·骑兵虚影冲锋：沿直线冲到最远目标，命中后尘烟余波
      if (t < tl.hitAt) {
        p = easeIn(clamp01(t / tl.hitAt));
        out.phase = 'charge';
        out.x = lerp(x1, x2, p); out.y = lerp(y1, y2, p);
      } else {
        out.phase = 'impact'; out.x = x2; out.y = y2;
      }
    }
    return out;
  }
  return out;
}

module.exports = {
  clamp01: clamp01, lerp: lerp, easeOut: easeOut, easeIn: easeIn, easeInOut: easeInOut,
  warpen: warpen, warpStrokes: warpStrokes, benden: benden, bendStrokes: bendStrokes,
  coilen: coilen, coilStrokes: coilStrokes, sourceCell: sourceCell, heroHandOf: heroHandOf, rayToCell: rayToCell,
  heroAtkOf: heroAtkOf, maxLenOf: maxLenOf,
  timelineOf: timelineOf, hitAt: hitAt, durationOf: durationOf,
  glyphState: glyphState, bodyState: bodyState, nuState: nuState, evalShot: evalShot,
  SKY_SPEAR_ANG: SKY_SPEAR_ANG, skySpearLayout: skySpearLayout
};
