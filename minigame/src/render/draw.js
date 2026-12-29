'use strict';
// 画面：水墨纸感 + 木牌弹窗 + 红色布幡按钮。全部用 canvas 基本形状画，
// 不使用任何原版美术资源（不复制受保护素材），只对齐它的结构和气质。
// 这里只读游戏状态、不改规则。所有可点的东西都通过返回值交给 game.js。
var cfg = require('../config/index.js');
var metaCfg = require('../config/meta.js');
var metaLogic = require('../meta.js');
var Glyphs = require('./glyph.js').Glyphs;
var StrokeDraw = require('./stroke-draw.js').StrokeDraw;
var rigs = require('./stroke-rigs.js');
var strokeGeom = require('./stroke-geom.js');
var animCfg = require('../config/anim.js');
var layout = require('./layout.js');
var hints = require('../hints.js');
var battleMod = require('../core/battle.js');
var adminMod = require('../admin.js');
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
// 2026-12-23 v0.6.25：技能释放进度——棋子背景自下而上填充的配色（随武将品阶：5★金 / 4★青 / 3★紫）
var SKILL_FILL = {
  gold:   { base: 'rgba(217,166,60,0.44)',  hi: 'rgba(255,224,120,0.78)', glow: '#ffe08a' },
  purple: { base: 'rgba(47,154,148,0.42)',  hi: 'rgba(120,225,214,0.74)', glow: '#8fe9df' },
  blue:   { base: 'rgba(138,90,194,0.40)',  hi: 'rgba(196,164,236,0.74)', glow: '#d8bdf5' }
};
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
// 路径格与斗格底色（原版 8×10 实测：路径格 = 浅粉灰空白格，和荒地/宣纸区分明显；见 37 文档）
var PATH_FILL = '#d1bdbf';
var DOU_FILL = '#dcc9c6';
var LOCK_TRANS_MS = 280;   // 2026-12-28 WD-180：锁格命中后「白格 → 不可用格」的快速改变时长
var TWO_PI = Math.PI * 2;
// 2026-12-23 v0.6.21：走 drawHeroSkill 独立分镜的技能 kind（原版 6 种 + 新设计 7 种）
var HERO_SKILL_KINDS = {
  qiji: 1, roar: 1, leapslash: 1, rocket: 1, holy: 1, swordrain: 1,
  slowAll: 1, warlordKill: 1, whirlLine: 1, skySpears: 1, skyScatter: 1, executeCombo: 1, cavalry: 1, guanjian: 1,
  hammerRain: 1, feiRoar: 1, thunderSnake: 1, qiangchurulong: 1,
  // 2026-12-26 v3 新技能（画法在 render/v3-skills.js）
  wushuang: 1, baiyi: 1, changqu: 1, kurou: 1, yanren: 1, qiaobian: 1, pojun: 1, huxiao: 1, gongxin: 1, jianyu: 1, lianzhu: 1,
  tiaoshuai: 1, langhao: 1, swordart: 1, lihua: 1, dugu: 1, firevolley: 1, feiqiang: 1, eagle: 1, firedragon: 1,
  ricochet: 1, meteor: 1, hutou: 1, gouliao: 1, goldHit: 1, heavy: 1, pierceBack: 1, bladeWave: 1
};
// 2026-12-23：武将品阶色（5★金 / 4★青菁 / 3★紫），用于卡框/字色/等级徽章/普攻特效
function heroTier(quality) {
  var tc = cfg.units.HERO_TIER_COLORS || {};
  return tc[quality] || tc.gold || null;
}
// 2026-12-23：武将在场上的兵器主色按品阶走（5★金 / 4★青菁 / 3★紫），不再所有武将都金色；
// 非武将或没有品阶的事件才退回武器自己的 tone。
function heroStrokeTone(an) {
  var tier = an.tier && cfg.units.HERO_TIER_COLORS ? cfg.units.HERO_TIER_COLORS[an.tier] : null;
  if (tier) return tier.glow;
  return (an.weapon && cfg.units.WEAPONS[an.weapon] && cfg.units.WEAPONS[an.weapon].tone) || '';
}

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
  this.sk = new StrokeDraw(platform);   // 六兵种字自绘笔画字形与兵器轮廓（v0.6.12）
  this.paras = {};
  this.capture = null;
  this.smooth = false;   // 2026-12-28 WD-178：流畅模式开关，每帧由 Game.render 按 settings.smooth 同步
}
Draw.prototype.setK = function (k) { this.g.setK(k); this.sk.setK(k); };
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
  if (this.smooth) return;   // 流畅模式：只留底色渐变，省略纸纹/云/远山等纯装饰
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
  // 打开任意弹窗时，底下的入口只画不响应（tap 只扫描 overlayStart 之后的弹窗按钮）
  var ui = game.overlay !== null ? [] : buttons;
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
    // 漆器胶囊（与体力条同一材质）+ 金箔刀币 + 象牙白数字。
    // 2026-12-21 用户第 1 条：金币数字与体力数字同样大（0.58×条高）并在可用区间居中，
    // 与体力条用同一套排版规则；位数太多时自动缩字号防溢出。
    lacquerBar(ctx, CO.x, CO.y, CO.w, CO.h, SC);
    coin(ctx, CO.x + CO.iconDx, ccy, CO.coinR);
    var nL = CO.x + CO.iconDx + CO.coinR + 6 * SC;
    var nR = CO.x + CO.w - 14 * SC;
    var nAvail = nR - nL, ns = Math.round(CO.h * 0.58);
    var gt = this.g.get(String(d.coins), ns, '#fbe7b0', '#2a1a10', 'ui', 0.14);
    if (gt.textW > nAvail && gt.textW > 0) {
      ns = Math.max(12, Math.floor(ns * nAvail / gt.textW));
      gt = this.g.get(String(d.coins), ns, '#fbe7b0', '#2a1a10', 'ui', 0.14);
    }
    var gx = nL + (nAvail - gt.textW) / 2 - 5;
    this.line(ctx, String(d.coins), gx + gt.textW + 5, ccy, ns, '#fbe7b0', 'right', '#2a1a10', 'ui', 0.14);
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

  // ---- 每日签到方章（D8 + 用户「每日登录活动应该保留」）：公告正下方同规格方章，不改 header 几何基准 ----
  var sgh = Math.max(10 * SC, Math.min(NT.h, G.board.top - (NT.y + NT.h) - 12 * SC));
  var SG = { x: NT.x, y: NT.y + NT.h + 6 * SC, w: NT.w, h: sgh };
  withAlpha(ctx, fadeIn(seg01(t, 0.14, 0.46)), function () {
    this.woodTag(ctx, SG, '签到', null, null);
    if (game.signinInfo && game.signinInfo().canClaim) {
      circle(ctx, SG.x + SG.w - 8 * SC, SG.y + 8 * SC, 6.5 * SC);
      ctx.fillStyle = T_VERM;
      ctx.fill();
      ctx.strokeStyle = '#4a140e';
      ctx.lineWidth = Math.max(1.4, 2.2 * SC);
      ctx.stroke();
    }
  }.bind(this));
  ui.push({ x: SG.x, y: SG.y, w: SG.w, h: SG.h, id: 'signin' });

  // ---- 标题区：题字（红）→ 段位（金）→ 五格星槽 ----
  var T = G.title, floatY = Math.sin(t * 1.5) * 2.5 * SC;
  var titleP = easeOutCubic(seg01(t, 0, 0.45));
  withAlpha(ctx, fadeIn(seg01(t, 0, 0.45)), function () {
    this.brushTitle(ctx, '赵云与阿斗', W / 2, T.y + floatY + (1 - titleP) * 18 * SC, T.brushSize, '#9c4239');
  }.bind(this));
  var rank = game.rank();
  withAlpha(ctx, fadeIn(seg01(t, 0.12, 0.5)), function () {
    var ry = T.rankY + floatY * 0.4;
    this.line(ctx, rank.label, W / 2, ry, T.rankSize, '#e9bb4e', 'center', '#3a2a12', 'kai', 0.16);
    // 两侧小菱形金饰（对称，托住段位名）
    var rw = this.g.get(rank.label, T.rankSize, '#e9bb4e', '#3a2a12', 'kai', 0.16).textW;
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
  starSlots(ctx, W / 2, T.starY, T.starCount, rank.star, T.starSize, T.starGap, t);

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

  // ---- 底部入口（2026-12-20 按原版取消天赋树）：排行榜 / 武将配置 = 两枚独立 logo + 下方统一金色标签 ----
  // 原版《赵云与阿斗》首页只有「排行榜 / 武器背包」两个入口（见 .example/首页-参考赵云与阿斗.jpg），
  // 没有天赋树。天赋入口、图标、标签、判定区一并撤掉；第二版 cfg.talents.OPEN=true 时放开此处即可恢复。
  var RK = G.rank, BG = G.bag;
  var bob1 = Math.sin(t * 1.9) * 2.2 * SC, bob2 = Math.sin(t * 1.9 + 1.7) * 2.2 * SC;
  withAlpha(ctx, fadeIn(seg01(t, 0.62, 1.0)), function () {
    this.rankIcon(ctx, RK.cx, RK.cy + bob1, RK.size);
    this.bagIcon(ctx, BG.cx, BG.cy + bob2, BG.size);
    this.taoyuanTag(ctx, G.taoyuan);
    this.skillsTag(ctx, G.skills);
    this.footerLabel(ctx, '排行榜', RK.cx, RK.textY, RK.textSize);
    this.footerLabel(ctx, '武将配置', BG.cx, BG.textY, BG.textSize);
  }.bind(this));
  ui.push({ x: RK.hit.x, y: RK.hit.y, w: RK.hit.w, h: RK.hit.h, id: 'rank' });
  ui.push({ x: BG.hit.x, y: BG.hit.y, w: BG.hit.w, h: BG.hit.h, id: 'weapons' });
  // 天赋入口判定区仅在第二版开放时登记（当前 OPEN=false，玩家无从点入）
  if (cfg.talents.OPEN) {
    var TL = G.talent;
    this.talentIcon(ctx, TL.cx, TL.cy + Math.sin(t * 1.9 + 3.4) * 2.2 * SC, TL.size);
    this.footerLabel(ctx, '天赋序列', TL.cx, TL.textY, TL.textSize);
    ui.push({ x: TL.hit.x, y: TL.hit.y, w: TL.hit.w, h: TL.hit.h, id: 'talents' });
  }
  ui.push({ x: G.taoyuan.hit.x, y: G.taoyuan.hit.y, w: G.taoyuan.hit.w, h: G.taoyuan.hit.h, id: 'taoyuan' });
  ui.push({ x: G.skills.hit.x, y: G.skills.hit.y, w: G.skills.hit.w, h: G.skills.hit.h, id: 'skills' });

  // 底部版式声明（非原版内容，压在底部墨色里）
  this.dyn(ctx, '本地复刻原型 · 无内购', W / 2, G.version.y, G.version.size, 'rgba(52,42,30,0.5)');
  buttons.overlayStart = buttons.length;
  if (game.overlay === 'help') this.help(ctx, L, game, buttons);
  else if (game.overlay === 'duelInvite') this.duelInvitePanel(ctx, L, game, buttons);
  else if (game.overlay === 'avatarPick') this.avatarPick(ctx, L, game, buttons);
  else if (game.overlay === 'talentClosed') this.talentClosedPanel(ctx, L, game, buttons);
  return buttons;
};

// 天赋序列暂未开放提示（2026-12-20 需求第 9 条）：保留首页按钮，点开只告知第二版开放；
// 与其它弹窗同一套「点背景板/知道了关闭」规则。
Draw.prototype.talentClosedPanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var h = 400, r = { x: 90, y: Math.max(L.safeTop + 40, Math.round((L.H - h) / 2)), w: 570, h: h };
  this.overlayPanel = r;
  this.woodPanel(ctx, r, '天赋序列');
  this.line(ctx, '暂未开放', W / 2, r.y + 108, 46, INK);
  this.line(ctx, '第二版完成后开放', W / 2, r.y + 178, 28, INK2);
  this.line(ctx, '首页入口先保留在这里', W / 2, r.y + 224, 22, INK3);
  this.btn(ctx, { x: W / 2 - 150, y: r.y + 280, w: 300, h: 70 }, '知道了', 'wood', buttons, 'closeTalentClosed');
};

// 技能竖签：与桃园结义对称的暖金小签（点开技能页）
Draw.prototype.skillsTag = function (ctx, r) {
  this.recordText('技能');
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x + 2, r.y + 4, r.w, r.h, 6);
  ctx.fillStyle = 'rgba(20,14,10,0.35)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  var g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, '#fbe7b0');
  g.addColorStop(1, '#d9a63c');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#7a4a1a';
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 4);
  ctx.strokeStyle = 'rgba(122,74,26,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  this.line(ctx, '技', r.x + r.w / 2, r.y + r.h * 0.32, Math.round(r.w * 0.42), '#7a3a12', 'center', null, 'kai');
  this.line(ctx, '能', r.x + r.w / 2, r.y + r.h * 0.68, Math.round(r.w * 0.42), '#7a3a12', 'center', null, 'kai');
};

// 好友约战邀请弹窗：好友从分享卡片进来时盖在首页上
Draw.prototype.duelInvitePanel = function (ctx, L, game, buttons) {
  var inv = game.duelInvite;
  if (!inv) return;
  this.dim(ctx, L);
  var r = { x: 96, y: L.H * 0.24, w: 558, h: 520 };
  this.overlayPanel = r;
  this.woodPanel(ctx, r, '好友约战');
  this.line(ctx, '好友向你发起约战', W / 2, r.y + 102, 36, INK);
  this.line(ctx, '对手段位：' + metaLogic.rankLabelFor(inv.stars), W / 2, r.y + 162, 26, INK2);
  this.line(ctx, '地图：' + (cfg.MAPS[inv.mapId] ? cfg.MAPS[inv.mapId].name : ''), W / 2, r.y + 206, 26, INK2);
  this.line(ctx, '同一地图、同一种子，对手出战好友分享的阵容', W / 2, r.y + 250, 21, INK3);
  this.line(ctx, '对手出战字池 ' + (inv.roster && inv.roster.heroes ? inv.roster.heroes.length : 12) + ' 将 · 技能固定 1 级 · 消耗 1 点体力', W / 2, r.y + 290, 19, INK3);
  this.btn(ctx, { x: W / 2 - 200, y: r.y + 330, w: 400, h: 76 }, '应战', 'wood', buttons, 'duelAccept');
  this.btn(ctx, { x: W / 2 - 200, y: r.y + 422, w: 400, h: 64 }, '暂不应战', 'plain', buttons, 'duelDecline');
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
  // 四字统一竖排（不再两字竖排 + 两字横排混排）
  var tx = r.x + r.w / 2, ts = Math.round(r.w * 0.36), ty0 = r.y + r.h * 0.15, tgap = r.h * 0.23;
  this.line(ctx, '桃', tx, ty0, ts, '#a23a5c', 'center', null, 'kai');
  this.line(ctx, '园', tx, ty0 + tgap, ts, '#a23a5c', 'center', null, 'kai');
  this.line(ctx, '结', tx, ty0 + tgap * 2, ts, '#a23a5c', 'center', null, 'kai');
  this.line(ctx, '义', tx, ty0 + tgap * 3, ts, '#a23a5c', 'center', null, 'kai');
};
// 底栏三枚入口的统一金色标签（排行榜 / 天赋序列 / 武将配置），与 logo 同轴、同 y、同字号。
Draw.prototype.footerLabel = function (ctx, text, x, y, size) {
  this.line(ctx, text, x, y, size, '#f6d987', 'center', '#33230f', 'ui', 0.16);
};
// 「天赋序列」入口（正中，2026-12-20 重设计）：独立树形 logo（六条枝干 + 六个圆形天赋节点，
// 对应刀/剑/枪/弓/锤/矛六系），名字由 home() 画在下方，不再用牌匾压字。
// 2026-12-20 需求第 9 条：天赋树暂不开放，按钮保留在原位；未开放时树身压暗、节点去饱和，
// 树干下方挂一枚「暂未开放」小铜牌，第二版 cfg.talents.OPEN=true 自动恢复彩色并摘牌。
Draw.prototype.talentIcon = function (ctx, cx, cy, s) {
  var open = !!cfg.talents.OPEN;
  if (!open) this.recordText('暂未开放');
  var lw = Math.max(2.2, s * 0.046), i;
  var trunkTopC = open ? '#d9b26a' : '#9c8d78', trunkBotC = open ? '#8b5a2b' : '#645747';
  var limbC = open ? '#a9743a' : '#756758';
  // 六个节点相对图标中心的坐标（左右、中、上三对，树冠均衡）
  var nodes = [[-0.31, 0.04], [0.31, 0.02], [-0.25, -0.18], [0.25, -0.20], [-0.11, -0.34], [0.13, -0.35]];
  var openCols = ['#d9533f', '#5aa8e8', '#e9bb4e', '#7acb6a', '#b078e8', '#e08a4a'];
  var shutCols = ['#9e6b62', '#7b878d', '#a09272', '#84907c', '#8e8396', '#9a8879'];
  var cols = open ? openCols : shutCols;
  var joints = [[0, 0.22], [0, 0.19], [0, 0.07], [0, 0.04], [0, -0.08], [0, -0.11]];
  var ctrls = [[-0.15, 0.17], [0.15, 0.16], [-0.11, 0.01], [0.11, -0.01], [-0.03, -0.24], [0.04, -0.24]];
  var baseX = cx, baseY = cy + s * 0.39, splitY = cy - s * 0.04;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 树根（三条短根须，左右对称）
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw * 1.35;
  seg(ctx, baseX, baseY, baseX - s * 0.15, baseY + s * 0.055);
  seg(ctx, baseX, baseY, baseX + s * 0.15, baseY + s * 0.055);
  seg(ctx, baseX, baseY, baseX, baseY + s * 0.07);
  // 树干：先画粗墨边，再叠暖木渐变
  function trunkPath(w, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.quadraticCurveTo(baseX - s * 0.05, cy + s * 0.18, baseX, splitY);
    ctx.stroke();
  }
  trunkPath(s * 0.145, T_INK);
  var tg = ctx.createLinearGradient(0, splitY, 0, baseY);
  tg.addColorStop(0, trunkTopC);
  tg.addColorStop(1, trunkBotC);
  trunkPath(s * 0.085, tg);
  // 六条枝干：从树干不同高度弯向六个节点（粗墨边 + 木色芯）
  var jx, jy, kx, ky, nx, ny;
  for (i = 0; i < 6; i++) {
    jx = cx + joints[i][0] * s; jy = cy + joints[i][1] * s;
    kx = cx + ctrls[i][0] * s; ky = cy + ctrls[i][1] * s;
    nx = cx + nodes[i][0] * s; ny = cy + nodes[i][1] * s;
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = lw * 0.9;
    ctx.beginPath();
    ctx.moveTo(jx, jy);
    ctx.quadraticCurveTo(kx, ky, nx, ny);
    ctx.stroke();
    ctx.strokeStyle = limbC;
    ctx.lineWidth = lw * 0.42;
    ctx.beginPath();
    ctx.moveTo(jx, jy);
    ctx.quadraticCurveTo(kx, ky, nx, ny);
    ctx.stroke();
  }
  // 六个圆形天赋节点（粗墨边 + 彩色芯 + 高光，小尺寸下也能数清六颗）
  for (i = 0; i < 6; i++) {
    nx = cx + nodes[i][0] * s; ny = cy + nodes[i][1] * s;
    circle(ctx, nx, ny, s * 0.095);
    ctx.fillStyle = cols[i];
    ctx.fill();
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = Math.max(1.6, lw * 0.72);
    ctx.stroke();
    ovalFill(ctx, nx - s * 0.028, ny - s * 0.032, s * 0.032, s * 0.019, open ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.26)');
  }
  // 未开放：树干下方挂一枚深棕描金小牌「暂未开放」，提示第二版开放
  if (!open) {
    var pw = s * 0.64, ph = s * 0.19, px = cx - pw / 2, py = cy + s * 0.19;
    rr(ctx, px + s * 0.012, py + s * 0.018, pw, ph, ph * 0.5);
    ctx.fillStyle = 'rgba(20,14,10,0.35)';
    ctx.fill();
    rr(ctx, px, py, pw, ph, ph * 0.5);
    var pg = ctx.createLinearGradient(0, py, 0, py + ph);
    pg.addColorStop(0, '#6f4c3a');
    pg.addColorStop(1, '#442a20');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#2a1a10';
    ctx.lineWidth = Math.max(1.6, s * 0.028);
    ctx.stroke();
    rr(ctx, px + s * 0.02, py + s * 0.02, pw - s * 0.04, ph - s * 0.04, (ph - s * 0.04) * 0.5);
    ctx.strokeStyle = 'rgba(248,224,142,0.55)';
    ctx.lineWidth = Math.max(1, s * 0.014);
    ctx.stroke();
    this.line(ctx, '暂未开放', cx, py + ph * 0.52, Math.round(s * 0.125), '#f4d489', 'center', '#2a1a10', 'ui', 0.10);
  }
  ctx.restore();
};
// 头像方章（v3.3）：与设置/公告同一套 sealBase 外壳，画芯内按头像 id 区分四位武将半身像。
// 2026-12-19 用户需求第 5 条：点击头像可更换；四个头像外观必须一眼能分辨。
var AVATAR_ART = {
  zhaoyun: { armor: '#4e6068', aLine: 'rgba(240,230,205,0.28)', trim: '#9c3a2c', face: '#e6c79c',
    helm: '#f2eee0', brim: '#d9d4c0', tassel: '#b8493a', weapon: 'spear', beard: null },
  guanyu: { armor: '#3f6b4a', aLine: 'rgba(226,240,206,0.28)', trim: '#8a2f24', face: '#cf8f66',
    helm: '#3f6b4a', brim: '#2f5438', tassel: '#b8862a', weapon: 'blade', beard: '#241812' },
  zhangfei: { armor: '#3a3a42', aLine: 'rgba(224,224,232,0.24)', trim: '#7a2a22', face: '#b98a6a',
    helm: '#30313a', brim: '#22232a', tassel: '#c24a34', weapon: 'spear', beard: '#1c1612' },
  huangzhong: { armor: '#8a6a34', aLine: 'rgba(252,238,200,0.32)', trim: '#b8862a', face: '#e0bd92',
    helm: '#d9c07a', brim: '#b89a52', tassel: '#ece6d6', weapon: 'bow', beard: '#ece6d6' }
};
Draw.prototype.avatar = function (ctx, x, y, s, id, buttons) {
  var art = AVATAR_ART[id] || AVATAR_ART.zhaoyun;
  var fx = x + s * 0.44, fy = y + s * 0.52;
  var core = sealBase(ctx, x, y, s);
  ctx.save();
  rr(ctx, core.x, core.y, core.w, core.h, Math.min(core.w, core.h) * 0.16);
  ctx.clip();
  // 半身像按整章比例画（甲底到 y+s*1.04），收进画芯：以章心为锚缩 0.76 并略上移
  ctx.translate(x + s / 2, y + s / 2);
  ctx.scale(0.76, 0.76);
  ctx.translate(-(x + s / 2), -(y + s / 2) - s * 0.06);
  // 背后武器：长矛（赵云/张飞）、青龙偃月刀（关羽）、弓（黄忠）
  ctx.lineCap = 'round';
  if (art.weapon === 'spear') {
    ctx.strokeStyle = '#2f3a42';
    ctx.lineWidth = Math.max(1.1, s * 0.03);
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
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = Math.max(0.9, s * 0.02);
    ctx.stroke();
  } else if (art.weapon === 'blade') {
    // 青龙偃月刀：长杆 + 弯月刀身 + 金吞口
    ctx.strokeStyle = '#4a3222';
    ctx.lineWidth = Math.max(1.4, s * 0.042);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.13, y + s * 0.98);
    ctx.lineTo(x + s * 0.20, y + s * 0.18);
    ctx.stroke();
    ctx.fillStyle = '#cfd8d2';
    ctx.beginPath();
    ctx.moveTo(x + s * 0.19, y + s * 0.14);
    ctx.quadraticCurveTo(x + s * 0.41, y + s * 0.12, x + s * 0.37, y + s * 0.40);
    ctx.quadraticCurveTo(x + s * 0.27, y + s * 0.26, x + s * 0.19, y + s * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = Math.max(1, s * 0.024);
    ctx.stroke();
    ovalFill(ctx, x + s * 0.19, y + s * 0.24, s * 0.05, s * 0.035, '#d9a63c');
  } else {
    // 弓：弧身 + 弦
    ctx.strokeStyle = '#7a4a1a';
    ctx.lineWidth = Math.max(1.3, s * 0.04);
    ctx.beginPath();
    ctx.arc(x + s * 0.72, y + s * 0.52, s * 0.30, -1.15, 1.15);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,46,34,0.8)';
    ctx.lineWidth = Math.max(0.8, s * 0.018);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.72 + Math.cos(-1.15) * s * 0.30, y + s * 0.52 + Math.sin(-1.15) * s * 0.30);
    ctx.lineTo(x + s * 0.72 + Math.cos(1.15) * s * 0.30, y + s * 0.52 + Math.sin(1.15) * s * 0.30);
    ctx.stroke();
  }
  // 甲（按头像配色的束甲）
  ctx.fillStyle = art.armor;
  ctx.beginPath();
  ctx.moveTo(x + s * 0.16, y + s * 1.04);
  ctx.quadraticCurveTo(x + s * 0.22, y + s * 0.72, x + s * 0.42, y + s * 0.68);
  ctx.quadraticCurveTo(x + s * 0.62, y + s * 0.72, x + s * 0.68, y + s * 1.04);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(1, s * 0.028);
  ctx.stroke();
  // 甲片横纹 + 披膊
  ctx.strokeStyle = art.aLine;
  ctx.lineWidth = Math.max(0.8, s * 0.018);
  seg(ctx, x + s * 0.25, y + s * 0.86, x + s * 0.59, y + s * 0.86);
  seg(ctx, x + s * 0.22, y + s * 0.94, x + s * 0.62, y + s * 0.94);
  ctx.fillStyle = art.trim;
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
  // 胡须（在脸下、盔沿之上）：关羽长髯 / 张飞络腮 / 黄忠白须
  if (art.beard) {
    ctx.fillStyle = art.beard;
    ctx.beginPath();
    if (id === 'guanyu') {
      ctx.moveTo(fx - s * 0.10, fy + s * 0.08);
      ctx.quadraticCurveTo(fx - s * 0.11, fy + s * 0.34, fx, fy + s * 0.52);
      ctx.quadraticCurveTo(fx + s * 0.11, fy + s * 0.34, fx + s * 0.10, fy + s * 0.08);
    } else if (id === 'zhangfei') {
      ctx.moveTo(fx - s * 0.18, fy + s * 0.02);
      ctx.quadraticCurveTo(fx - s * 0.20, fy + s * 0.34, fx, fy + s * 0.38);
      ctx.quadraticCurveTo(fx + s * 0.20, fy + s * 0.34, fx + s * 0.18, fy + s * 0.02);
    } else {
      ctx.moveTo(fx - s * 0.07, fy + s * 0.10);
      ctx.quadraticCurveTo(fx - s * 0.06, fy + s * 0.28, fx, fy + s * 0.36);
      ctx.quadraticCurveTo(fx + s * 0.06, fy + s * 0.28, fx + s * 0.07, fy + s * 0.10);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,10,0.45)';
    ctx.lineWidth = Math.max(0.8, s * 0.016);
    ctx.stroke();
  }
  // 脸：肤色 + 双眼
  ctx.fillStyle = art.face;
  ctx.beginPath();
  ctx.arc(fx, fy, s * 0.145, 0, TWO_PI);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,42,26,0.6)';
  ctx.lineWidth = Math.max(0.9, s * 0.022);
  ctx.stroke();
  ovalFill(ctx, fx - s * 0.06, fy + s * 0.005, s * 0.024, s * 0.017, '#2c221a');
  ovalFill(ctx, fx + s * 0.06, fy + s * 0.005, s * 0.024, s * 0.017, '#2c221a');
  // 盔顶 + 盔沿
  ctx.fillStyle = art.helm;
  ctx.beginPath();
  ctx.arc(fx, fy - s * 0.05, s * 0.195, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = Math.max(1, s * 0.03);
  ctx.stroke();
  ctx.fillStyle = art.brim;
  ctx.beginPath();
  ctx.moveTo(fx - s * 0.215, fy - s * 0.05);
  ctx.quadraticCurveTo(fx, fy + s * 0.02, fx + s * 0.215, fy - s * 0.05);
  ctx.quadraticCurveTo(fx, fy - s * 0.012, fx - s * 0.215, fy - s * 0.05);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 盔缨
  ctx.fillStyle = art.tassel;
  ctx.beginPath();
  ctx.moveTo(fx - s * 0.02, fy - s * 0.235);
  ctx.quadraticCurveTo(fx + s * 0.07, fy - s * 0.33, fx + s * 0.14, fy - s * 0.25);
  ctx.quadraticCurveTo(fx + s * 0.05, fy - s * 0.23, fx - s * 0.02, fy - s * 0.235);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,20,14,0.5)';
  ctx.lineWidth = Math.max(0.8, s * 0.016);
  ctx.stroke();
  ctx.restore();
  if (buttons) buttons.push({ x: x, y: y, w: s, h: s, id: 'avatar' });
};
// 更换头像弹窗（2026-12-19 需求第 5 条）：四个头像 2×2 排列，点一个立即更换并关闭；
// 点背景板或「关闭」也能退出。overlayPanel 给 game.tap 判断是否点在面板外。
Draw.prototype.avatarPick = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var d = game.data, ids = metaCfg.AVATARS, names = metaCfg.AVATAR_NAMES;
  var r = { x: 95, y: Math.max(L.safeTop + 30, Math.round(L.H * 0.22)), w: 560, h: 560 };
  this.overlayPanel = r;
  this.woodPanel(ctx, r, '更换头像');
  this.line(ctx, '点击头像即可更换', W / 2, r.y + 62, 20, INK2);
  var cellW = 230, cellH = 168, gapX = 20, gapY = 8, cols = 2;
  var gx = r.x + (r.w - (cellW * cols + gapX)) / 2, gy = r.y + 84;
  var i, id, ax, ay, as = 110, cur;
  for (i = 0; i < ids.length && i < 4; i++) {
    id = ids[i];
    ax = gx + (i % cols) * (cellW + gapX);
    ay = gy + Math.floor(i / cols) * (cellH + gapY);
    cur = d.avatar === id;
    ctx.save();
    ctx.lineJoin = 'round';
    rr(ctx, ax + 2, ay + 3, cellW, cellH, 12);
    ctx.fillStyle = 'rgba(30,22,12,0.22)';
    ctx.fill();
    rr(ctx, ax, ay, cellW, cellH, 12);
    ctx.fillStyle = cur ? '#fbe6a0' : '#f6ecd6';
    ctx.fill();
    ctx.strokeStyle = cur ? '#c2861e' : '#6a5540';
    ctx.lineWidth = cur ? 5 : 3;
    ctx.stroke();
    ctx.restore();
    this.avatar(ctx, ax + (cellW - as) / 2, ay + 14, as, id, null);
    this.line(ctx, names[id] || id, ax + cellW / 2, ay + cellH - 26, 26, cur ? '#8a3a12' : INK, 'center', null, 'kai');
    if (cur) this.line(ctx, '当前', ax + cellW - 36, ay + 24, 17, '#8a3a12', 'center', null, 'kai');
    buttons.push({ x: ax, y: ay, w: cellW, h: cellH, id: 'pickAvatar:' + id, avatarId: id });
  }
  this.btn(ctx, { x: W / 2 - 110, y: r.y + r.h - 66, w: 220, h: 50 }, '关闭', 'plain', buttons, 'closeAvatar', 22);
};
// 排行榜入口（左下，2026-12-20 重设计）：朱漆描金圆章 + 三根上升金柱 + 顶部五角星。
// 名字改由 home() 画在 logo 下方（与天赋序列/武将配置统一），章面不再嵌字。
// 与旧版灰蓝小屋区分开，同时沿用首页「朱漆 + 古金 + 粗墨描边」的视觉语言。s = iconSize。
Draw.prototype.rankIcon = function (ctx, cx, cy, s) {
  var lw = Math.max(2.2, s * 0.044), R = s * 0.44, i, ang, r, px, py;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 外圈：古金渐变圆环
  circle(ctx, cx, cy + s * 0.02, R);
  var rim = ctx.createLinearGradient(0, cy - R, 0, cy + R);
  rim.addColorStop(0, '#f8e2a6');
  rim.addColorStop(0.45, '#d2a651');
  rim.addColorStop(1, '#8c652a');
  ctx.fillStyle = rim;
  ctx.fill();
  ctx.strokeStyle = T_INK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 内盘：朱漆渐变（与开始按钮/方章同材质）
  circle(ctx, cx, cy + s * 0.02, R * 0.80);
  var face = ctx.createLinearGradient(0, cy - R * 0.8, 0, cy + R * 0.8);
  face.addColorStop(0, '#b85640');
  face.addColorStop(0.55, '#9c3f2c');
  face.addColorStop(1, '#6c2a1d');
  ctx.fillStyle = face;
  ctx.fill();
  ctx.strokeStyle = 'rgba(42,26,16,0.85)';
  ctx.lineWidth = Math.max(1.6, lw * 0.65);
  ctx.stroke();
  // 内圈细金线
  circle(ctx, cx, cy + s * 0.02, R * 0.68);
  ctx.strokeStyle = 'rgba(248,224,142,0.55)';
  ctx.lineWidth = Math.max(1.1, s * 0.018);
  ctx.stroke();
  // 三根柱状图：左中 / 中最高 / 右最矮，底边同高，圆角 + 深描边
  var baseY = cy + s * 0.285, bw = s * 0.125, brd = bw * 0.32;
  var bars = [
    { x: cx - s * 0.23, h: s * 0.18, c0: '#f4d98e', c1: '#c9993c' },
    { x: cx - bw / 2, h: s * 0.30, c0: '#ffe7a3', c1: '#d9a63c' },
    { x: cx + s * 0.105, h: s * 0.12, c0: '#f0b978', c1: '#b96a3c' }
  ];
  for (i = 0; i < bars.length; i++) {
    var b = bars[i];
    rr(ctx, b.x, baseY - b.h, bw, b.h, brd);
    var bg = ctx.createLinearGradient(0, baseY - b.h, 0, baseY);
    bg.addColorStop(0, b.c0);
    bg.addColorStop(1, b.c1);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = T_INK;
    ctx.lineWidth = Math.max(1.5, lw * 0.55);
    ctx.stroke();
  }
  // 顶部金色五角星（压在中间柱上方）
  var starY = cy - s * 0.145, ro = s * 0.105, ri = s * 0.046;
  ctx.beginPath();
  for (i = 0; i < 10; i++) {
    ang = -Math.PI / 2 + i * Math.PI / 5;
    r = (i % 2 === 0) ? ro : ri;
    px = cx + Math.cos(ang) * r;
    py = starY + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffe08a';
  ctx.fill();
  ctx.strokeStyle = '#3a2412';
  ctx.lineWidth = Math.max(1.4, lw * 0.5);
  ctx.stroke();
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
  var self = this;
  var BC = HOME.board, B = G.board, S = B.s;
  var i, j, u, v, p0, p1;
  // 双线性取棋盘内一点：u 横向 0..1（左→右），v 纵向 0..1（顶→底）
  function pt(uu, vv) {
    var ax = BC.tl[0] + (BC.tr[0] - BC.tl[0]) * uu, ay = BC.tl[1] + (BC.tr[1] - BC.tl[1]) * uu;
    var bx = BC.bl[0] + (BC.br[0] - BC.bl[0]) * uu, by = BC.bl[1] + (BC.br[1] - BC.bl[1]) * uu;
    return [ax + (bx - ax) * vv, ay + (by - ay) * vv];
  }
  var sway = Math.sin(t * 1.7) * 0.05;
  // 实机首页视频：黑「斗」（阿斗）连同金冠明显左右扭动（约 ±12°，周期约 2.9 秒），
  // 赭色「赵云」与手中长枪则同步做轻微呼吸摆动；两者都是整页插画内的动作，不改棋盘/按钮。
  var adouA = -0.02 + Math.sin(t * 2.15) * 0.19 + Math.sin(t * 3.6) * 0.03;
  var zySway = Math.sin(t * 2.15 + 0.6) * 0.022;
  var zyBob = Math.sin(t * 2.15 + 0.6) * 2.0;
  // 赵云字与枪共用同一姿态锚点（握枪处附近），保证枪始终握在赵云手里、不脱手
  function zyPose(drawIt) {
    ctx.save();
    ctx.translate(-14, 114 + zyBob);
    ctx.rotate(zySway);
    ctx.translate(14, -114);
    drawIt();
    ctx.restore();
  }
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
  //    字心与字距按原版参考图实测，赵字右缘压住枪杆，呈握枪姿势；与枪共用 zyPose 同步摆动
  var ZY = BC.zhaoyun;
  zyPose(function () {
    self.line(ctx, '赵', ZY.dx - ZY.gap / 2, ZY.dy, ZY.size, '#94651f', 'center', '#6a4715', 'brush', 0.045);
    self.line(ctx, '云', ZY.dx + ZY.gap / 2, ZY.dy, ZY.size, '#94651f', 'center', '#6a4715', 'brush', 0.045);
  });

  // 7. 「斗」头顶的金色华盖：梯形伞面 + 顶珠 + 垂下的小流苏（随 t 摆动）。
  //    先画华盖再画「斗」，让墨色竖画压在流苏前面（和原图层次一致）。
  var CN = BC.canopy, DO = BC.dou;
  var cw = CN.w, ch = CN.h;
  // 金冠尖端贴在「斗」竖画顶端：按「斗」的扭动角把冠心绕斗字心旋转过去，冠与字不会脱节
  var relX = CN.dx - DO.dx, relY = CN.dy - DO.dy;
  var ca = Math.cos(adouA), sa = Math.sin(adouA);
  ctx.save();
  ctx.translate(DO.dx + relX * ca - relY * sa, DO.dy + relX * sa + relY * ca);
  ctx.rotate(adouA);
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
  //    按实机视频整字左右扭动，与上方金冠共用 adouA，始终连成一体。
  ctx.save();
  ctx.translate(DO.dx, DO.dy);
  ctx.rotate(adouA);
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
  //    与「赵云」共用 zyPose，枪杆紧握在「赵」字右缘，随赵云一起轻微呼吸摆动
  var SP = BC.spear;
  var dxs = SP.tx - SP.bx, dys = SP.ty - SP.by, len = Math.sqrt(dxs * dxs + dys * dys);
  var ux = dxs / len, uy = dys / len, nx = -uy, ny = ux;
  zyPose(function () {
  // 枪杆：深描边 + 白芯（加粗，原版枪杆很醒目）
  ctx.strokeStyle = '#1c1611';
  ctx.lineWidth = 17;
  seg(ctx, SP.bx, SP.by, SP.tx - ux * SP.blade * 0.4, SP.ty - uy * SP.blade * 0.4);
  ctx.strokeStyle = '#f6f2e6';
  ctx.lineWidth = 8.5;
  seg(ctx, SP.bx, SP.by, SP.tx - ux * SP.blade * 0.4, SP.ty - uy * SP.blade * 0.4);
  // 赵云握枪的手：从「赵」字右缘探出，两笔赭色扣住枪杆（与字同色同描边）
  var gx = SP.bx + dxs * (SP.by - ZY.dy) / (SP.by - SP.ty), gy = ZY.dy;
  ctx.fillStyle = '#94651f';
  ctx.strokeStyle = '#6a4715';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(gx - 14, gy - 6);
  ctx.quadraticCurveTo(gx - 3, gy - 13, gx + 7, gy - 7);
  ctx.quadraticCurveTo(gx + 10, gy - 2, gx + 5, gy + 3);
  ctx.quadraticCurveTo(gx - 4, gy + 8, gx - 14, gy + 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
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
  });

  // 10. 前缘两小丛灌木/草，压住棋盘前角，让棋盘"长"在草丛里（画在骑手之前，别挡住骑手的脸）
  bushCluster(ctx, [[-202, 96, 34, 24], [-170, 108, 30, 20]], BC.bushFill, BC.bushLine, BC.bushDark, S);
  bushCluster(ctx, [[256, 76, 34, 24], [282, 90, 28, 20]], BC.bushFill, BC.bushLine, BC.bushDark, S);

  // 11. 骑驴斗笠武将（右下，压在棋盘右前角外）
  var RD = BC.rider;
  donkeyRider(ctx, RD.dx, RD.dy, RD.s, t);
  ctx.restore();
};

// ---------- 匹配完成页 ----------
// 2026-12-28 用户反馈「对战信息没有占据正中央」+ 对照原版实战视频（432×960，t≈12~14s 匹配完成）：
//   原版蓝幡在 28%~42%H、红幡在 57%~71%H，两块幡以屏幕竖直中线对称，交叉双剑压在 50%H，
//   幡宽约 88% 屏宽、幡高约 13.5% 屏高，标题在顶部约 7%H。
//   旧版把幡写死在 y=210 / 500、宽 534 高 150，高屏（750×1667）下整块信息堆在上半屏，下面空一大片；
//   现在按可用高度算尺寸、以竖直中线对称摆放，任何比例都居中。
Draw.prototype.match = function (ctx, L, game) {
  var buttons = [], m = game.match, i;
  var safeTop = L.safeTop || 0, safeBottom = L.safeBottom || 0;
  var areaH = Math.max(320, L.H - safeTop - safeBottom);
  var midY = safeTop + areaH / 2;
  var bw = Math.min(W - 48, Math.round(W * 0.88));
  var bh = Math.round(Math.max(130, Math.min(220, areaH * 0.132)));
  var gap = Math.round(bh * 1.14);
  var total = bh * 2 + gap;
  var yOpp = Math.round(midY - total / 2);
  var yMe = yOpp + bh + gap;
  var bx = Math.round((W - bw) / 2);
  var titleY = safeTop + Math.max(70, areaH * 0.068);
  this.brushTitle(ctx, '匹配完成', W / 2, titleY, 64, RED);
  var av = Math.min(132, Math.round(bh * 0.60));
  var nameFs = Math.max(28, Math.min(46, Math.round(bh * 0.21)));
  var rateFs = Math.max(20, Math.min(32, Math.round(bh * 0.145)));
  // 原版两根木杆横贯屏幕左右，幡挂在杆下
  this.matchRod(ctx, yOpp + bh * 0.14);
  this.matchRod(ctx, yMe + bh * 0.14);
  // 对手（上半蓝幡）
  this.hangBanner(ctx, bx, yOpp, bw, bh, '#3f6f96', '#2a4a6a');
  this.avatar(ctx, bx + bw - av * 1.75, yOpp + bh * 0.5 - av / 2, av, 'guanyu', null);
  this.line(ctx, game.oppRankName(), bx + bw * 0.42, yOpp + bh * 0.41, nameFs, '#f2ead8');
  this.dyn(ctx, '胜率 ' + m.oppRate + '%', bx + bw * 0.42, yOpp + bh * 0.74, rateFs, '#f2ead8');
  // 我（下半红幡）
  this.hangBanner(ctx, bx, yMe, bw, bh, '#a8483a', '#6f2018');
  this.avatar(ctx, bx + av * 0.9, yMe + bh * 0.5 - av / 2, av, game.data.avatar, null);
  // 我方头像在左，文字右移一点，避免和头像重叠（原版红幡也是头像左、文字右）
  this.line(ctx, game.rank().label, bx + bw * 0.56, yMe + bh * 0.41, nameFs, '#fff2e2');
  this.dyn(ctx, '胜率 ' + game.myRate() + '%', bx + bw * 0.56, yMe + bh * 0.74, rateFs, '#fff2e2');
  var sw = Math.round(Math.min(110, bh * 0.46));
  sword(ctx, W / 2 - sw * 0.53, midY, sw, 0.7);
  sword(ctx, W / 2 + sw * 0.53, midY, sw, -0.7);
  this.dyn(ctx, '正在进入战场…', W / 2, L.H - safeBottom - Math.max(44, areaH * 0.06), 24, 'rgba(70,58,44,0.7)');
  buttons.push({ x: 0, y: 0, w: W, h: L.H, id: 'skipMatch' });
  return buttons;
};
// 匹配页幡顶横杆（贯穿屏幕左右，还原原版）
Draw.prototype.matchRod = function (ctx, y) {
  ctx.save();
  ctx.strokeStyle = '#3f2414';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(W, y);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,220,170,0.22)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, y - 2);
  ctx.lineTo(W, y - 2);
  ctx.stroke();
  ctx.restore();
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
// 2026-12-28 用户反馈「战斗界面中，显示第几波不太明显，没有什么特效」：
// 顶部波次改成深朱砂金边名牌（普通波深棕红、守关将波更红+金线），换波 1.2 秒内脉冲放大并散出金/朱星点与扩散环。
Draw.prototype.waveHud = function (ctx, L, game, B) {
  var wave = Math.max(1, B.wave), isBoss = wave % cfg.enemies.WAVES.bossEvery === 0;
  var label = '第 ' + wave + ' 波', fs = 27;
  var tg = this.g.get(label, fs, '#fff1cf', '#5a1a12', 'brush', 0.14);
  var bw = Math.max(116, Math.round((tg && tg.textW ? tg.textW : label.length * fs * 0.9) + 54)), bh = 38;
  var cx = W / 2, cy = L.waveY, tm = game.time || 0;
  var q = Math.max(0, Math.min(1, ((game.waveHudAt || 0) - tm) / 1200));
  var pulse = q > 0 ? 1 + 0.10 * q * (0.5 + 0.5 * Math.sin(tm / 38)) : 1;
  // 换波瞬间的外扩金环 + 星点（在名牌下面/外面，不影响顶部其他 HUD）
  if (q > 0) {
    var ex = bw / 2 + (1 - q) * 62, ey = bh / 2 + (1 - q) * 28, k, ang, rad;
    ctx.save();
    rr(ctx, cx - ex, cy - ey, ex * 2, ey * 2, ey);
    ctx.strokeStyle = 'rgba(238,192,92,' + (0.62 * q) + ')';
    ctx.lineWidth = 3; ctx.stroke();
    rr(ctx, cx - ex - 9, cy - ey - 5, (ex + 9) * 2, (ey + 5) * 2, ey + 5);
    ctx.strokeStyle = 'rgba(190,58,44,' + (0.38 * q) + ')';
    ctx.lineWidth = 2; ctx.stroke();
    for (k = 0; k < 8; k++) {
      ang = k * 0.785 + 0.3; rad = 1 - q;
      var px = cx + Math.cos(ang) * (bw * 0.45 + rad * 52), py = cy + Math.sin(ang) * (bh * 0.55 + rad * 24);
      ctx.fillStyle = k % 2 ? 'rgba(248,212,124,' + (0.8 * q) + ')' : 'rgba(198,62,46,' + (0.6 * q) + ')';
      ctx.beginPath(); ctx.arc(px, py, 2.2 + (k % 3) * 0.8, 0, TWO_PI); ctx.fill();
    }
    ctx.restore();
  }
  ctx.save();
  ctx.translate(cx, cy);
  if (pulse !== 1) ctx.scale(pulse, pulse);
  // 两侧朱砂飘带
  ctx.fillStyle = isBoss ? 'rgba(116,26,22,0.95)' : 'rgba(74,24,18,0.92)';
  ctx.beginPath();
  ctx.moveTo(-bw / 2 - 17, -8); ctx.lineTo(-bw / 2, -bh / 2); ctx.lineTo(-bw / 2, bh / 2); ctx.lineTo(-bw / 2 - 17, 8); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(bw / 2 + 17, -8); ctx.lineTo(bw / 2, -bh / 2); ctx.lineTo(bw / 2, bh / 2); ctx.lineTo(bw / 2 + 17, 8); ctx.closePath(); ctx.fill();
  // 名牌主体：深朱砂底 + 金边 + 内细线
  rr(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
  ctx.fillStyle = isBoss ? 'rgba(122,28,24,0.96)' : 'rgba(82,28,20,0.94)';
  ctx.fill();
  ctx.strokeStyle = isBoss ? 'rgba(255,216,124,0.96)' : 'rgba(234,202,136,0.88)';
  ctx.lineWidth = 2.2; ctx.stroke();
  rr(ctx, -bw / 2 + 4, -bh / 2 + 4, bw - 8, bh - 8, (bh - 8) / 2);
  ctx.strokeStyle = 'rgba(255,238,190,0.30)'; ctx.lineWidth = 1; ctx.stroke();
  // 左右金菱装饰
  ovalFill(ctx, -bw / 2 + 19, 0, 4.2, 4.2, isBoss ? 'rgba(255,224,140,0.92)' : 'rgba(236,206,144,0.8)');
  ovalFill(ctx, bw / 2 - 19, 0, 4.2, 4.2, isBoss ? 'rgba(255,224,140,0.92)' : 'rgba(236,206,144,0.8)');
  this.line(ctx, label, 0, 1, fs, '#fff1cf', 'center', '#5a1a12', 'brush', 0.14);
  ctx.restore();
};

Draw.prototype.battle = function (ctx, L, game, alpha) {
  var bt = game.battle, B0 = bt.boards[0], B1 = bt.boards[1], buttons = [], i;
  // 有覆盖层（暂停/战报/说明/营帐）时，底下的棋盘和按钮只画不响应，避免挡住弹窗按钮
  var ui = game.overlay && game.overlay !== 'intro' ? [] : buttons;
  // 顶部。原版：方形深色暂停钮 + 深色毛笔馒头胶囊 + 黑墨地图名 + 第N波（32 文档事实 20–22）
  this.pauseIcon(ctx, L.pause, ui);
  this.inkPill(ctx, L.bread.x, L.bread.y, L.bread.w, L.bread.h);
  // 2026-12-21 用户第 7 条：旧版深色字画在深棕底上几乎看不清，改成亮象牙白 + 深描边、
  // 字号 32、在馒头图标右侧到胶囊右缘之间居中，让"剩余馒头"一眼可见。
  var breadNum = String(B0.gold), breadFs = 32;
  var bL = L.bread.x + L.bread.h * 1.05, bR = L.bread.x + L.bread.w - 10;
  var bText = this.g.get(breadNum, breadFs, '#fff4d8', '#1c1610', 'ui', 0.16);
  if (bText.textW > bR - bL && bText.textW > 0) breadFs = Math.max(16, Math.floor(breadFs * (bR - bL) / bText.textW));
  this.line(ctx, breadNum, (bL + bR) / 2, L.bread.y + L.bread.h / 2, breadFs, '#fff4d8', 'center', '#1c1610', 'ui', 0.16);
  this.line(ctx, bt.map.name, W / 2, L.mapNameY, 40, '#241d16', 'center', null, 'brush');
  // 2026-12-28：波次改为带底牌/金边/换波脉冲与星点的醒目名牌（原来只是一行 27 号墨字）
  this.waveHud(ctx, L, game, B0);

  // 顶部装饰：远山 + 小鹿 + 草丛剪影（原版顶栏背景点缀，32 文档事实 24）
  // 原版巨鹿顶栏右侧只有淡剪影，没有图标；上一轮自加的 cheep/staff 已移除（33 文档事实 5）
  if (!this.smooth) {
    ctx.save();
    mountain(ctx, W * 0.16, L.board.y - L.board.cell * 0.15, 260, 60, 'rgba(94,80,62,0.10)');
    mountain(ctx, W * 0.62, L.board.y - L.board.cell * 0.1, 220, 46, 'rgba(94,80,62,0.08)');
    donkeyRider(ctx, W * 0.2, L.board.y - L.board.cell * 0.34, 15, game.time / 1000);
    deer(ctx, W - 70, L.board.y - L.board.cell * 0.16, 28, 'rgba(94,80,62,0.2)');
    tuft(ctx, W * 0.72, L.board.y - L.board.cell * 0.18, 16, 'rgba(90,72,52,0.18)');
    tuft(ctx, W * 0.34, L.board.y - L.board.cell * 0.16, 12, 'rgba(90,72,52,0.15)');
    tuft(ctx, W - 34, L.board.y - L.board.cell * 0.2, 14, 'rgba(90,72,52,0.16)');
    ctx.restore();
  }
  // 棋盘
  this.board(ctx, L, game, ui, alpha);
  // v0.6.12 飞笔层：字里长出来/脱出来的兵器与飞笔，压在敌人之上、底栏 HUD 之下（见 46 号文档绘图层级）
  // 2026-12-28 WD-178：流畅模式略过逐笔骨架/函数缓动最重的飞笔层，保留命中伤害数字、图标与状态提示
  if (!this.smooth) this.strokeShots(ctx, L, game);

  // 底部：营 + 5 张征兵卡 + 居中的征兵按钮（和原版视频一致，农/练兵/撤兵收进营帐）
  this.campBtn(ctx, L.camp, ui);
  this.bench(ctx, L, game, ui);
  this.adShovelBtn(ctx, L, game, ui);
  this.summonBtn(ctx, L.summon, game, ui);
  this.activeHud(ctx, L, game, ui);

  // 拖拽影子 / 选中提示
  this.rangeRing(ctx, L, game);
  this.hints(ctx, L, game);
  this.ghost(ctx, L, game);
  this.fx(ctx, L, game);
  this.toastAndBanner(ctx, L, game);

  // 覆盖层：先记下底层按钮数量，弹窗只响应之后追加的按钮；点面板外由 game.tap 关闭弹窗
  buttons.overlayStart = buttons.length;
  if (game.overlay === 'pause') this.pausePanel(ctx, L, game, buttons);
  else if (game.overlay === 'result') this.resultPanel(ctx, L, game, buttons);
  else if (game.overlay === 'camp') this.campPanel(ctx, L, game, buttons);
  else if (game.overlay === 'help') this.help(ctx, L, game, buttons);
  else if (game.overlay === 'intro') this.intro(ctx, L, game);
  // 第 12 条：单位说明是非阻塞浮卡（不 dim、不吃按钮），选中单位时画在棋盘上方。
  if (game.unitInfoPick && !game.overlay) this.unitInfoPanel(ctx, L, game);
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
  // 原版是上行"征兵"、下行馒头+数字（33 文档事实 2）；
  // 2026-12-21 用户第 3 条要求把花费挪到同一行：征兵 + 白馒头 + 价格横向居中。
  // 馒头不够时整钮变深黑棕（禁用态，32 文档事实 25）。
  var B = game.battle.boards[0], cost = B.summonCost(), can = B.gold >= cost && !game.battle.ended;
  var h = r.h, fs = Math.round(h * 0.36), fs2 = Math.round(h * 0.30), br = h * 0.15;
  rr(ctx, r.x, r.y + h * 0.12, r.w, h * 0.88, 12);
  ctx.fillStyle = can ? '#8a5a38' : '#4a4238';
  ctx.fill();
  ctx.strokeStyle = '#2f2318';
  ctx.lineWidth = 3;
  ctx.stroke();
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
  // 同一行：用字形宽度算出整组（征兵 + 间隙 + 馒头图标 + 间隙 + 价格）的总宽再居中。
  var cy = r.y + h * 0.46;
  var gt = this.g.get('征兵', fs, '#fff2dc', 'rgba(60,30,18,0.55)', 'brush', 0.10);
  var pt = this.g.get(String(cost), fs2, '#fff2dc', null, 'ui', 0.10);
  var gap = Math.round(h * 0.14), breadW = br * 2;
  var totalW = gt.textW + gap + breadW + gap + pt.textW;
  var x = r.x + (r.w - totalW) / 2 - 5;
  this.line(ctx, '征兵', x + gt.textW + 5, cy, fs, '#fff2dc', 'right', 'rgba(60,30,18,0.55)', 'brush', 0.10);
  x += gt.textW + gap;
  bread(ctx, x + breadW / 2, cy, br);
  x += breadW + gap;
  // 2026-12-23 对齐修复：数字不再向下偏 0.34 字号，与「征兵」字块、白馒头同用一条中线
  this.dyn(ctx, String(cost), x - 5, cy + fs2 * 0.02, fs2, '#fff2dc', 'left');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'summon' });
};

// 战斗页右上角的主动技能钮（最多 2 个）：显示技能首字、冷却扇形与剩余秒数。
Draw.prototype.activeHud = function (ctx, L, game, buttons) {
  var B = game.battle.boards[0], list = B.activeSkills || [], i, a, def, r = 27;
  var top = (L.topBar ? L.topBar.y : 0) + 4;
  for (i = 0; i < list.length; i++) {
    a = list[i];
    if (!a) continue;
    def = cfg.skills.ACTIVE[a.id];
    if (!def) continue;
    var cx = W - 44 - i * 72, cy = top + 40;
    circle(ctx, cx, cy, r);
    var g = ctx.createLinearGradient(0, cy - r, 0, cy + r);
    g.addColorStop(0, '#5a4a36');
    g.addColorStop(1, '#2f261c');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#e0b24a';
    ctx.lineWidth = 3;
    ctx.stroke();
    circle(ctx, cx, cy, r * 0.82);
    ctx.strokeStyle = 'rgba(246,226,170,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    this.line(ctx, def.name.charAt(0), cx, cy - 2, 26, a.cd > 0 ? 'rgba(240,226,196,0.45)' : '#ffe9a6', 'center', '#241a10', 'kai', 0.12);
    if (a.cd > 0) {
      var p = Math.max(0, Math.min(1, a.cd / def.cd));
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r - 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.closePath();
      ctx.fillStyle = 'rgba(20,14,10,0.55)';
      ctx.fill();
      this.dyn(ctx, String(Math.ceil(a.cd * cfg.eco.tickMs / 1000)), cx, cy + 2, 20, '#f2ead8', 'center');
    }
    this.dyn(ctx, def.name.slice(0, 2), cx, cy + r + 14, 14, '#3a2f22', 'center');
    buttons.push({ x: cx, y: cy, r: r, id: 'active:' + i });
  }
};

Draw.prototype.board = function (ctx, L, game, buttons, alpha) {
  var R = L.board, bt = game.battle, map = bt.map, cols = map.cols, rows = map.rows;
  var i, c, r, cr, z, cell = R.cell, x0 = R.x, y0 = R.y, half = Math.floor(rows / 2);
  var tone = TONES[map.tone] || TONES.green;
  // 外框
  ctx.fillStyle = 'rgba(70,56,40,0.20)';
  ctx.fillRect(x0 - 6, y0 - 6, cell * cols + 12, cell * rows + 12);
  // 敌人的路径就在 8×10 棋盘里（一串 1 格宽的路径格，见 maps.js / 37 文档），不再有框外通道。

  // 格子。上半场（对手）整体更暗；放下单位后格子变白并一直保持。
  var cells0 = bt.boards[0].cells, cells1 = bt.boards[1].cells;
  for (i = 0; i < cols * rows; i++) {
    c = i % cols; r = Math.floor(i / cols);
    cr = { x: x0 + c * cell, y: y0 + r * cell, w: cell, h: cell };
    z = r < half ? cells1[i] : cells0[i];
    var own = r < half ? 1 : 0;
    var lockedHere = bt.boards[own].isLocked(i);
    // 2026-12-28 WD-180（用户原话）：锁格直接把空白格变成不可用格——和地图上其他不可用（荒地）格同一套画法；
    // 命中到位后先播放一段快速「白格 → 荒地」改变过程，然后常驻为荒地样子直到解锁。
    if (lockedHere) {
      this.wasteCell(ctx, cr);
      var lkAt = game && game.lockTrans ? game.lockTrans[own + ':' + i] : undefined;
      if (lkAt !== undefined && lkAt !== null) {
        var ldt = ((game && game.time) || 0) - lkAt;
        if (ldt >= 0 && ldt < LOCK_TRANS_MS) this.lockCellTrans(ctx, cr, ldt / LOCK_TRANS_MS);
      }
    } else if (z === 0) {
      ctx.fillStyle = '#8f7a60';
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = 'rgba(50,40,30,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
      ctx.strokeStyle = 'rgba(60,48,36,0.25)';
      seg(ctx, cr.x + 6, cr.y + cr.h * 0.58, cr.x + cr.w - 6, cr.y + cr.h * 0.58);
    } else if (z === 1) {
      this.wasteCell(ctx, cr);
    } else if (z === 4) {
      // 进攻路径格：1 格宽浅粉灰折线，玩家一眼看清敌人从哪走；规则上不可放、不可挖（见 core/board.js）
      ctx.fillStyle = PATH_FILL;
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = tone.edge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    } else if (z === 5) {
      // 斗所在格：浅粉底；斗字与红心画在格内（见 dou()）
      ctx.fillStyle = DOU_FILL;
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = tone.edge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    } else if (z === 3 || z === 2) {
      // 空白格：圆角白瓦片 + 底部投影（原版是麻将牌质感，见 32 文档事实 2）。
      // 2026-12-21 用户第 4 条：铲子挖开的格（z=2）和开局白格（z=3）必须用同一套画法，
      // 否则挖出来的格是唯一平涂色、既不显眼也不像普通空格。挖开瞬间的扩散环由 shovel fx 负责。
      ctx.fillStyle = 'rgba(60,48,36,0.18)';
      rr(ctx, cr.x + 2, cr.y + 4, cr.w - 5, cr.h - 5, cr.w * 0.12);
      ctx.fill();
      ctx.fillStyle = '#f7f2e2';
      rr(ctx, cr.x + 2, cr.y + 1, cr.w - 5, cr.h - 6, cr.w * 0.12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,56,40,0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // 2026-12-29 新版被动战格：我方开局随机白格上标一个“速/攻”小圆标。
      if (own === 0 && bt.boards[0].buffCells && bt.boards[0].buffCells[i]) {
        var buffT = bt.boards[0].buffCells[i], bcx = cr.x + cr.w * 0.78, bcy = cr.y + cr.h * 0.24;
        ctx.fillStyle = buffT === 'spd' ? '#2f6f9a' : '#a3482f';
        ctx.beginPath();
        ctx.arc(bcx, bcy, cr.w * 0.20, 0, Math.PI * 2);
        ctx.fill();
        this.line(ctx, buffT === 'spd' ? '速' : '攻', bcx, bcy - 1, cr.w * 0.24, '#fff6e2', 'center', null, 'kai', 0.1);
      }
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
  // 路径入口角落的墨色花丛：我方入口 r9c0（左下角）、对手入口 r0c7（右上角），原版参考图两处对称
  inkBush(ctx, x0 + cell * 0.08, y0 + cell * rows - cell * 0.06, cell * 0.34, 'rgba(58,48,38,0.72)');
  inkBush(ctx, x0 + cell * cols - cell * 0.08, y0 + cell * 0.06, cell * 0.34, 'rgba(58,48,38,0.72)');
  // 行军方向箭头：画在棋盘内入口格（r9c0 向上、r0c7 向下），要在格子填色之后画，否则会被盖住
  this.arrows(ctx, R, 0);
  this.arrows(ctx, R, 1);

  // 点击整块棋盘
  buttons.push({ x: x0, y: y0, w: cell * cols, h: cell * rows, id: 'board', cell: true });

  // 单位（先下后上，避免遮挡）
  this.units(ctx, L, game, 0);
  this.units(ctx, L, game, 1);
  // 敌人
  this.enemies(ctx, L, game, 0, alpha);
  this.enemies(ctx, L, game, 1, alpha);
  // 2026-12-24 马超专武「拒敌枪阵」：阵位三杆金枪来回穿刺（玩家看不到枪兵）
  this.spearArrays(ctx, L, game);
  // v0.6.26：敌将掉落的武器碎片（压在我方/对手敌人之上，便于点击）
  this.drops(ctx, L, game, alpha);
  // 2026-12-27 敌方技能天气/断粮/黄天半场提示（画在单位与敌人之上、斗之下，不遮挡操作）
  this.weather(ctx, R, game);
  // 角落的斗
  this.dou(ctx, R, game, 0);
  this.dou(ctx, R, game, 1);
};

// 2026-12-28 WD-180：荒地格（不可用格）的统一画法——地图荒地与被「锁格」封住的格子共用，
// 保证锁定后和其他不可用格完全一样（土黄底 + 细框 + 草簇）。
Draw.prototype.wasteCell = function (ctx, cr) {
  ctx.fillStyle = WASTE;
  ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
  ctx.strokeStyle = 'rgba(70,56,40,0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
  tuft(ctx, cr.x + cr.w * 0.28, cr.y + cr.h * 0.68, cr.h * 0.16, 'rgba(90,72,52,0.35)');
};

// 2026-12-28 WD-180：锁格命中到位后的快速改变过程（q=0..1，约 280ms）：
// 先白闪 + 蓝灰冲击环/土屑，再让白格残影缩小淡出，露出底下的荒地（不可用格）。
Draw.prototype.lockCellTrans = function (ctx, cr, q) {
  var x = cr.x, y = cr.y, w = cr.w, h = cr.h, s = Math.min(w, h), cx = x + w * 0.5, cy = y + h * 0.5, a, sc, k2, ang2, dist2, rq;
  ctx.save();
  // ① 白格残影原地缩小淡出（给“格子被改变”的过程感；与锁格前白瓦片同一造型）
  a = Math.max(0, 1 - q);
  if (a > 0.01) {
    sc = 1 - 0.16 * q;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
    ctx.globalAlpha *= a;
    ctx.fillStyle = '#f7f2e2';
    rr(ctx, x + 2, y + 1, w - 5, h - 6, w * 0.12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,56,40,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
  // ② 命中前 25% 白闪
  if (q < 0.25) {
    ctx.fillStyle = 'rgba(255,255,255,' + (0.55 * (1 - q / 0.25)) + ')';
    rr(ctx, x + 2, y + 1, w - 5, h - 6, w * 0.12);
    ctx.fill();
  }
  // ③ 蓝灰冲击环 + 四散土屑（和「锁格」铁链色呼应）
  if (q < 0.85) {
    rq = q / 0.85;
    ctx.strokeStyle = 'rgba(120,150,184,' + (0.85 * (1 - rq)) + ')';
    ctx.lineWidth = Math.max(2, s * 0.055 * (1 - rq * 0.5));
    rr(ctx, x + w * (0.06 + rq * 0.18), y + h * (0.06 + rq * 0.18), w * (0.88 - rq * 0.36), h * (0.88 - rq * 0.36), w * 0.10);
    ctx.stroke();
    for (k2 = 0; k2 < 6; k2++) {
      ang2 = k2 * TWO_PI / 6 + 0.3;
      dist2 = s * (0.20 + rq * 0.34);
      ctx.fillStyle = k2 % 2 ? 'rgba(183,159,134,' + (0.9 * (1 - rq)) + ')' : 'rgba(120,150,184,' + (0.75 * (1 - rq)) + ')';
      circle(ctx, cx + Math.cos(ang2) * dist2, cy + Math.sin(ang2) * dist2 * 0.82, Math.max(1.2, s * 0.055 * (1 - rq * 0.6)));
      ctx.fill();
    }
  }
  ctx.restore();
};

// 2026-12-27 半场天气与减益提示：
//   降雨：该半场淡蓝雨幕 + 斜向雨丝 + 顶缘小乌云（持续 rainTicks）
//   断粮：该半场角落粮袋打红叉（持续 famineTicks）
//   黄天：该半场很淡的金色雾气 + 飘动黄符点（持续 htTicks，敌兵脚下金线见 enemies）
Draw.prototype.weather = function (ctx, R, game) {
  var bt = game && game.battle, cell = R.cell, cols = bt && bt.map ? bt.map.cols : 8, rows = bt && bt.map ? bt.map.rows : 10, half = Math.floor(rows / 2);
  var tm = ((game && game.time) || 0) / 1000, bi, B, top, hgt, i, x, y, rxp, ryp, w = cell * cols;
  if (!bt || !bt.boards) return;
  for (bi = 0; bi < 2; bi++) {
    B = bt.boards[bi];
    if (!B) continue;
    top = bi === 1 ? R.y : R.y + half * cell;
    hgt = half * cell;
    if (B.rainTicks > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(58,92,128,0.15)';
      ctx.fillRect(R.x, top, w, hgt);
      // 顶部乌云
      ctx.fillStyle = 'rgba(64,78,96,0.30)';
      for (i = 0; i < 5; i++) {
        circle(ctx, R.x + cell * (1.1 + i * 1.42), top + cell * 0.26 + (i % 2) * cell * 0.10, cell * (0.42 + (i % 2) * 0.10));
        ctx.fill();
      }
      // 斜雨丝（确定性位置，随 time 下落）
      ctx.strokeStyle = 'rgba(196,226,248,0.55)';
      ctx.lineWidth = Math.max(1.2, cell * 0.022);
      ctx.lineCap = 'round';
      for (i = 0; i < 26; i++) {
        rxp = R.x + ((i * 0.618 + 0.07) % 1) * w;
        ryp = top + ((i * 0.37 + tm * 0.85) % 1) * hgt;
        seg(ctx, rxp, ryp, rxp - cell * 0.16, ryp + cell * 0.42);
      }
      ctx.restore();
    }
    if (B.famineTicks > 0) {
      // 断粮：粮袋 + 红叉（角落小图标，不弹窗）
      var fx = R.x + cell * 0.62, fy = bi === 0 ? top + hgt - cell * 0.62 : top + cell * 0.62;
      ctx.save();
      ctx.fillStyle = 'rgba(250,244,230,0.92)';
      rr(ctx, fx - cell * 0.34, fy - cell * 0.34, cell * 0.68, cell * 0.68, cell * 0.10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(92,70,42,0.85)';
      ctx.lineWidth = Math.max(1.5, cell * 0.03);
      ctx.stroke();
      ctx.fillStyle = '#8a6a3a';
      ctx.beginPath();
      ctx.arc(fx, fy + cell * 0.04, cell * 0.20, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#6b4a26';
      rr(ctx, fx - cell * 0.10, fy - cell * 0.24, cell * 0.20, cell * 0.10, 2);
      ctx.fill();
      ctx.strokeStyle = '#c0392b';
      ctx.lineWidth = Math.max(2.2, cell * 0.055);
      ctx.lineCap = 'round';
      seg(ctx, fx - cell * 0.24, fy - cell * 0.24, fx + cell * 0.24, fy + cell * 0.24);
      seg(ctx, fx + cell * 0.24, fy - cell * 0.24, fx - cell * 0.24, fy + cell * 0.24);
      ctx.restore();
      this.dyn(ctx, '粮', fx, fy + cell * 0.05, Math.round(cell * 0.22), '#f6ead2', 'center');
    }
    if (B.htTicks > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(217,166,60,' + (0.07 + 0.03 * Math.abs(Math.sin(tm * 4))) + ')';
      ctx.fillRect(R.x, top, w, hgt);
      // 飘动黄符点
      for (i = 0; i < 10; i++) {
        x = R.x + ((i * 0.417 + 0.11) % 1) * w;
        y = top + (((i * 0.29 + tm * 0.35) % 1)) * hgt;
        ctx.fillStyle = 'rgba(240,204,96,' + (0.35 + 0.2 * Math.abs(Math.sin(tm * 3 + i))) + ')';
        rr(ctx, x - cell * 0.05, y - cell * 0.075, cell * 0.10, cell * 0.15, 1);
        ctx.fill();
      }
      ctx.restore();
    }
  }
};

// 2026-12-24 马超专武「拒敌枪阵」：规则层有一个枪阵实体（3 名与马超同级的枪兵），
// 玩家看不到枪兵，只画三杆枪朝迎面敌人来回穿刺；敌人越过后规则层不再攻击。
Draw.prototype.spearArrays = function (ctx, L, game) {
  // 2026-12-25 用户确认设计图落地（马超专武·拒敌枪阵，规则不变）：
  // 三杆枪横向 ±0.38 格锋矢阵、破土 200ms 起身、四段穿刺节奏（后收 150ms→疾刺 40ms→停顶 65ms→收回 145ms，
  // 对齐枪兵冷却周期；Lv3 = 400ms，Lv5 更快按同比例压缩）、前冲最多 0.78 格；周期取自真实命中节拍 a.cdMax。
  // 逐帧画法与 .workbuddy/shots/machao-overlay.js 设计预览一一对应。
  var bt = game.battle, R = L.board, cell = R.cell, tickMs = cfg.eco.tickMs;
  var bi, arr, i, j, a, ax, ay, ux, uy, perpX, perpY, ext, hold, alpha, age, ageMs, periodTicks, periodMs, k, elapsedMs, m;
  var emerge, backOff, pushOff, tailX, tailY, sAng, lenNow, dxA, dyA, tipX, tipY, aT, baseA;
  var slots, sl, fx, fy, ra, dp, dx, dy;
  if (!bt || !bt.boards) return;
  function eo(v) { v = v < 0 ? 0 : (v > 1 ? 1 : v); return 1 - (1 - v) * (1 - v); }
  function eio(v) { v = v < 0 ? 0 : (v > 1 ? 1 : v); return v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2; }
  function cl01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  slots = [
    { perp: -0.38, back: -0.78, len: cell * 0.92 }, // 左翼枪
    { perp: 0,     back: -0.62, len: cell * 1.00 }, // 前锋中枪
    { perp: 0.38,  back: -0.78, len: cell * 0.92 }  // 右翼枪
  ];
  for (bi = 0; bi < 2; bi++) {
    arr = bt.boards[bi] && bt.boards[bi].spearArrays ? bt.boards[bi].spearArrays : null;
    if (!arr) continue;
    for (i = 0; i < arr.length; i++) {
      a = arr[i];
      if (!a || a.ticks <= 0) continue;
      ax = layout.px(R, a.x); ay = layout.py(R, a.y);
      ux = -(a.dx || 0); uy = -(a.dy || 0);
      if (!ux && !uy) ux = -1;
      perpX = -uy; perpY = ux; // 垂直于路径方向（横向）
      age = (a.maxTicks || 100) - a.ticks;
      ageMs = age * tickMs;
      alpha = 1;
      if (age < 4) alpha *= Math.max(0, age) / 4;
      if (a.ticks < 8) alpha *= a.ticks / 8;
      periodTicks = Math.max(1, a.cdMax || a.stabDur || 8);
      periodMs = periodTicks * tickMs;
      // 距上一次命中帧的真实毫秒数（a.cd 在命中帧重置为周期，之后每 tick 减 1；cd=0 表示射程内没有可打的敌人 → 收枪待机）
      elapsedMs = a.cd > 0 ? (periodTicks - a.cd) * tickMs : 0;
      m = elapsedMs >= periodMs / 2 ? elapsedMs - periodMs : elapsedMs;
      k = periodMs / 400;
      ext = 0; hold = false;
      if (ageMs >= 250 && a.cd > 0) {
        if (m >= -150 * k && m < 0) {
          ext = -0.38 * eio((m + 150 * k) / (150 * k));       // 后收蓄势 0.15 格（按周期同比例）
        } else if (m >= 0 && m < 40 * k) {
          ext = -0.38 + 1.38 * eo(m / (40 * k));               // 疾刺 40ms
        } else if (m >= 40 * k && m < 105 * k) {
          ext = 1.0; hold = true;                              // 停顶 65ms
        } else if (m >= 105 * k && m < 200 * k) {
          ext = 1.0 - eio((m - 105 * k) / (145 * k));          // 收回
        }
      }
      ctx.save();
      ctx.globalAlpha *= alpha;
      baseA = ctx.globalAlpha;
      // ① 阵地淡金双环（我方阵地提示，低调金线，无文字）；20ms 起 180ms 淡入
      if (ageMs >= 20) {
        ra = cl01(ageMs / 180);
        ctx.save();
        ctx.strokeStyle = '#dca72b'; ctx.lineWidth = Math.max(1.4, cell * 0.024);
        ctx.globalAlpha = baseA * 0.36 * ra;
        ctx.beginPath(); ctx.ellipse(ax, ay, cell * 0.50 * (1.2 - 0.2 * ra), cell * 0.34 * (1.2 - 0.2 * ra), 0, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = baseA * 0.28 * ra;
        ctx.beginPath(); ctx.ellipse(ax, ay, cell * 0.38, cell * 0.24, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      // ② 破土召唤尘点（0~340ms）
      if (ageMs < 340) {
        dp = ageMs / 340;
        ctx.save();
        for (j = 0; j < 12; j++) {
          dx = (j % 2 ? 1 : -1) * cell * (0.14 + (j % 5) * 0.075) * eo(Math.min(1, dp * 1.8));
          dy = -cell * (0.35 + (j % 3) * 0.1) * Math.sin(dp * Math.PI) + cell * 0.2 * dp;
          ctx.globalAlpha = baseA * (1 - dp) * 0.85;
          ctx.fillStyle = j % 3 === 0 ? '#ffe08a' : '#8d6b40';
          ctx.beginPath(); ctx.arc(ax + dx, ay + dy, Math.max(0.1, cell * (j % 3 === 0 ? 0.018 : 0.026)), 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      // ③ 三杆金枪：横向间距 0.38 格完全分开；收回时立在阵后干净区，刺出时猛冲向迎面敌群
      fx = ax + ux * cell * 1.15; fy = ay + uy * cell * 1.15; // 汇合点（迎面敌群）
      emerge = ageMs < 200 ? eo(ageMs / 200) : 1;              // 破土升起
      for (j = 0; j < slots.length; j++) {
        sl = slots[j];
        backOff = sl.back * cell - (1 - emerge) * cell * 0.9;
        pushOff = ext * 0.78 * cell;                            // 疾刺前冲最多 0.78 格
        tailX = ax + perpX * sl.perp * cell + ux * (backOff + pushOff);
        tailY = ay + perpY * sl.perp * cell + uy * (backOff + pushOff);
        sAng = Math.atan2(fy - tailY, fx - tailX);              // 指向汇合点（左右枪微向内聚，永不互相重叠）
        lenNow = sl.len * (0.65 + 0.35 * emerge);
        dxA = Math.cos(sAng); dyA = Math.sin(sAng);
        if (ext > 0.1 && ageMs >= 200) {
          this.sk.mcTrail(ctx, tailX + dxA * (lenNow + cell * 0.12), tailY + dyA * (lenNow + cell * 0.12), sAng, lenNow * 0.9, lenNow * 0.26, Math.min(1, ext) * 0.85);
        }
        aT = ageMs < 60 ? ageMs / 60 : 1;
        this.sk.drawWeapon(ctx, 'goldSpear', tailX, tailY, sAng, lenNow, { gold: true, alpha: aT, scale: 1, cell: cell, glow: j === 1 || ext > 0.3 });
        if (hold) {
          tipX = tailX + dxA * lenNow; tipY = tailY + dyA * lenNow;
          this.sk.mcHitBurst(ctx, tipX, tipY, 0.25, 0.5, cell); // 枪尖刺中小金爆
        }
      }
      ctx.restore();
    }
  }
};

Draw.prototype.arrows = function (ctx, R, side) {
  // 入口格里的两只折线箭头（原版 big0070 实测：实色朱红带墨边 + 淡红拖尾）。
  // 路径在 8×10 棋盘里：side 0 = 我方路径入口 r9c0（向上走），side 1 = 对手路径入口 r0c7（向下走）。
  var cell = R.cell;
  var cx = side === 0 ? R.x + cell * 0.5 : R.x + R.w - cell * 0.5;
  var cy = side === 0 ? R.y + R.h - cell * 0.5 : R.y + cell * 0.5;
  var w = cell * 0.46, h = cell * 0.20, lw = Math.max(2.5, cell * 0.08);
  // 亮箭头朝行进方向前移 0.12 格，淡红拖尾在后面 0.14 格
  var offs = [cell * 0.12, cell * 0.14], cols = ['#cf4a36', 'rgba(190,70,58,0.42)'], i, yy;
  for (i = 0; i < offs.length; i++) {
    yy = side === 0 ? cy - offs[i] : cy + offs[i];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (side === 0) {
      ctx.moveTo(cx - w / 2, yy + h / 2);
      ctx.lineTo(cx, yy - h / 2);
      ctx.lineTo(cx + w / 2, yy + h / 2);
    } else {
      ctx.moveTo(cx - w / 2, yy - h / 2);
      ctx.lineTo(cx, yy + h / 2);
      ctx.lineTo(cx + w / 2, yy - h / 2);
    }
    if (i === 0) {
      ctx.strokeStyle = 'rgba(58,42,32,0.85)';
      ctx.lineWidth = lw + Math.max(1.5, cell * 0.04);
      ctx.stroke();
    }
    ctx.strokeStyle = cols[i];
    ctx.lineWidth = i === 0 ? lw : lw * 0.85;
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

// ===== 2026-12-26 v3 名字施法（77 号文档 3.1：放技能时名字上看得出来） =====
// 只给 13 位 v3 武将用（已确认 6 位保持各自已确认的画面）。time t = 距离技能出手的毫秒：
//   0–380ms 名字字亮品阶色光晕；0–460ms 外框闪一圈品阶色；60–620ms 一圈光从卡边向外扩 0.55 格后淡去；
//   0–500ms 名字里指定的字做与技能含义对应的动作（见 CAST_POSE）。
var CAST_POSE = {
  lvbu: 1, dianwei: 2, zhangliao: 3, lvmeng: 4, lidian: 5, huanggai: 6, zhangbao: 7,
  zhanghe: 8, guanping: 9, guanxing: 10, masu: 11, huangzu: 12, mazhong: 13
};
// k = 第几个字（0 姓 / 1 名）。返回 { glowA, dx, dy（毫格）, rot, sx, sy, color }；不是 v3 武将返回 null。
function castCharFx(cast, k, hid) {
  var t = cast.t, pose = CAST_POSE[hid], out, env, p;
  if (!pose) return null;
  out = { glowA: t < 380 ? 1 - t / 380 : 0, dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, color: '' };
  if (t >= 500) return out;
  env = t < 120 ? strokeGeom.easeOut(t / 120) : (t < 360 ? 1 : 1 - strokeGeom.easeIn((t - 360) / 140));
  p = env;
  if (pose === 1) { if (k === 0) out.dy = -Math.sin(clamp01(t / 420) * Math.PI) * 170; else out.rot = -0.12 * p; }                         // 吕布：吕跃起、布前倾
  else if (pose === 2) out.dy = -Math.sin(clamp01(t / 420) * Math.PI) * 150;                                                          // 典韦：两字一起上跃
  else if (pose === 3) { if (k === 1) out.dy = -Math.sin(clamp01(t / 460) * Math.PI) * 170; else out.sx = 1 + 0.04 * p; }              // 张辽：辽字一跃当领骑
  else if (pose === 4) { if (k === 1) { out.color = '#eef6ff'; out.sx = out.sy = 1 + 0.06 * p; } }                                     // 吕蒙：蒙字染成白衣
  else if (pose === 5) { if (k === 0) out.rot = 0.10 * Math.sin(clamp01(t / 460) * Math.PI); else out.dy = 60 * Math.sin(clamp01(t / 300) * Math.PI); }   // 李典：李后仰前压、典一顿
  else if (pose === 6) { if (k === 1) { out.color = '#e8503a'; out.sx = out.sy = 1 + 0.16 * p; } else out.dy = -8 * p; }                // 黄盖：盖字烧成火红并鼓起
  else if (pose === 7) { if (k === 0) { out.sx = 1 + 0.10 * p; out.dx = Math.sin(t / 26) * 6 * p; } else out.dx = -120 * p; }            // 张苞：张一吼、苞前冲
  else if (pose === 8) { if (k === 1) out.rot = Math.PI * 2 * strokeGeom.easeInOut(clamp01(t / 460)); }                                 // 张郃：郃字原地转一圈
  else if (pose === 9) { if (k === 1) { out.dy = 100 * p; out.sy = 1 - 0.14 * p; } }                                                   // 关平：平字往下一压
  else if (pose === 10) { if (k === 1) out.dx = -140 * p; }                                                                             // 关兴：兴字向前一扑
  else if (pose === 11) { if (k === 1) out.sx = 1 - 0.20 * p; }                                                                         // 马谡：谡字横向一收
  else if (pose === 12) { if (k === 0) { out.dy = 80 * p; out.sy = 1 - 0.08 * p; } else out.rot = 0.06 * p; }                          // 黄祖：祖字沉腰拉弓
  else if (pose === 13) { if (k === 1) out.dy = 45 * (0.5 + 0.5 * Math.cos(t * Math.PI * 2 / 100)) * p; else out.dx = -10 * p; }        // 马忠：忠字一箭一顿
  return out;
}
function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
// 名字字的品阶色光晕：字后面一圈柔光（径向渐变；环境没有渐变时退回实心淡圆）
Draw.prototype.castGlow = function (ctx, gx, gy, gr, htier, a) {
  if (a <= 0.01 || gr <= 0) return;
  ctx.save();
  ctx.globalAlpha *= 0.55 * a;
  if (ctx.createRadialGradient) {
    var gg = ctx.createRadialGradient(gx, gy, 1, gx, gy, gr);
    gg.addColorStop(0, htier ? htier.ring : 'rgba(255,214,74,0.92)');
    gg.addColorStop(0.55, htier ? htier.glow : '#f2c23e');
    gg.addColorStop(1, 'rgba(255,244,200,0)');
    ctx.fillStyle = gg;
  } else ctx.fillStyle = htier ? htier.ring : 'rgba(255,214,74,0.9)';
  ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
};

Draw.prototype.units = function (ctx, L, game, bi) {
  var B = game.battle.boards[bi], R = L.board, cell = R.cell, i, u, cr, cols = B.map.cols;
  for (i = 0; i < B.cellUnit.length; i++) {
    u = B.cellUnit[i];
    if (!u || u.cell !== i) continue;
    cr = this.unitRect(R, u, cols);
    // 2026-12-28 WD-175：刚被技能命中时整块字牌向上弹一下（hitPop 8 帧递减，只影响画面）
    var pcr = cr, pop = u.hitPop || 0;
    if (pop > 0) pcr = { x: cr.x, y: cr.y - Math.sin((pop / 8) * Math.PI) * cell * 0.42, w: cr.w, h: cr.h };
    this.unitTile(ctx, pcr, u, game, bi);
    // 2026-12-27 敌方技能施加的状态提示：封印 / 混乱 / 击晕 / 火攻；WD-175 增加受击白闪与降雨攻速降低
    // 2026-12-28 WD-179：任何状态（含强化 buff、擂鼓助威）都要有标识，点击可看详情
    if (u.seal || (u.chaosTicks || 0) > 0 || (u.stunTicks || 0) > 0 || (u.fireTicks || 0) > 0 || pop > 0 ||
        (u.buffTicks || 0) > 0 || (B.rainTicks || 0) > 0 || (B.hasteTicks || 0) > 0) {
      this.unitStatus(ctx, pcr, u, game, bi);
    }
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

// 2026-12-23 v0.6.25：读取单位技能释放进度（只读规则数据，不改任何状态）。
// 进度 = 已命中次数 u.hits / 触发所需次数 skill.every；无技能返回 null（不填充背景）。
Draw.prototype.skillProgress = function (u, game, bi) {
  var B = game && game.battle && game.battle.boards ? game.battle.boards[bi] : null, st, sk, hits;
  if (!B || !u) return null;
  if (u.kind !== 'hero' && !(u.kind === 'troop' && typeof u.hits === 'number')) return null;
  st = battleMod.unitStats(game.battle.cfg, u, B.mods, B.talents);
  sk = st && st.skill;
  if (!sk || !(sk.every > 0)) return null;
  hits = Math.max(0, Math.min(sk.every, u.hits || 0));
  return { every: sk.every, hits: hits, ratio: hits / sk.every, ready: hits >= sk.every - 1 };
};

// 2026-12-27 用户第 1/2 条：界面统一用"攻速"（每秒攻击次数 = 20 帧/秒 ÷ 间隔帧数，两位小数，同原版详情面板"攻速: 1.95"）
function atkSpeedText(cdTicks) { return (20 / Math.max(1, cdTicks)).toFixed(2); }
Draw.prototype.unitTile = function (ctx, cr, u, game, bi) {
  var ext = u.ext || 1, k, n, sub, ch, hero = u.kind === 'hero' ? cfg.units.HEROES[u.hero] : null;
  // v0.6.17：白格、等级数字、武将框、武将名字一律固定不动（不再整块棋子平移 pose）；
  // 攻击期只让兵种字的字形本体动作，且始终使用与静态完全相同的系统行楷字图（不再调用骨架 sk.draw 画字身）。
  var ga = null, gs = null, bs = null;
  if ((u.kind === 'troop' || u.kind === 'hero') && game && game.glyphAnim) {
    ga = game.glyphAnim(bi, u.cell);
    if (ga) {
      gs = strokeGeom.glyphState(ga, ga.t);
      bs = strokeGeom.bodyState(ga, ga.t);
    }
  }
  // 原版武将不是一张宽牌：每个字保留在各自的白格上、整组包一圈框（颜色按品阶：5★金 / 4★青菁 / 3★紫）
  var htier = hero ? heroTier(hero.quality) : null;
  var hInk = htier ? htier.dark : '#b8862a';
  // 技能释放进度：先铺白格，再把进度填充压在白格之上、字与兵器之下
  var sp = this.skillProgress(u, game, bi);
  var spColor = hero ? (SKILL_FILL[hero.quality] || SKILL_FILL.gold) : SKILL_FILL.gold;
  // 2026-12-26 v3 名字施法：这个格子的武将正在放主动技能（见 game.js castFxOf）
  var castF = hero && game && game.castFxOf ? game.castFxOf(bi, u.cell) : null, cCell = u.dir === 1 ? cr.w : cr.h;
  n = hero ? ext : 1;
  for (k = 0; k < n; k++) {
    if (u.dir === 1) sub = { x: cr.x, y: cr.y + k * (cr.h / n), w: cr.w, h: cr.h / n };
    else sub = { x: cr.x + k * (cr.w / n), y: cr.y, w: cr.w / n, h: cr.h };
    this.whiteTile(ctx, sub);
  }
  if (sp && sp.ratio > 0) {
    for (k = 0; k < n; k++) {
      if (u.dir === 1) sub = { x: cr.x, y: cr.y + k * (cr.h / n), w: cr.w, h: cr.h / n };
      else sub = { x: cr.x + k * (cr.w / n), y: cr.y, w: cr.w / n, h: cr.h };
      var insF = 3, ixF = sub.x + insF, iyF = sub.y + insF, iwF = sub.w - insF * 2, ihF = sub.h - insF * 2;
      var fhF = ihF * sp.ratio, wyF = iyF + ihF - fhF;
      if (fhF <= 0) continue;
      ctx.save();
      rr(ctx, ixF, iyF, iwF, ihF, Math.max(4, sub.w * 0.08));
      ctx.clip();
      ctx.fillStyle = spColor.base;
      ctx.fillRect(ixF, wyF, iwF, fhF + 2);
      // 液面亮边（静态波浪，不抢字身）
      ctx.strokeStyle = spColor.hi;
      ctx.lineWidth = Math.max(2, sub.w * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ixF - 2, wyF + 2);
      ctx.quadraticCurveTo(ixF + iwF * 0.28, wyF - 5, ixF + iwF * 0.52, wyF + 1);
      ctx.quadraticCurveTo(ixF + iwF * 0.78, wyF + 6, ixF + iwF + 2, wyF);
      ctx.stroke();
      ctx.restore();
    }
  }
  for (k = 0; k < n; k++) {
    if (u.dir === 1) sub = { x: cr.x, y: cr.y + k * (cr.h / n), w: cr.w, h: cr.h / n };
    else sub = { x: cr.x + k * (cr.w / n), y: cr.y, w: cr.w / n, h: cr.h };
    ch = hero ? hero.name.charAt(k) : '';
    if (hero) {
      // 金色名字字（2026-12-23 v0.6.21：逐将普攻时字身做小幅受力动作，白格/金框/等级/名字布局不动）
      // 2026-12-26 v3 名字施法（77 号文档 3.1）：放主动技能时名字字亮品阶色光晕并做与技能对应的动作（只给 13 位 v3 武将）
      var hSize = Math.round(sub.h * 0.52), cpf = castF ? castCharFx(castF, k, u.hero) : null;
      if (cpf && (cpf.dx || cpf.dy || cpf.rot || cpf.sx !== 1 || cpf.sy !== 1 || cpf.glowA > 0.01)) {
        var hCellC = Math.min(sub.w, sub.h);
        ctx.save();
        this.clipBox(ctx, sub.x, sub.y, sub.w, sub.h);
        if (cpf.glowA > 0.01) this.castGlow(ctx, sub.x + sub.w / 2, sub.y + sub.h / 2, hCellC * 0.56, htier, cpf.glowA);
        ctx.translate(sub.x + sub.w / 2 + cpf.dx / 1000 * hCellC, sub.y + sub.h / 2 + cpf.dy / 1000 * hCellC);
        if (cpf.rot) ctx.rotate(cpf.rot);
        if (cpf.sx !== 1 || cpf.sy !== 1) ctx.scale(cpf.sx, cpf.sy);
        this.line(ctx, ch, 0, 0, hSize, cpf.color || hInk);
        ctx.restore();
      } else if (bs && (bs.dx || bs.dy || bs.rot || bs.scaleX !== 1 || bs.scaleY !== 1)) {
        var hCell = Math.min(sub.w, sub.h);
        ctx.save();
        // 源格硬裁切：字身动作不越出自己的白格
        this.clipBox(ctx, sub.x, sub.y, sub.w, sub.h);
        ctx.translate(sub.x + sub.w / 2 + (bs.dx || 0) / 1000 * hCell, sub.y + sub.h / 2 + (bs.dy || 0) / 1000 * hCell);
        if (bs.rot) ctx.rotate(bs.rot);
        if (bs.scaleX !== 1 || bs.scaleY !== 1) ctx.scale(bs.scaleX || 1, bs.scaleY || 1);
        this.line(ctx, ch, 0, 0, hSize, hInk);
        ctx.restore();
      } else {
        // 2026-12-26 v3（77 号文档 3.3）：名字字各在自己白格的正中（原来整体左移 9% 给右上角等级徽章让位，现改回居中）
        if (cpf && cpf.glowA > 0.01) this.castGlow(ctx, sub.x + sub.w / 2, sub.y + sub.h / 2, Math.min(sub.w, sub.h) * 0.56, htier, cpf.glowA);
        this.line(ctx, ch, sub.x + sub.w / 2, sub.y + sub.h / 2, hSize, hInk);
      }
    } else if (u.kind === 'char') {
      this.line(ctx, u.ch, sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.62), '#b8862a');
    } else if (u.kind === 'troop') {
      // v0.6.15：静态兵种字用行楷（华文行楷，退回楷体）且不加粗——保留笔锋，不再糊成墨团。
      // v0.6.17：攻击期也不换字体——同一张系统行楷字图做平移/旋转/缩放/切片弯曲；
      // 枪木旁、锤钅旁离格时用同一张字图裁切，骑字按一手抽帧保持不动。
      ch = cfg.units.TROOPS[u.type].char;
      if (u.type === 'nu') {
        // 2026-12-27 弩兵（80 号设计 HTML 严格对齐）：静态整字「弩」；攻击期上半「奴」留守、下半「弓」缺笔叫出轻弩/弩车
        if (ga && (ga.kind === 'nuLight' || ga.kind === 'nuHeavy')) this.nuTile(ctx, sub, u, ga);
        else this.line(ctx, ch, sub.x + sub.w / 2, sub.y + sub.h / 2, Math.round(sub.h * 0.66), INK, 'center', null, 'troop');
      } else if (bs && gs) {
        this.troopGlyph(ctx, u.type, ch, sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.66), bs, gs, Math.min(sub.w, sub.h));
      } else {
        this.line(ctx, ch, sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.66), INK, 'center', null, 'troop');
      }
      // 弓（定稿）：墨弦 V 形 + 搭箭必须画在白格/字身之上，否则会被字格盖住
      if (u.type === 'gong' && ga && gs && gs.warp > 0.001) {
        var tlg = strokeGeom.timelineOf('bowWarp'), ttg = ga.t - (ga.delay || 0);
        var angG = Math.atan2(ga.y2 - ga.y1, ga.x2 - ga.x1);
        this.sk.drawBowString(ctx, sub.x + sub.w / 2, sub.y + sub.h * 0.46, angG, sub.w, gs.warp, ttg < tlg.pullEnd, 1);
      }
      // 骑字格在攻击期做骑马动作时，给字格描一圈脉动金边（白格/等级不移动）
      if (u.type === 'qi' && bs && gs && (bs.ride > 0 || bs.rideLift > 0 || bs.rideLand > 0)) {
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.25 * Math.abs(bs.rideBob || bs.rideLand || bs.rideLift || 0);
        ctx.strokeStyle = '#f2c23e';
        ctx.lineWidth = Math.max(2.5, sub.w * 0.035);
        rr(ctx, sub.x + 3, sub.y + 3, sub.w - 6, sub.h - 6, sub.w * 0.1);
        ctx.stroke();
        ctx.restore();
      }
    } else if (u.kind === 'farmer') {
      this.line(ctx, '农', sub.x + sub.w / 2, sub.y + sub.h * 0.46, Math.round(sub.h * 0.55), '#6a5a3a');
    }
    // 2026-12-23：去掉原先每格右上角的固定小撇（会和等级数字抢位置、被误认成顿号）；
    // 右上角只保留清晰的等级数字，统一放在框内。
  }
  // 武将整组金框 + 常驻左侧兵器
  if (hero) {
    // 2026-12-23 用户铁律：兵器必须始终显示在武将左侧，不能等敌人进入攻击范围才出现，
    // 也不允许出现在右侧。外形取实际装备武器的 look，主色取武将品阶色（5★金/4★青/3★紫）。
    var hwId = u.weapon;
    if (hwId && typeof hwId === 'object') hwId = hwId.id;
    var hwDef = (hwId && cfg.units.WEAPONS[hwId]) || cfg.units.WEAPONS[hero.weapon] || null;
    var hLook = (hwDef && hwDef.look) || 'jian';
    var hUnitPx = u.dir === 1 ? Math.min(cr.w, cr.h / ext) : Math.min(cr.w / ext, cr.h);
    // 2026-12-24 用户纠错：武将普攻播放期间不要同时显示卡片左侧的常驻小剑（否则画面上会出现第二把没动的短剑，
    // 和挥出去的攻击剑叠成两把武器）。攻击动画本身已经画了剑，所以本格有进行中的 ha_ 普攻分镜时跳过常驻兵器；
    // 待机/没有普攻时仍然保留“兵器常驻左侧”的铁律。
    var heroAttacking = false;
    if (game && game.anims) {
      for (var hiW = 0; hiW < game.anims.length; hiW++) {
        var anW = game.anims[hiW];
        if (anW && anW.b === bi && anW.c === u.cell && anW.kind && anW.kind.indexOf('ha_') === 0 &&
            anW.t >= 0 && anW.t < anW.dur) { heroAttacking = true; break; }
      }
    }
    if (!heroAttacking) {
      // 2026-12-25 黄忠·落日弓（74 号设计图）：待机弓挂在卡左缘外、朝左，不压「黄」字；
      // 长度与姿势同普攻/贯日箭起手，避免待机与出手出现两把不同款式的弓。
      if (hLook === 'luoriBow') {
        this.sk.drawWeapon(ctx, 'luoriBow', cr.x, cr.y + cr.h * 0.58, Math.PI, hUnitPx * 1.12, {
          gold: true, cell: hUnitPx, tone: htier ? htier.glow : '', scale: 1
        });
      } else {
        this.sk.drawWeapon(ctx, hLook, cr.x + hUnitPx * 0.22, cr.y + cr.h * 0.58, Math.PI - 0.35, hUnitPx * 0.66, {
          gold: true, cell: hUnitPx, tone: htier ? htier.glow : '', scale: 0.88
        });
      }
    }
    ctx.strokeStyle = htier ? htier.main : '#d9a63c';
    ctx.lineWidth = 3.5;
    rr(ctx, cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4, cr.w * 0.09);
    ctx.stroke();
    ctx.strokeStyle = htier ? htier.ink : 'rgba(140,96,20,0.55)';
    ctx.lineWidth = 1.5;
    rr(ctx, cr.x + 6, cr.y + 6, cr.w - 12, cr.h - 12, cr.w * 0.06);
    ctx.stroke();
    // 2026-12-26 v3 名字施法：外框闪一圈品阶色（0–460ms）+ 一圈光从卡边向外扩 0.55 格后淡去（60–620ms）
    if (castF) {
      if (castF.t < 460) {
        ctx.save();
        ctx.globalAlpha *= 0.9 * (1 - castF.t / 460);
        ctx.strokeStyle = htier ? htier.main : '#d9a63c';
        ctx.lineWidth = 6;
        rr(ctx, cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2, cr.w * 0.09);
        ctx.stroke();
        ctx.restore();
      }
      if (castF.t >= 60 && castF.t < 620) {
        var cfq = (castF.t - 60) / 560, cfd = strokeGeom.easeOut(cfq) * 0.55 * cCell;
        ctx.save();
        ctx.globalAlpha *= 0.75 * (1 - cfq);
        ctx.strokeStyle = htier ? htier.glow : GOLD;
        ctx.lineWidth = Math.max(2.5, cCell * 0.05);
        rr(ctx, cr.x - cfd, cr.y - cfd, cr.w + cfd * 2, cr.h + cfd * 2, (cr.w + cfd * 2) * 0.12);
        ctx.stroke();
        ctx.restore();
      }
    }
    // 2026-12-24 关羽「单骑」：击杀后 5 秒内卡框红光脉动 + 刀侧冒红色火花（低干扰，不弹文字）
    if (u.hero === 'guanyu' && u.danqiTicks > 0) {
      var dqt = (game && game.time) || 0;
      ctx.save();
      ctx.globalAlpha = 0.55 + 0.35 * Math.abs(Math.sin(dqt / 160));
      ctx.strokeStyle = '#e8503a';
      ctx.lineWidth = 5;
      rr(ctx, cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4, cr.w * 0.09);
      ctx.stroke();
      ctx.restore();
      // 武器周边红光 + 小火花（确定性摆动）
      var dqsx = cr.x + hUnitPx * 0.28 + Math.sin(dqt / 120) * 4;
      var dqsy = cr.y + cr.h * 0.55 + Math.cos(dqt / 140) * 4;
      ctx.save();
      if (ctx.createRadialGradient) {
        var dqg = ctx.createRadialGradient(dqsx, dqsy, 2, dqsx, dqsy, hUnitPx * 0.42);
        dqg.addColorStop(0, 'rgba(255,120,70,0.42)');
        dqg.addColorStop(1, 'rgba(255,80,50,0)');
        ctx.fillStyle = dqg;
        ctx.beginPath(); ctx.arc(dqsx, dqsy, hUnitPx * 0.42, 0, Math.PI * 2); ctx.fill();
      }
      for (var dqi = 0; dqi < 4; dqi++) {
        var dqa = dqt / 190 + dqi * 1.57;
        ctx.fillStyle = 'rgba(255,160,90,' + (0.55 + 0.35 * Math.sin(dqa * 2)) + ')';
        circle(ctx, dqsx + Math.cos(dqa) * hUnitPx * 0.28, dqsy + Math.sin(dqa) * hUnitPx * 0.24, Math.max(1.3, hUnitPx * 0.03));
        ctx.fill();
      }
      ctx.restore();
    }
    // 2026-12-23：按用户要求去掉武将右上角的武器小图标（所有武将一致），
    // 右上角只保留框内等级数字；金框仍保留。
    // v0.6.25：进度已满（下一击就释放技能）时，外框呼吸发光提示
    if (sp && sp.ready) {
      ctx.save();
      ctx.globalAlpha = 0.45 + 0.35 * Math.abs(Math.sin(((game && game.time) || 0) / 190));
      ctx.strokeStyle = spColor.glow;
      ctx.lineWidth = 6;
      rr(ctx, cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2, cr.w * 0.09);
      ctx.stroke();
      ctx.restore();
    }
  }
  // 2026-12-26 v3 狼嚎 / 虎啸：攻速加成持续期间卡框外沿留一道淡金边（低调，不写文字）
  if (u.buffTicks > 0) {
    ctx.save();
    ctx.globalAlpha *= 0.4 + 0.14 * Math.abs(Math.sin(((game && game.time) || 0) / 260));
    ctx.strokeStyle = '#f2c23e';
    ctx.lineWidth = 2.5;
    rr(ctx, cr.x - 2, cr.y - 2, cr.w + 4, cr.h + 4, Math.min(cr.w, cr.h) * 0.1);
    ctx.stroke();
    ctx.restore();
  }
  // 等级徽章（农民不标）：统一按“单格宽”算尺寸，靠右上角框内，圆形浅底 + 描边与字身分开。
  // 2026-12-23 修复：字号不再按整张宽牌算（两字武将字号翻倍会顶出金框），并移得更靠角、更显眼。
  if (u.kind !== 'farmer') {
    var lvW = n > 1 ? ((u.dir === 1 ? cr.h : cr.w) / n) : Math.min(cr.w, cr.h);
    // 2026-12-26 v3：角标半径 0.135 格（配合名字字居中，少压字）
    var lvR = Math.max(7, lvW * 0.135);
    var lvCx = cr.x + cr.w - lvW * 0.185, lvCy = cr.y + lvW * 0.185;
    ctx.save();
    ctx.beginPath();
    ctx.arc(lvCx, lvCy, lvR, 0, Math.PI * 2);
    ctx.fillStyle = hero ? 'rgba(255,247,218,0.97)' : 'rgba(255,252,242,0.95)';
    ctx.fill();
    ctx.strokeStyle = htier ? htier.main : (hero ? '#a8731e' : 'rgba(80,60,36,0.72)');
    ctx.lineWidth = Math.max(1.2, lvW * 0.022);
    ctx.stroke();
    ctx.restore();
    var lvSize = Math.max(9, Math.round(lvW * 0.23));
    this.dyn(ctx, String(u.level), lvCx, lvCy, lvSize, htier ? htier.ink : (hero ? '#6e3a0c' : INK), 'center');
  }
};

// 2026-12-28 WD-179（用户原话）：我方小兵身上的任何状态都列出名称、剩余时间与效果，
// 标记与点击详情卡（unitInfoPanel）共用这一份只读清单。只读规则字段，不写任何状态。
Draw.prototype.unitStatusList = function (u, B) {
  var out = [], tickMs = (cfg.eco && cfg.eco.tickMs) || 50;
  function sec(ticks) { return (ticks * tickMs / 1000).toFixed(1); }
  if (!u) return out;
  if (u.seal) out.push({ key: 'seal', name: '封印', badge: '封', color: '#c9d0d8', ticks: -1,
    desc: '无法出手，永久有效；拖回兵营可解除' });
  if ((u.stunTicks || 0) > 0) out.push({ key: 'stun', name: '击晕', badge: '晕', color: '#f2c23e', ticks: u.stunTicks,
    desc: '无法出手，剩余 ' + sec(u.stunTicks) + ' 秒；升级、合成或拖回可解除' });
  if ((u.chaosTicks || 0) > 0) out.push({ key: 'chaos', name: '混乱', badge: '乱', color: '#a875e0', ticks: u.chaosTicks,
    desc: '无法出手，剩余 ' + sec(u.chaosTicks) + ' 秒；仍可合成，升级或拖回可解除' });
  if ((u.fireTicks || 0) > 0) out.push({ key: 'fire', name: '火攻', badge: '火', color: '#f07a38', ticks: u.fireTicks,
    desc: '攻速 -' + (u.firePct || 50) + '%，剩余 ' + sec(u.fireTicks) + ' 秒；升级或合成可解除' });
  if ((u.buffTicks || 0) > 0) {
    var bp = [];
    if (u.buffSpd) bp.push('攻速 +' + u.buffSpd + '%');
    if (u.buffAtk) bp.push('攻击 +' + u.buffAtk + '%');
    out.push({ key: 'buff', name: '强化', badge: '强', color: '#ffd86a', ticks: u.buffTicks,
      desc: (bp.length ? bp.join('、') + '，' : '') + '剩余 ' + sec(u.buffTicks) + ' 秒' });
  }
  if (B && (B.rainTicks || 0) > 0) out.push({ key: 'rain', name: '降雨', badge: '雨', color: '#8ab8e8', ticks: B.rainTicks,
    desc: '敌方降雨：全体小兵攻速 -' + (B.rainPct || 12) + '%，剩余 ' + sec(B.rainTicks) + ' 秒' });
  if (B && (B.hasteTicks || 0) > 0) out.push({ key: 'haste', name: '擂鼓助威', badge: '鼓', color: '#7acb6a', ticks: B.hasteTicks,
    desc: '全体小兵攻速 +' + (B.hastePct || 0) + '%，剩余 ' + sec(B.hasteTicks) + ' 秒' });
  return out;
};

// 状态小徽标：靠字牌左上角竖排（避开右上角等级圆标），每个状态一枚圆徽 + 单字。
// 徽标绘制用确定性动画（轻微呼吸），不进规则。
Draw.prototype.unitBadges = function (ctx, cr, list, s, tm) {
  var i, n = list && list.length ? list.length : 0, gap, br, bx, by;
  if (!n) return;
  br = Math.min(s * 0.105, (cr.h * 0.72) / (n * 2 + 0.5));
  bx = cr.x + br * 1.28 + 2;
  gap = br * 2 + Math.max(1, s * 0.035);
  for (i = 0; i < n; i++) {
    by = cr.y + br * 1.28 + 2 + i * gap + Math.sin((tm || 0) / 240 + i * 1.3) * br * 0.06;
    ctx.save();
    circle(ctx, bx, by, br);
    ctx.fillStyle = 'rgba(30,25,20,0.86)';
    ctx.fill();
    ctx.strokeStyle = list[i].color || '#d9a63c';
    ctx.lineWidth = Math.max(1.4, br * 0.26);
    ctx.stroke();
    ctx.restore();
    this.dyn(ctx, list[i].badge, bx, by + br * 0.04, Math.round(br * 1.30), '#fff3dc', 'center');
  }
};

// 2026-12-27 敌方技能状态（只读单位上的状态字段，按 game.time 做确定性动画，不写长文字）：
//   封印（seal）：灰白封条 + X 形交叉铁链 + 红色「封」字印（WD-179 升级成明显的 X 锁链）
//   混乱（chaosTicks）：头顶紫色乱线涡旋 + 淡紫描边
//   击晕（stunTicks）：头顶三颗旋转金星 + 脚下震纹（WD-175 对齐剑魔 Q3 落点）
//   火攻（fireTicks）：橙红火舌 + 上升火星 + 两侧下压小箭头（提示攻速 -50%）
//   降雨（B.rainTicks）：字牌淡蓝水光 + 斜落雨滴
//   强化 / 擂鼓：卡框外沿金色/绿色柔光
//   任何状态都会在左上角挂对应小徽标（unitBadges）
//   受击（hitPop）：短暂白闪
Draw.prototype.unitStatus = function (ctx, cr, u, game, bi) {
  var tm = (game && game.time) || 0, s = Math.min(cr.w, cr.h), cx = cr.x + cr.w / 2, cy = cr.y + cr.h / 2, i, a;
  var B = game && game.battle && game.battle.boards ? game.battle.boards[bi] : null;
  if ((u.hitPop || 0) > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,244,224,' + (0.34 * (u.hitPop / 8)) + ')';
    rr(ctx, cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4, s * 0.10);
    ctx.fill();
    ctx.restore();
  }
  if (B && (B.rainTicks || 0) > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(118,164,204,0.16)';
    rr(ctx, cr.x + 3, cr.y + 3, cr.w - 6, cr.h - 6, s * 0.10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,196,232,0.55)';
    ctx.lineWidth = Math.max(1.4, s * 0.028);
    ctx.lineCap = 'round';
    for (i = 0; i < 3; i++) {
      a = (tm / 260 + i * 0.33) % 1;
      var rx = cr.x + cr.w * (0.24 + i * 0.24), ry = cr.y + cr.h * (0.10 + a * 0.62);
      seg(ctx, rx, ry, rx - s * 0.07, ry + s * 0.14);
    }
    ctx.restore();
  }
  if (u.seal) {
    // 2026-12-28 WD-179：封印要一眼看出「被锁住」——大 X 形交叉铁链 + 链节 + 红色「封」印
    var sx1 = cr.x + cr.w * 0.10, sy1 = cr.y + cr.h * 0.10, sx2 = cr.x + cr.w * 0.90, sy2 = cr.y + cr.h * 0.90, lk, lq, lx, ly;
    ctx.save();
    ctx.fillStyle = 'rgba(118,126,134,0.26)';
    rr(ctx, cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4, s * 0.10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,66,74,0.95)';
    ctx.lineWidth = Math.max(2.2, s * 0.048);
    ctx.stroke();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(52,58,66,0.88)';
    ctx.lineWidth = Math.max(4, s * 0.105);
    seg(ctx, sx1, sy1, sx2, sy2);
    seg(ctx, sx2, sy1, sx1, sy2);
    ctx.strokeStyle = 'rgba(198,208,220,0.92)';
    ctx.lineWidth = Math.max(1.4, s * 0.038);
    for (lk = 0; lk < 5; lk++) {
      lq = (lk + 0.5) / 5;
      lx = sx1 + (sx2 - sx1) * lq; ly = sy1 + (sy2 - sy1) * lq;
      circle(ctx, lx, ly, Math.max(1.6, s * 0.058));
      ctx.stroke();
      lx = sx2 + (sx1 - sx2) * lq; ly = sy1 + (sy2 - sy1) * lq;
      circle(ctx, lx, ly, Math.max(1.6, s * 0.058));
      ctx.stroke();
    }
    ctx.restore();
    this.dyn(ctx, '封', cr.x + cr.w * 0.74, cr.y + cr.h * 0.76, Math.round(s * 0.26), '#b32a1e', 'center');
  }
  if ((u.chaosTicks || 0) > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(138,79,192,0.14)';
    rr(ctx, cr.x + 3, cr.y + 3, cr.w - 6, cr.h - 6, s * 0.10);
    ctx.fill();
    ctx.globalAlpha *= 0.75;
    ctx.strokeStyle = '#8a4fc0';
    ctx.lineWidth = Math.max(1.8, s * 0.045);
    ctx.lineCap = 'round';
    for (i = 0; i < 3; i++) {
      a = tm / 240 + i * TWO_PI / 3;
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.78, s * 0.34, a, a + 1.5);
      ctx.stroke();
    }
    // 问号式乱线小钩
    for (i = 0; i < 2; i++) {
      a = tm / 300 + i * Math.PI;
      seg(ctx, cx + Math.cos(a) * s * 0.20, cy - s * 0.78 + Math.sin(a) * s * 0.10,
        cx + Math.cos(a) * s * 0.42, cy - s * 0.86 + Math.sin(a) * s * 0.10);
    }
    ctx.restore();
  }
  if ((u.stunTicks || 0) > 0) {
    ctx.save();
    // 脚下金色震纹（剑魔 Q3 落点余震）+ 头顶旋转金星
    ctx.strokeStyle = 'rgba(232,180,72,0.55)';
    ctx.lineWidth = Math.max(1.5, s * 0.032);
    ctx.beginPath(); ctx.ellipse(cx, cr.y + cr.h * 0.92, s * 0.50, s * 0.16, 0, 0, TWO_PI); ctx.stroke();
    for (i = 0; i < 3; i++) {
      a = tm / 1000 * 4.2 + i * TWO_PI / 3;
      star(ctx, cx + Math.cos(a) * s * 0.38, cy - s * 0.78 + Math.sin(a) * s * 0.12, s * 0.105, '#ffe08a', '#d9a63c', '#8a621a', 1.2);
    }
    ctx.restore();
  }
  if ((u.fireTicks || 0) > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(226,96,36,0.42)';
    ctx.lineWidth = Math.max(1.6, s * 0.034);
    rr(ctx, cr.x + 3, cr.y + 3, cr.w - 6, cr.h - 6, s * 0.10);
    ctx.stroke();
    // 两侧向下的小箭头：提示攻速被压低（不写数字）
    ctx.strokeStyle = 'rgba(196,52,32,0.80)';
    ctx.lineWidth = Math.max(1.5, s * 0.032);
    ctx.lineCap = 'round';
    for (i = 0; i < 2; i++) {
      var ax = cr.x + cr.w * (i ? 0.88 : 0.12), ay = cr.y + cr.h * (0.24 + ((tm / 240 + i * 0.5) % 1) * 0.34);
      seg(ctx, ax - s * 0.07, ay, ax, ay + s * 0.09);
      seg(ctx, ax + s * 0.07, ay, ax, ay + s * 0.09);
    }
    // 字牌边缘火舌 + 上升火星
    for (i = 0; i < 5; i++) {
      a = tm / 190 + i * 1.26;
      var fxp = cr.x + cr.w * (0.14 + 0.18 * i);
      var fh2 = s * (0.20 + 0.10 * Math.abs(Math.sin(a)));
      ctx.fillStyle = i % 2 ? 'rgba(240,128,36,0.75)' : 'rgba(214,60,30,0.70)';
      ctx.beginPath();
      ctx.moveTo(fxp - s * 0.07, cr.y + cr.h * 0.90);
      ctx.quadraticCurveTo(fxp, cr.y + cr.h * 0.90 - fh2, fxp + s * 0.07, cr.y + cr.h * 0.90);
      ctx.closePath();
      ctx.fill();
    }
    for (i = 0; i < 3; i++) {
      var ph = (tm * 1.5 + i * 0.37) % 1;
      ctx.fillStyle = 'rgba(255,170,70,' + (0.7 * (1 - ph)) + ')';
      circle(ctx, cx + (i - 1) * s * 0.24, cr.y + cr.h * 0.72 - ph * s * 0.55, Math.max(1.4, s * 0.045 * (1 - ph * 0.5)));
      ctx.fill();
    }
    ctx.restore();
  }
  // 擂鼓助威：全体小兵攻速提升的淡绿柔光框（与左上角「鼓」徽标呼应）
  if (B && (B.hasteTicks || 0) > 0) {
    ctx.save();
    ctx.globalAlpha *= 0.35 + 0.15 * Math.abs(Math.sin(tm / 220));
    ctx.strokeStyle = '#7acb6a';
    ctx.lineWidth = Math.max(2, s * 0.045);
    rr(ctx, cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2, s * 0.10);
    ctx.stroke();
    ctx.restore();
  }
  // 2026-12-28 WD-179：所有状态的统一小徽标（点击字牌可在详情卡查看名称、剩余秒数与效果）
  this.unitBadges(ctx, cr, this.unitStatusList(u, B), s, tm);
};

// v0.6.17 兵种字本体绘制：字始终是同一张系统行楷缓存图（this.g.get(..., 'troop')），
// 按 bodyState 做平移/旋转/缩放/切片弯曲；枪/锤缺笔时只对同一张字图做横向裁切。
// 白格和等级数字由 unitTile 固定画，不参与这里的变换。
Draw.prototype.troopGlyph = function (ctx, type, ch, cx, cy, size, bs, gs, cellPx) {
  var g = this.g.get(ch, size, INK, null, 'troop');
  var dx = (bs.dx || 0) / 1000 * cellPx, dy = (bs.dy || 0) / 1000 * cellPx;
  var curve = (bs.curveX || 0) / 1000 * cellPx;
  var crop = animCfg.crop, mode = 'full', frac = 0, regrow = null, cutX, inkL, inkR, cu;
  this.recordText(ch);
  if (type === 'qiang' && (gs.hideWeapon || (gs.regrow !== null && gs.regrow < 1))) {
    mode = 'qiang'; frac = crop.qiangWood; regrow = gs.regrow === null ? 0 : gs.regrow;
  } else if (type === 'mao' && (gs.hideWeapon || (gs.regrow !== null && gs.regrow < 1))) {
    mode = 'mao'; frac = crop.maoPie; regrow = gs.regrow === null ? 0 : gs.regrow;
  } else if (type === 'chui' && gs.hideWeapon) {
    mode = 'chui'; frac = crop.chuiJin;
  }
  var daoAct = type === 'dao' && (Math.abs(bs.pieRot || 0) > 0.0005 || Math.abs((bs.pieLen || 1) - 1) > 0.0005 || Math.abs(bs.mainTilt || 0) > 0.0005);
  var qiAct = type === 'qi' && (bs.rideLift > 0.001 || bs.ride > 0.001 || bs.rideLand > 0.001 || bs.rideBob);
  ctx.save();
  if (daoAct) {
    // 源格硬裁切：无论撇甩多高，都不越出本格白瓦片（WD-99）
    this.clipBox(ctx, cx - cellPx / 2, cy + cellPx * 0.04 - cellPx / 2, cellPx, cellPx);
  }
  ctx.translate(cx + dx, cy + dy);
  if (bs.rot) ctx.rotate(bs.rot);
  if (bs.scaleX !== 1 || bs.scaleY !== 1) ctx.scale(bs.scaleX || 1, bs.scaleY || 1);
  if (daoAct) {
    this.drawDaoPieces(ctx, g, size, bs);
  } else if (qiAct) {
    // 骑（定稿）：同一张系统行楷“骑”字图拆成「马旁（左）」与「奇（右）」两片：
    // 蓄势时马旁上抬、奇坐上马背；冲锋期两片随马步错开起伏+奇前倾；金鞍带/缰绳突出骑马动作。
    // 整字「骑」保持同字体完整可读，随身体前倾/颠簸；叠金色鞍带与缰绳表示“骑在马上”
    this.drawGlyphImage(ctx, g, 0);
    ctx.strokeStyle = animCfg.colors.gold;
    ctx.lineWidth = Math.max(2, size * 0.045);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-size * 0.18, size * 0.13);
    ctx.lineTo(size * 0.06, size * 0.09);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(size * 0.08, -size * 0.10);
    ctx.quadraticCurveTo(size * 0.20, size * 0.02, size * 0.08, size * 0.10);
    ctx.stroke();
  } else if (mode === 'full') {
    this.drawGlyphImage(ctx, g, curve);
  } else {
    inkL = -g.w / 2 + 5; inkR = g.w / 2 - 5;
    cutX = inkL + (inkR - inkL) * frac;
    cu = Math.abs(curve) * 0.6;
    // 缺笔后保留右侧字身（枪=仓 / 锤=垂 / 矛=予）
    ctx.save();
    this.clipBox(ctx, cutX - 0.5, -g.h / 2 - cu * 0.2, inkR - cutX + cu + 2.5, g.h + cu * 0.4);
    this.drawGlyphImage(ctx, g, curve);
    ctx.restore();
    if ((mode === 'qiang' || mode === 'mao') && regrow > 0.001) {
      // 木旁/撇笔从左侧长回：可见区从字图左缘向右展开，最后与右侧拼回整字
      ctx.save();
      this.clipBox(ctx, inkL - cu, -g.h / 2 - cu * 0.2, (cutX - inkL) * regrow + cu + 0.5, g.h + cu * 0.4);
      this.drawGlyphImage(ctx, g, curve);
      ctx.restore();
    }
  }
  ctx.restore();
};
// 2026-12-27 弩兵字格层（80 号设计 HTML 逐式落地）：
//   上半「奴」留守、下半「弓」按 mix 淡出；字身整体按 shift/recoil 沿射击反方向压/后坐；
//   轻弩/弩车画在格心朝目标前 0.22 格处（设计稿 drawLightCrossbow/drawHeavyCrossbow），压在字层之上；
//   飞出去的箭/木桩和命中特效走 strokeShots 与 fx，不在这里画。
Draw.prototype.nuTile = function (ctx, sub, u, ga) {
  var kind = ga.kind, tt = ga.t - (ga.delay || 0), tl = strokeGeom.timelineOf(kind);
  var ch = cfg.units.TROOPS[u.type].char, size = Math.round(sub.h * 0.66), C = Math.min(sub.w, sub.h);
  var cx = sub.x + sub.w / 2, cy = sub.y + sub.h / 2;
  this.recordText(ch);
  if (!tl || tt < 0 || tt >= tl.total) {
    this.line(ctx, ch, cx, cy, size, INK, 'center', null, 'troop');
    return;
  }
  var st = strokeGeom.nuState(kind, tt), g = this.g.get(ch, size, INK, null, 'troop');
  var ang = typeof ga.dirAng === 'number' ? ga.dirAng : Math.atan2(ga.y2 - ga.y1, ga.x2 - ga.x1);
  var ux = Math.cos(ang), uy = Math.sin(ang), sc = C / 1000;
  // 设计稿：字心先按 -recoil 移到 (ux,uy)，drawNuGlyph 再按 shift+recoil（屏幕向下=射击反方向）送位，
  // 合起来沿反方向共 shift + 2*recoil；上半「奴」再沿反方向下移 0.20 格并缩到 0.86。
  var backPx = (st.shift + 2 * st.recoil) * sc;
  var gx = cx - ux * backPx, gy = cy - uy * backPx, cutLocal = size * (animCfg.crop.nuGong - 0.5);
  ctx.save();
  if (st.mix > 0.001) {
    if (st.mix < 0.999) {
      ctx.save();
      ctx.globalAlpha *= (1 - st.mix);
      ctx.beginPath(); ctx.rect(gx - C * 0.5, gy + cutLocal, C, C); ctx.clip();
      ctx.translate(gx, gy);
      this.drawGlyphImage(ctx, g, 0);
      ctx.restore();
    }
    var scl = 1 - 0.14 * st.mix;
    ctx.save();
    ctx.translate(gx - ux * (0.20 * C * st.mix), gy - uy * (0.20 * C * st.mix));
    ctx.scale(scl, scl);
    ctx.beginPath(); ctx.rect(-size, -size, size * 2, size + cutLocal); ctx.clip();
    this.drawGlyphImage(ctx, g, 0);
    ctx.restore();
  } else {
    ctx.translate(gx, gy);
    this.drawGlyphImage(ctx, g, 0);
  }
  ctx.restore();
  if (st.mix > 0.01) {
    var wx = cx + ux * (0.22 * C - st.recoil * sc), wy = cy + uy * (0.22 * C - st.recoil * sc);
    var showBolt = kind === 'nuLight' ? (tt > 80 && tt < 380 && st.pull > 0.12) : (tt > 80 && tt < 480 && st.pull > 0.22);
    if (kind === 'nuLight') this.sk.nuCrossbow(ctx, 'light', wx, wy, ang, C, st.pull, 0, showBolt, st.mix);
    else this.sk.nuCrossbow(ctx, 'heavy', wx, wy, ang, C, st.pull, st.wheel, showBolt, st.mix);
  }
};
Draw.prototype.clipBox = function (ctx, x, y, w, h) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.clip();
};
// 把系统行楷字图按横向条带画出来（curve 非 0 时每条横带做横向偏移形成弯曲；字体外观不变）
Draw.prototype.drawGlyphImage = function (ctx, g, curve) {
  var N = 10, sw = g.canvas.width || 1, sh = g.canvas.height || 1, k = this.g.k || 1, i, sy0, sy1, v, off;
  if (!curve) {
    ctx.drawImage(g.canvas, -g.w / 2, -g.h / 2, g.w, g.h);
    return;
  }
  for (i = 0; i < N; i++) {
    sy0 = Math.floor(sh * i / N); sy1 = Math.floor(sh * (i + 1) / N);
    if (sy1 <= sy0) continue;
    v = (i + 0.5) / N * 2 - 1;
    off = curve * (v * v - 0.5);
    ctx.drawImage(g.canvas, 0, sy0, sw, sy1 - sy0, -g.w / 2 + off, -g.h / 2 + sy0 / k, g.w, (sy1 - sy0) / k + 0.3);
  }
};

// 刀（morphSlash）：按原版 83.836–84.252 拆笔复刻——
// 同一张系统行楷「刀」字图按骨架裁成两片：「撇」绕上端枢轴旋转+沿原方向拉长向上甩；「横折钩」锚定微倾。
// 不重画字体、不调用骨架 sk.draw，接缝处两片各留 2–3px 重叠防露白。
Draw.prototype.daoPiePoly = function (g, size, pad) {
  // 实测系统行楷「刀」（STXingkai，size 为字号）的墨迹框约 0.60×0.67 个字号，
  // 撇的墨迹按 0–100 墨迹框量出（y 向下）：[[x,y,半宽]…]（不是骨架近似，避免裁偏留下残笔）。
  var pts = [[58, 15, 9], [50, 30, 10], [43, 45, 9], [36, 60, 8], [27, 72, 7], [17, 82, 6], [7, 94, 2]];
  var kx = size * 0.60 / 100, ky = size * 0.67 / 100, out = [], i, a, b, tx, ty, tl, nx, ny, hw;
  for (i = 0; i < pts.length; i++) {
    a = pts[i > 0 ? i - 1 : i]; b = pts[i < pts.length - 1 ? i + 1 : i];
    tx = (b[0] - a[0]) * kx; ty = (b[1] - a[1]) * ky;
    tl = Math.sqrt(tx * tx + ty * ty) || 1;
    nx = -ty / tl; ny = tx / tl;
    hw = (pts[i][2] + pad);
    out.push([(pts[i][0] - 50) * kx + nx * hw * ky, (pts[i][1] - 50) * ky + ny * hw * ky]);
  }
  for (i = pts.length - 1; i >= 0; i--) {
    a = pts[i > 0 ? i - 1 : i]; b = pts[i < pts.length - 1 ? i + 1 : i];
    tx = (b[0] - a[0]) * kx; ty = (b[1] - a[1]) * ky;
    tl = Math.sqrt(tx * tx + ty * ty) || 1;
    nx = -ty / tl; ny = tx / tl;
    hw = (pts[i][2] + pad);
    out.push([(pts[i][0] - 50) * kx - nx * hw * ky, (pts[i][1] - 50) * ky - ny * hw * ky]);
  }
  return out;
};
// wantNeg=true 时保证多边形绕行面积为负（与外框正向绕行相反 → 非零环绕裁出空洞）
Draw.prototype.daoPolyPath = function (ctx, pts, wantNeg) {
  var i, k, n = pts.length, area = 0, rev = false;
  if (wantNeg) {
    for (i = 0; i < n; i++) {
      k = (i + 1) % n;
      area += pts[i][0] * pts[k][1] - pts[k][0] * pts[i][1];
    }
    rev = area > 0;
  }
  ctx.moveTo(pts[rev ? n - 1 : 0][0], pts[rev ? n - 1 : 0][1]);
  for (k = 1; k < n; k++) {
    i = rev ? n - 1 - k : k;
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
};
Draw.prototype.drawDaoPieces = function (ctx, g, size, bs) {
  var kx = size * 0.60 / 100, ky = size * 0.67 / 100;
  var ax = (56 - 50) * kx, ay = (17 - 50) * ky;   // 撇上端枢轴（实测墨迹框）
  var x0 = -g.w / 2 - 12, y0 = -g.h / 2 - 12, x1 = g.w / 2 + 12, y1 = g.h / 2 + 12;
  var hole = this.daoPiePoly(g, size, -1.0);   // 挖洞略小 → 两片有重叠，合起来不留缝
  var inc = this.daoPiePoly(g, size, 4.0);     // 撇的外扩裁切（多包一点，防漏笔）
  // 先画横折钩（主体）：整张字图挖掉「撇」区域，再绕字心微倾
  ctx.save();
  ctx.rotate(bs.mainTilt || 0);
  ctx.beginPath();
  ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y1); ctx.lineTo(x0, y1); ctx.closePath();
  this.daoPolyPath(ctx, hole, false);          // 外框 + 撇区域；用 evenodd 规则挖出撇的空洞
  ctx.clip('evenodd');
  ctx.drawImage(g.canvas, -g.w / 2, -g.h / 2, g.w, g.h);
  ctx.restore();
  // 再把「撇」绕上端枢轴旋转、沿原方向拉长甩出去（同一张字图像素）
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(bs.pieRot || 0);
  ctx.scale(1, bs.pieLen || 1);
  ctx.translate(-ax, -ay);
  ctx.beginPath();
  this.daoPolyPath(ctx, inc, false);
  ctx.clip();
  ctx.drawImage(g.canvas, -g.w / 2, -g.h / 2, g.w, g.h);
  ctx.restore();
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

// 武将头顶的金色神兵小图标：按武器类别画（2026-12-21 v0.6.11；原版 z-qiang 里马超头顶是金头深蓝杆长枪）
Draw.prototype.weaponMark = function (ctx, cx, cy, s, cls) {
  ctx.save();
  ctx.translate(cx, cy);
  if (cls === 'qiang' || cls === 'mao') {
    ctx.strokeStyle = '#26385c';
    ctx.lineWidth = Math.max(2, s * 0.26);
    ctx.lineCap = 'round';
    seg(ctx, 0, s * 2.4, 0, -s * 0.9);
    if (cls === 'mao') {
      ctx.strokeStyle = '#e0b04a';
      ctx.lineWidth = Math.max(1.5, s * 0.18);
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.4);
      ctx.quadraticCurveTo(s * 0.9, -s * 1.2, s * 0.35, -s * 1.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.4);
      ctx.quadraticCurveTo(-s * 0.9, -s * 1.2, -s * 0.35, -s * 1.8);
      ctx.stroke();
    }
    ctx.fillStyle = '#f2c23e';
    ctx.strokeStyle = '#8a621a';
    ctx.lineWidth = Math.max(1.2, s * 0.1);
    ctx.beginPath();
    ctx.moveTo(0, -s * 2.6);
    ctx.lineTo(s * 0.42, -s * 1.55);
    ctx.lineTo(s * 0.2, -s * 1.05);
    ctx.lineTo(0, -s * 1.25);
    ctx.lineTo(-s * 0.2, -s * 1.05);
    ctx.lineTo(-s * 0.42, -s * 1.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d9a63c';
    rr(ctx, -s * 0.3, -s * 1.05, s * 0.6, s * 0.26, s * 0.1);
    ctx.fill();
  } else if (cls === 'dao') {
    ctx.strokeStyle = '#6b4a2a';
    ctx.lineWidth = Math.max(2, s * 0.28);
    ctx.lineCap = 'round';
    seg(ctx, 0, s * 2.2, 0, s * 0.4);
    ctx.fillStyle = '#e3b34a';
    ctx.strokeStyle = '#8a621a';
    ctx.lineWidth = Math.max(1.2, s * 0.1);
    ctx.beginPath();
    ctx.moveTo(-s * 0.12, s * 0.45);
    ctx.quadraticCurveTo(s * 1.25, -s * 0.2, s * 0.45, -s * 2.3);
    ctx.quadraticCurveTo(s * 0.3, -s * 0.9, -s * 0.25, -s * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (cls === 'gong') {
    ctx.strokeStyle = '#e0b04a';
    ctx.lineWidth = Math.max(2, s * 0.3);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.3, -1.15, 1.15);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,48,36,0.85)';
    ctx.lineWidth = Math.max(1, s * 0.1);
    seg(ctx, Math.cos(-1.15) * s * 1.3, Math.sin(-1.15) * s * 1.3, Math.cos(1.15) * s * 1.3, Math.sin(1.15) * s * 1.3);
    seg(ctx, s * 0.1, 0, -s * 1.1, 0);
    ctx.fillStyle = '#f2c23e';
    ctx.beginPath();
    ctx.moveTo(-s * 1.35, 0);
    ctx.lineTo(-s * 0.95, -s * 0.22);
    ctx.lineTo(-s * 0.95, s * 0.22);
    ctx.closePath();
    ctx.fill();
  } else if (cls === 'chui') {
    ctx.strokeStyle = '#6b4a2a';
    ctx.lineWidth = Math.max(2, s * 0.3);
    ctx.lineCap = 'round';
    seg(ctx, 0, s * 2.2, 0, -s * 1.0);
    ctx.fillStyle = '#2f2a26';
    ctx.strokeStyle = '#8a621a';
    ctx.lineWidth = Math.max(1.2, s * 0.12);
    rr(ctx, -s * 0.75, -s * 2.1, s * 1.5, s * 1.1, s * 0.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c99a36';
    rr(ctx, -s * 0.78, -s * 1.72, s * 1.56, s * 0.24, 1);
    ctx.fill();
  } else {
    ctx.fillStyle = '#e3b34a';
    ctx.strokeStyle = '#8a621a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.1);
    ctx.lineTo(s * 0.22, -s * 0.35);
    ctx.lineTo(s * 0.16, s * 0.25);
    ctx.lineTo(-s * 0.16, s * 0.25);
    ctx.lineTo(-s * 0.22, -s * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    seg(ctx, -s * 0.5, s * 0.3, s * 0.5, s * 0.3);
    seg(ctx, 0, s * 0.3, 0, s * 0.85);
    circle(ctx, 0, s * 0.95, s * 0.18);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
};

// 2026-12-28（WD-171）：后期守关将不再用「将」字，直接把姓名一个字一个字上下排列画在地图上（对齐原版张角「张/角」竖排）。
// 2026-12-28（WD-174）：用户要求「孙尚香就不要立着了，横着走吧」——BOSS_HORIZONTAL_NAMES 里的将改为横排姓名（孙/尚/香 一字排开），
//   其余守关将仍保持竖排。画在当前局部坐标（原点=守关将中心，已做位移/旋转/缩放），字号按 2 字/3 字自适应。
Draw.prototype.bossNameHoriz = function (name) {
  var list = (cfg.enemies && cfg.enemies.BOSS_HORIZONTAL_NAMES) || [];
  return list.indexOf(String(name)) >= 0;
};
Draw.prototype.bossNameGlyph = function (ctx, name, s, color) {
  if (!name) return;
  var chars = String(name).split(''), n = chars.length, i;
  if (this.bossNameHoriz(name)) {
    var hfs = Math.round(s * (n >= 3 ? 0.88 : 1.18));
    var hgap = hfs * 1.0, htotal = (n - 1) * hgap;
    for (i = 0; i < n; i++) this.line(ctx, chars[i], -htotal / 2 + i * hgap, 0, hfs, color || '#4a1512', 'center', '#f2d598', 'brush', 0.2);
    return;
  }
  var fs = Math.round(s * (n >= 3 ? 1.16 : 1.46));
  var gap = fs * 0.96, total = (n - 1) * gap;
  for (i = 0; i < n; i++) this.line(ctx, chars[i], 0, -total / 2 + i * gap, fs, color || '#4a1512', 'center', '#f2d598', 'brush', 0.2);
};

Draw.prototype.enemies = function (ctx, L, game, bi, alpha) {
  var B = game.battle.boards[bi], R = L.board, map = game.battle.map, list = B.enemies, i, e, prev, tm = game.time || 0;
  var Wv = cfg.enemies.WAVES || {};
  for (i = 0; i < list.length; i++) {
    e = list[i];
    if (e.hp <= 0 || e.gone) continue;
    prev = game.prevOf ? game.prevOf(bi, e.id) : null;
    var x = layout.px(R, e.x), y = layout.py(R, e.y);
    if (prev) { x = layout.px(R, prev.x) + (x - layout.px(R, prev.x)) * alpha; y = layout.py(R, prev.y) + (y - layout.py(R, prev.y)) * alpha; }
    // 2026-12-28 82 号：守关将「左摇右拐」只改绘制位置（e.ox/e.oy 是毫格偏移），核心 x/y 仍沿路线中线
    if (e.boss) { x += (e.ox || 0) * R.cell / 1000; y += (e.oy || 0) * R.cell / 1000; }
    var s = R.cell * (e.boss ? 0.5 : (e.type === 'qibing' ? 0.36 : ((e.revived || e.corpse) ? 0.42 : 0.34)));
    // 2026-12-28（WD-171）：前期守关将（第 5/10 波）不显示名字也不显示「将」，画成放大的本波兵种字 + 暗红精英环；
    // 后期（第 15 波起）直接竖排姓名，不再出现「将」标识。
    var bossNamed = !!(e.boss && e.name && B.wave >= (cfg.enemies.BOSS_NAME_FROM_WAVE || 15));
    var wtDef = cfg.enemies.ENEMY_TYPES && B.waveType ? cfg.enemies.ENEMY_TYPES[B.waveType] : null;
    var normalCh = B.waveType === 'other' ? (map.otherChar || '异') : ((wtDef && wtDef.char) || map.enemyChar || '贼');
    var gch = e.boss ? (bossNamed ? '' : normalCh) : (e.char || normalCh);
    var bnLen = bossNamed ? String(e.name).length : 0;
    var bnHoriz = bossNamed && this.bossNameHoriz(e.name);
    var bnFs = bossNamed ? Math.round(s * (bnHoriz ? (bnLen >= 3 ? 0.88 : 1.18) : (bnLen >= 3 ? 1.16 : 1.46))) : 0;
    var bnTotal = bossNamed ? (bnHoriz ? (bnLen - 1) * bnFs * 1.0 : (bnLen - 1) * bnFs * 0.96) : 0;
    // 血条/技能名放到整块姓名或放大字上方，避免压住文字；横排姓名矮，血条只需抬到字顶上方
    var barTop = bossNamed ? (bnHoriz ? bnFs * 1.02 : (bnTotal / 2 + bnFs * 0.62)) : (e.boss ? s * 0.86 : s * 0.68);
    // 蓄力双环/登场底晕的横向、纵向半径系数（横排孙尚香更宽更矮）
    var crX = bossNamed ? (bnHoriz ? Math.max(1.45, bnTotal / s * 0.62 + 0.9) : 1.36) : 1.0;
    var crY = bossNamed ? (bnHoriz ? 0.92 : 1.36) : 1.0;
    // 2026-12-27 敌将「黄天」：普通小兵身后金色加速线（沿行进反方向拖尾）
    if (!e.boss && B.htTicks > 0) {
      var ddx = prev ? (e.x - prev.x) : 0, ddy = prev ? (e.y - prev.y) : 0;
      if (!ddx && !ddy) ddy = bi === 0 ? -1 : 1;
      var dl = Math.sqrt(ddx * ddx + ddy * ddy) || 1, uxm = ddx / dl, uym = ddy / dl;
      ctx.save();
      ctx.strokeStyle = 'rgba(240,200,80,' + (0.55 + 0.25 * Math.abs(Math.sin(tm / 90 + e.id))) + ')';
      ctx.lineWidth = Math.max(1.4, s * 0.055);
      ctx.lineCap = 'round';
      for (var gi2 = 0; gi2 < 3; gi2++) {
        var go2 = s * (0.55 + 0.22 * gi2), gp2 = (gi2 - 1) * s * 0.24;
        seg(ctx, x - uxm * go2 - uym * gp2, y - uym * go2 + uxm * gp2,
          x - uxm * (go2 + s * 0.42) - uym * gp2, y - uym * (go2 + s * 0.42) + uxm * gp2);
      }
      ctx.restore();
    }
    // 2026-12-23 刘备·仁德：被减速的敌人脚下加冰蓝光环（低透明度，保证黑字仍清楚）
    if (e.slowTicks > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(74,127,181,0.18)';
      circle(ctx, x, y, s * 1.22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,190,240,0.90)';
      ctx.lineWidth = Math.max(2, s * 0.06);
      circle(ctx, x, y, s * 1.08);
      ctx.stroke();
      ctx.restore();
    }
    // 2026-12-28 82 号：西凉骑兵脚后沙尘速度线（只做表现）
    if (e.type === 'qibing') {
      ctx.save();
      ctx.strokeStyle = 'rgba(150,112,66,' + (0.45 + 0.2 * Math.abs(Math.sin(tm / 80 + e.id))) + ')';
      ctx.lineWidth = Math.max(1.4, s * 0.06);
      ctx.lineCap = 'round';
      for (var qdi = 0; qdi < 3; qdi++) {
        seg(ctx, x + (qdi - 1) * s * 0.28 - s * 0.55, y + s * (0.42 + 0.12 * (qdi % 2)),
          x + (qdi - 1) * s * 0.28 - s * 1.0, y + s * (0.42 + 0.12 * (qdi % 2)));
      }
      ctx.restore();
    }
    // 尸字亡魂：比普通兵更大更粗黑绿，脚下魂气双环 + 身后淡绿鬼火拖尾（表现「血厚移速快」）
    if (e.revived || e.corpse) {
      ctx.save();
      ctx.strokeStyle = 'rgba(110,150,120,0.42)';
      ctx.lineWidth = Math.max(1.5, s * 0.055);
      ctx.beginPath(); ctx.ellipse(x, y + s * 0.36, s * 0.70, s * 0.24, 0, 0, TWO_PI); ctx.stroke();
      ctx.strokeStyle = 'rgba(150,196,150,0.30)';
      ctx.beginPath(); ctx.ellipse(x, y + s * 0.42, s * 0.90, s * 0.30, 0, 0, TWO_PI); ctx.stroke();
      ctx.strokeStyle = 'rgba(132,178,142,0.55)';
      ctx.lineWidth = Math.max(1.3, s * 0.045);
      ctx.lineCap = 'round';
      for (var wsi = 0; wsi < 2; wsi++) {
        var wsx = x + (wsi ? 0.52 : -0.52) * s, wsy = y - s * (0.18 + 0.12 * Math.abs(Math.sin(tm / 180 + wsi)));
        ctx.beginPath(); ctx.moveTo(wsx, wsy + s * 0.36);
        ctx.quadraticCurveTo(wsx + (wsi ? -1 : 1) * s * 0.12, wsy, wsx, wsy - s * 0.42); ctx.stroke();
      }
      ctx.restore();
    }
    // 2026-12-27 守关将动作与技能预警：
    //   行军：按步态档位（快/中/慢/极慢）左右摆角 + 上下起伏（16 格整数表，相位来自核心 e.sway）
    //   预警蓄力：站定抖动、字号放大、双圈蓄力环、脚下/目标处法阵圈、头顶技能名
    //   施放瞬间：前冲放大 + 金色扩散环（castFlash）
    // 2026-12-28（WD-171）：前期无名守关将画暗红精英环（同波兵种字放大），后期竖排姓名 + 行军残影/金线。
    if (e.boss && !bossNamed) {
      ctx.save();
      ctx.strokeStyle = 'rgba(160,52,38,' + (0.34 + 0.14 * Math.sin(tm / 180 + e.id)) + ')';
      ctx.lineWidth = Math.max(1.6, s * 0.07);
      ctx.beginPath(); ctx.ellipse(x, y, s * 0.96, s * 0.74, 0, 0, TWO_PI); ctx.stroke();
      ctx.restore();
    }
    var sx = x, sy = y, sc = 1, rot = 0;
    if (e.boss) {
      var gaitCfg = cfg.enemies.BOSS_GAIT && cfg.enemies.BOSS_GAIT[e.gait || 'slow'];
      if (gaitCfg) {
        var swv = (e.sway || 0) / ((cfg.enemies.BOSS_GAIT_PEAK) || 54);
        rot = swv * (gaitCfg.tilt || 0.10);
        sy += Math.abs(swv) * (gaitCfg.bob || 0.05) * s * 1.3;
      } else {
        sy += Math.sin(tm / 170 + e.id * 1.7) * s * 0.06;
        rot = Math.sin(tm / 210 + e.id) * 0.05;
      }
      if (e.cast && e.cast.ticks > 0) {
        var cp = 1 - e.cast.ticks / Math.max(1, e.cast.totalWarn), shk = Math.sin(tm / 26 + e.id) * s * 0.12 * cp;
        sx += shk;
        sc = 1 + 0.20 * cp;
        rot += Math.sin(tm / 60 + e.id) * 0.08 * cp;
        ctx.save();
        ctx.strokeStyle = 'rgba(198,58,44,' + (0.35 + 0.45 * cp) + ')';
        ctx.lineWidth = Math.max(2, s * 0.08);
        ctx.beginPath(); ctx.ellipse(x, y, s * crX * (1.0 + 0.35 * cp), s * crY * (0.72 + 0.25 * cp), 0, 0, TWO_PI); ctx.stroke();
        ctx.strokeStyle = 'rgba(240,200,90,' + (0.25 + 0.35 * Math.abs(Math.sin(tm / 90))) + ')';
        ctx.beginPath(); ctx.ellipse(x, y, s * crX * (1.25 + 0.5 * cp), s * crY * (0.9 + 0.35 * cp), 0, 0, TWO_PI); ctx.stroke();
        ctx.restore();
        this.bossCastMark(ctx, R, e, tm, s);
      }
      if (e.castFlash > 0) {
        var fp = e.castFlash / ((cfg.enemies.BOSS_CAST && cfg.enemies.BOSS_CAST.flashTicks) || 24);
        sc = 1 + 0.32 * fp;
        rot += (1 - fp) * -0.18;
        ctx.save();
        ctx.strokeStyle = 'rgba(255,214,120,' + (0.7 * fp) + ')';
        ctx.lineWidth = Math.max(2.5, s * 0.10);
        ctx.beginPath(); ctx.ellipse(x, y, s * crX * (1.2 + (1 - fp) * 1.4), s * crY * (0.85 + (1 - fp) * 1.0), 0, 0, TWO_PI); ctx.stroke();
        ctx.restore();
      }
    }
    // 2026-12-28（WD-171）：敌方小兵受击后文字左右/倾斜摇晃 6 帧（只做表现，不改规则坐标）
    if (!e.boss && e.hitTicks > 0) {
      var hk = e.hitTicks / 6, hstep = 6 - e.hitTicks;
      sx += Math.sin(hstep * 2.35 + e.id * 1.7) * s * 0.22 * hk;
      sy += Math.cos(hstep * 2.1 + e.id * 1.3) * s * 0.06 * hk;
      rot += Math.sin(hstep * 2.35 + e.id * 1.7) * 0.13 * hk;
    }
    // 守关将移动动效：沿实际位移方向留 2 层淡墨残影 + 身后金色速度线（仅表现）
    var bmvx = 0, bmvy = 0, bml = 0;
    if (e.boss && prev) {
      bmvx = x - layout.px(R, prev.x); bmvy = y - layout.py(R, prev.y);
      bml = Math.sqrt(bmvx * bmvx + bmvy * bmvy);
    }
    if (e.boss && bml > 0.25) {
      var bu = bmvx / bml, bv = bmvy / bml, bg;
      ctx.save();
      ctx.strokeStyle = 'rgba(236,194,96,' + (0.30 + 0.10 * Math.sin(tm / 70 + e.id)) + ')';
      ctx.lineWidth = Math.max(1.3, s * 0.055);
      ctx.lineCap = 'round';
      for (bg = 0; bg < 3; bg++) {
        var bo = (bg - 1) * s * 0.34, bn = s * (0.72 + 0.22 * bg);
        seg(ctx, sx - bu * bn - bv * bo, sy - bv * bn + bu * bo,
          sx - bu * (bn + s * 0.55) - bv * bo, sy - bv * (bn + s * 0.55) + bu * bo);
      }
      for (bg = 2; bg >= 1; bg--) {
        ctx.save();
        ctx.globalAlpha = 0.15 / bg;
        ctx.translate(sx - bu * s * 0.42 * bg, sy - bv * s * 0.42 * bg);
        ctx.rotate(rot); if (sc !== 1) ctx.scale(sc, sc);
        if (bossNamed) this.bossNameGlyph(ctx, e.name, s, '#6b241c');
        else this.line(ctx, gch, 0, s * 0.08, Math.round(s * 1.5), '#4a2a20', 'center', null, 'brush');
        ctx.restore();
      }
      ctx.restore();
    }
    // 原版敌人是纯黑粗字直接站在行军道上，无墨团底座（32 文档事实 19）
    // 2026-12-26 v3 马谡「攻心」：被攻心的敌人转身（字左右镜像）沿路径倒退
    // 2026-12-28 WD-179：魅惑转化的敌兵——穿越格子时沿来路拖一串粉心（让“往貂蝉身后走”一眼看懂）
    if (e.type === 'converted' && e.cross) {
      var cxs = layout.px(R, e.cross.sx), cys = layout.py(R, e.cross.sy), ctp = (e.cross.t || 0) / Math.max(1, e.cross.total), ci2, cq, chx, chy, chs;
      for (ci2 = 1; ci2 <= 4; ci2++) {
        cq = ctp - ci2 * 0.11;
        if (cq <= 0) continue;
        chx = cxs + (x - cxs) * cq; chy = cys + (y - cys) * cq;
        chs = s * (0.15 - ci2 * 0.022);
        ctx.save();
        ctx.globalAlpha *= 0.72 * (1 - ci2 * 0.18);
        ctx.fillStyle = 'rgba(236,112,154,0.92)';
        circle(ctx, chx - chs * 0.42, chy - chs * 0.32, chs * 0.55); ctx.fill();
        circle(ctx, chx + chs * 0.42, chy - chs * 0.32, chs * 0.55); ctx.fill();
        ctx.beginPath(); ctx.moveTo(chx - chs * 0.95, chy - chs * 0.10); ctx.lineTo(chx, chy + chs * 0.90); ctx.lineTo(chx + chs * 0.95, chy - chs * 0.10); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    ctx.save();
    ctx.translate(sx, sy);
    if (e.retreat) ctx.scale(-1, 1);
    if (rot) ctx.rotate(rot);
    if (sc !== 1) ctx.scale(sc, sc);
    if (bossNamed) {
      // 后期：姓名默认竖排（如「张」在上、「角」在下）；名单里的孙尚香为横排。不再画「将」。
      ctx.fillStyle = 'rgba(176,54,40,0.10)';
      ctx.beginPath();
      ctx.ellipse(0, 0, bnHoriz ? (bnTotal / 2 + bnFs * 0.75) : s * 1.18, bnHoriz ? bnFs * 0.72 : (bnTotal / 2 + bnFs * 0.62), 0, 0, TWO_PI);
      ctx.fill();
      this.bossNameGlyph(ctx, e.name, s, '#4a1512');
    } else if (e.boss) {
      // 前期：不显示名字、不显示「将」，画放大的本波兵种字 + 暗红描边（精英环已在上面画）
      this.line(ctx, gch, 0, s * 0.08, Math.round(s * 1.5), (e.revived || e.corpse) ? '#2f3a2e' : '#241d16', 'center', 'rgba(138,42,32,0.55)', 'brush', 0.08);
    } else if (e.type === 'converted') {
      // 魅惑转化的敌兵：字染成敌兵暗红（粉红描边），背后衬一层淡粉光
      ctx.fillStyle = 'rgba(240,130,168,0.20)';
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.98, s * 0.88, 0, 0, TWO_PI); ctx.fill();
      this.line(ctx, gch, 0, s * 0.08, Math.round(s * 1.3), '#7a1e26', 'center', 'rgba(240,130,165,0.62)', 'brush', 0.08);
    } else {
      this.line(ctx, gch, 0, s * 0.08, Math.round(s * 1.3), (e.revived || e.corpse) ? '#2f3a2e' : '#241d16', 'center', null, 'brush');
    }
    ctx.restore();
    // 2026-12-28 WD-179：魅惑敌兵「桃心裹住字」——套一圈脉动粉心轮廓 + 头顶粉心（敌我一眼可辨）
    if (e.type === 'converted' && !e.boss) {
      var cpulse = 1 + 0.05 * Math.sin(tm / 180 + e.id), cw2 = s * 1.06 * cpulse, ch2 = s * 1.02 * cpulse;
      ctx.save();
      ctx.strokeStyle = 'rgba(232,104,146,0.88)';
      ctx.lineWidth = Math.max(2, s * 0.085);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y + ch2 * 0.72);
      ctx.bezierCurveTo(x - cw2 * 1.15, y + ch2 * 0.10, x - cw2 * 0.98, y - ch2 * 0.82, x, y - ch2 * 0.28);
      ctx.bezierCurveTo(x + cw2 * 0.98, y - ch2 * 0.82, x + cw2 * 1.15, y + ch2 * 0.10, x, y + ch2 * 0.72);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
    // 预警/施法时在头顶写出技能名（读条提示；玩家可据此升级或拖回打断魅惑）
    // 2026-12-28（WD-171）：技能名始终保留并上移到血条上方，竖排姓名也压不住；施法放大/扩散环见上。
    if (e.type === 'converted' && !e.boss) {
      ctx.save();
      var hby = y - s * 1.18 + Math.sin(tm / 160 + e.id) * s * 0.08;
      ctx.fillStyle = 'rgba(232,104,146,0.92)';
      circle(ctx, x - s * 0.10, hby - s * 0.06, s * 0.11); ctx.fill();
      circle(ctx, x + s * 0.10, hby - s * 0.06, s * 0.11); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - s * 0.20, hby - s * 0.01); ctx.lineTo(x, hby + s * 0.20); ctx.lineTo(x + s * 0.20, hby - s * 0.01); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (e.boss && e.cast && e.cast.ticks > 0 && cfg.enemies.BOSS_SKILLS && cfg.enemies.BOSS_SKILLS[e.cast.kind]) {
      this.dyn(ctx, cfg.enemies.BOSS_SKILLS[e.cast.kind].name, x, y - (barTop + s * 0.95), Math.round(s * 0.5), '#8a2a20', 'center');
    }
    // 血条：纯红笔道，无深色底槽；位置跟随竖排姓名/放大字抬高，不压字
    var hpw = s * (bossNamed ? 2.0 : 1.8), hh = Math.max(3, s * 0.16);
    rr(ctx, x - hpw / 2, y - barTop, Math.max(2, hpw * e.hp / e.maxHp), hh, hh / 2);
    ctx.fillStyle = '#c0392b';
    ctx.fill();
    // 2026-12-24 用户裁决：取消「晕」「火」「缓」等显眼文字标记与倒计时徽章/环；
    // 敌方状态一律低调——眩晕只留头顶旋转的满天星（小星星），其余用低透明度细环/小粒子。
    if (e.stun > 0) {
      var dst = (game.time || 0) / 1000, dsi;
      for (dsi = 0; dsi < 3; dsi++) {
        var dsa = dst * 4.2 + dsi * TWO_PI / 3;
        star(ctx, x + Math.cos(dsa) * s * 0.42, y - s * 0.88 + Math.sin(dsa) * s * 0.14,
          s * 0.105, '#ffe08a', '#d9a63c', '#8a621a', 1.2);
      }
    }
    if (e.freeze > 0) {
      // 关羽「僵直」：只在目标周围描一圈很淡的冰霜细边 + 两三颗淡蓝碎晶，不写「僵」字、不画大徽章
      ctx.save();
      ctx.globalAlpha *= 0.42;
      ctx.strokeStyle = 'rgba(160,215,240,0.8)';
      ctx.lineWidth = Math.max(1.5, s * 0.045);
      ctx.beginPath(); ctx.ellipse(x, y, s * 0.56, s * 0.68, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(205,238,255,0.65)';
      for (var fri = 0; fri < 3; fri++) {
        circle(ctx, x + (fri - 1) * s * 0.42, y + s * 0.48 - (fri % 2) * s * 0.16, Math.max(1.3, s * 0.05));
        ctx.fill();
      }
      ctx.restore();
    }
    if (e.burn > 0 || e.dragonBurn > 0) {
      // 灼烧：3 颗小火星向上飘（低调，无「火」字）；赵云「枪出如龙」的 5 秒灼烧同样只显示低调火苗
      var btm = (game.time || 0) / 1000, bri;
      for (bri = 0; bri < 3; bri++) {
        var bph = (btm * 1.6 + bri * 0.37) % 1;
        ctx.fillStyle = 'rgba(232,110,32,' + (0.6 * (1 - bph)) + ')';
        circle(ctx, x + (bri - 1) * s * 0.32 + Math.sin(btm * 3 + bri) * s * 0.06, y + s * 0.35 - bph * s * 0.7,
          Math.max(1.3, s * 0.06 * (1 - bph * 0.5)));
        ctx.fill();
      }
    }
    if (e.slowTicks > 0) {
      // 减速：低透明度淡蓝细环（无「缓」字）
      ctx.save();
      ctx.globalAlpha *= 0.5;
      ctx.strokeStyle = 'rgba(74,127,181,0.6)';
      ctx.lineWidth = Math.max(1.4, s * 0.04);
      ctx.beginPath(); ctx.ellipse(x, y + s * 0.05, s * 0.55, s * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    // 2026-12-26 v3 敌方新状态一律低调（E07：不写文字、不画显眼徽章，只用细线 / 小粒子）
    if (e.vuln > 0) {
      // 李典「易伤」：字右下角两道很淡的碎甲细痕
      ctx.save();
      ctx.globalAlpha *= 0.45 + 0.15 * Math.abs(Math.sin((game.time || 0) / 220));
      ctx.strokeStyle = '#a8563a';
      ctx.lineWidth = Math.max(1.4, s * 0.05);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + s * 0.42, y + s * 0.12); ctx.lineTo(x + s * 0.66, y + s * 0.34);
      ctx.moveTo(x + s * 0.62, y + s * 0.06); ctx.lineTo(x + s * 0.86, y + s * 0.28);
      ctx.stroke();
      ctx.restore();
    }
    if (e.pctBurn) {
      // 黄盖火计 / 诸葛连弩火箭：按攻击力百分比的灼烧——腰侧两颗小火星（比普通灼烧更淡，没有「火」字）
      var pbm = (game.time || 0) / 1000, pbi;
      for (pbi = 0; pbi < 2; pbi++) {
        var pbph = (pbm * 1.3 + pbi * 0.45) % 1;
        ctx.fillStyle = 'rgba(236,120,48,' + (0.5 * (1 - pbph)) + ')';
        circle(ctx, x + (pbi - 0.5) * s * 0.55 + Math.sin(pbm * 2.4 + pbi) * s * 0.05, y + s * 0.3 - pbph * s * 0.55, Math.max(1.2, s * 0.05 * (1 - pbph * 0.5)));
        ctx.fill();
      }
    }
    if (e.moon) {
      // 落月弓·月光：头顶右上一弯很淡的月牙
      ctx.save();
      ctx.globalAlpha *= 0.4 + 0.15 * Math.abs(Math.sin((game.time || 0) / 300));
      ctx.strokeStyle = '#cfe0ff';
      ctx.lineWidth = Math.max(1.6, s * 0.055);
      ctx.beginPath();
      ctx.arc(x + s * 0.52, y - s * 0.62, s * 0.17, 0.5, Math.PI * 1.6);
      ctx.stroke();
      ctx.restore();
    }
    if (e.retreat) {
      // 攻心倒退中：字下方一条淡青的回退细线
      ctx.save();
      ctx.globalAlpha *= 0.55;
      ctx.strokeStyle = '#55cfc5';
      ctx.lineWidth = Math.max(1.6, s * 0.05);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y + s * 0.62); ctx.lineTo(x, y + s * 0.86);
      ctx.moveTo(x - s * 0.14, y + s * 0.76); ctx.lineTo(x, y + s * 0.86); ctx.lineTo(x + s * 0.14, y + s * 0.76);
      ctx.stroke();
      ctx.restore();
    }
    // 2026-12-27 敌将「据守」：金色护盾环 + 六道龟甲纹（护盾值越高越亮；破盾由事件播碎裂）
    if (e.shield > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(240,196,80,' + (0.72 + 0.22 * Math.abs(Math.sin(tm / 150 + e.id))) + ')';
      ctx.lineWidth = Math.max(2.2, s * 0.075);
      ctx.beginPath(); ctx.ellipse(x, y, s * 1.12, s * 0.88, 0, 0, TWO_PI); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,234,150,0.62)';
      ctx.lineWidth = Math.max(1, s * 0.028);
      for (var shi = 0; shi < 6; shi++) {
        var sha = shi * TWO_PI / 6 + tm / 900;
        seg(ctx, x + Math.cos(sha) * s * 0.94, y + Math.sin(sha) * s * 0.73,
          x + Math.cos(sha) * s * 1.12, y + Math.sin(sha) * s * 0.88);
      }
      ctx.restore();
    }
    // 2026-12-27 敌将「黄天」持续中：身周金色符雾环
    if (e.boss && e.htTicks > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(244,206,88,' + (0.45 + 0.25 * Math.abs(Math.sin(tm / 130))) + ')';
      ctx.lineWidth = Math.max(1.8, s * 0.05);
      ctx.beginPath(); ctx.ellipse(x, y, s * 1.24, s * 0.96, 0, 0, TWO_PI); ctx.stroke();
      for (var hti = 0; hti < 4; hti++) {
        var hta = tm / 380 + hti * TWO_PI / 4;
        ctx.fillStyle = 'rgba(250,218,110,0.75)';
        rr(ctx, x + Math.cos(hta) * s * 1.18 - s * 0.07, y + Math.sin(hta) * s * 0.9 - s * 0.10, s * 0.14, s * 0.20, 1);
        ctx.fill();
      }
      ctx.restore();
    }
  }
};

// 2026-12-27 守关将预警法阵：在目标（小兵/空格/路径位置）脚下画脉动圈 + 四角刻线，提示玩家可躲避/打断
Draw.prototype.bossCastMark = function (ctx, R, e, tm, s) {
  var c = e.cast, pts = c && c.pts ? c.pts : [], i, x, y, k, col;
  if (!pts.length) return;
  k = c.kind;
  col = k === 'meihuo' ? 'rgba(232,120,160,' : k === 'fengyin' ? 'rgba(200,204,210,' :
    k === 'suoge' ? 'rgba(120,150,180,' : k === 'fuhuo' ? 'rgba(160,116,72,' :
    k === 'jushou' ? 'rgba(240,200,90,' : k === 'huoqong' ? 'rgba(240,120,40,' :
    k === 'hunluan' ? 'rgba(150,90,200,' : k === 'xuanyun' ? 'rgba(240,210,90,' :
    k === 'qixi' ? 'rgba(110,120,130,' : k === 'shibing' ? 'rgba(170,50,50,' : 'rgba(200,60,44,';
  for (i = 0; i < pts.length; i++) {
    x = layout.px(R, pts[i][0]); y = layout.py(R, pts[i][1]);
    var pulse = 0.5 + 0.5 * Math.abs(Math.sin(tm / 120 + i));
    ctx.save();
    ctx.strokeStyle = col + (0.55 + 0.30 * pulse) + ')';
    ctx.lineWidth = Math.max(2, R.cell * 0.05);
    ctx.beginPath();
    ctx.ellipse(x, y, R.cell * (0.34 + 0.12 * pulse), R.cell * (0.26 + 0.10 * pulse), 0, 0, TWO_PI);
    ctx.stroke();
    ctx.strokeStyle = col + '0.45)';
    ctx.lineWidth = Math.max(1.2, R.cell * 0.025);
    var rr2 = R.cell * 0.42;
    seg(ctx, x - rr2, y - rr2 * 0.72, x - rr2 * 0.62, y - rr2 * 0.72);
    seg(ctx, x + rr2, y + rr2 * 0.72, x + rr2 * 0.62, y + rr2 * 0.72);
    ctx.restore();
  }
};

// 2026-12-24 赵云专武·枪出如龙：
// 赵云形态短暂变化（银白龙鳞龙甲卡约 0.62 秒，不染红卡框）→ 枪尖变红、枪身变大、赵字向外刺出、火龙环绕 →
// 600ms 火焰沿真实敌军点位（全部在路径上）扫过；首击与 5 秒灼烧由 core 结算，敌方只显示低调火苗（见 draw.enemies）。
Draw.prototype.drawQiangchuLong = function (ctx, s, an, cell, R) {
  var tl = animCfg.timeline.qiangchurulong || { total: 920, hitAt: 600 };
  var tt = s.clock || 0, hitAt = tl.hitAt || 600;
  var sx = layout.px(R, an.x1), sy = layout.py(R, an.y1);
  var W = [], pts = an.pts || [], i, k, wp, qLerp = function (a, b, p) { return a + (b - a) * p; };
  for (i = 0; i < pts.length; i++) W.push([layout.px(R, pts[i][0]), layout.py(R, pts[i][1])]);
  // 主刺方向：取离赵云最近的敌人（与真实普攻选最近目标一致），没有敌人则朝左
  var near = null, nd = 1e18, ddx, ddy, dd;
  for (i = 0; i < W.length; i++) {
    ddx = W[i][0] - sx; ddy = W[i][1] - sy; dd = ddx * ddx + ddy * ddy;
    if (dd < nd) { nd = dd; near = W[i]; }
  }
  var tx0 = near ? near[0] : sx - cell * 3, ty0 = near ? near[1] : sy;
  var ax = tx0 - sx, ay = ty0 - sy, al = Math.sqrt(ax * ax + ay * ay) || 1;
  var dirx = ax / al, diry = ay / al, ang = Math.atan2(diry, dirx);
  var gripX = sx + dirx * cell * 0.88, gripY = sy + diry * cell * 0.88;

  // ① 赵云形态短暂变化：银白龙鳞龙甲卡（0–620ms），随后自然恢复原金色卡
  var tf = 0;
  if (tt < 140) tf = strokeGeom.easeOut(tt / 140);
  else if (tt < 540) tf = 1;
  else if (tt < 620) tf = 1 - strokeGeom.easeOut((tt - 540) / 80);
  if (tf > 0.01) {
    var rx = sx - cell, ry = sy - cell * 0.5, cw = cell * 2, ch = cell;
    ctx.save(); ctx.globalAlpha *= clamp01(tf);
    ctx.fillStyle = '#eaf4fd';
    ctx.fillRect(rx + cell * 0.035, ry + cell * 0.035, cw - cell * 0.07, ch - cell * 0.07);
    ctx.save(); ctx.beginPath(); ctx.rect(rx + cell * 0.035, ry + cell * 0.035, cw - cell * 0.07, ch - cell * 0.07); ctx.clip();
    ctx.strokeStyle = 'rgba(92,160,220,0.34)'; ctx.lineWidth = Math.max(1, cell * 0.022);
    for (i = 0; i < 4; i++) {
      for (k = 0; k < 7; k++) {
        var scx = rx + cell * 0.14 + k * cw / 6.4 + ((i % 2) ? cell * 0.10 : 0), scy = ry + cell * 0.11 + i * cell * 0.27;
        ctx.beginPath(); ctx.arc(scx, scy, cell * 0.14, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
      }
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(138,204,255,0.98)'; ctx.lineWidth = Math.max(2, cell * 0.055);
    ctx.shadowColor = 'rgba(128,200,255,0.95)'; ctx.shadowBlur = cell * 0.18;
    ctx.strokeRect(rx + cell * 0.04, ry + cell * 0.04, cw - cell * 0.08, ch - cell * 0.08);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1, cell * 0.020);
    ctx.strokeRect(rx + cell * 0.095, ry + cell * 0.095, cw - cell * 0.19, ch - cell * 0.19);
    ctx.font = 'bold ' + Math.round(cell * 0.48) + 'px "KaiTi","STKaiti","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.5, cell * 0.03); ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.fillStyle = '#1e456b';
    var cx1 = rx + cw * 0.25, cx2 = rx + cw * 0.75, ccy = sy + cell * 0.015;
    if (tt < 205) {
      ctx.strokeText('赵', cx1, ccy); ctx.fillText('赵', cx1, ccy);
    } else {
      ctx.strokeStyle = 'rgba(86,160,225,0.62)'; ctx.lineWidth = Math.max(1.4, cell * 0.03);
      var sw = (tt / 90) % (Math.PI * 2);
      ctx.beginPath(); ctx.arc(cx1, ccy, cell * 0.19, sw, sw + Math.PI * 1.35); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx1, ccy, cell * 0.10, -sw, -sw + Math.PI * 1.15); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.88)'; ctx.lineWidth = Math.max(1.1, cell * 0.03);
    }
    ctx.strokeText('云', cx2, ccy); ctx.fillText('云', cx2, ccy);
    ctx.restore();
  }

  // ② 路径火焰带：从卡面握把沿全部被命中的敌军（按由近到远排序）推进；600ms 命中后淡出
  var sorted = W.slice();
  sorted.sort(function (a, b) { return ((a[0] - sx) * (a[0] - sx) + (a[1] - sy) * (a[1] - sy)) - ((b[0] - sx) * (b[0] - sx) + (b[1] - sy) * (b[1] - sy)); });
  var segs = [], fx0 = gripX, fy0 = gripY;
  for (i = 0; i < sorted.length; i++) {
    var qx = sorted[i][0], qy = sorted[i][1], qdx = qx - fx0, qdy = qy - fy0;
    segs.push({ x0: fx0, y0: fy0, x1: qx, y1: qy, len: Math.sqrt(qdx * qdx + qdy * qdy) });
    fx0 = qx; fy0 = qy;
  }
  function traceQFire(ctx2, segList, limit) {
    var rem = limit, j, sg, frac, ex, ey;
    ctx2.moveTo(segList[0].x0, segList[0].y0); ex = segList[0].x0; ey = segList[0].y0;
    for (j = 0; j < segList.length; j++) {
      sg = segList[j];
      if (rem >= sg.len) { ctx2.lineTo(sg.x1, sg.y1); ex = sg.x1; ey = sg.y1; rem -= sg.len; }
      else {
        frac = sg.len > 0 ? rem / sg.len : 0;
        ex = qLerp(sg.x0, sg.x1, frac); ey = qLerp(sg.y0, sg.y1, frac);
        ctx2.lineTo(ex, ey); break;
      }
    }
    return { x: ex, y: ey };
  }
  if (segs.length) {
    var qProg = -1, qAlpha = 0;
    if (tt >= 260 && tt < hitAt) { qProg = strokeGeom.easeInOut((tt - 260) / (hitAt - 260)); qAlpha = 0.95; }
    else if (tt >= hitAt && tt < hitAt + 240) { qProg = 1; qAlpha = 0.9 * (1 - (tt - hitAt) / 240); }
    if (qProg >= 0 && qAlpha > 0.01) {
      var qTotal = 0, qLimit, qEnd;
      for (i = 0; i < segs.length; i++) qTotal += segs[i].len;
      qLimit = qTotal * clamp01(qProg);
      ctx.save(); ctx.globalAlpha *= clamp01(qAlpha); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      var qStrokes = [
        { w: cell * 0.34, c: 'rgba(255,92,32,0.22)' },
        { w: cell * 0.16, c: 'rgba(255,116,42,0.62)' },
        { w: cell * 0.06, c: 'rgba(255,234,170,0.90)' }
      ];
      for (i = 0; i < qStrokes.length; i++) {
        ctx.strokeStyle = qStrokes[i].c; ctx.lineWidth = Math.max(1.4, qStrokes[i].w);
        ctx.beginPath(); qEnd = traceQFire(ctx, segs, qLimit); ctx.stroke();
      }
      if (qEnd) {
        ctx.fillStyle = 'rgba(255,110,40,0.55)'; circle(ctx, qEnd.x, qEnd.y, cell * 0.20); ctx.fill();
        ctx.fillStyle = 'rgba(255,238,180,0.92)'; circle(ctx, qEnd.x, qEnd.y, cell * 0.085); ctx.fill();
        for (k = 0; k < 5; k++) {
          var qfp = tt / 420 + k * 0.21; qfp = qfp - Math.floor(qfp);
          ctx.globalAlpha = (1 - qfp) * 0.6 * qAlpha;
          ctx.fillStyle = k % 2 ? '#ffd882' : '#ff8a3c';
          circle(ctx, qEnd.x + Math.sin(tt / 80 + k * 2.0) * cell * 0.16, qEnd.y - qfp * cell * 0.26, cell * (0.04 - 0.018 * qfp));
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  // ③ 枪身变大 + 枪尖变红 + 火龙环绕 + 赵字向外刺出
  var fadeOut = tt > hitAt ? clamp01(1 - (tt - (hitAt + 30)) / 230) : 1;
  if (fadeOut > 0.01) {
    var grow = strokeGeom.easeOut(clamp01((tt - 30) / 430));
    var lenPx = cell * qLerp(1.25, 2.96, grow);
    if (tt >= hitAt && tt < hitAt + 160) lenPx += Math.sin((tt - hitAt) / 17) * cell * 0.045;
    var alpha = clamp01((tt - 16) / 50) * fadeOut;
    if (alpha > 0.01) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(gripX, gripY); ctx.rotate(ang);
      var sw2 = Math.max(3, lenPx * 0.060), bh2 = lenPx * 0.080;
      // 加粗的大枪身（龙胆亮银枪原型放大）
      ctx.save();
      ctx.shadowColor = 'rgba(140,208,255,0.9)'; ctx.shadowBlur = cell * 0.20; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(206,227,244,0.98)'; ctx.lineWidth = sw2;
      ctx.beginPath(); ctx.moveTo(lenPx * 0.03, 0); ctx.lineTo(lenPx * 0.79, 0); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(252,254,255,0.86)'; ctx.lineWidth = Math.max(1.2, sw2 * 0.26); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(lenPx * 0.05, -sw2 * 0.18); ctx.lineTo(lenPx * 0.79, -sw2 * 0.18); ctx.stroke();
      ctx.fillStyle = '#e8be62';
      for (i = 0; i < 4; i++) {
        var qbx = lenPx * (0.16 + 0.17 * i);
        ctx.fillRect(qbx - lenPx * 0.012, -sw2 * 0.62, lenPx * 0.024, sw2 * 1.24);
      }
      // 枪尖变红：银叶枪头赤红炽热渐变 + 红芒
      ctx.save();
      ctx.shadowColor = 'rgba(255,70,30,0.98)'; ctx.shadowBlur = cell * 0.24 * (0.85 + 0.15 * Math.sin(tt / 45));
      var qgr = ctx.createLinearGradient(lenPx * 0.77, 0, lenPx, 0);
      qgr.addColorStop(0, 'rgba(255,156,72,0.96)');
      qgr.addColorStop(0.52, 'rgba(255,56,30,0.98)');
      qgr.addColorStop(1, 'rgba(255,236,194,0.98)');
      ctx.fillStyle = qgr;
      ctx.beginPath();
      ctx.moveTo(lenPx * 0.995, 0);
      ctx.quadraticCurveTo(lenPx * 0.93, -bh2, lenPx * 0.80, -bh2 * 0.55);
      ctx.lineTo(lenPx * 0.775, 0);
      ctx.lineTo(lenPx * 0.80, bh2 * 0.55);
      ctx.quadraticCurveTo(lenPx * 0.93, bh2, lenPx * 0.995, 0);
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,244,214,0.9)'; ctx.lineWidth = Math.max(1.1, lenPx * 0.009);
      ctx.beginPath(); ctx.moveTo(lenPx * 0.80, 0); ctx.lineTo(lenPx * 0.98, 0); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = 'rgba(255,94,40,0.32)';
      circle(ctx, lenPx, 0, cell * 0.15 * (0.9 + 0.1 * Math.sin(tt / 42))); ctx.fill();
      ctx.fillStyle = 'rgba(255,238,196,0.72)';
      circle(ctx, lenPx, 0, cell * 0.065); ctx.fill();

      // 火龙环绕枪身（本地坐标：+x 朝目标方向）
      if (tt >= 200) {
        var da = clamp01((tt - 200) / 160);
        ctx.save(); ctx.globalAlpha *= da;
        var dn = 24, dpts = [], dph = tt / 150, df, dpos, doff;
        for (i = 0; i <= dn; i++) {
          df = i / dn;
          dpos = lenPx * (0.20 + 0.68 * df);
          doff = Math.sin(df * Math.PI * 4.6 - dph) * cell * (0.07 + 0.13 * df);
          dpts.push({ x: dpos, y: doff });
        }
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        var dpass = [
          { w: cell * 0.20, c: 'rgba(255,92,32,0.26)' },
          { w: cell * 0.090, c: '#ff6a2a' },
          { w: cell * 0.036, c: '#ffe08a' }
        ];
        for (k = 0; k < dpass.length; k++) {
          ctx.strokeStyle = dpass[k].c; ctx.lineWidth = Math.max(1.6, dpass[k].w);
          ctx.beginPath();
          for (i = 0; i < dpts.length; i++) { if (i === 0) ctx.moveTo(dpts[i].x, dpts[i].y); else ctx.lineTo(dpts[i].x, dpts[i].y); }
          ctx.stroke();
        }
        // 背鳍火刺
        ctx.fillStyle = 'rgba(255,196,92,0.85)';
        for (i = 3; i < dpts.length - 2; i += 3) {
          var pnx = dpts[i].x - dpts[i - 1].x, pny = dpts[i].y - dpts[i - 1].y;
          var pnl = Math.sqrt(pnx * pnx + pny * pny) || 1;
          var ppx = -pny / pnl, ppy = pnx / pnl, psd = (Math.sin(i * 1.7) > 0) ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(dpts[i].x + pnx / pnl * cell * 0.06, dpts[i].y + pny / pnl * cell * 0.06);
          ctx.lineTo(dpts[i].x + ppx * psd * cell * 0.16, dpts[i].y + ppy * psd * cell * 0.16);
          ctx.lineTo(dpts[i].x - pnx / pnl * cell * 0.05, dpts[i].y - pny / pnl * cell * 0.05);
          ctx.closePath(); ctx.fill();
        }
        // 龙首（在螺旋前端，面向目标方向）
        var dhp = dpts[dpts.length - 1];
        ctx.save(); ctx.translate(dhp.x, dhp.y);
        ctx.shadowColor = 'rgba(255,82,32,0.95)'; ctx.shadowBlur = cell * 0.20;
        ctx.fillStyle = '#ff6a2a';
        ctx.beginPath();
        ctx.moveTo(-cell * 0.20, cell * 0.03);
        ctx.quadraticCurveTo(-cell * 0.02, -cell * 0.16, cell * 0.22, -cell * 0.07);
        ctx.lineTo(cell * 0.34, 0);
        ctx.lineTo(cell * 0.22, cell * 0.07);
        ctx.quadraticCurveTo(-cell * 0.02, cell * 0.15, -cell * 0.20, cell * 0.03);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = Math.max(1.6, cell * 0.036); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, -cell * 0.09); ctx.quadraticCurveTo(-cell * 0.11, -cell * 0.25, -cell * 0.25, -cell * 0.20); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cell * 0.08, -cell * 0.10); ctx.quadraticCurveTo(cell * 0.00, -cell * 0.26, -cell * 0.16, -cell * 0.28); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff3b0'; circle(ctx, cell * 0.14, -cell * 0.035, cell * 0.032); ctx.fill();
        ctx.fillStyle = '#5a1708'; circle(ctx, cell * 0.148, -cell * 0.035, cell * 0.014); ctx.fill();
        ctx.strokeStyle = 'rgba(255,226,144,0.92)'; ctx.lineWidth = Math.max(1.0, cell * 0.018);
        ctx.beginPath(); ctx.moveTo(cell * 0.29, -cell * 0.02); ctx.quadraticCurveTo(cell * 0.42, -cell * 0.10, cell * 0.46, cell * 0.02); ctx.stroke();
        ctx.fillStyle = 'rgba(255,236,164,0.92)';
        ctx.beginPath(); ctx.moveTo(cell * 0.25, 0);
        ctx.lineTo(cell * 0.47 + Math.sin(tt / 55) * cell * 0.04, cell * 0.05);
        ctx.lineTo(cell * 0.39, 0); ctx.lineTo(cell * 0.44, -cell * 0.035);
        ctx.closePath(); ctx.fill();
        ctx.restore();
        // 外飘火星
        for (k = 0; k < 10; k++) {
          var qfp2 = ((tt / 760 + k * 0.137) % 1 + 1) % 1;
          var qbi = (k * 7) % 21;
          ctx.fillStyle = k % 3 === 0 ? '#ffe38e' : '#ff8a3c';
          ctx.globalAlpha = (1 - qfp2) * 0.65 * da * alpha;
          circle(ctx, dpts[qbi].x + Math.sin(tt / 90 + k * 1.9) * cell * 0.16, dpts[qbi].y + Math.cos(tt / 110 + k * 2.3) * cell * 0.12 - qfp2 * cell * 0.18, cell * (0.026 - 0.012 * qfp2));
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();

      // 赵字向外（朝目标方向）刺出，压在火龙上层
      if (tt >= 190) {
        var maxProj = cell * 2;
        for (i = 0; i < W.length; i++) {
          var proj = (W[i][0] - sx) * dirx + (W[i][1] - sy) * diry;
          if (proj > maxProj) maxProj = proj;
        }
        var gp = clamp01((tt - 190) / (hitAt - 190)), ge = strokeGeom.easeOut(gp);
        var gdist = qLerp(cell * 0.5, maxProj + cell * 0.45, ge);
        var gx = sx + dirx * gdist, gy = sy + diry * gdist, gsz = cell * qLerp(0.58, 1.42, ge);
        // 赵字不能刺出棋盘/画布被裁切（敌人在最左路径格时按字号半宽收回到棋盘内）
        var ghalf = gsz * 0.56;
        if (gx < R.x + ghalf) gx = R.x + ghalf;
        if (gx > R.x + R.w - ghalf) gx = R.x + R.w - ghalf;
        if (gy < R.y + ghalf) gy = R.y + ghalf;
        if (gy > R.y + R.h - ghalf) gy = R.y + R.h - ghalf;
        ctx.save(); ctx.globalAlpha *= alpha; ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255,226,150,0.38)'; ctx.lineWidth = Math.max(4, cell * 0.14);
        ctx.beginPath(); ctx.moveTo(gx - dirx * gsz * 0.45, gy - diry * gsz * 0.45); ctx.lineTo(gripX, gripY); ctx.stroke();
        ctx.restore();
        ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(gx, gy); ctx.rotate(-0.04);
        ctx.font = 'bold ' + Math.round(gsz) + 'px "KaiTi","STKaiti","SimSun",serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        ctx.shadowColor = 'rgba(255,128,44,0.95)'; ctx.shadowBlur = gsz * 0.32;
        ctx.lineWidth = Math.max(2.2, gsz * 0.105); ctx.strokeStyle = 'rgba(140,58,18,0.90)'; ctx.strokeText('赵', 0, 0);
        var qg = ctx.createLinearGradient(0, -gsz * 0.55, 0, gsz * 0.55);
        qg.addColorStop(0, '#fffbe8'); qg.addColorStop(0.55, '#ffe6a6'); qg.addColorStop(1, '#ffb75c');
        ctx.fillStyle = qg; ctx.fillText('赵', 0, 0);
        ctx.shadowBlur = 0; ctx.lineWidth = Math.max(1.1, gsz * 0.028); ctx.strokeStyle = 'rgba(255,248,220,0.88)'; ctx.strokeText('赵', 0, 0);
        ctx.restore();
      }
    }
  }
};

// v0.6.26：敌将掉落的武器碎片小签。我方掉落（b=0）亮色可点；对手掉落（b=1）灰暗并标「对手」，点了也捡不了。
// 底部红条是剩余存在时间（ttlTicks），到 0 就消失。
Draw.prototype.drops = function (ctx, L, game, alpha) {
  var R = L.board, bt = game.battle, list = bt.drops || [], i, dr, x, y, def, name, own, w, h, fs, remain, bob, g, sealR, sx, bw, pulse, S = metaCfg.SHARDS;
  var cell = R.cell;
  for (i = 0; i < list.length; i++) {
    dr = list[i];
    if (dr.picked || bt.tick >= dr.expireTick) continue;
    x = layout.px(R, dr.x);
    y = layout.py(R, dr.y) - cell * 0.42;
    def = cfg.units.WEAPONS[dr.d];
    name = def ? def.name : '武器';
    own = dr.b === 0;
    h = Math.max(28, Math.round(cell * 0.36));
    fs = Math.max(12, Math.min(19, Math.round(h * 0.5)));
    w = Math.max(h + 20, name.length * fs + h + 18);
    remain = Math.max(0, (dr.expireTick - bt.tick) / (S.ttlTicks || 300));
    bob = own ? Math.sin((game.time || 0) / 260 + i * 1.7) * 2 : 0;
    y += bob;
    ctx.save();
    ctx.globalAlpha = own ? 1 : 0.62;
    rr(ctx, x - w / 2 + 2, y - h / 2 + 3, w, h, 7);
    ctx.fillStyle = 'rgba(20,14,8,0.28)';
    ctx.fill();
    rr(ctx, x - w / 2, y - h / 2, w, h, 7);
    g = ctx.createLinearGradient(0, y - h / 2, 0, y + h / 2);
    g.addColorStop(0, own ? '#fff8e2' : '#d8d0be');
    g.addColorStop(1, own ? '#f0dfb4' : '#b8ac96');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = own ? '#8a4a22' : '#4a463c';
    ctx.lineWidth = own ? 2.6 : 2;
    ctx.stroke();
    sealR = h * 0.32;
    sx = x - w / 2 + h * 0.42;
    circle(ctx, sx, y, sealR);
    ctx.fillStyle = own ? '#a8382c' : '#55524a';
    ctx.fill();
    ctx.strokeStyle = own ? '#5e1c14' : '#2c2a24';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    this.line(ctx, '碎', sx, y + 1, Math.round(sealR * 1.25), '#fff4d8', 'center', null, 'kai');
    this.line(ctx, name, x - w / 2 + h * 0.72 + (w - h * 0.72) / 2 - 4, y + 1, fs, own ? '#3a2a18' : '#3c3830', 'center', null, 'kai');
    if (!own) this.dyn(ctx, '对手', x, y - h / 2 - 11, 14, '#4a463c');
    bw = w - 12;
    rr(ctx, x - bw / 2, y + h / 2 - 5, bw, 4, 2);
    ctx.fillStyle = 'rgba(70,50,30,0.22)';
    ctx.fill();
    rr(ctx, x - bw / 2, y + h / 2 - 5, Math.max(1, bw * remain), 4, 2);
    ctx.fillStyle = own ? '#c0392b' : '#6a665c';
    ctx.fill();
    if (own) {
      pulse = 0.55 + 0.35 * Math.abs(Math.sin((game.time || 0) / 240 + i));
      ctx.strokeStyle = 'rgba(240,190,80,' + pulse.toFixed(3) + ')';
      ctx.lineWidth = 2;
      circle(ctx, x, y, Math.max(w, h) * 0.56);
      ctx.stroke();
    }
    ctx.restore();
  }
};

Draw.prototype.dou = function (ctx, R, game, bi) {
  var B = game.battle.boards[bi], map = game.battle.map, p = map.dou[bi];
  var x = layout.px(R, p[0]), y = layout.py(R, p[1]);
  var cell = R.cell;
  // 2026-12-23 用户要求严格参考原版：
  // ① “斗”字和上方红心都要够大；② 只显示 3 颗爱心表示血量，不再画上限 9 的额外空白心。
  ovalFill(ctx, x, y + cell * 0.36, cell * 0.27, cell * 0.09, 'rgba(60,48,36,0.25)');
  // 2026-12-24 张飞 Lv5 雷蛇预兆：阿斗危急（只剩 1 心）时斗周围脉动红圈（UI 警示，不是敌方状态）
  if (bi === 0 && B.hearts <= 1 && !B.dead) {
    var up = 0.5 + 0.5 * Math.abs(Math.sin((game.time || 0) / 220));
    ctx.save();
    ctx.strokeStyle = 'rgba(201,48,44,' + (0.55 + 0.35 * up) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.06);
    ctx.beginPath(); ctx.ellipse(x, y + cell * 0.06, cell * (0.62 + 0.08 * up), cell * (0.66 + 0.08 * up), 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  crown(ctx, x, y - cell * 0.06, cell * 0.17, '#d9a63c');
  this.line(ctx, '斗', x, y + cell * 0.13, Math.round(cell * 0.58), '#2f241a');
  var show = 3, i, hx, hy;
  var r = Math.max(4, cell * 0.072), gapX = cell * 0.205;
  var cur = Math.min(B.hearts, show);
  for (i = 0; i < show; i++) {
    hx = x + (i - (show - 1) / 2) * gapX;
    hy = y - cell * 0.33;
    if (i < cur) heart(ctx, hx, hy, r);
    else heart(ctx, hx, hy, r, true);
  }
};

Draw.prototype.bench = function (ctx, L, game, buttons) {
  // 2026-12-27 征兵刷新逐个出现：新补的格子按 slots 顺序，每张延迟 65ms、弹出 170ms；
  // 5 张全空时最后一张在 4×65+170 = 430ms 完成，满足“整体 ≤0.5 秒”。已有牌不参与动画。
  var B = game.battle.boards[0], i, r, it, rv = game.benchReveal, vis, k, rt, pp, sc, al, cx, cy;
  for (i = 0; i < L.hand.length; i++) {
    r = L.hand[i];
    // 手牌格与棋盘白格同一套白瓦片材质（33 文档事实 7）
    this.whiteTile(ctx, r);
    it = B.bench[i];
    if (it) {
      vis = true; sc = 1; al = 1;
      if (rv && rv.slots && rv.slots.length) {
        k = rv.slots.indexOf(i);
        if (k >= 0) {
          rt = game.time - rv.at - k * 65;
          if (rt < 0) vis = false;
          else if (rt < 170) {
            pp = rt / 170;
            sc = 0.68 + 0.32 * easeOutBack(pp);
            al = Math.min(1, pp * 2.4);
          }
        }
      }
      if (vis) {
        cx = r.x + r.w / 2; cy = r.y + r.h / 2;
        if (sc !== 1 || al < 1) {
          ctx.save();
          ctx.globalAlpha *= al;
          ctx.translate(cx, cy);
          ctx.scale(sc, sc);
          ctx.translate(-cx, -cy);
          this.cardFace(ctx, r, it, game);
          ctx.restore();
        } else {
          this.cardFace(ctx, r, it, game);
        }
        if (game.selected && game.selected.from === 'bench' && game.selected.idx === i) {
          ctx.strokeStyle = GOLD;
          ctx.lineWidth = 3;
          rr(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
          ctx.stroke();
        }
      }
    }
    buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'bench:' + i });
  }
};

// 2026-12-21 用户第 9 条：征兵栏 5/5 全满、且己方还有荒地时，手牌右侧显示
// "看广告 +2 铲子"按钮；否则不画、也不注册点击。
// 2026-12-28 审查 E3：广告位只有在平台真正接入 SDK（p.adReady=true）时才出现；
// 原型（web/微信未接广告）不画按钮，避免玩家点 0 秒假广告白拿奖励。
Draw.prototype.adShovelBtn = function (ctx, L, game, buttons) {
  var B = game.battle.boards[0], r = L.adShovel, i, full = true, hasWaste = B.wasteCells().length > 0;
  // 2026-12-29 WD-183：平台接了广告 或 后台免广告用户（白名单/全体免广告）都显示该按钮
  var adsFree = game.adFree && game.adFree();
  if (!adsFree && (!game.p || !game.p.adReady)) return;
  for (i = 0; i < B.bench.length; i++) if (!B.bench[i]) full = false;
  if (!full || !hasWaste || game.battle.ended) return;
  var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  rr(ctx, r.x, r.y, r.w, r.h, Math.max(6, r.w * 0.14));
  ctx.fillStyle = '#c99a3a';
  ctx.fill();
  ctx.strokeStyle = '#6a4a18';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  this.shovelIcon(ctx, cx, cy - r.h * 0.2, r.w * 0.38);
  this.line(ctx, adsFree ? '免广告' : '看广告', cx, cy + r.h * 0.02, Math.max(11, Math.round(r.w * 0.19)), '#fff4d8', 'center', '#5a3a12');
  this.line(ctx, '+2 铲子', cx, cy + r.h * 0.2, Math.max(10, Math.round(r.w * 0.165)), '#fff4d8', 'center', '#5a3a12');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'adShovel' });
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
  // v0.6.15：手牌/征兵牌兵种字与棋盘一致，改用行楷不加粗（troop 栈）；char 字保持原样。
  if (it.kind === 'troop') {
    this.line(ctx, ch, cx, cy - 2, Math.round(r.h * 0.64), INK, 'center', null, 'troop');
  } else {
    this.line(ctx, ch, cx, cy - 2, Math.round(r.h * 0.6), '#8a2a20');
  }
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
  // 2026-12-23 重画铲子：木柄 + D 形握把 + 铁箍 + 圆肩钢铲头（带中脊高光），
  // 不再是旧版一根细棍加三角铁片。
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.42);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#6b4520';
  ctx.lineWidth = Math.max(2, s * 0.13);
  seg(ctx, 0, -s * 0.62, 0, s * 0.20);
  ctx.strokeStyle = '#b47c3c';
  ctx.lineWidth = Math.max(1.2, s * 0.07);
  seg(ctx, 0, -s * 0.60, 0, s * 0.18);
  // D 形握把
  ctx.strokeStyle = '#6b4520';
  ctx.lineWidth = Math.max(2, s * 0.11);
  ctx.beginPath();
  ctx.arc(0, -s * 0.68, s * 0.15, Math.PI * 1.02, Math.PI * 1.98);
  ctx.stroke();
  ctx.strokeStyle = '#b47c3c';
  ctx.lineWidth = Math.max(1.2, s * 0.055);
  ctx.beginPath();
  ctx.arc(0, -s * 0.68, s * 0.15, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();
  // 铁箍
  ctx.beginPath();
  ctx.moveTo(-s * 0.13, s * 0.14);
  ctx.lineTo(s * 0.13, s * 0.14);
  ctx.lineTo(s * 0.13, s * 0.27);
  ctx.lineTo(-s * 0.13, s * 0.27);
  ctx.closePath();
  ctx.fillStyle = '#8e979c';
  ctx.fill();
  ctx.strokeStyle = '#4e565a';
  ctx.lineWidth = Math.max(1, s * 0.04);
  ctx.stroke();
  // 宽肩圆尖钢铲头
  ctx.beginPath();
  ctx.moveTo(-s * 0.27, s * 0.24);
  ctx.lineTo(s * 0.27, s * 0.24);
  ctx.lineTo(s * 0.31, s * 0.52);
  ctx.quadraticCurveTo(s * 0.26, s * 0.76, 0, s * 0.86);
  ctx.quadraticCurveTo(-s * 0.26, s * 0.76, -s * 0.31, s * 0.52);
  ctx.closePath();
  ctx.fillStyle = '#cfd7db';
  ctx.fill();
  ctx.strokeStyle = '#4e565a';
  ctx.lineWidth = Math.max(1.2, s * 0.06);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = Math.max(1, s * 0.045);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.27);
  ctx.lineTo(0, s * 0.76);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.beginPath();
  ctx.moveTo(-s * 0.17, s * 0.31);
  ctx.lineTo(-s * 0.19, s * 0.53);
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
        var wShort = w.short || w.desc;
        var ph = 30 + Math.ceil(wShort.length / cpl) * 17 + 8;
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
        this.para(ctx, wShort, px2 + 12, py2 + 34, pw - 24, 14, 'rgba(244,234,208,0.9)', 17);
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

// 拖动时的攻击范围预览：以悬停格为圆心画圆，半径 = 这个单位的有效射程 + 半格（与 core 命中距离同口径）。
// 原版 64/87 秒实机帧实测：枪的圆半径 135px = 2.5 格（射程 2 格 + 半格），圆内提亮约 +13%、圆边一道灰线；
// 所有兵种与武将都画圆（含枪/矛这种直线穿透，用户 2026-12-20 裁决"所有武器攻击都呈现圆形范围"）。
Draw.prototype.rangeRing = function (ctx, L, game) {
  var d = game.drag, sel = game.selected, bt = game.battle, B, it, ext, cells, r, cx, cy, cr, pick;
  if (!bt || bt.ended || game.overlay) return;
  B = bt.boards[0];
  it = null;
  if (d && d.moved && d.cell >= 0) {
    // 拖动中：按悬停落点预览（原逻辑）
    pick = d;
    it = pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx];
    // 2026-12-26 用户裁决：从棋盘武将某一格拖出只是单个名字字（会拆开武将），不显示整张武将的射程圆
    if (pick.from === 'board' && it && it.kind === 'hero') return;
    cells = hints.rangeCircle(bt, pick);
    if (cells <= 0 && !hints.rangeRays(bt, pick)) return;
    // 武将宽牌（2~3 格）落点从悬停格起横排/竖排铺开，攻击中心要跟着占格中点走
    ext = it && it.kind === 'hero' ? Math.max(1, it.ext || 1) : 1;
    r = layout.cellRect(L.board, pick.cell, layout.COLS);
    cx = r.x + r.w / 2 + ((it && it.dir === 1) ? 0 : (ext - 1) * r.w / 2);
    cy = r.y + r.h / 2 + ((it && it.dir === 1) ? (ext - 1) * r.h / 2 : 0);
  } else if (!d && sel && sel.from === 'board') {
    // 点击选中（未拖动）：也显示该兵种/武将的攻击范围；散字没有攻击范围（rangeCircle=0）
    pick = sel;
    it = B.cellUnit[sel.idx];
    if (!it) return;
    cells = hints.rangeCircle(bt, pick);
    if (cells <= 0 && !hints.rangeRays(bt, pick)) return;
    cr = this.unitRect(L.board, it, B.map.cols);
    cx = cr.x + cr.w / 2;
    cy = cr.y + cr.h / 2;
  } else return;
  // 2026-12-27 弩兵：贯穿棋盘的一横一竖高亮带（同行/同列不限格数）；
  // 2026-12-28：补射 3 格（+半格 = 3.5 格）也画一个淡圆，让玩家知道放在哪里都能射
  if (hints.rangeRays(bt, pick)) {
    var RR = L.board, band = RR.cell * 0.94;
    if (cells > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cells * RR.cell, 0, TWO_PI);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,50,42,0.28)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(RR.x, cy - band / 2, RR.w, band);
    ctx.fillRect(cx - band / 2, RR.y, band, RR.h);
    ctx.strokeStyle = 'rgba(60,50,42,0.32)';
    ctx.lineWidth = 2;
    seg(ctx, RR.x, cy - band / 2, RR.x + RR.w, cy - band / 2);
    seg(ctx, RR.x, cy + band / 2, RR.x + RR.w, cy + band / 2);
    seg(ctx, cx - band / 2, RR.y, cx - band / 2, RR.y + RR.h);
    seg(ctx, cx + band / 2, RR.y, cx + band / 2, RR.y + RR.h);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, cells * L.board.cell, 0, TWO_PI);
  ctx.fillStyle = 'rgba(255,255,255,0.20)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,50,42,0.42)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
};

Draw.prototype.ghost = function (ctx, L, game) {
  var d = game.drag, B, it, ext, cw, ch, w, h, r, k, cur, hero, htier, hw, hh, ch2, kk;
  if (!d || !d.moved) return;
  B = game.battle.boards[0];
  it = d.from === 'board' ? B.cellUnit[d.idx] : B.bench[d.idx];
  if (!it) return;
  // 2026-12-26 用户裁决：从武将宽牌上拖出只能一个字一个字地动，影子始终只画被拖的那一个字
  //（悬停空地、其他单位、武将格或没悬停在棋盘格上都一样），所见即所得。
  if (d.from === 'board' && it.kind === 'hero') {
    hero = cfg.units.HEROES[it.hero];
    var cols = B.map.cols, chIdx = -1, cells = [];
    for (k = 0; k < (it.ext || 1); k++) cells.push(it.dir === 1 ? it.cell + k * cols : it.cell + k);
    for (k = 0; k < cells.length; k++) if (cells[k] === d.idx) chIdx = k;
    if (chIdx >= 0) {
      ch2 = hero.name.charAt(chIdx);
      cw = 84; ch = 104;
      r = { x: d.x - cw / 2, y: d.y - ch / 2, w: cw, h: ch };
      htier = heroTier(hero.quality);
      ctx.save();
      ctx.globalAlpha = 0.9;
      rr(ctx, r.x, r.y, r.w, r.h, 8);
      ctx.fillStyle = '#faf6ea';
      ctx.fill();
      ctx.strokeStyle = htier ? htier.main : GOLD;
      ctx.lineWidth = 3;
      ctx.stroke();
      this.line(ctx, ch2, r.x + r.w / 2 - r.w * 0.09, r.y + r.h * 0.49, Math.round(r.h * 0.52), htier ? htier.dark : '#b8862a');
      hw = r.w; hh = r.w;
      kk = Math.max(7, Math.min(hw, hh) * 0.155);
      ctx.beginPath();
      ctx.arc(r.x + r.w - hw * 0.185, r.y + hh * 0.185, kk, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,247,218,0.97)';
      ctx.fill();
      ctx.strokeStyle = htier ? htier.main : '#a8731e';
      ctx.lineWidth = Math.max(1.2, hw * 0.022);
      ctx.stroke();
      this.dyn(ctx, String(it.level), r.x + r.w - hw * 0.185, r.y + hh * 0.185, Math.max(9, Math.round(hw * 0.23)), htier ? htier.ink : '#6e3a0c', 'center');
      ctx.restore();
      return;
    }
  }
  ext = it.ext || 1; cw = 84; ch = 104; w = it.dir === 1 ? cw : cw * ext; h = it.dir === 1 ? ch * ext : ch;
  r = { x: d.x - w / 2, y: d.y - h / 2, w: w, h: h };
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

// 2026-12-22 骑（定稿）：求敌人路径在“攻击圆（圆心=骑字格心，半径≈1.15格）”内的那一段弦。
// 返回按敌人行进方向（入口→斗）排列的折线点 [[x,y],...]；找不到时返回 null。
function qiClipSeg(ax, ay, bx, by, cx, cy, R) {
  var dx = bx - ax, dy = by - ay, fx = ax - cx, fy = ay - cy;
  var a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - R * R;
  if (a < 1e-6) return null;
  var disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  var sq = Math.sqrt(disc), t0 = (-b - sq) / (2 * a), t1 = (-b + sq) / (2 * a);
  t0 = Math.max(0, t0); t1 = Math.min(1, t1);
  if (t1 <= t0) return null;
  return [t0, t1];
}
Draw.prototype.qiChord = function (game, an) {
  var map = game && game.battle && game.battle.map, cols = map ? map.cols : 8, rows = map ? map.rows : 10;
  var pts = map && map.paths ? map.paths[an.b || 0] : null, cell = strokeGeom.sourceCell(an), R = 1150;
  if (!pts || pts.length < 2) return null;
  var pieces = [], cur = null, i, r, ax, ay, bx, by, p0, p1, last;
  for (i = 0; i + 1 < pts.length; i++) {
    ax = pts[i][0]; ay = pts[i][1]; bx = pts[i + 1][0]; by = pts[i + 1][1];
    r = qiClipSeg(ax, ay, bx, by, cell.x, cell.y, R);
    if (!r) { cur = null; continue; }
    p0 = [ax + (bx - ax) * r[0], ay + (by - ay) * r[0]];
    p1 = [ax + (bx - ax) * r[1], ay + (by - ay) * r[1]];
    if (!cur || r[0] > 0.001) { cur = []; pieces.push(cur); }
    last = cur.length ? cur[cur.length - 1] : null;
    if (!last || Math.abs(last[0] - p0[0]) + Math.abs(last[1] - p0[1]) > 1) cur.push(p0);
    cur.push(p1);
    if (r[1] < 0.999) cur = null;
  }
  if (!pieces.length) return null;
  // 选离本次目标最近的那段弦（如果路径多次穿过攻击圆）
  var best = null, bestD = 1e18, d, mx, my, j;
  for (i = 0; i < pieces.length; i++) {
    d = 1e18;
    for (j = 0; j < pieces[i].length; j++) {
      mx = pieces[i][j][0] - an.x2; my = pieces[i][j][1] - an.y2;
      if (mx * mx + my * my < d) d = mx * mx + my * my;
    }
    if (d < bestD) { bestD = d; best = pieces[i]; }
  }
  // 骑（用户 2026-12-22 修正）：必须逆时针绕骑字格冲锋（从最远冲到最近）。
  // 屏幕坐标 y 向下：底边从左向右是逆时针；用 (中点-圆心) × (路径方向) 判断，>0 为顺时针，需要反转。
  if (best && best.length >= 2) {
    var sx = 0, sy = 0, cnt = best.length;
    for (i = 0; i < cnt; i++) { sx += best[i][0]; sy += best[i][1]; }
    sx = sx / cnt - cell.x; sy = sy / cnt - cell.y;
    var ddx = best[cnt - 1][0] - best[0][0], ddy = best[cnt - 1][1] - best[0][1];
    if (sx * ddy - sy * ddx > 0) best.reverse();
  }
  return best;
};
// 在路径折线上按进度 p(0..1) 取点与切线方向（毫格坐标）
function qiPointOn(pts, p) {
  var i, d, total = 0, acc = 0, segLens = [];
  for (i = 0; i + 1 < pts.length; i++) {
    d = Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1]);
    segLens.push(d); total += d;
  }
  if (total <= 0) return { x: pts[0][0], y: pts[0][1], ang: 0 };
  acc = total * Math.max(0, Math.min(1, p));
  for (i = 0; i < segLens.length; i++) {
    if (acc <= segLens[i] || i === segLens.length - 1) {
      var t = segLens[i] > 0 ? Math.min(1, acc / segLens[i]) : 0;
      return {
        x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t,
        y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t,
        ang: Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0])
      };
    }
    acc -= segLens[i];
  }
  return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1], ang: 0 };
}
// 画路径上的“马”字奔马 + 骑兵人形 + 朝前金尖长矛（与定稿效果图一致；同一系统行楷马字）
Draw.prototype.drawQiRider = function (ctx, px, py, ang, cell, run, bounce) {
  var g = this.g.get('马', Math.round(cell * 0.74), INK, null, 'troop');
  var dir = Math.cos(ang) < 0 ? -1 : 1;
  var sw = Math.sin(run * Math.PI * 22) * cell * 0.06;
  ctx.save();
  ctx.translate(px, py + bounce);
  // 浅色底晕，把骑兵和路径/敌人分开
  ctx.fillStyle = 'rgba(247,242,226,0.90)';
  ctx.beginPath();
  ctx.ellipse(0, -cell * 0.13, cell * 0.50, cell * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.scale(dir, 1);
  ctx.rotate(0.10);
  // 速度线（身后）
  ctx.strokeStyle = 'rgba(70,58,45,0.5)';
  ctx.lineWidth = Math.max(2, cell * 0.028);
  ctx.lineCap = 'round';
  var q;
  for (q = 0; q < 4; q++) {
    ctx.beginPath();
    ctx.moveTo(-cell * (0.46 + q * 0.06), -cell * (0.26 - q * 0.10));
    ctx.lineTo(-cell * 0.26, -cell * (0.26 - q * 0.10));
    ctx.stroke();
  }
  // 四条马腿（在“马”字下方，大跨步摆动）
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2.4, cell * 0.05);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-cell * 0.13, cell * 0.22); ctx.lineTo(-cell * 0.28 + sw, cell * 0.42); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-cell * 0.05, cell * 0.25); ctx.lineTo(-cell * 0.08 - sw, cell * 0.45); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cell * 0.10, cell * 0.23); ctx.lineTo(cell * 0.26 - sw, cell * 0.41); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cell * 0.16, cell * 0.20); ctx.lineTo(cell * 0.28 + sw * 0.8, cell * 0.40); ctx.stroke();
  // 马尾两笔
  ctx.beginPath(); ctx.moveTo(-cell * 0.19, -cell * 0.02); ctx.quadraticCurveTo(-cell * 0.34, -cell * 0.10 + sw * 0.4, -cell * 0.44, cell * 0.02); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-cell * 0.18, cell * 0.04); ctx.quadraticCurveTo(-cell * 0.30, cell * 0.08 + sw * 0.4, -cell * 0.36, cell * 0.16); ctx.stroke();
  // “马”字本体（系统行楷缓存图）
  ctx.drawImage(g.canvas, -cell * 0.37, -cell * 0.29, cell * 0.74, cell * 0.74);
  // 鬃毛两笔
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, cell * 0.035);
  ctx.beginPath(); ctx.moveTo(cell * 0.10, -cell * 0.22); ctx.quadraticCurveTo(cell * 0.22, -cell * 0.32, cell * 0.34, -cell * 0.26); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cell * 0.18, -cell * 0.17); ctx.quadraticCurveTo(cell * 0.28, -cell * 0.25, cell * 0.38, -cell * 0.19); ctx.stroke();
  // 金色鞍带
  ctx.strokeStyle = animCfg.colors.gold;
  ctx.lineWidth = Math.max(2.2, cell * 0.04);
  ctx.beginPath(); ctx.moveTo(-cell * 0.22, -cell * 0.15); ctx.lineTo(cell * 0.12, -cell * 0.18); ctx.stroke();
  // 骑兵人形：金盔头、前倾躯干、持矛双臂、跨马腿
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(-cell * 0.01, -cell * 0.43, cell * 0.075, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = animCfg.colors.gold;
  ctx.beginPath(); ctx.arc(-cell * 0.01, -cell * 0.43, cell * 0.075, -Math.PI, 0); ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(3, cell * 0.075);
  ctx.beginPath(); ctx.moveTo(-cell * 0.07, -cell * 0.35); ctx.lineTo(cell * 0.03, -cell * 0.15); ctx.stroke();
  ctx.lineWidth = Math.max(2.2, cell * 0.05);
  ctx.beginPath(); ctx.moveTo(cell * 0.0, -cell * 0.31); ctx.lineTo(cell * 0.19, -cell * 0.28); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-cell * 0.04, -cell * 0.17); ctx.lineTo(cell * 0.10, -cell * 0.06); ctx.lineTo(cell * 0.07, cell * 0.04); ctx.stroke();
  // 骑手长矛（指向冲锋前方，金尖）
  ctx.lineWidth = Math.max(2.2, cell * 0.038);
  ctx.beginPath(); ctx.moveTo(cell * 0.12, -cell * 0.33); ctx.lineTo(cell * 0.48, -cell * 0.26); ctx.stroke();
  ctx.fillStyle = animCfg.colors.gold;
  ctx.beginPath();
  ctx.moveTo(cell * 0.61, -cell * 0.24);
  ctx.lineTo(cell * 0.47, -cell * 0.30);
  ctx.lineTo(cell * 0.48, -cell * 0.22);
  ctx.closePath();
  ctx.fill();
  // 缰绳
  ctx.strokeStyle = '#8a5a22';
  ctx.lineWidth = Math.max(1.4, cell * 0.02);
  ctx.beginPath(); ctx.moveTo(cell * 0.16, -cell * 0.29); ctx.quadraticCurveTo(cell * 0.34, -cell * 0.18, cell * 0.37, cell * 0.04); ctx.stroke();
  ctx.restore();
  ctx.restore();
};
Draw.prototype.drawQiCharge = function (ctx, L, game, an, p, cell) {
  var R = L.board, chord = this.qiChord(game, an), cellC = strokeGeom.sourceCell(an), pts, pos, i;
  if (!chord || chord.length < 2) {
    pts = [[cellC.x, cellC.y], [an.x2, an.y2]];
  } else pts = chord;
  var px0, py0, px1, py1;
  // 路径弦淡金轨迹
  ctx.save();
  ctx.globalAlpha = 0.38;
  ctx.strokeStyle = animCfg.colors.gold;
  ctx.lineWidth = Math.max(3, cell * 0.07);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (i = 0; i < pts.length; i++) {
    px0 = layout.px(R, pts[i][0]); py0 = layout.py(R, pts[i][1]);
    if (i === 0) ctx.moveTo(px0, py0); else ctx.lineTo(px0, py0);
  }
  ctx.stroke();
  ctx.restore();
  pos = qiPointOn(pts, p);
  var sx = layout.px(R, pos.x), sy = layout.py(R, pos.y);
  // 起跑/沿途尘土
  var dustA = Math.sin(Math.min(1, p * 1.15) * Math.PI) * 0.45;
  ctx.save();
  ctx.globalAlpha = dustA;
  ctx.fillStyle = '#8c7b65';
  ctx.beginPath();
  ctx.ellipse(sx - cell * 0.30, sy + cell * 0.30, cell * 0.18, cell * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(sx - cell * 0.50, sy + cell * 0.24, cell * 0.12, cell * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  var bounce = Math.sin(p * Math.PI * 8) * cell * 0.055;
  // 缩小到 0.78 倍并压在路径格内，避免骑兵向上盖住上一行“骑”字格
  ctx.save();
  ctx.translate(sx, sy + cell * 0.10);
  ctx.scale(0.78, 0.78);
  ctx.translate(-sx, -sy);
  this.drawQiRider(ctx, sx, sy - cell * 0.02, pos.ang, cell, p, bounce);
  ctx.restore();
};

// 2026-12-24 张飞 Lv5 雷蛇（每局仅一次）：照着已确认预览实现——
// 0-520 卡面金光觉醒+蛇矛蓄电 → 400-760 落雷从蛇矛劈向路径入口 → 520-1480 蓝白电光雷蛇沿路径扫过
// → 途经敌人爆闪 → 1480-1740 斗前爆闪、危急解除；之后仅状态显示本局已用（由常规 UI 表现）。
Draw.prototype.drawThunderSnake = function (ctx, L, game, an, tt, s, cell) {
  var R = L.board, pathW = an.path || [], i, k, pts = [], cum = [], total, map, dp, douX, douY;
  if (!s || !s.show) {
    // 结束后不再绘制（状态已用完，不常驻覆盖屏幕）
    if (tt >= animCfg.timeline.thunderSnake.total) return;
  }
  if (pathW.length < 2) return;
  for (i = 0; i < pathW.length; i++) pts.push([layout.px(R, pathW[i][0]), layout.py(R, pathW[i][1])]);
  cum.push(0);
  for (i = 1; i < pts.length; i++) {
    var ddx = pts[i][0] - pts[i - 1][0], ddy = pts[i][1] - pts[i - 1][1];
    cum.push(cum[i - 1] + Math.sqrt(ddx * ddx + ddy * ddy));
  }
  total = cum[cum.length - 1] || 1;
  function pointAt(f) {
    var d = Math.max(0, Math.min(1, f)) * total, j;
    for (j = 1; j < pts.length; j++) {
      if (d <= cum[j] || j === pts.length - 1) {
        var segD = cum[j] - cum[j - 1] || 1, u = Math.max(0, Math.min(1, (d - cum[j - 1]) / segD));
        return {
          x: pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * u,
          y: pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * u,
          ang: Math.atan2(pts[j][1] - pts[j - 1][1], pts[j][0] - pts[j - 1][0])
        };
      }
    }
    return { x: pts[0][0], y: pts[0][1], ang: 0 };
  }
  function fracOfPoint(px, py) {
    var best = 0, bestD = 1e18, j, ax, ay, bx, by, vx, vy, vlen, u, qx, qy, d2, f;
    for (j = 1; j < pts.length; j++) {
      ax = pts[j - 1][0]; ay = pts[j - 1][1]; bx = pts[j][0]; by = pts[j][1];
      vx = bx - ax; vy = by - ay; vlen = vx * vx + vy * vy || 1;
      u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / vlen));
      qx = ax + vx * u; qy = ay + vy * u;
      d2 = (px - qx) * (px - qx) + (py - qy) * (py - qy);
      if (d2 < bestD) { bestD = d2; f = (cum[j - 1] + Math.sqrt(vlen) * u) / total; best = f; }
    }
    return best;
  }
  function drawPill(text, px, py, fs, bg, fg, border) {
    var w = text.length * fs * 1.02 + fs * 0.9, h = fs * 1.62;
    // 斗在棋盘右下角，提示气泡不能超出画面右缘（贴边时向内收）
    if (px > W - w / 2 - 12) px = W - w / 2 - 12;
    if (px < w / 2 + 12) px = w / 2 + 12;
    ctx.save();
    rr(ctx, px - w / 2, py - h / 2, w, h, h / 2);
    ctx.fillStyle = bg; ctx.fill();
    ctx.strokeStyle = border; ctx.lineWidth = Math.max(1.5, fs * 0.075); ctx.stroke();
    ctx.font = 'bold ' + Math.round(fs) + 'px "STXingkai","Kaiti SC","KaiTi",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    ctx.fillText(text, px, py + 1);
    ctx.restore();
  }
  function lightning(x0, y0, x1, y1, seed, amp, alpha, lw) {
    var segs = 9, ax, ay, bx, by, dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len, ny = dx / len;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(120,205,255,0.55)';
    ctx.lineWidth = lw * 2.2;
    ctx.beginPath();
    for (i = 0; i <= segs; i++) {
      var t = i / segs, off = Math.sin(i * 2.7 + seed) * amp * Math.sin(t * Math.PI);
      ax = x0 + dx * t + nx * off; ay = y0 + dy * t + ny * off;
      if (i === 0) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
    }
    ctx.stroke();
    ctx.strokeStyle = '#eaf7ff';
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (i = 0; i <= segs; i++) {
      var t2 = i / segs, off2 = Math.sin(i * 2.7 + seed) * amp * Math.sin(t2 * Math.PI);
      bx = x0 + dx * t2 + nx * off2; by = y0 + dy * t2 + ny * off2;
      if (i === 0) ctx.moveTo(bx, by); else ctx.lineTo(bx, by);
    }
    ctx.stroke();
    ctx.restore();
  }
  var sx = layout.px(R, an.x1), sy = layout.py(R, an.y1);
  // 卡面金光（Lv5 觉醒）
  var cardA = Math.max(0, 1 - Math.max(0, tt - 900) / 500);
  if (cardA > 0.02) {
    ctx.save();
    ctx.globalAlpha *= cardA * (0.55 + 0.25 * Math.abs(Math.sin(tt / 120)));
    ctx.strokeStyle = '#f2c23e';
    ctx.lineWidth = Math.max(3, cell * 0.085);
    rr(ctx, sx - cell * 0.98, sy - cell * 0.48, cell * 1.96, cell * 0.96, cell * 0.14);
    ctx.stroke();
    ctx.restore();
    // 蛇矛蓄电（卡面左上的电光折线）
    if (tt < 700) {
      ctx.save();
      ctx.globalAlpha *= 0.85;
      lightning(sx - cell * 0.75, sy + cell * 0.35, sx - cell * 0.35, sy - cell * 0.45, 1.7, cell * 0.12, 0.9, Math.max(1.6, cell * 0.032));
      ctx.restore();
    }
  }
  // 落雷：从蛇矛劈到路径入口（400-760ms）
  if (tt >= 380 && tt < 800) {
    var bA = Math.min(1, (tt - 380) / 80) * (1 - Math.max(0, Math.min(1, (tt - 640) / 160)));
    if (bA > 0.02) {
      var p0 = pointAt(0);
      ctx.save();
      ctx.globalAlpha *= bA;
      lightning(sx - cell * 0.4, sy - cell * 0.3, p0.x, p0.y, 0.9, cell * 0.34, 1, Math.max(2.4, cell * 0.06));
      lightning(sx - cell * 0.4, sy - cell * 0.3, p0.x, p0.y, 2.6, cell * 0.5, 0.55, Math.max(1.4, cell * 0.03));
      ctx.fillStyle = 'rgba(210,240,255,0.75)';
      circle(ctx, p0.x, p0.y, cell * (0.22 + 0.18 * Math.abs(Math.sin(tt / 40))));
      ctx.fill();
      ctx.restore();
    }
  }
  // 雷蛇沿路径扫过（520-1480ms）
  var sp = Math.max(0, Math.min(1, (tt - 520) / 960));
  var ep = sp < 0.5 ? 2 * sp * sp : 1 - Math.pow(-2 * sp + 2, 2) / 2;
  if (tt >= 520) {
    // 路径底光（已扫过的部分）
    ctx.save();
    ctx.globalAlpha *= 0.24;
    ctx.strokeStyle = '#7fd0ff';
    ctx.lineWidth = Math.max(4, cell * 0.24);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (k = 0; k <= 24; k++) {
      var qp = pointAt(ep * k / 24);
      if (k === 0) ctx.moveTo(qp.x, qp.y); else ctx.lineTo(qp.x, qp.y);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (tt >= 520 && tt < 1500 && ep > 0.001 && ep < 1) {
    var head = pointAt(ep), body = [], body2 = [], bn = 20;
    for (k = 0; k < bn; k++) {
      var bf = ep - k * 0.014;
      if (bf < 0) break;
      var bp = pointAt(bf);
      var wa = Math.sin(tt / 55 + k * 0.95) * cell * 0.12 * Math.sin(Math.min(1, k / 5) * Math.PI * 0.5);
      var perpX = -Math.sin(bp.ang), perpY = Math.cos(bp.ang);
      body.push([bp.x + perpX * wa, bp.y + perpY * wa]);
      body2.push([bp.x + perpX * wa * 0.4, bp.y + perpY * wa * 0.4]);
    }
    // 外层蓝光
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(90,180,255,0.35)';
    ctx.lineWidth = Math.max(8, cell * 0.42);
    ctx.beginPath();
    for (k = 0; k < body.length; k++) { if (k === 0) ctx.moveTo(body[k][0], body[k][1]); else ctx.lineTo(body[k][0], body[k][1]); }
    ctx.stroke();
    // 中层青白蛇身
    ctx.strokeStyle = 'rgba(170,230,255,0.88)';
    ctx.lineWidth = Math.max(4.5, cell * 0.22);
    ctx.beginPath();
    for (k = 0; k < body.length; k++) { if (k === 0) ctx.moveTo(body[k][0], body[k][1]); else ctx.lineTo(body[k][0], body[k][1]); }
    ctx.stroke();
    // 内层白色电芯
    ctx.strokeStyle = '#f4fbff';
    ctx.lineWidth = Math.max(2, cell * 0.085);
    ctx.beginPath();
    for (k = 0; k < body2.length; k++) { if (k === 0) ctx.moveTo(body2[k][0], body2[k][1]); else ctx.lineTo(body2[k][0], body2[k][1]); }
    ctx.stroke();
    // 蛇头：发光核心 + 两侧电须 + 红眼
    ctx.fillStyle = 'rgba(150,220,255,0.45)';
    circle(ctx, head.x, head.y, cell * 0.30); ctx.fill();
    ctx.fillStyle = '#f7fcff';
    circle(ctx, head.x, head.y, cell * 0.16); ctx.fill();
    ctx.strokeStyle = 'rgba(150,225,255,0.85)';
    ctx.lineWidth = Math.max(1.5, cell * 0.035);
    for (k = -1; k <= 1; k += 2) {
      var ha = head.ang + k * 0.62;
      ctx.beginPath();
      ctx.moveTo(head.x, head.y);
      ctx.lineTo(head.x + Math.cos(ha) * cell * 0.36, head.y + Math.sin(ha) * cell * 0.36);
      ctx.stroke();
    }
    ctx.fillStyle = '#ff5a3c';
    for (k = -1; k <= 1; k += 2) {
      var ea = head.ang + k * 0.4;
      circle(ctx, head.x + Math.cos(ea) * cell * 0.1, head.y + Math.sin(ea) * cell * 0.1, Math.max(1.2, cell * 0.035));
      ctx.fill();
    }
    ctx.restore();
  }
  // 途经敌人：雷蛇扫到时爆闪（pts 是触发瞬间的位置快照）
  if (an.pts && an.pts.length) {
    for (i = 0; i < an.pts.length; i++) {
      var ex = layout.px(R, an.pts[i][0]), ey = layout.py(R, an.pts[i][1]);
      var ef = fracOfPoint(ex, ey);
      var eu = ef < 0.5 ? Math.sqrt(ef / 2) : 1 - Math.sqrt((1 - ef) * 2) / 2;
      var et = 520 + eu * 960;
      var eb = tt - et;
      if (eb < 0 || eb > 320) continue;
      var ep2 = eb / 320, eal = 1 - ep2;
      ctx.save();
      ctx.globalAlpha *= eal;
      ctx.strokeStyle = 'rgba(190,240,255,0.95)';
      ctx.lineWidth = Math.max(2, cell * 0.055 * eal);
      ctx.lineCap = 'round';
      for (k = 0; k < 6; k++) {
        var ba = k * Math.PI / 3 + 0.3;
        ctx.beginPath();
        ctx.moveTo(ex + Math.cos(ba) * cell * (0.1 + ep2 * 0.3), ey + Math.sin(ba) * cell * (0.1 + ep2 * 0.3));
        ctx.lineTo(ex + Math.cos(ba) * cell * (0.32 + ep2 * 0.5), ey + Math.sin(ba) * cell * (0.32 + ep2 * 0.5));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(230,250,255,' + (0.75 * eal) + ')';
      circle(ctx, ex, ey, cell * (0.16 + 0.2 * ep2)); ctx.fill();
      ctx.restore();
    }
  }
  // 抵达斗前：爆闪 + 危急解除（1480-1740ms）
  if (tt >= 1440) {
    var fEnd = pointAt(1), fx2 = fEnd.x, fy2 = fEnd.y;
    var fT = Math.max(0, Math.min(1, (tt - 1480) / 260));
    if (fT < 1) {
      ctx.save();
      ctx.globalAlpha *= 1 - fT;
      ctx.fillStyle = 'rgba(210,245,255,0.65)';
      circle(ctx, fx2, fy2, cell * (0.3 + 1.1 * strokeGeom.easeOut(fT))); ctx.fill();
      ctx.strokeStyle = '#f2c23e';
      ctx.lineWidth = Math.max(2.5, cell * 0.08 * (1 - fT));
      ctx.beginPath(); ctx.arc(fx2, fy2, cell * (0.4 + 1.3 * strokeGeom.easeOut(fT)), 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }
  // 文字提示（UI 层，不算敌方状态显示）
  map = game.battle.map; dp = map.dou[an.b];
  douX = layout.px(R, dp[0]); douY = layout.py(R, dp[1]);
  if (tt >= 120 && tt < 1400) {
    drawPill('阿斗危急！', douX, douY - cell * 0.82, Math.max(14, cell * 0.27), 'rgba(142,30,24,0.92)', '#ffe9c9', 'rgba(255,214,170,0.9)');
  }
  if (tt >= 1500 && tt < 1740) {
    drawPill('危机解除', douX, douY - cell * 0.82, Math.max(14, cell * 0.27), 'rgba(44,106,64,0.92)', '#eaffef', 'rgba(190,245,205,0.9)');
  }
  if (tt < 1150) {
    drawPill('Lv5 · 丈八蛇矛觉醒', sx, sy - cell * 0.86, Math.max(12, cell * 0.22), 'rgba(74,50,16,0.9)', '#ffe6a8', 'rgba(255,214,120,0.9)');
  }
  if (tt >= 120 && tt < 1380) {
    drawPill('雷蛇 · 本局仅限 1 次', sx, sy + cell * 0.86, Math.max(12, cell * 0.21), 'rgba(24,48,74,0.9)', '#d8f2ff', 'rgba(150,220,255,0.9)');
  }
};

// v0.6.16 飞笔层：把 game.anims 中每条笔画幻化动画在「当前时刻」的月牙/飞笔/附着线/插地枪画出来。
// 位置/角度/长度/透明度全部来自 stroke-geom 的纯函数（确定性），这里只做毫格→像素换算和画布调用。
Draw.prototype.strokeShots = function (ctx, L, game) {
  var list = game.anims, R = L.board, cell = R.cell, i, an, s, x, y, tx, ty, lenPx, kind, shape;
  var haCfg, hm, tlB, cellB, bx0, by0, ppB, showArrow;
  if (!list || !list.length) return;
  for (i = 0; i < list.length; i++) {
    an = list[i];
    if (an.t < an.delay) continue;        // 多目标错开/齐射延迟未到先不画
    var tt = an.t - an.delay;
    kind = an.kind || 'peel';
    s = strokeGeom.evalShot(an, tt);
    haCfg = strokeGeom.heroAtkOf(kind);
    hm = haCfg ? haCfg.motion : '';
    // 2026-12-25 黄忠普攻（74 号设计图落地）：同原版一手 20 帧——完整两字卡静止不跃起、
    // 卡左缘落日弓拉 V 弦、朝左射单箭、橙球爆 + 白烟，640ms 一轮（命中 470ms）。
    if (an.heroId === 'huangzhong' && hm === 'bow') {
      this.sk.drawHuangzhongAttack(ctx, an, tt, cell, R);
      continue;
    }
    // 2026-12-23 v0.6.21 逐将普攻·弓（黄忠/黄祖）：90ms 待机 → 280ms 拉满 → 320ms 撒放 → 飞箭
    if (hm === 'bow' && (s.phase === 'pull' || s.phase === 'release')) {
      // 2026-12-27：持弓手位与待机武器同位（卡左缘），弦/箭不再画在两字牌正中间（马忠/黄祖普攻）
      cellB = strokeGeom.heroHandOf(an);
      bx0 = layout.px(R, cellB.x); by0 = layout.py(R, cellB.y);
      ppB = 0; showArrow = false;
      if (s.phase === 'pull') {
        ppB = strokeGeom.easeOut((tt - 90) / (280 - 90));
        showArrow = true;
      } else {
        ppB = 1 - strokeGeom.easeOut((tt - 280) / (320 - 280));
      }
      this.sk.drawBowString(ctx, bx0, by0, s.ang, cell * 0.66, ppB, showArrow, 1);
      continue;
    }
    // 弓（定稿）：拉弯期/撒放期画墨弦 V 形 + 弦上墨箭（evalShot 不返回飞行物）
    if (kind === 'bowWarp' && (s.phase === 'pull' || s.phase === 'release')) {
      tlB = strokeGeom.timelineOf('bowWarp'); cellB = strokeGeom.sourceCell(an);
      bx0 = layout.px(R, cellB.x); by0 = layout.py(R, cellB.y);
      ppB = 0; showArrow = false;
      if (s.phase === 'pull') {
        ppB = strokeGeom.easeOut((tt - tlB.pullStart) / (tlB.pullEnd - tlB.pullStart));
        showArrow = true;
      } else {
        ppB = 1 - strokeGeom.easeOut((tt - tlB.pullEnd) / (tlB.releaseEnd - tlB.pullEnd));
      }
      this.sk.drawBowString(ctx, bx0, by0, s.ang, cell, ppB, showArrow, 1);
      continue;
    }
    // 骑（定稿）：字格内做骑马动画；路径上画“马+骑兵+长矛”沿攻击圆×路径弦冲锋
    if (kind === 'attachedLine') {
      if (s.phase === 'charge') this.drawQiCharge(ctx, L, game, an, s.p, cell);
      continue;
    }
    // 2026-12-27 弩兵：飞行层只画飞出去的短直箭（轻弩）/削尖木桩（重弩）；弩身本身在 draw.nuTile 字格层画
    if (kind === 'nuLight' || kind === 'nuHeavy') {
      if (s.show) {
        tx = layout.px(R, s.x) + Math.cos(s.ang) * (s.len / 1000 * cell);
        ty = layout.py(R, s.y) + Math.sin(s.ang) * (s.len / 1000 * cell);
        ctx.save();
        if (kind === 'nuLight') this.sk.nuArrow(ctx, tx, ty, s.ang, cell);
        else this.sk.nuLog(ctx, tx, ty, s.ang, cell, s.alpha);
        ctx.restore();
      }
      continue;
    }
    if (kind === 'thunderSnake') {
      // 2026-12-24 张飞 Lv5 雷蛇：从蛇矛劈到路径入口，蓝白雷蛇沿整条路径扫过（每局一次）
      this.drawThunderSnake(ctx, L, game, an, tt, s, cell);
      continue;
    }
    if (kind === 'qiangchurulong') {
      // 2026-12-24 赵云专武·枪出如龙：形态短暂变化→枪尖变红/枪身变大/赵字刺出/火龙环绕→路径龙焰命中
      this.drawQiangchuLong(ctx, s, an, cell, R);
      continue;
    }
    if (!s.show) continue;
    x = layout.px(R, s.x); y = layout.py(R, s.y);
    tx = layout.px(R, an.x2); ty = layout.py(R, an.y2);
    lenPx = s.len / 1000 * cell;
    var sxPx = layout.px(R, an.x1), syPx = layout.py(R, an.y1);
    // 2026-12-25 黄忠专项分镜（74 号设计图）：对天散射 18 支火箭 / 贯日箭蓄力巨箭，均按真实时钟绘制
    if (kind === 'skyScatter') { this.sk.drawSkyScatter(ctx, s, cell, R, an); continue; }
    if (kind === 'guanjian') { this.sk.drawGuanjian(ctx, s, cell, R, an); continue; }
    if (HERO_SKILL_KINDS[kind]) {
      // 2026-12-22 原版 12 将 + 2026-12-23 新设计 7 个独立技能分镜（同一字身、格宽硬约束）
      // 2026-12-26 v3：多传牌面信息（an 与牌心像素 cx/cy），给 v3-skills.js 的新技能分镜用
      this.sk.drawHeroSkill(ctx, kind, x, y, tx, ty, s, cell, sxPx, syPx, an,
        an.cx !== undefined ? layout.px(R, an.cx) : NaN, an.cy !== undefined ? layout.py(R, an.cy) : NaN);
      continue;
    }
    if (kind === 'morphSlash') {
      // 刀：淡金→亮黄月牙斩痕只在源格朝目标一侧，无飞行物
      this.sk.drawSlash(ctx, x, y, s.ang, s.r / 1000 * cell, s.slash, s.alpha);
      continue;
    }
    if (hm === 'spinSweep' && s.phase === 'spin') {
      if (an.heroId === 'guanyu') {
        // 2026-12-24 关羽：绕卡旋转刀扫的绿金刀气（无黑色波浪条纹）；单骑激活时刀身冒红光+火花
        var gyB = game.battle && game.battle.boards ? game.battle.boards[an.b] : null;
        var gyU = gyB && gyB.cellUnit && an.c !== undefined ? gyB.cellUnit[an.c] : null;
        if (gyU && gyU.cell !== an.c) gyU = null;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(s.ang);
        ctx.lineCap = 'round';
        ctx.globalAlpha *= 0.88 * (s.alpha || 1);
        ctx.strokeStyle = 'rgba(86,200,120,0.82)';
        ctx.lineWidth = Math.max(3, cell * 0.12);
        ctx.beginPath(); ctx.arc(0, 0, cell * 1.0, -0.95, 0.15); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,224,130,0.85)';
        ctx.lineWidth = Math.max(1.6, cell * 0.045);
        ctx.beginPath(); ctx.arc(0, 0, cell * 1.05, -1.0, 0.05); ctx.stroke();
        ctx.restore();
        if (gyU && gyU.danqiTicks > 0) {
          var gsx0 = x + Math.cos(s.ang) * lenPx * 0.25, gsy0 = y + Math.sin(s.ang) * lenPx * 0.25;
          var gtx0 = x + Math.cos(s.ang) * lenPx * 0.98, gty0 = y + Math.sin(s.ang) * lenPx * 0.98;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.globalAlpha *= 0.78;
          ctx.strokeStyle = 'rgba(240,86,52,0.55)';
          ctx.lineWidth = Math.max(4, cell * 0.13);
          ctx.beginPath(); ctx.moveTo(gsx0, gsy0); ctx.lineTo(gtx0, gty0); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,190,120,0.85)';
          ctx.lineWidth = Math.max(2.4, cell * 0.075);
          ctx.beginPath(); ctx.moveTo(gsx0, gsy0); ctx.lineTo(gtx0, gty0); ctx.stroke();
          // 确定性火花（按渲染时钟摆动）
          for (var gsk = 0; gsk < 5; gsk++) {
            var gsa2 = (game.time || 0) / 160 + gsk * 1.3;
            var gxp = x + Math.cos(s.ang) * lenPx * (0.42 + 0.12 * gsk) + Math.cos(gsa2) * cell * 0.11;
            var gyp = y + Math.sin(s.ang) * lenPx * (0.42 + 0.12 * gsk) + Math.sin(gsa2) * cell * 0.11;
            ctx.fillStyle = 'rgba(255,150,80,' + (0.55 + 0.35 * Math.sin(gsa2 * 2)) + ')';
            circle(ctx, gxp, gyp, Math.max(1.4, cell * (0.035 + 0.02 * (gsk % 2))));
            ctx.fill();
          }
          ctx.restore();
        }
      } else {
        // 其他横扫类普攻（关平）保留金色月牙拖尾
        this.sk.drawSlash(ctx, x, y, s.ang, cell * 0.42, s.sweep || 0, s.alpha * 0.85);
      }
    } else if (hm === 'extendSweep' && s.phase === 'sweep') {
      // 吕布方天画戟：伸长旋转横扫 + 月牙拖尾
      this.sk.drawSlash(ctx, x, y, s.ang, cell * 0.45, s.sweep || 0, s.alpha * 0.85);
    } else if (hm === 'bladeSlash' && s.phase === 'slash') {
      // 吕蒙/黄盖：挥刀同帧出淡金月牙
      this.sk.drawSlash(ctx, x, y, s.ang, cell * 0.4, s.slash || 0, s.alpha * 0.9);
    } else if (hm === 'zySlash') {
      // 2026-12-23 张翼/刘备：卡边长剑斜劈；挥斩期画金色龙形剑气 + 两道淡金剑影拖尾。
      if (s.phase === 'slash' || s.phase === 'hit') {
        this.sk.drawSwordDragon(ctx, x, y, s.startAng, s.ang, lenPx, tx, ty, cell, s.p || 0, s.alpha);
        for (var zq = 2; zq >= 1; zq--) {
          var zpv = strokeGeom.evalShot(an, Math.max(0, tt - zq * 55));
          if (zpv && zpv.show && zpv.phase !== 'idle') {
            this.sk.drawWeapon(ctx, an.shape || haCfg.shape || 'jian', layout.px(R, zpv.x), layout.py(R, zpv.y),
              zpv.ang, zpv.len / 1000 * cell, { gold: true, alpha: zpv.alpha * 0.13 / zq, scale: zpv.scale, cell: cell, hero: true,
                tone: heroStrokeTone(an) });
          }
        }
      }
    } else if (hm === 'swordQi') {
      // 刘备（2026-12-23 二次修订，同张翼普攻）：右缘长剑竖直长出→后仰蓄势→竖劈金色剑气。
      if (s.phase === 'grow' || s.phase === 'hold') {
        this.sk.drawLeapWindup(ctx, x, y, s.ang, lenPx, s.alpha, s.p || 0);
      } else if (s.phase === 'slash' || s.phase === 'hit') {
        this.sk.drawSwordDragon(ctx, x, y, s.startAng, s.ang, lenPx, tx, ty, cell, s.p || 0, s.alpha);
        // 剑影拖尾：取 60ms 前同一分镜状态，淡画一把旧角度的轩辕剑（剑身留在卡边，只强化挥斩感）
        var pv = strokeGeom.evalShot(an, Math.max(0, tt - 60));
        if (pv && pv.show && pv.phase !== 'idle') {
          this.sk.drawWeapon(ctx, an.shape || haCfg.shape || 'xuanyuan', layout.px(R, pv.x), layout.py(R, pv.y),
            pv.ang, pv.len / 1000 * cell, { gold: true, alpha: pv.alpha * 0.18, scale: pv.scale, cell: cell, hero: true,
              tone: heroStrokeTone(an) });
        }
      }
    } else if (hm === 'leapSlash') {
      // 旧版大跃劈分镜（已不再用于刘备，保留给以后可能的技能/武将复用）。
      if (s.phase === 'windup') {
        this.sk.drawLeapWindup(ctx, x, y, s.ang, lenPx, s.alpha, s.p || 0);
      } else if (s.phase === 'strike' || s.phase === 'hit') {
        this.sk.drawLeapSlash(ctx, tx, ty, s.ang, cell, s.p || 0, s.alpha, s.phase);
        pv = strokeGeom.evalShot(an, Math.max(0, tt - 70));
        if (pv && pv.show && pv.phase !== 'idle') {
          this.sk.drawWeapon(ctx, an.shape || haCfg.shape || 'xuanyuan', layout.px(R, pv.x), layout.py(R, pv.y),
            pv.ang, pv.len / 1000 * cell, { gold: true, alpha: pv.alpha * 0.22, scale: pv.scale, cell: cell, hero: true });
        }
      }
    }
    if (kind === 'seed' && an.skill && s.phase === 'hit') {
      // 马超虎头湛金枪技能：枪尖插地碎土/尘点（目标格心，确定性）
      this.sk.drawImpact(ctx, tx, ty, cell * 0.32, s.p, 1 - s.p * 0.5);
    }
    if (kind === 'hammer' && s.phase === 'impact') {
      this.sk.drawImpact(ctx, tx, ty, cell * 0.42, s.impact, 1);
    }
    if (hm === 'rapidThrust' && (s.phase === 'thrust' || s.phase === 'retract')) {
      // 2026-12-24 赵云：频繁戳刺贯穿的银白枪线（贴着枪身从卡侧贯穿到枪尖）
      ctx.save();
      ctx.globalAlpha *= (s.phase === 'thrust' ? 0.85 : 0.42) * (s.alpha || 1);
      ctx.lineCap = 'round';
      var rdx = Math.cos(s.ang), rdy = Math.sin(s.ang);
      ctx.strokeStyle = 'rgba(160,218,255,0.55)';
      ctx.lineWidth = Math.max(3, cell * 0.09);
      ctx.beginPath();
      ctx.moveTo(x + rdx * cell * 0.35, y + rdy * cell * 0.35);
      ctx.lineTo(x + rdx * lenPx * 0.99, y + rdy * lenPx * 0.99);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(246,252,255,0.90)';
      ctx.lineWidth = Math.max(1.4, cell * 0.028);
      ctx.beginPath();
      ctx.moveTo(x + rdx * cell * 0.45, y + rdy * cell * 0.45);
      ctx.lineTo(x + rdx * lenPx * 0.985, y + rdy * lenPx * 0.985);
      ctx.stroke();
      ctx.restore();
    }
    if (hm === 'zhanbaThrust' && (s.phase === 'thrust' || s.phase === 'hold' || s.phase === 'retract')) {
      // 2026-12-24 张飞：丈八蛇矛伸长直刺时的淡金气浪尾（贴着矛身，不遮住直柄与蛇刃）
      ctx.save();
      ctx.globalAlpha *= s.phase === 'thrust' ? 0.65 : 0.42;
      ctx.strokeStyle = 'rgba(255,236,170,0.55)';
      ctx.lineWidth = Math.max(3, cell * 0.09);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(s.ang) * lenPx * 0.22, y + Math.sin(s.ang) * lenPx * 0.22);
      ctx.lineTo(x + Math.cos(s.ang) * lenPx * 0.98, y + Math.sin(s.ang) * lenPx * 0.98);
      ctx.stroke();
      ctx.restore();
    }
    if (hm === 'spinBeam') {
      // 2026-12-25 用户确认设计图落地（马超普攻）：绕卡三层金弧 + 卡缘金焰贯穿枪束（命中 480ms，总 900ms）。
      // 逐帧画法统一收在 stroke-draw.drawMcSpinBeam，与设计图同式；射程规则（2000 + REACH 500）不变。
      this.sk.drawMcSpinBeam(ctx, x, y, cell, s.ang, tt, cell, R);
      // 被贯穿的敌人爆出放射金环（480~780ms）；通用 ink/hitburst 已在 animHit 里对本动作跳过，避免叠两层
      if (tt >= 480 && an.targets) {
        var sbAge = tt - 480;
        if (sbAge < 300) {
          for (var sbi = 0; sbi < an.targets.length; sbi++) {
            this.sk.mcHitBurst(ctx, layout.px(R, an.targets[sbi][0]), layout.py(R, an.targets[sbi][1]), sbAge / 300, sbi === 0 ? 1.05 : 0.95, cell);
          }
        }
      }
      continue;
    }
    if (hm === 'v3Reach') {
      // 2026-12-26 v3「出手必达」：细杆从握点连到兵器尾端（本体不够长的部分由杆补）；
      // 挥砍类（抡砸/斜劈/回卷/横扫）带一道品阶色细弧残影；直刺/横扫的尖端带一段亮线（贯穿感）。
      var vHpx = layout.px(R, s.handX), vHpy = layout.py(R, s.handY);
      var vTone = heroStrokeTone(an) || GOLD;
      if (s.dual && s.dual.alpha > 0.01) {
        // 吕蒙·双股剑：第二把先画（压在主剑下面），同样按实际装备的剑外观
        this.sk.drawWeapon(ctx, an.shape || haCfg.shape || 'jian', layout.px(R, s.dual.x), layout.py(R, s.dual.y),
          s.dual.ang, s.dual.len / 1000 * cell, { gold: true, alpha: s.dual.alpha * 0.85, scale: 1, cell: cell, hero: true, tone: vTone });
      }
      if (s.aFrom !== undefined && s.phase === 'thrust') {
        ctx.save();
        ctx.globalAlpha *= 0.5 * (s.alpha || 1);
        ctx.strokeStyle = vTone;
        ctx.lineWidth = Math.max(2, cell * 0.028);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(vHpx, vHpy, lenPx * 0.95, s.aFrom, s.ang, s.ang < s.aFrom);
        ctx.stroke();
        ctx.restore();
      }
      if (s.rod > 0) {
        ctx.save();
        ctx.globalAlpha *= Math.min(1, s.rod / 200) * 0.9 * (s.alpha || 1);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(58,44,28,0.85)';
        ctx.lineWidth = Math.max(1.6, cell * animCfg.bounds.v3ShaftW / 1000 * 2.2);
        ctx.beginPath();
        ctx.moveTo(vHpx, vHpy);
        ctx.lineTo(x + Math.cos(s.ang) * cell * 0.03, y + Math.sin(s.ang) * cell * 0.03);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(242,194,62,0.55)';
        ctx.lineWidth = Math.max(1, cell * animCfg.bounds.v3ShaftW / 1000);
        ctx.beginPath(); ctx.moveTo(vHpx, vHpy); ctx.lineTo(x, y); ctx.stroke();
        ctx.restore();
      }
      if ((haCfg.pose === 'thrust' || !haCfg.pose || haCfg.pose === 'sweep') && (s.phase === 'thrust' || s.phase === 'hold')) {
        ctx.save();
        ctx.globalAlpha *= 0.7 * (s.alpha || 1);
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#fff6d8';
        ctx.lineWidth = Math.max(1.4, cell * 0.016);
        var vTipPx = x + Math.cos(s.ang) * lenPx * 0.99, vTipPy = y + Math.sin(s.ang) * lenPx * 0.99;
        ctx.beginPath();
        ctx.moveTo(vTipPx - Math.cos(s.ang) * cell * 0.2, vTipPy - Math.sin(s.ang) * cell * 0.2);
        ctx.lineTo(vTipPx, vTipPy);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (hm) {
      // 逐将普攻：优先用生成事件时带入的专属轮廓，缺省再查配置
      // 2026-12-23 v0.6.22：an.shape 已在生成时按实际装备武器的 look 决定；这里只兜底
      shape = an.shape || haCfg.shape || an.cls || 'jian';
    } else if (kind === 'muArrow') {
      // 枪兵（定稿）：木旁化作连体直矛（无箭羽）；只有装备非枪系武器时才换轮廓
      shape = (!an.cls || an.cls === 'qiang') ? 'spearline' : an.cls;
    } else if (kind === 'attachedLine') {
      shape = 'qi';
    } else if (kind === 'bowWarp') {
      shape = an.cls || 'gong';
    } else if (kind === 'thrust') {
      shape = an.cls || 'maopie';
    } else {
      shape = an.cls || (kind === 'hammer' ? 'chui' : 'jian');
    }
    this.sk.drawWeapon(ctx, shape, x, y, s.ang, lenPx, {
      gold: !!an.gold, big: !!an.big, alpha: s.alpha, scale: s.scale, cell: cell, hero: !!an.hero,
      tone: heroStrokeTone(an)
    });
  }
};

// 战斗特效
Draw.prototype.fx = function (ctx, L, game) {
  var fx = game.fx, i, f, b, alpha, R = L.board, x1, y1, x2, y2;
  for (i = 0; i < fx.length; i++) {
    f = fx[i];
    if (f.t < 0) continue;                 // 多支飞射物按 delay 错开出手前先不画
    alpha = 1 - f.t / f.dur;
    if (alpha <= 0) continue;
    x1 = f.x1 !== undefined ? layout.px(R, f.x1) : 0;
    y1 = f.y1 !== undefined ? layout.py(R, f.y1) : 0;
    x2 = f.x2 !== undefined ? layout.px(R, f.x2) : 0;
    y2 = f.y2 !== undefined ? layout.py(R, f.y2) : 0;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (f.k === 'thrust') {
      // 旧兜底（无兵种/武将来源的旧事件）：v0.6.16 起不再画蓝杆金枪成品，
      // 改成受 bounds 限制的细墨箭/矛撇（长度 ≤0.55 格、线宽 ≤0.06 格）
      var px = x2 - x1, py = y2 - y1, pang = Math.atan2(py, px), pt = 1 - alpha;
      var pfly = Math.min(1, pt * 1.7);
      var sx = x1 + px * pfly, sy = y1 + py * pfly;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(pang);
      this.sk.drawWeapon(ctx, f.heavy ? 'maopie' : 'inkarrow', 0, 0, 0, R.cell * 0.55, { gold: false, cell: R.cell });
      ctx.restore();
    } else if (f.k === 'proj') {
      // 弓：黑色毛笔箭（原版 74.5–115.7s 多帧：粗黑笔触箭杆 + 黑三角箭头 + 尾羽，弧线很小）
      var t3 = 1 - alpha, arc = Math.sin(t3 * Math.PI) * R.cell * 0.08;
      var px2 = x1 + (x2 - x1) * t3, py2 = y1 + (y2 - y1) * t3 + arc;
      var adx = x2 - x1, ady = y2 - y1, alen = Math.sqrt(adx * adx + ady * ady) || 1;
      var ux = adx / alen, uy = ady / alen;
      var shaft = R.cell * (f.big ? 0.66 : 0.48);
      ctx.strokeStyle = '#231d18';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(3, R.cell * (f.big ? 0.085 : 0.062));
      seg(ctx, px2 - ux * shaft, py2 - uy * shaft, px2 - ux * shaft * 0.28, py2 - uy * shaft * 0.28);
      ctx.lineWidth = Math.max(2.4, R.cell * (f.big ? 0.065 : 0.046));
      seg(ctx, px2 - ux * shaft * 0.34, py2 - uy * shaft * 0.34, px2, py2);
      // 箭头
      ctx.fillStyle = '#1a1512';
      ctx.beginPath();
      ctx.moveTo(px2 + ux * R.cell * 0.16, py2 + uy * R.cell * 0.16);
      ctx.lineTo(px2 - uy * R.cell * 0.075 - ux * R.cell * 0.02, py2 + ux * R.cell * 0.075 - uy * R.cell * 0.02);
      ctx.lineTo(px2 + uy * R.cell * 0.075 - ux * R.cell * 0.02, py2 - ux * R.cell * 0.075 - uy * R.cell * 0.02);
      ctx.closePath();
      ctx.fill();
      // 尾羽（两笔短斜）
      ctx.strokeStyle = 'rgba(60,48,36,0.75)';
      ctx.lineWidth = 2;
      seg(ctx, px2 - ux * shaft, py2 - uy * shaft, px2 - ux * (shaft + R.cell * 0.1) - uy * R.cell * 0.07, py2 - uy * (shaft + R.cell * 0.1) + ux * R.cell * 0.07);
      seg(ctx, px2 - ux * shaft, py2 - uy * shaft, px2 - ux * (shaft + R.cell * 0.1) + uy * R.cell * 0.07, py2 - uy * (shaft + R.cell * 0.1) - ux * R.cell * 0.07);
    } else if (f.k === 'slash') {
      // 刀：墨色弯月刀光飞向目标（黑墨笔触系；刀兵出手帧在样例视频里没抽到，样式为推断，见 45 号文档）
      var t4 = 1 - alpha, bfly = Math.min(1, t4 * 1.9);
      var bx = x1 + (x2 - x1) * bfly, by = y1 + (y2 - y1) * bfly;
      var ba = Math.atan2(y2 - y1, x2 - x1), br = R.cell * (f.big ? 0.72 : 0.52);
      // 挥刀弧线残影（起手处一道深墨弧）
      ctx.strokeStyle = 'rgba(40,34,28,' + (alpha * 0.55) + ')';
      ctx.lineWidth = Math.max(3, R.cell * 0.07);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x1, y1, R.cell * 0.5, ba - 0.75, ba + 0.75);
      ctx.stroke();
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ba);
      ctx.fillStyle = '#231d18';
      ctx.beginPath();
      ctx.arc(0, 0, br, -1.05, 1.05);
      ctx.arc(-br * 0.28, 0, br * 0.82, 1.0, -1.0, true);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(250,246,232,0.9)';
      ctx.lineWidth = Math.max(2, R.cell * 0.05);
      ctx.beginPath();
      ctx.arc(0, 0, br * 0.9, -0.9, 0.9);
      ctx.stroke();
      ctx.restore();
    } else if (f.k === 'smash') {
      // 锤：铁锤从攻击者位置抡向目标砸下，落点出冲击环 + 碎土（推断：原版视频无锤兵）
      var st3 = 1 - alpha, sw = Math.min(1, st3 * 1.6);
      var hx = x1 + (x2 - x1) * sw, hy = y1 + (y2 - y1) * sw;
      var hrot = -1.1 + st3 * 2.5, hs = R.cell * (f.big ? 0.34 : 0.29);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hrot);
      ctx.strokeStyle = '#5a3e22';
      ctx.lineWidth = Math.max(3, R.cell * 0.06);
      ctx.lineCap = 'round';
      seg(ctx, 0, 0, hs * 1.5, 0);
      ctx.fillStyle = '#2f2a26';
      ctx.strokeStyle = '#151210';
      ctx.lineWidth = 2;
      rr(ctx, -hs * 0.55, -hs * 0.62, hs * 1.05, hs * 1.24, hs * 0.22);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#c99a36';
      rr(ctx, -hs * 0.1, -hs * 0.64, hs * 0.2, hs * 1.28, 2);
      ctx.fill();
      ctx.restore();
      if (st3 > 0.55) {
        var sm = (st3 - 0.55) / 0.45, dk;
        ctx.strokeStyle = 'rgba(90,72,50,' + ((1 - sm) * 0.85) + ')';
        ctx.lineWidth = Math.max(2, R.cell * 0.12 * (1 - sm));
        circle(ctx, x2, y2, R.cell * 0.55 * sm);
        ctx.stroke();
        for (dk = 0; dk < 5; dk++) {
          var da = dk * TWO_PI / 5 + 0.4;
          ctx.fillStyle = 'rgba(110,92,66,' + ((1 - sm) * 0.65) + ')';
          circle(ctx, x2 + Math.cos(da) * R.cell * 0.55 * sm, y2 + Math.sin(da) * R.cell * 0.55 * sm, R.cell * 0.09 * (1 - sm));
          ctx.fill();
        }
      }
    } else if (f.k === 'charge') {
      // 骑：冲锋速度线 + 双层金色弧月斩（推断：原版视频未抽到骑兵出手帧）
      var ct2 = 1 - alpha, qfly = Math.min(1, ct2 * 1.8);
      var qx = x1 + (x2 - x1) * qfly, qy = y1 + (y2 - y1) * qfly;
      var qa = Math.atan2(y2 - y1, x2 - x1), qr = R.cell * (f.big ? 0.58 : 0.46), qi;
      ctx.strokeStyle = 'rgba(120,100,70,' + (alpha * 0.55) + ')';
      ctx.lineWidth = 2.5;
      for (qi = 0; qi < 3; qi++) {
        var qo = (qi - 1) * R.cell * 0.16;
        seg(ctx, x1 - Math.sin(qa) * qo - Math.cos(qa) * R.cell * 0.1, y1 + Math.cos(qa) * qo - Math.sin(qa) * R.cell * 0.1,
                x1 - Math.sin(qa) * qo - Math.cos(qa) * R.cell * 0.55, y1 + Math.cos(qa) * qo - Math.sin(qa) * R.cell * 0.55);
      }
      ctx.strokeStyle = 'rgba(240,196,80,0.95)';
      ctx.lineWidth = Math.max(4, R.cell * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(qx, qy, qr, qa - 1.05, qa + 1.05);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,236,170,0.85)';
      ctx.lineWidth = Math.max(2, R.cell * 0.05);
      ctx.beginPath();
      ctx.arc(qx, qy, qr * 0.72, qa - 0.85, qa + 0.85);
      ctx.stroke();
    } else if (f.k === 'swordfly') {
      // 剑：黑色（或金色）直剑飞向目标 + 灰墨旋涡拖尾（32 文档事实 16，保留）
      var t2 = 1 - alpha, fx2 = x1 + (x2 - x1) * Math.min(1, t2 * 1.6), fy2 = y1 + (y2 - y1) * Math.min(1, t2 * 1.6);
      var ang = Math.atan2(y2 - y1, x2 - x1), swd = R.cell * (f.big ? 0.44 : f.big === false ? 0.24 : 0.28) * (f.big ? 1.1 : 1);
      ctx.save();
      ctx.translate(fx2, fy2);
      ctx.rotate(ang);
      ctx.strokeStyle = f.gold ? '#d9a63c' : '#26211c';
      ctx.fillStyle = f.gold ? '#e3b34a' : '#26211c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(swd * 0.9, 0);
      ctx.lineTo(0, -swd * 0.18);
      ctx.lineTo(-swd * 0.7, -swd * 0.14);
      ctx.lineTo(-swd * 0.7, swd * 0.14);
      ctx.lineTo(0, swd * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 剑格与柄
      seg(ctx, -swd * 0.68, -swd * 0.26, -swd * 0.68, swd * 0.26);
      seg(ctx, -swd * 0.68, 0, -swd * 0.95, 0);
      ctx.restore();
      ctx.strokeStyle = 'rgba(110,100,90,0.5)';
      ctx.lineWidth = Math.max(2, R.cell * 0.07);
      ctx.beginPath();
      ctx.arc(x1 + (x2 - x1) * t2 * 0.8, y1 + (y2 - y1) * t2 * 0.8, R.cell * 0.3 * (0.4 + t2), ang + 1.2, ang + 2.6);
      ctx.stroke();
    } else if (f.k === 'dizzy') {
      // 2026-12-24：只留头顶转动的几颗小星星，不再画显眼的大晕圈（常驻眩晕由 draw.enemies 的满天星表示）
      var dz = 1 - alpha, di;
      for (di = 0; di < 3; di++) {
        var dda = di * TWO_PI / 3 + dz * 6;
        star(ctx, x2 + Math.cos(dda) * R.cell * 0.36, y2 - R.cell * 0.2 + Math.sin(dda) * R.cell * 0.12, R.cell * 0.095, '#ffe08a', '#d9a63c', '#8a621a', 1.2);
      }
    } else if (f.k === 'flame') {
      // 古锭刀灼烧：目标身上三簇火舌（确定性，不用随机数）
      var ft = 1 - alpha, fi;
      for (fi = 0; fi < 3; fi++) {
        var fxo = x2 + (fi - 1) * R.cell * 0.26, fh = R.cell * (0.5 + 0.14 * (fi % 2)) * (0.65 + ft * 0.5);
        ctx.fillStyle = fi === 1 ? 'rgba(232,110,32,' + (alpha * 0.9) + ')' : 'rgba(240,164,48,' + (alpha * 0.82) + ')';
        ctx.beginPath();
        ctx.moveTo(fxo - R.cell * 0.1, y2 + R.cell * 0.18);
        ctx.quadraticCurveTo(fxo - R.cell * 0.16, y2 + R.cell * 0.18 - fh * 0.5, fxo, y2 + R.cell * 0.18 - fh);
        ctx.quadraticCurveTo(fxo + R.cell * 0.16, y2 + R.cell * 0.18 - fh * 0.5, fxo + R.cell * 0.1, y2 + R.cell * 0.18);
        ctx.closePath();
        ctx.fill();
      }
    } else if (f.k === 'hook') {
      // 钩镰枪拖拽：虚线铁链 + 金色钩头
      var ht = 1 - alpha, hk = Math.min(1, ht * 1.8);
      var hx2 = x1 + (x2 - x1) * hk, hy2 = y1 + (y2 - y1) * hk;
      var ha = Math.atan2(y2 - y1, x2 - x1);
      ctx.strokeStyle = 'rgba(44,38,32,0.85)';
      ctx.lineWidth = 3;
      if (ctx.setLineDash) ctx.setLineDash([R.cell * 0.12, R.cell * 0.08]);
      seg(ctx, x1, y1, hx2, hy2);
      if (ctx.setLineDash) ctx.setLineDash([]);
      ctx.strokeStyle = '#d9a63c';
      ctx.lineWidth = Math.max(3, R.cell * 0.075);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(hx2, hy2, R.cell * 0.16, ha + 2.2, ha + 4.4);
      ctx.stroke();
    } else if (f.k === 'hitburst') {
      // 武器技能命中：金色放射溅射 + 亮点（原版长枪命中处金色爆点，z-qiang 103.6–104.0）
      var hb = 1 - alpha, hb2;
      ctx.strokeStyle = 'rgba(255,214,80,' + (alpha * 0.95) + ')';
      ctx.lineWidth = Math.max(2, R.cell * 0.07 * alpha);
      for (hb2 = 0; hb2 < 7; hb2++) {
        var ga = hb2 * TWO_PI / 7 + 0.3, gr0 = R.cell * (0.12 + hb * 0.2), gr1 = R.cell * (0.36 + hb * 0.5) * (f.big ? 1.25 : 1);
        seg(ctx, x2 + Math.cos(ga) * gr0, y2 + Math.sin(ga) * gr0, x2 + Math.cos(ga) * gr1, y2 + Math.sin(ga) * gr1);
      }
      ctx.fillStyle = 'rgba(255,226,130,' + (alpha * 0.85) + ')';
      circle(ctx, x2, y2, R.cell * 0.16 * (0.6 + hb));
      ctx.fill();
    } else if (f.k === 'mcBurst') {
      // 2026-12-25 马超专武·拒敌枪阵合击命中：设计图同款放射金环爆点（进度 0→1，280ms，自管透明度）
      ctx.globalAlpha = 1;
      this.sk.mcHitBurst(ctx, x2, y2, 1 - alpha, f.scale || 0.78, R.cell);
    } else if (f.k === 'smokeRing') {
      // 2026-12-24 关羽普攻：绕卡旋转命中时一圈很淡的柔边墨烟环（无黑色波浪条纹）
      var skp = 1 - alpha, skr = R.cell * ((f.r0 || 0.6) + ((f.r1 || 1.72) - (f.r0 || 0.6)) * strokeGeom.easeOut(skp));
      var ska = (f.maxA || 0.22) * alpha;
      ctx.save();
      if (ctx.createRadialGradient) {
        var skg = ctx.createRadialGradient(x2, y2, skr * 0.45, x2, y2, skr);
        skg.addColorStop(0, 'rgba(70,60,48,0)');
        skg.addColorStop(0.62, 'rgba(70,60,48,' + (ska * 0.75) + ')');
        skg.addColorStop(1, 'rgba(70,60,48,0)');
        ctx.fillStyle = skg;
        ctx.beginPath(); ctx.arc(x2, y2, skr, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(70,60,48,' + (ska * 0.5) + ')';
        ctx.beginPath(); ctx.arc(x2, y2, skr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (f.k === 'smoke') {
      // 马超虎头湛金枪技能插地：白烟团（确定性圆团，向上散开；WD-102）
      var smp = 1 - alpha, si, sxp, syp;
      ctx.fillStyle = 'rgba(248,244,232,' + (alpha * 0.8) + ')';
      for (si = 0; si < 5; si++) {
        sxp = x2 + (si - 2) * R.cell * 0.12 + Math.sin(smp * 2.4 + si) * R.cell * 0.05;
        syp = y2 - R.cell * (0.08 + smp * 0.42) - (si % 2) * R.cell * 0.08;
        circle(ctx, sxp, syp, R.cell * (0.11 + (si % 3) * 0.03) * (0.6 + smp * 0.5));
        ctx.fill();
      }
    } else if (f.k === 'star') {
      // 黄星（插地命中反馈）
      star(ctx, x2, y2, R.cell * (0.08 + 0.14 * (1 - alpha)), '#ffe08a', '#d9a63c', '#8a621a', 1.8);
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
    } else if (f.k === 'nuWarm') {
      // 2026-12-27 轻弩命中：少量暖色短星芒（80 号设计 drawInkBurst warm；280ms 自管透明度）
      ctx.globalAlpha = 1;
      var nwp = Math.min(1, f.t / f.dur), nwo = strokeGeom.easeOut(nwp), nwi;
      ctx.strokeStyle = 'rgba(224,166,58,' + (0.85 * (1 - nwp)) + ')';
      ctx.lineWidth = Math.max(1.5, R.cell * 0.03);
      ctx.lineCap = 'round';
      for (nwi = 0; nwi < 4; nwi++) {
        var nwa = -Math.PI * 0.75 + nwi * Math.PI / 2;
        var nwr1 = R.cell * (0.16 + 0.26 * nwo), nwr0 = nwr1 * 0.45;
        seg(ctx, x2 + Math.cos(nwa) * nwr0, y2 + Math.sin(nwa) * nwr0, x2 + Math.cos(nwa) * nwr1, y2 + Math.sin(nwa) * nwr1);
      }
    } else if (f.k === 'nuWood') {
      // 2026-12-27 重弩命中：木屑飞散（80 号设计 drawWoodChips；420ms 自管透明度）
      ctx.globalAlpha = 1;
      var nup = Math.min(1, f.t / f.dur), nwk = R.cell / 60, nws = f.seed || 0, nwj;
      for (nwj = 0; nwj < 6; nwj++) {
        var nwua = (nwj / 5 - 0.5) * 1.7 + ((nws + nwj) % 3 - 1) * 0.08;
        var nwsp = (18 + (nwj % 3) * 9) * nup * nwk;
        var nwpx = x2 + Math.cos(nwua) * nwsp;
        var nwpy = y2 + Math.sin(nwua) * nwsp - 12 * nup * nup * nwk + 18 * nup * nwk;
        var nwsz = (2.4 - (nwj % 2) * 0.7) * (1 - nup * 0.45) * nwk;
        ctx.save();
        ctx.translate(nwpx, nwpy); ctx.rotate(nwua * 2 + nwj);
        ctx.fillStyle = 'rgba(154,110,62,' + (0.9 * (1 - nup * nup)) + ')';
        ctx.fillRect(-nwsz * 1.6, -nwsz * 0.45, nwsz * 3.2, nwsz * 0.9);
        ctx.restore();
      }
    } else if (f.k === 'bun') {
      // 掉馒头：白馒头 + "+n" 从死亡点向下落（32 文档事实 17）
      var fall = (1 - alpha) * R.cell * 0.6;
      bread(ctx, x2, y2 + fall, R.cell * 0.16);
      this.dyn(ctx, '+' + (f.n || 1), x2 + R.cell * 0.34, y2 + fall, Math.round(R.cell * 0.22), '#241d16');
    } else if (f.k === 'dig') {
      // 2026-12-23 重做铲子挖地：举铲探入 → 下扎入土 → 压柄撬土（铲头兜起土块）→ 抽铲扬土，四段真实动作；
      // 全部固定图案，无随机数。
      var dcell = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var dcx = dcell ? dcell.x + dcell.w / 2 : x2, dcy = dcell ? dcell.y + dcell.h / 2 : y2;
      var dCell = R.cell, dgp = Math.max(0, Math.min(1, f.t / f.dur));
      var dox, doy, drot, dalpha = 1, dgP, dgC, dgK, dgA, dgD, dgR;
      // 土坑：下扎后出现
      if (dgp >= 0.30) {
        dgP = Math.min(1, (dgp - 0.30) / 0.25);
        ovalFill(ctx, dcx, dcy + dCell * 0.26, dCell * (0.20 + 0.10 * dgP), dCell * (0.055 + 0.035 * dgP), 'rgba(78,58,36,' + (0.42 * dgP) + ')');
        ctx.strokeStyle = 'rgba(112,86,56,' + (0.65 * dgP) + ')';
        ctx.lineWidth = Math.max(1.2, dCell * 0.035);
        ctx.beginPath();
        ctx.arc(dcx, dcy + dCell * 0.26, dCell * (0.20 + 0.10 * dgP), Math.PI * 0.12, Math.PI * 0.88);
        ctx.stroke();
      }
      if (dgp < 0.26) {
        // ① 抬铲探入：从右上举到格上方
        dgP = dgp / 0.26;
        dox = dcx + dCell * (0.34 - 0.14 * dgP); doy = dcy - dCell * (0.72 - 0.18 * dgP);
        drot = -0.78 + 0.34 * dgP;
      } else if (dgp < 0.46) {
        // ② 下扎：铲头斜插入土
        dgP = (dgp - 0.26) / 0.20;
        dox = dcx + dCell * (0.20 - 0.10 * dgP); doy = dcy - dCell * (0.54 - 0.42 * dgP);
        drot = -0.44 + 0.56 * dgP;
      } else if (dgp < 0.72) {
        // ③ 压柄撬土：以入土点为轴，手柄向后压，铲头兜起一块土
        dgP = (dgp - 0.46) / 0.26;
        dgP = 1 - (1 - dgP) * (1 - dgP);
        dox = dcx + dCell * (0.10 - 0.08 * dgP); doy = dcy + dCell * (-0.12 - 0.10 * dgP);
        drot = 0.12 - 0.62 * dgP;
        // 被铲头兜起的土块
        dgC = Math.sin(dgP * Math.PI) * 0.9 + 0.1;
        ovalFill(ctx, dox - dCell * 0.05, doy + dCell * 0.24, dCell * 0.15 * dgC, dCell * 0.10 * dgC, 'rgba(112,82,48,' + (0.95 * dgP) + ')');
        ovalFill(ctx, dox - dCell * 0.09, doy + dCell * 0.21, dCell * 0.06 * dgC, dCell * 0.035 * dgC, 'rgba(168,130,84,0.9)');
      } else {
        // ④ 抽铲扬土：铲子向右上收起，土块散落
        dgP = (dgp - 0.72) / 0.28;
        dox = dcx + dCell * (0.02 + 0.34 * dgP); doy = dcy + dCell * (-0.22 - 0.34 * dgP);
        drot = -0.50 - 0.35 * dgP;
        dalpha = 1 - dgP * 0.75;
      }
      // 动作弧线（挥铲轨迹，增强“真的在铲”的感觉）
      if (dgp >= 0.02 && dgp < 0.70) {
        ctx.save();
        ctx.strokeStyle = 'rgba(242,207,106,' + (0.55 * (1 - Math.max(0, dgp - 0.46) / 0.24)) + ')';
        ctx.lineWidth = Math.max(1.4, dCell * 0.035);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(dcx + dCell * 0.06, dcy - dCell * 0.22, dCell * 0.44, -Math.PI * 0.95 + dgp * 2.2, -Math.PI * 0.52 + dgp * 2.2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.globalAlpha = dalpha;
      ctx.translate(dox, doy);
      ctx.rotate(drot);
      this.shovelIcon(ctx, 0, 0, dCell * 0.58);
      ctx.restore();
      // 泥土飞溅：入土后从坑口向两侧上方抛出，按固定角度/距离做抛物线
      if (dgp >= 0.40) {
        dgP = Math.min(1, (dgp - 0.40) / 0.60); dgC = 1 - dgP;
        ctx.fillStyle = 'rgba(112,86,56,' + (0.9 * dgC) + ')';
        for (dgK = 0; dgK < 7; dgK++) {
          dgA = -Math.PI * 0.5 + (dgK - 3) * 0.36;
          dgD = dCell * (0.14 + 0.58 * dgP);
          dgR = Math.max(1.2, dCell * 0.07 * (0.4 + 0.6 * dgC));
          circle(ctx, dcx + Math.cos(dgA) * dgD, dcy + dCell * 0.20 + Math.sin(dgA) * dgD + dCell * 0.62 * dgP * dgP, dgR);
          ctx.fill();
        }
        // 扬起的细尘
        ctx.strokeStyle = 'rgba(150,120,84,' + (0.55 * dgC) + ')';
        ctx.lineWidth = Math.max(1, dCell * 0.03);
        ctx.beginPath();
        ctx.arc(dcx, dcy + dCell * 0.26, dCell * (0.22 + 0.30 * dgP), Math.PI * 0.85, Math.PI * 1.15);
        ctx.stroke();
      }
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
      // "合成武将"黄字大标（原版 z-banner 84.4–84.6 放大帧）：一道横向金黄笔刷底从左扫开，
      // 上面压黄字 + 深金描边；不再画放射线（放射线是 0.6.8 的自由发挥，原版帧里没有）。
      var tc = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var tx2 = tc ? tc.x + tc.w / 2 : x2, ty2 = tc ? tc.y + tc.h / 2 : y2;
      var hprog = Math.min(1, f.t / 170), pop = f.t < 140 ? 0.74 + 0.26 * (f.t / 140) : 1;
      var bw = R.cell * 3.7 * (0.45 + 0.55 * hprog), bh = R.cell * 0.78;
      ctx.save();
      var bg = ctx.createLinearGradient(tx2 - bw / 2, 0, tx2 + bw / 2, 0);
      bg.addColorStop(0, 'rgba(255,214,74,0)');
      bg.addColorStop(0.12, 'rgba(255,214,74,' + (0.88 * alpha) + ')');
      bg.addColorStop(0.72, 'rgba(255,204,58,' + (0.92 * alpha) + ')');
      bg.addColorStop(1, 'rgba(255,214,74,0)');
      ctx.fillStyle = bg;
      rr(ctx, tx2 - bw / 2, ty2 - bh * 0.42, bw, bh * 0.84, bh * 0.42);
      ctx.fill();
      ctx.translate(tx2, ty2);
      ctx.scale(pop, pop);
      this.line(ctx, f.text || '合成武将', 0, 0, Math.round(R.cell * 0.56), '#ffd94a', 'center', '#6a3c08', 'brush', 0.26);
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
    } else if (f.k === 'firepath') {
      // 2026-12-26 v3 铁胎弓·火龙：路径上留一段火（每秒灼烧由规则层结算，这里只画低干扰火苗，不写文字）
      var fpT = game.time || 0, fpi, fpn = 5, fpa = Math.min(1, f.t / 180) * (f.t > f.dur - 450 ? Math.max(0, (f.dur - f.t) / 450) : 1);
      for (fpi = 0; fpi < fpn; fpi++) {
        var fpq = (fpi + 0.5) / fpn, fpx = x1 + (x2 - x1) * fpq, fpy = y1 + (y2 - y1) * fpq;
        var fpr = R.cell * 0.085 * (0.85 + 0.3 * Math.sin(fpT / 110 + fpi * 2.1));
        ctx.save();
        ctx.globalAlpha = fpa * (0.7 + 0.2 * Math.sin(fpT / 140 + fpi * 1.7));
        ctx.fillStyle = 'rgba(232,96,40,0.9)';
        ctx.beginPath();
        ctx.moveTo(fpx, fpy - fpr * 2.0);
        ctx.quadraticCurveTo(fpx + fpr, fpy - fpr * 0.4, fpx + fpr * 0.55, fpy + fpr * 0.5);
        ctx.quadraticCurveTo(fpx, fpy + fpr * 0.9, fpx - fpr * 0.55, fpy + fpr * 0.5);
        ctx.quadraticCurveTo(fpx - fpr, fpy - fpr * 0.4, fpx, fpy - fpr * 2.0);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,206,110,0.9)';
        ctx.beginPath(); ctx.ellipse(fpx, fpy + fpr * 0.1, fpr * 0.36, fpr * 0.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    } else if (f.k === 'ring') {
      var cr = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var cx = cr ? cr.x + cr.w / 2 : x2, cy = cr ? cr.y + cr.h / 2 : y2;
      ctx.strokeStyle = f.color || GOLD;
      ctx.lineWidth = 3;
      circle(ctx, cx, cy, (cr ? cr.w : R.cell) * 0.55 * (0.5 + (1 - alpha)));
      ctx.stroke();
    } else if (f.k === 'levelup') {
      // 第 10 条：升级金色上升光柱 + 星点，从格底冲上来
      var lr = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var lx = lr ? lr.x + lr.w / 2 : x2, ly = lr ? lr.y + lr.h : y2;
      var rise = (1 - alpha) * R.cell * 1.4;
      var lg = ctx.createLinearGradient(0, ly, 0, ly - R.cell * 1.6);
      lg.addColorStop(0, 'rgba(255,214,90,' + (alpha * 0.55) + ')');
      lg.addColorStop(1, 'rgba(255,214,90,0)');
      ctx.fillStyle = lg;
      rr(ctx, lx - R.cell * 0.22, ly - R.cell * 1.6 - rise, R.cell * 0.44, R.cell * 1.6, R.cell * 0.2);
      ctx.fill();
      var sp, sa;
      for (sp = 0; sp < 4; sp++) {
        sa = sp * TWO_PI / 4 + (1 - alpha) * 2;
        ctx.fillStyle = 'rgba(255,226,130,' + alpha + ')';
        circle(ctx, lx + Math.cos(sa) * R.cell * 0.3, ly - R.cell * 0.6 - rise + Math.sin(sa) * R.cell * 0.2, R.cell * 0.06 * alpha);
        ctx.fill();
      }
    } else if (f.k === 'rays') {
      // 2026-12-21 第 10 条：练兵升级与兵种同名合成也放金色放射光束，和合成武将的放射光统一
      var rr0 = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var rcx = rr0 ? rr0.x + rr0.w / 2 : x2, rcy = rr0 ? rr0.y + rr0.h / 2 : y2;
      var r0 = R.cell * (0.45 + (1 - alpha) * 0.45), r1 = R.cell * (1.35 - alpha * 0.35), ray, ra;
      ctx.strokeStyle = f.color || ('rgba(255,214,74,' + (alpha * 0.85) + ')');
      ctx.lineWidth = Math.max(3, R.cell * 0.085);
      for (ray = 0; ray < 10; ray++) {
        ra = ray * TWO_PI / 10 + (1 - alpha) * 0.3;
        seg(ctx, rcx + Math.cos(ra) * r0, rcy + Math.sin(ra) * r0, rcx + Math.cos(ra) * r1, rcy + Math.sin(ra) * r1);
      }
    } else if (f.k === 'text') {
      var tx = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS).x + R.cell / 2 : x2, ty = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS).y : y2;
      this.dyn(ctx, f.text, tx, ty - 24 * (1 - alpha), f.size || 22, f.color || GOLD);
    } else if (f.k === 'dmg') {
      this.dyn(ctx, String(f.n), x2 + (f.seed || 0) * 12, y2 - 18 * (1 - alpha), f.size || 18, f.boss ? '#8a2a20' : '#4a3a2a');
    } else if (f.k === 'slowField') {
      // 2026-12-23 刘备·仁德全场减速：棋盘矩形内低透明度蓝染 + 从源格向全场扩散的波纹。
      // 注意 fx 画在单位/敌人之上，所以底色透明度压得很低，只做「全场被仁德覆盖」的氛围，不遮字。
      var sfCols = game.battle && game.battle.map ? game.battle.map.cols : 8;
      var sfRows = game.battle && game.battle.map ? game.battle.map.rows : 10;
      var sfW = R.cell * sfCols, sfH = R.cell * sfRows;
      var sfQ = 1 - alpha;                         // 0 → 1 扩散进度
      var sfRamp = Math.min(1, sfQ * 8 + 0.15) * alpha; // 快速起、尾部随 alpha 淡出
      var sfI, sfR, sfX, sfY;
      ctx.save();
      // 用 moveTo/lineTo 拼矩形再 clip（StubCtx 没有 rect，保持界面测试可跑）
      ctx.beginPath();
      ctx.moveTo(R.x, R.y);
      ctx.lineTo(R.x + sfW, R.y);
      ctx.lineTo(R.x + sfW, R.y + sfH);
      ctx.lineTo(R.x, R.y + sfH);
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = 'rgba(74,127,181,' + (0.11 * sfRamp) + ')';
      ctx.fillRect(R.x, R.y, sfW, sfH);
      // 三道从源格扩散到全场的蓝色波纹
      for (sfI = 0; sfI < 3; sfI++) {
        sfR = (0.6 + sfQ * 12.5 - sfI * 0.7) * R.cell;
        if (sfR <= 0) continue;
        ctx.strokeStyle = 'rgba(120,180,235,' + (0.42 * sfRamp * (1 - sfI * 0.18)) + ')';
        ctx.lineWidth = Math.max(2, R.cell * (0.055 - sfI * 0.010) * (1 - sfQ * 0.6));
        circle(ctx, x1, y1, sfR);
        ctx.stroke();
      }
      // 八颗固定位置的冰蓝碎光，随扩散缓慢上浮（确定性，不用随机数）
      for (sfI = 0; sfI < 8; sfI++) {
        sfX = R.x + sfW * ((sfI * 0.37 + 0.11) % 1);
        sfY = R.y + sfH * ((sfI * 0.61 + 0.08) % 1) - sfQ * R.cell * 0.6;
        ctx.fillStyle = 'rgba(170,220,255,' + (0.55 * sfRamp) + ')';
        circle(ctx, sfX, sfY, Math.max(1.5, R.cell * 0.045 * (1 - sfQ * 0.5)));
        ctx.fill();
      }
      ctx.restore();
    } else if (f.k === 'enemyFx') {
      this.enemyFx(ctx, R, f, alpha, x1, y1, x2, y2);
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

// 2026-12-28（WD-174）守关将技能飞行轨迹（参考英雄联盟邪恶小法师 R：慢速飞行、拖尾明显、命中才炸开）。
//   p = 0..1 飞行进度；曲线弧度/拖尾/弹头图形每个技能都不一样，全部固定公式、不用随机数。
Draw.prototype.enemyProjectile = function (ctx, R, kind, x1, y1, x2, y2, p, alpha, f) {
  var cell = R.cell, i, t, pos, ang, dx = x2 - x1, dy = y2 - y1, dist = Math.sqrt(dx * dx + dy * dy) || 1;
  var nx = -dy / dist, ny = dx / dist;
  // WD-175：魅惑参考九尾妖狐 E，几乎直线飞；击晕参考剑魔第三段 Q，高高跃起再砸下
  var arcPct = kind === 'xuanyun' ? 0.95 : kind === 'meihuo' ? 0.24 : kind === 'fengyin' ? 0.58 : kind === 'fuhuo' ? 0.50 : kind === 'qixi' ? 0.46 : kind === 'suoge' ? 0.36 : kind === 'shibing' ? 0.28 : kind === 'yaji' ? 0.36 : 0.26;
  var arcH = cell * arcPct;
  function at (q) {
    q = Math.max(0, Math.min(1, q));
    var arc = Math.sin(Math.PI * q) * arcH;
    return { x: x1 + dx * q + nx * arc, y: y1 + dy * q + ny * arc };
  }
  ang = Math.atan2(dy, dx);
  // 拖尾：沿轨迹从弹头往身后取 6 个点，随技能换形状/颜色（先画尾，再画弹头）
  for (i = 6; i >= 1; i--) {
    t = p - i * 0.045;
    if (t <= 0) continue;
    pos = at(t);
    var ta = alpha * (1 - i / 7.5);
    ctx.save();
    if (kind === 'meihuo') {
      // 九尾 E：弹头后跟着一串小桃心 + 花瓣
      var mhs = cell * (0.075 - i * 0.007);
      ctx.fillStyle = 'rgba(244,132,172,' + (ta * 0.85) + ')';
      circle(ctx, pos.x - mhs * 0.45, pos.y - mhs * 0.35, mhs * 0.52); ctx.fill();
      circle(ctx, pos.x + mhs * 0.45, pos.y - mhs * 0.35, mhs * 0.52); ctx.fill();
      ctx.beginPath(); ctx.moveTo(pos.x - mhs * 0.94, pos.y - mhs * 0.12); ctx.lineTo(pos.x, pos.y + mhs * 0.88); ctx.lineTo(pos.x + mhs * 0.94, pos.y - mhs * 0.12); ctx.closePath(); ctx.fill();
    } else if (kind === 'shibing') {
      ctx.fillStyle = 'rgba(116,24,24,' + (ta * 0.85) + ')';
      circle(ctx, pos.x, pos.y, Math.max(1.2, cell * 0.065 * (1 - i * 0.08))); ctx.fill();
    } else if (kind === 'suoge') {
      ctx.strokeStyle = 'rgba(150,164,184,' + (ta * 0.9) + ')';
      ctx.lineWidth = Math.max(1.2, cell * 0.045);
      ctx.beginPath(); ctx.ellipse(pos.x, pos.y, cell * 0.06, cell * 0.032, ang + 0.3, 0, TWO_PI); ctx.stroke();
    } else if (kind === 'fengyin') {
      ctx.fillStyle = 'rgba(238,232,214,' + (ta * 0.75) + ')';
      ctx.save(); ctx.translate(pos.x, pos.y); ctx.rotate(i * 0.5);
      rr(ctx, -cell * 0.04, -cell * 0.07, cell * 0.08, cell * 0.14, 1); ctx.fill(); ctx.restore();
    } else if (kind === 'fuhuo') {
      ctx.fillStyle = 'rgba(140,180,130,' + (ta * 0.55) + ')';
      circle(ctx, pos.x + Math.sin(i * 1.9) * cell * 0.06, pos.y - i * cell * 0.012, Math.max(1.2, cell * 0.055 * (1 - i * 0.08))); ctx.fill();
    } else if (kind === 'qixi' || kind === 'tieji') {
      ctx.fillStyle = 'rgba(120,110,96,' + (ta * 0.45) + ')';
      circle(ctx, pos.x, pos.y, cell * 0.055 * (1 - i * 0.06)); ctx.fill();
    } else if (kind === 'huoqong') {
      ctx.fillStyle = 'rgba(232,104,36,' + (ta * 0.8) + ')';
      circle(ctx, pos.x, pos.y, Math.max(1.2, cell * 0.075 * (1 - i * 0.07))); ctx.fill();
    } else if (kind === 'xuanyun') {
      // 剑魔 Q3 跃斩：暗红 + 金边剑气拖尾
      ctx.strokeStyle = (i % 2 ? 'rgba(150,38,32,' : 'rgba(240,196,88,') + (ta * 0.8) + ')';
      ctx.lineWidth = Math.max(1.4, cell * 0.055 * (1 - i * 0.06));
      ctx.lineCap = 'round';
      seg(ctx, pos.x, pos.y, pos.x - Math.cos(ang) * cell * 0.26, pos.y - Math.sin(ang) * cell * 0.26);
    } else if (kind === 'hunluan') {
      ctx.fillStyle = 'rgba(138,79,192,' + (ta * 0.7) + ')';
      circle(ctx, pos.x, pos.y, Math.max(1.2, cell * 0.06 * (1 - i * 0.08))); ctx.fill();
    } else if (kind === 'yaji') {
      ctx.fillStyle = 'rgba(198,52,40,' + (ta * 0.75) + ')';
      circle(ctx, pos.x, pos.y, Math.max(1.2, cell * 0.05 * (1 - i * 0.08))); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(200,120,80,' + (ta * 0.7) + ')';
      circle(ctx, pos.x, pos.y, Math.max(1.2, cell * 0.055 * (1 - i * 0.08))); ctx.fill();
    }
    ctx.restore();
  }
  // 击晕（剑魔 Q3 跳斩）：落点地面提前出现暗红落影，越接近落地越大，提示“要砸下来了”
  if (kind === 'xuanyun') {
    var gs = cell * (0.20 + 0.48 * p);
    ctx.save();
    ctx.fillStyle = 'rgba(74,16,18,' + (0.16 + 0.26 * p) + ')';
    ctx.beginPath(); ctx.ellipse(x2, y2, gs, gs * 0.36, 0, 0, TWO_PI); ctx.fill();
    ctx.strokeStyle = 'rgba(236,188,84,' + (0.30 + 0.45 * p) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.04);
    ctx.beginPath(); ctx.ellipse(x2, y2, gs * 0.86, gs * 0.30, 0, 0, TWO_PI); ctx.stroke();
    ctx.restore();
  }
  pos = at(p);
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(ang);
  if (kind === 'meihuo') {
    // 九尾 E：桃心弹头（粉红光晕 + 高光 + 前方小飞吻弧）
    ctx.fillStyle = 'rgba(244,120,164,' + (alpha * 0.22) + ')';
    circle(ctx, 0, 0, cell * 0.26); ctx.fill();
    ctx.fillStyle = 'rgba(224,74,122,' + (alpha * 0.9) + ')';
    circle(ctx, -cell * 0.075, -cell * 0.06, cell * 0.085); ctx.fill();
    circle(ctx, cell * 0.075, -cell * 0.06, cell * 0.085); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-cell * 0.158, -cell * 0.006); ctx.lineTo(0, cell * 0.17); ctx.lineTo(cell * 0.158, -cell * 0.006); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,214,230,' + (alpha * 0.95) + ')';
    circle(ctx, -cell * 0.042, -cell * 0.075, cell * 0.034); ctx.fill();
    ctx.strokeStyle = 'rgba(255,176,206,' + (alpha * 0.65) + ')';
    ctx.lineWidth = Math.max(1.3, cell * 0.032);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cell * 0.10, 0, cell * 0.24, -0.55, 0.55); ctx.stroke();
  } else if (kind === 'shibing') {
    // 暗红血球 + 旋转血丝
    ctx.fillStyle = 'rgba(96,18,18,' + alpha + ')';
    circle(ctx, 0, 0, cell * 0.14); ctx.fill();
    ctx.strokeStyle = 'rgba(236,120,120,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.04);
    ctx.beginPath(); ctx.arc(0, 0, cell * 0.09, p * 9, p * 9 + 2.2); ctx.stroke();
    ctx.fillStyle = 'rgba(246,170,170,' + (alpha * 0.9) + ')';
    circle(ctx, -cell * 0.04, -cell * 0.04, cell * 0.035); ctx.fill();
  } else if (kind === 'hunluan') {
    // 紫色旋涡球
    ctx.strokeStyle = 'rgba(138,79,192,' + alpha + ')';
    ctx.lineWidth = Math.max(1.8, cell * 0.05);
    ctx.lineCap = 'round';
    for (i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(0, 0, cell * (0.12 - i * 0.028), p * 12 + i * TWO_PI / 3, p * 12 + i * TWO_PI / 3 + 1.8); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(210,170,240,' + (alpha * 0.9) + ')';
    circle(ctx, 0, 0, cell * 0.045); ctx.fill();
  } else if (kind === 'xuanyun') {
    // 剑魔第三段 Q：暗红魔翼 + 金边巨剑越飞越大，最后一帧砸下
    var xs = 0.82 + 0.55 * p;
    ctx.scale(xs, xs);
    ctx.rotate(0.30 + p * 2.1);
    ctx.strokeStyle = 'rgba(176,42,36,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(1.6, cell * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-cell * 0.44, -cell * 0.06); ctx.quadraticCurveTo(-cell * 0.20, -cell * 0.44, cell * 0.14, -cell * 0.14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-cell * 0.44, cell * 0.06); ctx.quadraticCurveTo(-cell * 0.20, cell * 0.44, cell * 0.14, cell * 0.14); ctx.stroke();
    ctx.fillStyle = 'rgba(40,14,18,' + alpha + ')';
    ctx.beginPath();
    ctx.moveTo(-cell * 0.60, 0);
    ctx.quadraticCurveTo(-cell * 0.18, -cell * 0.22, cell * 0.22, -cell * 0.11);
    ctx.lineTo(cell * 0.54, 0);
    ctx.lineTo(cell * 0.22, cell * 0.11);
    ctx.quadraticCurveTo(-cell * 0.18, cell * 0.22, -cell * 0.60, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(240,198,86,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.036);
    ctx.stroke();
    ctx.fillStyle = 'rgba(210,56,42,' + (alpha * 0.95) + ')';
    ctx.beginPath(); ctx.moveTo(-cell * 0.30, 0); ctx.lineTo(0, -cell * 0.10); ctx.lineTo(cell * 0.34, 0); ctx.lineTo(0, cell * 0.10); ctx.closePath(); ctx.fill();
  } else if (kind === 'fengyin') {
    // 飞行符纸（米白底 + 朱砂横纹），边飞边翻
    ctx.rotate(p * 9);
    ctx.fillStyle = 'rgba(240,236,224,' + alpha + ')';
    rr(ctx, -cell * 0.12, -cell * 0.17, cell * 0.24, cell * 0.34, cell * 0.03); ctx.fill();
    ctx.strokeStyle = 'rgba(146,144,136,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(1.2, cell * 0.03); ctx.stroke();
    ctx.strokeStyle = 'rgba(198,60,46,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(1.3, cell * 0.032);
    seg(ctx, -cell * 0.06, -cell * 0.06, cell * 0.06, -cell * 0.06);
    seg(ctx, 0, -cell * 0.08, 0, cell * 0.08);
    seg(ctx, -cell * 0.05, cell * 0.05, cell * 0.05, cell * 0.05);
  } else if (kind === 'suoge') {
    // 旋转铁环 + 链扣
    ctx.rotate(p * 10);
    ctx.strokeStyle = 'rgba(186,198,214,' + alpha + ')';
    ctx.lineWidth = Math.max(1.8, cell * 0.05);
    ctx.beginPath(); ctx.ellipse(0, 0, cell * 0.14, cell * 0.09, 0, 0, TWO_PI); ctx.stroke();
    ctx.strokeStyle = 'rgba(106,122,142,' + alpha + ')';
    ctx.beginPath(); ctx.ellipse(0, 0, cell * 0.09, cell * 0.055, 0.8, 0, TWO_PI); ctx.stroke();
    ctx.fillStyle = 'rgba(109,91,58,' + alpha + ')';
    rr(ctx, -cell * 0.055, -cell * 0.045, cell * 0.11, cell * 0.09, 2); ctx.fill();
  } else if (kind === 'fuhuo') {
    // 青绿魂火 + 黄符
    ctx.fillStyle = 'rgba(130,176,128,' + (alpha * 0.45) + ')';
    ctx.beginPath(); ctx.ellipse(-cell * 0.08, 0, cell * 0.18, cell * 0.10, 0, 0, TWO_PI); ctx.fill();
    ctx.rotate(p * 6);
    ctx.fillStyle = 'rgba(244,220,140,' + alpha + ')';
    rr(ctx, -cell * 0.07, -cell * 0.13, cell * 0.14, cell * 0.26, 2); ctx.fill();
    ctx.strokeStyle = 'rgba(150,40,32,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(1.2, cell * 0.028);
    seg(ctx, -cell * 0.03, -cell * 0.05, cell * 0.03, -cell * 0.05);
    seg(ctx, 0, -cell * 0.06, 0, cell * 0.06);
    ctx.fillStyle = 'rgba(220,246,210,' + (alpha * 0.9) + ')';
    circle(ctx, cell * 0.09, -cell * 0.03, cell * 0.035); ctx.fill();
  } else if (kind === 'yaji') {
    // 朱红压印方章 + 下压箭头
    ctx.rotate(0.2 + p * 3.5);
    ctx.fillStyle = 'rgba(198,52,40,' + alpha + ')';
    rr(ctx, -cell * 0.13, -cell * 0.13, cell * 0.26, cell * 0.26, cell * 0.04); ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,190,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(1.6, cell * 0.04);
    seg(ctx, 0, -cell * 0.07, 0, cell * 0.03);
    seg(ctx, -cell * 0.06, -cell * 0.01, 0, cell * 0.06);
    seg(ctx, cell * 0.06, -cell * 0.01, 0, cell * 0.06);
  } else if (kind === 'qixi') {
    // 飞行的红黑令旗
    ctx.rotate(Math.sin(p * 8) * 0.18);
    ctx.strokeStyle = 'rgba(74,54,32,' + alpha + ')';
    ctx.lineWidth = Math.max(1.6, cell * 0.04);
    seg(ctx, -cell * 0.10, cell * 0.16, -cell * 0.10, -cell * 0.22);
    ctx.fillStyle = 'rgba(176,48,40,' + alpha + ')';
    ctx.beginPath(); ctx.moveTo(-cell * 0.10, -cell * 0.20); ctx.lineTo(cell * 0.20, -cell * 0.12); ctx.lineTo(-cell * 0.10, -cell * 0.02); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(60,72,86,' + (alpha * 0.9) + ')';
    ctx.beginPath(); ctx.moveTo(-cell * 0.10, cell * 0.02); ctx.lineTo(cell * 0.10, cell * 0.08); ctx.lineTo(-cell * 0.10, cell * 0.15); ctx.closePath(); ctx.fill();
  } else if (kind === 'huoqong') {
    // 橙红火球（外焰 + 内焰 + 亮核）
    ctx.fillStyle = 'rgba(214,62,32,' + (alpha * 0.9) + ')';
    ctx.beginPath(); ctx.moveTo(-cell * 0.24, 0); ctx.quadraticCurveTo(-cell * 0.02, -cell * 0.16, cell * 0.15, 0); ctx.quadraticCurveTo(-cell * 0.02, cell * 0.16, -cell * 0.24, 0); ctx.fill();
    ctx.fillStyle = 'rgba(250,164,58,' + alpha + ')';
    circle(ctx, cell * 0.02, 0, cell * 0.095); ctx.fill();
    ctx.fillStyle = 'rgba(255,238,170,' + alpha + ')';
    circle(ctx, cell * 0.04, 0, cell * 0.045); ctx.fill();
  } else if (kind === 'tieji') {
    // 金红号令箭旗
    ctx.fillStyle = 'rgba(198,58,44,' + alpha + ')';
    ctx.beginPath(); ctx.moveTo(cell * 0.22, 0); ctx.lineTo(-cell * 0.12, -cell * 0.14); ctx.lineTo(-cell * 0.05, 0); ctx.lineTo(-cell * 0.12, cell * 0.14); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(240,200,90,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.035);
    ctx.beginPath(); ctx.moveTo(-cell * 0.05, 0); ctx.lineTo(cell * 0.22, 0); ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(180,60,44,' + alpha + ')';
    circle(ctx, 0, 0, cell * 0.12); ctx.fill();
    ctx.fillStyle = 'rgba(255,214,120,' + (alpha * 0.9) + ')';
    circle(ctx, cell * 0.05, -cell * 0.03, cell * 0.05); ctx.fill();
  }
  ctx.restore();
};

// 2026-12-27 敌方守关将技能特效（全部用几何图形 + 确定性进度 q = 1 - alpha，无随机数）：
//   x1,y1 = 敌将位置；x2,y2 = 技能落点（自身增益类与施法点重合，目标类指向小兵/空格/路径中点）
// 2026-12-28（WD-174）：带 flight（0~1）的技能先播「慢速飞行轨迹」，飞到最后一段才在落点播放命中特效。
Draw.prototype.enemyFx = function (ctx, R, f, alpha, x1, y1, x2, y2) {
  var q = 1 - alpha, k = f.kind, cell = R.cell, i, a, r, px, py, ang, rr2, fh;
  if (k === 'spawn') {
    // 守关将登场：红金双环扩散 + 六道笔锋射线
    r = cell * (0.35 + q * 1.15);
    ctx.strokeStyle = 'rgba(150,40,32,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.06);
    circle(ctx, x2, y2, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,200,90,' + (alpha * 0.7) + ')';
    ctx.lineWidth = Math.max(1.5, cell * 0.035);
    circle(ctx, x2, y2, r * 0.66); ctx.stroke();
    for (i = 0; i < 6; i++) {
      a = i * TWO_PI / 6 + q * 0.8;
      seg(ctx, x2 + Math.cos(a) * cell * 0.3, y2 + Math.sin(a) * cell * 0.24,
        x2 + Math.cos(a) * cell * (0.55 + q * 0.55), y2 + Math.sin(a) * cell * (0.45 + q * 0.45));
    }
    return;
  }
  // 2026-12-28（WD-174）：有飞行轨迹的技能，先把 0..flight 段画成慢速飞行的弹头/拖尾，再播落点命中特效。
  var fl = f.flight || 0;
  if (fl > 0 && Math.abs(x2 - x1) + Math.abs(y2 - y1) > cell * 0.15) {
    if (q < fl) { this.enemyProjectile(ctx, R, k, x1, y1, x2, y2, q / fl, 1, f); return; }
    if (fl >= 1) return;
    var iq = (q - fl) / (1 - fl);
    q = iq;
    alpha = 1 - iq;
  }
  if (k === 'meihuo') {
    // 2026-12-28 WD-175 魅惑（九尾 E 命中）：桃心炸开 + 花瓣旋落；原兵种字被桃心裹住、染成敌兵暗红
    // 2026-12-28 WD-179：命中后敌兵原地生成（带粉心、暗红字），再穿越棋盘走向貂蝉身后（见 draw.enemies）
    if (f.oldCh) {
      this.line(ctx, f.oldCh, x2, y2 - q * cell * 0.30, Math.round(cell * (0.60 + q * 0.08)),
        'rgba(138,38,42,' + (alpha * 0.92) + ')', 'center', 'rgba(240,140,170,0.75)', 'brush', 0.12);
    }
    r = cell * (0.34 + q * 0.86);
    ctx.strokeStyle = 'rgba(240,128,170,' + (alpha * 0.85) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.055);
    ctx.beginPath(); ctx.ellipse(x2, y2, r, r * 0.72, 0, 0, TWO_PI); ctx.stroke();
    ctx.strokeStyle = 'rgba(224,74,122,' + (alpha * 0.55) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.035);
    ctx.beginPath(); ctx.ellipse(x2, y2, r * 0.62, r * 0.45, 0, 0, TWO_PI); ctx.stroke();
    for (i = 0; i < 6; i++) {
      a = i * TWO_PI / 6 + q * 2.2;
      var hx = x2 + Math.cos(a) * cell * (0.26 + q * 0.62);
      var hy = y2 + Math.sin(a) * cell * (0.20 + q * 0.44) - q * cell * 0.38;
      var hs = cell * 0.085;
      ctx.fillStyle = i % 2 ? 'rgba(246,150,184,' + (alpha * 0.92) + ')' : 'rgba(224,88,132,' + (alpha * 0.90) + ')';
      circle(ctx, hx - hs * 0.45, hy - hs * 0.35, hs * 0.52); ctx.fill();
      circle(ctx, hx + hs * 0.45, hy - hs * 0.35, hs * 0.52); ctx.fill();
      ctx.beginPath(); ctx.moveTo(hx - hs * 0.94, hy - hs * 0.12); ctx.lineTo(hx, hy + hs * 0.88); ctx.lineTo(hx + hs * 0.94, hy - hs * 0.12); ctx.closePath(); ctx.fill();
    }
    for (i = 0; i < 8; i++) {
      a = i * TWO_PI / 8 + q * 2.4;
      r = cell * (0.20 + q * 0.62) * (0.78 + 0.22 * Math.sin(i * 1.7));
      ctx.save();
      ctx.translate(x2 + Math.cos(a) * r, y2 + Math.sin(a) * r * 0.72 - q * cell * 0.22);
      ctx.rotate(a + q * 3);
      ctx.fillStyle = i % 2 ? 'rgba(246,170,196,' + (alpha * 0.95) + ')' : 'rgba(224,96,136,' + (alpha * 0.9) + ')';
      ctx.beginPath(); ctx.ellipse(0, 0, cell * 0.10, cell * 0.045, 0, 0, TWO_PI); ctx.fill();
      ctx.restore();
    }
    return;
  }
  if (k === 'shibing') {
    // 噬兵回血：暗红漩涡把目标字拽向敌将（越拖越小、颜色变暗）+ 血点飞向敌将
    if (f.oldCh) {
      var shx = x2 + (x1 - x2) * q * 0.58;
      var shy = y2 + (y1 - y2) * q * 0.58 - Math.sin(q * Math.PI) * cell * 0.30;
      this.line(ctx, f.oldCh, shx, shy, Math.round(cell * (0.58 - q * 0.20)),
        'rgba(108,22,22,' + (alpha * 0.88) + ')', 'center', 'rgba(180,60,54,0.55)', 'brush', 0.10);
    }
    for (i = 0; i < 3; i++) {
      a = q * 7 + i * TWO_PI / 3;
      ctx.strokeStyle = 'rgba(136,32,32,' + (alpha * 0.75) + ')';
      ctx.lineWidth = Math.max(1.6, cell * 0.04);
      ctx.beginPath();
      ctx.arc(x2, y2, cell * (0.30 + q * 0.45), a, a + 1.2);
      ctx.stroke();
    }
    for (i = 0; i < 8; i++) {
      var tt2 = (i / 8 + q * 1.4) % 1;
      px = x2 + (x1 - x2) * tt2;
      py = y2 + (y1 - y2) * tt2 - Math.sin(tt2 * Math.PI) * cell * 0.42;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(240,120,120,' + (alpha * 0.8) + ')' : 'rgba(110,24,24,' + (alpha * 0.75) + ')';
      circle(ctx, px, py, Math.max(1.4, cell * 0.055 * (1 - tt2 * 0.45))); ctx.fill();
    }
    return;
  }
  if (k === 'hunluan') {
    // 混乱：紫色涡旋 + 四散小乱线
    ctx.strokeStyle = 'rgba(138,79,192,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.05);
    ctx.lineCap = 'round';
    for (i = 0; i < 4; i++) {
      a = q * 6 + i * TWO_PI / 4;
      ctx.beginPath();
      ctx.arc(x2, y2, cell * (0.18 + q * 0.55), a, a + 1.1);
      ctx.stroke();
    }
    for (i = 0; i < 6; i++) {
      a = i * TWO_PI / 6 + q * 2;
      seg(ctx, x2 + Math.cos(a) * cell * 0.28, y2 + Math.sin(a) * cell * 0.22,
        x2 + Math.cos(a) * cell * (0.48 + q * 0.45), y2 + Math.sin(a) * cell * (0.38 + q * 0.36));
    }
    return;
  }
  if (k === 'xuanyun') {
    // 2026-12-28 WD-175 击晕（剑魔第三段 Q 落地）：巨剑从天砸下 → 金红冲击环 + 地裂 + 碎屑
    r = cell * (0.22 + q * 1.22);
    ctx.strokeStyle = 'rgba(240,198,86,' + (alpha * 0.92) + ')';
    ctx.lineWidth = Math.max(2.4, cell * 0.065);
    ctx.beginPath(); ctx.ellipse(x2, y2, r, r * 0.52, 0, 0, TWO_PI); ctx.stroke();
    ctx.strokeStyle = 'rgba(176,42,36,' + (alpha * 0.78) + ')';
    ctx.lineWidth = Math.max(1.8, cell * 0.045);
    ctx.beginPath(); ctx.ellipse(x2, y2, r * 0.74, r * 0.38, 0, 0, TWO_PI); ctx.stroke();
    // 放射状地裂（固定 6 条，确定性）
    ctx.strokeStyle = 'rgba(70,20,22,' + (alpha * 0.78) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.035);
    ctx.lineCap = 'round';
    for (i = 0; i < 6; i++) {
      a = i * TWO_PI / 6 + 0.26;
      seg(ctx, x2 + Math.cos(a) * cell * 0.16, y2 + Math.sin(a) * cell * 0.08,
        x2 + Math.cos(a) * cell * (0.62 + q * 0.34), y2 + Math.sin(a) * cell * (0.32 + q * 0.18));
    }
    // 前半段：暗红巨剑竖直砸下
    if (q < 0.58) {
      var fy = y2 - cell * (1.15 - (q / 0.58) * 0.95);
      ctx.save();
      ctx.translate(x2, fy);
      ctx.fillStyle = 'rgba(42,15,18,' + (alpha * 0.95) + ')';
      ctx.beginPath();
      ctx.moveTo(0, cell * 0.78); ctx.lineTo(-cell * 0.16, cell * 0.18); ctx.lineTo(-cell * 0.14, -cell * 0.36);
      ctx.lineTo(cell * 0.14, -cell * 0.36); ctx.lineTo(cell * 0.16, cell * 0.18); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(240,198,86,' + (alpha * 0.95) + ')';
      ctx.lineWidth = Math.max(1.5, cell * 0.038); ctx.stroke();
      ctx.fillStyle = 'rgba(210,56,42,' + (alpha * 0.95) + ')';
      ctx.beginPath(); ctx.moveTo(0, cell * 0.60); ctx.lineTo(-cell * 0.07, cell * 0.05); ctx.lineTo(cell * 0.07, cell * 0.05); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // 碎屑向外弹开
    for (i = 0; i < 8; i++) {
      a = i * TWO_PI / 8 + 0.15;
      ctx.fillStyle = i % 2 ? 'rgba(120,72,48,' + (alpha * 0.75) + ')' : 'rgba(240,198,86,' + (alpha * 0.75) + ')';
      circle(ctx, x2 + Math.cos(a) * cell * (0.30 + q * 0.90), y2 + Math.sin(a) * cell * (0.16 + q * 0.50) - q * cell * 0.22,
        Math.max(1.3, cell * 0.045 * (1 - q * 0.5))); ctx.fill();
    }
    return;
  }
  if (k === 'fengyin') {
    // 封印：灰白符纸方印 + 红色「封」字 + 四角锁链
    ctx.fillStyle = 'rgba(236,236,230,' + (alpha * 0.92) + ')';
    rr(ctx, x2 - cell * 0.42, y2 - cell * 0.44, cell * 0.84, cell * 0.88, cell * 0.08);
    ctx.fill();
    ctx.strokeStyle = 'rgba(88,92,98,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.045);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(198,204,212,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.03);
    seg(ctx, x2 - cell * 0.62, y2 - cell * 0.62, x2 - cell * 0.36, y2 - cell * 0.36);
    seg(ctx, x2 + cell * 0.62, y2 + cell * 0.62, x2 + cell * 0.36, y2 + cell * 0.36);
    this.dyn(ctx, '封', x2, y2, Math.round(cell * 0.5), '#8a2a20', 'center');
    return;
  }
  if (k === 'suoge') {
    // 2026-12-28 WD-180：锁格命中冲击——蓝灰方环扩散 + 四角土屑（格子随后快速变成荒地样的不可用格，不再常驻画铁链/锁）
    var sr = 1 + q * 0.45;
    ctx.strokeStyle = 'rgba(120,152,184,' + (alpha * (1 - q * 0.7)) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.055 * (1 - q * 0.5));
    rr(ctx, x2 - cell * 0.38 * sr, y2 - cell * 0.38 * sr, cell * 0.76 * sr, cell * 0.76 * sr, cell * 0.1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(224,232,240,' + (alpha * 0.55 * (1 - q)) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.03);
    rr(ctx, x2 - cell * 0.30 * sr, y2 - cell * 0.30 * sr, cell * 0.60 * sr, cell * 0.60 * sr, cell * 0.08);
    ctx.stroke();
    for (i = 0; i < 4; i++) {
      a = i * TWO_PI / 4 + 0.6;
      ctx.fillStyle = 'rgba(150,124,96,' + (alpha * 0.8 * (1 - q)) + ')';
      circle(ctx, x2 + Math.cos(a) * cell * (0.34 + q * 0.22), y2 + Math.sin(a) * cell * (0.34 + q * 0.22), Math.max(1.2, cell * 0.05 * (1 - q * 0.5)));
      ctx.fill();
    }
    return;
  }
  if (k === 'fuhuo') {
    // 招魂：褐色土浪拱起 + 符纸自土中升起（出来的亡魂是「尸」字，更快更厚）
    ctx.strokeStyle = 'rgba(150,110,70,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.05);
    for (i = 0; i < 3; i++) {
      a = i * TWO_PI / 3 + q * 1.5;
      ctx.beginPath();
      ctx.arc(x2, y2 + cell * 0.15, cell * (0.22 + q * 0.42), Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(244,220,140,' + (alpha * 0.95) + ')';
    rr(ctx, x2 - cell * 0.09, y2 - cell * (0.32 + q * 0.45), cell * 0.18, cell * 0.40, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,40,32,' + (alpha * 0.85) + ')';
    ctx.lineWidth = Math.max(1, cell * 0.025);
    seg(ctx, x2 - cell * 0.04, y2 - cell * (0.22 + q * 0.45), x2 + cell * 0.04, y2 - cell * (0.22 + q * 0.45));
    seg(ctx, x2, y2 - cell * (0.28 + q * 0.45), x2, y2 - cell * (0.08 + q * 0.45));
    // WD-175：绿色魂气里升起「尸」字虚影（血厚、移速快的亡魂随后真的在原阵亡处出现并继续沿路径走）
    if (f.corpseCh) {
      ctx.strokeStyle = 'rgba(120,170,130,' + (alpha * 0.55) + ')';
      ctx.lineWidth = Math.max(1.4, cell * 0.04);
      ctx.beginPath(); ctx.ellipse(x2, y2 + cell * 0.12, cell * (0.30 + q * 0.34), cell * (0.14 + q * 0.16), 0, 0, TWO_PI); ctx.stroke();
      this.line(ctx, f.corpseCh, x2, y2 - cell * (0.15 + q * 0.50), Math.round(cell * (0.56 + q * 0.12)),
        'rgba(108,148,116,' + (alpha * 0.90) + ')', 'center', 'rgba(176,214,170,0.55)', 'brush', 0.10);
    }
    return;
  }
  if (k === 'huangtian') {
    // 黄天：金色双环扩散 + 四张旋转黄符
    r = cell * (0.5 + q * 1.5);
    ctx.strokeStyle = 'rgba(240,204,80,' + (alpha * 0.85) + ')';
    ctx.lineWidth = Math.max(2.2, cell * 0.06);
    circle(ctx, x2, y2, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(200,150,40,' + (alpha * 0.6) + ')';
    ctx.lineWidth = Math.max(1.6, cell * 0.04);
    circle(ctx, x2, y2, r * 0.65); ctx.stroke();
    for (i = 0; i < 4; i++) {
      a = i * TWO_PI / 4 + q * 3.2;
      ctx.save();
      ctx.translate(x2 + Math.cos(a) * cell * 0.9, y2 + Math.sin(a) * cell * 0.72);
      ctx.rotate(a + q * 4);
      ctx.fillStyle = 'rgba(250,220,110,' + (alpha * 0.95) + ')';
      rr(ctx, -cell * 0.08, -cell * 0.13, cell * 0.16, cell * 0.26, 1);
      ctx.fill();
      ctx.restore();
    }
    return;
  }
  if (k === 'jiangyu') {
    // 降雨：灰蓝云团 + 斜落雨滴
    ctx.fillStyle = 'rgba(80,96,116,' + (alpha * 0.55) + ')';
    for (i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(x2 + (i - 2) * cell * 0.34, y2 - cell * 0.32 + (i % 2) * cell * 0.09, cell * 0.28, cell * 0.18, 0, 0, TWO_PI);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(180,216,244,' + (alpha * 0.8) + ')';
    ctx.lineWidth = Math.max(1.3, cell * 0.03);
    ctx.lineCap = 'round';
    for (i = 0; i < 12; i++) {
      px = x2 + (((i * 0.37 + 0.05) % 1) - 0.5) * cell * 2.2;
      py = y2 - cell * 0.1 + ((i * 0.53 + q * 1.3) % 1) * cell * 1.25;
      seg(ctx, px, py, px - cell * 0.10, py + cell * 0.28);
    }
    return;
  }
  if (k === 'yaji') {
    // 2026-12-28 WD-175 降级变形：红紫法阵旋转，旧兵种字淡出、新兵种字弹出，红色下压箭头表示降 1 级
    r = cell * (0.34 + q * 0.86);
    ctx.strokeStyle = 'rgba(176,58,140,' + (alpha * 0.78) + ')';
    ctx.lineWidth = Math.max(1.8, cell * 0.045);
    ctx.beginPath(); ctx.ellipse(x2, y2, r, r * 0.72, q * 1.4, 0, TWO_PI); ctx.stroke();
    ctx.strokeStyle = 'rgba(198,52,40,' + (alpha * 0.75) + ')';
    ctx.beginPath(); ctx.ellipse(x2, y2, r * 0.68, r * 0.48, -q * 1.8, 0, TWO_PI); ctx.stroke();
    if (f.fromCh) {
      this.line(ctx, f.fromCh, x2 - q * cell * 0.30, y2 - q * cell * 0.26, Math.round(cell * (0.58 - q * 0.10)),
        'rgba(90,62,80,' + (alpha * (1 - q) * 0.85) + ')', 'center', null, 'brush');
    }
    if (f.toCh) {
      var ts = Math.round(cell * (0.46 + q * 0.26));
      this.line(ctx, f.toCh, x2 + q * cell * 0.06, y2 - q * cell * 0.05, ts,
        'rgba(138,38,92,' + Math.min(1, alpha * (0.35 + q)) + ')', 'center', 'rgba(240,150,190,0.65)', 'brush', 0.10);
    }
    fh = cell * (0.42 + q * 0.30);
    ctx.strokeStyle = 'rgba(198,52,40,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(2.2, cell * 0.060);
    ctx.lineCap = 'round';
    seg(ctx, x2, y2 - cell * 0.50 - fh * 0.4, x2, y2 - cell * 0.16);
    ctx.fillStyle = 'rgba(198,52,40,' + (alpha * 0.95) + ')';
    ctx.beginPath();
    ctx.moveTo(x2 - cell * 0.18, y2 - cell * 0.24);
    ctx.lineTo(x2 + cell * 0.18, y2 - cell * 0.24);
    ctx.lineTo(x2, y2 - cell * 0.03);
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (k === 'duanliang') {
    // 断粮：粮袋 + 红叉 + 四散谷粒
    ctx.fillStyle = 'rgba(244,232,204,' + (alpha * 0.95) + ')';
    rr(ctx, x2 - cell * 0.34, y2 - cell * 0.32, cell * 0.68, cell * 0.64, cell * 0.12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,84,48,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(1.6, cell * 0.04);
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,112,60,' + (alpha * 0.95) + ')';
    ctx.beginPath(); ctx.arc(x2, y2 + cell * 0.04, cell * 0.20, 0, TWO_PI); ctx.fill();
    ctx.strokeStyle = 'rgba(198,46,38,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(2.6, cell * 0.065);
    ctx.lineCap = 'round';
    seg(ctx, x2 - cell * 0.30, y2 - cell * 0.28, x2 + cell * 0.30, y2 + cell * 0.28);
    seg(ctx, x2 + cell * 0.30, y2 - cell * 0.28, x2 - cell * 0.30, y2 + cell * 0.28);
    for (i = 0; i < 5; i++) {
      a = i * TWO_PI / 5 + 0.4;
      ctx.fillStyle = 'rgba(214,178,104,' + (alpha * 0.8) + ')';
      circle(ctx, x2 + Math.cos(a) * cell * (0.5 + q * 0.4), y2 + Math.sin(a) * cell * (0.4 + q * 0.35) + q * cell * 0.35, Math.max(1.2, cell * 0.04));
      ctx.fill();
    }
    return;
  }
  if (k === 'jushou') {
    // 据守：金色护盾环 + 六边龟甲纹向外展开
    r = cell * (0.45 + q * 0.85);
    ctx.strokeStyle = 'rgba(240,200,90,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(2.4, cell * 0.065);
    ctx.beginPath(); ctx.ellipse(x2, y2, r * 1.12, r * 0.88, 0, 0, TWO_PI); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,234,150,' + (alpha * 0.65) + ')';
    ctx.lineWidth = Math.max(1.2, cell * 0.03);
    for (i = 0; i < 6; i++) {
      a = i * TWO_PI / 6;
      seg(ctx, x2 + Math.cos(a) * r * 0.86, y2 + Math.sin(a) * r * 0.68,
        x2 + Math.cos(a) * r * 1.12, y2 + Math.sin(a) * r * 0.88);
    }
    return;
  }
  if (k === 'qixi') {
    // 奇袭：烟尘团 + 两面小旗竖起
    ctx.fillStyle = 'rgba(110,116,124,' + (alpha * 0.55) + ')';
    for (i = 0; i < 5; i++) {
      a = i * TWO_PI / 5 + 0.3;
      circle(ctx, x2 + Math.cos(a) * cell * (0.2 + q * 0.35), y2 + cell * 0.14 + Math.sin(a) * cell * 0.16, cell * (0.18 + 0.1 * (i % 2)) * (0.8 + q * 0.5));
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(74,54,32,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(1.8, cell * 0.04);
    seg(ctx, x2 - cell * 0.12, y2 + cell * 0.1, x2 - cell * 0.12, y2 - cell * (0.35 + q * 0.25));
    seg(ctx, x2 + cell * 0.16, y2 + cell * 0.1, x2 + cell * 0.16, y2 - cell * (0.30 + q * 0.25));
    ctx.fillStyle = 'rgba(176,48,40,' + (alpha * 0.9) + ')';
    ctx.beginPath();
    ctx.moveTo(x2 - cell * 0.12, y2 - cell * (0.32 + q * 0.25));
    ctx.lineTo(x2 + cell * 0.12, y2 - cell * (0.26 + q * 0.25));
    ctx.lineTo(x2 - cell * 0.12, y2 - cell * (0.18 + q * 0.25));
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(60,72,86,' + (alpha * 0.9) + ')';
    ctx.beginPath();
    ctx.moveTo(x2 + cell * 0.16, y2 - cell * (0.27 + q * 0.25));
    ctx.lineTo(x2 + cell * 0.38, y2 - cell * (0.21 + q * 0.25));
    ctx.lineTo(x2 + cell * 0.16, y2 - cell * (0.13 + q * 0.25));
    ctx.closePath(); ctx.fill();
    return;
  }
  if (k === 'tieji') {
    // 铁骑号令：金红号令环 + 三面小旗 + 马蹄尘团（每个召唤落点各播一次）
    r = cell * (0.42 + q * 0.95);
    ctx.strokeStyle = 'rgba(198,58,44,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(2.2, cell * 0.06);
    circle(ctx, x2, y2, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,200,90,' + (alpha * 0.75) + ')';
    ctx.lineWidth = Math.max(1.4, cell * 0.035);
    circle(ctx, x2, y2, r * 0.62); ctx.stroke();
    ctx.fillStyle = 'rgba(110,90,64,' + (alpha * 0.5) + ')';
    for (i = 0; i < 5; i++) {
      a = i * TWO_PI / 5 + 0.3;
      circle(ctx, x2 + Math.cos(a) * cell * (0.22 + q * 0.35), y2 + cell * 0.14 + Math.sin(a) * cell * 0.16,
        cell * (0.16 + 0.08 * (i % 2)) * (0.8 + q * 0.5));
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(140,42,32,' + (alpha * 0.95) + ')';
    ctx.lineWidth = Math.max(1.6, cell * 0.035);
    seg(ctx, x2 - cell * 0.14, y2 + cell * 0.08, x2 - cell * 0.14, y2 - cell * (0.38 + q * 0.2));
    seg(ctx, x2 + cell * 0.14, y2 + cell * 0.08, x2 + cell * 0.14, y2 - cell * (0.34 + q * 0.2));
    ctx.fillStyle = 'rgba(198,58,44,' + (alpha * 0.95) + ')';
    ctx.beginPath();
    ctx.moveTo(x2 - cell * 0.14, y2 - cell * (0.36 + q * 0.2));
    ctx.lineTo(x2 + cell * 0.08, y2 - cell * (0.30 + q * 0.2));
    ctx.lineTo(x2 - cell * 0.14, y2 - cell * (0.22 + q * 0.2));
    ctx.closePath(); ctx.fill();
    return;
  }
  if (k === 'huoqong') {
    // 火攻：橙红火舌环 + 火星上飘
    ctx.strokeStyle = 'rgba(232,96,36,' + (alpha * 0.9) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.055);
    ctx.beginPath(); ctx.ellipse(x2, y2 + cell * 0.15, cell * (0.32 + q * 0.38), cell * (0.22 + q * 0.24), 0, 0, TWO_PI); ctx.stroke();
    for (i = 0; i < 6; i++) {
      a = i * TWO_PI / 6 + q * 1.6;
      px = x2 + Math.cos(a) * cell * 0.34;
      fh = cell * (0.22 + 0.14 * Math.abs(Math.sin(a * 2 + q * 5)));
      ctx.fillStyle = i % 2 ? 'rgba(246,150,50,' + (alpha * 0.9) + ')' : 'rgba(214,62,32,' + (alpha * 0.85) + ')';
      ctx.beginPath();
      ctx.moveTo(px - cell * 0.09, y2 + cell * 0.22);
      ctx.quadraticCurveTo(px, y2 + cell * 0.22 - fh * 1.8, px + cell * 0.09, y2 + cell * 0.22);
      ctx.closePath(); ctx.fill();
    }
    for (i = 0; i < 4; i++) {
      ctx.fillStyle = 'rgba(255,190,90,' + (alpha * 0.8) + ')';
      circle(ctx, x2 + (i - 1.5) * cell * 0.16, y2 - cell * (q * 0.75) - (i % 2) * cell * 0.12, Math.max(1.4, cell * 0.04));
      ctx.fill();
    }
    // 两侧下压小箭头：直观提示攻速 -50%（不写数字）
    ctx.strokeStyle = 'rgba(198,52,32,' + (alpha * 0.85) + ')';
    ctx.lineWidth = Math.max(1.6, cell * 0.036);
    for (i = 0; i < 2; i++) {
      px = x2 + (i ? 1 : -1) * cell * (0.52 + q * 0.12);
      py = y2 - cell * (0.18 - (q % 0.5) * 0.20);
      seg(ctx, px - cell * 0.08, py - cell * 0.05, px, py + cell * 0.09);
      seg(ctx, px + cell * 0.08, py - cell * 0.05, px, py + cell * 0.09);
    }
    return;
  }
  // 兜底：红色扩散环
  ctx.strokeStyle = 'rgba(180,60,44,' + (alpha * 0.85) + ')';
  ctx.lineWidth = Math.max(2, cell * 0.05);
  circle(ctx, x2, y2, cell * (0.4 + q * 0.8)); ctx.stroke();
};

Draw.prototype.toastAndBanner = function (ctx, L, game) {
  if (game.toastMsg && game.time < game.toastAt) {
    // 长提示自动折行（最多 3 行），避免签到/补给长 toast 超出左右屏幕边界
    var tLines = wrapCjk(ctx, game.toastMsg, W - 150, 21);
    if (tLines.length > 3) { tLines = tLines.slice(0, 3); tLines[2] = tLines[2].slice(0, Math.max(1, tLines[2].length - 1)) + '…'; }
    var maxW = 0, ti;
    ctx.font = 'bold 21px "KaiTi","STKaiti","SimSun",serif';
    for (ti = 0; ti < tLines.length; ti++) { var mw0 = ctx.measureText(tLines[ti]).width; if (mw0 > maxW) maxW = mw0; }
    var tw = Math.min(W - 56, Math.max(200, maxW + 44)), th = tLines.length * 28 + 24;
    var tcy = (L.board && L.board.y !== undefined) ? L.board.y + L.board.h * 0.42 : L.H * 0.4;
    rr(ctx, W / 2 - tw / 2, tcy, tw, th, 16);
    ctx.fillStyle = 'rgba(40,34,28,0.86)';
    ctx.fill();
    for (ti = 0; ti < tLines.length; ti++) this.line(ctx, tLines[ti], W / 2, tcy + 26 + ti * 28, 21, '#f6ead2');
  }
  if (game.banner && game.time < game.bannerAt) {
    // 2026-12-23 用户反馈：波次提示（如“第 4 波”）要出现在棋盘正中，不再偏上
    var bcx = W / 2, bcy = L.board.y + L.board.h * 0.5;
    var isWave = /^第\s*\d+\s*波/.test(String(game.banner));
    if (!isWave) {
      this.brushTitle(ctx, game.banner, bcx, bcy, 52, '#f0d48a');
    } else {
      // 2026-12-28 用户反馈「第几波不太明显、没什么特效」：波次横幅加墨带底、金/朱扩散环、
      // 飞散星火与入场缩放脉冲；标题仍用 brushTitle 且中心点保持棋盘正中（兼容 2026-12-23 裁决）。
      var dur = game.bannerDur || 1800, left = Math.max(0, game.bannerAt - game.time);
      var bp = 1 - Math.max(0, Math.min(1, left / dur)), tm = game.time || 0;
      var inT = Math.min(1, bp / 0.22), outT = Math.min(1, (1 - bp) / 0.2), vis = Math.max(0, Math.min(inT, outT));
      var pop = 0.76 + 0.24 * (1 - Math.pow(1 - inT, 3)) + 0.025 * Math.sin(tm / 55);
      var isBossWave = /敌将|来袭/.test(String(game.banner));
      // 2026-12-29 WD-181：守关将波次用分行大卡片（第X波 / 守关将·名 / 技能「名」 / 技能效果描述），
      // 不再把第几波和武将塞进同一行；卡片中心仍在棋盘正中，沿用同样的入场缩放/扩散环/星火样式。
      var wb = game.waveBoss && game.time < game.waveBoss.until ? game.waveBoss : null;
      if (wb) {
        this.bossWaveBanner(ctx, L, game, wb, bcx, bcy, bp, tm, vis, pop);
      } else {
        // 2026-12-28 WD-177：普通波/无主将数据时保持一行“第 X 波”；长标签自动缩字号不超屏。
        var rawLabel = String(game.banner), labelLen = rawLabel.replace(/\s/g, '').length;
        var bFs = Math.min(52, Math.floor((W - 190) / Math.max(4, labelLen)));
        if (bFs < 30) bFs = 30;
        var bw = Math.min(W - 24, Math.max(180, Math.round(labelLen * bFs + 84)));
        var bh = 78, k, ang, rad;
        ctx.save();
        ctx.globalAlpha = vis;
        // 两圈由内向外扩散的朱/金环
        for (k = 0; k < 2; k++) {
          var rx = 66 + bp * 150 + k * 34;
          ctx.strokeStyle = k ? 'rgba(244,206,120,' + (0.45 * (1 - bp)) + ')' : 'rgba(182,58,44,' + (0.38 * (1 - bp)) + ')';
          ctx.lineWidth = 3 - k;
          ctx.beginPath(); ctx.ellipse(bcx, bcy, rx * 1.55, rx * 0.56, 0, 0, TWO_PI); ctx.stroke();
        }
        // 墨带底 + 金边；守关将波用更红的底
        rr(ctx, bcx - bw / 2, bcy - bh / 2, bw, bh, bh * 0.42);
        // 2026-12-29 WD-182：横幅墨带底也减淡透明度，让地图隐约可见（文字保持不透明）
        ctx.fillStyle = isBossWave ? 'rgba(84,22,18,0.50)' : 'rgba(42,27,20,0.46)';
        ctx.fill();
        ctx.strokeStyle = isBossWave ? 'rgba(255,216,124,0.9)' : 'rgba(238,204,138,0.78)';
        ctx.lineWidth = 2.2; ctx.stroke();
        rr(ctx, bcx - bw / 2 + 6, bcy - bh / 2 + 6, bw - 12, bh - 12, (bh - 12) * 0.42);
        ctx.strokeStyle = 'rgba(255,238,190,0.26)'; ctx.lineWidth = 1; ctx.stroke();
        // 左右横向金线（随展开进度扫出）
        var lw = (bw / 2 - 14) * Math.min(1, 0.35 + bp);
        ctx.strokeStyle = 'rgba(248,214,132,' + (0.7 * vis) + ')'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(bcx - bw / 2 + 12, bcy); ctx.lineTo(bcx - bw / 2 + 12 - lw, bcy); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(bcx + bw / 2 - 12, bcy); ctx.lineTo(bcx + bw / 2 - 12 + lw, bcy); ctx.stroke();
        // 12 颗飞散星火（固定角度，不用随机）
        for (k = 0; k < 12; k++) {
          ang = k * 0.5236 + 0.3; rad = 40 + bp * (106 + (k % 3) * 38);
          var px = bcx + Math.cos(ang) * rad * 1.65, py = bcy + Math.sin(ang) * rad * 0.55;
          ctx.fillStyle = k % 3 === 0 ? 'rgba(198,62,46,' + (0.55 * (1 - bp)) + ')' : 'rgba(248,212,124,' + (0.72 * (1 - bp)) + ')';
          ctx.beginPath(); ctx.arc(px, py, 2.2 + (k % 3) * 0.9, 0, TWO_PI); ctx.fill();
        }
        ctx.restore();
        // 入场缩放脉冲包住原 brushTitle；中心点仍严格传棋盘正中
        ctx.save();
        ctx.translate(bcx, bcy); ctx.scale(pop, pop); ctx.translate(-bcx, -bcy);
        this.brushTitle(ctx, game.banner, bcx, bcy, bFs, isBossWave ? '#ffd783' : '#ffe9ae');
        ctx.restore();
      }
    }
  }
  // 2026-12-28 WD-176：守关将登场提示（谁/什么技能/有什么效果），3 秒自动关闭
  if (game.bossHint && game.time < game.bossHint.until) this.bossHintCard(ctx, L, game);
};

// 2026-12-29 WD-181（用户反馈）：守关将波次横幅——分行大卡片，不再把「第几波」和「武将」挤在同一行。
// 行序（自上而下，居中）：第 X 波（大字）→ 分隔金线 → 守关将 · 名字 → 技能「名」→ 技能效果描述（自动换行）。
// 中心仍在棋盘正中；沿用波次横幅的朱/金扩散环、星火与入场缩放脉冲；只读 game.waveBoss，不改规则。
Draw.prototype.bossWaveBanner = function (ctx, L, game, wb, bcx, bcy, bp, tm, vis, pop) {
  var bw = Math.min(W - 48, 640), padX = 34, maxW = bw - padX * 2, size = 20, lineH = 29;
  var txt = String(wb.hint || ''), lines = [], cur = '', ch, i, k, ang, rad, bh, y0, yTitle, yDiv, yBoss, ySkill, yDesc, hasSkill = !!wb.skillName;
  ctx.save();
  ctx.font = 'bold ' + size + 'px "KaiTi","STKaiti","SimSun",serif';
  for (i = 0; i < txt.length; i++) {
    ch = txt.charAt(i);
    if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) lines.push(cur);
  ctx.restore();
  var baseDesc = hasSkill ? 208 : 174;
  bh = baseDesc + Math.max(0, lines.length - 1) * lineH + 30;
  y0 = bcy - bh / 2;
  yTitle = y0 + 50;
  yDiv = y0 + 86;
  yBoss = y0 + 126;
  ySkill = y0 + 168;
  yDesc = y0 + baseDesc;
  ctx.save();
  ctx.globalAlpha = vis;
  // 两圈朱/金扩散环（包住整张卡片）
  for (k = 0; k < 2; k++) {
    var rx = 170 + bp * 190 + k * 36;
    ctx.strokeStyle = k ? 'rgba(244,206,120,' + (0.42 * (1 - bp)) + ')' : 'rgba(182,58,44,' + (0.36 * (1 - bp)) + ')';
    ctx.lineWidth = 3 - k;
    ctx.beginPath(); ctx.ellipse(bcx, bcy, rx * 1.35, rx * 0.72, 0, 0, TWO_PI); ctx.stroke();
  }
  // 飞散星火（固定角度，确定性）
  for (k = 0; k < 14; k++) {
    ang = k * 0.4488 + 0.25; rad = 80 + bp * (170 + (k % 3) * 44);
    var px = bcx + Math.cos(ang) * rad * 1.35, py = bcy + Math.sin(ang) * rad * 0.76;
    ctx.fillStyle = k % 3 === 0 ? 'rgba(198,62,46,' + (0.55 * (1 - bp)) + ')' : 'rgba(248,212,124,' + (0.72 * (1 - bp)) + ')';
    ctx.beginPath(); ctx.arc(px, py, 2.2 + (k % 3) * 0.9, 0, TWO_PI); ctx.fill();
  }
  // 入场缩放脉冲
  ctx.translate(bcx, bcy); ctx.scale(pop, pop); ctx.translate(-bcx, -bcy);
  // 2026-12-29 WD-182（用户要求）：卡片背景半透明（能依稀看到地图），文字与边框保持不透明清晰可读
  ctx.fillStyle = 'rgba(16,8,6,0.16)';
  rr(ctx, bcx - bw / 2 + 5, y0 + 7, bw, bh, 26); ctx.fill();
  ctx.fillStyle = 'rgba(64,18,14,0.42)';
  rr(ctx, bcx - bw / 2, y0, bw, bh, 26); ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,122,0.92)';
  ctx.lineWidth = 2.4; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,238,190,0.22)'; ctx.lineWidth = 1;
  rr(ctx, bcx - bw / 2 + 8, y0 + 8, bw - 16, bh - 16, 19); ctx.stroke();
  // 顶部/底部角饰短金线
  ctx.strokeStyle = 'rgba(248,214,132,0.55)'; ctx.lineWidth = 2;
  seg(ctx, bcx - 44, y0 + 14, bcx + 44, y0 + 14);
  seg(ctx, bcx - 44, y0 + bh - 14, bcx + 44, y0 + bh - 14);
  // 第一行：第 X 波（大字，单独一行）
  this.brushTitle(ctx, '第 ' + wb.wave + ' 波', bcx, yTitle, 44, '#ffd783');
  // 分隔金线 + 中央小菱形
  ctx.strokeStyle = 'rgba(248,214,132,0.62)'; ctx.lineWidth = 1.6;
  seg(ctx, bcx - 150, yDiv, bcx - 16, yDiv);
  seg(ctx, bcx + 16, yDiv, bcx + 150, yDiv);
  ctx.fillStyle = 'rgba(248,214,132,0.85)';
  ctx.beginPath(); ctx.moveTo(bcx, yDiv - 5); ctx.lineTo(bcx + 6, yDiv); ctx.lineTo(bcx, yDiv + 5); ctx.lineTo(bcx - 6, yDiv); ctx.closePath(); ctx.fill();
  // 第二行：守关将 · 名字（与第几波分开，不挤同一行）
  this.line(ctx, '守关将 · ' + wb.name, bcx, yBoss, 30, '#f6e2b0', 'center', 'rgba(40,12,8,0.75)', 'brush', 0.08);
  // 第三行：技能「名」
  if (hasSkill) this.line(ctx, '技能「' + wb.skillName + '」', bcx, ySkill, 23, '#ffb45c', 'center');
  // 第四行起：技能描述（自动换行）
  for (i = 0; i < lines.length; i++) this.line(ctx, lines[i], bcx, yDesc + i * lineH, size, '#f6ead2', 'center');
  ctx.restore();
};

// 2026-12-28 WD-176：守关将登场提示卡。只在有守关将的波次（每 5 波）守关将登场那一刻弹出；
//   标题写「第 X 波 · 敌将「名」」，下一行写技能名，正文自动换行写效果说明；
//   显示 3 秒（config enemies.BOSS_CAST.hintMs），最后 0.28 秒淡出；波次横幅同时在时自动下移不打架。
Draw.prototype.bossHintCard = function (ctx, L, game) {
  var h = game.bossHint;
  if (!h) return;
  var tm = game.time || 0, dur = Math.max(1, h.until - h.at), elapsed = tm - h.at, left = h.until - tm;
  if (left <= 0) return;
  var inT = Math.max(0, Math.min(1, elapsed / 220)), outT = Math.max(0, Math.min(1, left / 280));
  var alpha = Math.min(inT, outT);
  var bw = W - 88, maxW = bw - 64, size = 21, lineH = 27, lines = [], cur = '', txt = String(h.text || ''), i, ch;
  ctx.font = 'bold ' + size + 'px "KaiTi","STKaiti","SimSun",serif';
  for (i = 0; i < txt.length; i++) {
    ch = txt.charAt(i);
    if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; }
    else cur += ch;
  }
  if (cur) lines.push(cur);
  if (!lines.length) lines = [''];
  var bh = 118 + lines.length * lineH + 14;
  var bannerOn = game.banner && tm < game.bannerAt;
  var cy = L.board.y + L.board.h * (bannerOn ? 0.70 : 0.36);
  var x0 = (W - bw) / 2, y0 = cy - bh / 2;
  var minY = L.board.y + 10, maxY = L.board.y + L.board.h - bh - 10;
  if (y0 < minY) y0 = minY;
  if (y0 > maxY) y0 = maxY;
  y0 += (1 - inT) * 10 - (1 - outT) * 8;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  // 2026-12-29 WD-182：提示卡背景改为半透明（能依稀看到地图），文字/边框保持不透明
  ctx.fillStyle = 'rgba(16,8,6,0.16)';
  rr(ctx, x0 + 4, y0 + 6, bw, bh, 18); ctx.fill();
  ctx.fillStyle = 'rgba(44,20,15,0.44)';
  rr(ctx, x0, y0, bw, bh, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(248,206,120,0.92)';
  ctx.lineWidth = 2.4; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,238,190,0.20)';
  ctx.lineWidth = 1;
  rr(ctx, x0 + 7, y0 + 7, bw - 14, bh - 14, 12); ctx.stroke();
  // 左侧朱红竖条
  ctx.fillStyle = 'rgba(190,58,44,0.95)';
  rr(ctx, x0 + 14, y0 + 18, 6, bh - 36, 3); ctx.fill();
  // 标题：第 X 波 · 敌将「名字」
  var title = (h.wave ? '第 ' + h.wave + ' 波 · ' : '') + '敌将「' + h.name + '」';
  this.line(ctx, title, W / 2, y0 + 34, 26, '#ffd783', 'center', 'rgba(60,22,14,0.85)', 'brush', 0.12);
  // 技能名
  this.line(ctx, '技能：' + (h.skillName || h.skill || '未知'), W / 2, y0 + 68, 22, '#f0b060', 'center');
  // 效果说明（自动换行）
  for (i = 0; i < lines.length; i++) {
    this.line(ctx, lines[i], W / 2, y0 + 100 + i * lineH, size, '#f6ead2', 'center');
  }
  ctx.restore();
};

// 覆盖层
Draw.prototype.dim = function (ctx, L) {
  ctx.fillStyle = 'rgba(30,26,22,0.55)';
  ctx.fillRect(0, 0, W, L.H);
};
// 2026-12-21 用户第 12 条：点兵种/武显示基础说明（攻击力、射程、装备、技能、等级）。
// 非阻塞浮卡：只读 unitStats，不 dim、不注册按钮，底部营帐/征兵照常可点，不破坏原流程。
Draw.prototype.unitInfoPanel = function (ctx, L, game) {
  var pick = game.unitInfoPick, B = game.battle && game.battle.boards[0];
  var u = pick && B ? (pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx]) : null;
  if (!u) return;
  var st = (u.kind === 'hero' || u.kind === 'troop') ? battleMod.unitStats(game.battle.cfg, u, B.mods, B.talents) : null;
  var name, lines = [], i;
  var heroDef = u.kind === 'hero' ? cfg.units.HEROES[u.hero] : null;
  var heroMax = heroDef ? (cfg.units.heroMaxLevel[heroDef.quality] || 1) : 0;
  var expNeed = 0, expCur = 0, expMaxed = false, htier = null;
  if (heroDef) {
    htier = heroTier(heroDef.quality);
    if (u.level >= heroMax) expMaxed = true;
    // 2026-12-27：经验按原版以 0.1 为最小单位存整数（击杀 +10、助攻 +1），升级需求 = heroExpStep × 10 × 等级
    else { expNeed = cfg.units.heroExpStep * 10 * u.level; expCur = Math.max(0, Math.min(expNeed, u.exp || 0)); }
  }
  if (u.kind === 'hero') name = heroDef.name;
  else if (u.kind === 'troop') name = cfg.units.TROOPS[u.type].name;
  else if (u.kind === 'char') name = u.ch + '（名字字）';
  else if (u.kind === 'shovel') name = '铲子';
  else name = '农';
  if (st) {
    // 2026-12-27 用户四条：等级 / 攻击力 / 攻速 同一行（同原版详情面板：攻击力两位小数、攻速 = 每秒攻击次数）；
    // 射程靠拖动时的圆圈看，说明卡里不再写；也不再写「攻击间隔」
    lines.push((heroDef ? '等级 ' + u.level + '/' + heroMax : '等级 ' + u.level) + '　攻击力 ' + st.dmg.toFixed(2) + '　攻速 ' + atkSpeedText(st.cd));
    // 2026-12-26 v3：武将先写主动技能（卡上的液面就是它的进度），再写武器效果；
    // 2026-12-27：主动技能写出当前造成多少伤害（skillDescFor）；武器效果只写简短说明（weapon.short），不带原版原文等括号
    if (st.skill && heroDef) lines.push('主动技能「' + (cfg.units.HERO_SKILL_NAMES[u.hero] || '') + '」：每 ' + st.skill.every + ' 次普攻释放。' + battleMod.skillDescFor(cfg, u.hero, st.dmg, st.cd));
    else if (st.skill) lines.push('技能：每攻击 ' + st.skill.every + ' 次触发一次');
    if (st.weapon) {
      lines.push('装备：' + st.weapon.name + '（' + metaCfg.QUALITIES[st.quality].name + '）');
      // 2026-12-27：按当前武将取武器效果（张郃/关平拿默认武器、换装到别人的专属武器时不会出现“李典专属”等字样）
      lines.push('武器效果：' + cfg.units.weaponEffectText(st.weapon, u.kind === 'hero' ? u.hero : null));
    } else if (!st.skill) lines.push('技能：无（普通攻击）');
    // 2026-12-27 参考原版详情面板：经验值按 0.1 显示 (x.x/所需)，击杀 +1、助攻 +0.1
    if (heroDef) {
      if (expMaxed) lines.push('经验值：已满级（Lv.' + heroMax + '）');
      else { lines.push('经验值：(' + (expCur / 10).toFixed(1) + '/' + (expNeed / 10) + ')'); lines.push('击杀 +1　助攻 +0.1'); }
    }
  } else if (u.kind === 'char') {
    var partners = hints.partnersOf(u.ch, game.admin);
    lines.push('名字字：和搭档挨在一起可合成武将');
    lines.push('可拼：' + (partners.length ? partners.join('、') : '暂无'));
  } else if (u.kind === 'shovel') {
    lines.push('拖到荒地上挖开，变成可放兵的白格');
  } else {
    lines.push('农民：每 ' + Math.round(cfg.eco.farmerTicks * cfg.eco.tickMs / 1000) + ' 秒产 1 个馒头');
  }
  // 2026-12-28 WD-179：点击单位可查看身上的全部状态（名称 + 剩余秒数 + 效果），与字牌上的状态徽标对应
  var sts = this.unitStatusList(u, B), si;
  for (si = 0; si < sts.length; si++) lines.push('状态「' + sts[si].name + '」：' + sts[si].desc);
  // 卡片贴在棋盘顶部下方、左右居中，避开顶栏和底部操作区。
  // 面板宽度只按"短行"算（长行按面板宽度折行，不再把面板撑出屏幕）
  var lh = 34, pad = 18, barPad = heroDef ? 30 : 0, fs = 24;
  var maxW = 0, rows = [], j, text, headLen;
  for (i = 0; i < lines.length; i++) if (lines[i].length <= 24) maxW = Math.max(maxW, lines[i].length * 25);
  var w = Math.min(L.W - 40, Math.max(360, maxW + pad * 2)), h;
  var x = (L.W - w) / 2, y = L.board.y + L.board.h * 0.06;
  var perRow = Math.max(8, Math.floor((w - pad * 2) / fs));
  for (i = 0; i < lines.length; i++) {
    text = lines[i];
    if (text.length <= perRow) { rows.push(text); continue; }
    // 折行：第一行顶头，续行前面留两个字的位置，续行遇到标顿号/分号时优先在它后面断开
    headLen = text.indexOf('：') + 1;
    var rest = text, first = true;
    while (rest.length > perRow) {
      var cutAt = first ? perRow : perRow - 2, k2, brk = -1;
      for (k2 = headLen; k2 < cutAt; k2++) if ('；。'.indexOf(rest.charAt(k2)) >= 0) brk = k2 + 1;
      if (brk > headLen) cutAt = brk;
      rows.push((first ? '' : '　　') + rest.slice(0, cutAt));
      rest = rest.slice(cutAt);
      first = false;
      headLen = 0;
    }
    rows.push((first ? '' : '　　') + rest);
  }
  h = 76 + rows.length * lh + barPad;
  ctx.save();
  ctx.globalAlpha = 0.96;
  rr(ctx, x, y, w, h, 14);
  ctx.fillStyle = 'rgba(43,36,28,0.94)';
  ctx.fill();
  ctx.strokeStyle = '#d9a63c';
  ctx.lineWidth = 3;
  ctx.stroke();
  this.dyn(ctx, '【' + name + '】', x + pad, y + 40, 30, '#ffd97a', 'left');
  for (i = 0; i < rows.length; i++) this.line(ctx, rows[i], x + pad, y + 80 + i * lh, fs, '#f4e8d0', 'left');
  if (heroDef) {
    // 等级进度条：深色底槽 + 品阶色填充，满级则整条点亮
    var bx = x + pad, bw = w - pad * 2, bh = 14;
    var by = y + 80 + rows.length * lh - 12;
    var ratio = expMaxed ? 1 : (expNeed > 0 ? expCur / expNeed : 0);
    rr(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = 'rgba(20,16,12,0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(217,166,60,0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (ratio > 0) {
      rr(ctx, bx + 2, by + 2, Math.max(bh - 4, (bw - 4) * ratio), bh - 4, (bh - 4) / 2);
      ctx.fillStyle = htier ? htier.glow : GOLD;
      ctx.fill();
    }
  }
  ctx.restore();
};

Draw.prototype.pausePanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 110, y: L.H * 0.24, w: 530, h: 500 };
  this.overlayPanel = r;
  this.woodPanel(ctx, r, '暂停');
  var bw = 380, bh = 70, x = W / 2 - bw / 2, y = r.y + 70;
  this.btn(ctx, { x: x, y: y, w: bw, h: bh }, '继续游戏', 'wood', buttons, 'resume');
  this.btn(ctx, { x: x, y: y + 92, w: bw, h: bh }, '玩法说明', 'plain', buttons, 'help');
  this.btn(ctx, { x: x, y: y + 184, w: bw, h: bh }, '重新开始', 'plain', buttons, 'restart');
  this.btn(ctx, { x: x, y: y + 276, w: bw, h: bh }, '回到主页', 'plain', buttons, 'home');
  if (game.toastMsg && game.time < game.toastAt) this.line(ctx, game.toastMsg, W / 2, r.y + r.h - 34, 20, INK2);
};
// 2026-12-29 v0.6.70 WD-192：技能品质配色（与首页漆器/金箔/朱砂令牌同一套暖色，避免高饱和塑料感）。
function skillPalette(rarity) {
  if (rarity === '传说') return { main: '#b9741d', deep: '#6f3f07', light: '#f7e3b0', hi: '#dfa343' };
  if (rarity === '史诗') return { main: '#7a55b8', deep: '#472c76', light: '#e7daf6', hi: '#a583da' };
  if (rarity === '卓越') return { main: '#2f82b3', deep: '#1b5374', light: '#d6ebf6', hi: '#63b0d9' };
  return { main: '#448f52', deep: '#27582e', light: '#d8eedb', hi: '#6db67a' };
}
// 2026-12-29 v0.6.70 WD-192 中文换行：把 50%、+10%、Lv.1 这类连续数字/英文当一个整体，不在数字中间断行；
// 行首避开收尾标点，行尾也不留“（《「”这类开头标点，避免出现“5 / 0%”或括号孤在行尾的难看断法。
function wrapCjk(ctx, text, maxW, size) {
  var str = String(text || ''), tokens = [], i = 0, c, tok, lines = [], cur = '';
  while (i < str.length) {
    c = str.charAt(i);
    if (/[0-9A-Za-z%+\-.\/]/.test(c)) {
      tok = c;
      i++;
      while (i < str.length && /[0-9A-Za-z%+\-.\/]/.test(str.charAt(i))) { tok += str.charAt(i); i++; }
      tokens.push(tok);
    } else {
      tokens.push(c);
      i++;
    }
  }
  ctx.font = 'bold ' + Math.round(size) + 'px "KaiTi","STKaiti","SimSun",serif';
  var noStart = '，。；：、！？）」』】）', noEnd = '（《「『【（';
  for (i = 0; i < tokens.length; i++) {
    tok = tokens[i];
    if (cur && ctx.measureText(cur + tok).width > maxW) {
      if (noStart.indexOf(tok) >= 0) { cur += tok; lines.push(cur); cur = ''; continue; }
      var lastCh = cur.charAt(cur.length - 1);
      if (cur.length > 1 && noEnd.indexOf(lastCh) >= 0) {
        lines.push(cur.slice(0, -1));
        cur = lastCh + tok;
      } else {
        lines.push(cur);
        cur = tok === ' ' ? '' : tok;
      }
    } else {
      cur += tok;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}
// ---------- 战后神秘商人 / 技能页共用补给面板（2026-12-29 WD-193，D4 B + D5 裁决落地） ----------
// 铁律：商店候选仓（skillShopOffer）与抽中结果仓（skillDrawResult）分仓独立，界面只按 tab 读取，绝不互洗；
// 购买走 skillBuy:（显式 shop），抽中确认走 skillDrawConfirm（显式 draw.pick），
// 「取消购买 / 退出」保留机会；「取消不替换」（skillSkipOffer）才消耗本次机会。
function supplyLines(ctx, text, maxW, size, maxLines) {
  var ls = wrapCjk(ctx, text || '', maxW, size);
  if (ls.length > maxLines) {
    ls = ls.slice(0, maxLines);
    var last = ls[maxLines - 1];
    ls[maxLines - 1] = last.slice(0, Math.max(1, last.length - 1)) + '…';
  }
  return ls;
}

// 自适应商店小卡（cardH 40~150 均不溢字、不压按钮），全部固定 Lv.1，无升级文案
Draw.prototype.supplyShopCard = function (ctx, r, id, info, game, buttons, idx, offer) {
  var S = cfg.skills, type = S.typeOf(id), rarity = (info && info.rarity) || '卓越';
  var q = skillPalette(rarity);
  var price = offer && offer.prices && offer.prices[idx] !== undefined ? offer.prices[idx] : S.priceOf(id);
  var adFree = !!(offer && offer.mode === 'shop' && offer.adFree === idx);
  var h = r.h;
  rr(ctx, r.x + 1, r.y + 3, r.w, h, 10);
  ctx.fillStyle = 'rgba(72,48,24,0.13)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, h, 10);
  var bg = ctx.createLinearGradient(0, r.y, 0, r.y + h);
  bg.addColorStop(0, '#fffbf0'); bg.addColorStop(1, '#f3e7cd');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = q.main;
  ctx.stroke();
  rr(ctx, r.x + 4, r.y + 6, 5, h - 12, 2.5);
  ctx.fillStyle = q.main;
  ctx.fill();
  var showSub = h >= 74, showEmblem = h >= 88;
  var tx = r.x + 16, nameFs = h >= 100 ? 22 : h >= 74 ? 20 : 17;
  if (showEmblem) {
    var cr = Math.min(22, h * 0.17), cx = r.x + 42, cy = r.y + h / 2;
    circle(ctx, cx, cy, cr);
    var cg = ctx.createLinearGradient(0, cy - cr, 0, cy + cr);
    cg.addColorStop(0, q.hi); cg.addColorStop(1, q.main);
    ctx.fillStyle = cg; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#fff5de'; ctx.stroke();
    this.line(ctx, info.name.slice(0, 1), cx, cy + 1, Math.round(cr * 0.95), '#fffaf0', 'center', q.deep);
    tx = r.x + 72;
  }
  // 右侧按钮区预算
  var bw = adFree ? (h >= 96 ? 136 : 124) : 136, bx = r.x + r.w - bw - 10;
  var rightLimit = bx - 12, maxTextW = Math.max(60, rightLimit - tx);
  var titleY = showSub ? r.y + Math.round(h * 0.25) : r.y + h / 2;
  this.line(ctx, info.name, tx, titleY, nameFs, '#2b2118', 'left');
  var nameW = Math.min(maxTextW, info.name.length * nameFs + 8);
  var chipX = tx + nameW + 6, chipW = 40, chipH = 20;
  if (chipX + chipW + 36 < rightLimit) {
    rr(ctx, chipX, titleY - chipH / 2, chipW, chipH, 10);
    ctx.fillStyle = type === 'active' ? '#f3d9cf' : '#d8e9e1';
    ctx.fill();
    this.line(ctx, type === 'active' ? '主动' : '被动', chipX + chipW / 2, titleY + 0.5, 12, type === 'active' ? '#8a2f1e' : '#224f47', 'center');
    this.line(ctx, 'Lv.1', chipX + chipW + 6, titleY + 0.5, 13, q.deep, 'left');
  }
  if (showSub) {
    var dTop = titleY + Math.round(nameFs * 0.72) + 4, availLines = h >= 112 ? 2 : 1;
    var dLines = supplyLines(ctx, info.desc || '', maxTextW, h >= 100 ? 16 : 14, availLines);
    for (var li = 0; li < dLines.length; li++) {
      if (dTop + li * 21 + 8 < r.y + h) this.line(ctx, dLines[li], tx, dTop + li * 21, h >= 100 ? 16 : 14, '#4d3f30', 'left');
    }
  }
  // 右侧购买 / 广告免费按钮：显式 shop 来源（skillBuy / skillAdFree）
  if (adFree) {
    var bh = Math.min(38, Math.floor((h - 22) / 2)), by1 = r.y + Math.round((h - bh * 2 - 6) / 2), by2 = by1 + bh + 6;
    this.btn(ctx, { x: bx, y: by1, w: bw, h: bh }, offer.adFreePaid ? '免费拿' : '广告免费', 'wood', buttons,
      offer.adFreePaid ? 'skillBuy:' + idx : 'skillAdFree:' + idx, bh < 32 ? 14 : 16);
    this.btn(ctx, { x: bx, y: by2, w: bw, h: bh }, price + ' 刀币买', 'plain', buttons, 'skillBuy:' + idx, bh < 32 ? 14 : 16);
  } else {
    var bh2 = Math.min(48, Math.max(30, h - 22));
    this.btn(ctx, { x: bx, y: r.y + (h - bh2) / 2, w: bw, h: bh2 }, price + ' 刀币', 'gold', buttons, 'skillBuy:' + idx, bh2 < 38 ? 15 : 19);
  }
};

// 结算页紧凑槽位条（2 主动 + 3 被动）：满槽选槽替换时可直接点这里成交
Draw.prototype.skillSlotStrip = function (ctx, x0, y0, w, game, st, buttons) {
  var types = ['active', 'active', 'passive', 'passive', 'passive'];
  var gap = 6, sw = (w - 4 * gap) / 5, h = 48, i;
  for (i = 0; i < 5; i++) {
    var type = types[i], slotIdx = type === 'active' ? i : i - 2;
    var sk = st.skills[type][slotIdx];
    var rp = game.skillReplace, rep = !!(rp && rp.type === type);
    var selSlot = game.skillBagSlot && game.skillBagSlot.type === type && game.skillBagSlot.index === slotIdx;
    var bx = x0 + i * (sw + gap);
    rr(ctx, bx, y0, sw, h, 8);
    ctx.fillStyle = sk ? (rep ? '#fdf0c2' : '#fff8e6') : (rep ? 'rgba(232,192,99,0.35)' : 'rgba(128,106,72,0.10)');
    ctx.fill();
    ctx.lineWidth = rep ? 3 : selSlot ? 3 : 1.6;
    ctx.strokeStyle = rep || selSlot ? '#c8962a' : (type === 'active' ? '#b45a48' : '#4a8278');
    ctx.stroke();
    this.line(ctx, type === 'active' ? '主动' : '被动', bx + sw / 2, y0 + 12, 11, type === 'active' ? '#8a3a1c' : '#2f5670', 'center');
    if (sk) {
      var nm = game.skillName(sk.id);
      this.line(ctx, nm, bx + sw / 2, y0 + 33, sw < 100 ? 13 : 15, '#2c2219', 'center');
    } else {
      this.line(ctx, rep ? '点此放这' : '空槽', bx + sw / 2, y0 + 33, 13, rep ? '#8a5a10' : '#9a8f7b', 'center');
    }
    buttons.push({ x: bx, y: y0, w: sw, h: h, id: 'skillSlotTap:' + type + ':' + slotIdx });
  }
};

// 补给面板：商店 3 选 1 / 转盘抽奖 / 抽中待确认 / 满槽选槽预览 四态共用（结算页与技能页都调它）
Draw.prototype.drawSkillSupplyPanel = function (ctx, r, game, buttons, opts) {
  opts = opts || {};
  var st = game.skillState(), open = st.reward.open, S = cfg.skills, i;
  var mode = game.skillViewMode || 'shop';
  if (mode === 'draw' && st.drawResult) mode = 'drawResult';
  if (mode !== 'shop' && mode !== 'draw' && mode !== 'drawResult') mode = 'shop';
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fillStyle = opts.bare ? 'rgba(255,251,240,0.35)' : 'rgba(126,88,44,0.07)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(120,84,40,0.28)';
  ctx.stroke();

  var pad = r.w < 580 ? 10 : 14;
  var tabH = r.h < 260 ? 38 : 46;
  var tabY = r.y + 10, tabW = (r.w - pad * 2 - 10) / 2;
  this.plaqueTab(ctx, { x: r.x + pad, y: tabY, w: tabW, h: tabH }, '商店 3 选 1', mode === 'shop', mode === 'shop', buttons, 'skillTabShop', tabH < 42 ? 18 : 21);
  this.plaqueTab(ctx, { x: r.x + pad + tabW + 10, y: tabY, w: tabW, h: tabH }, st.drawResult ? '转盘（待确认）' : '转盘抽奖', mode !== 'shop', mode !== 'shop', buttons, 'skillTabDraw', tabH < 42 ? 18 : 21);
  if (st.shopOffer && mode !== 'shop') {
    circle(ctx, r.x + pad + tabW - 14, tabY + 10, 5);
    ctx.fillStyle = '#c8962a'; ctx.fill();
  }

  var bodyX = r.x + pad + 2, bodyW = r.w - (pad + 2) * 2;
  var bodyY = tabY + tabH + 10, bodyBottom = r.y + r.h - 8;
  var bodyH = Math.max(60, bodyBottom - bodyY);

  // 状态 0：满槽选槽预览（未成交不扣币、不核销广告免费名额）
  if (game.skillReplace) {
    var rp = game.skillReplace, infoR = game.mySkillInfo(rp.id) || { name: rp.id, desc: '' };
    var boxH = Math.max(70, bodyH - 66);
    rr(ctx, bodyX, bodyY, bodyW, boxH, 12);
    ctx.fillStyle = 'rgba(232,192,99,0.22)'; ctx.fill();
    ctx.lineWidth = 2.2; ctx.strokeStyle = '#c8962a'; ctx.stroke();
    var fs1 = boxH < 100 ? 18 : 22;
    this.line(ctx, '已选「' + infoR.name + '」（' + (rp.type === 'active' ? '主动' : '被动') + ' · 固定 1 级）', W / 2, bodyY + boxH * 0.24, fs1, '#7a4214');
    var tipLs = supplyLines(ctx, '点上方金色高亮的' + (rp.type === 'active' ? '主动' : '被动') + '槽完成替换；取消不扣刀币、保留本次机会', bodyW - 32, fs1 - 3, 3);
    for (i = 0; i < tipLs.length; i++) this.line(ctx, tipLs[i], W / 2, bodyY + boxH * 0.46 + i * (fs1 + 5), fs1 - 3, '#5b4a35');
    this.btn(ctx, { x: W / 2 - 180, y: bodyBottom - 50, w: 360, h: 48 },
      rp.source === 'draw' ? '取消选择（不装槽）' : '取消购买（保留机会）', 'plain', buttons, 'skillReplaceCancel', 20);
    return;
  }

  // 状态 1：商店页
  if (mode === 'shop') {
    if (st.shopOffer && st.shopOffer.ids && st.shopOffer.ids.length && open) {
      var ids = st.shopOffer.ids, n = ids.length;
      var footH = 22, areaH = bodyBottom - footH - bodyY, gap = n > 1 ? 8 : 0;
      var cardH = Math.max(42, Math.floor((areaH - (n - 1) * gap) / n));
      for (i = 0; i < n; i++) {
        var cid = ids[i];
        this.supplyShopCard(ctx, { x: bodyX, y: bodyY + i * (cardH + gap), w: bodyW, h: cardH },
          cid, game.mySkillInfo(cid), game, buttons, i, st.shopOffer);
      }
      var footTxt = st.drawResult ? '商店成交会用完机会（同时清掉未确认抽中结果）' : '空槽一触买 · 满槽选槽 · 取消购买保留机会';
      this.line(ctx, footTxt, W / 2, bodyBottom - 11, 14, st.drawResult ? '#9c4239' : '#6f5f4b');
    } else if (!open) {
      this.line(ctx, '当前没有可用补给机会', W / 2, bodyY + bodyH * 0.36, 26, '#7a4a1a');
      this.line(ctx, '每局战斗结束获得 1 次机会（未用完最多保留 1 次）', W / 2, bodyY + bodyH * 0.36 + 38, 17, '#7d6b55');
      this.line(ctx, '今日背包里的技能仍可自由换槽（见上方背包/槽位）', W / 2, bodyY + bodyH * 0.36 + 66, 15, '#7d6b55');
    } else {
      this.line(ctx, '商店 3 候选尚未展开', W / 2, bodyY + bodyH * 0.32, 22, '#7a4a1a');
      this.btn(ctx, { x: W / 2 - 170, y: bodyBottom - 62, w: 340, h: 52 }, '展开商店候选', 'wood', buttons, 'postShop', 21);
    }
    return;
  }

  // 状态 2：转盘抽奖入口（看广告后抽 8 候选，未确认不装槽）
  if (mode === 'draw' && !st.drawResult) {
    var poolN = 0;
    try { poolN = metaLogic.skillPoolFor(game.data, game.admin).length; } catch (eP) { poolN = 0; }
    var btnH = Math.min(62, Math.max(46, bodyH * 0.2)), btnY2 = bodyBottom - btnH - 24;
    var fsD = bodyH < 240 ? 16 : 20, lhD = Math.round(fsD * 1.42), tyD = bodyY + fsD * 0.8;
    this.line(ctx, '转盘随机抽奖（看完广告抽 1 张）', W / 2, tyD, fsD + 4, '#7a3a12');
    tyD += fsD + 16;
    var dLines2 = [
      '当前可抽奖池：' + poolN + ' 个技能（已排除今日背包、已上阵、后台停用与星数未达项）。',
      '点下方按钮看一段广告（免广告白名单直接抽），转盘停在真实候选扇区。',
      '抽中后先给你看结果，不会自动装槽；可「确认装备」或「取消不替换」。'
    ];
    for (i = 0; i < dLines2.length; i++) {
      if (tyD + lhD > btnY2 - 16) break;
      var nn = this.para(ctx, (i + 1) + '. ' + dLines2[i], bodyX + 8, tyD, bodyW - 16, fsD - 2, '#3f3225', lhD);
      tyD += nn * lhD + 8;
    }
    var afNow = game.adFree && game.adFree();
    this.btn(ctx, { x: bodyX, y: btnY2, w: bodyW, h: btnH },
      poolN <= 0 ? '今日可抽技能已空（点看提示）' : afNow ? '开始转盘抽奖（免广告）' : '看广告开始转盘抽奖', 'wood', buttons, 'postDraw', btnH < 54 ? 20 : 23);
    this.line(ctx, '未看完广告不扣机会 · 商店已展开的候选会为你保留', W / 2, bodyBottom - 10, 14, '#7d6b55');
    return;
  }

  // 状态 3：抽中结果待确认（只能领 pick 那张；确认或取消不替换才消耗机会）
  var dr = st.drawResult;
  if (dr) {
    var pickIdx = dr.pick, pid = dr.ids[pickIdx], pinfo = game.mySkillInfo(pid) || { name: pid, desc: '' };
    var rowBtnH = Math.min(56, Math.max(44, bodyH * 0.18));
    var actY = bodyBottom - rowBtnH - 22;
    var noteY = actY - 12;
    var showGrid = bodyH >= 300, gridH = showGrid ? 2 * 32 + 6 : 0;
    var gridTop = noteY - 20 - gridH;
    var pickCardH = Math.max(72, (showGrid ? gridTop : noteY - 22) - bodyY - 6);
    if (pickCardH > 210) pickCardH = 210;
    rr(ctx, bodyX, bodyY, bodyW, pickCardH, 12);
    var pal = skillPalette(pinfo.rarity || '卓越');
    var pbg = ctx.createLinearGradient(0, bodyY, 0, bodyY + pickCardH);
    pbg.addColorStop(0, '#fffbf0'); pbg.addColorStop(1, '#f4e4c2');
    ctx.fillStyle = pbg; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#c8962a'; ctx.stroke();
    this.line(ctx, '★ 转盘抽中 · 待你确认（尚未装槽）', W / 2, bodyY + (pickCardH < 110 ? 20 : 26), pickCardH < 110 ? 15 : 18, '#9c4239');
    var pNameFs = pickCardH < 120 ? 22 : 28;
    this.line(ctx, pinfo.name + '（' + (pinfo.type === 'active' ? '主动' : '被动') + ' · Lv.1）', W / 2, bodyY + (pickCardH < 110 ? 52 : 66), pNameFs, '#2b2118');
    if (pickCardH >= 130) {
      var pdLines = supplyLines(ctx, pinfo.desc || '', bodyW - 48, 17, pickCardH >= 175 ? 2 : 1);
      for (i = 0; i < pdLines.length; i++) this.line(ctx, pdLines[i], W / 2, bodyY + 98 + i * 23, 17, '#4d3f30');
    }
    if (showGrid) {
      var gn = dr.ids.length, cols = Math.min(4, gn), cgap = 6, cwG = (bodyW - (cols - 1) * cgap) / cols;
      for (i = 0; i < gn; i++) {
        var gx = bodyX + (i % cols) * (cwG + cgap), gy = gridTop + Math.floor(i / cols) * 38;
        var isP = i === pickIdx;
        rr(ctx, gx, gy, cwG, 32, 7);
        ctx.fillStyle = isP ? '#f5d778' : 'rgba(128,106,72,0.08)';
        ctx.fill();
        ctx.lineWidth = isP ? 2 : 1; ctx.strokeStyle = isP ? '#9a6a1e' : 'rgba(120,100,70,0.3)'; ctx.stroke();
        this.line(ctx, (isP ? '★' : '') + (game.mySkillInfo(dr.ids[i]) || { name: dr.ids[i] }).name, gx + cwG / 2, gy + 16, 13, isP ? '#4a2c08' : '#7a6c58');
      }
    }
    this.line(ctx, '确认 = 免费装槽并消耗机会；取消不替换 = 消耗机会不领', W / 2, noteY, 14, '#6f5f4b');
    var bwA = (bodyW - 14) / 2;
    this.btn(ctx, { x: bodyX, y: actY, w: bwA, h: rowBtnH }, '取消不替换', 'plain', buttons, 'skillSkipOffer', rowBtnH < 50 ? 19 : 22);
    this.btn(ctx, { x: bodyX + bwA + 14, y: actY, w: bwA, h: rowBtnH }, '确认装备', 'gold', buttons, 'skillDrawConfirm', rowBtnH < 50 ? 20 : 23);
    return;
  }

  // 兜底：抽奖 tab 但 drawResult 为空
  this.btn(ctx, { x: bodyX, y: bodyBottom - 54, w: bodyW, h: 50 }, '去转盘抽奖', 'wood', buttons, 'postDraw', 20);
};

// 战报结算弹窗（神秘商人）：顶部战果 → 共用补给面板（商店/转盘/抽中确认）→ 当前上阵槽位 → 再来一局/阵容/回主页。
// 退出（× / 回到主页）保留未用的机会与双仓候选，与「取消不替换」严格区分。
Draw.prototype.resultPanel = function (ctx, L, game, buttons) {
  var resData = game.result || { winner: -1, metaReward: {} }, reward = resData.metaReward || {};
  var stR = game.skillState(), duel = !!game.duelLast, win = resData.winner === 0;
  var B0 = game.battle && game.battle.boards ? game.battle.boards[0] : { wave: 0, kills: 0 };
  var topPad = (L.safeTop || 0) + 10, rh = Math.min(1300, Math.max(340, L.H - topPad - 10));
  var r = { x: (W - 714) / 2, y: Math.max(topPad, Math.round((L.H - rh) / 2)), w: 714, h: rh };
  this.overlayPanel = r;
  var dg = ctx.createLinearGradient(0, 0, 0, L.H);
  dg.addColorStop(0, 'rgba(22,15,10,0.66)'); dg.addColorStop(1, 'rgba(10,7,5,0.80)');
  ctx.fillStyle = dg; ctx.fillRect(0, 0, W, L.H);
  var core = this.paperScroll(ctx, r, '战报结算');
  // 左上铜金圆叉（漆面框上）
  circle(ctx, r.x + 30, r.y + 30, 20);
  ctx.fillStyle = '#4a2517'; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = '#e0b04a'; ctx.stroke();
  ctx.strokeStyle = '#f8e08e'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
  seg(ctx, r.x + 23, r.y + 23, r.x + 37, r.y + 37);
  seg(ctx, r.x + 23, r.y + 37, r.x + 37, r.y + 23);
  buttons.push({ x: r.x + 6, y: r.y + 6, w: 48, h: 48, id: 'merchantClose' });

  var x0 = core.x + 8, iw = core.w - 16, bottomLimit = core.y + core.h - 6;
  var yA = core.y + 2;
  this.line(ctx, '战后补给', x0, yA + 18, 20, '#3a2a1b', 'left');
  rr(ctx, x0 + iw - 164, yA, 164, 34, 17);
  ctx.fillStyle = '#35271b'; ctx.fill();
  ctx.lineWidth = 1.6; ctx.strokeStyle = '#c2933c'; ctx.stroke();
  coin(ctx, x0 + iw - 142, yA + 17, 12);
  this.dyn(ctx, String((game.data && game.data.coins) || 0), x0 + iw - 18, yA + 17, 21, '#f8e08e', 'right');

  var bandY = yA + 42, bandH = duel ? 70 : 60;
  rr(ctx, x0, bandY, iw, bandH, 12);
  ctx.fillStyle = 'rgba(126,88,44,0.09)'; ctx.fill();
  ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(120,84,40,0.26)'; ctx.stroke();
  var sw = 50, sx = x0 + 10, sy = bandY + (bandH - sw) / 2;
  rr(ctx, sx, sy, sw, sw, 10);
  ctx.fillStyle = win ? '#a8382c' : '#8a765a'; ctx.fill();
  this.line(ctx, win ? '胜利' : resData.winner === -1 ? '平局' : '败北', sx + sw / 2, sy + sw / 2 + 1, 20, '#fff5dd', 'center');
  var infoX = x0 + 72;
  this.line(ctx, '打到第 ' + B0.wave + ' 波 · 击杀 ' + B0.kills + (duel ? '' : ' · 星 +' + (reward.stars || 0)),
    infoX, bandY + (duel ? 20 : 22), duel ? 16 : 18, '#2f2419', 'left');
  var lvNow = reward.minLevel !== undefined ? reward.minLevel : cfg.enemies.WAVES.levelBase;
  var lvDelta = reward.minLevelDelta || 0;
  var lvText = lvDelta > 0 ? ('敌方最小等级 ' + (reward.minLevelBefore || lvNow) + '→' + lvNow + '（胜利 +1）')
    : lvDelta < 0 ? ('敌方最小等级 ' + (reward.minLevelBefore || lvNow) + '→' + lvNow + '（失败 -1）')
    : ('敌方最小等级：' + lvNow + '（不变）');
  if (duel) {
    this.line(ctx, '好友约战：' + (game.duelLast.win ? '你赢了' : '你输了') + '（第 ' + game.duelLast.wave + ' 波）', infoX, bandY + 47, 14, '#983b2c', 'left');
    this.btn(ctx, { x: x0 + iw - 114, y: bandY + 17, w: 104, h: 36 }, '分享结果', 'plain', buttons, 'shareDuelResult', 15);
  } else {
    this.line(ctx, '刀币 +' + (reward.coins || 0) + ' · 星 +' + (reward.stars || 0) + ' · ' + lvText, infoX, bandY + 44, 14, '#5f4f3c', 'left');
  }
  var afterSummary = bandY + bandH + 10;
  var uTxt = game.unlockText ? game.unlockText() : '';
  if (uTxt) {
    if (uTxt.length > 28) uTxt = uTxt.slice(0, 28) + '…';
    this.line(ctx, '新解锁：' + uTxt, x0 + 2, afterSummary + 7, 14, '#9c4239', 'left');
    afterSummary += 24;
  }

  // 底部三键：再来一局 / 阵容调整（二级弹窗可原路返回战报）/ 回到主页（保留机会）
  var btnH = 48, btnY = bottomLimit - btnH, bw2 = (iw - 20) / 3;
  this.btn(ctx, { x: x0, y: btnY, w: bw2, h: btnH }, '再来一局', 'wood', buttons, 'restart', 22);
  this.btn(ctx, { x: x0 + bw2 + 10, y: btnY, w: bw2, h: btnH }, '阵容调整', 'plain', buttons, 'roster', 21);
  this.btn(ctx, { x: x0 + bw2 * 2 + 20, y: btnY, w: bw2, h: btnH }, '回到主页', 'plain', buttons, 'home', 21);
  var tipY = btnY - 13;
  this.line(ctx, '碎片满 ' + metaCfg.SHARDS.perCraft + ' 合武器 · 技能每天 0 点清空 · 未用机会保留', W / 2, tipY, 13, '#6f5f4b');

  var slotsY = tipY - 60, showSlots = (slotsY - 24 - afterSummary) >= 180;
  if (showSlots) {
    this.line(ctx, '当前上阵（满槽选槽时点对应槽替换）', x0, slotsY - 12, 14, '#5b4b39', 'left');
    this.line(ctx, stR.reward.open ? '补给机会：可用 1 次' : '补给机会：已用完', x0 + iw, slotsY - 12, 14, stR.reward.open ? '#8a5a10' : '#7d6b55', 'right');
    this.skillSlotStrip(ctx, x0, slotsY, iw, game, stR, buttons);
    this.drawSkillSupplyPanel(ctx, { x: x0, y: afterSummary, w: iw, h: (slotsY - 24) - afterSummary }, game, buttons, null);
  } else {
    this.drawSkillSupplyPanel(ctx, { x: x0, y: afterSummary, w: iw, h: Math.max(80, (tipY - 14) - afterSummary) }, game, buttons, null);
  }
};

// 随机抽奖转盘：按真实 w.ids（最多 8 个候选）与 w.pick 绘制扇区并停在指针下。
// 抽中只是「待确认」，未确认前绝不装槽；转动中点任意处跳过动画，转完点任意处回到确认界面。
Draw.prototype.wheelOverlay = function (ctx, L, game, buttons) {
  var w = game.wheelSpin;
  if (!w) return;
  var spinMs = w.spinMs || 2200, el = Math.max(0, game.time - w.startAt), p = Math.min(1, el / spinMs);
  var ease = 1 - Math.pow(1 - p, 3), done = el >= spinMs;
  ctx.fillStyle = 'rgba(18,12,8,0.78)';
  ctx.fillRect(0, 0, W, L.H);
  var safeT = (L.safeTop || 0) + 16;
  var ph = Math.min(880, Math.max(360, L.H - safeT - 20));
  var pr = { x: (W - 640) / 2, y: Math.max(safeT, Math.round((L.H - ph) / 2)), w: 640, h: ph };
  this.paperScroll(ctx, pr, '转盘抽奖');
  this.overlayPanel = pr;
  var ids = (w.ids && w.ids.length) ? w.ids : (w.id ? [w.id] : ['shenbingfu']);
  var n = ids.length, step = Math.PI * 2 / n, pick = Math.max(0, Math.min(n - 1, w.pick || 0));
  var R = Math.max(96, Math.min(196, ph * 0.25, (pr.h - 190) * 0.32));
  var cx = W / 2, cy = pr.y + pr.h * 0.44, i;
  circle(ctx, cx, cy + 10, R + 26);
  ctx.fillStyle = 'rgba(40,24,10,0.26)'; ctx.fill();
  circle(ctx, cx, cy, R + 20);
  var rim = ctx.createLinearGradient(0, cy - R - 20, 0, cy + R + 20);
  rim.addColorStop(0, '#7a4520'); rim.addColorStop(0.5, '#4a2815'); rim.addColorStop(1, '#2b150a');
  ctx.fillStyle = rim; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = '#e0b04a'; ctx.stroke();
  circle(ctx, cx, cy, R + 10);
  ctx.fillStyle = '#d6a546'; ctx.fill();
  ctx.strokeStyle = '#6c3c12'; ctx.lineWidth = 2; ctx.stroke();

  // 扇区 0 从正上方 -PI/2 起顺时针铺 n 份；终点 rot 使 pick 扇区中心恰落在正上方 -PI/2 指针下。
  var targetRot = - (pick + 0.5) * step + Math.PI * 2 * 5;
  var rot = targetRot * ease;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  for (i = 0; i < n; i++) {
    var a0 = -Math.PI / 2 + i * step, a1 = a0 + step, mid = (a0 + a1) / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, a0, a1);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#f0cf7a' : '#b64a34';
    ctx.fill();
    ctx.lineWidth = 2.2; ctx.strokeStyle = '#5c2c17'; ctx.stroke();
    ctx.save();
    ctx.rotate(mid);
    ctx.translate(R * 0.64, 0);
    ctx.rotate(Math.PI / 2);
    ctx.font = 'bold ' + Math.max(20, Math.round(R * 0.17)) + 'px "KaiTi","STKaiti","SimSun",serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = i % 2 === 0 ? '#4a2a0e' : '#fff3da';
    ctx.fillText(game.skillName(ids[i]).slice(0, 1), 0, 0);
    this.recordText(game.skillName(ids[i]));
    ctx.restore();
  }
  ctx.restore();
  for (i = 0; i < n; i++) {
    var na = rot - Math.PI / 2 + i * step;
    circle(ctx, cx + Math.cos(na) * (R + 10), cy + Math.sin(na) * (R + 10), 4);
    ctx.fillStyle = '#fff0bc'; ctx.fill();
    ctx.strokeStyle = '#7a4a16'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  // 中心漆金轴
  circle(ctx, cx, cy, Math.max(34, R * 0.28));
  ctx.fillStyle = '#472516'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#e0b04a'; ctx.stroke();
  this.line(ctx, '抽', cx, cy + 1, Math.max(26, Math.round(R * 0.2)), '#f8e08e', 'center');
  // 顶部指针
  ctx.beginPath();
  ctx.moveTo(cx, cy - R - 2);
  ctx.lineTo(cx - 24, cy - R - 46);
  ctx.lineTo(cx + 24, cy - R - 46);
  ctx.closePath();
  ctx.fillStyle = '#a8382c'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#e8c063'; ctx.stroke();

  var sy = cy + R + 64, maxSy = pr.y + pr.h - 64;
  if (sy > maxSy) sy = maxSy;
  if (done) {
    var winName = game.skillName(ids[pick]);
    var label = '抽中「' + winName + '」';
    this.line(ctx, label, W / 2, sy, 30, '#9c2f1e');
    this.line(ctx, '待你确认 · 尚未装入槽位', W / 2, sy + 38, 20, '#5a3518');
    this.line(ctx, '点击任意处前往：可「确认装备」或「取消不替换」', W / 2, Math.min(pr.y + pr.h - 20, sy + 70), 17, '#7d6b55');
  } else {
    this.line(ctx, '转盘转动中……', W / 2, sy, 27, '#5a3518');
    this.line(ctx, '点任意位置可跳过动画（奖励不会丢）', W / 2, sy + 36, 18, '#7d6b55');
  }
  buttons.push({ x: 0, y: 0, w: W, h: L.H, id: 'wheelSkip' });
};

Draw.prototype.campPanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 70, y: L.H * 0.16, w: 610, h: 620 }, B = game.battle.boards[0];
  this.overlayPanel = r;
  var sel = game.selected && game.selected.from === 'board' ? game.battle.boards[0].cellUnit[game.selected.idx] : null;
  this.woodPanel(ctx, r, '营帐');
  this.line(ctx, '当前第 ' + B.wave + ' 波', W / 2, r.y + 66, 32, INK);
  this.line(ctx, '馒头 ' + B.gold + ' · 征兵价 ' + B.summonCost(), W / 2, r.y + 112, 24, INK2);
  this.line(ctx, '阿斗的心 ' + B.hearts + '/' + cfg.eco.maxHearts, W / 2, r.y + 152, 24, INK2);
  this.line(ctx, '练兵次数 ' + B.trainLeft, W / 2, r.y + 192, 24, INK2);
  // 2026-12-21 农民暂不做（economy.farmerOpen=false）：营帐不画"农"按钮；开放时自动恢复原两列布局
  if (cfg.eco.farmerOpen) {
    this.btn(ctx, { x: W / 2 - 250, y: r.y + 232, w: 230, h: 72 }, '农 · ' + cfg.eco.farmerCost, 'plain', buttons, 'campFarm', 22);
    this.btn(ctx, { x: W / 2 + 20, y: r.y + 232, w: 230, h: 72 }, '练兵 ×' + B.trainLeft, 'plain', buttons, 'campTrain', 22);
  } else {
    this.btn(ctx, { x: W / 2 - 250, y: r.y + 232, w: 500, h: 72 }, '练兵 ×' + B.trainLeft, 'plain', buttons, 'campTrain', 22);
  }
  this.btn(ctx, { x: W / 2 - 250, y: r.y + 318, w: 230, h: 72 }, sel ? '撤兵' : '撤兵（先选单位）', 'plain', buttons, 'campSell', 18);
  this.btn(ctx, { x: W / 2 + 20, y: r.y + 318, w: 230, h: 72 }, '继续', 'wood', buttons, 'closeCamp', 22);
  this.line(ctx, '技巧：漏怪也能赢，只要比对手晚倒', W / 2, r.y + 424, 20, INK3);
  this.btn(ctx, { x: W / 2 - 160, y: r.y + 464, w: 320, h: 62 }, '认输回主页', 'plain', buttons, 'home', 20);
};
Draw.prototype.help = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var rh = Math.min(1120, Math.max(420, L.H - (L.safeTop || 0) - 50));
  var r = { x: 56, y: Math.max((L.safeTop || 0) + 24, Math.round((L.H - rh) / 2)), w: 638, h: rh };
  this.overlayPanel = r;
  this.paperScroll(ctx, r, '玩法说明');
  var lines = [
    '1. 点【征兵】抽卡：上阵兵种与名字字、铲子；同名同级小兵叠放升 1 级。',
    '2. 名字字按顺序横或竖相邻会合成武将（如 赵+云 = 赵云）；武将两字占 2 格、三字占 3 格。',
    '3. 敌人沿浅色路径走向角落的斗，走到扣 1 颗心；' + cfg.eco.maxHearts + ' 颗心掉光就输，比对手晚倒即胜。',
    '4. 阿斗挨打补 ' + cfg.eco.hitGold + ' 馒头；铲子挖荒地；练兵、撤兵在左侧【营】里。',
    '5. 段位：士兵→伍长→什长→百户→千户→校尉→都尉→指挥使→总兵→都统→将军→大将军（每段 15 星刻度），胜 +1 星，星数可超过 179 继续累计。',
    '6. 每局开局「匹配实力相近的对手」，同一地图与种子，比分出胜负。',
    '7. 体力每天 0 点补到至少 10 点（暂存上限 30），每局花 1 点；体力页看广告每天最多补 3 次，签到也送体力。',
    '8. 每局结束得 1 次补给机会（最多保留 1 次）：商店 3 选 1 花刀币买，或看广告转盘抽奖；购买与抽奖共用这 1 次机会，成交后才消耗。',
    '9. 「取消购买」或退出商店保留机会；「取消不替换」会消耗本次机会。技能固定 1 级、不升级，每天 0 点清空槽位与当日背包。',
    '10. 主动 2 槽、被动 3 槽；当日获得的技能进背包，可随时在技能页换入/对调，卸下不丢。',
    '11. 初始 12 名武将可直接上阵；其余按星数解锁，新解锁只进候补不自动改你字池。马忠可集 20 武将碎片兑换。',
    '12. 阵容页自主决定 12~15 人字池与 4 兵种；马忠之外的将星数达标即可用。',
    '13. 每日签到送体力、刀币与武将碎片抽取（连空 2 次后第 3 次保底碎片），累计每满 3 天赠 1 把蓝武，今日领完可看广告双倍 1 次。',
    '14. 武器碎片由击败敌方武将掉落并点击拾取，满 10 个自动合成；首页「武将配置」给武将或兵种拖放装备武器。'
  ];
  var smallH = rh < 880, fs = smallH ? 16 : 20, lh = smallH ? 22 : 28, gapY = smallH ? 4 : 9;
  var ty = r.y + (smallH ? 40 : 56), i, n;
  var limitY = r.y + r.h - (smallH ? 64 : 104);
  for (i = 0; i < lines.length; i++) {
    if (ty + lh > limitY) break;
    n = this.para(ctx, lines[i], r.x + 34, ty, r.w - 68, fs, INK, lh);
    ty += n * lh + gapY;
  }
  this.btn(ctx, { x: W / 2 - 150, y: r.y + r.h - (smallH ? 52 : 86), w: 300, h: smallH ? 42 : 60 }, game.screen === 'battle' ? '回到游戏' : '知道了', 'wood', buttons, game.screen === 'battle' ? 'closeHelpBattle' : 'closeHelp', smallH ? 18 : 22);
};

Draw.prototype.intro = function (ctx, L, game) {
  // 开局：斗从中间走向各自角落 + 双方破布横幅滑入（原版 big0061 的 VS 横幅，32 文档事实 28）
  var p = Math.min(1, game.introT / 1400);
  var cx = W / 2, cy = L.board.y + L.board.h / 2;
  var x0 = cx, y0 = cy;
  // 两个斗从棋盘中心走向各自角落格心：对手斗 r0c0（左上），我方斗 r9c7（右下）
  var x1 = L.board.x + L.board.cell * 0.5, y1 = L.board.y + L.board.cell * 0.5;
  var x2 = L.board.x + L.board.w - L.board.cell * 0.5, y2 = L.board.y + L.board.h - L.board.cell * 0.5;
  this.line(ctx, '斗', x0 + (x1 - x0) * p, y0 + (y1 - y0) * p, 40, '#2f241a');
  this.line(ctx, '斗', x0 + (x2 - x0) * p, y0 + (y2 - y0) * p, 40, '#2f241a');
  if (p > 0.5 && p < 0.9) this.line(ctx, '护驾！护驾！', x0 + (x1 - x0) * p + 70, y0 + (y1 - y0) * p - 24, 20, INK2);
  // VS 横幅：0–600ms 滑入并停住，结束前 500ms 滑出（INTRO_MS=2600 与 game.js 保持一致）
  var T = game.introT, bw = Math.min(430, W * 0.62), bh = Math.max(120, L.board.cell * 1.6);
  var pin = Math.min(1, T / 600), pout = Math.max(0, (T - 2100) / 500);
  var m = game.match || {};
  var st = game.data && game.data.stats ? game.data.stats : null;
  var myRate = st && st.matches > 0 ? Math.round(st.wins * 100 / st.matches) : 50;
  // 2026-12-21 用户第 13 条 + 审计纠正：对战信息必须"上对手、下自己"，与棋盘上下半场一致；
  // 颜色沿用匹配页/原版 frame-61 的一手证据：蓝旗=对手、红旗=自己。
  // 2026-12-27 用户要求：开局信息改成"我方在右（右下）、对方在左（左上）"——
  // 对手蓝旗贴左上方、从左滑入；我方红旗贴右下方、从右滑入。
  var yOpp = L.board.y + L.board.h * 0.18, yMe = L.board.y + L.board.h * 0.66;
  // 2026-12-27 用户补充：开局横幅底色要浅、半透明，不能把下面的地图全遮住。
  // 改成浅蓝/浅红 + 约 50% 透明度的 rgba（hangBanner 直接当 fillStyle/strokeStyle 用），
  // 文字改用深墨色，保证透过横幅仍能看清地图，同时字也看得清。
  ctx.save();
  // 上方偏左：对手蓝旗，从左滑入（文字靠左）
  var ox = -bw - 20 + (bw + 32) * easeOutCubic(pin) - pout * (bw + 60);
  this.hangBanner(ctx, ox, yOpp, bw, bh, 'rgba(132,180,212,0.5)', 'rgba(52,92,126,0.8)');
  this.line(ctx, m.oppRank ? '对手·' + m.oppRank : '对手', ox + 30, yOpp + bh * 0.4, 34, '#241a12', 'left');
  this.dyn(ctx, '胜率: ' + (m.oppRate || '50.0') + '%', ox + 30, yOpp + bh * 0.74, 22, '#241a12', 'left');
  // 下方偏右：我方红旗，从右滑入（文字靠右）
  var mxs = W + 10, mxe = W - bw - 12;
  var mx = mxs - (mxs - mxe) * easeOutCubic(pin) + pout * (bw + 60);
  this.hangBanner(ctx, mx, yMe, bw, bh, 'rgba(224,140,124,0.5)', 'rgba(140,54,42,0.8)');
  this.line(ctx, '主公', mx + bw - 30, yMe + bh * 0.4, 34, '#241a12', 'right');
  this.dyn(ctx, '胜率: ' + myRate + '%', mx + bw - 30, yMe + bh * 0.74, 22, '#241a12', 'right');
  ctx.restore();
};

// ---------- 天赋序列页（2026-12-19 需求第 8 条） ----------
// 六个 tab：刀/剑/枪/弓/锤/矛；每个 tab 从上到下 6 个节点，不能跨级：
// 小格（攻击+2 / 攻速+5%）最多 5 级、大格（分支特效）1 级；顶部显示可用技能点（每升一大段位 +1 点）。
// 点节点展示说明与升级按钮，再点一次取消选择。
Draw.prototype.talents = function (ctx, L, game) {
  var buttons = [], st = game.talentState(), tab = game.talentTab || 'dao', i, k;
  var TAL = cfg.talents;
  if (!TAL.TABS[tab]) tab = 'dao';
  var def = TAL.TABS[tab], nodes = def.nodes, levels = null;
  for (i = 0; i < st.tabs.length; i++) if (st.tabs[i].id === tab) levels = st.tabs[i].levels;
  if (!levels) { levels = []; for (i = 0; i < nodes.length; i++) levels.push(0); }
  this.background(ctx, L, 'paper', (game.time - (game.homeAt || 0)) / 1000);
  var top = L.safeTop + 8;
  this.backArrow(ctx, { x: 24, y: top + 2, w: 64, h: 54 }, buttons);
  this.brushTitle(ctx, '天赋序列', W / 2, top + 40, 42, '#9c4239');
  // 可用技能点条：点数 + 已用 + 已晋升段位数
  var pw = 486, ph = 34, px = W / 2 - pw / 2, py = top + 70;
  rr(ctx, px, py, pw, ph, 17);
  ctx.fillStyle = 'rgba(120,70,24,0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,74,26,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  star(ctx, px + 24, py + ph / 2, 11, '#e0b04a');
  this.line(ctx, '可用技能点 ' + st.points + ' · 已用 ' + st.used + ' / 已晋升 ' + st.earned + ' 个大段位', W / 2 + 8, py + ph / 2, 18, '#7a3a12', 'center', null, 'kai');
  // 六个分支 tab：字 + 本系已用/上限
  var tw = Math.floor((W - 48 - 5 * 6) / 6), th = 54, ty = top + 110, tabMax = 0;
  for (k = 0; k < nodes.length; k++) tabMax += nodes[k].max;
  for (i = 0; i < TAL.TAB_ORDER.length; i++) {
    var tid = TAL.TAB_ORDER[i], tdef = TAL.TABS[tid], tx = 24 + i * (tw + 6), active = tid === tab;
    ctx.save();
    ctx.lineJoin = 'round';
    rr(ctx, tx + 2, ty + 3, tw, th, 10);
    ctx.fillStyle = 'rgba(30,22,12,0.28)';
    ctx.fill();
    rr(ctx, tx, ty, tw, th, 10);
    var tg = ctx.createLinearGradient(0, ty, 0, ty + th);
    if (active) { tg.addColorStop(0, '#fbe08a'); tg.addColorStop(0.5, '#f0c450'); tg.addColorStop(1, '#d99a24'); }
    else { tg.addColorStop(0, '#fffaf0'); tg.addColorStop(1, '#ecdfc4'); }
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.strokeStyle = active ? '#7a3a12' : '#6a5540';
    ctx.lineWidth = active ? 4 : 2.5;
    ctx.stroke();
    ctx.restore();
    this.line(ctx, tdef.char, tx + tw / 2, ty + th * 0.42, 26, active ? '#4a2c0a' : INK, 'center', null, 'kai');
    var usedTab = 0;
    if (active) { for (k = 0; k < levels.length; k++) usedTab += levels[k]; }
    else {
      for (k = 0; k < st.tabs.length; k++) if (st.tabs[k].id === tid) {
        var j2;
        for (j2 = 0; j2 < st.tabs[k].levels.length; j2++) usedTab += st.tabs[k].levels[j2];
      }
    }
    this.dyn(ctx, usedTab + '/' + tabMax, tx + tw / 2, ty + th - 12, 12, active ? '#6a3a12' : '#7a6a58');
    buttons.push({ x: tx, y: ty, w: tw, h: th, id: 'talentTab:' + tid, tabId: tid });
  }
  // 底部详情卡（固定位置）；上面 6 个节点在剩余空间里居中
  var detailH = Math.min(198, Math.max(150, Math.round(L.H * 0.145)));
  var detailY = L.H - (L.safeBottom || 0) - 10 - detailH;
  var treeTop = top + 174, gap = 8, avail = detailY - 10 - treeTop;
  var nodeH = Math.floor((avail - gap * 5) / 6);
  if (nodeH > 124) nodeH = 124;
  if (nodeH < 44) nodeH = 44;
  var total = nodeH * 6 + gap * 5;
  var y0 = treeTop + Math.max(0, Math.floor((avail - total) / 2));
  var nx = 64, nw = W - 128, sel = game.talentSel;
  if (sel === undefined) sel = null;
  // 节点之间的竖向连线（左列徽记轴）
  var spineX = nx + 34, spineTop = y0 + nodeH / 2, spineBot = y0 + 5 * (nodeH + gap) + nodeH / 2;
  ctx.strokeStyle = 'rgba(110,84,48,0.4)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(spineX, spineTop);
  ctx.lineTo(spineX, spineBot);
  ctx.stroke();
  for (i = 0; i < nodes.length; i++) {
    var nd = nodes[i], lv = levels[i], maxed = lv >= nd.max;
    var unlocked = i === 0 || levels[i - 1] >= nodes[i - 1].max;
    var canUp = unlocked && !maxed && st.points > 0;
    var isSel = sel === i, isBig = nd.kind === 'big';
    var ry = y0 + i * (nodeH + gap), cy2 = ry + nodeH / 2;
    var stateTxt, stateCol;
    if (maxed) { stateTxt = '已满级'; stateCol = '#2f7a3e'; }
    else if (!unlocked) { stateTxt = '未解锁'; stateCol = '#8a8272'; }
    else if (canUp) { stateTxt = '可升级'; stateCol = '#b8561f'; }
    else { stateTxt = '技能点不足'; stateCol = '#8a6a20'; }
    ctx.save();
    ctx.lineJoin = 'round';
    if (isSel) {
      rr(ctx, nx - 5, ry - 5, nw + 10, nodeH + 10, 15);
      ctx.fillStyle = 'rgba(240,184,64,0.5)';
      ctx.fill();
    }
    rr(ctx, nx + 2, ry + 3, nw, nodeH, 11);
    ctx.fillStyle = 'rgba(30,22,12,0.24)';
    ctx.fill();
    rr(ctx, nx, ry, nw, nodeH, 11);
    ctx.fillStyle = !unlocked ? '#d8cfba' : isBig ? '#f8e4ac' : '#fbf2d8';
    ctx.fill();
    ctx.strokeStyle = isSel ? '#c2861e' : isBig ? '#9a6a22' : '#6a5540';
    ctx.lineWidth = isSel ? 4.5 : 2.5;
    ctx.stroke();
    // 左侧徽记：小格写「攻/速」，大格写本分支兵种字
    var br = Math.min(21, nodeH * 0.3);
    circle(ctx, spineX, cy2, br);
    ctx.fillStyle = !unlocked ? '#b3aa96' : isBig ? '#b85640' : '#4e6068';
    ctx.fill();
    ctx.strokeStyle = isSel ? '#f6d34a' : '#2a1a10';
    ctx.lineWidth = 3;
    ctx.stroke();
    var badgeCh = isBig ? def.char : (nd.stat === 'atk' ? '攻' : '速');
    this.line(ctx, badgeCh, spineX, cy2, Math.round(br * 0.95), '#fbe7b0', 'center', '#2a1a10', 'kai', 0.1);
    // 名称 + 说明
    var nameY = nodeH >= 64 ? ry + nodeH * 0.34 : ry + nodeH * 0.5;
    this.line(ctx, nd.name, nx + 70, nameY, nodeH >= 64 ? 24 : 20, unlocked ? '#2b2018' : '#8a8272', 'left', null, 'kai');
    if (nodeH >= 58) {
      this.line(ctx, nd.desc, nx + 70, ry + nodeH * 0.68, nodeH >= 80 ? 17 : 14, unlocked ? INK2 : '#968e7e', 'left', null, 'kai');
    }
    // 右侧：小格 5 枚进度块；大格 1 枚菱形
    var pipX = nx + nw - 24, pipY = ry + nodeH * 0.4, j, p;
    if (isBig) {
      p = pipX - 12;
      ctx.save();
      ctx.translate(p, pipY);
      ctx.rotate(Math.PI / 4);
      rr(ctx, -11, -11, 22, 22, 4);
      ctx.fillStyle = lv > 0 ? '#d9a63c' : 'rgba(120,100,70,0.22)';
      ctx.fill();
      ctx.strokeStyle = lv > 0 ? '#7a4a1a' : 'rgba(90,74,50,0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    } else {
      for (j = 0; j < nd.max; j++) {
        p = pipX - (nd.max - 1 - j) * 18 - 16;
        rr(ctx, p, pipY - 7, 15, 14, 3);
        ctx.fillStyle = j < lv ? '#d9a63c' : 'rgba(120,100,70,0.2)';
        ctx.fill();
        ctx.strokeStyle = j < lv ? '#7a4a1a' : 'rgba(90,74,50,0.45)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }
    if (nodeH >= 64) this.line(ctx, stateTxt, pipX - 6, ry + nodeH * 0.72, 14, stateCol, 'right', null, 'kai');
    else this.line(ctx, stateTxt, pipX - 6, ry + nodeH * 0.46, 12, stateCol, 'right', null, 'kai');
    ctx.restore();
    buttons.push({ x: nx, y: ry, w: nw, h: nodeH, id: 'talentNode:' + i, nodeIdx: i });
  }
  // 底部说明卡
  var dr = { x: 40, y: detailY, w: W - 80, h: detailH };
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, dr.x + 2, dr.y + 3, dr.w, dr.h, 12);
  ctx.fillStyle = 'rgba(30,22,12,0.25)';
  ctx.fill();
  rr(ctx, dr.x, dr.y, dr.w, dr.h, 12);
  ctx.fillStyle = '#fbf2d8';
  ctx.fill();
  ctx.strokeStyle = '#4a3728';
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, dr.x + 6, dr.y + 6, dr.w - 12, dr.h - 12, 8);
  ctx.strokeStyle = 'rgba(90,66,40,0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  var selNode = (sel !== null && sel >= 0 && sel < nodes.length) ? nodes[sel] : null;
  if (selNode) {
    var slv = levels[sel], smax = slv >= selNode.max, sUn = sel === 0 || levels[sel - 1] >= nodes[sel - 1].max;
    this.line(ctx, selNode.name + '  Lv.' + slv + '/' + selNode.max, dr.x + 24, dr.y + 30, 25, '#8a3a1c', 'left', null, 'kai');
    var para2 = selNode.desc + (selNode.kind === 'big' ? '（大格只能升 1 级，共两处）' : '（小格最多升 5 级，每级消耗 1 技能点）');
    this.para(ctx, para2, dr.x + 24, dr.y + 52, dr.w - 48, 17, INK, 24);
    this.line(ctx, '再点一次取消', dr.x + dr.w - 22, dr.y + dr.h - 30, 15, INK3, 'right', null, 'kai');
    if (smax) this.line(ctx, '这一格已满级', dr.x + 24, dr.y + dr.h - 30, 19, '#2f7a3e', 'left', null, 'kai');
    else if (!sUn) this.line(ctx, '先点满上一格才能解锁', dr.x + 24, dr.y + dr.h - 30, 19, '#8a6a20', 'left', null, 'kai');
    else if (st.points <= 0) this.line(ctx, '技能点不足（每升一大段位 +1 点）', dr.x + 24, dr.y + dr.h - 30, 19, '#8a3a20', 'left', null, 'kai');
    else this.goldBtn(ctx, { x: dr.x + 24, y: dr.y + dr.h - 54, w: 246, h: 44 }, '升级（消耗 1 技能点）', buttons, 'talentUpgrade', 20);
  } else {
    this.line(ctx, '点一个节点查看说明，再点一次取消选择', W / 2, dr.y + dr.h * 0.36, 22, INK2, 'center', null, 'kai');
    this.line(ctx, def.name + '系天赋：6 格从上往下依次解锁，不能跨级 · 每升一大段位 +1 技能点', W / 2, dr.y + dr.h * 0.66, 16, INK3, 'center', null, 'kai');
  }
  this.toastAndBanner(ctx, L, game);
  return buttons;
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
  var chipH = 60, gapX = 8, gapY = 12, margin = 36, maxW = W - margin * 2;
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
  if (rows.length > 6) { chipH = 46; gapY = 6; }
  var gy = L.safeTop + 100;
  var pgY = gy + rows.length * (chipH + gapY) + 4;
  // v0.6.26：武器碎片区（固定 5×2 小格/页），展示每种未合成武器的碎片数 n/10。
  var shards = game.shardList ? game.shardList() : [];
  var spPer = 10, spPageCount = Math.max(1, Math.ceil(shards.length / spPer));
  var spPage = game.metaShardPage || 0;
  if (spPage >= spPageCount) spPage = spPageCount - 1;
  if (spPage < 0) spPage = 0;
  var spShown = shards.slice(spPage * spPer, spPage * spPer + spPer);
  var shardTop = pgY + 58;
  var shTitleY = shardTop + 18;
  var shGridY = shardTop + 50;
  var shCols = 5, shGap = 8, shH = 40, shRowGap = 8;
  var shChipW = Math.floor((W - margin * 2 - (shCols - 1) * shGap) / shCols);
  var shRows = Math.max(1, Math.ceil(spShown.length / shCols));
  var shardH = spShown.length ? (50 + shRows * (shH + shRowGap) + 2) : 50;
  // ---- 基础兵种：独占第一行（2026-12-19 需求第 3 条，可装备武器） ----
  // 2026-12-29 WD-183：后台禁用的武将/兵种不在配置页展示（全部启用时与原布局完全一致）
  var troopIds = adminMod.filterTroops(game.admin);
  var heroIds = adminMod.filterHeroes(game.admin);
  var tcols = troopIds.length, tgap = 8;
  var tw2 = Math.floor((W - 48 - (tcols - 1) * tgap) / tcols), th2 = 96;
  var landY = shardTop + shardH + 2, troopTitleY = landY + 40, tyy = troopTitleY + 30;
  // ---- 我的武将：20 将按 5 列×4 行排（不足 17 将仍 4 列），卡高按实际行数自适应，不再越出屏幕 ----
  var heroTitleY = tyy + th2 + 46, hgap = 8;
  var hCols = heroIds.length > 16 ? 5 : 4, hRows = Math.max(1, Math.ceil(heroIds.length / hCols));
  var hw = Math.floor((W - 48 - (hCols - 1) * hgap) / hCols);
  var heroStart = heroTitleY + 34;
  var hh = Math.floor((L.H - 34 - heroStart - (hRows - 1) * hgap) / hRows);
  if (hh > 146) hh = 146;
  if (hh < 40) hh = 40;
  this.weaponBackdrop(ctx, L, landY);
  // 头部：白折线返回 + 金匾标题「武将配置」 + 金币
  this.weaponBack(ctx, L.page.back, buttons);
  this.line(ctx, '武将配置', W / 2, L.page.titleY + 6, 46, '#f4c94a', 'center', '#2b1d12', 'brush', 0.2);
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
  this.roundArrow(ctx, pcx - 118, pgY + 28, 1, buttons, 'pagePrev');
  this.line(ctx, (page + 1) + '/' + pageCount, pcx, pgY + 28, 30, '#2a2016', 'center', '#f2e6cc', 'kai', 0.22);
  this.roundArrow(ctx, pcx + 118, pgY + 28, -1, buttons, 'pageNext');
  // 2026-12-29 WD-185：阵容（兵种上阵 4 + 武将池 12..15）
  this.ticketBtn(ctx, { x: W - 380, y: pgY + 4, w: 164, h: 50 }, '阵容', buttons, 'roster');
  this.ticketBtn(ctx, { x: W - 196, y: pgY + 4, w: 164, h: 50 }, '一键回收', buttons, 'recycle');
  // 武器碎片区：已合成武器走上面的武器签；未满 10 个的碎片在这里按武器种类展示各自数量
  if (shards.length) {
    this.line(ctx, '武器碎片（满 ' + metaCfg.SHARDS.perCraft + ' 自动合成）', W / 2, shTitleY, 23, '#2a2016', 'center', '#f2e6cc', 'kai', 0.18);
    if (spPageCount > 1) {
      this.roundArrow(ctx, W - 130, shTitleY, 1, buttons, 'shardPagePrev');
      this.line(ctx, (spPage + 1) + '/' + spPageCount, W - 93, shTitleY, 18, '#2a2016', 'center', '#f2e6cc', 'kai', 0.16);
      this.roundArrow(ctx, W - 56, shTitleY, -1, buttons, 'shardPageNext');
    }
    for (i = 0; i < spShown.length; i++) {
      var sx0 = margin + (i % shCols) * (shChipW + shGap);
      var sy0 = shGridY + Math.floor(i / shCols) * (shH + shRowGap);
      this.shardChip(ctx, { x: sx0, y: sy0, w: shChipW, h: shH }, spShown[i], buttons);
    }
  } else {
    this.line(ctx, '武器碎片：击败敌方武将掉落，点击拾取；不捡会消失，满 ' + metaCfg.SHARDS.perCraft + ' 自动合成', W / 2, shardTop + 24, 18, '#4a3a28', 'center', '#f2e6cc', 'kai', 0.08);
  }
  // 基础兵种区（5 个兵种排成一行，独占第一行）
  this.line(ctx, '基础兵种', W / 2, troopTitleY, 34, '#2b2018', 'center', '#f2e6cc', 'brush', 0.2);
  for (i = 0; i < tcols; i++) {
    this.troopCard(ctx, { x: 24 + i * (tw2 + tgap), y: tyy, w: tw2, h: th2 }, troopIds[i], game, buttons);
  }
  // 我的武将
  this.line(ctx, '我的武将', W / 2, heroTitleY, 34, '#2b2018', 'center', '#f2e6cc', 'brush', 0.2);
  for (i = 0; i < heroIds.length; i++) {
    var hid = heroIds[i];
    var hxx = 24 + (i % hCols) * (hw + hgap), hyy = heroStart + Math.floor(i / hCols) * (hh + hgap);
    this.heroCard(ctx, { x: hxx, y: hyy, w: hw, h: hh }, hid, game, buttons);
  }
  this.dyn(ctx, '把武器拖到武将或基础兵种身上即可装备替换', W / 2, L.H - 20, 16, 'rgba(244,232,204,0.78)');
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
  // roster / signin / unlocksBook 统一由 game.render 的全局二级弹窗出口绘制，这里不再重复画
  this.toastAndBanner(ctx, L, game);
  return buttons;
};
// 拖动武器时的适用目标高亮：金色外发光脉动 + 加粗金框 + 右上「可装备」角标（需求第 6 条）。
Draw.prototype.hlCard = function (ctx, r, game, rad) {
  var t = ((game && game.time) || 0) / 1000;
  var pulse = 0.62 + 0.38 * Math.abs(Math.sin(t * 5));
  var k = rad || 8;
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x - 8, r.y - 8, r.w + 16, r.h + 16, k + 4);
  ctx.fillStyle = 'rgba(255,196,46,' + (0.34 * pulse + 0.2).toFixed(3) + ')';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,226,120,' + (0.55 + 0.4 * pulse).toFixed(3) + ')';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
};
Draw.prototype.canTag = function (ctx, r) {
  var w = 44, h = 18, x = r.x + r.w - w - 5, y = r.y + 5;
  rr(ctx, x, y, w, h, 5);
  ctx.fillStyle = '#e0a21e';
  ctx.fill();
  ctx.strokeStyle = '#7a4a12';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '可装备', x + w / 2, y + h / 2, 12, '#3f2606', 'center', null, 'kai');
};
// 基础兵种格：显示兵种字、兵种名与已装备武器；可接受对应类别武器（拖放目标 id = troop:<type>）。
Draw.prototype.troopCard = function (ctx, r, type, game, buttons) {
  var td = cfg.units.TROOPS[type], md = game.metaDrag, can = false, dr;
  // 2026-12-29 WD-185：段位解锁（未解锁画灰） + 上阵状态（金角标）
  var locked = !metaLogic.unlockedTroop(type, game.data.stars);
  var on = false;
  if (game.rosterState) { var rson = game.rosterState(); on = rson.troops.indexOf(type) >= 0; }
  if (md && md.moved && md.stack) {
    dr = cfg.units.WEAPONS[md.stack.d];
    if (!locked && dr && cfg.units.troopAcceptsWeapon(type, dr.cls, md.stack.d)) can = true;
  }
  var instId = game.data.equipped['troop:' + type];
  var inst = instId ? game.data.weapons[instId] : null;
  var instDef = inst ? cfg.units.WEAPONS[inst.d] : null;
  var split = Math.round(r.h * 0.56), cy = r.y + split * 0.5;
  ctx.save();
  ctx.lineJoin = 'round';
  if (can) this.hlCard(ctx, r, game);
  rr(ctx, r.x + 2, r.y + 3, r.w, r.h, 8);
  ctx.fillStyle = 'rgba(30,24,14,0.25)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = can ? '#fff2c4' : locked ? '#b6b0a4' : '#f7f4ea';
  ctx.fill();
  ctx.strokeStyle = can ? '#e0a21e' : '#3f3528';
  ctx.lineWidth = can ? 5 : 3;
  ctx.stroke();
  ctx.save();
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.clip();
  ctx.fillStyle = '#e6dcc4';
  ctx.fillRect(r.x, r.y + split, r.w, r.h - split);
  ctx.strokeStyle = 'rgba(60,48,34,0.35)';
  ctx.lineWidth = 1.5;
  seg(ctx, r.x + 4, r.y + split, r.x + r.w - 4, r.y + split);
  ctx.restore();
  ctx.restore();
  // 左侧兵种圆徽（字）：刀/弓/枪/锤/矛
  circle(ctx, r.x + 28, cy, 20);
  ctx.fillStyle = can ? '#b85640' : '#4e6068';
  ctx.fill();
  ctx.strokeStyle = '#2a1a10';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  this.line(ctx, td.char, r.x + 28, cy, 23, '#fbe7b0', 'center', null, 'kai');
  // 右侧：兵种名 + 已装备武器名（未解锁显示星数）
  this.line(ctx, td.name, r.x + 54, r.y + split * 0.48, 24, locked ? '#6b6559' : '#2b231b', 'left', null, 'kai');
  this.line(ctx, locked ? '需 ' + metaLogic.unlockAt('troops', type) + ' 星' : (instDef ? instDef.name : '未装备'), r.x + 54, r.y + split + (r.h - split) * 0.54, 17,
    locked ? '#8a7a62' : (instDef ? weaponTextColor(inst.q) : '#8a7a62'), 'left', null, 'kai');
  if (on && !locked) {
    var tgw = 44, tgh = 20;
    rr(ctx, r.x + r.w - tgw - 4, r.y + 4, tgw, tgh, 10);
    ctx.fillStyle = '#e0a21e';
    ctx.fill();
    this.line(ctx, '上阵', r.x + r.w - tgw - 4 + tgw / 2, r.y + 4 + tgh / 2 + 1, 12, '#4a2c0a', 'center');
  }
  if (can) this.canTag(ctx, r);
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'troop:' + type, ttype: type });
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
// v0.6.26：武器碎片小签（虚线纸牌 + 右侧 n/10 进度徽章），只读展示，不能拖拽装备。
Draw.prototype.shardChip = function (ctx, r, sc, buttons) {
  var def = cfg.units.WEAPONS[sc.d], name = def ? def.name : '未知';
  var per = metaCfg.SHARDS.perCraft || 10;
  ctx.save();
  ctx.lineJoin = 'round';
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = 'rgba(255,250,238,0.82)';
  ctx.fill();
  ctx.strokeStyle = '#6b5032';
  ctx.lineWidth = 2;
  if (ctx.setLineDash) ctx.setLineDash([5, 3]);
  ctx.stroke();
  if (ctx.setLineDash) ctx.setLineDash([]);
  circle(ctx, r.x + 18, r.y + r.h / 2, 11);
  ctx.fillStyle = '#a8382c';
  ctx.fill();
  ctx.restore();
  this.line(ctx, '碎', r.x + 18, r.y + r.h / 2 + 1, 15, '#fff4d8', 'center', null, 'kai');
  // 武器名按可用宽度自适应字号，最长 5 字（铁蒺藜骨朵）也不挤出右侧徽章
  var badgeW = 42, nameW = r.w - 36 - badgeW - 8;
  var fs = Math.max(14, Math.min(20, Math.floor(nameW / Math.max(1, name.length))));
  this.line(ctx, name, r.x + 33 + nameW / 2, r.y + r.h / 2, fs, '#3a2c1e', 'center', null, 'kai');
  var bx = r.x + r.w - badgeW, by = r.y + r.h / 2;
  rr(ctx, bx, by - 13, badgeW - 4, 26, 13);
  ctx.fillStyle = sc.count >= per - 1 ? '#c0392b' : '#d8d0bc';
  ctx.fill();
  ctx.strokeStyle = '#4a3a28';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  this.dyn(ctx, sc.count + '/' + per, bx + (badgeW - 4) / 2, by + 1, 14, sc.count >= per - 1 ? '#fff4d8' : '#3a3428');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'shard:' + sc.d, shard: sc });
};
Draw.prototype.heroCard = function (ctx, r, hid, game, buttons) {
  // D2：heroUnlocked 只作图鉴荣誉；卡片实战可用状态按 canUseHero（星数/碎片资格 + 后台门槛）判定
  var h = cfg.units.HEROES[hid], unlocked = metaLogic.canUseHero(game.data, hid, game.admin);
  var on = false;
  if (game.rosterState) { var rs1 = game.rosterState(); on = rs1.pool.indexOf(hid) >= 0; }
  var starAt = game.unlockStarsAt ? game.unlockStarsAt('heroes', hid) : metaLogic.unlockAt('heroes', hid);
  var md = game.metaDrag, can = false;
  // 2026-12-26 v3：3 级将可以接收同类武器（heroAcceptsWeapon），不再只认那一件专属
  if (md && md.moved && md.stack && unlocked && cfg.units.heroAcceptsWeapon(hid, md.stack.d)) can = true;
  var instId = unlocked ? game.data.equipped[hid] : null;
  var inst = instId ? game.data.weapons[instId] : null;
  var q = inst ? (metaCfg.QUALITIES[inst.q] || metaCfg.QUALITIES.white) : null;
  var wdef = cfg.units.WEAPONS[h.weapon], split = Math.round(r.h * 0.54);
  ctx.save();
  ctx.lineJoin = 'round';
  if (can) this.hlCard(ctx, r, game, 6);
  rr(ctx, r.x + 2, r.y + 3, r.w, r.h, 6);
  ctx.fillStyle = 'rgba(30,24,14,0.25)';
  ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = can ? '#fff2c4' : unlocked ? '#f7f4ea' : '#b6b0a4';
  ctx.fill();
  ctx.strokeStyle = can ? '#e0a21e' : '#3f3528';
  ctx.lineWidth = can ? 5 : 3;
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
  var nameFs = Math.max(20, Math.min(32, Math.round(r.h * 0.27)));
  var wFs = Math.max(14, Math.min(22, Math.round(r.h * 0.18)));
  this.line(ctx, h.name, r.x + r.w / 2, r.y + split * 0.66, nameFs, unlocked ? '#2b231b' : '#6b6559', 'center', null, 'kai');
  // 2026-12-29 WD-185：未解锁武将显示解锁星数；上阵的武将画小金角标
  var wname = unlocked ? (wdef ? wdef.name : '') : (metaLogic.shardCostAt(hid) > 0 ? starAt + '星 / 碎片换' : '需 ' + starAt + ' 星');
  this.line(ctx, wname, r.x + r.w / 2, r.y + split + (r.h - split) * 0.7, wFs,
    unlocked && q ? weaponTextColor(inst.q) : '#6b6559', 'center', unlocked ? 'rgba(46,34,22,0.45)' : null, 'kai', 0.08);
  if (unlocked && on) {
    var tagW = 44, tagH = 20;
    rr(ctx, r.x + r.w - tagW - 4, r.y + 4, tagW, tagH, 10);
    ctx.fillStyle = '#e0a21e';
    ctx.fill();
    this.line(ctx, '上阵', r.x + r.w - tagW - 4 + tagW / 2, r.y + 4 + tagH / 2 + 1, 12, '#4a2c0a', 'center');
  }
  if (can) this.canTag(ctx, r);
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'hero:' + hid });
};
// 原版图1：深蓝面板 + 亮黄双框 + 放射光 + 白色小签 + 黄色收下。
Draw.prototype.newWeapons = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 68, y: Math.round(L.H * 0.20), w: W - 136, h: Math.round(L.H * 0.46) };
  this.overlayPanel = r;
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
  this.overlayPanel = r;
  this.paperScroll(ctx, r, null);
  this.bigCross(ctx, r.x + 24, r.y + 18, 66, buttons, 'closeDetail');
  this.line(ctx, def.name, W / 2, r.y + 72, 44, '#b84926', 'center', 'rgba(46,34,22,0.55)', 'brush', 0.12);
  this.para(ctx, def.short || def.desc, r.x + 46, r.y + 132, r.w - 92, 24, INK, 38);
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
  this.line(ctx, '把这件武器拖到对应武将或基础兵种身上装备', W / 2, r.y + r.h - 60, 20, '#7a6550', 'center', null, 'kai');
};

// ---------- 排行榜 ----------
// 局外"武将详情"面板。2026-12-26 v3 起人人有主动技能；2026-12-27 按用户四条要求改版：
// ① 等级 / 攻击力 / 攻速 同一行（原版详情面板同款；射程靠拖动时的圆圈看，这里不写）；攻速 = 每秒攻击次数 = 20 ÷ 间隔帧数；
// ② 主动技能写清楚，并写出"当前造成多少伤害"（battleMod.skillDescFor，数值按 Lv.1 默认武器算）；
// 阵容弹窗（D3 A 自主字池 + D1 张翼 20 将 + D8 马忠碎片）：5 列×4 行单页看完 20 将，不用上下翻页。
// 金框=字池（12~15），白底=可用候补，灰底=星数未解锁；点池内将选中后再点候补=替换，点「撤出到候补」可减到 12。
Draw.prototype.roster = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var st = game.rosterState(), U = cfg.units;
  var topPad = (L.safeTop || 0) + 38, rh = Math.min(1180, Math.max(380, L.H - topPad - 14));
  var r = { x: 28, y: Math.max(topPad, Math.round((L.H - rh) / 2)), w: 694, h: rh };
  this.overlayPanel = r;
  var core = this.paperScroll(ctx, r, '阵容与字池');
  this.bigCross(ctx, r.x + 30, r.y + 30, 30, buttons, 'closeRoster');

  var x0 = core.x + 6, iw = core.w - 12, i;
  var bottomBtnsY = core.y + core.h - 56, closeH = 48;
  var mzShardCost = metaLogic.shardCostAt('mazhong') || 20;
  var mzLocked = !metaLogic.canUseHero(game.data, 'mazhong', game.admin);

  // 顶部：池长 + 推荐池 / 解锁表
  var cy = core.y + 2;
  this.line(ctx, '字池 ' + st.pool.length + '/' + metaLogic.limits.rosterHeroesMax + '（' + metaLogic.limits.rosterHeroesMin + '~' + metaLogic.limits.rosterHeroesMax + ' 人）', x0, cy + 19, 20, '#8a3a1c', 'left');
  this.btn(ctx, { x: x0 + iw - 236, y: cy, w: 112, h: 38 }, '推荐池', 'plain', buttons, 'rosterRecommend', 17);
  this.btn(ctx, { x: x0 + iw - 116, y: cy, w: 116, h: 38 }, '解锁表', 'gold', buttons, 'unlocksBook', 17);

  this.line(ctx, '金框=字池 · 白底=候补 · 灰底=未解锁 · 带*为后台调门槛', x0 + 2, cy + 52, 13, INK2, 'left');

  // 兵种：4 个上阵槽（点槽选中）+ 7 兵种可换列表
  var t1Y = cy + 66, t1H = 44, tGap = 8, t1W = (iw - 3 * tGap) / 4;
  for (i = 0; i < 4; i++) {
    var tid = st.troops[i] || '', tsel = st.troopSel === i;
    var bx1 = x0 + i * (t1W + tGap);
    rr(ctx, bx1, t1Y, t1W, t1H, 8);
    ctx.fillStyle = tsel ? '#fde9b0' : tid ? '#f7f4ea' : '#e8e2d2';
    ctx.fill();
    ctx.strokeStyle = tsel ? '#c8962a' : '#3f3528';
    ctx.lineWidth = tsel ? 3.5 : 2;
    ctx.stroke();
    this.line(ctx, (tid && U.TROOPS[tid] ? U.TROOPS[tid].name : '空') + '（槽' + (i + 1) + '）', bx1 + t1W / 2, t1Y + t1H / 2 + 1, 17, tid ? '#2b231b' : '#9a8f7b', 'center');
    buttons.push({ x: bx1, y: t1Y, w: t1W, h: t1H, id: 'rosterSlot:' + i });
  }
  var t2Y = t1Y + t1H + 8, t2H = 44, t2Gap = 6, t2W = (iw - 6 * t2Gap) / 7;
  for (i = 0; i < st.allTroops.length; i++) {
    var tp = st.allTroops[i], bx2 = x0 + i * (t2W + t2Gap);
    rr(ctx, bx2, t2Y, t2W, t2H, 7);
    ctx.fillStyle = tp.locked ? '#c5bfb3' : tp.on ? '#fdf3c8' : '#fbf8f0';
    ctx.fill();
    ctx.strokeStyle = tp.locked ? '#7a7266' : tp.on ? '#c8962a' : '#6b5a44';
    ctx.lineWidth = tp.on ? 2.4 : 1.5;
    ctx.stroke();
    this.line(ctx, tp.name, bx2 + t2W / 2, t2Y + 14, 16, tp.locked ? '#625b50' : '#2b231b', 'center');
    this.line(ctx, tp.locked ? tp.at + '星' + (tp.atOverride ? '*' : '') : tp.on ? '已上阵' : (tp.adminOff ? '停用' : '可换上'),
      bx2 + t2W / 2, t2Y + 33, 11, tp.locked ? '#8a3a2a' : '#6b5a44', 'center');
    buttons.push({ x: bx2, y: t2Y, w: t2W, h: t2H, id: 'rosterTroop:' + tp.id });
  }

  // 武将：5 列 × 4 行（20 将一页）
  var gridY = t2Y + t2H + 14, gridBottom = bottomBtnsY - 32;
  var cols = 5, hg = 7, cwH = (iw - (cols - 1) * hg) / cols;
  var rows = Math.max(1, Math.ceil(st.allHeroes.length / cols));
  var chH = Math.max(40, Math.min(114, Math.floor((gridBottom - gridY - (rows - 1) * hg) / rows)));
  for (i = 0; i < st.allHeroes.length; i++) {
    var hp = st.allHeroes[i], hxx = x0 + (i % cols) * (cwH + hg), hyy = gridY + Math.floor(i / cols) * (chH + hg);
    var hsel = st.heroSel === hp.id;
    rr(ctx, hxx, hyy, cwH, chH, 9);
    ctx.fillStyle = hp.locked ? '#c8c1b3' : hp.on ? '#fbf0d2' : '#fbf8f0';
    ctx.fill();
    ctx.lineWidth = hsel || hp.on ? 3.2 : 1.8;
    ctx.strokeStyle = hsel ? '#b53a24' : hp.on ? '#d9a63c' : hp.locked ? '#7d7568' : '#8c7a5e';
    ctx.stroke();
    var nameFs = chH >= 80 ? 20 : 16;
    this.line(ctx, hp.name, hxx + cwH / 2, hyy + chH * 0.29, nameFs, hp.locked ? '#5d574d' : '#2b231b', 'center', null, 'kai');
    var subTxt, subCol = '#7a6550';
    if (hp.locked) {
      if (hp.shardUnlockable) { subTxt = '碎 ' + st.shardsHave + '/' + hp.shardCost; subCol = hp.canShardUnlock ? '#2f7a3e' : '#6a5240'; }
      else { subTxt = hp.at + ' 星' + (hp.atOverride ? '*' : ''); subCol = '#7d3528'; }
    } else if (hp.adminOff) { subTxt = '后台停用'; subCol = '#9c4239'; }
    else if (hsel) { subTxt = '已选中'; subCol = '#a8382c'; }
    else if (hp.on) { subTxt = '字池内'; subCol = '#8a5a10'; }
    else { subTxt = '候补 · 点换入'; subCol = '#4a6b58'; }
    this.line(ctx, subTxt, hxx + cwH / 2, hyy + chH * 0.66, chH >= 80 ? 14 : 12, subCol, 'center');
    if (chH >= 98) this.line(ctx, hp.locked ? (hp.codex ? '图鉴已亮' : '') : hp.on ? '可换出/可撤出' : '', hxx + cwH / 2, hyy + chH * 0.86, 11, '#9a8b78', 'center');
    buttons.push({ x: hxx, y: hyy, w: cwH, h: chH, id: 'rosterHero:' + hp.id });
  }

  this.line(ctx, st.heroSel ? '已选中字池「' + (U.HEROES[st.heroSel] ? U.HEROES[st.heroSel].name : '') + '」：点候补将替换，或点下方撤出' : '点字池将选中；不选中直接点候补将可加入（未满 15 时）',
    W / 2, bottomBtnsY - 12, 13, st.heroSel ? '#9c4239' : '#6b5b46');
  if (mzLocked) {
    var bwM = (iw - 20) / 3;
    this.btn(ctx, { x: x0, y: bottomBtnsY, w: bwM, h: closeH }, '兑马忠 ' + st.shardsHave + '/' + mzShardCost, st.shardsHave >= mzShardCost ? 'gold' : 'plain', buttons, 'shardUnlockHero:mazhong', 16);
    this.btn(ctx, { x: x0 + bwM + 10, y: bottomBtnsY, w: bwM, h: closeH }, '撤出到候补', 'wood', buttons, 'rosterRemoveHero', 17);
    this.btn(ctx, { x: x0 + bwM * 2 + 20, y: bottomBtnsY, w: bwM, h: closeH }, '完成', 'plain', buttons, 'closeRoster', 19);
  } else {
    var bw2 = Math.min(260, (iw - 20) / 2);
    this.btn(ctx, { x: W / 2 - bw2 - 10, y: bottomBtnsY, w: bw2, h: closeH }, '撤出到候补', 'wood', buttons, 'rosterRemoveHero', 20);
    this.btn(ctx, { x: W / 2 + 10, y: bottomBtnsY, w: bw2, h: closeH }, '完成', 'plain', buttons, 'closeRoster', 20);
  }
  this.toastAndBanner(ctx, L, game);
};

// 解锁总表弹窗（P2 可见性）：武将 / 兵种 / 技能 / 地图 四组星数门槛与当前解锁状态一屏查全，支持后台门槛覆盖标记。
Draw.prototype.unlocksBook = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var U = cfg.units, S = cfg.skills, stars = game.data.stars || 0, p = game.data, i;
  var topPad = (L.safeTop || 0) + 38, rh = Math.min(1120, Math.max(380, L.H - topPad - 14));
  var r = { x: 36, y: Math.max(topPad, Math.round((L.H - rh) / 2)), w: 678, h: rh };
  this.overlayPanel = r;
  var core = this.paperScroll(ctx, r, '解锁总表');
  this.bigCross(ctx, r.x + 30, r.y + 30, 30, buttons, 'closeUnlocks');

  var tab = game.unlockTab || 'heroes', tabs = [['heroes', '武将'], ['troops', '兵种'], ['skills', '技能'], ['maps', '地图']];
  var x0 = core.x + 6, iw = core.w - 12, tabW = (iw - 3 * 8) / 4, ty = core.y + 2;
  for (i = 0; i < tabs.length; i++) {
    this.plaqueTab(ctx, { x: x0 + i * (tabW + 8), y: ty, w: tabW, h: 44 }, tabs[i][1], tab === tabs[i][0], tab === tabs[i][0], buttons, 'unlockTab:' + tabs[i][0], 20);
  }

  var items = [], group = tab, shardCostM = metaLogic.shardCostAt('mazhong') || 20;
  if (tab === 'heroes') {
    for (i = 0; i < U.HERO_ORDER.length; i++) {
      var hid = U.HERO_ORDER[i], canStar = metaLogic.starsUnlockHero(hid, stars, game.admin);
      items.push({ id: hid, name: U.HEROES[hid].name, at: game.unlockStarsAt('heroes', hid),
        atOverride: adminMod.unlockStarsFor(game.admin, 'heroes', hid, null) !== undefined,
        usable: metaLogic.canUseHero(p, hid, game.admin), viaShard: !canStar && metaLogic.canUseHero(p, hid, game.admin),
        off: !adminMod.heroOn(game.admin, hid) });
    }
  } else if (tab === 'troops') {
    for (i = 0; i < U.TROOP_ORDER.length; i++) {
      var tid = U.TROOP_ORDER[i];
      items.push({ id: tid, name: U.TROOPS[tid].name, at: game.unlockStarsAt('troops', tid),
        atOverride: adminMod.unlockStarsFor(game.admin, 'troops', tid, null) !== undefined,
        usable: metaLogic.canUseTroop(p, tid, game.admin), off: !adminMod.troopOn(game.admin, tid) });
    }
  } else if (tab === 'skills') {
    for (i = 0; i < S.ALL_ORDER.length; i++) {
      var sid = S.ALL_ORDER[i], sinfo = metaLogic.skillInfo(sid, 1);
      items.push({ id: sid, name: sinfo ? sinfo.name : sid, at: game.unlockStarsAt('skills', sid),
        atOverride: adminMod.unlockStarsFor(game.admin, 'skills', sid, null) !== undefined,
        usable: metaLogic.starsUnlockSkill(sid, stars, game.admin), type: S.typeOf(sid), off: !adminMod.skillOn(game.admin, sid) });
    }
  } else {
    var mapIds = Object.keys(cfg.MAPS);
    for (i = 0; i < mapIds.length; i++) {
      var mid = mapIds[i];
      items.push({ id: mid, name: cfg.MAPS[mid].name, at: game.unlockStarsAt('maps', mid),
        atOverride: adminMod.unlockStarsFor(game.admin, 'maps', mid, null) !== undefined,
        usable: metaLogic.starsUnlockMap(mid, stars, game.admin) });
    }
  }

  var cols = items.length > 22 ? 3 : 2, rows = Math.max(1, Math.ceil(items.length / cols));
  var bottomBtnsY = core.y + core.h - 56;
  var gridY = ty + 58, gapX = 10, gapY = 6, cw = (iw - (cols - 1) * gapX) / cols;
  var ch = Math.max(28, Math.min(58, Math.floor((bottomBtnsY - 40 - gridY - (rows - 1) * gapY) / rows)));
  var fsN = ch >= 44 ? 16 : 13, fsR = ch >= 44 ? 14 : 12;
  for (i = 0; i < items.length; i++) {
    var it = items[i], cx = x0 + (i % cols) * (cw + gapX), cy2 = gridY + Math.floor(i / cols) * (ch + gapY);
    rr(ctx, cx, cy2, cw, ch, 8);
    ctx.fillStyle = it.usable ? '#fff8e6' : '#ded6c6';
    ctx.fill();
    ctx.lineWidth = it.usable ? 1.8 : 1.2;
    ctx.strokeStyle = it.usable ? 'rgba(196,150,42,0.65)' : 'rgba(120,108,90,0.4)';
    ctx.stroke();
    var label = it.name + (it.type ? (it.type === 'active' ? '·主' : '·被') : '');
    this.line(ctx, label, cx + 10, cy2 + ch / 2 + 1, fsN, it.usable ? INK : '#5d564b', 'left');
    var rTxt, rCol;
    if (it.usable) { rTxt = it.off ? '后台停用' : it.viaShard ? '碎片已兑' : '已解锁'; rCol = it.off ? '#a8382c' : '#2f7a3e'; }
    else { rTxt = '需 ' + it.at + ' 星' + (it.atOverride ? '*' : ''); rCol = '#8a3a2a'; }
    this.line(ctx, rTxt, cx + cw - 10, cy2 + ch / 2 + 1, fsR, rCol, 'right');
  }

  var note = '当前 ' + stars + ' 星 · 新解锁只进候补不改字池' + (tab === 'heroes' ? '；图鉴记录与实战资格分开' : '');
  this.line(ctx, note, W / 2, bottomBtnsY - 24, 13, '#6b5b46');
  if (tab === 'heroes') {
    var bwU = (iw - 14) / 2;
    this.btn(ctx, { x: x0, y: bottomBtnsY, w: bwU, h: 48 }, '兑换马忠（碎 ' + (p.heroShard || 0) + '/' + shardCostM + '）',
      (p.heroShard || 0) >= shardCostM && !metaLogic.canUseHero(p, 'mazhong', game.admin) ? 'gold' : 'plain', buttons, 'shardUnlockHero:mazhong', 17);
    this.btn(ctx, { x: x0 + bwU + 14, y: bottomBtnsY, w: bwU, h: 48 }, '返回', 'plain', buttons, 'closeUnlocks', 20);
  } else {
    this.btn(ctx, { x: W / 2 - 120, y: bottomBtnsY, w: 240, h: 48 }, '返回', 'plain', buttons, 'closeUnlocks', 20);
  }
  this.toastAndBanner(ctx, L, game);
};

// 每日签到弹窗（D8 + 用户「每日登录活动应该保留」）：体力 +10（暂存 30）、7 日刀币、碎片概率与保底、
// 每累计 3 天蓝武里程碑、今日领完广告双倍 1 次、碎片兑马忠。所有数据只读 meta.signinInfo。
Draw.prototype.signinPanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var info = game.signinInfo(), SG = metaCfg.SIGNIN, p = game.data, i;
  var topPad = (L.safeTop || 0) + 38, rh = Math.min(1020, Math.max(420, L.H - topPad - 14));
  var r = { x: 44, y: Math.max(topPad, Math.round((L.H - rh) / 2)), w: 662, h: rh };
  this.overlayPanel = r;
  var core = this.paperScroll(ctx, r, '每日签到');
  this.bigCross(ctx, r.x + 30, r.y + 30, 30, buttons, 'closeSignin');
  var x0 = core.x + 8, iw = core.w - 16;

  this.line(ctx, '每日登录有礼 · 体力 +' + info.staminaDaily + ' 天天领', W / 2, core.y + 26, 23, '#9c4239');
  this.line(ctx, '连续签到 ' + info.streak + ' 天 · 累计 ' + info.total + ' 天 · 今日' + (info.claimed ? '已签' : '可签'),
    W / 2, core.y + 60, 18, '#5b4b39');

  // 7 日刀币表：高亮下一次（或今天）对应档位
  var d7Y = core.y + 82, w7 = (iw - 6 * 6) / 7, h7 = 62, dayIdx = (info.nextStreak - 1) % 7;
  for (i = 0; i < 7; i++) {
    var bx = x0 + i * (w7 + 6), isToday = i === dayIdx;
    rr(ctx, bx, d7Y, w7, h7, 9);
    ctx.fillStyle = isToday ? (info.claimed ? '#e8f0e2' : '#fde9b0') : '#f6eedb';
    ctx.fill();
    ctx.lineWidth = isToday ? 3 : 1.5;
    ctx.strokeStyle = isToday ? (info.claimed ? '#3f8a52' : '#c8962a') : 'rgba(120,98,66,0.35)';
    ctx.stroke();
    this.line(ctx, '第' + (i + 1) + '天', bx + w7 / 2, d7Y + 15, 13, '#6b5b46', 'center');
    this.dyn(ctx, String(SG.coinsByDay[i]), bx + w7 / 2, d7Y + 37, 22, isToday ? '#8a3a1c' : '#3a2c1c');
    this.line(ctx, isToday ? (info.claimed ? '已领' : '本次') : '刀币', bx + w7 / 2, d7Y + 54, 11, isToday ? '#9c4239' : '#9a8b78', 'center');
  }

  // 概率与保底、里程碑说明（权重从 SIGNIN 配置现算，不写死漂移）
  var twS = 0, c;
  for (i = 0; i < SG.shardChances.length; i++) twS += SG.shardChances[i].weight;
  var parts = [];
  for (i = 0; i < SG.shardChances.length; i++) {
    c = SG.shardChances[i];
    parts.push(Math.round(c.weight * 100 / twS) + '% ' + (c.shards ? c.shards + ' 碎片' : c.coins + ' 刀币'));
  }
  var rules = [
    '1. 今日基础：体力 +' + info.staminaDaily + '（暂存上限 ' + metaCfg.META_ECON.staminaStoreMax + '）+ 刀币 ' + info.coins,
    '2. 额外抽取：' + parts.join(' / '),
    '3. 碎片保底：连空 ' + info.pityMisses + ' 次后下次必中 ' + SG.pityShards + ' 碎片（已连空 ' + info.missStreak + ' 次）',
    info.milestoneReady ? '★ 本次签到即触发蓝武里程碑（累计满 ' + info.milestoneEvery + ' 天送蓝武）！'
      : '4. 蓝武里程碑：每累计满 ' + info.milestoneEvery + ' 天送蓝武（再签 ' + info.daysToWeapon + ' 天可得）'
  ];
  var fsR = rh < 760 ? 15 : 17, lhR = Math.round(fsR * 1.42), tyR = d7Y + h7 + 22;
  for (i = 0; i < rules.length; i++) {
    var nl = this.para(ctx, rules[i], x0 + 6, tyR, iw - 12, fsR, i === 3 && info.milestoneReady ? '#9c4239' : '#3f3225', lhR);
    tyR += nl * lhR + 6;
  }

  // 碎片兑换马忠区（D8：非星数解锁途径，保留 120 星双轨）
  var shY = tyR + 8, shBoxH = rh < 760 ? 70 : 86;
  rr(ctx, x0, shY, iw, shBoxH, 12);
  ctx.fillStyle = 'rgba(196,150,42,0.12)'; ctx.fill();
  ctx.lineWidth = 1.8; ctx.strokeStyle = 'rgba(168,122,32,0.5)'; ctx.stroke();
  var shDescW = iw - 210;
  this.para(ctx, '武将碎片：' + info.shards + ' / ' + info.shardCost + '（满 ' + info.shardCost + ' 可兑马忠实战资格，也可 120 星解锁）', x0 + 14, shY + 12, shDescW, 15, INK, 22);
  this.btn(ctx, { x: x0 + iw - 188, y: shY + (shBoxH - 46) / 2, w: 176, h: 46 }, '兑换马忠',
    info.shards >= info.shardCost && !metaLogic.canUseHero(p, 'mazhong', game.admin) ? 'gold' : 'plain', buttons, 'shardUnlockHero:mazhong', 19);

  // 底部 CTA + 关闭（不重叠）
  var closeY = core.y + core.h - 56;
  this.btn(ctx, { x: W / 2 - 110, y: closeY, w: 220, h: 48 }, '完成', 'plain', buttons, 'closeSignin', 20);
  var ctaH = 62, ctaY = closeY - 14 - ctaH;
  if (info.canClaim) {
    this.btn(ctx, { x: x0, y: ctaY, w: iw, h: ctaH }, '立即签到（体力 +' + info.staminaDaily + ' · 刀币 +' + info.coins + '）', 'gold', buttons, 'signinClaim', 23);
  } else if (info.claimed) {
    this.btn(ctx, { x: x0, y: ctaY, w: iw, h: ctaH },
      info.doubleAvailable ? '双倍再领（看广告 · 今日限 1 次）' : '今日双倍已领过', info.doubleAvailable ? 'wood' : 'plain', buttons, 'signinDouble', 22);
    this.line(ctx, '今日已领：刀币 +' + info.lastCoins + (info.lastShards ? ' · 碎片 +' + info.lastShards : '') + ' · 体力 +' + info.lastStamina,
      W / 2, ctaY - 14, 15, '#2f7a3e');
  } else {
    this.btn(ctx, { x: x0, y: ctaY, w: iw, h: ctaH }, '设备时间异常，暂不能签到', 'plain', buttons, 'signinClaim', 20);
  }
  this.toastAndBanner(ctx, L, game);
};

// ③ 武器效果只显示简短说明；实战资格按 canUseHero（D2：heroUnlocked 只作图鉴，不直接放行实战）。
Draw.prototype.heroDetail = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var hid = game.metaHero || cfg.units.HERO_ORDER[0], h = cfg.units.HEROES[hid];
  var U = cfg.units, w = U.WEAPONS[h.weapon], unlocked = metaLogic.canUseHero(game.data, hid, game.admin);
  var atStars = game.unlockStarsAt ? game.unlockStarsAt('heroes', hid) : metaLogic.unlockAt('heroes', hid);
  var shardCost = metaLogic.shardCostAt(hid), haveShard = game.data.heroShard || 0;
  var clsName = { dao: '刀', jian: '剑', qiang: '枪', gong: '弓', chui: '锤', mao: '矛' }[w.cls] || '';
  var hasOwn = w.owner === hid, sk = U.HERO_SKILLS[hid];
  var rh = Math.min(700, L.H - 40), r = { x: 80, y: Math.max((L.safeTop || 0) + 10, (L.H - rh) / 2), w: 590, h: rh };
  this.overlayPanel = r;
  this.paperScroll(ctx, r, null);
  this.line(ctx, h.name, W / 2, r.y + 50, 42, '#8a3a28');
  if (unlocked) {
    var tierName = U.HERO_TIER_COLORS[h.quality].name, maxLv = U.heroMaxLevel[h.quality];
    var st1 = battleMod.unitStats(cfg, { kind: 'hero', hero: hid, level: 1, weapon: h.weapon, weaponQuality: 'white' }, null, null);
    this.line(ctx, '等级 1/' + maxLv + '　攻击力 ' + st1.dmg.toFixed(2) + '　攻速 ' + atkSpeedText(st1.cd), W / 2, r.y + 94, 22, INK);
    this.line(ctx, tierName + '将 · 最高 ' + maxLv + ' 级 · 实战资格已解锁', W / 2, r.y + 126, 17, '#7a6550');
    var chuiX2 = w.cls === 'chui' && U.heroCdOf && U.heroCdOf(hid, 1) > 0;
    this.line(ctx, (hasOwn ? '专属武器：' : '默认武器：') + w.name + '（' + clsName + '系 · 攻击力 ' + w.atk + (chuiX2 ? '×2' : '') + (h.attack === 'line' ? ' · 直线穿透' : h.attack === 'area' ? ' · 范围伤害' : '') + (hasOwn ? '' : ' · 可换装') + '）', W / 2, r.y + 160, 17, INK2);
    var y0 = r.y + 190;
    this.line(ctx, '主动技能「' + (U.HERO_SKILL_NAMES[hid] || '') + '」', r.x + 40, y0, 21, '#5a3a1a', 'left');
    if (sk) this.line(ctx, '每 ' + sk.every + ' 次普攻触发', r.x + r.w - 40, y0, 16, '#7a6550', 'right');
    var n1 = this.para(ctx, battleMod.skillDescFor(cfg, hid, st1.dmg, st1.cd), r.x + 56, y0 + 26, r.w - 96, 19, '#5a3a1a', 26);
    var y1 = y0 + 26 + n1 * 26 + 12;
    this.line(ctx, '武器效果', r.x + 40, y1, 21, '#5a3a1a', 'left');
    if (st1.weapon) this.line(ctx, st1.weapon.name, r.x + r.w - 40, y1, 16, '#7a6550', 'right');
    var n2 = this.para(ctx, U.weaponEffectText(w, hid), r.x + 56, y1 + 26, r.w - 96, 19, INK, 26);
    var y2 = y1 + 26 + n2 * 26 + 10;
    this.para(ctx, '局内升级：击杀 +1 经验，助攻 +0.1 经验；本局 Lv.1 升 Lv.2 需 10 经验（局外不保留等级）。', r.x + 40, y2, r.w - 80, 17, INK2, 24);
    this.btn(ctx, { x: W / 2 - 210, y: r.y + r.h - 152, w: 420, h: 58 }, hasOwn ? '装备最好的专属武器' : '换上同类里品质最高的武器', 'wood', buttons, 'equipHeroWeapon', 20);
    var onH = game.rosterState().pool.indexOf(hid) >= 0;
    var poolLen = (game.data.roster && game.data.roster.heroes) ? game.data.roster.heroes.length : 0;
    if (onH) {
      this.line(ctx, '已在字池 · 可在「阵容」页调整', W / 2, r.y + r.h - 118, 16, INK3);
    } else if (poolLen >= metaLogic.limits.rosterHeroesMax) {
      this.line(ctx, '字池已满（' + poolLen + '）：去「阵容」页先点一个池内将再换入', W / 2, r.y + r.h - 118, 16, '#a03a2a');
    } else {
      this.btn(ctx, { x: W / 2 - 210, y: r.y + r.h - 218, w: 420, h: 52 }, '加入字池（上阵可用）', 'wood', buttons, 'rosterAddHero', 18);
    }
  } else {
    this.line(ctx, game.data.heroUnlocked[hid] ? '图鉴已收录 · 实战资格未达成' : '尚未解锁实战资格', W / 2, r.y + 112, 22, INK2);
    this.para(ctx, '星数门槛：' + atStars + ' 星解锁（当前 ' + game.data.stars + ' 星' +
      (adminMod.unlockStarsFor(game.admin, 'heroes', hid, null) !== undefined ? '，后台门槛调整中' : '') + '）。', r.x + 40, r.y + 168, r.w - 80, 23, INK, 34);
    if (shardCost > 0) {
      this.para(ctx, '也可集满 ' + shardCost + ' 个武将碎片直接兑换实战资格（每日签到有机会抽到碎片）。当前碎片：' + haveShard + ' / ' + shardCost + '。', r.x + 40, r.y + 268, r.w - 80, 21, '#6a3a18', 32);
      this.btn(ctx, { x: W / 2 - 210, y: r.y + r.h - 160, w: 420, h: 58 }, '碎片兑换（' + haveShard + '/' + shardCost + '）',
        haveShard >= shardCost ? 'gold' : 'plain', buttons, 'shardUnlockHero:' + hid, 22);
    }
  }
  this.btn(ctx, { x: W / 2 - 90, y: r.y + r.h - 78, w: 180, h: 44 }, '关闭', 'plain', buttons, 'closeHeroDetail', 20);
  this.toastAndBanner(ctx, L, game);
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
  // 「签」圆钮：放在省榜左侧空隙（避开左上大叉热区），未签显示红点
  var signCy = ty + th / 2, signCan = game.signinInfo && game.signinInfo().canClaim;
  circle(ctx, 130, signCy, 22);
  ctx.fillStyle = signCan ? '#b54532' : '#e0b04a'; ctx.fill();
  ctx.strokeStyle = T_INK; ctx.lineWidth = 2.5; ctx.stroke();
  this.line(ctx, '签', 130, signCy + 1, 19, signCan ? '#fff3dc' : '#4a2c0a');
  buttons.push({ x: 106, y: signCy - 24, w: 48, h: 48, id: 'signin' });
  var listTop = ty + th + 18;
  if (tab === 'salary') {
    this.salaryView(ctx, L, game, { x: r.x, y: listTop, w: r.w, h: r.h - (listTop - r.y) }, buttons);
  } else {
    rows = game.leaderRows(tab);
    // 2026-12-28 审查 E1：当前原型没有服务端榜单，明确写“本机真实战绩”，不混假玩家也不冒充在线榜。
    this.line(ctx, '本机真实战绩 · 未联网（不是在线榜）', W / 2, listTop + 16, 18, '#3f3526', 'center', 'rgba(250,244,226,0.55)');
    listTop += 38;
    var rh = 92, gap = 10;
    var avail = L.H - 30 - listTop;
    if (rh * 7 + gap * 6 > avail) { rh = Math.floor((avail - gap * 6) / 7); }
    var hasOther = false;
    for (i = 0; i < rows.length && i < 6; i++) {
      if (rows[i].me) continue;
      hasOther = true;
      this.rankRow2(ctx, { x: r.x + 4, y: listTop + i * (rh + gap), w: r.w - 8, h: rh }, rows[i], i + 1, buttons, false);
    }
    if (!hasOther) {
      this.line(ctx, '暂无其他玩家数据：当前原型未联网，只记录本机战绩', W / 2, listTop + rh * 0.9, 19, '#4a4030', 'center');
      this.line(ctx, '联网后这里才会显示省榜 / 总榜', W / 2, listTop + rh * 1.35, 17, '#5a4e3c', 'center');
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
  // 2026-12-28 WD-178：说明这个开关现在真正做什么（之前只是存档里的空开关）
  this.dyn(ctx, '低配手机建议开启：降低分辨率、省略部分动画特效', core.x + 108, core.y + 144, 17, INK2, 'left');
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
  var buttons = [], d = game.data, sta = game.staminaInfo(), sad = game.staminaAdInfo();
  this.background(ctx, L, 'home', (game.time - (game.homeAt || 0)) / 1000);
  this.dim(ctx, L);
  var rh = Math.min(760, Math.max(460, L.H - L.safeTop - 170));
  var r = { x: 58, y: L.safeTop + 112, w: 634, h: rh };
  var core = this.paperScroll(ctx, r, '获取体力', { darkTitle: true });
  this.sealClose(ctx, r.x + 26, r.y + 20, 62, buttons, 'back');
  // 闪电 + 当前体力（基准 10 / 暂存上限 30）
  var topC = core.y + 8;
  bolt(ctx, W / 2 - 76, topC, 38, 66);
  this.dyn(ctx, String(sta.cur) + '/' + sta.max, W / 2 - 32, topC + 6, 32, '#8a5a10', 'left');
  if (sta.cur > sta.max) this.line(ctx, '（暂存中）', W / 2 + 66, topC + 8, 18, '#8a5a10', 'center');
  // 力士熊猫（高度随面板缩放，横屏也不溢出）
  var scP = rh / 760, pandaY = topC + 50 + 150 * scP;
  this.sumoPanda(ctx, W / 2, pandaY, Math.min(150, core.w * 0.25) * Math.max(0.62, scP), (game.time - (game.homeAt || 0)) / 1000);
  // 状态文案
  var stateTxt = sta.full ? '暂存已满（' + sta.storeMax + '）' : sta.cur >= sta.max ? '体力充沛 · 多出的可暂存' : '体力未满 ' + sta.max + ' 点';
  this.line(ctx, stateTxt, W / 2, pandaY + 138 * Math.max(0.62, scP), rh < 560 ? 24 : 30, '#b8541f', 'center', null, 'kai');
  this.dyn(ctx, '每天 0 点补到至少 ' + sta.max + ' 点 · 暂存上限 ' + sta.storeMax + ' · 每局花 ' + (metaCfg.META_ECON.matchStaminaCost || 1) + ' 点', W / 2, pandaY + 170 * Math.max(0.62, scP), rh < 560 ? 14 : 18, 'rgba(70,58,44,0.75)');
  // D7 A：真看广告 +5 体力、每日限 3 次（去掉分享 +5）；另有 30 刀币购买 +5
  var bH = rh < 560 ? 50 : 68, buyY = r.y + r.h - bH * 2 - 36, vidY = r.y + r.h - bH - 24;
  var buyLabel = sta.full ? '暂存已满 ' + sta.storeMax : '刀币 30 买 +5（现有 ' + d.coins + '）';
  this.btn(ctx, { x: core.x + 10, y: buyY, w: core.w - 20, h: bH }, buyLabel, sta.full || d.coins < 30 ? 'plain' : 'gold', buttons, 'buyStamina', rh < 560 ? 16 : 21);
  var vidLabel = sad.canClaim ? '看视频 +' + sad.add + '（今日 ' + sad.count + '/' + sad.max + '）'
    : sad.full ? '暂存已满，无法再看' : '今日广告次数已用完（' + sad.count + '/' + sad.max + '）';
  if (sad.canClaim && rh >= 560) this.videoBtn(ctx, { x: core.x + 10, y: vidY, w: core.w - 20, h: bH }, vidLabel, buttons, 'staminaVideo');
  else this.btn(ctx, { x: core.x + 10, y: vidY, w: core.w - 20, h: bH }, vidLabel, sad.canClaim ? 'gold' : 'plain', buttons, 'staminaVideo', rh < 560 ? 15 : 20);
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
  // v0.6.73（WD-193~195 用户裁决）：20 将段位解锁、固定 1 级技能补给、每日签到与体力暂存口径
  var lines = [
    '1. 桃园结义与好友约战保留：分享链接给好友，双方同地图、同种子，对手使用你分享时的阵容应战。',
    '2. 初始 12 名武将可直接上阵，其余按星数解锁；马忠可集 20 个武将碎片兑换。新解锁只进候补，字池 12~15 人由你自主决定。',
    '3. 每局结束得 1 次补给机会：商店 3 选 1 购买与转盘抽奖共用（最多存 1 次）。技能固定 1 级、每天 0 点清空；取消购买保留机会，取消不替换才消耗机会。',
    '4. 每日签到送体力与刀币、抽武将碎片，累计签到每满 3 天赠蓝武。体力每天 0 点补到至少 10 点（暂存上限 30），每局对手为「匹配实力相近的对手」。'
  ];
  var fs = core.h < 700 ? 18 : 21, lh = Math.round(fs * 1.5), ty = core.y + (core.h < 700 ? 20 : 34), i;
  for (i = 0; i < lines.length; i++) {
    var nlines = this.para(ctx, lines[i], core.x + 6, ty, core.w - 12, fs, T_INK, lh);
    ty += nlines * lh + (core.h < 700 ? 6 : 12);
  }
  // 2026-12-29 WD-183：后台启用且处于活动时间内的活动 + 运营公告，追加在公告页（只读 game.admin）
  var extras = [], acts = game.activeActivities ? game.activeActivities() : [];
  for (i = 0; i < acts.length && i < 4; i++) extras.push('【活动】' + acts[i].name + (acts[i].desc ? '：' + acts[i].desc : ''));
  if (game.admin && game.admin.noticeExtra) extras.push('【公告】' + game.admin.noticeExtra);
  if (extras.length) {
    ty += 6;
    for (i = 0; i < extras.length; i++) {
      var exl = this.para(ctx, extras[i], core.x + 6, ty, core.w - 12, 21, '#7a3a12', 46);
      ty += exl * 46 + 10;
    }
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

// ---------- 技能页（固定 1 级：主动 2 槽 + 被动 3 槽 + 今日背包 + 共用补给面板） ----------
Draw.prototype.skillSlotCard = function (ctx, r, item, type, game, buttons, slot) {
  var S = cfg.skills, def = item ? (type === 'active' ? S.ACTIVE[item.id] : S.PASSIVE[item.id]) : null;
  var rp = game.skillReplace, rep = !!(rp && rp.type === type);
  var bagSel = !!game.bagSel, canBag = bagSel && cfg.skills.typeOf(game.bagSel) === type;
  var selSlot = !!(game.skillBagSlot && game.skillBagSlot.type === type && game.skillBagSlot.index === slot);
  var off = item && !adminMod.skillOn(game.admin, item.id);
  rr(ctx, r.x + 2, r.y + 4, r.w, r.h, 9);
  ctx.fillStyle = 'rgba(60,44,28,0.18)'; ctx.fill();
  rr(ctx, r.x, r.y, r.w, r.h, 9);
  ctx.fillStyle = item ? (rep ? '#fdf0c2' : '#fbf2d8') : (rep || canBag ? '#fdf6dc' : '#efe6cd');
  ctx.fill();
  ctx.lineWidth = (rep || selSlot || canBag) ? 3.5 : 2.5;
  ctx.strokeStyle = rep || selSlot || canBag ? '#c8962a' : type === 'active' ? '#9c4239' : '#3f6a8a';
  ctx.stroke();
  if (!item) {
    this.line(ctx, (type === 'active' ? '主动' : '被动') + '空槽', r.x + r.w / 2, r.y + r.h * 0.38, r.h < 60 ? 15 : 20, rep || canBag ? '#a87014' : '#8a7a62', 'center');
    if (r.h >= 60) this.line(ctx, rep ? '点此替换' : canBag ? '点此装入背包技能' : '点选槽位', r.x + r.w / 2, r.y + r.h * 0.74, 14, rep || canBag ? '#b8862a' : '#a89a82', 'center');
  } else {
    var nameFs = r.h < 60 ? 15 : r.w > 250 ? 21 : 18;
    var nm = def ? def.name : item.id;
    this.line(ctx, nm + ' Lv.1', type === 'active' ? r.x + 12 : r.x + r.w / 2, r.y + (r.h < 60 ? r.h / 2 : r.h * 0.28), nameFs, type === 'active' ? '#8a3a1c' : '#2f5670', type === 'active' ? 'left' : 'center');
    if (r.h >= 72 && def) {
      var maxCh = Math.max(6, Math.floor((r.w - 22) / 14));
      var ds = def.desc.length > maxCh ? def.desc.slice(0, maxCh) + '…' : def.desc;
      this.line(ctx, ds, r.x + 12, r.y + r.h * 0.64, 14, INK2, 'left');
      if (off || rep) this.line(ctx, off ? '维护中（后台停用）' : '点此替换', r.x + r.w - 12, r.y + r.h - 12, 12, off ? '#a8382c' : '#b8862a', 'right');
      else if (bagSel) this.line(ctx, canBag ? '点此装入' : '', r.x + r.w - 12, r.y + r.h - 12, 12, '#b8862a', 'right');
    }
  }
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'skillSlotTap:' + type + ':' + slot });
};

Draw.prototype.skills = function (ctx, L, game) {
  var buttons = [], st = game.skillState(), i, top = L.safeTop + 10;
  this.background(ctx, L, 'paper', (game.time - (game.homeAt || 0)) / 1000);
  this.btn(ctx, { x: 24, y: top + 2, w: 108, h: 50 }, '返回', 'plain', buttons, 'skillClose', 20);
  this.brushTitle(ctx, '技能与背包', W / 2, top + 30, 42, '#9c4239');
  this.line(ctx, '固定 1 级 · 每天 0 点清空 · 刀币 ' + game.data.coins, W / 2, top + 68, 17, INK2);

  // 极矮横屏兜底：5 槽压成一行，不画背包格，保证补给面板在屏内可点
  if (L.H < 560) {
    var allTypes = ['active', 'active', 'passive', 'passive', 'passive'], swU = (670 - 4 * 6) / 5;
    for (i = 0; i < 5; i++) {
      var tU = allTypes[i], idxU = tU === 'active' ? i : i - 2;
      this.skillSlotCard(ctx, { x: 40 + i * (swU + 6), y: top + 86, w: swU, h: 52 }, st.skills[tU][idxU], tU, game, buttons, idxU);
    }
    this.line(ctx, '今日背包 ' + st.bag.length + ' 件（竖屏可换槽）', 40, top + 162, 14, INK2, 'left');
    this.drawSkillSupplyPanel(ctx, { x: 24, y: top + 178, w: 702, h: Math.max(100, L.H - (top + 178) - 10) }, game, buttons, { bare: true });
    this.toastAndBanner(ctx, L, game);
    return buttons;
  }

  // 上阵槽位
  var sy0 = top + 96;
  this.line(ctx, '上阵槽位（点槽位再点背包可装入/对调）', 40, sy0 - 8, 17, '#8a3a1c', 'left');
  this.btn(ctx, { x: W - 208, y: sy0 - 30, w: 168, h: 38 }, '卸下选中槽', 'plain', buttons, 'skillUnequip', 16);
  var shA = 86, shP = 82;
  for (i = 0; i < 2; i++) {
    this.skillSlotCard(ctx, { x: 40 + i * 344, y: sy0 + 6, w: 326, h: shA }, st.skills.active[i], 'active', game, buttons, i);
  }
  var pw = (670 - 16) / 3;
  for (i = 0; i < 3; i++) {
    this.skillSlotCard(ctx, { x: 40 + i * (pw + 8), y: sy0 + 6 + shA + 10, w: pw, h: shP }, st.skills.passive[i], 'passive', game, buttons, i);
  }

  // 今日背包：3 列×3 行分页（每页 9 件），已上阵打标、对调不丢
  var by0 = sy0 + 6 + shA + 10 + shP + 16, bagLen = st.bag.length, pages = Math.max(1, Math.ceil(bagLen / 9));
  var page = Math.max(0, Math.min(pages - 1, game.bagPage || 0));
  if (page !== game.bagPage) game.bagPage = page;
  this.line(ctx, '今日背包（' + bagLen + ' 件 · 0 点清空）', 40, by0, 18, '#2f5670', 'left');
  if (game.bagSel) this.line(ctx, '已选「' + game.skillName(game.bagSel) + '」，点上方槽装入', W - 236, by0, 13, '#8a5a10', 'right');
  if (pages > 1) {
    this.btn(ctx, { x: W - 196, y: by0 - 17, w: 44, h: 34 }, '‹', 'plain', buttons, 'bagPrev', 20);
    this.line(ctx, (page + 1) + '/' + pages, W - 124, by0, 14, INK2, 'center');
    this.btn(ctx, { x: W - 96, y: by0 - 17, w: 44, h: 34 }, '›', 'plain', buttons, 'bagNext', 20);
  }
  var gy0 = by0 + 16, bh = 48, bgap = 6, bw = pw;
  if (bagLen === 0) {
    rr(ctx, 40, gy0, 670, 54, 10);
    ctx.fillStyle = 'rgba(128,106,72,0.08)'; ctx.fill();
    this.line(ctx, '背包还空着：下方商店购买或转盘抽中确认后进这里，卸下也不丢', W / 2, gy0 + 27, 15, '#8a7a62');
    var spY0 = gy0 + 66;
    this.drawSkillSupplyPanel(ctx, { x: 40, y: spY0, w: 670, h: Math.max(160, L.H - spY0 - 20) }, game, buttons, { bare: true });
  } else {
    var shown = st.bag.slice(page * 9, page * 9 + 9);
    for (i = 0; i < shown.length; i++) {
      var bid = shown[i], btype = cfg.skills.typeOf(bid), binfo = game.mySkillInfo(bid);
      var bx = 40 + (i % 3) * (bw + 8), by = gy0 + Math.floor(i / 3) * (bh + bgap);
      var equipped = st.skills[btype].some(function (it) { return it && it.id === bid; });
      var bsel = game.bagSel === bid;
      rr(ctx, bx, by, bw, bh, 8);
      ctx.fillStyle = equipped ? '#e9f2e4' : '#fbf4e2'; ctx.fill();
      ctx.lineWidth = bsel ? 3.5 : 1.8;
      ctx.strokeStyle = bsel ? '#c8962a' : btype === 'active' ? '#b45a48' : '#4a8278';
      ctx.stroke();
      this.line(ctx, binfo ? binfo.name : bid, bx + 10, by + 19, 16, INK, 'left');
      this.line(ctx, equipped ? '已上阵·可换槽' : (btype === 'active' ? '主动·未上阵' : '被动·未上阵'), bx + 10, by + 38, 12, equipped ? '#2f7a3e' : '#7a6a54', 'left');
      buttons.push({ x: bx, y: by, w: bw, h: bh, id: 'bagSkill:' + bid });
    }
    var spY = gy0 + 3 * (bh + bgap) + 8;
    this.drawSkillSupplyPanel(ctx, { x: 40, y: spY, w: 670, h: Math.max(160, L.H - spY - 20) }, game, buttons, { bare: true });
  }
  this.toastAndBanner(ctx, L, game);
  return buttons;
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
    '2: 分享约战链接，好友同图同种子应战你的阵容',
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
  // 最近约战记录（没有就不占位）
  var recs = game.duelRecords ? game.duelRecords() : [];
  if (recs.length) {
    var rc = recs[0], rt = rc.kind === 'result' ? (rc.win ? '上局约战：好友应战获胜' : '上局约战：好友应战落败') : '最近约战：邀战';
    this.line(ctx, rt + ' · 第 ' + rc.wave + ' 波', W / 2, by + bh + 24 * sc, 18 * sc, '#6a3a4a');
  }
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
