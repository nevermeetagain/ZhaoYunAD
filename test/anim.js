'use strict';
// 笔画幻化动画的纯几何单测：node test/anim.js
// 只测数据与纯函数（stroke-rigs / stroke-geom / config/anim），不需要画布，也不碰规则层。
// 对应文档：docs/02-需求/47（逐帧证据）、48（越界优化方案）、52（v0.6.16 实施记录）。
var assert = require('assert');
var cfg = require('../minigame/src/config/index.js');
var animCfg = require('../minigame/src/config/anim.js');
var rigs = require('../minigame/src/render/stroke-rigs.js');
var geom = require('../minigame/src/render/stroke-geom.js');

var cases = [];
function test(name, fn) { cases.push({ name: name, fn: fn }); }
function close(a, b, eps) { return Math.abs(a - b) <= (eps === undefined ? 1e-6 : eps); }
function inUnit(v) { return typeof v === 'number' && isFinite(v) && v >= -1 && v <= 101; }
var BOX = animCfg.glyphBox * 1000;
// 测试用：源格中心固定在 (cx, cy)，字框锚点按骨架 anchor 换算
function mkAnim(type, kind, cx, cy, x2, y2, extra) {
  var rig = rigs.rigOf(type), a = rig ? rig.anchor : [50, 50];
  var an = {
    kind: kind, rig: type, cls: type, cx: cx, cy: cy,
    x1: cx + (a[0] - 50) / 100 * BOX, y1: cy + (a[1] - 50) / 100 * BOX,
    x2: x2, y2: y2, gold: false, big: false
  };
  if (extra) for (var k in extra) an[k] = extra[k];
  return an;
}
function withinCell(x, y, an, pad) {
  var c = geom.sourceCell(an), p = pad || 0.001;
  return x >= c.x - 500 - p && x <= c.x + 500 + p && y >= c.y - 500 - p && y <= c.y + 500 + p;
}
// 文字变形后的所有点仍应落在源格内（归一化 0–100 乘字框 0.62 格）
function strokesInsideCell(strokes, center) {
  var i, j, x, y;
  for (i = 0; i < strokes.length; i++) for (j = 0; j < strokes[i].pts.length; j++) {
    x = center + (strokes[i].pts[j][0] - 50) / 100 * BOX;
    y = center + (strokes[i].pts[j][1] - 50) / 100 * BOX;
    assert.ok(Math.abs(x - center) <= 500 && Math.abs(y - center) <= 500, '字形变形越出源格：' + x + ',' + y);
  }
}
// 锤绘制包围盒（与 stroke-draw 的锤头尺寸一致：杆 0.02–0.62、头 0.60–0.96、头半高 0.2*len）
function hammerCorners(an, s) {
  var eff = s.len * s.scale, cos = Math.cos(s.ang), sin = Math.sin(s.ang);
  var px = -sin, py = cos, hh = 0.2 * eff * (an.big ? 1.08 : 1);
  var halfW = 0.05 * eff * 0.5, out = [], ax, oy, xs, ys;
  var along = [0.02, 0.62, 0.60, 0.96], perp = [0, 0, 1, 1], sgn, idx;
  for (idx = 0; idx < along.length; idx++) {
    for (sgn = -1; sgn <= 1; sgn += 2) {
      oy = perp[idx] ? hh : halfW;
      ax = along[idx] * eff;
      out.push([s.x + cos * ax + px * oy * sgn, s.y + sin * ax + py * oy * sgn]);
    }
  }
  return out;
}

test('七个兵种字都有笔画骨架：刀/弓/枪/锤/矛/骑/弩', function () {
  var chars = rigs.RIG_TYPES.map(function (t) { return rigs.RIGS[t].char; }).sort().join('');
  assert.strictEqual(chars, ['刀', '弓', '枪', '锤', '矛', '骑', '弩'].sort().join(''));
  rigs.RIG_TYPES.forEach(function (t) {
    assert.ok(rigs.hasRig(t), t + ' 缺骨架');
    assert.ok(rigs.CHAR_TO_RIG[rigs.RIGS[t].char], '字→骨架反查缺 ' + t);
  });
});

test('每个骨架都有兵器笔（枪为木旁整组多笔）、坐标不越界、锚点与箭头合法', function () {
  rigs.RIG_TYPES.forEach(function (t) {
    var rig = rigs.rigOf(t), list = rigs.weaponStrokes(rig), i, j, s;
    assert.ok(rig.strokes.length >= 2, t + ' 笔画太少');
    assert.ok(list.length >= 1, t + ' 缺兵器笔');
    for (i = 0; i < rig.strokes.length; i++) {
      s = rig.strokes[i];
      assert.ok(s.id && (s.role === 'weapon' || s.role === 'body'), t + '/' + s.id + ' 字段不全');
      assert.ok(s.pts.length >= 2, t + '/' + s.id + ' 至少两点');
      for (j = 0; j < s.pts.length; j++) {
        assert.ok(inUnit(s.pts[j][0]) && inUnit(s.pts[j][1]), t + '/' + s.id + ' 坐标越界：' + s.pts[j]);
      }
      assert.ok(s.w && s.w.length >= 1, t + '/' + s.id + ' 缺宽度');
      for (j = 0; j < s.w.length; j++) assert.ok(s.w[j] > 0 && s.w[j] < 15, t + '/' + s.id + ' 半宽异常');
    }
    assert.ok(rigs.weaponStroke(rig), t + ' weaponStroke 取不到');
    var a = rigs.anchorOf(t);
    assert.ok(inUnit(a[0]) && inUnit(a[1]), t + ' 锚点越界');
    if (rig.tip) assert.ok(inUnit(rig.tip.x) && inUnit(rig.tip.y) && rig.tip.w > 0 && rig.tip.h > 0, t + ' 箭头越界');
  });
  // 枪：木字旁四笔整组 role=weapon（横/撇/点/竖），右侧「仓」保留为 body；v0.6.16 新增木旁顶箭头
  var qIds = rigs.weaponStrokes(rigs.RIGS.qiang).map(function (s) { return s.id; });
  assert.deepStrictEqual(qIds, ['wood_heng', 'wood_pie', 'wood_dian', 'shu']);
  assert.ok(rigs.RIGS.qiang.tip, '枪木旁应有顶箭头');
  var bodyIds = rigs.RIGS.qiang.strokes.filter(function (s) { return s.role === 'body'; }).map(function (s) { return s.id; });
  assert.ok(bodyIds.indexOf('cang_heng') >= 0 && bodyIds.indexOf('cang_shu') >= 0, '仓字身应保留');
});

test('六个骨架的出手方式与 47 号文档一致（新模型，无 peel/warp/extend/emit）', function () {
  assert.strictEqual(animCfg.troopKind.dao, 'morphSlash');
  assert.strictEqual(animCfg.troopKind.gong, 'bowWarp');
  assert.strictEqual(animCfg.troopKind.qiang, 'muArrow');
  assert.strictEqual(animCfg.troopKind.chui, 'hammer');
  assert.strictEqual(animCfg.troopKind.mao, 'thrust');
  assert.strictEqual(animCfg.troopKind.qi, 'attachedLine');
  assert.strictEqual(animCfg.troopKind.nu, 'nuLight');
  ['peel', 'warp', 'extend', 'emit'].forEach(function (old) {
    Object.keys(animCfg.troopKind).forEach(function (k) { assert.notStrictEqual(animCfg.troopKind[k], old); });
  });
  rigs.RIG_TYPES.forEach(function (t) { assert.strictEqual(rigs.RIGS[t].kind, animCfg.troopKind[t], t + ' 骨架 kind 与配置不一致'); });
  assert.strictEqual(rigs.weaponStroke(rigs.RIGS.dao).id, 'pie');
  assert.strictEqual(rigs.weaponStroke(rigs.RIGS.gong).id, 'mid');
  assert.strictEqual(rigs.weaponStroke(rigs.RIGS.qiang).id, 'wood_heng');
  assert.strictEqual(rigs.weaponStroke(rigs.RIGS.chui).id, 'jin_shu');
  assert.strictEqual(rigs.weaponStroke(rigs.RIGS.mao).id, 'pie');
  assert.strictEqual(rigs.weaponStroke(rigs.RIGS.qi).id, 'qi_h1');
  assert.strictEqual(rigs.weaponStroke(rigs.RIGS.nu).id, 'nu_gong_heng');
  // 骑锚点在右上横画末端（x 偏右、y 偏上）
  var qa = rigs.anchorOf('qi');
  assert.ok(qa[0] >= 85 && qa[1] <= 28, '骑锚点应在右上横画末端：' + qa);
  cfg.units.TROOP_ORDER.forEach(function (type) {
    assert.ok(rigs.hasRig(type), '兵种 ' + type + ' 没有笔画骨架');
    assert.strictEqual(rigs.RIGS[type].char, cfg.units.TROOPS[type].char, type + ' 字不一致');
  });
});

test('格宽归一化硬约束配置（WD-99~103）', function () {
  var b = animCfg.bounds;
  assert.deepStrictEqual(b.sourceCell, [0, 1000]);
  assert.strictEqual(b.weaponMax, 850);
  assert.strictEqual(b.lineMaxW, 60);
  assert.strictEqual(b.heroMax, 1000);
  assert.strictEqual(b.bigScale, 1.10);
  assert.strictEqual(b.hitClamp, true);
  assert.strictEqual(b.hammerMax, 600);
  assert.strictEqual(b.hammerHeadMax, 320);
  assert.strictEqual(b.thrustMin, 550);
  assert.strictEqual(b.thrustMax, 900);
  assert.ok(b.thrustMaxW <= 50, '矛刺出笔总宽应 ≤0.05 格');
  assert.ok(animCfg.seed.anchorX >= 0.99 && animCfg.seed.anchorY >= 0.35 && animCfg.seed.anchorY <= 0.55, '武将锚点应在卡片右缘中部');
  assert.ok(animCfg.seed.tiltDeg >= 20 && animCfg.seed.tiltDeg <= 35, '左倾角应在 20~35°');
  assert.strictEqual(animCfg.maxMulti, 8);
  assert.strictEqual(animCfg.staggerMs, 70);
  assert.strictEqual(animCfg.maxAnims, 32);
  assert.strictEqual(animCfg.hitSync, true);
});

test('同输入同输出：纯函数不依赖时间/随机数，连续两次求值完全一致且无 NaN', function () {
  var t, kind, an, a, b, g1, g2;
  rigs.RIG_TYPES.forEach(function (ty) {
    kind = animCfg.troopKind[ty];
    an = mkAnim(ty, kind, 3000, 7000, 5200, 6400);
    for (t = -20; t <= geom.durationOf(kind) + 40; t += 23) {
      a = geom.evalShot(an, t); b = geom.evalShot(an, t);
      assert.deepStrictEqual(a, b, ty + ' t=' + t + ' 两次结果不同');
      g1 = geom.glyphState(an, t); g2 = geom.glyphState(an, t);
      assert.deepStrictEqual(g1, g2);
      assert.ok(isFinite(a.x) && isFinite(a.y) && isFinite(a.ang) && isFinite(a.len) && isFinite(a.alpha) && isFinite(a.scale), ty + ' t=' + t + ' 出现非有限数');
    }
  });
  var hero = { kind: 'seed', rig: 'hero', cls: 'qiang', x1: 1000, y1: 5450, x2: 5200, y2: 6400, gold: true, big: false, skill: true };
  for (t = -20; t <= geom.durationOf('seed') + 40; t += 31) {
    assert.deepStrictEqual(geom.evalShot(hero, t), geom.evalShot(hero, t));
    assert.ok(isFinite(geom.evalShot(hero, t).len));
  }
});

test('t<0 / 动画结束后：无飞笔显示，字身无残留变形或隐藏', function () {
  rigs.RIG_TYPES.forEach(function (ty) {
    var kind = animCfg.troopKind[ty];
    var an = mkAnim(ty, kind, 3000, 7000, 5200, 7000);
    var total = geom.durationOf(kind);
    assert.strictEqual(geom.evalShot(an, -1).show, false, ty + ' t<0 不应显示飞笔');
    assert.strictEqual(geom.evalShot(an, total + 1).show, false, ty + ' 结束后不应显示飞笔');
    var end = geom.glyphState(an, total + 5);
    assert.strictEqual(end.warp, 0, ty + ' 结束后仍有变形');
    assert.strictEqual(end.bend, 0, ty + ' 结束后仍有弯折');
    assert.strictEqual(end.coil, 0, ty + ' 结束后仍有后弯');
    assert.strictEqual(end.hideWeapon, false, ty + ' 结束后仍缺兵器笔');
  });
});

