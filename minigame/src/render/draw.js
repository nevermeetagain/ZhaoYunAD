'use strict';
// 画面：水墨纸感 + 木牌弹窗 + 红色布幡按钮。全部用 canvas 基本形状画，
// 不使用任何原版美术资源（不复制受保护素材），只对齐它的结构和气质。
// 这里只读游戏状态、不改规则。所有可点的东西都通过返回值交给 game.js。
var cfg = require('../config/index.js');
var metaCfg = require('../config/meta.js');
var Glyphs = require('./glyph.js').Glyphs;
var layout = require('./layout.js');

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
function star(ctx, x, y, r, color) {
  var i, a, rr2;
  ctx.beginPath();
  for (i = 0; i < 10; i++) {
    a = -Math.PI / 2 + i * Math.PI / 5;
    rr2 = i % 2 === 0 ? r : r * 0.45;
    var px = x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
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
function bolt(ctx, x, y, s, color) {
  ctx.beginPath();
  ctx.moveTo(x + s * 0.15, y - s * 0.55);
  ctx.lineTo(x - s * 0.32, y + s * 0.08);
  ctx.lineTo(x - s * 0.02, y + s * 0.08);
  ctx.lineTo(x - s * 0.16, y + s * 0.55);
  ctx.lineTo(x + s * 0.34, y - s * 0.06);
  ctx.lineTo(x + s * 0.04, y - s * 0.06);
  ctx.closePath();
  ctx.fillStyle = color || GOLD;
  ctx.fill();
}
function sword(ctx, cx, cy, s, a) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(a || 0);
  ctx.strokeStyle = '#3a4a5a';
  ctx.lineWidth = Math.max(2, s * 0.055);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.5);
  ctx.lineTo(0, -s * 0.5);
  ctx.stroke();
  ctx.fillStyle = '#c9d4dc';
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.62);
  ctx.lineTo(s * 0.07, -s * 0.4);
  ctx.lineTo(-s * 0.07, -s * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#7a5a2a';
  ctx.lineWidth = Math.max(2, s * 0.05);
  seg(ctx, -s * 0.18, s * 0.30, s * 0.18, s * 0.30);
  seg(ctx, 0, s * 0.30, 0, s * 0.5);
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
Draw.prototype.t = function (ctx, text, x, y, size, color, stroke) {
  this.recordText(text);
  this.g.text(ctx, text, x, y, size, color, stroke);
};
Draw.prototype.recordText = function (text) { if (this.capture) this.capture.push(String(text)); };
Draw.prototype.line = function (ctx, text, x, y, size, color, align) {
  this.recordText(text);
  var g = this.g.get(text, size, color || INK);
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

// ---------- 背景 ----------
Draw.prototype.background = function (ctx, L, tone) {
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

// 红色布幡按钮（开始游戏、重要操作）
Draw.prototype.banner = function (ctx, r, label, list, id, icon) {
  var w = r.w, h = r.h;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(r.x, r.y);
  ctx.lineTo(r.x + w, r.y);
  ctx.lineTo(r.x + w, r.y + h - 10);
  ctx.quadraticCurveTo(r.x + w * 0.75, r.y + h + 6, r.x + w * 0.5, r.y + h - 4);
  ctx.quadraticCurveTo(r.x + w * 0.25, r.y + h + 6, r.x, r.y + h - 10);
  ctx.closePath();
  ctx.fillStyle = RED;
  ctx.fill();
  ctx.strokeStyle = '#6f2018';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(r.x + 8, r.y + 8);
  ctx.lineTo(r.x + w - 8, r.y + 8);
  ctx.strokeStyle = 'rgba(255,220,200,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  if (icon) sword(ctx, r.x + 58, r.y + h * 0.46, h * 0.62, -0.5);
  this.line(ctx, label, r.x + w / 2 + (icon ? 24 : 0), r.y + h * 0.44, Math.round(h * 0.36), '#fff4e4');
  if (list) list.push({ x: r.x, y: r.y, w: w, h: h, id: id });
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

// ---------- 首页 ----------
Draw.prototype.home = function (ctx, L, game) {
  var d = game.data, H = L.home, buttons = [], rank = metaCfg.RANKS[0], i;
  // 打开玩法说明时，底下的入口只画不响应
  var ui = game.overlay === 'help' ? [] : buttons;
  // 头像
  this.avatar(ctx, H.avatar.x, H.avatar.y, H.avatar.w, d.avatar, ui);
  // 设置齿轮 + 公告
  this.gear(ctx, H.gear, ui);
  this.woodTag(ctx, H.notice, '公告', ui, 'notice');
  // 刀币
  this.pill(ctx, H.coins.x, H.coins.y, H.coins.w, H.coins.h);
  coin(ctx, H.coins.x + 30, H.coins.y + H.coins.h / 2, 17);
  this.dyn(ctx, String(d.coins), H.coins.x + 62, H.coins.y + H.coins.h / 2, 26, '#4a3a22', 'left');
  // 体力
  this.pill(ctx, H.energy.x, H.energy.y, H.energy.w, H.energy.h);
  bolt(ctx, H.energy.x + 30, H.energy.y + H.energy.h / 2, 32, GOLD);
  var sta = game.staminaInfo();
  this.dyn(ctx, sta.cur + '/' + sta.max, H.energy.x + 62, H.energy.y + H.energy.h / 2, 26, '#4a3a22', 'left');
  circle(ctx, H.energy.x + H.energy.w - 24, H.energy.y + H.energy.h / 2, 17);
  ctx.fillStyle = GREEN;
  ctx.fill();
  ctx.strokeStyle = '#2c6a38';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = '#f2ffe8';
  ctx.lineWidth = 3;
  seg(ctx, H.energy.x + H.energy.w - 31, H.energy.y + H.energy.h / 2, H.energy.x + H.energy.w - 17, H.energy.y + H.energy.h / 2);
  seg(ctx, H.energy.x + H.energy.w - 24, H.energy.y + H.energy.h / 2 - 7, H.energy.x + H.energy.w - 24, H.energy.y + H.energy.h / 2 + 7);
  ui.push({ x: H.energy.x + H.energy.w - 44, y: H.energy.y, w: 44, h: H.energy.h, id: 'buyStamina' });
  // 右上角两个小圆（网页里代替微信胶囊）
  circle(ctx, H.dot.x, H.dot.y, H.dot.r);
  ctx.fillStyle = 'rgba(60,52,42,0.18)';
  ctx.fill();
  this.dyn(ctx, '\u25CB', H.dot.x, H.dot.y, 20, '#4a4038');
  circle(ctx, H.menu.x, H.menu.y, H.menu.r);
  ctx.fillStyle = 'rgba(60,52,42,0.18)';
  ctx.fill();
  for (i = 0; i < 3; i++) { circle(ctx, H.menu.x - 7 + i * 7, H.menu.y, 2.2); ctx.fillStyle = '#4a4038'; ctx.fill(); }
  ui.push({ x: H.menu.x - 24, y: H.menu.y - 24, w: 48, h: 48, id: 'settings' });
  ui.push({ x: H.dot.x - 24, y: H.dot.y - 24, w: 48, h: 48, id: 'notice' });

  // 标题：先铺一层淡淡的白雾，再叠红色书法字（贴近原版题字后的晕染）
  var titleY = L.safeTop + 268;
  ovalFill(ctx, W / 2, titleY - 6, 300, 58, 'rgba(255,250,236,0.55)');
  ovalFill(ctx, W / 2 - 70, titleY + 4, 190, 40, 'rgba(255,252,242,0.45)');
  this.brushTitle(ctx, '赵云与阿斗', W / 2, titleY, 96, RED);
  // 段位
  rank = game.rank();
  this.line(ctx, rank.name, W / 2, titleY + 66, 34, INK);
  // 星星
  star(ctx, W / 2 - 62, titleY + 118, 20, GOLD);
  this.dyn(ctx, 'x' + d.stars, W / 2 + 6, titleY + 118, 30, '#b8862a', 'left');

  // 中间的等距小棋盘装饰
  this.isoBoard(ctx, W / 2, titleY + 300, 190, game);

  // 开始游戏：交叉双剑放在布幡上方（和原版一致）
  var startBtn = { x: W / 2 - 215, y: Math.round(L.H * 0.60), w: 430, h: 112 };
  if (startBtn.y + startBtn.h > L.H - 260) startBtn.y = L.H - 260 - startBtn.h;
  sword(ctx, W / 2 - 26, startBtn.y - 34, 58, 0.72);
  sword(ctx, W / 2 + 26, startBtn.y - 34, 58, -0.72);
  this.banner(ctx, startBtn, '开始游戏', ui, 'start', false);
  bolt(ctx, startBtn.x + startBtn.w - 52, startBtn.y + startBtn.h * 0.42, 34, GOLD);
  // 桃园结义
  sealTag(ctx, W - 146, startBtn.y + 30, 104, 132, null);
  this.verticalText(ctx, '桃园结义', W - 94, startBtn.y + 54, 28, '#8a3b4c');
  ui.push({ x: W - 156, y: startBtn.y + 20, w: 130, h: 156, id: 'taoyuan' });

  // 排行榜（左下）
  this.shrineIcon(ctx, 76, L.H - 226, 62);
  this.line(ctx, '排行榜', 76, L.H - 146, 24, INK);
  ui.push({ x: 18, y: L.H - 274, w: 118, h: 150, id: 'rank' });
  // 武器背包（右下）
  this.bagIcon(ctx, W - 92, L.H - 208, 86);
  this.line(ctx, '武器背包', W - 92, L.H - 128, 24, INK);
  ui.push({ x: W - 166, y: L.H - 264, w: 148, h: 160, id: 'weapons' });

  // 底部版本
  this.dyn(ctx, '本地复刻原型 · 无广告无内购', W / 2, L.H - 34, 15, 'rgba(80,68,52,0.55)');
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
Draw.prototype.gear = function (ctx, r, buttons) {
  var cx = r.x + r.w / 2, cy = r.y + r.h / 2, R = Math.min(r.w, r.h) / 2;
  circle(ctx, cx, cy, R);
  ctx.fillStyle = 'rgba(58,50,40,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,226,196,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  var i, a;
  for (i = 0; i < 8; i++) {
    a = i * Math.PI / 4;
    circle(ctx, cx + Math.cos(a) * R * 0.82, cy + Math.sin(a) * R * 0.82, R * 0.16);
    ctx.fill();
  }
  circle(ctx, cx, cy, R * 0.42);
  ctx.fillStyle = 'rgba(240,226,196,0.9)';
  ctx.fill();
  circle(ctx, cx, cy, R * 0.2);
  ctx.fillStyle = 'rgba(58,50,40,0.9)';
  ctx.fill();
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'settings' });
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
Draw.prototype.shrineIcon = function (ctx, cx, cy, s) {
  ctx.fillStyle = '#c9a878';
  ctx.fillRect(cx - s * 0.42, cy, s * 0.84, s * 0.7);
  ctx.strokeStyle = '#5a4230';
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - s * 0.42, cy, s * 0.84, s * 0.7);
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.55, cy);
  ctx.lineTo(cx, cy - s * 0.5);
  ctx.lineTo(cx + s * 0.55, cy);
  ctx.closePath();
  ctx.fillStyle = '#7a4a3a';
  ctx.fill();
  ctx.strokeStyle = '#3a2a20';
  ctx.stroke();
  ctx.fillStyle = '#3a2a20';
  ctx.fillRect(cx - s * 0.24, cy + s * 0.2, s * 0.14, s * 0.5);
  ctx.fillRect(cx + s * 0.1, cy + s * 0.2, s * 0.14, s * 0.5);
};
Draw.prototype.bagIcon = function (ctx, cx, cy, s) {
  rr(ctx, cx - s * 0.38, cy - s * 0.18, s * 0.76, s * 0.62, s * 0.14);
  ctx.fillStyle = '#b07a2a';
  ctx.fill();
  ctx.strokeStyle = '#5a3a10';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy - s * 0.18, s * 0.22, Math.PI, TWO_PI);
  ctx.strokeStyle = '#5a3a10';
  ctx.lineWidth = 4;
  ctx.stroke();
  rr(ctx, cx - s * 0.2, cy - s * 0.02, s * 0.4, s * 0.26, 4);
  ctx.fillStyle = '#e8c063';
  ctx.fill();
  ctx.strokeStyle = '#7a5412';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.dyn(ctx, '\u5200', cx, cy + s * 0.11, s * 0.2, '#5a3a10');
};
Draw.prototype.brushTitle = function (ctx, text, cx, y, size, color) {
  var i, step = size * 0.92, start = cx - (text.length - 1) * step / 2;
  ctx.save();
  ctx.translate(0, 0);
  for (i = 0; i < text.length; i++) {
    this.t(ctx, text.charAt(i), start + i * step + (i % 2 === 0 ? -2 : 2), y + (i % 3 === 0 ? -4 : 3), size, color, '#4a1a12');
  }
  ctx.restore();
};
Draw.prototype.isoBoard = function (ctx, cx, cy, s, game) {
  var tw = s * 0.86, th = tw * 0.52, i, j, x, y;
  ctx.save();
  ctx.translate(cx, cy);
  ovalFill(ctx, 0, th * 0.35, s * 0.95, s * 0.34, 'rgba(90,76,56,0.12)');
  // 3×2 的等距方格：i 往右下、j 往右上
  for (j = 0; j < 2; j++) {
    for (i = 0; i < 3; i++) {
      x = (i - j) * tw / 2 - tw / 4;
      y = (i + j) * th / 2 - th * 0.55;
      ctx.beginPath();
      ctx.moveTo(x, y - th / 2);
      ctx.lineTo(x + tw / 2, y);
      ctx.lineTo(x, y + th / 2);
      ctx.lineTo(x - tw / 2, y);
      ctx.closePath();
      ctx.fillStyle = i === 1 && j === 0 ? '#6f7a4a' : '#f8f0dd';
      ctx.fill();
      ctx.strokeStyle = '#4a3c2c';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }
  // 中间绿色格子上的"斗"
  var gx = (1 - 0) * tw / 2 - tw / 4, gy = (1 + 0) * th / 2 - th * 0.55;
  crown(ctx, gx, gy - th * 0.28, th * 0.32, GOLD);
  this.dyn(ctx, '\u6597', gx, gy + th * 0.06, Math.round(th * 0.62), '#f2e8cc');
  // 长枪斜穿棋盘（和原版一样压在格子上）
  var x1 = tw * 0.62, y1 = th * 0.42, x2 = -tw * 0.5, y2 = -th * 0.62;
  ctx.strokeStyle = '#5a4630';
  ctx.lineWidth = 8;
  seg(ctx, x1, y1, x2, y2);
  ctx.fillStyle = '#d6dee4';
  var ang = Math.atan2(y2 - y1, x2 - x1), tipx = x2, tipy = y2;
  ctx.beginPath();
  ctx.moveTo(tipx + Math.cos(ang) * 26, tipy + Math.sin(ang) * 26);
  ctx.lineTo(tipx + Math.cos(ang + 1.9) * 12, tipy + Math.sin(ang + 1.9) * 12);
  ctx.lineTo(tipx + Math.cos(ang - 1.9) * 12, tipy + Math.sin(ang - 1.9) * 12);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#7a8a92';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#b03a2e';
  ctx.beginPath();
  ctx.arc(tipx + Math.cos(ang) * 18, tipy + Math.sin(ang) * 18, 8, 0, TWO_PI);
  ctx.fill();
  // 赵云两字，压在棋盘左下
  this.line(ctx, '赵云', -tw * 0.55, th * 0.95, 58, '#8a6a3a');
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