test('起手/蓄力阶段 100% 在源格内：逐 5ms 采样 + 字形变形不越格', function () {
  var b = animCfg.bounds, t, an, s, c, i, j, pts;
  // 刀：弯折阶段无飞行物；字形变形留在源格；月牙半径 ≤550 且在源格+0.3 格内
  an = mkAnim('dao', 'morphSlash', 3000, 7000, 5000, 7000);
  var tlDao = geom.timelineOf('morphSlash');
  for (t = 0; t < tlDao.total; t += 5) {
    s = geom.evalShot(an, t);
    if (t < tlDao.snapEnd) assert.strictEqual(s.show, false, '刀蓄力/弹回前不应有月牙或飞行物');
    else {
      assert.strictEqual(s.phase, 'slash');
      assert.ok(s.r > 0 && s.r <= 550, '月牙半径应 ≤0.55 格：' + s.r);
      assert.ok(Math.abs(s.x - 3000) + s.r <= 500 + 300 + 1, '月牙应只在源格及左缘0.3格内');
      assert.ok(Math.abs(s.y - 7000) + s.r <= 500 + 300 + 1, '月牙应只在源格及左缘0.3格内');
      assert.ok(s.len <= 900, '细黑斩线最远不超过 0.9 格');
    }
  }
  // 弓：拉弓阶段不射箭；字形拉弯留在源格
  an = mkAnim('gong', 'bowWarp', 3000, 7000, 5200, 7000);
  for (t = 0; t < geom.timelineOf('bowWarp').releaseEnd; t += 5) {
    s = geom.evalShot(an, t);
    if (t < geom.timelineOf('bowWarp').pullEnd) assert.strictEqual(s.show, false, '拉弓阶段不应有箭');
    assert.ok(s.warp >= 0 && s.warp <= 1);
  }
  // 枪（定稿）：待机/后坐蓄势期无飞矛，前冲第一帧矛尖从源格内出发，长度 ≤0.85 格
  an = mkAnim('qiang', 'muArrow', 3000, 7000, 5200, 7000);
  var tl = geom.timelineOf('muArrow');
  for (t = 0; t < tl.thrustStart; t += 5) {
    s = geom.evalShot(an, t);
    assert.strictEqual(s.show, false, '枪蓄势期不应有飞矛');
    assert.ok(withinCell(s.x, s.y, an), '枪蓄势尾端越出源格：' + t + ' ' + s.x + ',' + s.y);
    assert.strictEqual(geom.glyphState(an, t).hideWeapon, false, '蓄势期应保持整字');
  }
  s = geom.evalShot(an, tl.thrustStart);
  var qTipX = s.x + Math.cos(s.ang) * s.len * 0.99, qTipY = s.y + Math.sin(s.ang) * s.len * 0.99;
  assert.ok(withinCell(qTipX, qTipY, an), '枪前冲第一帧矛尖应从源格内出发：' + qTipX + ',' + qTipY);
  assert.ok(s.len <= b.weaponMax);
  assert.strictEqual(geom.glyphState(an, tl.thrustStart).hideWeapon, true, '前冲期木旁化矛，原格只剩仓');
  // 锤：摇锤阶段整支锤（杆+锤头）在源格内且顶部离格顶 ≥60 毫格
  an = mkAnim('chui', 'hammer', 3000, 7000, 5200, 7000);
  tl = geom.timelineOf('hammer');
  c = geom.sourceCell(an);
  assert.ok(close(c.x, 3000, 1e-6) && close(c.y, 7000, 1e-6), 'sourceCell 反推源格中心失败');
  for (t = 0; t < tl.windupEnd; t += 5) {
    s = geom.evalShot(an, t);
    assert.strictEqual(s.phase, 'windup');
    assert.ok(s.len <= b.hammerMax, '锤长应 ≤0.60 格：' + s.len);
    assert.ok(2 * 0.2 * s.len * s.scale <= b.hammerHeadMax, '锤头高应 ≤0.32 格');
    pts = hammerCorners(an, s);
    var minY = 1e9;
    for (i = 0; i < pts.length; i++) {
      assert.ok(withinCell(pts[i][0], pts[i][1], an), '摇锤阶段锤体越出源格：t=' + t + ' (' + pts[i] + ')');
      if (pts[i][1] < minY) minY = pts[i][1];
    }
    assert.ok(minY >= c.y - 500 + 60 - 0.6, '摇锤顶部离格顶应 ≥60 毫格：minY=' + (minY - (c.y - 500)));
  }
  // 矛：待机/蓄力阶段不单独画飞笔、字形后弯留在源格
  an = mkAnim('mao', 'thrust', 3000, 7000, 5200, 7000);
  tl = geom.timelineOf('thrust');
  for (t = tl.idleEnd; t < tl.coilEnd; t += 5) {
    s = geom.evalShot(an, t);
    assert.strictEqual(s.show, false, '矛蓄力阶段撇笔还在字里，不应单独画飞笔');
    assert.strictEqual(s.phase, 'coil');
  }
  // 字形变形：刀弯折 / 弓拉弯 / 矛后弯，所有点都留在源格内
  strokesInsideCell(geom.bendStrokes('dao', 1), 3000);
  strokesInsideCell(geom.warpStrokes('gong', 1), 3000);
  strokesInsideCell(geom.coilStrokes('mao', 1), 3000);
  // 骑：附着线尾端恒连锚点，不产生独立飞行物
  an = mkAnim('qi', 'attachedLine', 3000, 7000, 5200, 6500);
  tl = geom.timelineOf('attachedLine');
  var qdx = an.x2 - an.x1, qdy = an.y2 - an.y1, qdist = Math.sqrt(qdx * qdx + qdy * qdy);
  for (t = 0; t < tl.total; t += 5) {
    s = geom.evalShot(an, t);
    if (t < 0 || t >= tl.total) continue;
    assert.ok(close(s.x, an.x1, 1e-9) && close(s.y, an.y1, 1e-9), '骑附着线尾端离开了锚点：t=' + t);
    assert.ok(s.len <= qdist + 1e-6, '线长不应超过锚点到目标距离');
  }
});

test('morphSlash（刀）：原版复刻——甩撇蓄力 280ms→50ms 弹回（同帧出细月牙）→余波，无飞行物', function () {
  var tl = geom.timelineOf('morphSlash');
  assert.deepStrictEqual(tl, {
    warpEnd: 280, snapEnd: 330, settleEnd: 380,
    bendEnd: 280, slashEnd: 330, hitAt: 330, total: 460
  });
  var an = mkAnim('dao', 'morphSlash', 3000, 7000, 5000, 7000);
  assert.strictEqual(geom.evalShot(an, 90).phase, 'warp');
  assert.strictEqual(geom.evalShot(an, 90).show, false);
  assert.strictEqual(geom.evalShot(an, 280).show, false, '弹回前不应出现月牙');
  var sl = geom.evalShot(an, 340);
  assert.strictEqual(sl.phase, 'slash');
  assert.strictEqual(sl.show, true);
  assert.strictEqual(sl.r, 400, '月牙绕字半径 0.40 格');
  assert.strictEqual(sl.len, 900, '细黑斩线最远 0.9 格');
  assert.ok(sl.slash > 0 && sl.slash < 1 && sl.alpha > 0 && sl.alpha < 1);
  var rc = geom.evalShot(an, 420);
  assert.strictEqual(rc.phase, 'slash');
  assert.ok(rc.alpha < sl.alpha, '月牙/斩线应逐渐淡出');
  assert.strictEqual(geom.evalShot(an, tl.total).phase, 'done');
  // 字形拆笔：t=0 静止；240–280ms 撇转到约 145–152°、拉长 >1.3 倍；330ms 前弹回；460ms 归零
  var b0 = geom.bodyState(an, 0), bp = geom.bodyState(an, 260), bsn = geom.bodyState(an, 340);
  assert.strictEqual(b0.pieRot, 0); assert.strictEqual(b0.pieLen, 1); assert.strictEqual(b0.mainTilt, 0);
  assert.ok(Math.abs(bp.pieRot) > 2.3 && bp.pieLen > 0.5, '刀满蓄应把撇甩到 130°以上并拉成贴边长尾：' + JSON.stringify(bp));
  var dc = Math.cos(bp.pieRot), ds = Math.sin(bp.pieRot);
  var dxv = -194.0 * dc - 340.5 * ds, dyv = -194.0 * ds + 340.5 * dc;
  var tipX = 23.8 + dxv * bp.pieLen, tipY = -145.9 + dyv * bp.pieLen;
  assert.ok(Math.abs(tipX) <= 471 && Math.abs(tipY) <= 471, '甩出的撇尖不得越出源格：' + tipX + ',' + tipY);
  assert.ok(Math.abs(tipY) > 430 || Math.abs(tipX) > 430, '甩出的长尾应贴到字格上/左沿：' + tipX + ',' + tipY);
  assert.ok(bp.mainTilt < -0.1, '横折钩应微倾：' + bp.mainTilt);
  assert.ok(Math.abs(bp.dx) > 30 && Math.abs(bp.dx) <= 50, '刀整字只做很小的前探（≤50 毫格）：' + bp.dx);
  assert.strictEqual(bsn.pieRot, 0); assert.strictEqual(bsn.pieLen, 1); assert.strictEqual(bsn.mainTilt, 0);
  assert.strictEqual(geom.bodyState(an, tl.total + 1).pieLen, 1);
  // 原骨架表保持不变（拆笔只在渲染层做同字图裁切）
  var before = JSON.stringify(rigs.RIGS.dao.strokes);
  geom.bendStrokes('dao', 0.7);
  assert.strictEqual(JSON.stringify(rigs.RIGS.dao.strokes), before, '变形不应改原骨架');
  // 命中同步点 = 月牙出现帧（弹回完成）
  assert.strictEqual(tl.hitAt, tl.snapEnd);
});

test('bowWarp（弓）：拉弯→回弹→小号细线墨箭（≤0.55 格）→命中回正', function () {
  var tl = geom.timelineOf('bowWarp');
  assert.deepStrictEqual(tl, { idleEnd: 50, pullStart: 50, pullEnd: 210, releaseEnd: 250, flyEnd: 400, hitAt: 400, hitEnd: 480, total: 640 });
  var an = mkAnim('gong', 'bowWarp', 3000, 7000, 5200, 7000);
  assert.strictEqual(geom.evalShot(an, 100).show, false, '拉弓阶段不出箭');
  assert.strictEqual(geom.glyphState(an, 100).warp > 0, true);
  assert.strictEqual(geom.glyphState(an, 210).warp, 1, '拉满时变形到 1');
  assert.strictEqual(geom.glyphState(an, tl.total + 1).warp, 0, '结束应回正');
  var rel = geom.evalShot(an, 230);
  assert.strictEqual(rel.phase, 'release');
  assert.strictEqual(rel.show, false, '撒放阶段箭尚在弦上，由绘制层画');
  var fl = geom.evalShot(an, 320);
  assert.strictEqual(fl.phase, 'fly');
  assert.strictEqual(fl.show, true);
  assert.ok(fl.len <= 550 && fl.len >= 500, '小号墨箭长应 ≤0.55 格：' + fl.len);
  var ht = geom.evalShot(an, 440);
  assert.strictEqual(ht.phase, 'hit');
  assert.ok(ht.alpha < 1 && ht.alpha >= 0);
  // 命中淡出期尖端不越过目标格中心（尖端 = 尾端 + 方向*len*0.99）
  var tipX = ht.x + Math.cos(ht.ang) * ht.len * 0.99, tipY = ht.y + Math.sin(ht.ang) * ht.len * 0.99;
  assert.ok(tipX <= an.x2 + 1e-6 && tipY <= an.y2 + 1e-6, '箭尖越过目标中心：' + tipX + ',' + tipY);
  // big 上限仍 ≤550
  var big = mkAnim('gong', 'bowWarp', 3000, 7000, 5200, 7000, { big: true });
  assert.ok(geom.evalShot(big, 320).len <= 550);
  // 拉弯位移 >20 且不改原骨架
  var a0 = geom.warpStrokes('gong', 0), a1 = geom.warpStrokes('gong', 1), maxD = 0, i, j, dx, dy;
  for (i = 0; i < a0.length; i++) for (j = 0; j < a0[i].pts.length; j++) {
    dx = a1[i].pts[j][0] - a0[i].pts[j][0]; dy = a1[i].pts[j][1] - a0[i].pts[j][1];
    maxD = Math.max(maxD, Math.sqrt(dx * dx + dy * dy));
  }
  assert.ok(maxD > 20, '弓字最大变形位移应 >20，实际 ' + maxD);
  var before = JSON.stringify(rigs.RIGS.gong.strokes);
  geom.warpStrokes('gong', 0.7);
  assert.strictEqual(JSON.stringify(rigs.RIGS.gong.strokes), before, '变形不应改原骨架');
});

test('muArrow（枪）：后坐蓄势→仓前冲木旁化直矛戳出→顶住→拔回→木旁长回（无蓝杆金枪）', function () {
  var tl = geom.timelineOf('muArrow');
  assert.deepStrictEqual(tl, { idleEnd: 80, coilEnd: 200, thrustStart: 200, morphEnd: 200, thrustEnd: 320, detach: 320, flyEnd: 320, hitAt: 320, hitEnd: 410, holdEnd: 410, gapEnd: 510, retractEnd: 510, regrowStart: 510, regrowEnd: 630, total: 710 });
  var an = mkAnim('qiang', 'muArrow', 3000, 7000, 5200, 7000);
  // 待机/后坐蓄势期保留完整「枪」、无飞行物
  var t, s;
  for (t = 0; t < tl.thrustStart; t += 10) {
    s = geom.evalShot(an, t);
    assert.strictEqual(s.show, false, '后坐蓄势期不应有飞矛');
    assert.strictEqual(geom.glyphState(an, t).hideWeapon, false, '蓄势期应保持整字');
  }
  assert.strictEqual(geom.glyphState(an, tl.thrustStart).hideWeapon, true, '前冲期原格只剩「仓」');
  // 前冲期矛尖单调推进到目标中心，长度 ≤0.85 格
  var prevTip = -1e9, tipX, tipY;
  for (t = tl.thrustStart; t < tl.thrustEnd; t += 10) {
    s = geom.evalShot(an, t);
    assert.strictEqual(s.phase, 'thrust');
    assert.ok(s.len <= 850, '木旁直矛长应 ≤0.85 格：' + s.len);
    tipX = s.x + Math.cos(s.ang) * s.len * 0.99;
    assert.ok(tipX >= prevTip, '前冲期矛尖应单调推进');
    prevTip = tipX;
  }
  s = geom.evalShot(an, 230);
  assert.strictEqual(s.phase, 'thrust');
  assert.ok(s.len <= 850);
  // 顶住阶段：尖端正好到目标中心，不越界
  s = geom.evalShot(an, tl.hitAt + 10);
  assert.strictEqual(s.phase, 'hold');
  tipX = s.x + Math.cos(s.ang) * s.len * 0.99; tipY = s.y + Math.sin(s.ang) * s.len * 0.99;
  assert.ok(close(tipX, an.x2, 1e-6) && close(tipY, an.y2, 1e-6), '顶住时尖端应在目标中心：' + tipX + ',' + tipY);
  // 拔回期原格仍隐藏木旁，飞矛向源格回退
  s = geom.evalShot(an, 450);
  assert.strictEqual(s.phase, 'retract');
  assert.strictEqual(s.show, true);
  var g = geom.glyphState(an, 450);
  assert.strictEqual(g.hideWeapon, true, '离格后原格应隐藏木旁（只剩仓）');
  assert.strictEqual(g.regrow, 0);
  // 木旁从左侧长回
  assert.strictEqual(geom.evalShot(an, tl.gapEnd + 5).show, false);
  g = geom.glyphState(an, 570);
  assert.strictEqual(g.hideWeapon, false);
  assert.ok(g.regrow > 0 && g.regrow < 1, '回格阶段应有 0~1 进度：' + g.regrow);
  g = geom.glyphState(an, 680);
  assert.strictEqual(g.hideWeapon, false);
  assert.strictEqual(g.regrow, 1);
  assert.strictEqual(geom.evalShot(an, 680).phase, 'settle');
  // 大号（技能重击）也不超过 0.85 格上限
  var big = mkAnim('qiang', 'muArrow', 3000, 7000, 5200, 7000, { big: true });
  assert.ok(geom.evalShot(big, 230).len <= 850);
});

test('attachedLine（骑）：字身上马冲锋、路径冲锋由绘制层承担，evalShot 不产生独立飞笔', function () {
  var tl = geom.timelineOf('attachedLine');
  assert.strictEqual(tl.idleEnd, 80);
  assert.strictEqual(tl.liftEnd, 210);
  assert.strictEqual(tl.landEnd, 280);
  assert.strictEqual(tl.chargeStart, 280);
  assert.strictEqual(tl.chargeEnd, 600);
  assert.strictEqual(tl.flyEnd, 600);
  assert.strictEqual(tl.hitAt, 600);
  assert.strictEqual(tl.hitEnd, 680);
  assert.strictEqual(tl.settleEnd, 680);
  assert.strictEqual(tl.total, 720);
  var an = mkAnim('qi', 'attachedLine', 3000, 7000, 5200, 6400);
  var g = geom.glyphState(an, 200);
  assert.strictEqual(g.warp, 0);
  assert.strictEqual(g.bend, 0);
  assert.strictEqual(g.coil, 0);
  assert.strictEqual(g.hideWeapon, false, '骑字不缺笔');
  var d = geom.evalShot(an, 30), e = geom.evalShot(an, 200), h = geom.evalShot(an, 380), f = geom.evalShot(an, 450);
  assert.strictEqual(d.phase, 'idle');
  assert.strictEqual(e.phase, 'lift');
  assert.strictEqual(h.phase, 'charge');
  assert.ok(h.p > 0 && h.p < 1, '冲锋期应有进度');
  assert.strictEqual(f.phase, 'charge');
  assert.ok(f.p > h.p, '冲锋进度应递增');
  [d, e, h, f].forEach(function (s) {
    assert.strictEqual(s.show, false, '骑不产生独立飞笔');
    assert.ok(close(s.x, an.x1, 1e-9) && close(s.y, an.y1, 1e-9), '尾端必须恒连锚点');
  });
  assert.ok(geom.bodyState(an, 260).rideLand > 0, '落地阶段应有下压');
  assert.strictEqual(geom.bodyState(an, 450).ride, 1, '冲锋阶段字身应上马颠簸');
  assert.strictEqual(geom.evalShot(an, tl.total + 1).show, false);
});

test('hammer（锤）：保留摇锤→抛出→砸地语义，尺寸收敛且起手不越界', function () {
  var tl = geom.timelineOf('hammer');
  assert.deepStrictEqual(tl, { windupEnd: 340, throwEnd: 560, hitAt: 560, impactAt: 560, total: 720 });
  var an = mkAnim('chui', 'hammer', 3000, 7000, 5200, 7000);
  var s = geom.evalShot(an, 80);
  assert.strictEqual(s.phase, 'windup');
  assert.ok(s.len <= 600 && s.len > 0, '锤总长应 ≤0.60 格');
  var a1 = geom.evalShot(an, 60).ang, a2 = geom.evalShot(an, 110).ang;
  assert.ok(Math.abs(a1 - a2) > 0.05, '摇锤蓄力期应有左右摆动');
  assert.strictEqual(geom.evalShot(an, 450).phase, 'throw');
  s = geom.evalShot(an, 620);
  assert.strictEqual(s.phase, 'impact');
  assert.ok(s.impact > 0 && s.impact <= 1, 'impact 阶段应有冲击进度');
  assert.ok(s.len <= 600, '抛出/落点仍 ≤0.60 格');
  assert.ok(s.x > 3500, '应在目标附近落地（尾端 x=' + s.x + '）');
  // 命中淡出期尖端不越过目标中心
  var tipX = s.x + Math.cos(s.ang) * s.len * 0.99, tipY = s.y + Math.sin(s.ang) * s.len * 0.99;
  assert.ok(tipX <= an.x2 + 1e-6 && tipY <= an.y2 + 1e-6, '锤头越过目标中心');
  // 大号锤也不超过锤上限
  var big = mkAnim('chui', 'hammer', 3000, 7000, 5200, 7000, { big: true });
  assert.ok(geom.evalShot(big, 80).len <= 600 && geom.evalShot(big, 620).len <= 600);
  // 摇锤/抛出期字身隐藏钅旁竖钩，结束后恢复
  assert.strictEqual(geom.glyphState(an, 100).hideWeapon, true);
  assert.strictEqual(geom.glyphState(an, 500).hideWeapon, true);
  assert.strictEqual(geom.glyphState(an, tl.total + 1).hideWeapon, false);
});

test('thrust（矛）：长蓄力后仰→猛前倾抛出→直线穿透命中→撇笔长回，长 ≤0.90 格、宽 ≤0.05 格', function () {
  var b = animCfg.bounds, tl = geom.timelineOf('thrust');
  assert.deepStrictEqual(tl, { idleEnd: 60, coilStart: 60, coilEnd: 440, holdEnd: 500, throwStart: 500, throwEnd: 610, pierceEnd: 610, hitAt: 610, hitEnd: 730, recoverEnd: 850, regrowStart: 850, regrowEnd: 980, total: 1020 });
  var near = mkAnim('mao', 'thrust', 3000, 7000, 3500, 7000);
  var far = mkAnim('mao', 'thrust', 3000, 7000, 7600, 7000);
  assert.strictEqual(geom.evalShot(near, 100).phase, 'coil');
  assert.strictEqual(geom.evalShot(near, 100).show, false, '蓄力期撇笔仍在字里');
  assert.strictEqual(geom.glyphState(near, tl.coilEnd).coil, 1, '蓄满时后弯应到 1');
  assert.strictEqual(geom.glyphState(near, tl.total + 1).coil, 0, '结束应回正');
  assert.strictEqual(geom.evalShot(near, 550).phase, 'throw');
  assert.strictEqual(geom.evalShot(near, 550).show, true);
  assert.strictEqual(geom.evalShot(near, 650).phase, 'hit');
  assert.strictEqual(geom.evalShot(near, 800).phase, 'stack');
  // 抛出的是固定长度长矛（≤0.90 格），不随目标距离拉伸；距离伤害由 core/battle 的 maoRangeMul 负责
  var ln = geom.evalShot(near, 550).len, lf = geom.evalShot(far, 550).len;
  assert.strictEqual(ln, lf, '长矛尺寸固定，不随距离拉伸');
  assert.ok(ln >= b.thrustMin && ln <= b.thrustMax, '矛长应在 0.55~0.90 格：' + ln);
  var big = mkAnim('mao', 'thrust', 3000, 7000, 7600, 7000, { big: true });
  assert.ok(geom.evalShot(big, 550).len <= b.thrustMax, '大号也不超过 0.90 格');
  assert.strictEqual(geom.glyphState(near, 550).hideWeapon, true, '抛出期撇笔离格，字只剩予');
  assert.strictEqual(geom.glyphState(near, tl.total + 1).hideWeapon, false, '命中后撇笔长回');
  // 整字后仰蓄力→前倾送力（纯函数，首尾归零）
  var bc = geom.bodyState(near, 300), bt = geom.bodyState(near, 550);
  assert.ok(bc.rot < -0.2 && bc.dx < -50, '蓄力应明显后仰后移：' + JSON.stringify(bc));
  assert.ok(bt.rot > 0.2 && bt.dx > 50, '抛出应明显前倾送力：' + JSON.stringify(bt));
  assert.strictEqual(geom.bodyState(near, tl.total).rot, 0, '结束必须回正');
  // 后弯位移 >8 且不改原骨架
  var c0 = geom.coilStrokes('mao', 0), c1 = geom.coilStrokes('mao', 1), maxD = 0, i, j, dx, dy;
  for (i = 0; i < c0.length; i++) for (j = 0; j < c0[i].pts.length; j++) {
    dx = c1[i].pts[j][0] - c0[i].pts[j][0]; dy = c1[i].pts[j][1] - c0[i].pts[j][1];
    maxD = Math.max(maxD, Math.sqrt(dx * dx + dy * dy));
  }
  assert.ok(maxD > 8, '矛字后弯最大位移应 >8，实际 ' + maxD);
  var before = JSON.stringify(rigs.RIGS.mao.strokes);
  geom.coilStrokes('mao', 0.6);
  assert.strictEqual(JSON.stringify(rigs.RIGS.mao.strokes), before, '变形不应改原骨架');
});

test('bodyState（字身本体动作）：六兵种首尾归零、关键帧明显、骑不动、全程不越源格且可复现', function () {
  var zero = { dx: 0, dy: 0, rot: 0, scaleX: 1, scaleY: 1, curveX: 0, pieRot: 0, pieLen: 1, mainTilt: 0, rideLift: 0, rideLand: 0, ride: 0, rideBob: 0 };
  var half = BOX / 2;
  function assertInside(an, t) {
    var bs = geom.bodyState(an, t), cr = Math.cos(bs.rot), sr = Math.sin(bs.rot);
    var cu = Math.abs(bs.curveX) / 2, offs = [-cu, 0, cu];
    var corners = [[-half, -half], [half, -half], [half, half], [-half, half], [0, 0]], i, j, lx, ly, px, py;
    for (i = 0; i < corners.length; i++) for (j = 0; j < offs.length; j++) {
      lx = (corners[i][0] + offs[j]) * bs.scaleX;
      ly = corners[i][1] * bs.scaleY;
      px = bs.dx + lx * cr - ly * sr;
      py = bs.dy + lx * sr + ly * cr;
      assert.ok(Math.abs(px) <= 500 + 1e-6 && Math.abs(py) <= 500 + 1e-6, an.rig + ' t=' + t + ' 字身越出源格：' + px + ',' + py);
    }
  }
  rigs.RIG_TYPES.forEach(function (ty) {
    var kind = animCfg.troopKind[ty], an = mkAnim(ty, kind, 3000, 7000, 5200, 7000), total = geom.durationOf(kind), t;
    // 开始前 / t=0 / 结束后与静态完全相同
    assert.deepStrictEqual(geom.bodyState(an, -5), zero, ty + ' 开始前应静止');
    assert.deepStrictEqual(geom.bodyState(an, 0), zero, ty + ' t=0 应静止');
    assert.deepStrictEqual(geom.bodyState(an, total), zero, ty + ' 结束时必须回到静态位置');
    assert.deepStrictEqual(geom.bodyState(an, total + 8), zero, ty + ' 结束后仍有残留动作');
    for (t = -10; t <= total + 10; t += 4) {
      assertInside(an, t);
      assert.deepStrictEqual(geom.bodyState(an, t), geom.bodyState(an, t), ty + ' bodyState 不稳定');
    }
  });
  // 刀：原版复刻——撇绕上端旋转拉长甩出，横折钩微倾，整字只做小幅前探
  var dao = mkAnim('dao', 'morphSlash', 3000, 7000, 5200, 7000), b = geom.bodyState(dao, 260);
  assert.ok(Math.abs(b.pieRot) > 2.3, '刀撇旋转角应明显：' + b.pieRot);
  assert.ok(b.pieLen > 0.5 && b.pieLen <= 1.8, '刀撇应按源格硬约束拉成长尾：' + b.pieLen);
  assert.ok(Math.abs(b.mainTilt) > 0.1, '刀横折钩应微倾：' + b.mainTilt);
  assert.ok(b.dx > 30 && b.dx <= 50 && b.rot === 0 && b.curveX === 0, '刀整字只小幅前探：' + JSON.stringify(b));
  // 弓：拉弯后拉→撒放前弹方向反转
  var gong = mkAnim('gong', 'bowWarp', 3000, 7000, 5200, 7000), gp = geom.bodyState(gong, 210), gr = geom.bodyState(gong, 250);
  assert.ok(gp.dx < -50 && Math.abs(gp.rot) >= 0.10 && Math.abs(gp.curveX) > 50 && gp.scaleY > 1.04, '弓拉满应后拉+拉弯+拉长（后移受源格硬约束夹紧）：' + JSON.stringify(gp));
  assert.ok(gr.dx > 20 && gr.dx > gp.dx, '弓撒放应向前回弹：' + JSON.stringify(gr));
  // 枪：后坐蓄势后仰→仓前冲右倾前探
  var qiang = mkAnim('qiang', 'muArrow', 3000, 7000, 5200, 7000), qb = geom.bodyState(qiang, 200), qf = geom.bodyState(qiang, 320), qmin = 1e9, t2;
  assert.ok(qb.dx < -80 && qb.rot < -0.15, '枪后坐蓄势应后仰后移：' + JSON.stringify(qb));
  assert.ok(qf.dx > 100 && qf.rot > 0.20, '枪仓前冲应前倾前探：' + JSON.stringify(qf));
  for (t2 = 200; t2 <= 320; t2 += 4) qmin = Math.min(qmin, geom.bodyState(qiang, t2).dx);
  assert.ok(qmin < -20, '枪前冲前应回震后退：' + qmin);
  // 锤：摇锤期后仰晃动，抛出期前倾前冲
  var chui = mkAnim('chui', 'hammer', 3000, 7000, 5200, 7000), cw = geom.bodyState(chui, 170), ct = geom.bodyState(chui, 560);
  assert.ok(Math.abs(cw.rot) > 0.10 && Math.abs(cw.dx) > 40, '锤摇锤期应后仰：' + JSON.stringify(cw));
  assert.ok(ct.dx > 80 && ct.rot > 0.15, '锤抛出期应前倾前冲：' + JSON.stringify(ct));
  // 矛：长蓄力后弯后仰，猛前倾抛出（位移受源格硬约束夹紧）
  var mao = mkAnim('mao', 'thrust', 3000, 7000, 5200, 7000), mc = geom.bodyState(mao, 440), mp = geom.bodyState(mao, 610);
  assert.ok(mc.dx < -40 && mc.rot < -0.30 && Math.abs(mc.curveX) > 50, '矛蓄力应后弯后仰：' + JSON.stringify(mc));
  assert.ok(mp.dx > 40 && mp.rot > 0.30, '矛抛出应前倾送力：' + JSON.stringify(mp));
  // 骑：字身上抬→落地→冲锋颠簸→回位，首尾静止
  var qi = mkAnim('qi', 'attachedLine', 3000, 7000, 5200, 6400);
  assert.deepStrictEqual(geom.bodyState(qi, 0), zero, '骑 t=0 应静止');
  assert.deepStrictEqual(geom.bodyState(qi, geom.durationOf('attachedLine')), zero, '骑结束应回静止');
  assert.ok(geom.bodyState(qi, 150).rideLift > 0, '骑蓄势应马旁上抬');
  assert.ok(geom.bodyState(qi, 260).rideLand > 0, '骑落地应有下压');
  assert.strictEqual(geom.bodyState(qi, 450).ride, 1, '骑冲锋期应在马背颠簸');
  // 武将卡（seed）不动：卡片和名字固定，只有右缘金枪动作
  var hero = { kind: 'seed', rig: 'hero', cls: 'qiang', x1: 1000, y1: 5450, x2: 5200, y2: 6400, gold: true, big: false, skill: false };
  for (t2 = 0; t2 <= geom.durationOf('seed'); t2 += 5) assert.deepStrictEqual(geom.bodyState(hero, t2), zero, '武将卡应保持不动 t=' + t2);
  // 目标在左侧时倾斜/前冲方向反转
  var left = mkAnim('dao', 'morphSlash', 5000, 7000, 2800, 7000), lb = geom.bodyState(left, 260);
  assert.ok(lb.dx < 0 && lb.pieRot < 0 && lb.mainTilt > 0, '目标在左侧时动作方向应反转：' + JSON.stringify(lb));
});

test('WD-98 矛距离伤害规则未改：越远伤害越高、纯整数确定性、上限 4 格', function () {
  var m = cfg.units.maoRangeMul;
  assert.strictEqual(m(3000, 7000, 3000, 7000), 1000, '同格不加成');
  assert.strictEqual(m(3000, 7000, 4000, 7000), 1000, '1 格为基准（不加成）');
  assert.strictEqual(m(3000, 7000, 5000, 7000), 1500, '2 格 +50%');
  assert.strictEqual(m(3000, 7000, 6000, 7000), 2000, '3 格 +100%');
  assert.strictEqual(m(3000, 7000, 9000, 7000), 2500, '6 格按上限 4 格 +150%');
  assert.strictEqual(m(3000, 7000, 3250, 7150), 1000, '曼哈顿距离不足 1 格不加成');
  assert.strictEqual(m(3000, 7000, 5000, 7000), m(3000, 7000, 5000, 7000));
});

test('seed（武将神兵）：右缘贴边竖直长出→停顿→左倾 20~35°→离卡→命中淡出/技能插地', function () {
  var tl = geom.timelineOf('seed'), b = animCfg.bounds;
  assert.deepStrictEqual(tl, { growEnd: 200, holdEnd: 260, tiltEnd: 340, flyEnd: 540, hitAt: 540, total: 740 });
  assert.ok(animCfg.seed.anchorX >= 0.99 && animCfg.seed.anchorY >= 0.35, '神兵锚点应在卡片右缘');
  var tilt = animCfg.seed.tiltDeg * Math.PI / 180;
  assert.ok(tilt >= 20 * Math.PI / 180 && tilt <= 35 * Math.PI / 180, '左倾角应在 20~35°');
  var an = { kind: 'seed', rig: 'hero', cls: 'qiang', x1: 1000, y1: 5450, x2: 5200, y2: 6400, gold: true, big: false, skill: false };
  var s0 = geom.evalShot(an, 100), s1 = geom.evalShot(an, 200), sh = geom.evalShot(an, 230), st = geom.evalShot(an, 339.999);
  assert.strictEqual(s0.phase, 'grow');
  assert.ok(close(s0.ang, -Math.PI / 2, 1e-9), '长出阶段朝上（贴右缘竖直）');
  assert.ok(s0.len > animCfg.seed.growFrom && s0.len < s1.len, '由短变长');
  assert.ok(s1.len <= b.heroMax, '非 big 武将神兵 ≤1.00 格');
  assert.strictEqual(sh.phase, 'hold');
  assert.ok(close(sh.ang, -Math.PI / 2, 1e-9), '停顿阶段仍竖直');
  assert.strictEqual(st.phase, 'tilt');
  assert.ok(close(st.ang, -Math.PI / 2 - tilt, 1e-4), '左倾到设定角度（更偏左上）');
  assert.ok(st.ang < -Math.PI / 2, '向左上倾');
  var sf = geom.evalShot(an, 430);
  assert.strictEqual(sf.phase, 'fly');
  assert.ok(Math.abs(sf.ang) < Math.PI / 2, '飞行阶段已转向目标');
  var hit = geom.evalShot(an, tl.hitAt + 50);
  assert.strictEqual(hit.phase, 'hit');
  assert.strictEqual(hit.ang, Math.atan2(an.y2 - an.y1, an.x2 - an.x1));
  var tipX = hit.x + Math.cos(hit.ang) * hit.len * 0.99, tipY = hit.y + Math.sin(hit.ang) * hit.len * 0.99;
  assert.ok(tipX <= an.x2 + 1e-6 && tipY <= an.y2 + 1e-6, '金枪尖端不越过目标中心：' + tipX + ',' + tipY);
  assert.ok(hit.alpha < 1);
  // 技能：命中期枪尖转朝下插地，尖端仍在目标中心
  var sk = { kind: 'seed', rig: 'hero', cls: 'qiang', x1: 1000, y1: 2450, x2: 3000, y2: 3000, gold: true, big: false, skill: true };
  var skh = geom.evalShot(sk, tl.hitAt + 160);
  assert.strictEqual(skh.phase, 'hit');
  assert.ok(close(skh.ang, Math.PI / 2, 0.05), '技能插地时枪尖应朝下：' + skh.ang);
  var sktipX = skh.x + Math.cos(skh.ang) * skh.len * 0.99, sktipY = skh.y + Math.sin(skh.ang) * skh.len * 0.99;
  assert.ok(close(sktipX, sk.x2, 1e-5) && close(sktipY, sk.y2, 1e-5), '插地尖端应在目标格心');
  // big（技能重击）≤1.10 格
  var big = { kind: 'seed', rig: 'hero', cls: 'qiang', x1: 1000, y1: 2450, x2: 3000, y2: 3000, gold: true, big: true, skill: true };
  var bg = geom.evalShot(big, 200);
  assert.ok(bg.len > s1.len && bg.len <= b.heroMax * b.bigScale + 1e-6, 'big 放大上限 1.10 格：' + bg.len);
  // 全过程长度不超上限
  var t;
  for (t = 0; t <= tl.total; t += 5) assert.ok(geom.evalShot(an, t).len <= b.heroMax, '非 big 全过程 ≤1.00 格');
  for (t = 0; t <= tl.total; t += 5) assert.ok(geom.evalShot(big, t).len <= b.heroMax * b.bigScale + 1e-6, 'big 全过程 ≤1.10 格');
});

test('2026-12-24 赵云 rapidThrust：朝目标频繁 4 连刺、每刺伸到 2.02 格、命中时刻与配置一致', function () {
  var ha = animCfg.heroAtk.zhaoyun, an = mkHeroAnim('zhaoyun'), tl = geom.timelineOf('ha_zhaoyun');
  assert.strictEqual(ha.motion, 'rapidThrust');
  assert.deepStrictEqual(tl.stabs, [75, 225, 375, 525]);
  assert.strictEqual(tl.total, 660);
  assert.strictEqual(tl.hitAt, 525);
  assert.ok(close(geom.maxLenOf('ha_zhaoyun', an), 2020), '赵云普攻最大伸 2.02 格（射程=枪兵）');
  // 4 个命中时刻都在伸出最远处，且两刺之间回收变短
  tl.stabs.forEach(function (ms) {
    var s = geom.evalShot(an, ms);
    assert.strictEqual(s.phase, 'thrust');
    assert.ok(s.len >= 1980, '刺出时长度应接近最大值：' + s.len);
  });
  var mid = geom.evalShot(an, 170);
  assert.ok(mid.len < 1400, '两刺之间应回收变短：' + mid.len);
  var s0 = geom.evalShot(an, 0);
  assert.ok(s0.show && Math.cos(s0.ang) > 0, '朝目标方向（此处目标在右侧）');
  // 索敌在左侧时枪尖应朝左（预览纠错：不能总是朝右）
  var left = mkHeroAnim('zhaoyun'); left.cx = 5000; left.cy = 5500; left.x1 = 5000; left.y1 = 5500; left.x2 = 3000; left.y2 = 5500;
  var sl = geom.evalShot(left, 75);
  assert.ok(Math.cos(sl.ang) < -0.99, '目标在左时枪尖应朝左');
  assert.ok(sl.x < 5000, '握把在卡左侧');
});
test('2026-12-24 赵云专武枪出如龙：时间线 920ms / 600ms 命中，分镜可评估', function () {
  var tl = geom.timelineOf('qiangchurulong');
  assert.strictEqual(tl.total, 920);
  assert.strictEqual(tl.hitAt, 600);
  var an = mkAnim('zhaoyun', 'qiangchurulong', 1000, 2500, 3500, 4500, { hero: true, gold: true, skill: true, pts: [[3500, 5500]] });
  var s = geom.evalShot(an, 300);
  assert.ok(s.show && s.phase === 'cast', '600ms 前为形态变化/出招阶段');
  var s2 = geom.evalShot(an, 650);
  assert.ok(s2.phase === 'burst', '600ms 后为命中/余焰阶段');
});
test('2026-12-25 马超 spinBeam：绕卡金环 0-480ms → 卡缘金焰贯穿束 480-670ms → 收势（命中 480ms，朝目标）', function () {
  var ha = animCfg.heroAtk.machao, an = mkHeroAnim('machao'), tl = geom.timelineOf('ha_machao');
  assert.strictEqual(ha.motion, 'spinBeam');
  assert.strictEqual(tl.total, 900);
  assert.strictEqual(tl.hitAt, 480, '用户确认设计图：命中提前到 480ms');
  assert.ok(close(geom.maxLenOf('ha_machao', an), 2020), '普攻范围按枪兵 2000 + 半格 REACH = 2.02 格');
  var sSpin = geom.evalShot(an, 240), sHit = geom.evalShot(an, tl.hitAt), sBeam = geom.evalShot(an, 600), sBack = geom.evalShot(an, 780);
  assert.strictEqual(sSpin.phase, 'spin');
  assert.ok(close(sSpin.x, an.cx) && close(sSpin.y, an.cy), '旋转中心应在卡片中心（绕卡旋转）');
  assert.ok(close(sSpin.clock, 240) && close(sSpin.spinReach, 1720), '画法时钟 + 卡缘外 1.72 格（480ms 命中口径）');
  assert.strictEqual(sHit.phase, 'beam');
  assert.ok(close(sHit.len, 2020), '命中帧几何口径仍为 2.02 格');
  assert.ok(Math.cos(sHit.ang) > 0.5, '目标在右时命中帧应朝右');
  assert.strictEqual(sBeam.phase, 'beam');
  assert.strictEqual(sBack.phase, 'return');
  assert.strictEqual(geom.evalShot(an, 900).phase, 'done');
  // 历史错误 E02：目标在左侧时不能仍然朝右，必须朝左出手
  var left = mkHeroAnim('machao'); left.x2 = -2500; left.y2 = 4500;
  var sl = geom.evalShot(left, tl.hitAt);
  assert.ok(Math.cos(sl.ang) < -0.5, '目标在左时命中帧光束应朝左：' + sl.ang);
  assert.ok(close(sl.x, left.cx) && close(sl.y, left.cy), '光束起点取卡心 + 方向，由绘制层在卡缘起画');
});
test('2026-12-25 马超漫天长矛分镜：统一斜向平行斜插、420ms 命中格心、420-535ms 钉入地下、之后只留地波', function () {
  var tl = geom.timelineOf('skySpears');
  assert.strictEqual(tl.total, 900);
  assert.strictEqual(tl.hitAt, 420);
  var an = mkAnim('hero', 'skySpears', 1000, 5500, 3500, 4500, { hero: true, gold: true, skill: true, big: true, seg: 0,
    spAng: geom.SKY_SPEAR_ANG, spDelay: 0, spBack: 2550, spLen: 1080, spMain: true, spTier: 2 });
  var s0 = geom.evalShot(an, 0), sm = geom.evalShot(an, 200), sh = geom.evalShot(an, tl.hitAt), sk = geom.evalShot(an, tl.hitAt + 1);
  assert.ok(Math.cos(s0.ang) < 0 && Math.sin(s0.ang) > 0, '枪身方向朝左下（设计图统一斜向 SKY_SPEAR_ANG）');
  assert.ok(close(s0.ang, geom.SKY_SPEAR_ANG), '所有金枪同一斜向');
  // 枪尖从落点左下方沿枪身方向收束到敌军格心（逐帧同设计图）
  assert.ok(s0.x < sm.x && sm.x < an.x2 && s0.y > sm.y && sm.y > an.y2, '下落过程中枪尖单调收束向目标格心');
  assert.ok(close(sh.x, an.x2) && close(sh.y, an.y2), '命中帧枪尖落在敌军格心');
  assert.ok(close(sh.len, 1080), '大金枪长 1.08 格（毫格 1080）');
  assert.strictEqual(sh.phase, 'impact');
  assert.strictEqual(sk.phase, 'impact');
  assert.ok(sk.len < sh.len && sk.x < sh.x, '命中后沿弹道往土里钻、露在外面的枪杆变短');
  var sf = geom.evalShot(an, 600);
  assert.strictEqual(sf.phase, 'fade'); assert.ok(close(sf.len, 0), '535ms 后枪已入土消失（只留地波+星星）');
  // 延迟起手：delay 未到时不画枪
  var dl = mkAnim('hero', 'skySpears', 1000, 5500, 3500, 4500, { hero: true, gold: true, skill: true, big: false, seg: 6,
    spAng: geom.SKY_SPEAR_ANG, spDelay: 36, spBack: 2770, spLen: 740, spMain: false, spTier: 0 });
  assert.ok(close(geom.evalShot(dl, 20).len, 0), '未到起手延迟时该支不画');
  assert.ok(close(geom.evalShot(dl, 60).len, 740), '起手后按自身枪长下落');
});
test('2026-12-25 马超漫天长矛布阵：主矛 1 支/敌军锁格心，伴飞枪按 0.29 格垂直间距避让（设计图同式）', function () {
  var pts = [[3500, 5500], [2500, 5500], [1500, 5500], [1500, 6500], [1500, 7500], [1500, 8500]];
  var list = geom.skySpearLayout(pts, 22, 3);
  assert.strictEqual(list.length, 22, 'Lv5 攻速 22 支（6 主矛 + 16 伴飞枪）');
  var i, j, nBig = 0, nMain = 0, nTier1 = 0, nTier0 = 0;
  for (i = 0; i < 6; i++) {
    assert.ok(list[i].main && close(list[i].x, pts[i][0]) && close(list[i].y, pts[i][1]), '前 6 支主矛精确钉在敌军格心');
  }
  for (i = 0; i < list.length; i++) {
    assert.ok(close(list[i].ang, geom.SKY_SPEAR_ANG), '所有金枪同一斜向');
    if (list[i].big) nBig++;
    if (list[i].main) nMain++; else nTier0++;
    if (list[i].tier === 1) nTier1++;
    assert.strictEqual(list[i].backDist, 2550 + (i % 4) * 220);
    assert.strictEqual(list[i].len, list[i].big ? 1080 : (list[i].tier === 1 ? 920 : 740));
    if (list[i].main) assert.strictEqual(list[i].delay, list[i].big ? 0 : 14);
    else assert.strictEqual(list[i].delay, (i % 6) * 12);
  }
  assert.strictEqual(nMain, 6); assert.strictEqual(nBig, 3); assert.strictEqual(nTier1, 3); assert.strictEqual(nTier0, 16);
  // 伴飞枪经 290 毫格垂直投影避让：多数能与全部先序金枪错开 0.29 格以上；
  // 极密集处（敌军格心沿斜向本身就间隔 <0.6 格，如 r5c1/r7c1 一带）找不到空位时保留上次位置——与用户确认的设计图逐帧一致，不擅自改布阵。
  var nx = -Math.sin(geom.SKY_SPEAR_ANG), ny = Math.cos(geom.SKY_SPEAR_ANG);
  function pj(p) { return p.x * nx + p.y * ny; }
  var clean = 0;
  for (i = 6; i < list.length; i++) {
    var okAll = true;
    for (j = 0; j < i; j++) if (Math.abs(pj(list[i]) - pj(list[j])) < 290) { okAll = false; break; }
    if (okAll) clean++;
  }
  assert.ok(clean >= 7, '至少 7 支伴飞枪与全部先序金枪垂直错开 ≥0.29 格，实际 ' + clean);
  // 确定性：同输入同输出
  assert.deepStrictEqual(geom.skySpearLayout(pts, 22, 3), list);
  // 数量随攻速：8 支 = 6 主矛（前 3 大）+ 2 伴飞；敌军多于 count 时也保证每名敌军 1 支主矛（表现层覆盖全目标）
  var l8 = geom.skySpearLayout(pts, 8, 3);
  assert.strictEqual(l8.length, 8);
  assert.strictEqual(l8.filter(function (p) { return p.main; }).length, 6);
  assert.strictEqual(l8.filter(function (p) { return p.big; }).length, 3);
});
test('原版 12 将分镜：6 种新时间线有效、源格硬约束与首尾静止', function () {
  var kinds = ['qiji', 'roar', 'leapslash', 'rocket', 'holy', 'swordrain'];
  kinds.forEach(function (kind) {
    var tl = geom.timelineOf(kind);
    assert.ok(tl && tl.total > 0 && tl.hitAt > 0 && tl.hitAt < tl.total, kind + ' 时间线不合法');
    var an = mkAnim('zhaoyun', kind, 1000, 2500, 3500, 4500, { hero: true, gold: true, skill: true });
    var s0 = geom.bodyState(an, 0), s1 = geom.bodyState(an, tl.total);
    [s0, s1].forEach(function (s) {
      assert.ok(close(s.dx, 0) && close(s.dy, 0) && close(s.rot, 0) && close(s.scaleX, 1) && close(s.scaleY, 1) && close(s.curveX, 0), kind + ' 首尾必须静止');
    });
    var t, s, c;
    for (t = 0; t <= tl.total; t += 5) {
      s = geom.bodyState(an, t);
      c = geom.sourceCell(an);
      assert.ok(c.x + s.dx >= c.x - 500 - 0.01 && c.x + s.dx <= c.x + 500 + 0.01 &&
        c.y + s.dy >= c.y - 500 - 0.01 && c.y + s.dy <= c.y + 500 + 0.01, kind + ' 字身越出源格 t=' + t);
      if (t < tl.total) assert.ok(geom.evalShot(an, t).show, kind + ' 全过程应可见 t=' + t);
    }
  });
});

test('原版 12 将分镜：大喝震圈不越 0.8 格、圣剑/火箭/箭雨落点锁定目标', function () {
  var roar = mkAnim('zhangfei', 'roar', 1000, 2500, 3500, 4500, { hero: true, gold: true, skill: true });
  var tl = geom.timelineOf('roar'), t, s;
  for (t = 0; t <= tl.total; t += 10) {
    s = geom.evalShot(roar, t);
    assert.ok(s.r <= 800 + 1e-6, '大喝震圈半径 ≤0.8 格，实际 ' + s.r);
  }
  ['holy', 'rocket', 'swordrain'].forEach(function (kind) {
    var an = mkAnim('zhaoyun', kind, 1000, 2500, 3500, 4500, { hero: true, gold: true, skill: true });
    var tl2 = geom.timelineOf(kind);
    var sh = geom.evalShot(an, tl2.hitAt);
    assert.ok(close(sh.x, 3500, 1e-6) && close(sh.y, 4500, 1e-6), kind + ' 落点应锁定目标格心');
    assert.ok(sh.p >= 0.999 && sh.alpha <= 1 && sh.alpha > 0, kind + ' 命中时刻状态不对');
  });
});

// ---- 2026-12-23 v0.6.21 新设计 16 将逐将普攻分镜（kind = ha_<id>） ----
function mkHeroAnim(id, extra) {
  var ha = animCfg.heroAtk[id];
  return mkAnim('hero', 'ha_' + id, 500, 5500, 4500, 7000, {
    heroId: id, shape: ha.shape, cls: 'hero', gold: true, hero: true,
    x1: 1000, y1: 5450, cx: 500, cy: 5500
  });
}

test('逐将普攻配置：20 将与 HERO_ORDER 一一对应、动作合法，外形缺口可由装备 look 覆盖', function () {
  var ids = cfg.units.HERO_ORDER, shapes = {}, motions = ['leapSlash', 'swordQi', 'spinSweep', 'zhanbaThrust', 'rapidThrust', 'spinBeam', 'coilThrust', 'spearPierce', 'bow',
    'v3Reach', 'extendSweep', 'hookThrust', 'bladeSlash', 'spearThrust', 'spearThrow', 'zySlash'];
  assert.strictEqual(ids.length, 20);
  // 2026-12-29 D1：张翼正式回归基础 12 与 HERO_ORDER，逐将普攻配置与 20 将一一对应
  assert.strictEqual(Object.keys(animCfg.heroAtk).length, 20);
  assert.ok(ids.indexOf('zhangyi') >= 0, '张翼在现版 20 将名单');
  assert.ok(animCfg.heroAtk.zhangyi && animCfg.heroAtk.zhangyi.cls === 'jian', '张翼逐将普攻配置存在且剑系');
  ids.forEach(function (id) {
    var ha = animCfg.heroAtk[id], tl = geom.timelineOf('ha_' + id);
    assert.ok(ha, id + ' 缺逐将普攻配置');
    assert.ok(ha.shape && animCfg.heroAtk[id].shape === ha.shape, id + ' 缺默认轮廓兜底');
    // 2026-12-23 v0.6.22：外观由实际装备的 WEAPONS[weapon].look 决定，多个同系兵器的
    // 默认兜底 shape 可以相同（如吕蒙/黄盖都用剑系 jian），不再要求 18 个 shape 互不相同。
    shapes[ha.shape] = (shapes[ha.shape] || 0) + 1;
    assert.ok(motions.indexOf(ha.motion) >= 0, id + ' 动作族未知：' + ha.motion);
    assert.ok(tl && tl.total > 0 && tl.hitAt > 0 && tl.hitAt < tl.total, id + ' 时间线不合法');
    assert.ok(ha.total === tl.total && ha.hitAt === tl.hitAt, id + ' 时间线应与配置一致');
  });
  assert.ok(Object.keys(shapes).length > 0);
  assert.strictEqual(geom.heroAtkOf('ha_unknown'), null);
  assert.strictEqual(geom.timelineOf('ha_unknown'), null);
  assert.strictEqual(geom.heroAtkOf('seed'), null);
  // 弓系箭长 ≤0.56 格，其余兵器 ≤1.00 格（big 1.10 格）
  // 2026-12-24 用户确认的专项：关羽绕卡刀扫 1.48 格；张飞丈八蛇矛直刺会伸到目标（封顶 3.2 格）
  ids.forEach(function (id) {
    var mot = animCfg.heroAtk[id].motion, expMax;
    if (mot === 'bow') expMax = 560;
    else if (mot === 'zhanbaThrust') expMax = 3200;
    else if (mot === 'rapidThrust') expMax = 2020;   // 赵云：同枪兵 2 格射程 + 半格 REACH，2020 毫格
    else if (mot === 'spinBeam') expMax = 2020;      // 马超：同枪兵射程口径，巨型贯穿光束最长 2.02 格
    else if (mot === 'spinSweep' && id === 'guanyu') expMax = 1480;
    // 2026-12-26 v3「出手必达」：13 将近战兵器本体上限按类别（戟 2.7 格、剑/锤/刀 1.9 格、枪 1.7 格）
    else if (mot === 'v3Reach') expMax = animCfg.bounds.v3Body[animCfg.heroAtk[id].cls];
    else expMax = animCfg.bounds.heroMax;
    var an = mkHeroAnim(id), maxLen = geom.maxLenOf('ha_' + id, an);
    if (mot === 'bow') {
      assert.ok(maxLen <= 560 + 1e-6 && maxLen > 400, id + ' 弓箭长超限：' + maxLen);
    } else {
      assert.ok(close(maxLen, expMax), id + ' 兵器长应为 ' + expMax / 1000 + ' 格：' + maxLen);
    }
    var bigAn = mkHeroAnim(id); bigAn.big = true;
    var bigLen = geom.maxLenOf('ha_' + id, bigAn);
    var bigCap = (mot === 'zhanbaThrust' || mot === 'rapidThrust' || mot === 'spinBeam' || (mot === 'spinSweep' && id === 'guanyu') || mot === 'v3Reach') ? expMax : (mot === 'bow' ? 560 : animCfg.bounds.heroMax * animCfg.bounds.bigScale);
    assert.ok(bigLen <= bigCap + 1e-6, id + ' big 长度超限：' + bigLen);
  });
});

test('zySlash 对照原版张翼动作：剑始终在卡片左侧、剑柄靠左缘、剑身向左外方舞，不穿/不指回自己字卡', function () {
  ['liubei'].forEach(function (id) {
    [[3500, 4500], [-2500, 4500], [500, 2500], [500, 8500]].forEach(function (tgt) {
      var an = mkHeroAnim(id);
      an.x2 = tgt[0]; an.y2 = tgt[1];
      var tl = geom.timelineOf('ha_' + id);
      [80, 160, 260, tl.hitAt, tl.hitAt + 60].forEach(function (t) {
        var s = geom.evalShot(an, t);
        // 剑柄：贴在卡片左缘（cx-1000 外侧边界，略内缩握在手里）；不论目标在哪个方向都不改到右侧/上侧
        assert.ok(s.x >= an.cx - 1100 && s.x <= an.cx - 840, id + ' 剑柄应贴在卡片左侧边缘 t=' + t + ' x=' + s.x);
        // 剑身方向：始终朝左外方（cos < 0），绝不指向右侧的自己字卡
        assert.ok(Math.cos(s.ang) <= -0.3, id + ' 剑身应始终朝左外方，不指向自己字卡 t=' + t + ' ang=' + s.ang);
        // 剑尖确实从左缘向外伸出（远离卡片中心），而不是扎进卡面
        assert.ok(s.x + Math.cos(s.ang) * s.len * 0.8 < an.cx - 1000, id + ' 剑尖应离开卡片向左外方伸出 t=' + t);
      });
    });
  });
});

test('弓系普攻（马忠/黄祖）：弦心与箭起点在卡左缘持弓手位，不再从两字牌正中出箭', function () {
  ['mazhong', 'huangzu'].forEach(function (id) {
    var an = mkHeroAnim(id);
    an.ext = 2; an.dir = 0; an.cx = 4000; an.cy = 5500; an.x1 = 4500; an.y1 = 5450; an.x2 = -2500; an.y2 = 4500;
    var hand = geom.heroHandOf(an);
    assert.strictEqual(hand.x, 4000 - 1000 + 220, id + ' 横放两字牌持弓手位应在卡左缘往里 0.22 格');
    assert.strictEqual(hand.y, 5580, id + ' 持弓手位应与待机武器同高（牌心下方 0.08 格）');
    assert.notStrictEqual(hand.x, an.cx, id + ' 不应再用两字牌正中出箭');
    var fl = geom.evalShot(an, 320);
    assert.strictEqual(fl.phase, 'fly');
    var expAng = Math.atan2(an.y2 - hand.y, an.x2 - hand.x);
    assert.ok(close(fl.ang, expAng, 1e-6), id + ' 飞箭方向应从持弓手位瞄向目标');
    assert.ok(close(fl.x, hand.x + Math.cos(expAng) * 150, 1e-6), id + ' 箭尾应从持弓手位起飞');
    assert.ok(close(fl.y, hand.y + Math.sin(expAng) * 150, 1e-6), id + ' 箭尾应从持弓手位起飞');
  });
  var v = geom.heroHandOf({ cx: 4000, cy: 5500, ext: 2, dir: 1 });
  assert.strictEqual(v.x, 3720, '竖放牌手位 x = 牌心左 0.28 格');
  assert.strictEqual(v.y, 5660, '竖放牌手位 y = 牌心下 0.08×ext 格');
});

test('逻辑命中时序表 hitMs 与 stroke-geom 时间线逐项一致（规则/画面同帧）', function () {
  ['morphSlash', 'bowWarp', 'muArrow', 'attachedLine', 'hammer', 'thrust', 'seed'].forEach(function (k) {
    var tl = geom.timelineOf(k), hm = animCfg.hitMs[k];
    assert.ok(hm, k + ' 缺少 hitMs');
    assert.strictEqual(hm.hitAt, tl.hitAt, k + ' hitAt 应一致');
    assert.strictEqual(hm.total, tl.total, k + ' total 应一致');
  });
});
test('逐将普攻几何：19 将首尾静止、字身不越源格、飞笔不越长度上限、同输入同输出', function () {
  cfg.units.HERO_ORDER.forEach(function (id) {
    var ha = animCfg.heroAtk[id], an = mkHeroAnim(id), tl = geom.timelineOf('ha_' + id), cell = geom.sourceCell(an);
    assert.ok(close(cell.x, 500) && close(cell.y, 5500), id + ' 源格中心错误');
    var rest = geom.bodyState(an, 0), endS = geom.bodyState(an, tl.total);
    [rest, endS].forEach(function (s) {
      assert.ok(close(s.dx, 0) && close(s.dy, 0) && close(s.rot, 0) && close(s.scaleX, 1) && close(s.scaleY, 1) && close(s.curveX, 0),
        id + ' 首尾字身必须静止');
    });
    assert.strictEqual(geom.evalShot(an, -1).show, false, id + ' t<0 不应显示');
    assert.strictEqual(geom.evalShot(an, tl.total).show, false, id + ' 结束后不应显示');
    var moved = false, t, s, bs, s2, bs2, maxLen = geom.maxLenOf('ha_' + id, an);
    for (t = 0; t <= tl.total; t += 10) {
      s = geom.evalShot(an, t);
      bs = geom.bodyState(an, t);
      [s.x, s.y, s.ang, s.len, s.alpha, s.r].forEach(function (v) { assert.ok(typeof v === 'number' && isFinite(v), id + ' 出现非数值 t=' + t); });
      assert.ok(s.alpha >= 0 && s.alpha <= 1.0001, id + ' 透明度越界 t=' + t);
      assert.ok(s.len <= maxLen + 1e-6, id + ' 飞笔长度越界 t=' + t + ' len=' + s.len);
      assert.ok(bs.dx >= -100 && bs.dx <= 100 && bs.dy >= -100 && bs.dy <= 100, id + ' 字身位移过大 t=' + t);
      // 2026-12-24 张飞普攻：字身“跃起放大→落地缩小→刺出回弹”，放宽到 1.30 倍（其余武将仍守 1.06）
      var scMax = ha.motion === 'zhanbaThrust' ? 1.30 : 1.06;
      assert.ok(Math.abs(bs.rot) <= 0.1 && bs.scaleX <= scMax && bs.scaleY <= scMax, id + ' 字身旋转/缩放过大 t=' + t);
      if (bs.dx || bs.dy || bs.rot || Math.abs(bs.scaleX - 1) > 1e-9 || Math.abs(bs.scaleY - 1) > 1e-9 || bs.curveX) moved = true;
      // 字身（0.62 格字框 + 旋转/位移）不越出源格 ±500 毫格
      var half = BOX / 2, ext = half * Math.max(bs.scaleX, bs.scaleY) + Math.abs(bs.dx) + half * Math.abs(bs.rot) + Math.abs(bs.curveX);
      assert.ok(ext <= 500 + 1e-6, id + ' 字身越出源格 t=' + t + ' ext=' + ext);
      assert.ok(Math.abs(bs.dy) + half <= 500 + 1e-6, id + ' 字身纵向越出源格 t=' + t);
    }
    assert.ok(moved, id + ' 普攻字身完全没有动作反馈');
    // 纯函数确定性：连续两次求值完全一致
    s = geom.evalShot(an, Math.round(tl.hitAt * 0.7)); s2 = geom.evalShot(an, Math.round(tl.hitAt * 0.7));
    bs = geom.bodyState(an, Math.round(tl.hitAt * 0.7)); bs2 = geom.bodyState(an, Math.round(tl.hitAt * 0.7));
    assert.strictEqual(JSON.stringify(s), JSON.stringify(s2), id + ' evalShot 不确定');
    assert.strictEqual(JSON.stringify(bs), JSON.stringify(bs2), id + ' bodyState 不确定');
    // 关键阶段：弓系拉弓/撒放隐藏飞箭、释放后飞箭出现；直刺类命中帧到达目标
    if (ha.motion === 'bow') {
      assert.strictEqual(geom.evalShot(an, 150).phase, 'pull');
      assert.strictEqual(geom.evalShot(an, 150).show, false);
      assert.strictEqual(geom.evalShot(an, 300).phase, 'release');
      assert.strictEqual(geom.evalShot(an, 300).show, false);
      assert.strictEqual(geom.evalShot(an, 400).phase, 'fly');
      assert.strictEqual(geom.evalShot(an, 400).show, true);
      assert.strictEqual(geom.evalShot(an, tl.hitAt).phase, 'hit');
    }
    if (ha.motion === 'thrust' || ha.motion === 'spearPierce' || ha.motion === 'hookThrust' || ha.motion === 'coilThrust') {
      assert.strictEqual(geom.evalShot(an, tl.hitAt).phase, 'hold', id + ' 命中帧应顶住');
    }
    if (ha.motion === 'spinSweep') {
      // 2026-12-26 v3：吕布横扫从 150ms 起按远近依次命中（stagger），所以要看命中之后的那一帧
      var swT = ha.stagger ? tl.hitAt + ha.stagger : Math.round(tl.hitAt * 0.7);
      assert.ok(geom.evalShot(an, swT).sweep > 0, id + ' 横扫期应有月牙进度');
    }
    if (ha.motion === 'zhanbaThrust') {
      // 2026-12-24 张飞：命中帧矛尖应刚好够到首个敌人（伸长阶段）
      var zs = geom.evalShot(an, tl.hitAt);
      assert.ok(zs.phase === 'thrust', id + ' 命中帧应在伸长阶段');
      var zGripX = cell.x - 640, zGripY = cell.y + 80;
      var zD = Math.sqrt((an.x2 - zGripX) * (an.x2 - zGripX) + (an.y2 - zGripY) * (an.y2 - zGripY));
      assert.ok(zs.len >= Math.min(zD, maxLen) - 1e-6, id + ' 命中帧矛长应够到目标：' + zs.len + ' / ' + zD);
      assert.strictEqual(geom.evalShot(an, 330).phase, 'hold', id + ' 伸长后应停顿');
      assert.strictEqual(geom.evalShot(an, 560).phase, 'retract', id + ' 停顿后应收矛');
      assert.strictEqual(geom.evalShot(an, 650).phase, 'fade', id + ' 收矛后应淡出');
      // 2026-12-24 用户要求：张飞两个字一起先放大再缩小（跳下来落地震慑）
      var zUp = geom.bodyState(an, 90), zDown = geom.bodyState(an, 150), zHit = geom.bodyState(an, tl.hitAt);
      assert.ok(zUp.scaleX >= 1.2 && zUp.scaleY >= 1.2, id + ' 起跳应放大：' + zUp.scaleX);
      assert.ok(zDown.scaleX < 1 && zDown.scaleY < 1, id + ' 落地应缩小：' + zDown.scaleX);
      assert.ok(zDown.dy > zUp.dy && zUp.dy < 0, id + ' 应先跃起再落下：' + zUp.dy + '→' + zDown.dy);
      assert.ok(zHit.scaleX > 1.05 && zHit.scaleY > 1.05, id + ' 命中应回弹放大：' + zHit.scaleX);
      var zEnd = geom.bodyState(an, tl.total);
      assert.ok(close(zEnd.scaleX, 1) && close(zEnd.scaleY, 1) && close(zEnd.dy, 0) && close(zEnd.dx, 0), id + ' 结束应回正');
    }
    if (ha.motion === 'zySlash') {
      // 2026-12-23 三次修订：同原版张翼一手帧——卡边长剑上举→向下斜劈 + 金色龙形剑气；字卡不跃起
      assert.strictEqual(geom.evalShot(an, 80).phase, 'grow');
      assert.strictEqual(geom.evalShot(an, 160).phase, 'windup');
      assert.strictEqual(geom.evalShot(an, Math.round(tl.hitAt * 0.9)).phase, 'slash');
      assert.strictEqual(geom.evalShot(an, tl.hitAt).phase, 'hit');
      assert.ok(geom.evalShot(an, Math.round(tl.hitAt * 0.8)).slash > 0, id + ' 斜劈期应有剑气进度');
      var zg = geom.evalShot(an, 80);
      assert.ok(zg.x <= an.cx - 850 && zg.x >= an.cx - 1100, id + ' 剑柄应贴在卡片左侧边缘（握在手上）');
      assert.ok(Math.cos(zg.ang) <= -0.4 && Math.sin(zg.ang) < 0, id + ' 剑身应朝左上方外舞，不能指向卡内');
      assert.ok(typeof zg.startAng === 'number' && isFinite(zg.startAng), id + ' 缺少龙形拖尾起始角');
      var zb = geom.bodyState(an, 160);
      assert.ok(Math.abs(zb.dx) <= 20 && Math.abs(zb.dy) <= 20, id + ' 字卡只应轻前倾，不跃起');
    }
    if (ha.motion === 'spearThrow') {
      assert.strictEqual(geom.evalShot(an, 150).phase, 'windup');
      assert.strictEqual(geom.evalShot(an, Math.round(tl.hitAt * 0.8)).phase, 'throw');
      assert.strictEqual(geom.evalShot(an, tl.hitAt).phase, 'hit');
    }
  });
});

// ---- 2026-12-23 v0.6.21 新设计 7 个技能分镜（slowAll 等） ----
test('新设计 7 技能分镜：时间线合法、落点锁定目标、范围/高度按配置、首尾静止', function () {
  var kinds = ['slowAll', 'warlordKill', 'whirlLine', 'skySpears', 'skyScatter', 'executeCombo', 'cavalry'];
  kinds.forEach(function (kind) {
    var tl = geom.timelineOf(kind);
    assert.ok(tl && tl.total > 0 && tl.hitAt > 0 && tl.hitAt < tl.total, kind + ' 时间线不合法');
    var an = mkAnim('zhaoyun', kind, 1000, 2500, 3500, 4500, { hero: true, gold: true, skill: true });
    an.cx = 1000; an.cy = 2500;
    var s0 = geom.bodyState(an, 0), s1 = geom.bodyState(an, tl.total);
    [s0, s1].forEach(function (s) {
      assert.ok(close(s.dx, 0) && close(s.dy, 0) && close(s.rot, 0) && close(s.scaleX, 1) && close(s.scaleY, 1) && close(s.curveX, 0),
        kind + ' 首尾字身必须静止');
    });
    var t, s, c, prev = null;
    for (t = 0; t <= tl.total; t += 5) {
      s = geom.evalShot(an, t);
      assert.ok(s && typeof s.x === 'number' && isFinite(s.x) && isFinite(s.y) && isFinite(s.alpha), kind + ' 数值异常 t=' + t);
      assert.ok(s.alpha >= 0 && s.alpha <= 1.0001, kind + ' 透明度越界 t=' + t);
      if (t < tl.total) {
        assert.ok(s.show, kind + ' 技能期间应可见 t=' + t);
        assert.ok(s.phase !== 'done', kind + ' 未结束就 done');
      }
      prev = s;
    }
    assert.strictEqual(geom.evalShot(an, tl.total).phase, 'done');
    var sh = geom.evalShot(an, tl.hitAt);
    // 命中帧定位（除 slowAll 全场扩散外都应落在目标/最远目标）
    if (kind === 'warlordKill') assert.ok(close(sh.x, 3500) && close(sh.y, 4500) && sh.phase === 'slash', kind + ' 命中帧未到目标');
    if (kind === 'whirlLine') assert.ok(close(sh.x, 3500) && close(sh.y, 4500) && sh.phase === 'impact' && close(sh.r, 420), kind + ' 命中帧未到目标');
    if (kind === 'skySpears') assert.ok(close(sh.x, 3500) && close(sh.y, 4500) && sh.phase === 'impact', kind + ' 落点未锁定目标');
    if (kind === 'skyScatter') assert.ok(close(sh.x, 3500) && close(sh.y, 4500) && sh.phase === 'impact', kind + ' 落点未锁定目标');
    if (kind === 'executeCombo') assert.ok(close(sh.x, 3500) && close(sh.y, 4500) && sh.phase === 'crack', kind + ' 命中帧未到目标');
    if (kind === 'cavalry') assert.ok(close(sh.x, 3500) && close(sh.y, 4500) && sh.phase === 'impact', kind + ' 命中帧未到目标');
    if (kind === 'slowAll') {
      assert.ok(sh.phase === 'fade' && sh.r > 0 && sh.r <= 900 + 1e-6, 'slowAll 命中帧状态/半径不对：' + JSON.stringify(sh));
      var maxR = 0; for (t = 0; t <= tl.total; t += 10) maxR = Math.max(maxR, geom.evalShot(an, t).r);
      assert.ok(maxR <= 900 + 1e-6 && maxR > 800, 'slowAll 扩散半径应接近且不超 0.9 格：' + maxR);
    }
    if (kind === 'skyScatter') {
      var drop = 1200, start = geom.evalShot(an, 0);
      assert.ok(close(start.y, 4500 - drop), kind + ' 起点高度不对：' + start.y);
      assert.ok(start.x < 3500, 'skyScatter 应从源格一侧向目标抛射：' + start.x);
      var mid = geom.evalShot(an, Math.round(tl.hitAt * 0.5));
      assert.ok(mid.phase === 'fall' && mid.y < 4500, kind + ' 下落中途应高于目标');
    }
    if (kind === 'executeCombo') {
      var dash = geom.evalShot(an, Math.round(tl.hitAt * 0.2));
      assert.ok(dash.phase === 'dash' && dash.x < 3500, 'executeCombo 应先突进');
      var sl = geom.evalShot(an, Math.round(tl.hitAt * 0.7));
      assert.ok(sl.phase === 'slash' && sl.slash > 0 && close(sl.x, 3500), 'executeCombo 应有连斩进度');
    }
    if (kind === 'cavalry') {
      var ch = geom.evalShot(an, Math.round(tl.hitAt * 0.5));
      assert.ok(ch.phase === 'charge' && ch.x > 1000 && ch.x < 3500, 'cavalry 应沿直线冲锋');
    }
    // 纯函数确定性
    var h1 = geom.evalShot(an, Math.round(tl.hitAt * 0.6)), h2 = geom.evalShot(an, Math.round(tl.hitAt * 0.6));
    assert.strictEqual(JSON.stringify(h1), JSON.stringify(h2), kind + ' 不确定');
    assert.ok(prev, kind + ' 采样为空');
  });
});

// ---- 2026-12-24 关羽/张飞专项分镜：feiRoar 从卡面发出、thunderSnake 沿路径、warlordKill 命中落点 ----
test('2026-12-24 专项分镜：feiRoar 以卡面为原点、thunderSnake 分阶段、时间线齐全', function () {
  var fr = geom.timelineOf('feiRoar'), ts = geom.timelineOf('thunderSnake');
  ['warlordKill', 'feiRoar', 'thunderSnake'].forEach(function (k) {
    var tl = geom.timelineOf(k);
    assert.ok(tl && tl.total > 0 && tl.hitAt > 0 && tl.hitAt < tl.total, k + ' 时间线不合法');
  });
  var an = mkAnim('zhangfei', 'feiRoar', 1200, 3200, 3500, 4500, { hero: true, gold: true, skill: true });
  an.cx = 1200; an.cy = 3200;
  var s0 = geom.bodyState(an, 0), s1 = geom.bodyState(an, fr.total);
  assert.ok(close(s0.dx, 0) && close(s1.dx, 0) && close(s0.rot, 0) && close(s1.rot, 0), 'feiRoar 首尾字身静止');
  var sh = geom.evalShot(an, fr.hitAt);
  assert.ok(close(sh.x, 1200) && close(sh.y, 3200), 'feiRoar 命中帧原点应在张飞卡面中心');
  assert.strictEqual(sh.phase, 'roar');
  assert.strictEqual(sh.clock, fr.hitAt);
  assert.strictEqual(geom.evalShot(an, fr.hitAt - 1).phase, 'charge');
  assert.ok(geom.evalShot(an, fr.total - 10).show, 'feiRoar 结束前应可见');
  var th = mkAnim('zhangfei', 'thunderSnake', 1200, 3200, 7500, 9500, { hero: true, gold: true, skill: true });
  th.cx = 1200; th.cy = 3200; th.path = [[7500, 9500], [7500, 8500], [500, 8500]]; th.pts = [[7000, 8600]];
  assert.strictEqual(geom.evalShot(th, 300).phase, 'summon');
  assert.strictEqual(geom.evalShot(th, 700).phase, 'sweep');
  assert.strictEqual(geom.evalShot(th, 1600).phase, 'flash');
  assert.ok(geom.evalShot(th, ts.total - 10).show, 'thunderSnake 结束前应可见');
  var q1 = geom.evalShot(th, 900), q2 = geom.evalShot(th, 900);
  assert.strictEqual(JSON.stringify(q1), JSON.stringify(q2), 'thunderSnake 求值不确定');
});

test('2026-12-25 黄忠贯日箭：0-450 蓄力 / 450-620 贯穿 / 620-900 淡出，箭尖硬停射程 3000', function () {
  var tl = geom.timelineOf('guanjian');
  assert.deepStrictEqual(tl, { total: 900, hitAt: 620 });
  var an = mkAnim('huangzhong', 'guanjian', 5000, 5500, 2000, 5500, { hero: true, gold: true, skill: true, big: true });
  an.cx = 5000; an.cy = 5500; an.pts = [[3500, 5500], [2500, 5500]];
  var s0 = geom.bodyState(an, 0), s1 = geom.bodyState(an, tl.total);
  assert.ok(close(s0.dx, 0) && close(s1.dx, 0) && close(s0.rot, 0) && close(s1.rot, 0), '字卡全程静止，不跃起');
  assert.strictEqual(geom.evalShot(an, 100).phase, 'charge');
  assert.strictEqual(geom.evalShot(an, 440).phase, 'charge');
  var fly = geom.evalShot(an, 530);
  assert.strictEqual(fly.phase, 'fly');
  assert.ok(fly.x < 5000 && fly.x > 2000, '巨箭从卡左缘向射程末端伸出');
  var hit = geom.evalShot(an, tl.hitAt);
  assert.strictEqual(hit.phase, 'impact');
  assert.ok(close(hit.x, 2000) && close(hit.y, 5500), '箭尖硬停在射程 3000 末端');
  assert.ok(geom.evalShot(an, tl.total - 10).show, '结束前应可见');
  assert.strictEqual(geom.evalShot(an, tl.total).phase, 'done');
  assert.strictEqual(JSON.stringify(geom.evalShot(an, 530)), JSON.stringify(geom.evalShot(an, 530)), '确定性');
});

test('2026-12-26 v3 出手必达（v3Reach）：11 位近战武将兵器从牌左下角出手，命中帧尖端停在敌人字前、本体不超兵器上限、左右两侧都够得到', function () {
  var melee = ['lvbu', 'dianwei', 'zhangliao', 'lvmeng', 'lidian', 'huanggai', 'zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu'];
  function cardAnim(id, x2, y2) {
    var ha = animCfg.heroAtk[id];
    // 2 格宽牌横放在第 6 行第 4 列：左格 (3000,5000)–(4000,6000)，右格 (4000,5000)–(5000,6000)，牌心 (4000,5500)
    var an = mkAnim('hero', 'ha_' + id, 4000, 5500, x2, y2, {
      heroId: id, shape: ha.shape, cls: ha.cls, gold: true, hero: true,
      x1: 5000, y1: 5450, cx: 4000, cy: 5500, ext: 2, dir: 0
    });
    return an;
  }
  function tipOf(s) { return [s.x + Math.cos(s.ang) * s.len, s.y + Math.sin(s.ang) * s.len]; }
  melee.forEach(function (id) {
    var ha = animCfg.heroAtk[id], tl = geom.timelineOf('ha_' + id), cap = animCfg.bounds.v3Body[ha.cls];
    assert.strictEqual(ha.motion, 'v3Reach', id + ' 近战普攻应走 v3Reach');
    assert.ok(cap, id + ' 缺兵器类别上限');
    // 1) 左侧目标（同排、左上、左下）+ 右侧目标 + 正下方目标（都在「射程 + 半格」命中圆内：枪/戟 2500、剑/锤 1500）
    var maxR = (ha.cls === 'mao' || ha.cls === 'qiang') ? 2500 : 1500;
    var tgList = maxR === 2500
      ? [[1600, 5500], [2200, 4700], [2200, 6300], [6400, 5500], [4000, 7600]]
      : [[2600, 5500], [3100, 4300], [3100, 6700], [5400, 5500], [4000, 6900]];
    tgList.forEach(function (tg) {
      var an = cardAnim(id, tg[0], tg[1]);
      assert.strictEqual(geom.maxLenOf('ha_' + id, an), cap, id + ' 本体上限应按兵器类别');
      var right = tg[0] >= 4000, hx = right ? 4780 : 3220, hy = 5580, a0 = right ? 0.35 : Math.PI - 0.35;
      var s0 = geom.evalShot(an, 0);
      assert.ok(close(s0.x, hx, 1e-6) && close(s0.y, hy, 1e-6), id + ' 起手武器尾端应在握点：' + s0.x + ',' + s0.y + ' 目标 ' + tg);
      assert.ok(close(s0.ang, a0, 1e-6), id + ' 起手朝向应是待机角：' + s0.ang);
      assert.ok(close(s0.len, 580, 1e-6), id + ' 起手长度应同待机兵器：' + s0.len);
      var d = Math.sqrt((tg[0] - hx) * (tg[0] - hx) + (tg[1] - hy) * (tg[1] - hy)), inset = Math.min(220, d * 0.25);
      var sh = geom.evalShot(an, tl.hitAt), tip = tipOf(sh);
      var td = Math.sqrt((tip[0] - tg[0]) * (tip[0] - tg[0]) + (tip[1] - tg[1]) * (tip[1] - tg[1]));
      assert.ok(Math.abs(td - inset) < 2, id + ' 命中帧尖端应停在敌人字前 ' + inset + ' 毫格：实际 ' + td + ' 目标 ' + tg);
      var t, s;
      for (t = 0; t < tl.total; t += 20) {
        s = geom.evalShot(an, t);
        assert.ok(s.show, id + ' 全过程应可见 t=' + t);
        assert.ok(s.len <= cap + 1e-6, id + ' 本体不超类别上限 t=' + t + ' len=' + s.len + ' cap=' + cap);
        assert.ok(typeof s.rod === 'number' && isFinite(s.rod) && s.rod >= 0, id + ' 细杆长度异常 t=' + t);
        assert.ok(s.alpha >= 0 && s.alpha <= 1.0001, id + ' 透明度越界 t=' + t);
      }
      assert.strictEqual(geom.evalShot(an, tl.hitAt).phase === 'thrust' || geom.evalShot(an, tl.hitAt).phase === 'hold', true, id + ' 命中帧应在伸出/顶住阶段');
      assert.strictEqual(geom.evalShot(an, tl.total - 1).phase, 'retract', id + ' 收尾应在收回阶段');
      assert.strictEqual(geom.evalShot(an, tl.total).phase, 'done', id + ' 结束应变 done');
      assert.strictEqual(JSON.stringify(geom.evalShot(an, Math.round(tl.hitAt * 0.6))), JSON.stringify(geom.evalShot(an, Math.round(tl.hitAt * 0.6))), id + ' 求值不确定');
    });
    // 2) 射程外目标：武器最远只伸到「牌心 + 射程 + 半格」的圆上，不越出攻击范围
    var anF = cardAnim(id, -600, 5500);
    var sf = geom.evalShot(anF, tl.hitAt), tf = tipOf(sf);
    assert.ok(sf.len <= cap + 1e-6, id + ' 远目标本体仍不超上限');
    var fromCenter = Math.sqrt((tf[0] - 4000) * (tf[0] - 4000) + (tf[1] - 5500) * (tf[1] - 5500));
    assert.ok(Math.abs(fromCenter - maxR) < 6, id + ' 远目标尖端最远只到牌心射程 + 半格 ' + maxR + '：' + fromCenter);
    assert.ok(tf[0] < 2600, id + ' 远目标在左侧，尖端应朝左伸：' + tf);
    assert.ok(sf.rod > 100, id + ' 延伸部分由细杆补上：rod=' + sf.rod);
  });
  // 3) 吕布横扫：按命中顺序依次扫到 3 个敌人（最近的先中，之后每 150ms 一个）
  ['order', 'noorder'].forEach(function (mode) {
    var tg = [[2000, 4500], [1800, 5500], [2000, 6500]], ord = [1, 0, 2];
    var an = cardAnim('lvbu', tg[1][0], tg[1][1]);
    an.targets = tg.map(function (p) { return [p[0], p[1]]; });
    an.ids = [11, 12, 13];
    if (mode === 'order') an.order = ord.slice();
    var tl = geom.timelineOf('ha_lvbu');
    ord.forEach(function (ti, k) {
      var s = geom.evalShot(an, tl.hitAt + k * 150), tp = tipOf(s);
      var d = Math.sqrt((tp[0] - tg[ti][0]) * (tp[0] - tg[ti][0]) + (tp[1] - tg[ti][1]) * (tp[1] - tg[ti][1]));
      assert.ok(d < 221, '吕布横扫第 ' + (k + 1) + ' 个目标应在 ' + (tl.hitAt + k * 150) + 'ms 被扫到（' + mode + '）：尖端离目标 ' + d);
    });
    assert.strictEqual(geom.evalShot(an, tl.hitAt + 2 * 150 + 35).phase, 'hold', '扫完应在最后一个目标处停一下');
    assert.strictEqual(geom.evalShot(an, tl.total - 1).phase, 'retract', '扫完要收回');
  });
  // 4) 吕蒙双股剑：挥砍期出现第二把剑（交叉成 X），命中帧两把都在
  var anL = cardAnim('lvmeng', 1600, 5500), tlL = geom.timelineOf('ha_lvmeng');
  assert.ok(geom.evalShot(anL, tlL.hitAt).dual, '吕蒙命中帧应有第二把剑');
  assert.ok(geom.evalShot(anL, tlL.hitAt).dual.alpha > 0.5, '吕蒙命中帧第二把剑应清晰可见');
  assert.strictEqual(geom.evalShot(anL, 10).dual, undefined, '起手时第二把剑还没出来');
  // 5) 已确认 6 位不受影响：动作族保持原样
  ['liubei', 'guanyu', 'zhangfei', 'machao', 'huangzhong', 'zhaoyun'].forEach(function (id) {
    assert.notStrictEqual(animCfg.heroAtk[id].motion, 'v3Reach', id + ' 已确认武将的动作不应改');
  });
});

test('2026-12-26 v3 新技能分镜（13 将主动 + 武器技能）：时间线齐全、通用轨迹给时钟与分段、v3-skills 每种在每个时刻都不抛错且数值有限', function () {
  var V3 = require('../minigame/src/render/v3-skills.js');
  // 假的画布：只记录调用次数，确认每个绘制分支都真的下过笔
  function fakeCtx() {
    var c = { calls: 0, globalAlpha: 1 };
    ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'ellipse', 'fill', 'stroke',
      'fillRect', 'strokeRect', 'translate', 'rotate', 'scale', 'fillText', 'strokeText', 'clip', 'setLineDash'].forEach(function (m) {
      c[m] = function () { c.calls++; };
    });
    c.createRadialGradient = function () { return { addColorStop: function () { c.calls++; } }; };
    c.measureText = function () { return { width: 10 }; };
    return c;
  }
  function fakeSd(ctx) {
    return {
      drawWeapon: function () { ctx.calls++; },
      drawSlash: function () { ctx.calls++; },
      drawBowString: function () { ctx.calls++; }
    };
  }
  var kinds = Object.keys(V3.KINDS);
  assert.strictEqual(kinds.length, 28, 'v3 技能 kind 数量');
  kinds.forEach(function (kind) {
    var tl = geom.timelineOf(kind);
    assert.ok(tl && tl.total > 0 && tl.hitAt >= 0 && tl.hitAt <= tl.total, kind + ' 缺时间线');
    var an = mkAnim('hero', kind, 4000, 5500, 1500, 5500, { hero: true, gold: true, skill: true, tier: 'blue', weapon: 'lihua', seg: 0 });
    an.cx = 4000; an.cy = 5500;
    // 通用轨迹：技能期间一直可见、带时钟、seg 透传；hitAt 之后进入 impact
    var t, s;
    for (t = 0; t < tl.total; t += 50) {
      s = geom.evalShot(an, t);
      assert.ok(s.show, kind + ' 技能期间应可见 t=' + t);
      assert.strictEqual(s.clock, t, kind + ' 应给原始时钟');
      assert.strictEqual(s.total, tl.total, kind + ' 应给总时长');
      assert.strictEqual(s.seg, 0, kind + ' 应透传 seg');
      assert.ok(isFinite(s.alpha) && s.alpha >= 0 && s.alpha <= 1.0001, kind + ' 透明度越界 t=' + t);
      assert.strictEqual(s.phase, t < tl.hitAt ? 'cast' : 'impact', kind + ' 阶段不对 t=' + t);
    }
    assert.strictEqual(geom.evalShot(an, tl.total).phase, 'done', kind + ' 结束应变 done');
    // 逐时刻画一遍：每一种 kind / seg / mode 都不抛错，并且真的下过笔（不是空函数）
    var modes = kind === 'swordart' ? ['junzi', 'xiaoren', 'both'] : [''];
    modes.forEach(function (md) {
      [0, 1].forEach(function (seg) {
        var ctx = fakeCtx(), sd = fakeSd(ctx), drew = false;
        for (t = 0; t <= tl.total; t += 10) {
          s = geom.evalShot(an, t); s.mode = md; s.seg = seg;
          var before = ctx.calls;
          assert.strictEqual(V3.draw(ctx, sd, kind, layoutPx(an.x1), layoutPy(an.y1), layoutPx(1500), layoutPy(5500), s, 40, 0, 0, an, 80, 100), true, kind + ' 应由 v3-skills 画');
          if (ctx.calls > before) drew = true;
          assert.ok(isFinite(ctx.globalAlpha), kind + ' 透明度出现非数值 t=' + t);
        }
        assert.ok(drew, kind + '（mode=' + md + ', seg=' + seg + '）画了整整一轮却一次笔都没下');
      });
    });
    // 同一时刻连续两次求值结果一致（纯函数）
    var c1 = fakeCtx(), c2 = fakeCtx();
    var ss = geom.evalShot(an, Math.round((tl.hitAt + tl.total) / 2));
    V3.draw(c1, fakeSd(c1), kind, 100, 0, 20, 10, ss, 40, 0, 0, an, 80, 100);
    V3.draw(c2, fakeSd(c2), kind, 100, 0, 20, 10, ss, 40, 0, 0, an, 80, 100);
    assert.strictEqual(c1.calls, c2.calls, kind + ' 同输入同输出');
  });
  function layoutPx(v) { return v / 1000 * 40 + 10; }
  function layoutPy(v) { return v / 1000 * 40 + 10; }
});

test('2026-12-27 弩兵分镜：轻弩 580/900 直箭、重弩 560/1200 木桩每 50ms 一格（80 号设计）', function () {
  var tlL = geom.timelineOf('nuLight'), tlH = geom.timelineOf('nuHeavy');
  assert.strictEqual(animCfg.hitMs.nuLight.hitAt, 580); assert.strictEqual(animCfg.hitMs.nuLight.total, 900);
  assert.strictEqual(animCfg.hitMs.nuHeavy.hitAt, 560); assert.strictEqual(animCfg.hitMs.nuHeavy.total, 1200);
  assert.strictEqual(tlL.hitAt, 580); assert.strictEqual(tlL.total, 900);
  assert.strictEqual(tlL.loadStart, 80); assert.strictEqual(tlL.loadEnd, 380); assert.strictEqual(tlL.flyStart, 380);
  assert.strictEqual(tlH.hitAt, 560); assert.strictEqual(tlH.total, 1200); assert.strictEqual(tlH.staggerMs, 50);
  assert.strictEqual(tlH.loadEnd, 440); assert.strictEqual(tlH.flyStart, 480); assert.strictEqual(tlH.flyEnd, 740);
  // 动作状态：起手 0、蓄满 1、结束归零
  var s0 = geom.nuState('nuLight', 0), sL = geom.nuState('nuLight', 300), sLe = geom.nuState('nuLight', 900);
  assert.strictEqual(s0.mix, 0); assert.strictEqual(s0.pull, 0);
  assert.ok(sL.mix > 0.9 && sL.pull > 0.4, '轻弩上弦中：混成弩形且弦在拉');
  assert.strictEqual(sLe.mix, 0); assert.strictEqual(sLe.pull, 0); assert.strictEqual(sLe.shift, 0);
  var h0 = geom.nuState('nuHeavy', 0), hL = geom.nuState('nuHeavy', 430), hR = geom.nuState('nuHeavy', 450), hE = geom.nuState('nuHeavy', 1200);
  assert.strictEqual(h0.mix, 0); assert.strictEqual(h0.wheel, 0);
  assert.ok(hL.mix > 0.9 && hL.pull > 0.95 && hL.wheel > Math.PI * 2, '重弩绞盘转满');
  assert.ok(hR.recoil > hL.recoil, '撒放后坐量上升');
  assert.strictEqual(hE.mix, 0); assert.strictEqual(hE.pull, 0); assert.strictEqual(hE.wheel, 0); assert.strictEqual(hE.shift, 0);
  // 轻弩飞行：380-580 直线飞向目标（箭头长度 0.46 格，命中帧即消失）
  var anL = { kind: 'nuLight', rig: 'nu', x1: 4500, y1: 8500, x2: 4500, y2: 4500 };
  var a0 = geom.evalShot(anL, 300), a1 = geom.evalShot(anL, 480), a2 = geom.evalShot(anL, 579), a3 = geom.evalShot(anL, 580);
  assert.strictEqual(a0.show, false, '上弦阶段不画飞箭');
  assert.strictEqual(a1.show, true); assert.strictEqual(a1.len, 460);
  assert.ok(close(a1.ang, -Math.PI / 2, 1e-9), '朝上方目标直线飞');
  var tipY1 = a1.y + Math.sin(a1.ang) * a1.len, tipY2 = a2.y + Math.sin(a2.ang) * a2.len;
  assert.ok(tipY2 < tipY1, '沿直线向目标推进');
  assert.ok(Math.abs(a1.x + Math.cos(a1.ang) * a1.len - 4500) < 1e-6, '横坐标不偏（无抛物线）');
  assert.strictEqual(a3.show, false, '命中帧后飞箭消失');
  assert.strictEqual(a3.phase, 'hit');
  // 重弩木桩：480 起 0.50 格，每 50ms 前进 1 格 → 560/610/660ms 到 2.1/3.1/4.1 格的格心附近
  var anH = { kind: 'nuHeavy', rig: 'nu', x1: 4500, y1: 8500, x2: 4500, y2: 6500, dirAng: -Math.PI / 2 };
  var h560 = geom.evalShot(anH, 560), h610 = geom.evalShot(anH, 610), h660 = geom.evalShot(anH, 660), h740 = geom.evalShot(anH, 740);
  assert.strictEqual(h560.show, true); assert.strictEqual(h560.len, 560);
  var tip560 = h560.y + Math.sin(h560.ang) * h560.len, tip610 = h610.y + Math.sin(h610.ang) * h610.len, tip660 = h660.y + Math.sin(h660.ang) * h660.len;
  assert.ok(close(tip560, 8500 - 2100, 1e-6), '560ms 桩尖在 2.1 格：' + tip560);
  assert.ok(close(tip610, 8500 - 3100, 1e-6), '610ms 桩尖在 3.1 格：' + tip610);
  assert.ok(close(tip660, 8500 - 4100, 1e-6), '660ms 桩尖在 4.1 格：' + tip660);
  assert.ok(close(h560.ang, -Math.PI / 2, 1e-9), '木桩始终沿锁定射线直线飞');
  assert.strictEqual(h740.show, false, '740ms 后木桩不再画（越过第 3 人淡出）');
});

var failed = 0;
cases.forEach(function (c) {
  try { c.fn(); console.log('  通过  ' + c.name); }
  catch (e) { failed++; console.log('  失败  ' + c.name + '\n        ' + (e && e.message)); }
});
console.log(failed ? '\n笔画动画几何测试：' + failed + ' 条失败' : '\n笔画动画几何测试全部通过（' + cases.length + ' 条）');
process.exit(failed ? 1 : 0);
